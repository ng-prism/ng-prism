/**
 * The view of the prototypes in the chat, an MCP App: one per call of `render_prototype`. It connects to the host, takes
 * the tool's result (`PrototypeView`), asks the server for the prototype's bundle (`get_prototype_bundle`) and shows it
 * live on the stage, with a toolbar (widths, hints, code, fullscreen) and the panels of the hints and the code.
 *
 * The chrome (toolbar, stage area, panels) lives in a shadow root; the prototype runs in the stage, an iframe of its own.
 * It runs in the browser only (see the ESLint rules of this folder) and is bundled by scripts/build-view.mjs.
 */
// First: before ext-apps' modules load (see the file).
import './jitless.js';
import { App } from '@modelcontextprotocol/ext-apps';
import type { PrototypeBundle, PrototypeView } from '../shared/view-protocol.js';
import { createPanels } from './panels.js';
import type { StageScript } from './stage-messages.js';
import { createStage, type StageWidth } from './stage.js';
import { applyTheme, watchSystemTheme } from './theme.js';
import { createToolbar } from './toolbar.js';
import css from './view.css';

type ToolResult = Awaited<ReturnType<App['callServerTool']>>;

const host = document.createElement('div');
const root = host.attachShadow({ mode: 'open' });
const style = document.createElement('style');
const shell = document.createElement('div');
const app = new App({ name: 'ng-prism prototype', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] });
const stage = createStage();
const panels = createPanels();
const toolbar = createToolbar({
    width: showWidth,
    panel: (name) => toolbar.showPanel(name, panels.toggle(name)),
    // The frame comes with Task 16; until then no prototype has one, and the switch stays hidden.
    frame: () => undefined,
    fullscreen: () => {
        void toggleFullscreen();
    }
});
/** Counts the results shown, so that a bundle that comes after a newer result is dropped. */
let shown = 0;
/** The display mode the host has the view in, as it said last (its context or its answer to a request). */
let displayMode = 'inline';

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

/** Shows a result of `render_prototype`: the prototype on the stage, or what the tool answered instead. */
async function show(result: ToolResult): Promise<void> {
    const count = (shown += 1);
    const view = result.structuredContent;

    if (result.isError === true || !isPrototypeView(view)) {
        stage.showMessage(textOf(result) ?? 'The tool answered without a prototype to show.', 'error');
        return;
    }

    toolbar.showTitle(view.title, view.version);
    toolbar.showHints(view.hints.length);
    toolbar.showFrame(view.frame !== undefined);
    panels.show(view);
    stage.showMessage('Loading the prototype …');

    const runtime = readRuntime();
    let bundle: PrototypeBundle;

    if (typeof runtime === 'string') {
        stage.showMessage(runtime, 'error');
        return;
    }
    try {
        const answer = await app.callServerTool({ name: 'get_prototype_bundle', arguments: { id: view.id, session: view.session } });

        if (count !== shown) return;
        if (answer.isError === true || !isBundle(answer.structuredContent)) {
            stage.showMessage(textOf(answer) ?? `The server sent no bundle of ${view.id}.`, 'error');
            return;
        }
        bundle = answer.structuredContent;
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

    stage.run({ css: runtime.css, scripts });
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
        Array.isArray(view.mocks)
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
