import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, BrowserType } from 'playwright-core';
import { makeTempDir } from '../__test-utils__/tree.js';
import type { WorkDir } from '../app/work-dir.js';
import { createFrameBrowser, type FrameBrowser, launchChrome, MissingBrowserError } from './browser.js';
import { createFrameStore } from './frame-store.js';
import { GUIDE_BAR, showGuide } from './guide-bar.js';
import { type LiftedFrame, liftFrame } from './lift.js';

// The real lift, unless a test hands it a frame: the fake page below cannot be lifted.
jest.mock('./lift.js', () => {
    const actual = jest.requireActual('./lift.js');

    return { ...actual, liftFrame: jest.fn(actual.liftFrame) };
});

type Launch = BrowserType['launchPersistentContext'];

/** What `exposeBinding` hands the binding: the page and the frame of the document that called it. */
interface BindingSource {
    context: unknown;
    page: unknown;
    frame: unknown;
}

/**
 * A browser context with one page, as far as `createFrameBrowser` uses it, and the binding the guide bar calls. The
 * page cannot be lifted: `context()`, the first thing a lift asks for, throws an error of two lines.
 */
function fakeContext(): { context: BrowserContext; page: { context: jest.Mock; evaluate: jest.Mock }; mainFrame: object; call(frame: unknown): Promise<unknown> } {
    let binding: ((source: BindingSource) => unknown) | undefined;
    const mainFrame = {};
    const page = {
        url: () => 'about:blank',
        mainFrame: () => mainFrame,
        bringToFront: async () => undefined,
        evaluate: jest.fn(async () => undefined),
        context: jest.fn(() => {
            throw new Error('The page went away.\nTarget closed');
        })
    };
    const context = {
        on: () => context,
        exposeBinding: async (_name: string, callback: (source: BindingSource) => unknown) => {
            binding = callback;
        },
        addInitScript: async () => undefined,
        pages: () => [page],
        close: async () => undefined
    };

    return {
        context: context as unknown as BrowserContext,
        page,
        mainFrame,
        call: async (frame) => binding?.({ context, page, frame })
    };
}

const WORK_DIR: WorkDir = { base: '/app/.ng-prism/prototype', work: '', cache: '', frames: '', browser: '/app/.ng-prism/prototype/browser' };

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
        const failure = launchChrome('/profile', chromium);

        await expect(failure).rejects.toThrow(/^Install Google Chrome, or run npx playwright-core install chromium$/);
        // The same error as the browser of the previews throws, which the tools tell from any other failure.
        await expect(failure).rejects.toBeInstanceOf(MissingBrowserError);
    });

    it('passes on any other failure as it is, such as a profile in use', async () => {
        const inUse = new Error('browserType.launchPersistentContext: Target page, context or browser has been closed (the profile is in use)');
        const { chromium, calls } = fakeChromium(inUse);

        await expect(launchChrome('/profile', chromium)).rejects.toBe(inUse);
        expect(calls).toHaveLength(1);
    });
});

describe('createFrameBrowser', () => {
    let stderr: jest.SpyInstance;

    beforeEach(() => {
        stderr = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    });

    afterEach(() => {
        stderr.mockRestore();
    });

    async function opened(): Promise<ReturnType<typeof fakeContext> & { browser: FrameBrowser }> {
        const fake = fakeContext();
        const browser = createFrameBrowser({
            workDir: WORK_DIR,
            config: { hasProviders: false, frame: { redact: [] }, scan: { exclude: [] } },
            launch: async () => fake.context
        });

        await browser.open();
        // The guide bar went into the page that was open before the init script.
        fake.page.evaluate.mockClear();
        return Object.assign(fake, { browser });
    }

    it('takes a page only when the page itself calls, not a frame inside it', async () => {
        const fake = await opened();

        // An iframe of the page, a third party's say, cannot start a take.
        await fake.call({});
        expect(fake.page.context).not.toHaveBeenCalled();
        expect(fake.page.evaluate).not.toHaveBeenCalled();

        await fake.call(fake.mainFrame);
        expect(fake.page.context).toHaveBeenCalled();
    });

    it('says why a take failed in the guide bar, and on stderr in one line', async () => {
        const fake = await opened();

        await fake.call(fake.mainFrame);
        expect(fake.page.evaluate).toHaveBeenCalledWith(showGuide, {
            control: GUIDE_BAR.control,
            message: 'This page could not be taken: The page went away.\nTarget closed'
        });
        expect(stderr.mock.calls).toEqual([['ng-prism-prototype: This page could not be taken: The page went away. Target closed\n']]);
    });

    it('says in the guide bar and on stderr that a page could not be taken when a listener throws, such as a store that cannot write', async () => {
        const dir = makeTempDir('frame-browser');
        const notAFolder = join(dir, 'frames');
        const lifted: LiftedFrame = {
            url: 'https://app.example.com/candidates',
            takenAt: '2026-11-18T10:00:00.000Z',
            widths: [],
            structure: { root: { id: 'n1', tag: 'body', size: { width: 1280, height: 800 } } },
            dropped: { images: 0, fonts: 0 }
        };

        writeFileSync(notAFolder, '');
        try {
            const fake = await opened();
            const store = createFrameStore(notAFolder);

            jest.mocked(liftFrame).mockResolvedValueOnce(lifted);
            fake.browser.onTake((frame) => {
                store.save(frame);
            });
            await fake.call(fake.mainFrame);

            expect(stderr).toHaveBeenCalledTimes(1);
            // In Jest, an error of Node's fs is no `instanceof Error` of the test's realm, so its text starts with "Error: ".
            expect(stderr.mock.calls[0][0]).toMatch(/^ng-prism-prototype: This page could not be taken: (Error: )?ENOTDIR[^\n]*\n$/);
            expect(fake.page.evaluate).toHaveBeenCalledTimes(1);
            expect(fake.page.evaluate).toHaveBeenCalledWith(showGuide, {
                control: GUIDE_BAR.control,
                message: expect.stringMatching(/^This page could not be taken: (Error: )?ENOTDIR/)
            });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
