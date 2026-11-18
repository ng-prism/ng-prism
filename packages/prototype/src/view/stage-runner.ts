/**
 * The script of the stage, the iframe the prototype runs in (see stage.ts). It is bundled on its own by
 * scripts/build-view.mjs and written into the stage's document as text, so it runs there and not in the view.
 *
 * Before anything of the app runs, it stands in for the storage that the stage's opaque origin denies and lets forms
 * submit without `allow-forms`. Then it says it is ready, waits for the view to post what to run ({@link StageLoad}),
 * runs it in order (runtime, app layer, prototype), each as a classic script, and mounts the prototype into a block
 * of its own in the body. What fails on the way, it reports to the view, which shows it in place of the prototype.
 * From the mount on, it reports the height of its content as well, which the view gives the iframe.
 */
import type { PrismRuntimeGlobal } from '../shared/runtime-contract.js';
import { observeHeight, type StageHeight } from './stage-height.js';
import { isStageLoad, isStageScreen, STAGE_ROOT_ATTRIBUTE, type StageLoad, type StageReport } from './stage-messages.js';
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
installSubmitShim(stage);
appendStyle(css);

/** The errors thrown while a script ran: the browser reports them to `window`, not to the code that inserted the script. */
const thrown: unknown[] = [];
let started = false;
/** The screen height the stage has now (see `StageLoad.screen`); the view sends a new one when it switches the width. */
let screen = 0;
let heights: StageHeight | undefined;

stage.addEventListener('error', (event) => {
    thrown.push(event.error ?? event.message);
});
stage.addEventListener('message', (event) => {
    if (event.source !== stage.parent) return;
    if (isStageScreen(event.data) && Number.isFinite(event.data.height)) {
        screen = event.data.height;
        heights?.setScreen(screen);
    }
    if (!isStageLoad(event.data) || started) return;
    started = true;
    screen = event.data.screen;
    void load(event.data);
});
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
    // The element the prototype is mounted into, whose height the stage's height follows (see observeHeight): a block that
    // holds the margins of what is in it, as high as the body where that has a height. The body keeps no more than it:
    // the runner's script element goes.
    const host = document.createElement('div');

    host.setAttribute(STAGE_ROOT_ATTRIBUTE, '');
    host.style.display = 'flow-root';
    host.style.height = '100%';
    document.body.replaceChildren(host);
    try {
        await prism.mount(exports.prototype, exports.config, host);
    } catch (error) {
        fail(`The prototype could not be mounted: ${messageOf(error)}`);
        return;
    }
    // The first height before `mounted`, so that the view shows the stage at it: after what the bootstrap left for a task.
    await new Promise((resolve) => setTimeout(resolve));
    heights = observeHeight(host, screen, (height) => post({ type: 'prism-stage', kind: 'height', height }));
    post({ type: 'prism-stage', kind: 'mounted' });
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
