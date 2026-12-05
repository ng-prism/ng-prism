import { realpathSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import * as esbuild from 'esbuild';
import type { Toolchain } from '../app/toolchain.js';
import type { CompilerMessage } from './diagnostics.js';
import { globalsPlugin, type LayerFiles, linkerPlugin, showcaseStubPlugin } from './esbuild-plugins.js';
import { metafileFiles } from './metafile-files.js';
import { browserBuildOptions, type Runtime } from './runtime.js';

/** The name under which the bundle of a prototype puts its exports in the page: `window.__prismPrototype`. */
const PROTOTYPE_GLOBAL = '__prismPrototype';

/** What every bundle of the app's code is built from: the bundle of a prototype, and the app layer (see `AppLayer`). */
export interface AppBundleInput {
    /** The app root, which esbuild works from. */
    root: string;
    /** The tsconfig of the app's build target: esbuild follows its `paths` for what TypeScript leaves to it. */
    tsconfig: string;
    /** The JavaScript that the compiler emitted for each source file of the app, by its real path. */
    emitted: ReadonlyMap<string, string>;
    /** The file that TypeScript resolves an import of a source file of the app to, with the app's options; `undefined` when none. */
    resolve(specifier: string, importer: string): string | undefined;
    /** What the bundle takes from the runtime instead of bundling it, and whether the app runs with zone.js. */
    runtime: Pick<Runtime, 'modules' | 'files' | 'commonjs' | 'zone' | 'dropped'>;
    toolchain: Toolchain;
    /** The code the linker returned, by path and modification time, kept from one bundle to the next. */
    linked: Map<string, string>;
}

/** The entry of a bundle of the app's code, a script in the app root, and what the bundle takes from the page besides the runtime. */
export interface AppBundleEntry {
    contents: string;
    /** The name of the entry, among the files esbuild names in its errors. */
    sourcefile: string;
    /** The global that the exports of the entry are put under, if any. */
    globalName?: string;
    /** The app layer whose files the bundle takes from the page rather than bundling them. */
    layer?: LayerFiles;
}

/** A file that a bundle holds itself: the size of its code as loaded, and whether it is CommonJS or JSON. */
export interface BundledFile {
    bytes: number;
    commonjs: boolean;
    /** What it imports, by real path, of the files the bundle holds and of those it takes from the page (`standIns`). */
    imports: string[];
}

/**
 * A bundle of the app's code: the script; `files`, each file it holds itself by its real path; and `standIns`, the real
 * path of each file it takes from the page. Or esbuild's errors.
 */
export type AppBundle = { ok: true; js: string; files: ReadonlyMap<string, BundledFile>; standIns: ReadonlySet<string> } | { ok: false; errors: CompilerMessage[] };

export interface PrototypeBundleInput extends AppBundleInput {
    /** The source files whose modules the bundle exports: `prototype`, and `config` when the app has `ng-prism.prototype.ts`. */
    entries: { prototype: string; config?: string };
    /** The app layer the bundle takes the app's code from, as far as it holds it. */
    layer?: LayerFiles;
}

/**
 * Bundles a compiled prototype into a classic script (IIFE) that sets `window.__prismPrototype` to `{ prototype, config }`,
 * the modules of the prototype's file and of `ng-prism.prototype.ts`, which the view hands to `window.__prism.mount`.
 * What the runtime and the app layer hold, the bundle takes from the page; it holds the prototype's file and what
 * neither has (see {@link bundleApp}).
 */
export async function bundlePrototype(input: PrototypeBundleInput): Promise<AppBundle> {
    const contents = Object.entries(input.entries)
        .filter((entry): entry is [string, string] => entry[1] !== undefined)
        .map(([name, file]) => `export * as ${name} from ${JSON.stringify(realpathSync(file))};`)
        .join('\n');

    return bundleApp(input, { contents, sourcefile: 'ng-prism-prototype.js', globalName: PROTOTYPE_GLOBAL, layer: input.layer });
}

/**
 * Bundles `entry`, a script in the app root that imports the app's code, into a classic script (IIFE).
 *
 * A source file of the app is taken as the compiler emitted it, served at its own path, as the Angular CLI does. Its
 * imports are resolved as TypeScript resolves them with the app's options: one that leads to another source file of the
 * app gets that file's emitted code, so that `paths`, `baseUrl` and `rootDirs` of the tsconfig mean what they mean to
 * the compiler. An import that TypeScript resolves to a package, or to declarations only (as `paths` that lead to a
 * plain JavaScript file with its `.d.ts` next to it), is left to esbuild, which follows the `paths` of the tsconfig for
 * the app's own files, as in the app's build, and resolves packages for the browser.
 *
 * What the runtime holds, a module by its specifier or any file by its key, and what `entry.layer` holds, is taken from
 * the page (see `globalsPlugin`); the rest of `node_modules` is bundled, linked when it is compiled partially, with
 * `@ng-prism/core` as decorators that do nothing. The names of classes and functions are kept, so that Angular's errors
 * name them (`NG0201: No provider found for DatePipe`, not `for t`). esbuild's errors are returned as messages.
 */
export async function bundleApp(input: AppBundleInput, entry: AppBundleEntry): Promise<AppBundle> {
    const { runtime, toolchain, linked } = input;
    // esbuild names the files of a bundle by their real path, and the emitted code is kept by its real path.
    const root = realpathSync(input.root);
    const standIns = new Set<string>();

    try {
        const result = await esbuild.build({
            stdin: { contents: entry.contents, resolveDir: root, sourcefile: entry.sourcefile, loader: 'js' },
            ...browserBuildOptions(runtime.zone),
            absWorkingDir: root,
            tsconfig: input.tsconfig,
            bundle: true,
            format: 'iife',
            ...(entry.globalName !== undefined && { globalName: entry.globalName }),
            minify: true,
            keepNames: true,
            legalComments: 'none',
            write: false,
            metafile: true,
            logLevel: 'silent',
            plugins: [globalsPlugin(runtime, { layer: entry.layer, standIns }), appSourcesPlugin(input), showcaseStubPlugin, linkerPlugin(toolchain, linked)]
        });
        // The files on disk (see metafileFiles), without the entry and the stand-ins.
        const own = [...metafileFiles(result.metafile, root)].filter(([path]) => path !== resolvePath(root, entry.sourcefile) && !standIns.has(path));
        const paths = new Set(own.map(([path]) => path));
        const files = new Map(
            own.map(([path, { bytes, format, imports }]) => [
                path,
                {
                    bytes,
                    commonjs: format === 'cjs' || path.endsWith('.json'),
                    imports: imports.map((imported) => resolvePath(root, imported.path)).filter((imported) => paths.has(imported) || standIns.has(imported))
                }
            ])
        );

        return { ok: true, js: result.outputFiles[0].text, files, standIns };
    } catch (error) {
        return { ok: false, errors: bundleErrors(error) };
    }
}

/** Serves each source file of the app as the compiler emitted it, and resolves its imports as TypeScript does. */
function appSourcesPlugin({ emitted, resolve }: Pick<AppBundleInput, 'emitted' | 'resolve'>): esbuild.Plugin {
    return {
        name: 'ng-prism-app-sources',
        setup(build) {
            build.onResolve({ filter: /.*/ }, ({ path, importer, namespace }) => {
                if (namespace !== 'file' || !emitted.has(importer)) return undefined;

                const file = resolve(path, importer);

                // A file of the app itself; a package, and a file TypeScript only knows by its declarations, are esbuild's.
                return file !== undefined && isAppFile(file) ? { path: realPath(file) } : undefined;
            });
            build.onLoad({ filter: /\.[cm]?tsx?$/ }, ({ path }) => {
                const code = emitted.get(path);

                if (code !== undefined) return { contents: code, loader: 'js' };
                // esbuild would strip the types and leave the Angular decorators uncompiled: a component that cannot render.
                return isAppFile(path) ? { errors: [{ text: `${path} is not part of the compilation of the prototype.` }] } : undefined;
            });
        }
    };
}

/** A source file of the app itself: no declarations, and nothing of a package. */
function isAppFile(file: string): boolean {
    return !/\.d\.[cm]?ts$/.test(file) && !/[\\/]node_modules[\\/]/.test(file);
}

function realPath(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        return path;
    }
}

/** esbuild's errors, each with the file it is in, relative to the app root as esbuild names it. */
function bundleErrors(error: unknown): CompilerMessage[] {
    const failures = (error as Partial<esbuild.BuildFailure>).errors;

    if (!Array.isArray(failures)) return [{ message: `The prototype cannot be bundled: ${error instanceof Error ? error.message : String(error)}` }];
    return failures.map(({ text, location }) => ({ message: location === null ? text : `${location.file}: ${text}` }));
}
