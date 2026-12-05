/// <reference lib="dom" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ConsoleMessage, Frame, Page } from 'playwright-core';
import type { Runtime } from '../compile/runtime.js';
import { distFile } from '../dist-file.js';
import { stageDocument } from '../shared/stage-document.js';
import type { StageLoad, StageReport, StageScript } from '../view/stage-messages.js';
import { VIEW_CSP } from '../view-html.js';

/** The highest picture of a preview, in CSS px: a prototype that is higher is cut there. */
export const PREVIEW_MAX_HEIGHT = 2400;

/** How long a preview waits for the stage to mount the prototype, from the moment the stage is created, in ms. */
export const PREVIEW_MOUNT_TIMEOUT_MS = 15_000;

/** How many errors of the console and uncaught exceptions a preview reports at most, and how long each may be. */
const MAX_LOGGED_ERRORS = 10;
const MAX_ERROR_LENGTH = 200;

/** How long a preview waits for the fonts of the stage at most, before it measures and before it takes the picture. */
const FONTS_TIMEOUT_MS = 2000;

/** How long taking the picture may take. */
const SCREENSHOT_TIMEOUT_MS = 10_000;

/**
 * How long the picture of a stage that did not mount in time may take, in ms, before the stage counts as unresponsive
 * (see {@link UnresponsiveStageError}).
 */
const UNRESPONSIVE_STAGE_MS = 5000;

/**
 * The address the page that plays the view is served at, by the page itself (`page.route`): no request leaves the
 * browser, and `.invalid` resolves nowhere. Not `about:blank`: Chrome, which isolates a sandboxed iframe in a process
 * of its own, crashes when such an iframe loads in an `about:blank` page.
 */
const HOST_URL = 'https://ng-prism-preview.invalid/';

/** What `renderPreview` renders: the runtime, the app layer and the bundle of a prototype, at a width and a screen height. */
export interface PreviewInput {
    runtime: Pick<Runtime, 'js' | 'css'>;
    /** The app layer the bundle was built against (`AppLayer.js`); an empty one is not loaded, as in the view. */
    layerJs: string;
    /** The bundle of the prototype. */
    js: string;
    /** The width of the stage, in CSS px. */
    width: number;
    /** The height of the screen the stage is laid out at, in CSS px: the least the picture is high. */
    screenHeight: number;
    /** How long to wait for the mount, in ms; default {@link PREVIEW_MOUNT_TIMEOUT_MS}. */
    mountTimeoutMs?: number;
}

/** The picture of a prototype, and what the stage said while it rendered. */
export interface PreviewImage {
    /** The stage as a PNG, in CSS px (`width` × `height`). */
    png: Buffer;
    width: number;
    /** The screen height, or the height of taller content up to {@link PREVIEW_MAX_HEIGHT}. */
    height: number;
    /**
     * The height of the stage's document at the screen height (its `scrollHeight`, so at least the screen height); the
     * screen height when the stage did not mount in time, which is not measured.
     */
    contentHeight: number;
    /** Whether the content is higher than {@link PREVIEW_MAX_HEIGHT}, so that the picture leaves out its bottom. */
    cut: boolean;
    /**
     * Whether the stage did not mount the prototype in time. It may run an endless loop that the picture survived,
     * because the browser runs the stage in a process of its own (installed Chrome), so nothing was measured.
     */
    timedOut: boolean;
    /**
     * What keeps the prototype from showing as the stage reports it (or that it did not mount in time), then the
     * console errors and uncaught exceptions of every frame: each once, at most {@link MAX_ERROR_LENGTH} characters, at most
     * {@link MAX_LOGGED_ERRORS} of them.
     */
    errors: string[];
}

/**
 * The prototype did not mount in time, and its stage stopped responding, so there is no picture of it: an endless loop
 * holds the stage's main thread, and in a browser that runs the stage in the renderer of the page (Playwright's
 * Chromium) the page's as well. `errors` holds what the stage logged until then, as {@link PreviewImage.errors} does.
 * Closing the page ends the stage.
 */
export class UnresponsiveStageError extends Error {
    override readonly name = 'UnresponsiveStageError';
    readonly errors: string[];

    constructor(timeout: string, errors: string[]) {
        super(`The prototype did not mount within ${timeout} s, and its stage stopped responding, so there is no picture: it may run an endless loop.`);
        this.errors = errors;
    }
}

/** What the page that plays the view needs to start the stage. */
interface StageStart {
    srcdoc: string;
    load: StageLoad;
}

/** How the stage ended its start: the prototype is mounted, the stage reported why not, or it said nothing in time. */
type StageOutcome = { kind: 'mounted' } | { kind: 'failed'; message: string } | { kind: 'timeout' };

