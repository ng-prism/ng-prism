/**
 * What the runtime of the prototypes sets as `window.__prism` when the view loads it: Angular and the libraries, bundled
 * and linked once (`buildRuntime`), and the function that shows a prototype. A prototype's bundle reads every module of
 * the runtime from `modules`, so that there is one Angular in the page.
 *
 * An entry of `modules` or `files` is the namespace of an ES module, or the `module.exports` of a CommonJS module or a
 * JSON file itself (those that `Runtime.commonjs` names).
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */
export interface PrismRuntimeGlobal {
    /** The modules of the runtime by their import specifier, such as `@angular/core` or an entry point of a library. */
    modules: Record<string, unknown>;
    /**
     * Every file of `node_modules` in the runtime by its key, its real path below the nearest `node_modules`, such as
     * `@angular/core/fesm2022/_pending_tasks-chunk.mjs`: a prototype takes a file from here when an import of it resolves
     * to one, so that code the runtime holds, as a chunk that two entry points of a package share, exists once.
     */
    files: Record<string, unknown>;
    /** Whether the runtime runs with zone.js, as the app does when its build target has it among its `polyfills`. */
    zone: boolean;
    /** Bootstraps the default export of `prototype` into `host`, destroying the previous app. */
    mount(prototype: Record<string, unknown>, config: Record<string, unknown> | undefined, host: HTMLElement): Promise<void>;
}
