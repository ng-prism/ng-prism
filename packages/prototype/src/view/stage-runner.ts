/**
 * The script of the stage, the iframe the prototype runs in (see stage.ts). It is bundled on its own by
 * scripts/build-view.mjs and written into the stage's document as text, so it runs there and not in the view.
 *
 * Before anything of the app runs, it stands in for the storage that the stage's opaque origin denies, lets forms
 * submit without `allow-forms` and keeps links from navigating the stage away. Then it says it is ready, waits for the
 * view to post what to run ({@link StageLoad}), runs it in order (runtime, app layer, prototype), each as a classic
 * script, and mounts the prototype into a block of its own in the body, or into the area of a frame (stage-frame.ts).
 * A frame to pick an area of comes without scripts: the stage shows it, and nothing is mounted. What fails on the way,
 * it reports to the view, which shows it in place of the prototype. From the mount on, it reports as well how high the
 * view is to show the stage, for the screen the view gave it.
 */
import type { PrismRuntimeGlobal } from '../shared/runtime-contract.js';
import { installLinkGuard } from './link-guard.js';
import { createStageFrame, type StageFrame, type StageFrameEvents } from './stage-frame.js';
import { observeHeight, type StageHeight } from './stage-height.js';
import {
    isScale,
    isStageFrameUpdate,
    isStageLoad,
    isStageScale,
    isStageScreen,
    STAGE_ROOT_ATTRIBUTE,
    STAGE_SCALE_PROPERTY,
    type StageLoad,
    type StageReport,
    type StageScreenSize
} from './stage-messages.js';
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
installLinkGuard(stage);
appendStyle(css);

/** The errors thrown while a script ran: the browser reports them to `window`, not to the code that inserted the script. */
const thrown: unknown[] = [];
let started = false;
/** The screen the stage has now (see `StageLoad.screen`); the view sends a new one when it switches the width or fullscreen. */
let screen: StageScreenSize = { height: 0, seq: 0 };
let heights: StageHeight | undefined;
/** The frame the stage shows, if the view sent one. */
let frame: StageFrame | undefined;
/** What the frame tells the view: the area the designer clicked, and whether the page of the width shows the area. */
const FRAME_EVENTS: StageFrameEvents = {
    picked: (area) => post({ type: 'prism-stage', kind: 'picked', area }),
    areaFound: (found) => post({ type: 'prism-stage', kind: 'area', found })
};

stage.addEventListener('error', (event) => {
    thrown.push(event.error ?? event.message);
});
stage.addEventListener('message', (event) => {
    if (event.source !== stage.parent) return;
    if (isStageScreen(event.data)) {
        screen = { height: event.data.screen.height, seq: event.data.screen.seq };
        heights?.setScreen(screen);
    }
    if (isStageFrameUpdate(event.data)) frame?.update(event.data);
    if (isStageScale(event.data)) setScale(event.data.scale);
    if (!isStageLoad(event.data) || started) return;
    started = true;
    screen = { height: event.data.screen.height, seq: event.data.screen.seq };
    setScale(event.data.scale);
    void load(event.data);
});
post({ type: 'prism-stage', kind: 'ready' });

async function load({ css: runtimeCss, scripts, frame: frameLoad }: StageLoad): Promise<void> {
    if (frameLoad?.pick !== undefined) {
        const root = stageRoot();

        frame = createStageFrame(root, frameLoad, FRAME_EVENTS);
        await shown(root);
        return;
    }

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
    // The prototype goes into the root, or into the area of the frame in it.
    const root = stageRoot();

    if (frameLoad !== undefined) frame = createStageFrame(root, frameLoad, FRAME_EVENTS);
    try {
        await prism.mount(exports.prototype, exports.config, frame?.host ?? root);
    } catch (error) {
        fail(`The prototype could not be mounted: ${messageOf(error)}`);
        return;
    }
    await shown(root);
}

/**
 * The stage's root, the only element of the body, whose height decides how much of the stage the view shows (see
 * observeHeight): a block as high as its content, which holds the margins of what is in it. A `height: 100%` chain of
 * the app's global styles ends at it. The runner's script element goes.
 */
function stageRoot(): HTMLElement {
    const root = document.createElement('div');

    root.setAttribute(STAGE_ROOT_ATTRIBUTE, '');
    root.style.display = 'flow-root';
    document.body.replaceChildren(root);
    return root;
}

/** Starts the reports of the height and says that the stage shows what it was given. */
async function shown(root: HTMLElement): Promise<void> {
    // The first height before `mounted`, so that the view shows the stage at it: after what the bootstrap left for a task.
    await new Promise((resolve) => setTimeout(resolve));
    heights = observeHeight(root, screen, (height, seq) => post({ type: 'prism-stage', kind: 'height', height, seq }));
    post({ type: 'prism-stage', kind: 'mounted' });
}

/** The factor the view scales the stage down by, for what the stage draws over a prototype (stage.css). */
function setScale(scale: unknown): void {
    if (isScale(scale)) document.documentElement.style.setProperty(STAGE_SCALE_PROPERTY, String(scale));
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
