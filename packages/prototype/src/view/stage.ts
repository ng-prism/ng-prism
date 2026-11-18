import { FRAME_HEIGHT, STAGE_WIDTHS } from '../shared/stage-widths.js';
import {
    type FramePage,
    isStageReport,
    MAX_STAGE_HEIGHT,
    MIN_STAGE_HEIGHT,
    type StageFrameUpdate,
    type StageLoad,
    type StageReport,
    type StageScale,
    type StageScreen,
    type StageScreenSize,
    type StageScript
} from './stage-messages.js';
import runner from './stage-runner.js?script';

/** The name of a width the toolbar offers (`STAGE_WIDTHS`, shared with the lift of a frame, which takes the same). */
export type StageWidth = keyof typeof STAGE_WIDTHS;

/**
 * The screen height of each width, in CSS px: the stage is laid out at it (portrait for Tablet and Mobile, so that
 * orientation media queries see that), and shown at most as high.
 */
export const SCREEN_HEIGHTS = { Desktop: 800, Tablet: 1024, Mobile: 812 } as const satisfies Record<StageWidth, number>;

/** How long the view waits for the stage's script to say it runs, before it says that the host keeps it from running. */
const READY_TIMEOUT_MS = 15_000;

/**
 * The policy of the stage: nothing it may load from the network, whatever the host's policy is (Claude Desktop sets
 * none that restricts a view), so that the code of a prototype, which runs in one document with the page of a frame,
 * can send nothing of it off the machine. Scripts and styles run inline, as the stage runs them (stage-runner.ts);
 * images and media only as `data:` and `blob:`, fonts as `data:`; no requests, no forms, no `<base>`. The view's own
 * `frame-src 'none'` (src/view-html.ts) keeps the stage from navigating itself to an address.
 */
export const STAGE_CSP =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

/**
 * The document of the stage: its policy ({@link STAGE_CSP}) first, and its own script (stage-runner.ts) at the end of
 * the body, which then exists, and which the mount empties. What would end the script element early is masked, as in
 * the view's page (src/view-html.ts).
 */
const STAGE_DOCUMENT = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${STAGE_CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '</head>',
    '<body>',
    `<script>${runner.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--')}</script>`,
    '</body>',
    '</html>'
].join('\n');

/** What a new stage runs: the runtime's styles and the scripts, and a frame around the prototype or to pick an area of. */
export interface StageRun {
    css: string;
    scripts: StageScript[];
    frame?: StageFrameInput;
}

/** A frame on the stage: a page of the app, and its area. */
export interface StageFrameInput {
    /** The page at each width (`FrameContent.widths`): the stage shows the one of its width. */
    pages: FramePage[];
    /** The area: the element the prototype replaces, or the area outlined as chosen while the designer picks one. */
    area: string;
    /** Whether the page shows around the prototype at the start (the Frame switch as it is then). */
    visible: boolean;
    /** While the designer picks an area (`show_frame`): the ids of the structure's nodes. Then nothing is mounted. */
    pick?: string[];
}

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
    /** Starts a new stage and runs `load` in it: the styles, the scripts in order, then the mount, into the area of a frame if there is one. */
    run(load: StageRun): void;
    /** Shows the frame around the prototype, or the prototype alone (the Frame switch). */
    showFrame(visible: boolean): void;
    /** Outlines another area as chosen, while the designer picks one. */
    selectArea(area: string): void;
    /** Shows a text in place of the prototype: a note while something loads, or an error (an alert). */
    showMessage(text: string, kind?: 'progress' | 'error'): void;
}

/** What the stage tells the view beyond what it shows. */
export interface StageEvents {
    /** The designer clicked an area of the frame they pick from: the id of a node of its structure. */
    picked(area: string): void;
    /** Whether the page of the width shows the area the prototype is in; without it, the prototype shows alone. */
    areaFound(found: boolean): void;
}

/**
 * The stage: an `<iframe srcdoc>` sandboxed with `allow-scripts` only, so that the prototype runs in a document of its
 * own (its media queries see the stage's width, the app's global styles reach nothing of the view) and on an origin of
 * its own (it cannot reach the view, the host or the server), with a policy that loads nothing from the network
 * ({@link STAGE_CSP}). Its background is the app's global styles', else white.
 *
 * The iframe is as wide as the chosen width and as high as its screen ({@link SCREEN_HEIGHTS}, in fullscreen what the
 * host has), always: the prototype is laid out as in a browser window of that size. The view shows its top, as high as
 * the stage's script reports (see `observeHeight`): the content's own height from 150px up, the screen height for content
 * that takes the screen or is taller (which then scrolls inside the stage). A new width or fullscreen gives the iframe
 * the new screen and tells the script; each screen has a number (`seq`), and a report measured at an earlier one is
 * dropped. When the view is narrower than the stage, it is scaled down with `transform: scale()`. The view's own height
 * follows, and ext-apps reports it to the host.
 *
 * A frame (a page of the app, see stage-frame.ts) has the screen height it was taken at at every width,
 * {@link FRAME_HEIGHT}, so that what its CSS made of the window's height fits; in fullscreen, what the host has. The
 * stage gets the page of its width, and the page of the new width when the width changes.
 */
