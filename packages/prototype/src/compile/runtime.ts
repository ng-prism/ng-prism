import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { type AngularProject, PrototypeSetupError, resolveStyleEntry } from '../app/angular-project.js';
import type { Toolchain } from '../app/toolchain.js';
import type { WorkDir } from '../app/work-dir.js';
import type { PrototypeConfigStatic } from '../shared/prototype-config.types.js';
import type { ComponentSource } from '../sources/component-source.js';
import { linkerPlugin, showcaseStubPlugin } from './esbuild-plugins.js';
import { compileGlobalStyles } from './global-styles.js';
import { metafileFiles } from './metafile-files.js';
import { readCachedRuntime, runtimeCacheKey, writeCachedRuntime } from './runtime-cache.js';
import { polyfillImports, runtimeEntry, type RuntimeEntryInput } from './runtime-entry.js';
import { runtimeFileKey } from './runtime-file-key.js';

/**
 * The shared runtime of the prototypes: Angular and the libraries, bundled and linked once, and the global styles. The
 * view loads it once; each prototype is a small bundle that takes its imports from it (see `PrismRuntimeGlobal`).
 */
export interface Runtime {
    /** A classic script (IIFE) that sets `window.__prism`. */
    js: string;
    /** The global styles: those of the libraries, then those of the app, with images and fonts inline. */
    css: string;
    /** The specifiers of `window.__prism.modules`: what a prototype takes from the runtime rather than bundling it. */
    modules: string[];
    /**
     * The keys of `window.__prism.files` (see `runtimeFileKey`), sorted: every file of `node_modules` in `js`, which a
     * prototype takes from the runtime when an import of it resolves to one of them.
     */
    files: string[];
    /**
     * The specifiers of `modules` and the keys of `files` whose module is CommonJS or JSON, sorted. The runtime holds
     * those as their `module.exports` (a JSON file as its value) and the others as their namespace, and a prototype has
     * to take each in the same form (`globalsPlugin`), so that a `require()` gets `module.exports` and an `import`
     * follows esbuild's usual rules.
     */
    commonjs: string[];
    /** Whether the polyfills of the app load zone.js, so that the prototypes run with zone-based change detection. */
    zone: boolean;
    /**
     * The entry points of the libraries that are left out because they do not build, as one that imports an optional
     * peer the app does not install, each with why. A prototype that imports one gets an error that names it.
     */
    dropped: DroppedModule[];
    /** The folder of every package whose code is in `js`, absolute, sorted. */
    bundledPackages: string[];
    /** What the user should know: styles that did not compile, assets that were left out, packages that are in it twice. */
    warnings: string[];
    /** Whether the runtime was read from the cache of the work folder rather than built. */
    fromCache: boolean;
}

/** An entry point of a library that the runtime leaves out (see `Runtime.dropped`). */
export interface DroppedModule {
    /** Its specifier, `@acme/ui/charts`. */
    module: string;
    /** Why, after "is left out of the runtime of the prototypes:": `it imports chart.js, which is not installed`. */
    reason: string;
}

export interface RuntimeInput {
    project: AngularProject;
    toolchain: Toolchain;
    sources: ComponentSource[];
    config: PrototypeConfigStatic;
    workDir: WorkDir;
    /** The version of @ng-prism/prototype, part of the cache key. */
    prototypeVersion: string;
}

/** What every prototype may import from Angular. */
const ANGULAR_MODULES = ['@angular/core', '@angular/common', '@angular/common/http', '@angular/forms', '@angular/platform-browser'];
/**
 * What the runtime takes when the app has the package installed that it needs, by specifier. `platform-browser`
 * always has its `animations` entry point, which imports `@angular/animations`.
 */
const OPTIONAL_MODULES: Record<string, string> = {
    '@angular/router': '@angular/router',
    '@angular/animations': '@angular/animations',
    '@angular/platform-browser/animations': '@angular/animations'
};
const RXJS_MODULES = ['rxjs', 'rxjs/operators'];

/**
 * How packages are resolved for the browser, as the Angular CLI does for the app's build: the conditions and main
 * fields that pick the ES2022 builds of Angular and the ES2015 build of RxJS.
 */
