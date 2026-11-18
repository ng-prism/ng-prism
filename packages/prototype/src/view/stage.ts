import { isStageReport, MAX_STAGE_HEIGHT, type StageLoad, type StageReport } from './stage-messages.js';
import runner from './stage-runner.js?script';

/** The widths the toolbar offers, in CSS px. */
export const STAGE_WIDTHS = { Desktop: 1280, Tablet: 768, Mobile: 375 } as const;

export type StageWidth = keyof typeof STAGE_WIDTHS;

/** How long the view waits for the stage's script to say it runs, before it says that the host keeps it from running. */
const READY_TIMEOUT_MS = 15_000;

/** The height of a stage before its content reports one: an iframe's default, so that the content never starts in a viewport of 0. */
const FIRST_HEIGHT = 150;

/**
 * The document of the stage: its own script (stage-runner.ts) at the end of the body, which then exists, and which the
 * mount empties. What would end the script element early is masked, as in the view's page (src/view-html.ts).
 */
const STAGE_DOCUMENT = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '</head>',
    '<body>',
    `<script>${runner.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--')}</script>`,
    '</body>',
    '</html>'
].join('\n');

/** The part of the view that shows the prototype, or a message in its place. */
export interface Stage {
    readonly element: HTMLElement;
    /** The width the prototype is laid out at; a stage wider than the view is scaled down to fit. */
    setWidth(width: StageWidth): void;
    /** Starts a new stage and runs `load` in it: the styles, the scripts in order, then the mount. */
    run(load: Omit<StageLoad, 'type'>): void;
    /** Shows a text in place of the prototype: a note while something loads, or an error (an alert). */
    showMessage(text: string, kind?: 'progress' | 'error'): void;
}

/**
 * The stage: an `<iframe srcdoc>` sandboxed with `allow-scripts` only, so that the prototype runs in a document of its
 * own (its media queries see the stage's width, the app's global styles reach nothing of the view) and on an origin of
 * its own (it cannot reach the view, the host or the server). Its background is the app's global styles', else white.
 *
 * The iframe is as wide as the chosen width and as high as its content, which its script reports; when the view is
 * narrower, it is scaled down with `transform: scale()`. The view's own height follows, and ext-apps reports it to the host.
 */
export function createStage(): Stage {
    const element = document.createElement('div');
    const fit = document.createElement('div');
    const viewport = document.createElement('div');
    const message = document.createElement('div');
    let frame: HTMLIFrameElement | undefined;
    let pending: Omit<StageLoad, 'type'> | undefined;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    let width: number = STAGE_WIDTHS.Desktop;
    let height = FIRST_HEIGHT;

    element.className = 'stage';
    fit.className = 'stage__fit';
    viewport.className = 'stage__viewport';
    message.className = 'stage__message';
    message.hidden = true;
    fit.append(viewport);
    element.append(message, fit);
    element.dataset['state'] = 'empty';

    function layout(): void {
        if (frame === undefined) return;

        const scale = Math.min(1, fit.clientWidth / width);

        frame.style.width = `${width}px`;
        frame.style.height = `${height}px`;
        frame.style.transform = scale < 1 ? `scale(${scale})` : '';
        viewport.style.width = `${width * scale}px`;
        viewport.style.setProperty('--stage-height', `${height * scale}px`);
    }

    function showMessage(text: string, kind: 'progress' | 'error' = 'progress'): void {
        message.hidden = false;
        message.textContent = text;
        message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
        message.dataset['kind'] = kind;
        if (kind === 'error') {
            clearTimeout(readyTimer);
            element.dataset['state'] = 'failed';
        }
    }

    function receive(report: StageReport): void {
        switch (report.kind) {
            case 'ready':
                clearTimeout(readyTimer);
                if (pending !== undefined) frame?.contentWindow?.postMessage({ type: 'prism-stage-load', ...pending } satisfies StageLoad, '*');
                pending = undefined;
                break;
            case 'height':
                // The prototype's code runs in the stage too and can post anything.
                if (!Number.isFinite(report.height)) break;
                height = Math.min(Math.max(Math.ceil(report.height), 0), MAX_STAGE_HEIGHT);
                layout();
                break;
            case 'mounted':
                message.hidden = true;
                element.dataset['state'] = 'shown';
                break;
            case 'failed':
                showMessage(report.message, 'error');
                break;
        }
    }

    window.addEventListener('message', (event) => {
        if (frame === undefined || event.source !== frame.contentWindow || !isStageReport(event.data)) return;
        receive(event.data);
    });
    new ResizeObserver(layout).observe(fit);

    return {
        element,
        setWidth(name) {
            width = STAGE_WIDTHS[name];
            layout();
        },
        run(load) {
            const next = document.createElement('iframe');

            next.title = 'Prototype';
            next.setAttribute('sandbox', 'allow-scripts');
            next.srcdoc = STAGE_DOCUMENT;
            frame = next;
            pending = load;
            height = FIRST_HEIGHT;
            element.dataset['state'] = 'loading';
            viewport.replaceChildren(next);
            layout();
            showMessage('Loading the prototype …');
            clearTimeout(readyTimer);
            readyTimer = setTimeout(
                () => showMessage('The stage of the prototype did not start: the host may not allow a frame inside the view, or its scripts.', 'error'),
                READY_TIMEOUT_MS
            );
        },
        showMessage
    };
}
