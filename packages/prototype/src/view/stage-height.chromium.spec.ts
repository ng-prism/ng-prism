import { build } from 'esbuild';
import { type Browser, chromium, type Frame, type Page } from 'playwright';

/**
 * `observeHeight` on its own, in a sandboxed srcdoc iframe as the runner uses it: the content in a wrapper like the
 * runner's (`display: flow-root; height: 100%`), the stage starting at the screen height. The parent applies each
 * reported height `delay` ms late, as a host whose frames run in other processes may, and a message `screen:<px>` plays
 * the view switching the width (it sets the iframe to that height and tells the stage). The view's specs
 * (view.chromium.spec.ts) cover the same in the whole stack.
 */

/** The screen height the stage starts at in these specs (Desktop's). */
const SCREEN = 800;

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
 * The stage: `content` in the wrapper `#content`, observed at once. Messages: `row` adds a row of 40px, `stream` 12 rows
 * one every 16 ms, `open` opens `.panel`, `screen:<px>` passes a new screen height on. `echo:rows` and `echo:style` add
 * a row and make the content grow, in the frame of each growing resize of the stage, by exactly as much as the stage
 * grew: by a new row (a change of the DOM, three times) or by the inline height of `#spacer` (none, once), so that a
 * measure sees content that grew by just as much as the stage, which content following the stage does too.
 */
function stageDocument(script: string, css: string, content: string): string {
    return [
        '<!doctype html><html><head>',
        `<style>${css}</style>`,
        '</head><body>',
        `<div id="content" style="display: flow-root; height: 100%">${content}<div id="spacer"></div></div>`,
        `<script>${script.replace(/<\/(script)/gi, '<\\/$1')}`,
        "const wrapper = document.getElementById('content');",
        "const spacer = document.getElementById('spacer');",
        `const heights = observeHeight(wrapper, ${SCREEN}, (height) => parent.postMessage({ height }, '*'));`,
        'const addRow = (height = 40) => { const row = document.createElement("div"); row.style.height = `${height}px`; row.textContent = "Row"; wrapper.append(row); };',
        'let echo; let echoes = 0; let inner = innerHeight;',
        "addEventListener('resize', () => {",
        '    const by = innerHeight - inner;',
        '',
        '    inner = innerHeight;',
        "    if (by <= 0 || echoes >= (echo === 'rows' ? 3 : 1)) return;",
        '    echoes += 1;',
        "    if (echo === 'rows') addRow(by);",
        "    if (echo === 'style') spacer.style.height = `${spacer.getBoundingClientRect().height + by}px`;",
        '});',
        "addEventListener('message', (event) => {",
        "    if (event.data === 'row') addRow();",
        "    if (event.data === 'stream') { let rows = 0; const timer = setInterval(() => { addRow(); if (++rows === 12) clearInterval(timer); }, 16); }",
        "    if (event.data === 'open') document.querySelector('.panel').classList.add('open');",
        "    if (typeof event.data === 'string' && event.data.startsWith('screen:')) heights.setScreen(Number(event.data.slice(7)));",
        "    if (typeof event.data === 'string' && event.data.startsWith('echo:')) { echo = event.data.slice(5); addRow(); }",
        '});',
        '</script></body></html>'
    ].join('\n');
}

