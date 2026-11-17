import { readFileSync, statSync } from 'node:fs';
import type { Plugin } from 'esbuild';
import type { Toolchain } from '../app/toolchain.js';

/**
 * The decorators that `@ng-prism/core` exports at runtime. A library built without ng-prism-strip still calls them, and
 * the prototypes run without the core, so {@link showcaseStubPlugin} gives each as one that does nothing. A spec
 * compares the list with the core's `src/index.ts`, so that a new decorator cannot be missed.
 */
export const SHOWCASE_DECORATORS = ['Showcase'] as const;

const STUB_NAMESPACE = 'ng-prism-showcase-stub';
const GLOBALS_NAMESPACE = 'ng-prism-runtime-module';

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
 * Takes each bare import whose specifier is in `modules` from the runtime in the page (`window.__prism.modules`)
 * instead of bundling it, so that a prototype uses the one Angular and the one copy of each library there.
 */
export function globalsPlugin(modules: ReadonlySet<string>): Plugin {
    return {
        name: 'ng-prism-runtime-globals',
        setup(build) {
            build.onResolve({ filter: /^[^./]/ }, ({ path }) => (modules.has(path) ? { path, namespace: GLOBALS_NAMESPACE } : undefined));
            build.onLoad({ filter: /.*/, namespace: GLOBALS_NAMESPACE }, ({ path }) => ({
                contents: `module.exports = window.__prism.modules[${JSON.stringify(path)}];`,
                loader: 'js'
            }));
        }
    };
}
