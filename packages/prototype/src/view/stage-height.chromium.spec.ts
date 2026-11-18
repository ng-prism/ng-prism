import { build } from 'esbuild';
import { type Browser, chromium, type Frame, type Page } from 'playwright';

/**
 * `observeHeight` on its own, in a sandboxed srcdoc iframe whose parent applies each reported height `delay` ms late,
 * as a host whose frames run in other processes may: the iframe's own resize then lands after the measure that the
 * report came from. The view's specs (view.chromium.spec.ts) cover it in the whole stack, where the parent applies a
 * height at once.
 */

/** `observeHeight`, bundled for the page as `window.observeHeight`. */
async function bundleObserveHeight(): Promise<string> {
    const result = await build({
        stdin: { contents: "import { observeHeight } from './stage-height.ts';\n(window as any).observeHeight = observeHeight;\n", resolveDir: __dirname, loader: 'ts' },
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        write: false,
        logLevel: 'error'
    });

    return result.outputFiles[0].text;
}

/**
 * The stage: `#content` (as the runner's wrapper, `display: flow-root`) with `content` in it (a head of 200px by
 * default), observed from the start; a message `row` adds a row of 40px.
 */
function stageDocument(script: string, css: string, content = '<p style="height: 200px; margin: 0">Head</p>'): string {
    return [
        '<!doctype html><html><head>',
        `<style>${css}</style>`,
        '</head><body>',
        `<div id="content" style="display: flow-root">${content}</div>`,
        `<script>${script.replace(/<\/(script)/gi, '<\\/$1')}`,
        "observeHeight(document.getElementById('content'), (height) => parent.postMessage({ height }, '*'));",
        "addEventListener('message', (event) => { if (event.data !== 'row') return; const row = document.createElement('div'); row.style.height = '40px'; row.textContent = 'Row'; document.getElementById('content').append(row); });",
        '</script></body></html>'
    ].join('\n');
}

describe('observeHeight with a host that applies the heights late', () => {
    let browser: Browser;
    let script: string;

    beforeAll(async () => {
        [browser, script] = await Promise.all([chromium.launch(), bundleObserveHeight()]);
    });

    afterAll(async () => {
        await browser?.close();
    });

    /** A page with the stage in an iframe 150px high, whose parent applies a reported height `delay` ms after it came. */
    async function openStage(css: string, delay: number, content?: string): Promise<{ page: Page; stage: Frame }> {
        const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });

        await page.setContent('<!doctype html><html><body style="margin: 0"></body></html>');
        await page.evaluate(
            ({ srcdoc, delay }) => {
                const frame = document.createElement('iframe');
                const reports: number[] = [];

                Object.assign(window, { reports, frame });
                frame.setAttribute('sandbox', 'allow-scripts');
                frame.style.cssText = 'display: block; border: 0; width: 800px; height: 150px';
                addEventListener('message', (event) => {
                    reports.push(event.data.height);
                    setTimeout(() => (frame.style.height = `${event.data.height}px`), delay);
                });
                frame.srcdoc = srcdoc;
                document.body.append(frame);
            },
            { srcdoc: stageDocument(script, css, content), delay }
        );
        await page.waitForTimeout(300);
        return { page, stage: page.frames()[1] };
    }

    const frameHeight = (page: Page): Promise<number> => page.evaluate(() => parseFloat((window as unknown as { frame: HTMLIFrameElement }).frame.style.height));
    const reportCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { reports: number[] }).reports.length);

    for (const delay of [0, 60]) {
        it(`follows rows of the same height added one after another (heights applied ${delay} ms late)`, async () => {
            const { page, stage } = await openStage('', delay);

            try {
                for (let step = 1; step <= 6; step++) {
                    await stage.evaluate(() => postMessage('row', '*'));
                    await page.waitForTimeout(400);

                    const bottom = await stage.evaluate(() => document.getElementById('content')?.getBoundingClientRect().bottom ?? 0);

                    // The rows end where the content does: the stage shows them all.
                    expect({ step, shown: (await frameHeight(page)) >= bottom }).toEqual({ step, shown: true });
                }
            } finally {
                await page.close();
            }
        });
    }

    for (const [what, content] of [
        ['as high as half the stage (height: 50vh)', '<div style="height: 50vh">Half</div>'],
        ['without a height in the flow (position: fixed)', '<div style="position: fixed; inset: 0">Overlay</div>'],
        ['as high as the stage (height: 100vh)', '<div style="height: 100vh">Shell</div>']
    ]) {
        it(`keeps the first height of the stage for content ${what}`, async () => {
            const { page } = await openStage('html, body { height: 100%; } body { margin: 0; }', 0, content);

            try {
                await page.waitForTimeout(800);
                expect(await frameHeight(page)).toBe(150);
                expect(await page.evaluate(() => (window as unknown as { reports: number[] }).reports.every((height) => height >= 150))).toBe(true);
            } finally {
                await page.close();
            }
        });
    }

    it('settles on content that follows the height of the stage, though the heights come late', async () => {
        const { page, stage } = await openStage('body { min-height: 100vh; padding: 16px; }', 60);

        try {
            for (let step = 1; step <= 3; step++) {
                await stage.evaluate(() => postMessage('row', '*'));
                await page.waitForTimeout(300);
            }
            await page.waitForTimeout(500);

            const reports = await reportCount(page);

            await page.waitForTimeout(1000);
            expect(await reportCount(page)).toBe(reports);
            expect(await frameHeight(page)).toBeLessThan(800);
        } finally {
            await page.close();
        }
    });
});
