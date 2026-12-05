import { realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, parse } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { CompilerOptions, NgtscProgram, OptimizeFor } from '@angular/compiler-cli';
import type { AppCatalog } from '@ng-prism/core/app-scan';
import type { CompilerHost, Diagnostic, SourceFile } from 'typescript';
import { type AngularProject, PrototypeSetupError } from '../app/angular-project.js';
import type { Toolchain } from '../app/toolchain.js';
import type { WorkDir } from '../app/work-dir.js';
import type { PrototypeConfigStatic } from '../shared/prototype-config.types.js';
import { type AppLayer, type AppLayers, createAppLayers, LAYER_THRESHOLD } from './app-layer.js';
import { type AppBundleInput, bundlePrototype } from './bundle-prototype.js';
import { type CompilerMessage, compilerMessages, styleMessages, type StyleProblem } from './diagnostics.js';
import { createResourceHost, fileVersion, type ResourceHost } from './resource-host.js';
import type { Runtime } from './runtime.js';

export type { AppLayer } from './app-layer.js';
export type { CompilerMessage } from './diagnostics.js';

/**
 * The outcome of a compile: the bundle with the app layer to load before it, and the warnings; or the errors. `layer`
 * is the layer the bundle was built against, or the empty one for a prototype that reaches too little of the app's code
 * to use the layer (see `LAYER_THRESHOLD`), whose bundle holds all of it. `file` is the prototype's file in the work
 * folder, `ms` the time the compile took.
 */
export type CompileResult =
    { ok: true; js: string; layer: AppLayer; warnings: CompilerMessage[]; ms: number; file: string } | { ok: false; errors: CompilerMessage[]; ms: number; file: string };

export interface PrototypeCompiler {
    /**
     * Compiles a prototype, one TypeScript file with a standalone component as its default export, into a bundle for
     * the runtime. `id` names its file: the same id compiles over the file before.
     */
    compile(request: { id: string; source: string }): Promise<CompileResult>;
}

export interface PrototypeCompilerInput {
    project: AngularProject;
    toolchain: Toolchain;
    config: PrototypeConfigStatic;
    workDir: WorkDir;
    /** What a prototype takes from the runtime, what the runtime left out, and whether the app runs with zone.js. */
    runtime: Pick<Runtime, 'modules' | 'files' | 'commonjs' | 'zone' | 'dropped'>;
    /** The app's catalog, which explains an app component that a prototype cannot use; `undefined` while it is scanned. */
    appCatalog: () => AppCatalog | undefined;
}

/** What an id may be: it names a file in the work folder. */
const ID = /^[\w-]+$/;

/**
 * The compiler of the prototypes: the app's own Angular compiler (`ngtsc`) with the options of the app's tsconfig plus
 * `strictTemplates`, so that what compiles here compiles in the app.
 *
 * A prototype is written to `<work>/<id>.ts` and compiled together with `ng-prism.prototype.ts` when the app has one. One
 * program carries over from one compile to the next, a failed one included, so that the compiler analyses and emits
 * again only what changed: the first prototype in a large app takes its time, the next ones do not. Only the errors of
 * the prototype and of `ng-prism.prototype.ts` count (see `compilerMessages`); the extended diagnostics are warnings
 * unless the app makes them errors.
 *
 * What compiles is bundled with the code it reaches (see `bundlePrototype`). When that is much of the app's code (a
 * component of an NgModule with the stores and services it injects), it is bundled once into the app layer, with the
 * packages only the app uses, and the layer grows with every such prototype that reaches more of the app (see
 * `createAppLayers` and `bundleWithLayer`): a large prototype after the first that reaches nothing new bundles its own
 * file only. Compiles run one at a time, in the order they were asked for.
 *
 * @throws PrototypeSetupError when the tsconfig of the app's build target cannot be read.
 */
