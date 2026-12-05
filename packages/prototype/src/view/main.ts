/**
 * The view of the prototypes in the chat, an MCP App: one per call of `render_prototype` or `show_frame`. It connects to
 * the host and takes the tool's result. For a prototype (`PrototypeView`), it asks the server for the prototype's bundle
 * (`get_prototype_bundle`) and shows it live on the stage, with a toolbar (widths, hints, code, fullscreen) and the
 * panels of the hints and the code; for a prototype in a frame, it asks for the frame's page as well (`get_frame`) and
 * shows the prototype in its area, with the Frame switch. For a frame (`FrameView`), it shows the page for the designer
 * to pick the area a prototype replaces (frame-picking.ts).
 *
 * The chrome (toolbar, stage area, panels) lives in a shadow root; the prototype runs in the stage, an iframe of its own.
 * It runs in the browser only (see the ESLint rules of this folder) and is bundled by scripts/build-view.mjs.
 */
// First: before ext-apps' modules load (see the file).
import './jitless.js';
import { App } from '@modelcontextprotocol/ext-apps';
import type { FrameContent, FrameView, PrototypeBundle, PrototypeView } from '../shared/view-protocol.js';
import { createFramePicking, fetchFrame } from './frame-picking.js';
import { createPanels } from './panels.js';
import type { StageScript } from './stage-messages.js';
import { createStage, type StageWidth } from './stage.js';
import { applyTheme, watchSystemTheme } from './theme.js';
import { messageOf, textOf, type ToolResult } from './tool-text.js';
import { createToolbar } from './toolbar.js';
import css from './view.css';

/** What the disabled Frame switch says at a width whose page does not show the area of the prototype. */
const AREA_MISSING = 'The page at this width does not show the area, so the prototype shows alone.';

const host = document.createElement('div');
const root = host.attachShadow({ mode: 'open' });
const style = document.createElement('style');
const shell = document.createElement('div');
const app = new App({ name: 'ng-prism prototype', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] });
const stage = createStage({ picked: (area) => picking.select(area), areaFound: showAreaFound });
const panels = createPanels();
const toolbar = createToolbar({
    width: showWidth,
    panel: (name) => toolbar.showPanel(name, panels.toggle(name)),
    frame: toggleFrame,
    area: (step) => {
        void picking.step(step);
    },
    fullscreen: () => {
        void toggleFullscreen();
    }
});
const picking = createFramePicking({ app, stage, toolbar });
/** Counts the results shown, so that a bundle that comes after a newer result is dropped. */
let shown = 0;
/** The display mode the host has the view in, as it said last (its context or its answer to a request). */
let displayMode = 'inline';
/** Whether the frame shows around the prototype (the Frame switch). */
let frameOn = true;
/** Whether the page of the width shows the area of the prototype, as the stage said last. */
let areaFound = true;

host.className = 'prism-view-host';
style.textContent = css;
shell.className = 'view';
shell.append(toolbar.element, stage.element, panels.element);
root.append(style, shell);
// The page holds nothing but the chrome, edge to edge.
document.body.style.margin = '0';
document.body.append(host);
toolbar.showTitle('Prototype');
showWidth('Desktop');
applyHost();
watchSystemTheme(applyHost);

// The handlers before connect(): the host may send the tool's input and result right after the handshake.
app.ontoolinput = ({ arguments: input }) => {
    const title = input?.['title'];
    const name = input?.['name'];

    // show_frame takes the name of a frame, render_prototype the source of a prototype.
    if (typeof input?.['source'] !== 'string' && typeof name === 'string') {
        toolbar.showTitle(name);
        stage.showMessage('Loading the frame …');
        return;
    }
    toolbar.showTitle(typeof title === 'string' && title.trim() !== '' ? title.trim() : 'Prototype');
    stage.showMessage('Compiling the prototype …');
};
app.ontoolresult = (result) => {
    void show(result);
};
app.ontoolcancelled = ({ reason }) => {
    stage.showMessage(`The prototype was not rendered: the call was cancelled${reason === undefined ? '' : ` (${reason})`}.`, 'error');
};
app.onhostcontextchanged = applyHost;
app.connect().then(applyHost, (error: unknown) => stage.showMessage(`The view could not connect to the chat: ${messageOf(error)}`, 'error'));

