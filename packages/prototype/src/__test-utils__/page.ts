import { JSDOM, VirtualConsole } from 'jsdom';
import type { Runtime } from '../compile/runtime.js';
import type { PrismRuntimeGlobal } from '../shared/runtime-contract.js';

/** A page in jsdom with the runtime of the prototypes loaded, as the view loads it. */
export interface Page {
    dom: JSDOM;
    prism: PrismRuntimeGlobal;
    host: HTMLElement;
    /** What the page logged as an error; the rest of its console (Angular's dev mode notice) is dropped. */
    errors: string[];
}

/** Opens a page with `runtime.js` loaded and a `<main>` to mount into. Close it with `page.dom.window.close()`. */
export function openPage(runtime: Pick<Runtime, 'js'>): Page {
    const virtualConsole = new VirtualConsole();
    const errors: string[] = [];

    virtualConsole.on('error', (...args: unknown[]) => errors.push(args.map(String).join(' ')));
    virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message));

    const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole });

    runScript(dom, runtime.js);
    return {
        dom,
        prism: (dom.window as unknown as { __prism: PrismRuntimeGlobal }).__prism,
        host: dom.window.document.querySelector('main') as unknown as HTMLElement,
        errors
    };
}

/**
 * Runs `code` as a classic script of the page, as the view runs the runtime and a prototype. Not by `eval`: a bundle
 * that starts with "use strict" would keep its top-level `var __prismPrototype` to itself there.
 */
export function runScript(dom: JSDOM, code: string): void {
    const script = dom.window.document.createElement('script');

    script.textContent = code;
    dom.window.document.head.append(script);
}

/** Runs the bundle of a prototype in the page and returns what it exports, `window.__prismPrototype`. */
export function runPrototype(page: Page, js: string): Record<string, unknown> {
    runScript(page.dom, js);
    return (page.dom.window as unknown as { __prismPrototype: Record<string, unknown> }).__prismPrototype;
}

/** Lets the change detection render. */
export function rendered(page: Page): Promise<void> {
    return new Promise((resolve) => page.dom.window.setTimeout(resolve, 20));
}