const BROWSER_RESOLUTION = {
    platform: 'browser',
    conditions: ['es2020', 'es2015', 'module'],
    mainFields: ['es2020', 'es2015', 'browser', 'module', 'main']
} satisfies esbuild.BuildOptions;

/**
 * The esbuild options with which the runtime is built for the browser, and with which a prototype bundle has to be
 * built for it: packages resolved as the Angular CLI resolves them, ES2022, and, when the app runs with zone.js,
 * without native async/await and optional catch binding, as the Angular CLI builds such an app. zone.js cannot follow a
 * native `await`: the code after it would run outside the Angular zone, and change detection would miss it.
 */
export function browserBuildOptions(zone: boolean): esbuild.BuildOptions {
    return { ...BROWSER_RESOLUTION, target: 'es2022', ...(zone && { supported: { 'async-await': false, 'optional-catch-binding': false } }) };
}

/** The folder of a package in a path below `node_modules`: `…/node_modules/name` or `…/node_modules/@scope/name`. */
const PACKAGE_DIR = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/;

/**
 * Builds the runtime of the prototypes, or reads it from `cache/runtime-<key>.json` of the work folder when nothing it
 * is built from changed: the key (see `runtimeCacheKey`), and every stylesheet the build read, partials included (see
 * `readCachedRuntime`). A runtime that cannot be cached is kept, with a warning.
 *
 * The bundle holds Angular (`@angular/core`, `common`, `common/http`, `forms`, `platform-browser`, and `router`,
 * `animations` and `platform-browser/animations` when installed), RxJS, every entry point of the libraries and the
 * modules their setup names; first the polyfills of the app's build target. It is built twice: the first build
 * tells which files of `node_modules` it holds, the second exposes each of them by its key (`files`), and every entry
 * point of a package whose file it holds by its specifier (`modules`). So a package that a library and the app both use
 * (as `@angular/cdk`), and a chunk that an entry point of the app shares with one of the runtime, exist once, here.
 * Partial declarations are linked, `@ng-prism/core` gives decorators that do nothing, and the app's tsconfig `paths`
 * are not followed: the libraries come from `node_modules`.
 *
 * When the bundle does not build, each entry point of the libraries is bundled on its own, and those that do not build
 * either, as a secondary entry point with an optional peer the app does not install, are left out with a warning that
 * names what they miss (`dropped`); the rest is bundled without them.
 *
 * The prototypes run with zone.js when the polyfills load it, a package `zone.js` or a file such as `src/polyfills.ts`
 * that imports it (see {@link bundlePolyfills}).
 *
 * @throws PrototypeSetupError when the bundle does not build, as when a library imports a package that is not installed,
 *         or the polyfills do not.
 */
export async function buildRuntime(input: RuntimeInput): Promise<Runtime> {
    const { project, toolchain, sources, config, workDir, prototypeVersion } = input;
    const styleFiles = [...sources.flatMap(({ styles }) => styles), ...(config.styles?.map((path) => resolveStyleEntry(path, project.root)) ?? project.styles)];
    const key = runtimeCacheKey({
        root: project.root,
        sources,
        styleFiles,
        includePaths: project.includePaths,
        polyfills: project.polyfills,
        angularVersion: toolchain.angularVersion,
        prototypeVersion
    });
    const cached = readCachedRuntime(workDir.cache, key);

    if (cached !== undefined) return { ...cached, fromCache: true };

    // esbuild resolves symlinks and names the files of a bundle relative to the real path of its working folder (on
    // macOS, the temp folder in /var is /private/var): working from the real path, both compare.
    const root = realpathSync(project.root);
    const polyfills = await bundlePolyfills(root, project.polyfills);
    const [bundle, styles] = await Promise.all([
        bundleRuntime(root, project.polyfills, polyfills.zone, toolchain, sources),
        compileGlobalStyles(styleFiles, { root: project.root, includePaths: project.includePaths })
    ]);
    const runtime = { ...bundle, css: styles.css, zone: polyfills.zone, warnings: [...bundle.warnings, ...styles.warnings] };

    try {
        writeCachedRuntime(workDir.cache, key, runtime, [...styles.loadedFiles, ...polyfills.appFiles]);
    } catch (error) {
        // The runtime is good without its cache: only the next start takes longer.
        const reason = error instanceof Error ? error.message : String(error);

        return {
            ...runtime,
            warnings: [...runtime.warnings, `The runtime of the prototypes could not be cached in ${workDir.cache} (${reason}): the next start builds it again.`],
            fromCache: false
        };
    }
    return { ...runtime, fromCache: false };
}

