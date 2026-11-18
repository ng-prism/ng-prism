import type { BrowserContext, BrowserType } from 'playwright-core';
import { launchChrome } from './browser.js';

type Launch = BrowserType['launchPersistentContext'];

/** A `chromium` whose `launchPersistentContext` answers each call with the next of `results`: a context, or an error. */
function fakeChromium(...results: (string | Error)[]): { chromium: Pick<BrowserType, 'launchPersistentContext'>; calls: Parameters<Launch>[] } {
    const calls: Parameters<Launch>[] = [];
    const launch = (async (...args: Parameters<Launch>) => {
        calls.push(args);

        const result = results[calls.length - 1];

        if (result instanceof Error) throw result;
        return result as unknown as BrowserContext;
    }) as Launch;

    return { chromium: { launchPersistentContext: launch }, calls };
}

const NO_CHROME = new Error(
    'browserType.launchPersistentContext: Chromium distribution \'chrome\' is not found at /Applications/Google Chrome.app\nRun "npx playwright install chrome"'
);
const NO_CHROMIUM = new Error(
    "browserType.launchPersistentContext: Executable doesn't exist at /Users/x/Library/Caches/ms-playwright/chromium-1243/chrome-mac/Chromium.app"
);

describe('launchChrome', () => {
    it('opens the installed Chrome, visible, with the profile and the width of the view', async () => {
        const { chromium, calls } = fakeChromium('chrome');

        expect(await launchChrome('/app/.ng-prism/prototype/browser', chromium)).toBe('chrome');
        expect(calls).toEqual([['/app/.ng-prism/prototype/browser', { headless: false, channel: 'chrome', viewport: { width: 1280, height: 800 } }]]);
    });

    it("takes Playwright's Chromium when there is no Chrome", async () => {
        const { chromium, calls } = fakeChromium(NO_CHROME, 'chromium');

        expect(await launchChrome('/profile', chromium)).toBe('chromium');
        expect(calls[1]).toEqual(['/profile', { headless: false, viewport: { width: 1280, height: 800 } }]);
    });

    it('says what to install when there is neither', async () => {
        const { chromium } = fakeChromium(NO_CHROME, NO_CHROMIUM);

        await expect(launchChrome('/profile', chromium)).rejects.toThrow(/^Install Google Chrome, or run npx playwright install chromium/);
    });

    it('passes on any other failure as it is, such as a profile in use', async () => {
        const inUse = new Error('browserType.launchPersistentContext: Target page, context or browser has been closed (the profile is in use)');
        const { chromium, calls } = fakeChromium(inUse);

        await expect(launchChrome('/profile', chromium)).rejects.toBe(inUse);
        expect(calls).toHaveLength(1);
    });
});
