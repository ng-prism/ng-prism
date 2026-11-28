import type { BrowserContext, BrowserType, Page } from 'playwright-core';
import type { WorkDir } from '../app/work-dir.js';
import type { PrototypeConfigStatic } from '../shared/prototype-config.types.js';
import { FRAME_WIDTHS } from '../shared/stage-widths.js';
import { GUIDE_BAR, guideBar, showGuide } from './guide-bar.js';
import { FRAME_HEIGHT, type LiftedFrame, liftFrame } from './lift.js';

/** The Chrome window the designer takes frames in: open, closed, or busy taking one. */
export interface FrameBrowser {
    /**
     * Opens the window (once), at `url` or else the config's `frame.url`, in a tab of its own if the window is open
     * already; without either it brings the window to the front. Resolves once the page starts to load.
     *
     * @throws PageLoadError when the window is open but the page does not load; any other error when the window does not open.
     */
    open(url?: string): Promise<void>;
    status(): 'closed' | 'open' | 'taking';
    /** Called with each frame the designer takes with "Take this page". */
    onTake(listener: (frame: LiftedFrame) => void): void;
    close(): Promise<void>;
}

/**
 * The frame browser is open, but the page it was to open did not load. The message is Playwright's, which names the
 * address as it was given, query included, and may carry the colour codes of a terminal.
 */
export class PageLoadError extends Error {
    override readonly name = 'PageLoadError';
}

/** What the guide bar says once a page is taken. */
const TAKEN = 'This page is taken. Go back to the chat, or set up another page and take it too.';

/**
 * Neither Chrome nor Playwright's Chromium is on the machine: what the frame browser and the browser of the previews
 * throw then, with what to install as the message.
 */
export class MissingBrowserError extends Error {
    override readonly name = 'MissingBrowserError';

    constructor(options?: ErrorOptions) {
        super('Install Google Chrome, or run npx playwright-core install chromium', options);
    }
}

/** What a failed launch says when the browser is not installed (Chrome) or not downloaded (Playwright's Chromium). */
const MISSING_BROWSER =
    /is not found at|Executable doesn't exist|Looks like Playwright .* was just installed or updated|Please run the following command to download new browsers/i;

/**
 * The window the designer takes frames in: a visible Chrome with its own profile in `.ng-prism/prototype/browser/`,
 * which keeps a login from one session to the next, and the guide bar at the top of each page (guide-bar.ts). Its
 * button lifts the page (lift.ts) and hands the frame to the `onTake` listeners; the bar then says how it went, and a
 * take that failed is said on stderr too, in one line.
 *
 * `launch` opens the browser with the profile; the default is {@link launchChrome}.
 */
export function createFrameBrowser(input: { workDir: WorkDir; config: PrototypeConfigStatic; launch?: (profileDir: string) => Promise<BrowserContext> }): FrameBrowser {
    const launch = input.launch ?? (async (profileDir: string) => launchChrome(profileDir, (await import('playwright-core')).chromium));
    const listeners: ((frame: LiftedFrame) => void)[] = [];
    let context: BrowserContext | undefined;
    let starting: Promise<BrowserContext> | undefined;
    let taking = false;

    async function start(): Promise<BrowserContext> {
        const started = await launch(input.workDir.browser);

        started.on('close', () => {
            if (context === started) {
                context = undefined;
                taking = false;
            }
        });
        try {
            // The binding is exposed to every frame of a page: an iframe of it (a third party's, say) must not take it.
            await started.exposeBinding(GUIDE_BAR.binding, ({ page, frame }) => (frame === page.mainFrame() ? take(page) : undefined));
            await started.addInitScript(guideBar, GUIDE_BAR);
        } catch (error) {
            await started.close().catch(() => undefined);
            throw error;
        }
        // The pages open before the init script was added (the first, blank one) get the bar now.
        for (const page of started.pages()) await page.evaluate(guideBar, GUIDE_BAR).catch(() => undefined);
        context = started;
        return started;
    }

    async function take(page: Page): Promise<void> {
        if (taking) return;
        taking = true;
        try {
            const frame = await liftFrame(page, input.config.frame.redact);

            for (const listener of listeners) listener(frame);
            await page.evaluate(showGuide, { control: GUIDE_BAR.control, message: TAKEN }).catch(() => undefined);
        } catch (error) {
            const message = `This page could not be taken: ${error instanceof Error ? error.message : String(error)}`;

            // For the log of the chat client as well (stdout belongs to the protocol): a listener that cannot store the frame, say.
            process.stderr.write(`ng-prism-prototype: ${message.replace(/\s*[\r\n]+\s*/g, ' ')}\n`);
            await page.evaluate(showGuide, { control: GUIDE_BAR.control, message }).catch(() => undefined);
        } finally {
            taking = false;
        }
    }

    async function contextOf(): Promise<BrowserContext> {
        if (context !== undefined) return context;
        starting ??= start().finally(() => {
            starting = undefined;
        });
        return starting;
    }

    return {
        async open(url) {
            const browser = await contextOf();
            const target = url ?? input.config.frame.url;
            const pages = browser.pages();
            const blank = pages.find((page) => page.url() === 'about:blank');
            const page = target === undefined ? (pages[0] ?? (await browser.newPage())) : (blank ?? (await browser.newPage()));
            let failed: Error | undefined;

            if (target !== undefined) {
                await page.goto(target, { waitUntil: 'commit' }).catch((error: unknown) => {
                    failed = new PageLoadError(error instanceof Error ? error.message : String(error), { cause: error });
                });
            }
            // In front even when the page did not load: the designer can go to the app from there.
            await page.bringToFront();
            if (failed !== undefined) throw failed;
        },
        status: () => (context === undefined ? 'closed' : taking ? 'taking' : 'open'),
        onTake(listener) {
            listeners.push(listener);
        },
        async close() {
            const current = context ?? (await starting?.catch(() => undefined));

            context = undefined;
            taking = false;
            await current?.close();
        }
    };
}

/**
 * Opens the frame browser with `profileDir` as its profile: the installed Chrome, else Playwright's Chromium. Visible,
 * at the view's widest width.
 *
 * @throws MissingBrowserError when there is neither; any other failure (a profile that another Chrome uses, say) as it is.
 */
export function launchChrome(profileDir: string, chromium: Pick<BrowserType, 'launchPersistentContext'>): Promise<BrowserContext> {
    const options = { headless: false, viewport: { width: FRAME_WIDTHS[0], height: FRAME_HEIGHT } };

    return chromeOrChromium((channel) => chromium.launchPersistentContext(profileDir, channel === undefined ? options : { ...options, channel }));
}

/**
 * Starts the installed Chrome, else Playwright's Chromium: `start` with the channel `'chrome'`, and without a channel
 * when Chrome is not installed.
 *
 * @throws MissingBrowserError when there is neither; any other failure as it is.
 */
export async function chromeOrChromium<T>(start: (channel: 'chrome' | undefined) => Promise<T>): Promise<T> {
    try {
        return await start('chrome');
    } catch (error) {
        if (!isMissingBrowser(error)) throw error;
    }
    try {
        return await start(undefined);
    } catch (error) {
        if (!isMissingBrowser(error)) throw error;
        throw new MissingBrowserError({ cause: error });
    }
}

/** Whether a launch failed because the browser is not installed or not downloaded. */
export function isMissingBrowser(error: unknown): boolean {
    return error instanceof MissingBrowserError || (error instanceof Error && MISSING_BROWSER.test(error.message));
}