/** zone.js in a path of `node_modules`. */
const ZONE_JS = /[\\/]node_modules[\\/]zone\.js[\\/]/;

/**
 * Bundles the polyfills alone, to tell what they load: whether zone.js is among their files, and which files of the app
 * (not of `node_modules`) they are, whose change has to build the runtime anew.
 *
 * @throws PrototypeSetupError when they do not build, as when a polyfill names a package that is not installed.
 */
async function bundlePolyfills(root: string, polyfills: string[]): Promise<{ zone: boolean; appFiles: string[] }> {
    if (polyfills.length === 0) return { zone: false, appFiles: [] };

    let metafile: esbuild.Metafile;

    try {
        metafile = (
            await esbuild.build({
                stdin: { contents: polyfillImports(polyfills), resolveDir: root, sourcefile: 'ng-prism-polyfills.js', loader: 'js' },
                ...BROWSER_RESOLUTION,
                absWorkingDir: root,
                bundle: true,
                tsconfigRaw: {},
                write: false,
                metafile: true,
                logLevel: 'silent'
            })
        ).metafile;
    } catch (error) {
        throw new PrototypeSetupError(`The polyfills of the app's build target do not build:\n${buildErrors(error)}`);
    }

    const files = [...metafileFiles(metafile, root).keys()];

    return { zone: files.some((file) => ZONE_JS.test(file)), appFiles: files.filter((file) => !PACKAGE_DIR.test(file)) };
}

async function bundleRuntime(
    root: string,
    polyfills: string[],
    zone: boolean,
    toolchain: Toolchain,
    sources: ComponentSource[]
): Promise<Pick<Runtime, 'js' | 'modules' | 'files' | 'commonjs' | 'dropped' | 'bundledPackages' | 'warnings'>> {
    const setup = sources.flatMap((source) => source.setup);
    const installed = await resolveSpecifiers(unique(Object.values(OPTIONAL_MODULES)), root);
    const entryPoints = unique(sources.flatMap(({ runtimeModules }) => runtimeModules));
    const wanted = unique([
        ...ANGULAR_MODULES,
        ...Object.keys(OPTIONAL_MODULES).filter((specifier) => installed.has(OPTIONAL_MODULES[specifier])),
        ...RXJS_MODULES,
        ...entryPoints,
        ...setup.flatMap(({ from, args = [] }) => [from, ...args.map((arg) => arg.from)])
    ]);
    // One cache for all builds: a later one links nothing again.
    const plugins = [showcaseStubPlugin, linkerPlugin(toolchain, new Map())];
    const firstEntry = (modules: string[]): RuntimeEntryInput => ({ modules, files: new Map(), commonjs: new Set(), polyfills, zone, setup });
    let modules = wanted;
    let dropped: DroppedModule[] = [];
    let first: esbuild.Metafile;

    try {
        first = (await bundle(root, firstEntry(modules), plugins)).metafile;
    } catch (error) {
        dropped = await failingEntryPoints(root, entryPoints, zone, plugins);
        if (dropped.length === 0) throw error;
        modules = wanted.filter((module) => !dropped.some((left) => left.module === module));
        first = (await bundle(root, firstEntry(modules), plugins)).metafile;
    }

    const held = nodeModulesFiles(first, root);
    const exposed = unique([...modules, ...(await entryPointsIn(held, root)).sort()]);
    const { files, warnings } = shareableFiles(held);
    const commonjs = commonjsEntries(first, root, exposed, await resolveSpecifiers(exposed, root), files);
    const result = await bundle(root, { modules: exposed, files, commonjs, polyfills, zone, setup }, plugins);

    return {
        js: result.outputFiles[0].text,
        modules: exposed,
        files: [...files.keys()].sort(),
        commonjs: [...commonjs].sort(),
        dropped,
        bundledPackages: unique(nodeModulesFiles(result.metafile, root).map(packageDirOf)).sort(),
        warnings: [
            ...dropped.map(
                ({ module, reason }) =>
                    `${module} is left out of the runtime of the prototypes: ${reason}. A prototype cannot import it until the app installs what it needs.`
            ),
            ...warnings
        ]
    };
}

