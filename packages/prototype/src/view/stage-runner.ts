/**
 * The script of the stage, the iframe the prototype runs in (see stage.ts). It is bundled on its own by
 * scripts/build-view.mjs and written into the stage's document as text, so it runs there and not in the view.
 *
 * Before anything of the app runs, it stands in for the storage that the stage's opaque origin denies and lets forms
 * submit without `allow-forms`. Then it says it is ready, waits for the view to post what to run ({@link StageLoad}),
 * runs it in order (runtime, app layer, prototype), each as a classic script, and mounts the prototype into the body.
 * What fails on the way, it reports to the view, which shows it in place of the prototype. It reports the height of
 * its content as well, which the view gives the iframe.
 */
import type { PrismRuntimeGlobal } from '../shared/runtime-contract.js';
import { isStageLoad, type StageLoad, type StageReport } from './stage-messages.js';
import css from './stage.css';
import { installStorageStandIns } from './storage-stand-in.js';
import { installSubmitShim } from './submit-shim.js';

interface StageWindow extends Window {
    __prism?: PrismRuntimeGlobal;
    /** What the bundle of a prototype sets: the prototype's module, and the module of `ng-prism.prototype.ts`. */
    __prismPrototype?: { prototype?: Record<string, unknown>; config?: Record<string, unknown> };
}

const stage = window as StageWindow;

installStorageStandIns(stage);
installSubmitShim(document);
appendStyle(css);

/** The errors thrown while a script ran: the browser reports them to `window`, not to the code that inserted the script. */
const thrown: unknown[] = [];
let started = false;

stage.addEventListener('error', (event) => {
    thrown.push(event.error ?? event.message);
});
stage.addEventListener('message', (event) => {
    if (event.source !== stage.parent || !isStageLoad(event.data) || started) return;
    started = true;
    void load(event.data);
});
observeHeight();
post({ type: 'prism-stage', kind: 'ready' });

async function load({ css: runtimeCss, scripts }: StageLoad): Promise<void> {
    appendStyle(runtimeCss);
    for (const { name, js } of scripts) {
        const script = document.createElement('script');

        thrown.length = 0;
        script.textContent = js;
        // An inline script runs as it is inserted.
        document.head.append(script);
        if (thrown.length > 0) {
            fail(`${capitalized(name)} failed while it ran: ${messageOf(thrown[0])}`);
            return;
        }
    }

    const prism = stage.__prism;
    const exports = stage.__prismPrototype;

    if (prism === undefined) {
        fail('The runtime of the prototypes did not load: it set no window.__prism.');
        return;
    }
    if (exports?.prototype === undefined) {
        fail('The bundle of the prototype did not load: it set no window.__prismPrototype.');
        return;
    }
    try {
        await prism.mount(exports.prototype, exports.config, document.body);
        post({ type: 'prism-stage', kind: 'mounted' });
    } catch (error) {
        fail(`The prototype could not be mounted: ${messageOf(error)}`);
    }
}

/** Reports the height of the content whenever it changes, measured as `max-content`, so that it does not follow the iframe's own height. */
function observeHeight(): void {
    let reported = -1;
    let queued = false;
    const measure = (): void => {
        const root = document.documentElement;
        const height = root.style.height;

        queued = false;
        root.style.height = 'max-content';

        const measured = Math.ceil(root.getBoundingClientRect().height);

        root.style.height = height;
        if (measured !== reported) {
            reported = measured;
            post({ type: 'prism-stage', kind: 'height', height: measured });
        }
    };
    const observer = new ResizeObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(measure);
    });

    observer.observe(document.documentElement);
    observer.observe(document.body);
}

function fail(message: string): void {
    post({ type: 'prism-stage', kind: 'failed', message });
}

function post(report: StageReport): void {
    // The view's origin is opaque or unknown; what the stage reports is no secret.
    stage.parent.postMessage(report, '*');
}

function appendStyle(text: string): void {
    const style = document.createElement('style');

    style.textContent = text;
    document.head.append(style);
}

function messageOf(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    return error.name === 'Error' ? error.message : `${error.name}: ${error.message}`;
}

function capitalized(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}