/** Shows a result of `render_prototype` or `show_frame`: the prototype or the frame on the stage, or what the tool answered instead. */
async function show(result: ToolResult): Promise<void> {
    const count = (shown += 1);
    const view = result.structuredContent;

    picking.clear();
    if (result.isError !== true && isFrameView(view)) {
        await picking.show(view, () => count === shown);
        return;
    }
    if (result.isError === true || !isPrototypeView(view)) {
        stage.showMessage(textOf(result) ?? 'The tool answered without a prototype to show.', 'error');
        return;
    }

    frameOn = true;
    areaFound = true;
    toolbar.showTitle(view.title, view.version);
    // The Hints panel lists the mocks as well.
    toolbar.showHints(view.hints.length + view.mocks.length);
    showFrameSwitch(view.frame !== undefined);
    panels.show(view);
    stage.showMessage('Loading the prototype …');

    const runtime = readRuntime();
    let bundle: PrototypeBundle;
    let frame: FrameContent | string | undefined;

    if (typeof runtime === 'string') {
        stage.showMessage(runtime, 'error');
        return;
    }
    try {
        // The frame's own failure does not end in an error: the prototype then shows alone.
        const [answer, framed] = await Promise.all([
            app.callServerTool({ name: 'get_prototype_bundle', arguments: { id: view.id, session: view.session } }),
            view.frame === undefined ? undefined : fetchFrame(app, view.frame.name)
        ]);

        if (count !== shown) return;
        if (answer.isError === true || !isBundle(answer.structuredContent)) {
            stage.showMessage(textOf(answer) ?? `The server sent no bundle of ${view.id}.`, 'error');
            return;
        }
        bundle = answer.structuredContent;
        frame = framed;
    } catch (error) {
        if (count === shown) stage.showMessage(`The bundle of the prototype could not be loaded: ${messageOf(error)}`, 'error');
        return;
    }

    const scripts: StageScript[] = [
        { name: 'the runtime of the prototypes', js: runtime.js },
        // The empty layer of a prototype that takes nothing from the app sets no more than an empty table.
        ...(bundle.layer.js.trim() === '' ? [] : [{ name: 'the app layer', js: bundle.layer.js }]),
        { name: 'the bundle of the prototype', js: bundle.js }
    ];

    if (typeof frame === 'string') {
        toolbar.showStatus(frame, 'error');
        showFrameSwitch(false);
    }
    // The area the prototype was rendered for, which the frame's own may no longer be; the Frame switch as it is now.
    stage.run({
        css: runtime.css,
        scripts,
        ...(typeof frame === 'object' && view.frame !== undefined && { frame: { pages: frame.widths, area: view.frame.area, visible: frameOn } })
    });
}

/** The Frame switch: the frame around the prototype, or the prototype alone. */
function toggleFrame(): void {
    frameOn = !frameOn;
    stage.showFrame(frameOn);
    showFrameSwitch(true);
}

/** The stage says whether the page of the width shows the area of the prototype: without it, the Frame switch is off. */
function showAreaFound(found: boolean): void {
    areaFound = found;
    showFrameSwitch(true);
}

/** The Frame switch, for a prototype in a frame: on or off, or disabled at a width whose page does not show the area. */
function showFrameSwitch(available: boolean): void {
    toolbar.showFrame(available ? { on: frameOn, ...(!areaFound && { unavailable: AREA_MISSING }) } : undefined);
}

/** The runtime that the server put into the page as text (see src/view-html.ts), or why it is missing. */
function readRuntime(): { js: string; css: string } | string {
    const js = document.getElementById('prism-runtime')?.textContent;

    if (js === undefined || js === null || js === '') return 'The page of the view has no runtime of the prototypes: the server sent an incomplete page.';
    return { js, css: document.getElementById('prism-runtime-css')?.textContent ?? '' };
}

function showWidth(width: StageWidth): void {
    stage.setWidth(width);
    toolbar.showWidth(width);
}

async function toggleFullscreen(): Promise<void> {
    try {
        const { mode } = await app.requestDisplayMode({ mode: displayMode === 'fullscreen' ? 'inline' : 'fullscreen' });

        showDisplayMode(mode);
    } catch (error) {
        // In the toolbar: the prototype still shows as it was.
        toolbar.showStatus(`The chat did not change the display mode: ${messageOf(error)}`, 'error');
    }
}

/** Follows the host's context: its theme and styles, whether it offers fullscreen, and the display mode it is in. */
function applyHost(): void {
    const context = app.getHostContext();

    applyTheme(host, context);
    showDisplayMode(context?.displayMode ?? displayMode);
}

/**
 * The display mode on the Fullscreen button and in the stage: in fullscreen, the stage's screen height is what the host
 * has for the view (`containerDimensions`), less the toolbar; inline, or when the host does not say, the width's.
 */
function showDisplayMode(mode: string): void {
    const context = app.getHostContext();
    const container = context?.containerDimensions;
    const containerHeight = container === undefined ? undefined : 'height' in container ? container.height : container.maxHeight;

    displayMode = mode;
    toolbar.showFullscreen(context?.availableDisplayModes?.includes('fullscreen') === true, mode === 'fullscreen');
    stage.setAvailableHeight(mode === 'fullscreen' && containerHeight !== undefined ? containerHeight - toolbar.element.getBoundingClientRect().height : undefined);
}

function isPrototypeView(value: unknown): value is PrototypeView {
    const view = value as Partial<PrototypeView> | undefined;

    return (
        view?.mode === 'prototype' &&
        typeof view.id === 'string' &&
        typeof view.session === 'string' &&
        typeof view.title === 'string' &&
        typeof view.source === 'string' &&
        Array.isArray(view.hints) &&
        Array.isArray(view.mocks) &&
        (view.frame === undefined || (typeof view.frame.name === 'string' && typeof view.frame.area === 'string'))
    );
}

function isFrameView(value: unknown): value is FrameView {
    const view = value as Partial<FrameView> | undefined;

    return view?.mode === 'frame' && typeof view.name === 'string' && typeof view.suggested === 'string';
}

function isBundle(value: unknown): value is PrototypeBundle {
    const bundle = value as Partial<PrototypeBundle> | undefined;

    return typeof bundle?.js === 'string' && typeof bundle.layer?.js === 'string';
}
