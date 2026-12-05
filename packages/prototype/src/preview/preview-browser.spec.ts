import type { Browser, BrowserContext, BrowserType, Page } from 'playwright-core';
import { MissingBrowserError } from '../frame/browser.js';
import { createPreviewBrowser, launchPreviewChrome, PREVIEW_IDLE_MS } from './preview-browser.js';

/** A context with one page, as far as `withPage` uses it. */
interface FakeContext {
    page: Page;
    close: jest.Mock;
}

/** A browser whose `newContext` hands out fake contexts, as far as `createPreviewBrowser` uses it. */
function fakeBrowser(): { browser: Browser; contexts: FakeContext[]; close: jest.Mock; disconnect(): void } {
    const contexts: FakeContext[] = [];
    const listeners: (() => void)[] = [];
    const close = jest.fn(async () => undefined);
    const browser = {
        on: (event: string, listener: () => void) => {
            if (event === 'disconnected') listeners.push(listener);
            return browser;
        },
        newContext: async () => {
            const context: FakeContext = { page: { id: contexts.length } as unknown as Page, close: jest.fn(async () => undefined) };

            contexts.push(context);
            return { newPage: async () => context.page, close: context.close } as unknown as BrowserContext;
        },
        close
    };

    return { browser: browser as unknown as Browser, contexts, close, disconnect: () => listeners.forEach((listener) => listener()) };
}

/** A `chromium` whose `launch` answers each call with the next of `results`: a browser, or an error. */
function fakeChromium(...results: (Browser | Error)[]): { chromium: Pick<BrowserType, 'launch'>; calls: unknown[] } {
    const calls: unknown[] = [];
    const launch = (async (options: unknown) => {
        calls.push(options);

        const result = results[calls.length - 1];

        if (result instanceof Error) throw result;
        return result;
    }) as BrowserType['launch'];

    return { chromium: { launch }, calls };
}

const NO_CHROME = new Error('browserType.launch: Chromium distribution \'chrome\' is not found at /Applications/Google Chrome.app\nRun "npx playwright install chrome"');
const NO_CHROMIUM = new Error(
    "browserType.launch: Executable doesn't exist at /Users/x/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-mac/headless_shell"
);

