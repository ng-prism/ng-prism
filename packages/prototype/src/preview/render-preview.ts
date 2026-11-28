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
     * What keeps the prototype from showing as the stage reports it (or that it did not mount in time), then the
     * console errors and uncaught exceptions of every frame: each once, at most {@link MAX_ERROR_LENGTH} characters, at most
     * {@link MAX_LOGGED_ERRORS} of them.
     */
    errors: string[];
}

/** What the page that plays the view needs to start the stage. */
interface StageStart {
    srcdoc: string;
    width: number;
    height: number;
    load: StageLoad;
}

/** How the stage ended its start: the prototype is mounted, the stage reported why not, or it said nothing in time. */
type StageOutcome = { kind: 'mounted' } | { kind: 'failed'; message: string } | { kind: 'timeout' };

/**
 * The page that plays the view: nothing but the stage, under the view's own policy ({@link VIEW_CSP}), which keeps the
 * stage from navigating itself to an address.
 */
const HOST_PAGE = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${VIEW_CSP}">`,
    '<title>ng-prism preview</title>',
    '<style>html, body { margin: 0; overflow: hidden; } iframe { display: block; border: 0; }</style>',
    '</head>',
    '<body></body>',
    '</html>'
].join('\n');

/**
 * Renders a prototype headless, in the stage of the view itself: the stage's document with its policy and runner
 * (shared/stage-document.ts, the runner from `dist/view/stage-runner.js`), the runtime's global styles, the scripts in
 * the order the view runs them, and the mount. `page` plays the view: a page with the stage, an
 * `<iframe sandbox="allow-scripts">`, `width` wide and `screenHeight` high, to which it hands the load once the runner
 * is ready. It waits for the mount, at most `mountTimeoutMs`.
 *
 * Then it measures the stage's document, once the fonts are there and two frames are drawn. Content higher than the
 * screen grows the stage, up to {@link PREVIEW_MAX_HEIGHT}; content that grows with it takes its height from the screen
 * (`100vh`), and the stage goes back to the screen height. The picture is a screenshot of the stage alone, at its size
 * in CSS px. A stage that did not mount in time is taken as it is.
 *
 * @throws Error when the runner cannot be read (the package is not built), or the page fails.
 */
export async function renderPreview(page: Page, input: PreviewInput): Promise<PreviewImage> {
    const { runtime, layerJs, js, width, screenHeight } = input;
    const timeoutMs = input.mountTimeoutMs ?? PREVIEW_MOUNT_TIMEOUT_MS;
    const failures: string[] = [];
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
    try {
        // In the order the view runs them (view/main.ts), under the same names.
        const scripts: StageScript[] = [
            { name: 'the runtime of the prototypes', js: runtime.js },
            ...(layerJs.trim() === '' ? [] : [{ name: 'the app layer', js: layerJs }]),
            { name: 'the bundle of the prototype', js }
        ];
        const load: StageLoad = { type: 'prism-stage-load', css: runtime.css, scripts, screen: { height: screenHeight, seq: 1 }, scale: 1 };

        await page.setViewportSize({ width, height: screenHeight });
        await page.setContent(HOST_PAGE);

        const outcome = await startStage(page, { srcdoc: stageDocument(readStageRunner()), width, height: screenHeight, load }, timeoutMs);
        const element = await page.$('iframe');
        const stage = await element?.contentFrame();

        if (element === null || stage === null || stage === undefined) throw new Error('The page of the preview lost its stage.');

        let height = screenHeight;
        let contentHeight = screenHeight;

        if (outcome.kind === 'timeout') {
            // The stage may hang: nothing more is asked of it.
            failures.push(`The prototype did not mount within ${Math.round(timeoutMs / 100) / 10} s.`);
        } else {
            if (outcome.kind === 'failed') failures.push(outcome.message);
            await settled(stage);
            contentHeight = await documentHeight(stage);
            if (contentHeight > screenHeight) {
                height = Math.min(contentHeight, PREVIEW_MAX_HEIGHT);
                await resizeStage(page, width, height);
                await settled(stage);
                // Content that grew with the stage takes its height from the screen.
                if ((await documentHeight(stage)) > contentHeight) {
                    height = screenHeight;
                    await resizeStage(page, width, height);
                    await settled(stage);
                }
            }
        }

        const png = await element.screenshot({ type: 'png', scale: 'css', timeout: SCREENSHOT_TIMEOUT_MS });

        return {
            png,
            width,
            height,
            contentHeight,
            cut: contentHeight > PREVIEW_MAX_HEIGHT,
            errors: [...failures, ...[...logged].filter((line) => !failures.includes(line))]
        };
    } finally {
        page.off('pageerror', onPageError);
        page.off('console', onConsole);
    }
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
    const outcome = page.evaluate(runStage, start);
    let timer: ReturnType<typeof setTimeout> | undefined;

    // A stage that never answers leaves the evaluation open until the page closes, which ends it with an error.
    outcome.catch(() => undefined);
    try {
        return await Promise.race([outcome, new Promise<StageOutcome>((resolve) => (timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs)))]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * In the page, as the view does it (view/stage.ts): creates the stage, hands it the load once its runner says it is
 * ready, and resolves with its report of the mount. Runs in the browser, so it refers to nothing outside itself.
 */
function runStage({ srcdoc, width, height, load }: StageStart): Promise<StageOutcome> {
    return new Promise((resolve) => {
        const frame = document.createElement('iframe');
        let loaded = false;

        frame.title = 'Prototype';
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.style.width = `${width}px`;
        frame.style.height = `${height}px`;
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
        document.body.append(frame);
    });
}

/** Gives the stage another height, and the page the same, so that the stage is in view whole. */
async function resizeStage(page: Page, width: number, height: number): Promise<void> {
    await page.setViewportSize({ width, height });
    await page.evaluate((px) => {
        const frame = document.querySelector('iframe');

        if (frame !== null) frame.style.height = `${px}px`;
    }, height);
}

/** Waits in the stage for its fonts (at most {@link FONTS_TIMEOUT_MS}) and then for two frames, so that what it shows is laid out. */
function settled(stage: Frame): Promise<void> {
    return stage.evaluate(
        (fontsTimeout) =>
            Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, fontsTimeout))]).then(
                () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
            ),
        FONTS_TIMEOUT_MS
    );
}

/** The height of the stage's document, its `scrollHeight`. */
function documentHeight(stage: Frame): Promise<number> {
    return stage.evaluate(() => (document.scrollingElement ?? document.documentElement).scrollHeight);
}

/** An error as one line of at most {@link MAX_ERROR_LENGTH} characters. */
function errorLine(text: string): string {
    const line = text.replace(/\s+/g, ' ').trim();

    return line.length > MAX_ERROR_LENGTH ? `${line.slice(0, MAX_ERROR_LENGTH - 1)}…` : line;
}