describe('observeHeight', () => {
    let browser: Browser;
    let script: string;

    beforeAll(async () => {
        [browser, script] = await Promise.all([chromium.launch(), bundleObserveHeight()]);
    });

    afterAll(async () => {
        await browser?.close();
    });

    /** A page with the stage in an iframe of the screen height, whose parent applies a reported height `delay` ms after it came. */
    async function openStage(css: string, content: string, delay = 0): Promise<{ page: Page; stage: Frame }> {
        const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });

        await page.setContent('<!doctype html><html><body style="margin: 0"></body></html>');
        await page.evaluate(
            ({ srcdoc, delay, screen }) => {
                const frame = document.createElement('iframe');
                const reports: number[] = [];

                Object.assign(window, { reports, frame });
                frame.setAttribute('sandbox', 'allow-scripts');
                frame.style.cssText = `display: block; border: 0; width: 800px; height: ${screen}px`;
                addEventListener('message', (event) => {
                    reports.push(event.data.height);
                    setTimeout(() => (frame.style.height = `${event.data.height}px`), delay);
                });
                frame.srcdoc = srcdoc;
                document.body.append(frame);
            },
            { srcdoc: stageDocument(script, css, content), delay, screen: SCREEN }
        );
        await page.waitForTimeout(300);
        return { page, stage: page.frames()[1] };
    }

    const frameHeight = (page: Page): Promise<number> => page.evaluate(() => parseFloat((window as unknown as { frame: HTMLIFrameElement }).frame.style.height));
    const reportsOf = (page: Page): Promise<number[]> => page.evaluate(() => [...(window as unknown as { reports: number[] }).reports]);
    /** Where the document needs to end to show the wrapper's content whole: its bottom and the body's margin below. */
    const contentEnd = (stage: Frame): Promise<number> =>
        stage.evaluate(() => Math.ceil(Math.max(...[...(document.getElementById('content')?.children ?? [])].map((child) => child.getBoundingClientRect().bottom))) + 8);

    async function inStage(css: string, content: string, run: (page: Page, stage: Frame) => Promise<void>, delay = 0): Promise<void> {
        const { page, stage } = await openStage(css, content, delay);

        try {
            await run(page, stage);
        } finally {
            await page.close();
        }
    }

    describe('content that takes the height of the stage, or none in the flow, keeps the screen height', () => {
        for (const [what, css, content] of [
            ['height: 100vh', '', '<div style="height: 100vh">Shell</div>'],
            [
                'calc(100vh - 64px) under a header of 64px',
                'body { margin: 0; }',
                '<header style="height: 64px">Bar</header><main style="height: calc(100vh - 64px)">Main</main>'
            ],
            ['a height: 100% chain under html, body { height: 100% }', 'html, body { height: 100%; } body { margin: 0; }', '<div style="height: 100%">Shell</div>'],
            ['position: fixed', '', '<div style="position: fixed; inset: 0">Backdrop</div>']
        ]) {
            it(what, () =>
                inStage(css, content, async (page) => {
                    await page.waitForTimeout(500);
                    expect(await frameHeight(page)).toBe(SCREEN);
                    expect(await reportsOf(page)).toEqual([SCREEN]);
                })
            );
        }

        it('and the screen height of a width it is switched to', () =>
            inStage('', '<div style="height: 100vh">Shell</div>', async (page, stage) => {
                await page.evaluate(() => (window as unknown as { frame: HTMLIFrameElement }).frame.style.setProperty('height', '812px'));
                await stage.evaluate(() => postMessage('screen:812', '*'));
                await page.waitForTimeout(400);
                expect(await frameHeight(page)).toBe(812);
                expect((await reportsOf(page)).at(-1)).toBe(812);
            }));
    });

    it('judges the content again at a new screen height, where a media query makes it take the height of the stage', () =>
        inStage('.page { height: 200px; } @media (min-height: 810px) { .page { height: 100vh; } }', '<div class="page">Page</div>', async (page, stage) => {
            // Its own height at Desktop's screen height: 200px and the body's margins.
            expect(await frameHeight(page)).toBe(216);
            await page.evaluate(() => (window as unknown as { frame: HTMLIFrameElement }).frame.style.setProperty('height', '812px'));
            await stage.evaluate(() => postMessage('screen:812', '*'));
            await page.waitForTimeout(800);
            expect(await frameHeight(page)).toBe(812);
        }));

    it('shrinks the stage to content smaller than the screen, not below the floor', () =>
        inStage('', '<div style="height: 50vh">Half</div>', async (page) => {
            await page.waitForTimeout(800);
            // 50vh follows the stage down, to the floor of 150px, where it stays.
            expect(await frameHeight(page)).toBe(150);
        }));

    for (const delay of [0, 60]) {
        it(`follows rows of the same height added one after another (heights applied ${delay} ms late)`, () =>
            inStage(
                '',
                '<p style="height: 200px; margin: 0">Head</p>',
                async (page, stage) => {
                    for (let step = 1; step <= 6; step++) {
                        await stage.evaluate(() => postMessage('row', '*'));
                        await page.waitForTimeout(400);
                        expect({ step, shown: (await frameHeight(page)) >= (await contentEnd(stage)) }).toEqual({ step, shown: true });
                    }
                },
                delay
            ));
    }

    it('follows a stream of rows, one every 16 ms, to its end', () =>
        inStage('', '<p style="height: 100px; margin: 0">Head</p>', async (page, stage) => {
            await stage.evaluate(() => postMessage('stream', '*'));
            await page.waitForTimeout(1200);
            expect(await frameHeight(page)).toBe(await contentEnd(stage));
        }));

    it('follows rows that come in the frame of each resize, as high as the stage grew: a change of the DOM is no following', () =>
        inStage('', '<p style="height: 200px; margin: 0">Head</p>', async (page, stage) => {
            await stage.evaluate(() => postMessage('echo:rows', '*'));
            await page.waitForTimeout(1200);
            expect(await stage.evaluate(() => document.querySelectorAll('#content > div:not(#spacer)').length)).toBe(4);
            expect(await frameHeight(page)).toBe(await contentEnd(stage));
        }));

    it('catches up with growth that only looked like following the stage, after a second look', () =>
        inStage('', '<p style="height: 200px; margin: 0">Head</p>', async (page, stage) => {
            await stage.evaluate(() => postMessage('echo:style', '*'));
            await page.waitForTimeout(1200);
            expect(await stage.evaluate(() => document.getElementById('spacer')?.getBoundingClientRect().height)).toBe(40);
            expect(await frameHeight(page)).toBe(await contentEnd(stage));
        }));

    it('follows a linear max-height transition to its end', () =>
        inStage(
            '.panel { max-height: 0; overflow: hidden; transition: max-height 300ms linear; } .panel.open { max-height: 600px; }',
            '<p style="height: 100px; margin: 0">Head</p><div class="panel"><div style="height: 600px">Body</div></div>',
            async (page, stage) => {
                await stage.evaluate(() => postMessage('open', '*'));
                await page.waitForTimeout(1200);
                expect(await frameHeight(page)).toBe(await contentEnd(stage));
            }
        ));

    for (const [what, css, content] of [
        ['body { min-height: 100vh; padding: 16px }', 'body { min-height: 100vh; padding: 16px; }', '<p style="height: 200px; margin: 0">Head</p>'],
        ['an element of min-height: 100vh with a padding', '', '<div style="min-height: 100vh; padding: 16px">Page</div>']
    ]) {
        it(`settles on content that follows the height of the stage (${what}), though the heights come late`, () =>
            inStage(
                css,
                content,
                async (page, stage) => {
                    for (let step = 1; step <= 3; step++) {
                        await stage.evaluate(() => postMessage('row', '*'));
                        await page.waitForTimeout(300);
                    }
                    await page.waitForTimeout(800);

                    const reports = (await reportsOf(page)).length;

                    await page.waitForTimeout(1000);
                    expect(await reportsOf(page)).toHaveLength(reports);
                    // Bounded: a row that comes while the stage still checks whether the content follows it (RECHECK_MS)
                    // costs one more step of the padding; from then on, only the rows count.
                    expect(await frameHeight(page)).toBeLessThan(2 * SCREEN);
                },
                60
            ));
    }
});