export function createPrototypeCompiler(input: PrototypeCompilerInput): PrototypeCompiler {
    const { project, toolchain, config, workDir, runtime, appCatalog } = input;
    const { ts, ngc } = toolchain;
    // TypeScript names a file as it is given it, esbuild by its real path: in real folders, both use the same names, and
    // the folders of the options (paths, rootDirs) match the files TypeScript is asked to resolve from.
    const root = realpathSync(project.root);
    const tsConfig = inRealFolder(project.tsConfig);
    const configFile = config.file === undefined ? undefined : inRealFolder(config.file);
    const work = realpathSync(workDir.work);
    const { options, declarations } = readTsConfig(toolchain, tsConfig, root, workDir.cache);
    const styleProblems: StyleProblem[] = [];
    const { host, forget } = cachingHost(
        ts,
        options,
        createResourceHost(
            { ...project, root },
            // The prototypes are the files of the work folder; ng-prism.prototype.ts belongs to the app.
            (file) => samePath(dirname(file), work),
            (file, message, line) => styleProblems.push({ file, message, ...(line !== undefined && { line }) })
        )
    );
    /** The JavaScript of each source file of the app, by its real path, as the last compile that changed it emitted it. */
    const emitted = new Map<string, string>();
    const linked = new Map<string, string>();
    const layers = createAppLayers({ root, work, runtime });
    let previous: NgtscProgram | undefined;
    let queue: Promise<unknown> = Promise.resolve();

    async function run({ id, source }: { id: string; source: string }): Promise<CompileResult> {
        const started = performance.now();
        const name = `${checkedId(id)}.ts`;
        const file = join(work, name);
        const done = <T>(outcome: T): T & { ms: number; file: string } => ({ ...outcome, ms: Math.round(performance.now() - started), file: join(workDir.work, name) });

        writeFileSync(file, source);
        forget(file);
        styleProblems.length = 0;

        const ownFiles = configFile === undefined ? [file] : [file, configFile];
        const program = new ngc.NgtscProgram([...ownFiles, ...declarations], options, host, previous);

        await program.compiler.analyzeAsync();
        // The next compile builds on this one, whether it fails or not: it analyses again only what changed.
        previous = program;

        const context = { ts, prototypeFile: file, configFile, catalog: appCatalog() };
        const messages = compilerMessages(diagnosticsOf(program, ownFiles, ngc.OptimizeFor.SingleFile), context);
        const styles = styleMessages(styleProblems, context, root);
        const errors = [...messages.errors, ...styles.errors];

        if (errors.length > 0) return done({ ok: false as const, errors });

        emit(program, emitted);

        const app: AppBundleInput = { root, tsconfig: tsConfig, emitted, resolve: resolver(ts, options, host), runtime, toolchain, linked };
        const bundle = await bundleWithLayer(layers, app, { prototype: file, config: configFile });

        return bundle.ok ? done({ ...bundle, warnings: [...messages.warnings, ...styles.warnings] }) : done(bundle);
    }

    return {
        compile(request) {
            const result = queue.then(() => run(request));

            queue = result.catch(() => undefined);
            return result;
        }
    };
}

type LayeredBundle = { ok: true; js: string; layer: AppLayer } | { ok: false; errors: CompilerMessage[] };

/**
 * Bundles a prototype, first against the app layer as it is, which tells how much of the app's code it reaches (see
 * `AppLayers.reach`): from its own file, so that what only `ng-prism.prototype.ts` imports, such as large translations,
 * does not count. One that reaches less than {@link LAYER_THRESHOLD} is bundled on its own, as without a layer, with
 * the config and what it imports, and loaded with the empty one; it neither builds nor extends the layer, so that a
 * view need not load the layer's code that other prototypes reached. One that reaches more uses the layer: the current
 * one, rebuilt first when the code of one of its files changed, extended by the files the bundle reached that it lacks
 * (those of the config included), and the prototype bundled against it, which then holds its own file and little else.
 *
 * A layer that does not build any more is replaced once by a new one, from what this prototype reaches: the layer
 * holds the code that the compiler emitted for each of its files when a prototype last reached it, and that code may
 * import an app file removed since.
 */
async function bundleWithLayer(layers: AppLayers, app: AppBundleInput, entries: { prototype: string; config?: string }, retry = true): Promise<LayeredBundle> {
    const layerFailed = (failure: { ok: false; errors: CompilerMessage[] }): LayeredBundle | Promise<LayeredBundle> => {
        if (!retry) return failure;
        layers.reset();
        return bundleWithLayer(layers, app, entries, false);
    };
    const probed = layers.peek();
    const probe = await bundlePrototype({ ...app, entries, layer: probed });

    if (!probe.ok) return probe;
    if (layers.reach(probed, probe, realpathSync(entries.prototype)) < LAYER_THRESHOLD) {
        if (![...probe.standIns].some((path) => probed.keys.has(path))) return { ok: true, js: probe.js, layer: layers.empty };

        const alone = await bundlePrototype({ ...app, entries });

        return alone.ok ? { ok: true, js: alone.js, layer: layers.empty } : alone;
    }

    const current = await layers.current(app);

    if (!current.ok) return layerFailed(current);

    const extended = await layers.extend(app, probe.files.keys());

    if (!extended.ok) return layerFailed(extended);
    if (extended.held === probed) return { ok: true, js: probe.js, layer: probed.layer };

    const bundle = await bundlePrototype({ ...app, entries, layer: extended.held });

    return bundle.ok ? { ok: true, js: bundle.js, layer: extended.held.layer } : bundle;
}