/**
 * The page that plays the view: nothing but the stage, an `<iframe sandbox="allow-scripts">` of `width` × `height` CSS
 * px, still empty, under the view's own policy ({@link VIEW_CSP}), which keeps the stage from navigating itself to an
 * address. The stage is in the page from the start, so that its handle is taken before any code of the prototype runs.
 */
function hostPage(width: number, height: number): string {
    return [
        '<!doctype html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        `<meta http-equiv="Content-Security-Policy" content="${VIEW_CSP}">`,
        '<title>ng-prism preview</title>',
        // An icon of its own, so that Chrome asks the address for no /favicon.ico, which would go to the network.
        '<link rel="icon" href="data:,">',
        '<style>html, body { margin: 0; overflow: hidden; } iframe { display: block; border: 0; }</style>',
        '</head>',
        '<body>',
        `<iframe sandbox="allow-scripts" title="Prototype" style="width: ${width}px; height: ${height}px"></iframe>`,
        '</body>',
        '</html>'
    ].join('\n');
}

/**
 * Renders a prototype headless, in the stage of the view itself: the stage's document with its policy and runner
 * (shared/stage-document.ts, the runner from `dist/view/stage-runner.js`), the runtime's global styles, the scripts in
 * the order the view runs them, and the mount. `page` plays the view: a page served at {@link HOST_URL} with the stage,
 * an `<iframe sandbox="allow-scripts">`, `width` wide and `screenHeight` high, to which it hands the load once the
 * runner is ready. It waits for the mount, at most `mountTimeoutMs`.
 *
 * Then it measures the stage's document, once the fonts are there and two frames are drawn. Content higher than the
 * screen grows the stage, up to {@link PREVIEW_MAX_HEIGHT}; content that grows with it takes its height from the screen
 * (`100vh`), and the stage goes back to the screen height. The picture is a screenshot of the stage alone, at its size
 * in CSS px.
 *
 * Of a stage that did not mount in time, which may hold its main thread in an endless loop, nothing but the picture is
 * asked for, and only for {@link UNRESPONSIVE_STAGE_MS}.
 *
 * @throws UnresponsiveStageError when a stage that did not mount in time gives no picture either; close the page then.
 * @throws Error when the runner cannot be read (the package is not built), or the page fails.
 */
export async function renderPreview(page: Page, input: PreviewInput): Promise<PreviewImage> {
    const { runtime, layerJs, js, width, screenHeight } = input;
    const timeoutMs = input.mountTimeoutMs ?? PREVIEW_MOUNT_TIMEOUT_MS;
    const failures: string[] = [];
    const logged = watchStageErrors(page);

    try {
        // In the order the view runs them (view/main.ts), under the same names.
        const scripts: StageScript[] = [
            { name: 'the runtime of the prototypes', js: runtime.js },
            ...(layerJs.trim() === '' ? [] : [{ name: 'the app layer', js: layerJs }]),
            { name: 'the bundle of the prototype', js }
        ];
        const load: StageLoad = { type: 'prism-stage-load', css: runtime.css, scripts, screen: { height: screenHeight, seq: 1 }, scale: 1 };

        await page.setViewportSize({ width, height: screenHeight });
        await page.route(HOST_URL, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: hostPage(width, screenHeight) }), { times: 1 });
        await page.goto(HOST_URL);

        const element = await page.$('iframe');

        if (element === null) throw new Error('The page of the preview has no stage.');

        const outcome = await startStage(page, { srcdoc: stageDocument(readStageRunner()), load }, timeoutMs);

        if (outcome.kind === 'timeout') {
            const timeout = String(Math.round(timeoutMs / 100) / 10);
            const picture = await within(element.screenshot({ type: 'png', scale: 'css', timeout: SCREENSHOT_TIMEOUT_MS }), UNRESPONSIVE_STAGE_MS);

            if (picture === undefined) throw new UnresponsiveStageError(timeout, logged.lines());
            failures.push(`The prototype did not mount within ${timeout} s.`);
            return { png: picture, width, height: screenHeight, contentHeight: screenHeight, cut: false, timedOut: true, errors: errorsOf(failures, logged.lines()) };
        }
        if (outcome.kind === 'failed') failures.push(outcome.message);

        const stage = await element.contentFrame();

        if (stage === null) throw new Error('The page of the preview lost its stage.');

        const contentHeight = await settledHeight(stage);
        let height = screenHeight;

        if (contentHeight > screenHeight) {
            height = Math.min(contentHeight, PREVIEW_MAX_HEIGHT);
            await resizeStage(page, width, height);
            // Content that grew with the stage takes its height from the screen.
            if ((await settledHeight(stage)) > contentHeight) {
                height = screenHeight;
                await resizeStage(page, width, height);
                await settledHeight(stage);
            }
        }

        const png = await element.screenshot({ type: 'png', scale: 'css', timeout: SCREENSHOT_TIMEOUT_MS });

        return { png, width, height, contentHeight, cut: contentHeight > PREVIEW_MAX_HEIGHT, timedOut: false, errors: errorsOf(failures, logged.lines()) };
    } finally {
        logged.stop();
    }
}

