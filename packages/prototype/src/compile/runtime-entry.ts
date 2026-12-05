import type { CatalogSetup } from '@ng-prism/core/catalog';

/**
 * The part of the runtime's entry that declares `modules` and `files`: an ES module by its namespace (`import * as`), a
 * CommonJS module or a JSON file by its `module.exports` itself (`require`). A prototype takes each in the same form
 * (see `globalsPlugin`), so that esbuild hands an importer what bundling the module would: a `require()` gets
 * `module.exports`, and an `import` of CommonJS follows esbuild's rules for the importer, `.mjs` ones included.
 */
export function exposeEntries({ modules, files, commonjs }: Pick<RuntimeEntryInput, 'modules' | 'files' | 'commonjs'>): string {
    const load = (name: string, specifier: string, key: string): string =>
        commonjs.has(key) ? `const ${name} = require(${JSON.stringify(specifier)});` : `import * as ${name} from ${JSON.stringify(specifier)};`;
    const keys = [...files.keys()];

    return [
        ...modules.map((specifier, index) => load(`m${index}`, specifier, specifier)),
        ...keys.map((key, index) => load(`f${index}`, files.get(key) ?? '', key)),
        `const modules = { ${modules.map((specifier, index) => `${JSON.stringify(specifier)}: m${index}`).join(', ')} };`,
        `const files = { ${keys.map((key, index) => `${JSON.stringify(key)}: f${index}`).join(', ')} };`
    ].join('\n');
}

/** What the script of the runtime is made of. */
export interface RuntimeEntryInput {
    /** The specifiers of `window.__prism.modules`; `@angular/core` and `@angular/platform-browser` among them. */
    modules: string[];
    /** The files of `window.__prism.files`: their absolute path by key. */
    files: ReadonlyMap<string, string>;
    /** The specifiers of `modules` and the keys of `files` whose module is CommonJS. */
    commonjs: ReadonlySet<string>;
    /** The `polyfills` of the build target (see `AngularProject.polyfills`), imported first, in order. */
    polyfills: string[];
    /** Whether the polyfills load zone.js, so that the prototypes run with zone-based change detection. */
    zone: boolean;
    /** The setup of the libraries, in the order of their catalogs. */
    setup: CatalogSetup[];
}

/**
 * The entry of the runtime's bundle: it imports the app's polyfills first, as the Angular CLI loads them before the app,
 * then exposes every module and file (see {@link exposeEntries}), and sets `window.__prism` (see `PrismRuntimeGlobal`). `mount` bootstraps the prototype as
 * an application of its own on an element in `host`, with the providers in this order: the global error listeners,
 * change detection as in the app, the setup of the libraries, the providers of `ng-prism.prototype.ts` and those of the
 * prototype.
 */
export function runtimeEntry({ modules, files, commonjs, polyfills, zone, setup }: RuntimeEntryInput): string {
    return `${polyfillImports(polyfills)}${exposeEntries({ modules, files, commonjs })}
const core = modules["@angular/core"];
const browser = modules["@angular/platform-browser"];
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
    files,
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
        // Created in the Angular zone, so that its event listeners and timers are too. Angular 22 does it in bootstrap()
        // itself; this does not count on it for the versions before.
        app.injector.get(core.NgZone).run(() => app.bootstrap(component, element));
    }
};
`;
}

/** The imports of the polyfills, each on a line of its own: a file by its path with forward slashes, as the Angular CLI imports it. */
export function polyfillImports(polyfills: string[]): string {
    return polyfills.map((polyfill) => `import ${JSON.stringify(polyfill.replace(/\\/g, '/'))};\n`).join('');
}
