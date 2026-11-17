import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { CatalogSetup } from '@ng-prism/core/catalog';
import * as esbuild from 'esbuild';
import { type AngularProject, PrototypeSetupError } from '../app/angular-project.js';
import type { Toolchain } from '../app/toolchain.js';
import type { WorkDir } from '../app/work-dir.js';
import type { PrototypeConfigStatic } from '../shared/prototype-config.types.js';
import type { ComponentSource } from '../sources/component-source.js';
import { linkerPlugin, showcaseStubPlugin } from './esbuild-plugins.js';
import { compileGlobalStyles } from './global-styles.js';
import { readCachedRuntime, runtimeCacheKey, writeCachedRuntime } from './runtime-cache.js';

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
    /** Whether the runtime has zone.js and the prototypes run with zone-based change detection. */
    zone: boolean;
    /** The folder of every package whose code is in `js`, absolute, sorted. */
    bundledPackages: string[];
    /** What the user should know: styles that did not compile, assets that were left out. */
    warnings: string[];
    /** Whether the runtime was read from the cache of the work folder rather than built. */
    fromCache: boolean;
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
 * fields that pick the ES2022 builds of Angular and the ES2015 build of RxJS. A prototype bundle resolves the same way.
 */
export const BROWSER_RESOLUTION = {
    platform: 'browser',
    conditions: ['es2020', 'es2015', 'module'],
    mainFields: ['es2020', 'es2015', 'browser', 'module', 'main']
} satisfies esbuild.BuildOptions;

/** The folder of a package in a path below `node_modules`: `…/node_modules/name` or `…/node_modules/@scope/name`. */
const PACKAGE_DIR = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/;

/**
 * Builds the runtime of the prototypes, or reads it from `cache/runtime-<key>.json` of the work folder when nothing it
 * is built from changed (see `runtimeCacheKey`).
 *
 * The bundle holds Angular (`@angular/core`, `common`, `common/http`, `forms`, `platform-browser`, and `router`,
 * `animations` and `platform-browser/animations` when installed), RxJS, every entry point of the libraries and the
 * modules their setup names; zone.js first when the app has it among its polyfills. It is built twice: the second time
 * it also exposes every entry point of a package that the first bundle contains, so that a package the library and the
 * app both use (as `@angular/cdk`) exists once, here. Partial declarations are linked, `@ng-prism/core` gives
 * decorators that do nothing, and the app's tsconfig `paths` are not followed: the libraries come from `node_modules`.
 *
 * @throws PrototypeSetupError when the bundle does not build, as when a library imports a package that is not installed.
 */
export async function buildRuntime(input: RuntimeInput): Promise<Runtime> {
    const { project, toolchain, sources, config, workDir, prototypeVersion } = input;
    const styleFiles = [...sources.flatMap(({ styles }) => styles), ...(config.styles?.map((path) => resolve(project.root, path)) ?? project.styles)];
    const key = runtimeCacheKey({ root: project.root, sources, styleFiles, zone: project.zone, angularVersion: toolchain.angularVersion, prototypeVersion });
    const cached = readCachedRuntime(workDir.cache, key);

    if (cached !== undefined) return { ...cached, fromCache: true };

    const [bundle, styles] = await Promise.all([
        bundleRuntime(project, toolchain, sources),
        compileGlobalStyles(styleFiles, { root: project.root, includePaths: project.includePaths })
    ]);
    const runtime = { ...bundle, css: styles.css, zone: project.zone, warnings: styles.warnings };

    writeCachedRuntime(workDir.cache, key, runtime);
    return { ...runtime, fromCache: false };
}

async function bundleRuntime(
    project: AngularProject,
    toolchain: Toolchain,
    sources: ComponentSource[]
): Promise<{ js: string; modules: string[]; bundledPackages: string[] }> {
    // esbuild resolves symlinks and names the files of a bundle relative to the real path of its working folder (on
    // macOS, the temp folder in /var is /private/var): working from the real path, both compare.
    const root = realpathSync(project.root);
    const setup = sources.flatMap((source) => source.setup);
    const installed = await resolveSpecifiers(unique(Object.values(OPTIONAL_MODULES)), root);
    const modules = unique([
        ...ANGULAR_MODULES,
        ...Object.keys(OPTIONAL_MODULES).filter((specifier) => installed.has(OPTIONAL_MODULES[specifier])),
        ...RXJS_MODULES,
        ...sources.flatMap(({ runtimeModules }) => runtimeModules),
        ...setup.flatMap(({ from, args = [] }) => [from, ...args.map((arg) => arg.from)])
    ]);
    // One cache for both builds: the second one links nothing again.
    const plugins = [showcaseStubPlugin, linkerPlugin(toolchain, new Map())];
    const first = await bundle(root, modules, project.zone, setup, plugins);
    const shared = await entryPointsInBundle(first.metafile, root);
    const exposed = unique([...modules, ...shared.sort()]);
    const result = exposed.length === modules.length ? first : await bundle(root, exposed, project.zone, setup, plugins);

    return { js: result.outputFiles[0].text, modules: exposed, bundledPackages: [...packagesOf(result.metafile, root).keys()].sort() };
}