/**
 * What the program of a prototype takes from the app's tsconfig:
 *
 * - `declarations`: the declaration files among its files (`files` and `include`), such as the global types and the
 *   `declare module` of an untyped package in `src/typings.d.ts`. No file imports them, so the program has them only
 *   as root files; without them, a type they declare would be an error, in an app file where it does not count, and
 *   the template check would accept any value for an input of that type. The app's own `.ts` files are left out: a
 *   prototype reaches those it imports.
 * - `options`: the app's, with what a prototype needs: JavaScript in memory and nothing else (no declarations, source
 *   maps or build info), emitted whatever the errors, and Angular's full compilation with `strictTemplates`. The
 *   extended diagnostics keep the categories the app gives them, `warning` by default.
 */
function readTsConfig({ ts, ngc }: Toolchain, tsConfig: string, root: string, cache: string): { options: CompilerOptions; declarations: string[] } {
    const { options: read, rootNames, errors } = ngc.readConfiguration(tsConfig);
    const failed = errors.filter(({ category }) => category === ts.DiagnosticCategory.Error);

    if (failed.length > 0) {
        throw new PrototypeSetupError(
            `${tsConfig}, the tsConfig of the app's build target, cannot be read: ${failed.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' ')).join(' ')}`
        );
    }

    // fullTemplateTypeCheck: strictTemplates includes it, and the Angular before 22 refuses strictTemplates where an app
    // turns it off (NG4002). Angular 22 has dropped the option.
    const {
        tsBuildInfoFile: _tsBuildInfoFile,
        fullTemplateTypeCheck: _fullTemplateTypeCheck,
        ...appOptions
    } = read as CompilerOptions & { fullTemplateTypeCheck?: boolean };
    const target = appOptions.target === undefined || appOptions.target < ts.ScriptTarget.ES2022 ? ts.ScriptTarget.ES2022 : appOptions.target;

    const options: CompilerOptions = {
        ...appOptions,
        noEmit: false,
        emitDeclarationOnly: false,
        noEmitOnError: false,
        outDir: join(cache, 'emit'),
        // Nothing is written, so the layout of the output does not matter; TypeScript 6 takes the tsconfig's folder for
        // the root otherwise, and fails on a prototype outside it, as in an app whose tsconfig is not at its root.
        rootDir: parse(root).root,
        // Angular names the files it imports from by their place in rootDirs, which have to hold the prototype and
        // ng-prism.prototype.ts too: the app root does. Without rootDirs, the rootDir above holds everything.
        ...(appOptions.rootDirs !== undefined && { rootDirs: [...appOptions.rootDirs, root] }),
        declaration: false,
        declarationMap: false,
        sourceMap: false,
        inlineSourceMap: false,
        inlineSources: false,
        composite: false,
        incremental: false,
        // As the Angular CLI compiles the app: ES2022 at least, and then class fields as the app had them.
        target,
        ...(target !== appOptions.target && { useDefineForClassFields: appOptions.useDefineForClassFields ?? false }),
        strictTemplates: true,
        compilationMode: 'full',
        extendedDiagnostics: {
            ...appOptions.extendedDiagnostics,
            defaultCategory: appOptions.extendedDiagnostics?.defaultCategory ?? ('warning' as NonNullable<CompilerOptions['extendedDiagnostics']>['defaultCategory'])
        }
    };

    return { options, declarations: rootNames.filter((name) => /\.d\.[cm]?ts$/.test(name)) };
}

/**
 * The diagnostics of the options, and those of `files` (the prototype and the config): TypeScript's and Angular's,
 * template checks and extended diagnostics included. Angular checks the templates of these files only
 * (`OptimizeFor.SingleFile`): the rest of the app is not checked at all, which is faster, and none of its findings
 * would count anyway.
 */
