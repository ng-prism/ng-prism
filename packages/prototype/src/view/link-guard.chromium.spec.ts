import { build } from 'esbuild';
import { type Browser, chromium, type Frame, type Page } from 'playwright';

/**
 * `installLinkGuard` on its own, in a sandboxed srcdoc iframe as the stage is: a link to an element of the same
 * document jumps there without changing the address, which a router would take for a navigation. The view's specs
 * (view.chromium.spec.ts) cover the guard in the whole stack.
 */

/** `installLinkGuard`, bundled for the stage, installed at once. */
async function bundleLinkGuard(): Promise<string> {
    const result = await build({
        stdin: { contents: "import { installLinkGuard } from './link-guard.ts';\ninstallLinkGuard(window);\n", resolveDir: __dirname, loader: 'ts' },
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        write: false,
        logLevel: 'error'
    });

    return result.outputFiles[0].text;
}

/** A gap of a few screens, so that each target needs a scroll. */
const GAP = '<div style="height: 2000px"></div>';

/**
 * The stage: links at the top, which stay in view, and far below them the targets: an element with an id, an anchor
 * with a name and an element whose id needs percent-encoding in a link. A link the app cancels, as one that stands for
 * a button. `window.events` counts what a router listens to.
 */
function stageDocument(script: string): string {
    return [
        '<!doctype html><html><head><style>body { margin: 0 } nav { position: fixed; top: 0; right: 0 }</style></head><body>',
        '<nav>',
        '<a href="#below">Below</a> <a href="#named">Named</a> <a href="#%C3%BCber">About</a> <a href="#top">Top</a> <a href="#">Start</a>',
        '<a href="#nowhere">Nowhere</a> <a href="#below" class="cancelled">Cancelled</a>',
        '</nav>',
        GAP,
        '<p id="below">Below</p>',
        GAP,
        '<a name="named">Named</a>',
        GAP,
        '<p id="über">About</p>',
        GAP,
        `<script>${script.replace(/<\/(script)/gi, '<\\/$1')}`,
        'window.events = [];',
        "for (const type of ['hashchange', 'popstate']) addEventListener(type, () => window.events.push(type));",
        "document.querySelector('.cancelled').addEventListener('click', (event) => event.preventDefault());",
        '</script></body></html>'
    ].join('\n');
}

describe('installLinkGuard', () => {
    let browser: Browser;
    let page: Page;
    let stage: Frame;

    beforeAll(async () => {
        const script = await bundleLinkGuard();

        browser = await chromium.launch();
        page = await browser.newPage({ viewport: { width: 800, height: 600 } });
        await page.setContent('<!doctype html><html><body style="margin: 0"></body></html>');
        await page.evaluate((srcdoc) => {
            const frame = document.createElement('iframe');

            frame.setAttribute('sandbox', 'allow-scripts');
            frame.style.cssText = 'display: block; border: 0; width: 800px; height: 600px';
            frame.srcdoc = srcdoc;
            document.body.append(frame);
        }, stageDocument(script));
        for (const start = Date.now(); page.frames().length < 2 && Date.now() - start < 5000;) await page.waitForTimeout(20);
        stage = page.frames()[1];
        await stage.waitForFunction(() => Array.isArray((window as unknown as { events?: string[] }).events));
    });

    afterAll(async () => {
        await browser?.close();
    });

    /** Clicks the link `name`, and gives the scroll position once the guard is done (it jumps after the app's listeners). */
    async function follow(name: string): Promise<number> {
        await stage.getByRole('link', { name, exact: true }).click();
        await stage.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
        return stage.evaluate(() => scrollY);
    }

    /** The top of an element in the viewport of the stage. */
    function top(selector: string): Promise<number> {
        return stage.locator(selector).evaluate((element) => Math.round(element.getBoundingClientRect().top));
    }

    it('scrolls the element of the id into view', async () => {
        expect(await follow('Below')).toBeGreaterThan(0);
        expect(await top('#below')).toBe(0);
    });

    it('scrolls the first element of the name into view, when no element has the id', async () => {
        await follow('Named');
        expect(await top('[name="named"]')).toBe(0);
    });

    it('decodes the id', async () => {
        await follow('About');
        expect(await top('#über')).toBe(0);
    });

    it('scrolls to the top for #top and for #', async () => {
        await follow('Below');
        expect(await follow('Top')).toBe(0);
        await follow('Below');
        expect(await follow('Start')).toBe(0);
    });

    it('stays where it is for an id that is not there, and for a link the app cancels', async () => {
        const below = await follow('Below');

        expect(await follow('Nowhere')).toBe(below);
        await follow('Top');
        expect(await follow('Cancelled')).toBe(0);
    });

    it('jumps without touching the address: no hashchange, no popstate', async () => {
        expect(await stage.evaluate(() => (window as unknown as { events: string[] }).events)).toEqual([]);
        expect(await stage.evaluate(() => location.href)).toBe('about:srcdoc');
    });
});