describe('createPreviewBrowser', () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    it('closes after five minutes without a preview by default', () => {
        expect(PREVIEW_IDLE_MS).toBe(300_000);
    });

    it('starts the browser on the first withPage and closes it after idleMs without one', async () => {
        jest.useFakeTimers();

        const first = fakeBrowser();
        const second = fakeBrowser();
        const launch = jest.fn<Promise<Browser>, []>().mockResolvedValueOnce(first.browser).mockResolvedValueOnce(second.browser);
        const previews = createPreviewBrowser({ launch, idleMs: 1000 });

        expect(launch).not.toHaveBeenCalled();
        expect(await previews.withPage(async (page) => page)).toBe(first.contexts[0].page);
        expect(await previews.withPage(async (page) => page)).toBe(first.contexts[1].page);
        expect(launch).toHaveBeenCalledTimes(1);
        // A fresh context for each page, closed once the page is used.
        expect(first.contexts.map((context) => context.close.mock.calls.length)).toEqual([1, 1]);

        jest.advanceTimersByTime(999);
        expect(first.close).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(first.close).toHaveBeenCalledTimes(1);

        await previews.withPage(async () => undefined);
        expect(launch).toHaveBeenCalledTimes(2);
        expect(second.contexts).toHaveLength(1);
    });

    it('stays open while a page is in use, however long, and counts the idle time from its end', async () => {
        jest.useFakeTimers();

        const { browser, close } = fakeBrowser();
        const previews = createPreviewBrowser({ launch: async () => browser, idleMs: 1000 });
        let finish: () => void = () => undefined;
        const using = previews.withPage(() => new Promise<void>((resolve) => (finish = resolve)));

        await previews.withPage(async () => undefined);
        jest.advanceTimersByTime(5000);
        expect(close).not.toHaveBeenCalled();

        finish();
        await using;
        jest.advanceTimersByTime(999);
        expect(close).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('launches once for pages asked for at the same time', async () => {
        const { browser, contexts } = fakeBrowser();
        const launch = jest.fn(async () => browser);
        const previews = createPreviewBrowser({ launch });

        await Promise.all([previews.withPage(async () => undefined), previews.withPage(async () => undefined)]);
        expect(launch).toHaveBeenCalledTimes(1);
        expect(contexts).toHaveLength(2);
        await previews.close();
    });

    it('closes the context of a page when use throws', async () => {
        const { browser, contexts } = fakeBrowser();
        const previews = createPreviewBrowser({ launch: async () => browser });
        const broken = new Error('The picture could not be taken.');

        await expect(
            previews.withPage(async () => {
                throw broken;
            })
        ).rejects.toBe(broken);
        expect(contexts[0].close).toHaveBeenCalledTimes(1);
        await previews.close();
    });

    it('throws MissingBrowserError when neither Chrome nor Chromium launches', async () => {
        const { chromium, calls } = fakeChromium(NO_CHROME, NO_CHROMIUM);
        const previews = createPreviewBrowser({ launch: () => launchPreviewChrome(chromium) });
        const failure = previews.withPage(async () => undefined);

        await expect(failure).rejects.toBeInstanceOf(MissingBrowserError);
        await expect(failure).rejects.toThrow(/^Install Google Chrome, or run npx playwright-core install chromium$/);
        expect(calls).toEqual([{ headless: true, channel: 'chrome' }, { headless: true }]);
    });

    it('tries again on the next withPage after a launch failed', async () => {
        const { browser } = fakeBrowser();
        const launch = jest.fn<Promise<Browser>, []>().mockRejectedValueOnce(new MissingBrowserError()).mockResolvedValueOnce(browser);
        const previews = createPreviewBrowser({ launch });

        await expect(previews.withPage(async () => undefined)).rejects.toBeInstanceOf(MissingBrowserError);
        await expect(previews.withPage(async () => 'shown')).resolves.toBe('shown');
        await previews.close();
    });

    it('launches anew when the browser went away', async () => {
        const first = fakeBrowser();
        const second = fakeBrowser();
        const launch = jest.fn<Promise<Browser>, []>().mockResolvedValueOnce(first.browser).mockResolvedValueOnce(second.browser);
        const previews = createPreviewBrowser({ launch });

        await previews.withPage(async () => undefined);
        first.disconnect();
        await previews.withPage(async () => undefined);
        expect(launch).toHaveBeenCalledTimes(2);
        await previews.close();
        expect(second.close).toHaveBeenCalledTimes(1);
    });

    it('closes the browser on close, and never launches one for it', async () => {
        const { browser, close } = fakeBrowser();
        const launch = jest.fn(async () => browser);
        const previews = createPreviewBrowser({ launch });

        await previews.close();
        expect(launch).not.toHaveBeenCalled();
        await previews.withPage(async () => undefined);
        await previews.close();
        expect(close).toHaveBeenCalledTimes(1);
    });
});

describe('launchPreviewChrome', () => {
    it('launches the installed Chrome headless', async () => {
        const { browser } = fakeBrowser();
        const { chromium, calls } = fakeChromium(browser);

        expect(await launchPreviewChrome(chromium)).toBe(browser);
        expect(calls).toEqual([{ headless: true, channel: 'chrome' }]);
    });

    it("takes Playwright's Chromium when there is no Chrome", async () => {
        const { browser } = fakeBrowser();
        const { chromium, calls } = fakeChromium(NO_CHROME, browser);

        expect(await launchPreviewChrome(chromium)).toBe(browser);
        expect(calls).toEqual([{ headless: true, channel: 'chrome' }, { headless: true }]);
    });

    it('passes on any other failure as it is', async () => {
        const crashed = new Error('browserType.launch: Target page, context or browser has been closed');
        const { chromium, calls } = fakeChromium(crashed);

        await expect(launchPreviewChrome(chromium)).rejects.toBe(crashed);
        expect(calls).toHaveLength(1);
    });
});