/**
 * The entry points that do not build on their own, each bundled alone (at the same time), with why: the package that
 * one imports and that is not installed, else esbuild's first error.
 */
async function failingEntryPoints(root: string, entryPoints: string[], zone: boolean, plugins: esbuild.Plugin[]): Promise<DroppedModule[]> {
    const outcomes = await Promise.all(
        entryPoints.map(async (module): Promise<DroppedModule | undefined> => {
            try {
                await buildBundle(root, { modules: [module], files: new Map(), commonjs: new Set(), polyfills: [], zone, setup: [] }, plugins);
                return undefined;
            } catch (error) {
                return { module, reason: whyNotBuilt(error) };
            }
        })
    );

    return outcomes.filter((outcome): outcome is DroppedModule => outcome !== undefined);
}

/** Why a bundle failed, after "is left out of the runtime of the prototypes:". */
function whyNotBuilt(error: unknown): string {
    const errors = (error as Partial<esbuild.BuildFailure>).errors ?? [];
    const missing = errors.map(({ text }) => /^Could not resolve "([^"]+)"/.exec(text)?.[1]).find((specifier) => specifier !== undefined);

    if (missing !== undefined) return `it imports ${missing}, which is not installed`;
    return `it does not build (${errors[0]?.text ?? (error instanceof Error ? error.message : String(error))})`;
}

type Bundle = esbuild.BuildResult<{ write: false; metafile: true }>;

async function bundle(root: string, entry: RuntimeEntryInput, plugins: esbuild.Plugin[]): Promise<Bundle> {
    try {
        return await buildBundle(root, entry, plugins);
    } catch (error) {
        throw new PrototypeSetupError(`The runtime of the prototypes (Angular and the libraries) does not build:\n${buildErrors(error)}`);
    }
}

/** Builds the bundle of the runtime; esbuild's failure as it is. */
function buildBundle(root: string, entry: RuntimeEntryInput, plugins: esbuild.Plugin[]): Promise<Bundle> {
    return esbuild.build({
        stdin: { contents: runtimeEntry(entry), resolveDir: root, sourcefile: 'ng-prism-runtime.js', loader: 'js' },
        ...browserBuildOptions(entry.zone),
        absWorkingDir: root,
        bundle: true,
        format: 'iife',
        minify: true,
        // Angular's errors name a class by its name: NG0201 should say DatePipe, not t.
        keepNames: true,
        legalComments: 'none',
        // No tsconfig: its `paths` could send a library to its sources in the workspace instead of the package.
        tsconfigRaw: {},
        write: false,
        metafile: true,
        logLevel: 'silent',
        plugins
    });
}

/**
 * The files a prototype can take from the runtime, by key. A key that two files of the runtime have, as when a library
 * brings a copy of a package of its own (`node_modules/lib/node_modules/dep`), is left out with a warning: an import
 * that resolves to it could mean either copy.
 */
function shareableFiles(held: string[]): { files: Map<string, string>; warnings: string[] } {
    const byKey = new Map<string, string[]>();

    for (const file of held) {
        const key = runtimeFileKey(file);

        if (key !== undefined) byKey.set(key, [...(byKey.get(key) ?? []), file]);
    }

    const files = new Map<string, string>();
    const twice = new Map<string, Set<string>>();

    for (const [key, paths] of byKey) {
        if (paths.length === 1) files.set(key, paths[0]);
        else twice.set(packageName(key), new Set([...(twice.get(packageName(key)) ?? []), ...paths.map(packageDirOf)]));
    }

    const warnings = [...twice].map(
        ([name, dirs]) =>
            `${name} is in the runtime of the prototypes twice (${[...dirs].sort().join(', ')}), as a library brings a copy of its own: a prototype takes` +
            ` none of its files from the runtime, and the code of one copy does not see the services of the other. Install one version for all (npm dedupe).`
    );

    return { files, warnings };
}

