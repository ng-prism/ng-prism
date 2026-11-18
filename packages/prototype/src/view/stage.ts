import { isStageReport, MAX_STAGE_HEIGHT, MIN_STAGE_HEIGHT, type StageLoad, type StageReport, type StageScreen } from './stage-messages.js';
import runner from './stage-runner.js?script';

/** The widths the toolbar offers, in CSS px. */
export const STAGE_WIDTHS = { Desktop: 1280, Tablet: 768, Mobile: 375 } as const;

export type StageWidth = keyof typeof STAGE_WIDTHS;

/**
 * The screen height of each width, in CSS px: the stage starts at it (portrait for Tablet and Mobile, so that
 * orientation media queries start right), and keeps it for content that takes its height from the screen.
 */
export const SCREEN_HEIGHTS = { Desktop: 800, Tablet: 1024, Mobile: 812 } as const satisfies Record<StageWidth, number>;

/** How long the view waits for the stage's script to say it runs, before it says that the host keeps it from running. */
const READY_TIMEOUT_MS = 15_000;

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
    /** The width the prototype is laid out at, with its screen height; a stage wider than the view is scaled down to fit. */
    setWidth(width: StageWidth): void;
    /**
     * The height the host has for the stage in fullscreen, in px of the view, or `undefined` inline: in fullscreen it
     * replaces the screen height of the width, so that content as high as the screen fills what the host has.
     */
    setAvailableHeight(height: number | undefined): void;
    /** Starts a new stage and runs `load` in it: the styles, the scripts in order, then the mount. */
    run(load: Omit<StageLoad, 'type' | 'screen'>): void;
    /** Shows a text in place of the prototype: a note while something loads, or an error (an alert). */
    showMessage(text: string, kind?: 'progress' | 'error'): void;
}

/**
 * The stage: an `<iframe srcdoc>` sandboxed with `allow-scripts` only, so that the prototype runs in a document of its
 * own (its media queries see the stage's width, the app's global styles reach nothing of the view) and on an origin of
 * its own (it cannot reach the view, the host or the server). Its background is the app's global styles', else white.
 *
 * The iframe is as wide as the chosen width. It starts at the screen height of the width ({@link SCREEN_HEIGHTS}, in
 * fullscreen what the host has) and gets the height its script reports (see `observeHeight`): the screen height for
 * content as high as the screen, its own for other content. A new width or fullscreen gives it the new screen height
 * and tells the script, which judges the content again. When the view is narrower than the stage, it is scaled down
 * with `transform: scale()`. The view's own height follows, and ext-apps reports it to the host.
 */
export function createStage(): Stage {
    const element = document.createElement('div');
    const fit = document.createElement('div');
    const viewport = document.createElement('div');
    const message = document.createElement('div');
    let frame: HTMLIFrameElement | undefined;
    let pending: Omit<StageLoad, 'type' | 'screen'> | undefined;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    let widthName: StageWidth = 'Desktop';
    let width: number = STAGE_WIDTHS.Desktop;
    /** The host's height for the stage in fullscreen, in px of the view. */
    let available: number | undefined;
    let screen: number = SCREEN_HEIGHTS.Desktop;
    /** The iframe's height. */
    let height: number = screen;
    /** The height the stage reported last: the visible box keeps it while the iframe has a new screen height to be judged at. */
    let shown: number = screen;

    element.className = 'stage';
    fit.className = 'stage__fit';
    viewport.className = 'stage__viewport';
    message.className = 'stage__message';
    message.hidden = true;
    fit.append(viewport);
    element.append(message, fit);
    element.dataset['state'] = 'empty';

    function scale(): number {
        return fit.clientWidth > 0 ? Math.min(1, fit.clientWidth / width) : 1;
    }

    function layout(): void {
        if (frame === undefined) return;

        const factor = scale();

        frame.style.width = `${width}px`;
        frame.style.height = `${height}px`;
        frame.style.transform = factor < 1 ? `scale(${factor})` : '';
        viewport.style.width = `${width * factor}px`;
        viewport.style.setProperty('--stage-height', `${Math.min(shown, height) * factor}px`);
    }

    /** The screen height of the width, or in fullscreen what the host has below the toolbar, in CSS px of the stage. */
    function screenHeight(): number {
        if (available === undefined) return SCREEN_HEIGHTS[widthName];

        const style = getComputedStyle(element);
        const room = available - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);

        return Math.min(Math.max(Math.floor(room / scale()), MIN_STAGE_HEIGHT), MAX_STAGE_HEIGHT);
    }

    /** Gives the iframe the screen height and tells the stage, which judges its content again at it (unless nothing changed). */
    function applyScreen(always: boolean): void {
        const next = screenHeight();

        if (next === screen && !always) return;
        screen = next;
        if (frame === undefined) return;
        height = next;
        layout();
        frame.contentWindow?.postMessage({ type: 'prism-stage-screen', height: next } satisfies StageScreen, '*');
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
                if (pending !== undefined) frame?.contentWindow?.postMessage({ type: 'prism-stage-load', ...pending, screen } satisfies StageLoad, '*');
                pending = undefined;
                break;
            case 'height':
                // The prototype's code runs in the stage too and can post anything.
                if (!Number.isFinite(report.height)) break;
                height = shown = Math.min(Math.max(Math.ceil(report.height), MIN_STAGE_HEIGHT), MAX_STAGE_HEIGHT);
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
    new ResizeObserver(() => {
        // In fullscreen the screen height depends on the scale, and so on the view's width.
        applyScreen(false);
        layout();
    }).observe(fit);

    return {
        element,
        setWidth(name) {
            widthName = name;
            width = STAGE_WIDTHS[name];
            layout();
            applyScreen(true);
        },
        setAvailableHeight(next) {
            available = next;
            applyScreen(false);
        },
        run(load) {
            const next = document.createElement('iframe');

            next.title = 'Prototype';
            next.setAttribute('sandbox', 'allow-scripts');
            next.srcdoc = STAGE_DOCUMENT;
            frame = next;
            pending = load;
            screen = screenHeight();
            height = shown = screen;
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