function diagnosticsOf(program: NgtscProgram, files: string[], singleFile: OptimizeFor): Diagnostic[] {
    const tsProgram = program.getTsProgram();

    return [
        ...program.getTsOptionDiagnostics(),
        ...program.getNgOptionDiagnostics(),
        ...files.flatMap((name) => {
            const sourceFile = tsProgram.getSourceFile(name);

            return sourceFile === undefined
                ? []
                : [
                      ...program.getTsSyntacticDiagnostics(sourceFile),
                      ...program.getTsSemanticDiagnostics(sourceFile),
                      ...program.compiler.getDiagnosticsForFile(sourceFile, singleFile)
                  ];
        })
    ];
}

/**
 * Emits the JavaScript of the program's source files into `emitted`, by real path, with Angular's transformers. A file
 * that the compiler says it is safe to skip, and whose code `emitted` has from before, is skipped. Both calls to the
 * incremental state are optional, so that a compiler without them emits everything.
 */
function emit(program: NgtscProgram, emitted: Map<string, string>): void {
    const { compiler } = program;
    const tsProgram = program.getTsProgram();
    const { transformers } = compiler.prepareEmit();
    const incremental = compiler.incrementalCompilation as Partial<NgtscProgram['compiler']['incrementalCompilation']> | undefined;

    for (const sourceFile of tsProgram.getSourceFiles()) {
        if (sourceFile.isDeclarationFile || compiler.ignoreForEmit.has(sourceFile) || tsProgram.isSourceFileFromExternalLibrary(sourceFile)) continue;

        const key = realPath(sourceFile.fileName);

        if (emitted.has(key) && incremental?.safeToSkipEmit?.(sourceFile) === true) continue;
        tsProgram.emit(
            sourceFile,
            (fileName, text) => {
                if (/\.[cm]?js$/.test(fileName)) emitted.set(key, text);
            },
            undefined,
            false,
            transformers
        );
        incremental?.recordSuccessfulEmit?.(sourceFile);
    }
}

/** How TypeScript resolves an import with the app's options: the file, or `undefined`. One cache per compile. */
function resolver(ts: Toolchain['ts'], options: CompilerOptions, host: CompilerHost): (specifier: string, importer: string) => string | undefined {
    const cache = ts.createModuleResolutionCache(host.getCurrentDirectory(), (fileName) => host.getCanonicalFileName(fileName), options);

    return (specifier, importer) => ts.resolveModuleName(specifier, importer, options, host, cache).resolvedModule?.resolvedFileName;
}

/**
 * The compiler host: TypeScript's, with the resources of Angular (see `createResourceHost`), nothing written to disk,
 * and each source file parsed again only when it changed. The same source file object is what tells TypeScript and
 * Angular that a file is unchanged from the program before, so this is what makes a compile after the first fast.
 * `forget` drops a file whose content changed within the resolution of its modification time.
 */
function cachingHost(ts: Toolchain['ts'], options: CompilerOptions, resources: ResourceHost): { host: CompilerHost & ResourceHost; forget(file: string): void } {
    const host = ts.createCompilerHost(options, true);
    const readSourceFile = host.getSourceFile.bind(host);
    const parsed = new Map<string, { sourceFile: SourceFile; version: string | undefined }>();

    host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
        const version = fileVersion(fileName);
        const cached = parsed.get(fileName);

        if (cached !== undefined && cached.version === version && shouldCreateNewSourceFile !== true) return cached.sourceFile;

        const sourceFile = readSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);

        if (sourceFile === undefined) parsed.delete(fileName);
        else parsed.set(fileName, { sourceFile, version });
        return sourceFile;
    };
    // The compile keeps the emitted code in memory (see emit).
    host.writeFile = () => undefined;

    return { host: Object.assign(host, resources), forget: (file) => parsed.delete(file) };
}

function checkedId(id: string): string {
    if (!ID.test(id)) throw new Error(`The id of a prototype names its file: letters, digits, _ and -, not ${JSON.stringify(id)}.`);
    return id;
}

/**
 * A file's path with its folder's real path: a link to a file stays a link, so that what a tsconfig names relative to
 * itself stays relative to where the app has it.
 */
function inRealFolder(file: string): string {
    return join(realpathSync(dirname(file)), basename(file));
}

function samePath(a: string, b: string): boolean {
    return a.replace(/\\/g, '/') === b.replace(/\\/g, '/');
}

function realPath(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        return path;
    }
}