/**
 * The modules (by specifier, resolved to `moduleFiles`) and files (by key) whose file esbuild took for CommonJS in the
 * bundle of `metafile`, and the JSON files: the metafile gives those no format, and the runtime holds each as its value,
 * which is what a `require()` of it returns, and what a default import of it is.
 */
function commonjsEntries(
    metafile: esbuild.Metafile,
    root: string,
    modules: string[],
    moduleFiles: ReadonlyMap<string, string>,
    files: ReadonlyMap<string, string>
): Set<string> {
    const commonjs = new Set([...metafileFiles(metafile, root)].filter(([path, { format }]) => format === 'cjs' || path.endsWith('.json')).map(([path]) => path));

    return new Set([
        ...modules.filter((specifier) => commonjs.has(moduleFiles.get(specifier) ?? '')),
        ...[...files].filter(([, path]) => commonjs.has(path)).map(([key]) => key)
    ]);
}

/** Where esbuild finds each of `specifiers` from the app root, as the runtime build would. Unresolvable ones are left out. */
async function resolveSpecifiers(specifiers: string[], root: string): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    const resolving = Symbol('resolving');

    await esbuild.build({
        stdin: { contents: specifiers.map((specifier) => `import ${JSON.stringify(specifier)};`).join('\n'), resolveDir: root, loader: 'js' },
        ...BROWSER_RESOLUTION,
        absWorkingDir: root,
        bundle: true,
        tsconfigRaw: {},
        write: false,
        logLevel: 'silent',
        plugins: [
            {
                name: 'ng-prism-resolve-only',
                setup(build) {
                    build.onResolve({ filter: /.*/ }, async ({ path, kind, resolveDir, pluginData }) => {
                        if (pluginData === resolving) return undefined;

                        const result = await build.resolve(path, { kind, resolveDir, pluginData: resolving });

                        if (result.errors.length === 0 && !result.external) found.set(path, result.path);
                        return { path, external: true };
                    });
                }
            }
        ]
    });
    return found;
}

/** The entry points of the packages of `held` (as their `exports` name them) whose file is one of `held`. */
async function entryPointsIn(held: string[], root: string): Promise<string[]> {
    const files = new Set(held);
    const candidates = unique(held.map(packageDirOf)).flatMap(entryPointsOf);
    const resolved = await resolveSpecifiers(candidates, root);

    return candidates.filter((specifier) => files.has(resolved.get(specifier) ?? ''));
}

/** The files of the bundle below `node_modules`, absolute (see `metafileFiles`: no made-up or disabled module among them). */
function nodeModulesFiles(metafile: esbuild.Metafile, root: string): string[] {
    return [...metafileFiles(metafile, root).keys()].filter((file) => PACKAGE_DIR.test(file));
}

function packageDirOf(file: string): string {
    return PACKAGE_DIR.exec(file)?.[1] ?? file;
}

/** The package of a file key: `@scope/name` or `name`. */
function packageName(key: string): string {
    return key
        .split('/')
        .slice(0, key.startsWith('@') ? 2 : 1)
        .join('/');
}

/** The import specifiers of a package's entry points: each subpath of its `exports` without a wildcard, else its name. */
function entryPointsOf(dir: string): string[] {
    let manifest: { name?: unknown; exports?: unknown };

    try {
        manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8'));
    } catch {
        return [];
    }

    const { name, exports } = manifest;

    if (typeof name !== 'string') return [];

    const subpaths = typeof exports === 'object' && exports !== null && Object.keys(exports).some((key) => key.startsWith('.')) ? Object.keys(exports) : ['.'];

    return subpaths
        .filter((subpath) => (subpath === '.' || subpath.startsWith('./')) && subpath !== './package.json' && !subpath.includes('*'))
        .map((subpath) => (subpath === '.' ? name : `${name}${subpath.slice(1)}`));
}

function buildErrors(error: unknown): string {
    const errors = (error as Partial<esbuild.BuildFailure>).errors;

    if (!Array.isArray(errors)) return error instanceof Error ? error.message : String(error);
    return errors.map(({ text, location }) => `- ${location === null ? '' : `${location.file}:${location.line}: `}${text}`).join('\n');
}

function unique(values: string[]): string[] {
    return [...new Set(values)];
}