type Bundle = esbuild.BuildResult<{ write: false; metafile: true }>;

async function bundle(root: string, modules: string[], zone: boolean, setup: CatalogSetup[], plugins: esbuild.Plugin[]): Promise<Bundle> {
    try {
        return await esbuild.build({
            stdin: { contents: runtimeEntry(modules, zone, setup), resolveDir: root, sourcefile: 'ng-prism-runtime.js', loader: 'js' },
            ...BROWSER_RESOLUTION,
            absWorkingDir: root,
            bundle: true,
            format: 'iife',
            target: 'es2022',
            minify: true,
            legalComments: 'none',
            // No tsconfig: its `paths` could send a library to its sources in the workspace instead of the package.
            tsconfigRaw: {},
            write: false,
            metafile: true,
            logLevel: 'silent',
            plugins
        });
    } catch (error) {
        throw new PrototypeSetupError(`The runtime of the prototypes (Angular and the libraries) does not build:\n${buildErrors(error)}`);
    }
}

/**
 * The script of the runtime. `mount` bootstraps the prototype as an application of its own on an element in `host`,
 * with the providers in this order: the global error listeners, change detection as in the app, the setup of the
 * libraries (in the order of their catalogs), the providers of `ng-prism.prototype.ts` and those of the prototype.
 */
function runtimeEntry(modules: string[], zone: boolean, setup: CatalogSetup[]): string {
    const name = (specifier: string): string => `m${modules.indexOf(specifier)}`;

    return `${zone ? "import 'zone.js';\n" : ''}${modules.map((specifier) => `import * as ${name(specifier)} from ${JSON.stringify(specifier)};`).join('\n')}
const modules = { ${modules.map((specifier) => `${JSON.stringify(specifier)}: ${name(specifier)}`).join(', ')} };
const core = ${name('@angular/core')};
const browser = ${name('@angular/platform-browser')};
const ZONE = ${zone};
const SETUP = ${JSON.stringify(setup)};

function exported(from, name) {
    const module = modules[from];
    if (module === undefined || !(name in module)) {
        throw new Error('The setup of a library names ' + name + ' from ' + from + ', which the runtime of the prototypes does not have.');
    }
    return module[name];
}

let current;
let mounts = 0;

window.__prism = {
    modules,
    zone: ZONE,
    async mount(prototype, config, host) {
        const component = prototype && prototype.default;
        if (typeof component !== 'function' || !component.ɵcmp) {
            throw new Error('The prototype has no component as its default export.');
        }
        const providers = [
            ...(typeof core.provideBrowserGlobalErrorListeners === 'function' ? [core.provideBrowserGlobalErrorListeners()] : []),
            ZONE ? core.provideZoneChangeDetection({ eventCoalescing: true }) : core.provideZonelessChangeDetection(),
            ...SETUP.map(({ provider, from, args = [] }) => exported(from, provider)(...args.map((arg) => exported(arg.from, arg.name)))),
            ...((config && config.default && config.default.providers) || []),
            ...(prototype.providers || [])
        ];
        const mount = ++mounts;
        current?.destroy();
        current = undefined;
        const element = document.createElement(component.ɵcmp.selectors?.[0]?.[0] || 'ng-prism-prototype');
        host.replaceChildren(element);
        const app = await browser.createApplication({ providers });
        // A later call has taken the host meanwhile.
        if (mount !== mounts) {
            app.destroy();
            return;
        }
        current = app;
        app.bootstrap(component, element);
    }
};
`;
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

/** The entry points of the bundled packages (as their `exports` name them) whose file is in the bundle. */
async function entryPointsInBundle(metafile: esbuild.Metafile, root: string): Promise<string[]> {
    const packages = packagesOf(metafile, root);
    const files = new Set([...packages.values()].flat());
    const candidates = [...packages.keys()].flatMap(entryPointsOf);
    const resolved = await resolveSpecifiers(candidates, root);

    return candidates.filter((specifier) => files.has(resolved.get(specifier) ?? ''));
}

/** The files of the bundle by the folder of their package, for every file below `node_modules`. */
function packagesOf(metafile: esbuild.Metafile, root: string): Map<string, string[]> {
    const packages = new Map<string, string[]>();

    for (const input of Object.keys(metafile.inputs)) {
        // `<stdin>`, and `namespace:path` of a module that a plugin made up, as the stub of @ng-prism/core.
        if (input.startsWith('<') || /^[\w-]+:/.test(input)) continue;

        const file = resolve(root, input);
        const dir = PACKAGE_DIR.exec(file)?.[1];

        if (dir !== undefined) packages.set(dir, [...(packages.get(dir) ?? []), file]);
    }
    return packages;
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
