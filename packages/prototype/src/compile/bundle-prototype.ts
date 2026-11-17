import { realpathSync } from 'node:fs';
import * as esbuild from 'esbuild';
import type { Toolchain } from '../app/toolchain.js';
import type { CompilerMessage } from './diagnostics.js';
import { globalsPlugin, linkerPlugin, showcaseStubPlugin } from './esbuild-plugins.js';
import { browserBuildOptions, type Runtime } from './runtime.js';

/** The name under which the bundle of a prototype puts its exports in the page: `window.__prismPrototype`. */
const PROTOTYPE_GLOBAL = '__prismPrototype';

export interface PrototypeBundleInput {
    /** The app root, which esbuild works from. */
    root: string;
    /** The tsconfig of the app's build target: esbuild follows its `paths` for what TypeScript leaves to it. */
    tsconfig: string;
    /** The source files whose modules the bundle exports: `prototype`, and `config` when the app has `ng-prism.prototype.ts`. */
    entries: { prototype: string; config?: string };
    /** The JavaScript that the compiler emitted for each source file of the app, by its real path. */
    emitted: ReadonlyMap<string, string>;
    /** The file that TypeScript resolves an import of a source file of the app to, with the app's options; `undefined` when none. */
    resolve(specifier: string, importer: string): string | undefined;
    /** What the bundle takes from the runtime instead of bundling it, and whether the app runs with zone.js. */
    runtime: Pick<Runtime, 'modules' | 'files' | 'commonjs' | 'zone'>;
    toolchain: Toolchain;
    /** The code the linker returned, by path and modification time, kept from one bundle to the next. */
    linked: Map<string, string>;
}

/**
 * Bundles a compiled prototype into a classic script (IIFE) that sets `window.__prismPrototype` to `{ prototype, config }`,
 * the modules of the prototype's file and of `ng-prism.prototype.ts`, which the view hands to `window.__prism.mount`.
 *
 * A source file of the app is taken as the compiler emitted it, served at its own path, as the Angular CLI does. Its
 * imports are resolved as TypeScript resolves them with the app's options: one that leads to another source file of the
 * app gets that file's emitted code, so that `paths`, `baseUrl` and `rootDirs` of the tsconfig mean what they mean to
 * the compiler. An import that TypeScript resolves to a package, or to declarations only (as `paths` that lead to a
 * plain JavaScript file with its `.d.ts` next to it), is left to esbuild, which follows the `paths` of the tsconfig for
 * the app's own files, as in the app's build, and resolves packages for the browser.
 *
 * What the runtime holds, a module by its specifier or any file by its key, is taken from it (see `globalsPlugin`); the
 * rest of `node_modules` is bundled, linked when it is compiled partially, with `@ng-prism/core` as decorators that do
 * nothing. esbuild's errors are returned as messages.
 */
export async function bundlePrototype(input: PrototypeBundleInput): Promise<{ ok: true; js: string } | { ok: false; errors: CompilerMessage[] }> {
    const { entries, runtime, toolchain, linked } = input;
    // esbuild names the files of a bundle by their real path, and the emitted code is kept by its real path.
    const root = realpathSync(input.root);
    const contents = Object.entries(entries)
        .filter((entry): entry is [string, string] => entry[1] !== undefined)
        .map(([name, file]) => `export * as ${name} from ${JSON.stringify(realpathSync(file))};`)
        .join('\n');

    try {
        const result = await esbuild.build({
            stdin: { contents, resolveDir: root, sourcefile: 'ng-prism-prototype.js', loader: 'js' },
            ...browserBuildOptions(runtime.zone),
            absWorkingDir: root,
            tsconfig: input.tsconfig,
            bundle: true,
            format: 'iife',
            globalName: PROTOTYPE_GLOBAL,
            minify: true,
            legalComments: 'none',
            write: false,
            logLevel: 'silent',
            plugins: [globalsPlugin(runtime), appSourcesPlugin(input), showcaseStubPlugin, linkerPlugin(toolchain, linked)]
        });

        return { ok: true, js: result.outputFiles[0].text };
    } catch (error) {
        return { ok: false, errors: bundleErrors(error) };
    }
}

/** Serves each source file of the app as the compiler emitted it, and resolves its imports as TypeScript does. */
function appSourcesPlugin({ emitted, resolve }: Pick<PrototypeBundleInput, 'emitted' | 'resolve'>): esbuild.Plugin {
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
