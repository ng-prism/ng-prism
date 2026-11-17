import type { CatalogSetup } from '@ng-prism/core/catalog';

/** What the script of the runtime is made of. */
export interface RuntimeEntryInput {
    /** The specifiers of `window.__prism.modules`; `@angular/core` and `@angular/platform-browser` among them. */
    modules: string[];
    /** The files of `window.__prism.files`: their absolute path by key. */
    files: ReadonlyMap<string, string>;
    zone: boolean;
    /** The setup of the libraries, in the order of their catalogs. */
    setup: CatalogSetup[];
}

/**
 * The entry of the runtime's bundle: it imports zone.js first when the app has it, then every module and file, and sets
 * `window.__prism` (see `PrismRuntimeGlobal`). `mount` bootstraps the prototype as an application of its own on an
 * element in `host`, with the providers in this order: the global error listeners, change detection as in the app, the
 * setup of the libraries, the providers of `ng-prism.prototype.ts` and those of the prototype.
 */
export function runtimeEntry({ modules, files, zone, setup }: RuntimeEntryInput): string {
    const name = (specifier: string): string => `m${modules.indexOf(specifier)}`;
    const paths = [...files.values()];
    const keys = [...files.keys()];

    return `${zone ? "import 'zone.js';\n" : ''}${modules.map((specifier) => `import * as ${name(specifier)} from ${JSON.stringify(specifier)};`).join('\n')}
${paths.map((path, index) => `import * as f${index} from ${JSON.stringify(path)};`).join('\n')}
const modules = { ${modules.map((specifier) => `${JSON.stringify(specifier)}: ${name(specifier)}`).join(', ')} };
const files = { ${keys.map((key, index) => `${JSON.stringify(key)}: f${index}`).join(', ')} };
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