export function createStage(events: StageEvents): Stage {
    const element = document.createElement('div');
    const fit = document.createElement('div');
    const viewport = document.createElement('div');
    const message = document.createElement('div');
    let frame: HTMLIFrameElement | undefined;
    /** The styles and scripts the stage runs once its script is ready, with the frame as `framed` has it by that time. */
    let pending: Omit<StageRun, 'frame'> | undefined;
    /** The frame of the stage that runs, and what it shows of it now, at the scale the stage was told last. */
    let framed: (StageFrameInput & { scale: number }) | undefined;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    let widthName: StageWidth = 'Desktop';
    let width: number = STAGE_WIDTHS.Desktop;
    /** The host's height for the stage in fullscreen, in px of the view. */
    let available: number | undefined;
    /** The screen the iframe has: its height, and its number, which counts each new stage and each switch. */
    let screen: StageScreenSize = { height: SCREEN_HEIGHTS.Desktop, seq: 0 };
    /** How high the view shows the stage: the height the stage reported last for the screen it has. */
    let shown: number = screen.height;
    /** The scale the stage that runs was told last. */
    let toldScale = 1;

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
        frame.style.height = `${screen.height}px`;
        frame.style.transform = factor < 1 ? `scale(${factor})` : '';
        viewport.style.width = `${width * factor}px`;
        viewport.style.setProperty('--stage-height', `${Math.min(shown, screen.height) * factor}px`);
        // Before the stage is ready, the load tells it the scale.
        if (pending === undefined && toldScale !== factor) {
            toldScale = factor;
            frame.contentWindow?.postMessage({ type: 'prism-stage-scale', scale: factor } satisfies StageScale, '*');
        }
        if (framed !== undefined && framed.scale !== factor) {
            framed.scale = factor;
            updateFrame({ scale: factor });
        }
    }

    /** The screen height of the width (of a frame, the one it was taken at), or in fullscreen what the host has below the toolbar, in CSS px of the stage. */
    function screenHeight(): number {
        if (available === undefined) return framed === undefined ? SCREEN_HEIGHTS[widthName] : FRAME_HEIGHT;

        const style = getComputedStyle(element);
        const room = available - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);

        return Math.min(Math.max(Math.floor(room / scale()), MIN_STAGE_HEIGHT), MAX_STAGE_HEIGHT);
    }

    /** Gives the iframe the screen height under a new number and tells the stage, which measures for it (unless nothing changed). */
    function applyScreen(always: boolean): void {
        const height = screenHeight();

        if (height === screen.height && !always) return;
        screen = { height, seq: screen.seq + 1 };
        if (frame === undefined) return;
        layout();
        frame.contentWindow?.postMessage({ type: 'prism-stage-screen', screen } satisfies StageScreen, '*');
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

    /** The frame's page of the width the stage has; the widest when the frame has none of it. */
    function framePage(pages: FramePage[]): FramePage {
        return pages.find((page) => page.width === width) ?? pages[0];
    }

    /** Tells the stage what changed about its frame. */
    function updateFrame(update: Omit<StageFrameUpdate, 'type'>): void {
        // Before the stage is ready, `pending` takes it all from `framed` at once.
        if (pending !== undefined) return;
        frame?.contentWindow?.postMessage({ type: 'prism-stage-frame', ...update } satisfies StageFrameUpdate, '*');
    }

    function receive(report: StageReport): void {
        switch (report.kind) {
            case 'ready': {
                clearTimeout(readyTimer);
                if (pending === undefined) break;

                toldScale = scale();

                const load: StageLoad = {
                    type: 'prism-stage-load',
                    css: pending.css,
                    scripts: pending.scripts,
                    screen,
                    scale: toldScale,
                    ...(framed !== undefined && {
                        frame: {
                            page: framePage(framed.pages),
                            area: framed.area,
                            visible: framed.visible,
                            scale: framed.scale,
                            ...(framed.pick !== undefined && { pick: framed.pick })
                        }
                    })
                };

                pending = undefined;
                frame?.contentWindow?.postMessage(load, '*');
                break;
            }
            case 'picked':
                // Only while picking, and only an area there is: the code of a prototype runs in the stage too, and can post anything.
                if (framed?.pick?.includes(report.area) === true) events.picked(report.area);
                break;
            case 'area':
                if (framed !== undefined && framed.pick === undefined) events.areaFound(report.found === true);
                break;
            case 'height':
                // Measured at an earlier screen (it crossed a switch on its way), or posted by the prototype's code, which
                // runs in the stage too and can post anything: a height for another screen, or none.
                if (report.seq !== screen.seq || !Number.isFinite(report.height)) break;
                shown = Math.min(Math.max(Math.ceil(report.height), MIN_STAGE_HEIGHT), screen.height);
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
            // The page first, so that the height measured for the new screen is that of the new page.
            if (framed !== undefined) updateFrame({ page: framePage(framed.pages) });
            layout();
            applyScreen(true);
        },
        setAvailableHeight(next) {
            available = next;
            applyScreen(false);
        },
        showFrame(visible) {
            if (framed === undefined || framed.visible === visible) return;
            framed.visible = visible;
            updateFrame({ visible });
        },
        selectArea(area) {
            if (framed === undefined || framed.area === area) return;
            framed.area = area;
            updateFrame({ area });
        },
        run(load) {
            const next = document.createElement('iframe');

            next.title = load.frame?.pick === undefined ? 'Prototype' : 'Frame';
            next.setAttribute('sandbox', 'allow-scripts');
            next.srcdoc = STAGE_DOCUMENT;
            frame = next;
            pending = { css: load.css, scripts: load.scripts };
            framed = load.frame === undefined ? undefined : { ...load.frame, scale: scale() };
            screen = { height: screenHeight(), seq: screen.seq + 1 };
            shown = screen.height;
            element.dataset['state'] = 'loading';
            viewport.replaceChildren(next);
            layout();
            showMessage(load.frame?.pick === undefined ? 'Loading the prototype …' : 'Loading the frame …');
            clearTimeout(readyTimer);
            readyTimer = setTimeout(
                () => showMessage('The stage of the prototype did not start: the host may not allow a frame inside the view, or its scripts.', 'error'),
                READY_TIMEOUT_MS
            );
        },
        showMessage
    };
}
