/**
 * The view of the prototypes in the chat, an MCP App: one per call of `render_prototype` or `show_frame`. It connects to
 * the host and takes the tool's result. For a prototype (`PrototypeView`), it asks the server for the prototype's bundle
 * (`get_prototype_bundle`) and shows it live on the stage, with a toolbar (widths, hints, code, fullscreen) and the
 * panels of the hints and the code; for a prototype in a frame, it asks for the frame's page as well (`get_frame`) and
 * shows the prototype in its area, with the Frame switch. For a frame (`FrameView`), it shows the page for the designer
 * to pick the area a prototype replaces, with Larger, Smaller and Fits, which saves it (`save_frame_area`).
 *
 * The chrome (toolbar, stage area, panels) lives in a shadow root; the prototype runs in the stage, an iframe of its own.
 * It runs in the browser only (see the ESLint rules of this folder) and is bundled by scripts/build-view.mjs.
 */
// First: before ext-apps' modules load (see the file).
import './jitless.js';
import { App } from '@modelcontextprotocol/ext-apps';
import type { FrameContent, FrameView, PrototypeBundle, PrototypeView } from '../shared/view-protocol.js';
import { createFrameAreas, type FrameAreas } from './frame-areas.js';
import { createPanels } from './panels.js';
import type { StageScript } from './stage-messages.js';
import { createStage, type StageWidth } from './stage.js';
import { applyTheme, watchSystemTheme } from './theme.js';
import { type AreaStep, createToolbar } from './toolbar.js';
import css from './view.css';

type ToolResult = Awaited<ReturnType<App['callServerTool']>>;

/** A frame the designer picks an area of: its areas, the one chosen, and the one saved from this view. */
interface Picking {
    name: string;
    areas: FrameAreas;
    area: string;
    saved?: string;
}

const host = document.createElement('div');
const root = host.attachShadow({ mode: 'open' });
const style = document.createElement('style');
const shell = document.createElement('div');
const app = new App({ name: 'ng-prism prototype', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] });
const stage = createStage({ picked: selectArea });
const panels = createPanels();
const toolbar = createToolbar({
    width: showWidth,
    panel: (name) => toolbar.showPanel(name, panels.toggle(name)),
    frame: toggleFrame,
    area: (step) => {
        void stepArea(step);
    },
    fullscreen: () => {
        void toggleFullscreen();
    }
});
/** Counts the results shown, so that a bundle that comes after a newer result is dropped. */
let shown = 0;
/** The display mode the host has the view in, as it said last (its context or its answer to a request). */
let displayMode = 'inline';
/** The frame shown to pick an area of, if the result is one. */
let picking: Picking | undefined;
/** Whether the frame shows around the prototype (the Frame switch). */
let frameOn = true;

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

    picking = undefined;
    toolbar.showPicker(undefined);
    if (result.isError !== true && isFrameView(view)) {
        await showFrameView(view, count);
        return;
    }
    if (result.isError === true || !isPrototypeView(view)) {
        stage.showMessage(textOf(result) ?? 'The tool answered without a prototype to show.', 'error');
        return;
    }

    frameOn = true;
    toolbar.showTitle(view.title, view.version);
    toolbar.showHints(view.hints.length);
    toolbar.showFrame(view.frame !== undefined, frameOn);
    panels.show(view);
    stage.showMessage('Loading the prototype …');

    const runtime = readRuntime();
    let bundle: PrototypeBundle;
    let frame: FrameContent | undefined;

    if (typeof runtime === 'string') {
        stage.showMessage(runtime, 'error');
        return;
    }
    try {
        const [answer, framed] = await Promise.all([
            app.callServerTool({ name: 'get_prototype_bundle', arguments: { id: view.id, session: view.session } }),
            view.frame === undefined ? undefined : app.callServerTool({ name: 'get_frame', arguments: { name: view.frame.name } })
        ]);

        if (count !== shown) return;
        if (answer.isError === true || !isBundle(answer.structuredContent)) {
            stage.showMessage(textOf(answer) ?? `The server sent no bundle of ${view.id}.`, 'error');
            return;
        }
        bundle = answer.structuredContent;
        if (framed !== undefined) {
            if (framed.isError === true || !isFrameContent(framed.structuredContent)) {
                stage.showMessage(textOf(framed) ?? `The server sent no page of the frame ${view.frame?.name}.`, 'error');
                return;
            }
            frame = framed.structuredContent;
        }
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

    // The area the prototype was rendered for, which the frame's own may no longer be.
    stage.run({ css: runtime.css, scripts, ...(frame !== undefined && view.frame !== undefined && { frame: { pages: frame.widths, area: view.frame.area } }) });
}

