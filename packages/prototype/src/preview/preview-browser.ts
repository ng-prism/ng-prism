import type { Browser, BrowserType, Page } from 'playwright-core';
import { chromeOrChromium } from '../frame/browser.js';

export { MissingBrowserError } from '../frame/browser.js';

/** How long the browser of the previews stays open without a preview, in ms: five minutes. */
export const PREVIEW_IDLE_MS = 300_000;

/** The headless browser the server renders previews of prototypes in (see `renderPreview`). */
export interface PreviewBrowser {
    /**
     * Runs `use` with a page of its own, in a fresh context (no cookies, no storage, nothing of an earlier page), and
     * closes the context afterwards, also when `use` throws. Starts the browser first if it is not open.
     *
     * @throws MissingBrowserError when neither Chrome nor Playwright's Chromium is installed.
     */
    withPage<T>(use: (page: Page) => Promise<T>): Promise<T>;
    /** Closes the browser, if it is open. A later `withPage` opens it again. */
    close(): Promise<void>;
}

/**
 * The browser of the previews: headless and without a profile, apart from the frame browser (frame/browser.ts), whose
 * window and login it never touches. It starts on the first `withPage`, serves every preview after it, and closes once
 * no page has been in use for `idleMs` (default {@link PREVIEW_IDLE_MS}); the timer keeps no process alive. A browser
 * that went away (a crash, say) is started anew by the next `withPage`, and so is one whose launch failed.
 *
 * `launch` starts the browser; the default is {@link launchPreviewChrome}.
 */
export function createPreviewBrowser(input: { launch?: () => Promise<Browser>; idleMs?: number } = {}): PreviewBrowser {
    const launch = input.launch ?? (async () => launchPreviewChrome((await import('playwright-core')).chromium));
    const idleMs = input.idleMs ?? PREVIEW_IDLE_MS;
    let browser: Browser | undefined;
    let starting: Promise<Browser> | undefined;
    /** The pages in use: while there is one, the browser stays open. */
    let inUse = 0;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;

    async function start(): Promise<Browser> {
        const started = await launch();

        started.on('disconnected', () => {
            if (browser === started) browser = undefined;
        });
        browser = started;
        return started;
    }

    function browserOf(): Promise<Browser> {
        if (browser !== undefined) return Promise.resolve(browser);
        starting ??= start().finally(() => {
            starting = undefined;
        });
        return starting;
    }

    /** Closes the browser after `idleMs`, unless a page is taken before. */
    function closeWhenIdle(): void {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            const idle = browser;

            browser = undefined;
            void idle?.close().catch(() => undefined);
        }, idleMs);
        idleTimer.unref?.();
    }

    return {
        async withPage(use) {
            inUse += 1;
            clearTimeout(idleTimer);
            try {
                const context = await (await browserOf()).newContext();

                try {
                    return await use(await context.newPage());
                } finally {
                    await context.close().catch(() => undefined);
                }
            } finally {
                inUse -= 1;
                if (inUse === 0) closeWhenIdle();
            }
        },
        async close() {
            clearTimeout(idleTimer);

            const current = browser ?? (await starting?.catch(() => undefined));

            browser = undefined;
            await current?.close();
        }
    };
}

/**
 * Launches the browser of the previews: the installed Chrome, else Playwright's Chromium, headless, without a profile.
 *
 * @throws MissingBrowserError when there is neither; any other failure as it is.
 */
export function launchPreviewChrome(chromium: Pick<BrowserType, 'launch'>): Promise<Browser> {
    return chromeOrChromium((channel) => chromium.launch(channel === undefined ? { headless: true } : { headless: true, channel }));
}
