import { readFileSync, statSync } from 'node:fs';
import type { Plugin } from 'esbuild';
import type { Toolchain } from '../app/toolchain.js';
import { runtimeFileKey } from './runtime-file-key.js';
import type { Runtime } from './runtime.js';

/**
 * The decorators that `@ng-prism/core` exports at runtime. A library built without ng-prism-strip still calls them, and
 * the prototypes run without the core, so {@link showcaseStubPlugin} gives each as one that does nothing. A spec
 * compares the list with the core's `src/index.ts`, so that a new decorator cannot be missed.
 */
export const SHOWCASE_DECORATORS = ['Showcase'] as const;

const STUB_NAMESPACE = 'ng-prism-showcase-stub';
/** An ES module that stands for a module or file of the runtime, at a path of {@link runtimePath}. */
const RUNTIME_NAMESPACE = 'ng-prism-runtime';
/** The object of the runtime behind it, at the same path. */
const RUNTIME_OBJECT_NAMESPACE = 'ng-prism-runtime-object';
/** A CommonJS module that stands for a CommonJS module or file of the runtime, at a path of {@link runtimePath}. */
const COMMONJS_NAMESPACE = 'ng-prism-runtime-commonjs';

/** A file that a library compiled partially carries: the linker turns these declarations into Angular's definitions. */
const PARTIAL_DECLARATION = 'ɵɵngDeclare';

/**
 * Links every JavaScript file with partial declarations (`ɵɵngDeclare…`, as libraries are published) with the Angular
 * linker of the app, run by the Babel that the toolchain found for it. `cache` keeps the linked code by path and
 * modification time, so that a second build, and every prototype after the runtime, links a file only once.
 */
export function linkerPlugin(toolchain: Toolchain, cache: Map<string, string>): Plugin {
    return {
        name: 'ng-prism-angular-linker',
        setup(build) {
            build.onLoad({ filter: /\.m?js$/, namespace: 'file' }, async ({ path }) => {
                const key = `${path}@${statSync(path).mtimeMs}`;
                const cached = cache.get(key);

                if (cached !== undefined) return { contents: cached, loader: 'js' };

                const code = readFileSync(path, 'utf-8');

                if (!code.includes(PARTIAL_DECLARATION)) return { contents: code, loader: 'js' };

                const linked = await link(toolchain, code, path);

                cache.set(key, linked);
                return { contents: linked, loader: 'js' };
            });
        }
    };
}

async function link(toolchain: Toolchain, code: string, path: string): Promise<string> {
    const result = await toolchain.babel.transformAsync(code, {
        filename: path,
        // No JIT: the prototypes have no compiler at runtime. No source mapping of templates: nothing reads it.
        plugins: [[toolchain.linkerPlugin, { linkerJitMode: false, sourceMapping: false }]],
        configFile: false,
        babelrc: false,
        // Set either way, Babel stays silent about large files such as @angular/core, which it would otherwise compact.
        compact: false,
        sourceMaps: false
    });

    if (typeof result?.code !== 'string') throw new Error(`The Angular linker returned no code for ${path}.`);
    return result.code;
}

/** Resolves `@ng-prism/core` to the decorators of {@link SHOWCASE_DECORATORS}, each one that leaves its class as it is. */
export const showcaseStubPlugin: Plugin = {
    name: 'ng-prism-showcase-stub',
    setup(build) {
        build.onResolve({ filter: /^@ng-prism\/core$/ }, ({ path }) => ({ path, namespace: STUB_NAMESPACE }));
        build.onLoad({ filter: /.*/, namespace: STUB_NAMESPACE }, () => ({
            contents: SHOWCASE_DECORATORS.map((name) => `export const ${name} = () => () => undefined;`).join('\n'),
            loader: 'js'
        }));
    }
};