/** Shows a result of `show_frame`: the page of the frame (`get_frame`), with its area outlined, for the designer to pick another. */
async function showFrameView(view: FrameView, count: number): Promise<void> {
    let content: FrameContent;

    toolbar.showTitle(view.name);
    toolbar.showHints(undefined);
    toolbar.showFrame(false);
    stage.showMessage('Loading the frame …');
    try {
        const answer = await app.callServerTool({ name: 'get_frame', arguments: { name: view.name } });

        if (count !== shown) return;
        if (answer.isError === true || !isFrameContent(answer.structuredContent)) {
            stage.showMessage(textOf(answer) ?? `The server sent no page of the frame ${view.name}.`, 'error');
            return;
        }
        content = answer.structuredContent;
    } catch (error) {
        if (count === shown) stage.showMessage(`The frame could not be loaded: ${messageOf(error)}`, 'error');
        return;
    }

    const areas = createFrameAreas(content.structure);

    picking = { name: content.name, areas, area: content.area };
    showPicking();
    stage.run({ css: '', scripts: [], frame: { pages: content.widths, area: content.area, pick: areas.ids } });
}

/** Chooses `area` of the frame shown, by a click in the stage or a step of Larger or Smaller: an id of its structure. */
function selectArea(area: string): void {
    if (picking === undefined || picking.areas.node(area) === undefined) return;
    picking.area = area;
    stage.selectArea(area);
    toolbar.showStatus('');
    showPicking();
}

async function stepArea(step: AreaStep): Promise<void> {
    if (picking === undefined) return;
    if (step === 'fits') {
        await saveArea(picking);
        return;
    }

    const next = step === 'larger' ? picking.areas.larger(picking.area) : picking.areas.smaller(picking.area);

    if (next !== undefined) selectArea(next);
}

/**
 * Saves the area chosen as the frame's (`save_frame_area`), and tells the model which it is by its tag and size from
 * the structure, never by the label the stage shows, which may be a heading of the page.
 */
async function saveArea(current: Picking): Promise<void> {
    const { name, area, areas } = current;

    try {
        const answer = await app.callServerTool({ name: 'save_frame_area', arguments: { name, area } });

        if (answer.isError === true) {
            toolbar.showStatus(textOf(answer) ?? 'The area was not saved.', 'error');
            return;
        }
    } catch (error) {
        toolbar.showStatus(`The area was not saved: ${messageOf(error)}`, 'error');
        return;
    }
    current.saved = area;
    if (picking === current && current.area === area) {
        showPicking();
        toolbar.showStatus('Saved');
    }
    if (app.getHostCapabilities()?.updateModelContext === undefined) return;
    await app.updateModelContext({ content: [{ type: 'text', text: `Frame area chosen: ${areas.describe(area)}` }] }).catch(() => undefined);
}

/** Larger, Smaller and Fits as the area chosen allows them. */
function showPicking(): void {
    if (picking === undefined) return;

    const { areas, area, saved } = picking;

    toolbar.showPicker({ larger: areas.larger(area) !== undefined, smaller: areas.smaller(area) !== undefined, saved: saved === area });
}

/** The Frame switch: the frame around the prototype, or the prototype alone. */
function toggleFrame(): void {
    frameOn = !frameOn;
    stage.showFrame(frameOn);
    toolbar.showFrame(true, frameOn);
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
        stage.showMessage(`The chat did not change the display mode: ${messageOf(error)}`, 'error');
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

function isFrameContent(value: unknown): value is FrameContent {
    const content = value as Partial<FrameContent> | undefined;

    return (
        typeof content?.name === 'string' &&
        typeof content.area === 'string' &&
        typeof content.structure?.root?.id === 'string' &&
        Array.isArray(content.widths) &&
        content.widths.length > 0 &&
        content.widths.every((page) => typeof page?.width === 'number' && typeof page.html === 'string' && typeof page.css === 'string')
    );
}

function isBundle(value: unknown): value is PrototypeBundle {
    const bundle = value as Partial<PrototypeBundle> | undefined;

    return typeof bundle?.js === 'string' && typeof bundle.layer?.js === 'string';
}

function textOf(result: ToolResult): string | undefined {
    const text = result.content.find((content) => content.type === 'text');

    return text?.type === 'text' ? text.text : undefined;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
