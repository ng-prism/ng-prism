import { readFileSync, statSync } from 'node:fs';
import type { Plugin } from 'esbuild';
import type { Toolchain } from '../app/toolchain.js';
import { disabledInBrowser } from './browser-field.js';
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
 * modification time, so that a second build, and every prototype after the runtime, links a file only once. A file
 * that the `browser` field of its package disables is left to esbuild, which bundles an empty module for it.
 */
export function linkerPlugin(toolchain: Toolchain, cache: Map<string, string>): Plugin {
    return {
        name: 'ng-prism-angular-linker',
        setup(build) {
            build.onLoad({ filter: /\.m?js$/, namespace: 'file' }, async ({ path }) => {
                if (disabledInBrowser(path)) return undefined;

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
 * The files of the app layer (see `AppLayer`) as a bundle takes them from `window.__prism.app.files`: the key of each by
 * its real path, and the keys whose module is CommonJS or JSON, which the layer holds as their `module.exports`.
 */
export interface LayerFiles {
    keys: ReadonlyMap<string, string>;
    commonjs: ReadonlySet<string>;
}

export interface GlobalsOptions {
    /** The app layer, whose files a prototype takes from the page as it takes those of the runtime. */
    layer?: LayerFiles;
    /** Collects the real path of each file that the bundle takes from the page rather than bundling it. */
    standIns?: Set<string>;
}

/**
 * Takes what the page holds from it instead of bundling it, so that a prototype uses the one Angular, the one copy of
 * each library and the one copy of the app's code there: a bare import whose specifier is in `modules` from
 * `window.__prism.modules`; any other file whose key is in `files` (see {@link runtimeFileKey}) from
 * `window.__prism.files`, which covers a file the runtime reached by another way, such as a chunk that an entry point of
 * a package shares with one in the runtime; and a file of the app layer (`layer`, by its real path) from
 * `window.__prism.app.files`.
 *
 * A file is taken from the page when esbuild loads it, after esbuild and the plugins after this one resolved the import
 * as usual: a stand-in at its path takes the module from the page, and its own code is not read. Deciding there, once
 * per file, rather than resolving each import a second time from within its resolution, keeps a bundle of thousands of
 * files fast (an app's prototype that reached 1,600 files took 5.5 s that way, 0.6 s this way).
 *
 * The importer gets each in the form bundling it would have given: an entry in `commonjs` (`Runtime.commonjs`,
 * `LayerFiles.commonjs`), which the page holds as its `module.exports`, as a CommonJS module with that `module.exports`,
 * so that a `require()` gets it and an `import` follows esbuild's rules for the importer; any other, an ES module
 * namespace, as an ES module with its default export and its named ones (live), so that a default import works from an
 * `.mjs` file too, which esbuild would otherwise hand a CommonJS stand-in as a whole.
 *
 * An import of an entry point that the runtime left out (`Runtime.dropped`) is an error that names it and why.
 *
 * Takes the runtime's three lists together, as the runtime names them, so that none can be left out by mistake: without
 * `commonjs`, a default import of a CommonJS file of the runtime would be `undefined`.
 */
export function globalsPlugin(
    runtime: Pick<Runtime, 'modules' | 'files' | 'commonjs'> & Partial<Pick<Runtime, 'dropped'>>,
    { layer, standIns }: GlobalsOptions = {}
): Plugin {
    const dropped = new Map((runtime.dropped ?? []).map(({ module, reason }) => [module, reason]));
    const modules = new Set(runtime.modules);
    const files = new Set(runtime.files);
    const commonjs = new Set(runtime.commonjs);

    /** Where the page holds the file at `path`, if it does. */
    function held(path: string): { table: Table; key: string; commonjs: boolean } | undefined {
        const key = files.size === 0 ? undefined : runtimeFileKey(path);

        if (key !== undefined && files.has(key)) return { table: 'files', key, commonjs: commonjs.has(key) };

        const layerKey = layer?.keys.get(path);

        return layerKey === undefined ? undefined : { table: 'app', key: layerKey, commonjs: layer?.commonjs.has(layerKey) === true };
    }

    return {
        name: 'ng-prism-runtime-globals',
        setup(build) {
            if (dropped.size > 0) {
                // Bundled here, it would fail on what it misses with a message about a file of the package.
                build.onResolve({ filter: exactly(new Set(dropped.keys())) }, ({ path, kind }) =>
                    kind === 'entry-point'
                        ? undefined
                        : {
                              errors: [
                                  {
                                      text: `${path} is left out of the runtime of the prototypes: ${dropped.get(path)}. A prototype cannot import it: leave it out, or rebuild what it shows as a mock.`
                                  }
                              ]
                          }
                );
            }
            if (modules.size > 0) {
                build.onResolve({ filter: exactly(modules) }, ({ path, kind }) =>
                    kind === 'entry-point' ? undefined : { path: runtimePath('modules', path), namespace: commonjs.has(path) ? COMMONJS_NAMESPACE : RUNTIME_NAMESPACE }
                );
            }
            // What the stand-in at a file's own path imports, and the import of the module's object in the ES module that
            // stands for a module of the page.
            build.onResolve({ filter: PAGE_IMPORT }, ({ path }) => ({ path: path.slice(PAGE_PREFIX.length), namespace: RUNTIME_NAMESPACE }));
            build.onResolve({ filter: /.*/, namespace: RUNTIME_NAMESPACE }, ({ path }) => ({ path, namespace: RUNTIME_OBJECT_NAMESPACE }));
            if (files.size > 0 || (layer !== undefined && layer.keys.size > 0)) {
                build.onLoad({ filter: SOURCE_FILE, namespace: 'file' }, ({ path }) => {
                    const file = held(path);

                    if (file === undefined) return undefined;

                    const target = JSON.stringify(PAGE_PREFIX + runtimePath(file.table, file.key));

                    standIns?.add(path);
                    // A CommonJS stand-in can sit at the file's path. An ES module one imports the one in its own namespace:
                    // at a path that ends in .mjs, or in a package of type module, esbuild would hand it the object of the
                    // page by Node's rules, with the whole object as its default export.
                    return {
                        contents: file.commonjs
                            ? runtimeObject(runtimePath(file.table, file.key), false)
                            : `export * from ${target};\nexport { default } from ${target};\n`,
                        loader: 'js'
                    };
                });
            }
            build.onLoad({ filter: /.*/, namespace: RUNTIME_NAMESPACE }, ({ path }) => ({
                contents: `import * as source from ${JSON.stringify(path)};\nexport * from ${JSON.stringify(path)};\nexport default source.default;\n`,
                loader: 'js'
            }));
            build.onLoad({ filter: /.*/, namespace: RUNTIME_OBJECT_NAMESPACE }, ({ path }) => ({ contents: runtimeObject(path, true), loader: 'js' }));
            build.onLoad({ filter: /.*/, namespace: COMMONJS_NAMESPACE }, ({ path }) => ({ contents: runtimeObject(path, false), loader: 'js' }));
        }
    };
}

/** The registries of the page: `window.__prism.modules` and `.files` of the runtime, `window.__prism.app.files` of the layer. */
type Table = 'modules' | 'files' | 'app';

/** Where each table is in the page, and what the error says when it lacks an entry. */
const TABLES: Record<Table, { object: string; missing: string }> = {
    modules: { object: 'window.__prism.modules', missing: 'The runtime of the prototypes has no module ' },
    files: { object: 'window.__prism.files', missing: 'The runtime of the prototypes has no file ' },
    app: { object: '(window.__prism.app || { files: {} }).files', missing: 'The app layer of the prototypes (window.__prism.app) has no file ' }
};

/** The files a stand-in can take the place of: the JavaScript and JSON of packages, and the app's TypeScript. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json)$/;

/** What the stand-in at a file's own path imports the module of the page by: `ng-prism-page:` and a {@link runtimePath}. */
const PAGE_PREFIX = 'ng-prism-page:';
const PAGE_IMPORT = /^ng-prism-page:/;

/** What follows the key in the path of a stand-in: no stand-in may end in `.mjs` (or `.js`), which esbuild reads as its kind of module. */
const STAND_IN_SUFFIX = ' (runtime)';

/** The path of the stand-in for an entry of a table of the page: `modules:<specifier> (runtime)`, `app:<key> (runtime)`. */
function runtimePath(table: Table, key: string): string {
    return `${table}:${key}${STAND_IN_SUFFIX}`;
}

/**
 * The module of the page at a path of {@link runtimePath}, as a CommonJS module. An ES module namespace (`namespace`)
 * becomes an object that says it is an ES module (`__esModule`), with the property descriptors of the namespace, so that
 * its getters stay live bindings; a CommonJS module's `module.exports` stays as it is.
 */
function runtimeObject(path: string, namespace: boolean): string {
    const separator = path.indexOf(':');
    const table = TABLES[path.slice(0, separator) as Table];
    const key = JSON.stringify(path.slice(separator + 1, path.length - STAND_IN_SUFFIX.length));

    return [
        `var source = ${table.object}[${key}];`,
        `if (source === undefined) throw new Error(${JSON.stringify(table.missing)} + ${key} + ".");`,
        namespace ? 'module.exports = Object.defineProperties({ __esModule: true }, Object.getOwnPropertyDescriptors(source));' : 'module.exports = source;',
        ''
    ].join('\n');
}

/** A filter that matches each of `values` and nothing else. */
function exactly(values: Iterable<string>): RegExp {
    return new RegExp(`^(?:${[...values].map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`);
}