/** What a page logged, as a preview reports it (see {@link watchStageErrors}). */
export interface StageErrors {
    /** The errors logged until now. */
    lines(): string[];
    /** Stops listening to the page. */
    stop(): void;
}

/**
 * Listens to the console errors and uncaught exceptions of every frame of `page`, until `stop`: each once, as one line of
 * at most {@link MAX_ERROR_LENGTH} characters, and at most {@link MAX_LOGGED_ERRORS} of them.
 */
export function watchStageErrors(page: Page): StageErrors {
    const logged = new Set<string>();
    const log = (text: string): void => {
        if (logged.size < MAX_LOGGED_ERRORS) logged.add(errorLine(text));
    };
    const onPageError = (error: Error): void => log(error.message);
    const onConsole = (message: ConsoleMessage): void => {
        if (message.type() === 'error') log(message.text());
    };

    page.on('pageerror', onPageError);
    page.on('console', onConsole);
    return {
        lines: () => [...logged],
        stop() {
            page.off('pageerror', onPageError);
            page.off('console', onConsole);
        }
    };
}

/** The script of the stage, as the build writes it beside the view (scripts/build-view.mjs). */
function readStageRunner(): string {
    const file = distFile('view/stage-runner.js');

    try {
        return readFileSync(file, 'utf-8');
    } catch (error) {
        throw new Error(
            `${fileURLToPath(file)}, the script of the stage, cannot be read (${error instanceof Error ? error.message : String(error)}): build @ng-prism/prototype first (nx build prototype).`
        );
    }
}

/** Starts the stage in the page and waits until it mounted the prototype or said why not, at most `timeoutMs`. */
async function startStage(page: Page, start: StageStart, timeoutMs: number): Promise<StageOutcome> {
    return (await within(page.evaluate(runStage, start), timeoutMs)) ?? { kind: 'timeout' };
}

/**
 * In the page, as the view does it (view/stage.ts): hands the stage its document, and the load once its runner says it
 * is ready, and resolves with its report of the mount. Runs in the browser, so it refers to nothing outside itself.
 */
function runStage({ srcdoc, load }: StageStart): Promise<StageOutcome> {
    return new Promise((resolve, reject) => {
        const frame = document.querySelector('iframe');
        let loaded = false;

        if (frame === null) {
            reject(new Error('The page of the preview has no stage.'));
            return;
        }
        window.addEventListener('message', (event) => {
            const report = event.data as StageReport | null;

            if (event.source !== frame.contentWindow || typeof report !== 'object' || report === null || report.type !== 'prism-stage') return;
            if (report.kind === 'ready' && !loaded) {
                loaded = true;
                frame.contentWindow?.postMessage(load, '*');
            }
            if (report.kind === 'mounted') resolve({ kind: 'mounted' });
            if (report.kind === 'failed') resolve({ kind: 'failed', message: String(report.message) });
        });
        frame.srcdoc = srcdoc;
    });
}

/**
 * What `work` resolves with, or `undefined` when it does not settle within `ms`. Work that is left open ends with an
 * error when the page closes, which nothing waits for then.
 */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    work.catch(() => undefined);
    try {
        return await Promise.race([work, new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), ms)))]);
    } finally {
        clearTimeout(timer);
    }
}

/** Gives the stage another height, and the page the same, so that the stage is in view whole. */
async function resizeStage(page: Page, width: number, height: number): Promise<void> {
    await page.setViewportSize({ width, height });
    await page.evaluate((px) => {
        const frame = document.querySelector('iframe');

        if (frame !== null) frame.style.height = `${px}px`;
    }, height);
}

/**
 * The height of the stage's document, its `scrollHeight`, once its fonts are there (at most {@link FONTS_TIMEOUT_MS})
 * and two frames are drawn, so that what it shows is laid out.
 */
function settledHeight(stage: Frame): Promise<number> {
    return stage.evaluate(
        (fontsTimeout) =>
            Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, fontsTimeout))])
                .then(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
                .then(() => (document.scrollingElement ?? document.documentElement).scrollHeight),
        FONTS_TIMEOUT_MS
    );
}

/** The errors of a preview: what the stage reported, then what it logged that says something else. */
function errorsOf(failures: string[], logged: string[]): string[] {
    return [...failures, ...logged.filter((line) => !failures.includes(line))];
}

/** An error as one line of at most {@link MAX_ERROR_LENGTH} characters. */
function errorLine(text: string): string {
    const line = text.replace(/\s+/g, ' ').trim();

    return line.length > MAX_ERROR_LENGTH ? `${line.slice(0, MAX_ERROR_LENGTH - 1)}…` : line;
}