/**
 * Takes what the runtime in the page holds from it instead of bundling it, so that a prototype uses the one Angular
 * and the one copy of each library there: a bare import whose specifier is in `modules` from `window.__prism.modules`,
 * and any other import whose file, resolved as usual, has a key in `files` (see {@link runtimeFileKey}) from
 * `window.__prism.files`. That covers a file the runtime reached by another way, such as a chunk that an entry point of
 * a package shares with one in the runtime.
 *
 * The importer gets each in the form bundling it would have given: an entry in `commonjs` (`Runtime.commonjs`), which
 * the runtime holds as its `module.exports`, as a CommonJS module with that `module.exports`, so that a `require()`
 * gets it and an `import` follows esbuild's rules for the importer; any other, an ES module namespace, as an ES module
 * with its default export and its named ones (live), so that a default import works from an `.mjs` file too, which
 * esbuild would otherwise hand a CommonJS stand-in as a whole.
 *
 * Takes the three lists together, as the runtime names them, so that none can be left out by mistake: without
 * `commonjs`, a default import of a CommonJS file of the runtime would be `undefined`.
 */
export function globalsPlugin(runtime: Pick<Runtime, 'modules' | 'files' | 'commonjs'>): Plugin {
    const modules = new Set(runtime.modules);
    const files = new Set(runtime.files);
    const commonjs = new Set(runtime.commonjs);
    const resolving = Symbol('resolving');
    const standIn = (table: RuntimeTable, key: string): { path: string; namespace: string } => ({
        path: runtimePath(table, key),
        namespace: commonjs.has(key) ? COMMONJS_NAMESPACE : RUNTIME_NAMESPACE
    });

    return {
        name: 'ng-prism-runtime-globals',
        setup(build) {
            build.onResolve({ filter: /.*/ }, async ({ path, kind, importer, namespace, resolveDir, pluginData }) => {
                // The import of the module's object in the ES module that stands for a runtime module.
                if (namespace === RUNTIME_NAMESPACE) return { path, namespace: RUNTIME_OBJECT_NAMESPACE };
                if (pluginData === resolving || kind === 'entry-point') return undefined;
                if (modules.has(path)) return standIn('modules', path);
                if (files.size === 0) return undefined;

                const resolved = await build.resolve(path, { kind, importer, namespace, resolveDir, pluginData: resolving });
                const key = resolved.errors.length === 0 && resolved.namespace === 'file' ? runtimeFileKey(resolved.path) : undefined;

                return key !== undefined && files.has(key) ? standIn('files', key) : undefined;
            });
            build.onLoad({ filter: /.*/, namespace: RUNTIME_NAMESPACE }, ({ path }) => ({
                contents: `import * as source from ${JSON.stringify(path)};\nexport * from ${JSON.stringify(path)};\nexport default source.default;\n`,
                loader: 'js'
            }));
            build.onLoad({ filter: /.*/, namespace: RUNTIME_OBJECT_NAMESPACE }, ({ path }) => ({ contents: runtimeObject(path, true), loader: 'js' }));
            build.onLoad({ filter: /.*/, namespace: COMMONJS_NAMESPACE }, ({ path }) => ({ contents: runtimeObject(path, false), loader: 'js' }));
        }
    };
}

type RuntimeTable = 'modules' | 'files';

/** What follows the key in the path of a stand-in: no stand-in may end in `.mjs` (or `.js`), which esbuild reads as its kind of module. */
const STAND_IN_SUFFIX = ' (runtime)';

/** The path of the stand-in for an entry of `window.__prism.modules` or `.files`: `modules:<specifier> (runtime)`. */
function runtimePath(table: RuntimeTable, key: string): string {
    return `${table}:${key}${STAND_IN_SUFFIX}`;
}

/**
 * The module of the runtime at a path of {@link runtimePath}, as a CommonJS module. An ES module namespace
 * (`namespace`) becomes an object that says it is an ES module (`__esModule`), with the property descriptors of the
 * namespace, so that its getters stay live bindings; a CommonJS module's `module.exports` stays as it is.
 */
function runtimeObject(path: string, namespace: boolean): string {
    const separator = path.indexOf(':');
    const table = path.slice(0, separator);
    const key = JSON.stringify(path.slice(separator + 1, path.length - STAND_IN_SUFFIX.length));

    return [
        `var source = window.__prism.${table}[${key}];`,
        `if (source === undefined) throw new Error("The runtime of the prototypes has no " + ${JSON.stringify(table === 'modules' ? 'module' : 'file')} + " " + ${key} + ".");`,
        namespace ? 'module.exports = Object.defineProperties({ __esModule: true }, Object.getOwnPropertyDescriptors(source));' : 'module.exports = source;',
        ''
    ].join('\n');
}
