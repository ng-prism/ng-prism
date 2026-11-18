import { build } from 'esbuild';
import { type Browser, chromium, type Frame, type Page } from 'playwright';

/**
 * `observeHeight` on its own, in a sandboxed srcdoc iframe as the runner uses it: the content in a wrapper like the
 * runner's (`<div data-prism-stage>`, `display: flow-root`), the iframe at the screen height of the width, which it
 * keeps, as the view keeps it. The parent plays the view: it shows each report `delay` ms after it came, as a host whose
 * frames run in other processes may, unless a newer screen has been given since (`seq`), and `switchScreen(px)` gives
 * the iframe another screen height and tells the stage. The view's specs (view.chromium.spec.ts) cover the same in the
 * whole stack.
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
 * The stage: `content` in the wrapper, observed at once at the screen height with `seq` 1. `window.stage` has what the
 * specs do in it: `addRow(px)` and `stream(rows, px)` (a row every 16 ms); a message `screen:<px>:<seq>` passes a new
 * screen on, as the runner does.
 */
function stageDocument(script: string, css: string, content: string): string {
    return [
        '<!doctype html><html><head>',
        `<style>${css}</style>`,
        '</head><body>',
        `<div data-prism-stage style="display: flow-root">${content}</div>`,
        `<script>${script.replace(/<\/(script)/gi, '<\\/$1')}`,
        "const wrapper = document.querySelector('[data-prism-stage]');",
        `const heights = observeHeight(wrapper, { height: ${SCREEN}, seq: 1 }, (height, seq) => parent.postMessage({ height, seq }, '*'));`,
        'const addRow = (height = 40) => { const row = document.createElement("div"); row.className = "row"; row.style.height = `${height}px`; row.textContent = "Row"; wrapper.append(row); };',
        'window.stage = {',
        '    addRow,',
        '    stream(rows, height = 40) { let added = 0; const timer = setInterval(() => { addRow(height); if (++added === rows) clearInterval(timer); }, 16); }',
        '};',
        "addEventListener('message', (event) => {",
        "    if (typeof event.data === 'string' && event.data.startsWith('screen:')) { const [, height, seq] = event.data.split(':'); heights.setScreen({ height: Number(height), seq: Number(seq) }); }",
        '});',
        '</script></body></html>'
    ].join('\n');
}

interface Report {
    height: number;
    seq: number;
}

interface Parent {
    reports: Report[];
    /** The height the parent shows the stage at: the last report of the current screen, `delay` ms after it came. */
    shown: number;
    seq: number;
    frame: HTMLIFrameElement;
    /**
     * Gives the iframe another screen height and tells the stage, as the view does; `resizeLate` ms later than it tells
     * the stage, if given, as a host may resize a frame that runs in another process.
     */
    switchScreen(height: number, resizeLate?: number): void;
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

    /** A page with the stage in an iframe of the screen height, whose parent shows a reported height `delay` ms after it came. */
    async function openStage(css: string, content: string, delay = 0): Promise<{ page: Page; stage: Frame }> {
        const page = await browser.newPage({ viewport: { width: 1000, height: 1200 } });

        await page.setContent('<!doctype html><html><body style="margin: 0"></body></html>');
        await page.evaluate(
            ({ srcdoc, delay, screen }) => {
                const frame = document.createElement('iframe');
                const harness: Parent = {
                    reports: [],
                    shown: 0,
                    seq: 1,
                    frame,
                    switchScreen(height, resizeLate) {
                        const resize = (): void => void (frame.style.height = `${height}px`);

                        harness.seq += 1;
                        if (resizeLate === undefined) resize();
                        else setTimeout(resize, resizeLate);
                        frame.contentWindow?.postMessage(`screen:${height}:${harness.seq}`, '*');
                    }
                };

                Object.assign(window, { harness });
                frame.setAttribute('sandbox', 'allow-scripts');
                frame.style.cssText = `display: block; border: 0; width: 800px; height: ${screen}px`;
                addEventListener('message', (event) => {
                    const report = event.data as Report;

                    harness.reports.push(report);
                    setTimeout(() => {
                        if (report.seq === harness.seq) harness.shown = report.height;
                    }, delay);
                });
                frame.srcdoc = srcdoc;
                document.body.append(frame);
            },
            { srcdoc: stageDocument(script, css, content), delay, screen: SCREEN }
        );
        await page.waitForTimeout(300);
        return { page, stage: page.frames()[1] };
    }

    const harness = (page: Page): Promise<{ reports: Report[]; shown: number }> =>
        page.evaluate(() => {
            const { reports, shown } = (window as unknown as { harness: Parent }).harness;

            return { reports: [...reports], shown };
        });
    const shownHeight = async (page: Page): Promise<number> => (await harness(page)).shown;
    const reportsOf = async (page: Page): Promise<Report[]> => (await harness(page)).reports;
    /** Where the document has to end to show the wrapper's content whole: the wrapper's bottom, and the body's margin of 8px below. */
    const contentEnd = (stage: Frame): Promise<number> =>
        stage.evaluate(() => Math.ceil((document.querySelector('[data-prism-stage]')?.getBoundingClientRect().bottom ?? 0) + scrollY) + 8);
    const run = (stage: Frame, js: string): Promise<void> => stage.evaluate((code) => void new Function(code)(), js);
    const stageApi = (stage: Frame, call: string): Promise<void> => run(stage, `window.stage.${call};`);

    async function inStage(css: string, content: string, test: (page: Page, stage: Frame) => Promise<void>, delay = 0): Promise<void> {
        const { page, stage } = await openStage(css, content, delay);

        try {
            await test(page, stage);
        } finally {
            await page.close();
        }
    }

    describe('gives content that takes its height from the screen the screen height, in one report', () => {
        for (const [what, css, content] of [
            ['height: 100vh', '', '<div style="height: 100vh">Shell</div>'],
            ['height: 100vh with no margin around it', 'body { margin: 0; }', '<div style="height: 100vh">Shell</div>'],
            [
                'calc(100vh - 64px) under a header of 64px',
                'body { margin: 0; }',
                '<header style="height: 64px">Bar</header><main style="height: calc(100vh - 64px)">Main</main>'
            ],
            ['min-height: 100vh with a padding', '', '<div style="min-height: 100vh; padding: 16px">Page</div>'],
            [
                'a header, calc(100vh - 64px) and a footer',
                'body { margin: 0; }',
                '<header style="height: 64px">Bar</header><main style="height: calc(100vh - 64px)">Main</main><footer style="height: 80px">Foot</footer>'
            ],
            ['position: fixed, nothing in the flow', '', '<div style="position: fixed; inset: 0">Backdrop</div>'],
            ['position: absolute, nothing in the flow', '', '<div style="position: absolute; inset: 0">Shell</div>']
        ]) {
            it(what, () =>
                inStage(css, content, async (page) => {
                    await page.waitForTimeout(500);
                    expect(await reportsOf(page)).toEqual([{ height: SCREEN, seq: 1 }]);
                    expect(await shownHeight(page)).toBe(SCREEN);
                })
            );
        }
    });

    describe('gives other content its own height, from the floor to the screen height', () => {
        for (const [what, content, height] of [
            ['less than the floor: the floor of 150px', '<div style="height: 50px">Button</div>', 150],
            ['a form of 450px: 450px and the margins of the body', '<form style="display: block; height: 450px">Form</form>', 466],
            ['a form of 1500px: the screen height', '<form style="display: block; height: 1500px">Form</form>', SCREEN],
            ['50vh: as on the screen, half of it and the margins of the body', '<div style="height: 50vh">Half</div>', 416]
        ] as const) {
            it(what, () =>
                inStage('', content, async (page) => {
                    await page.waitForTimeout(500);
                    expect(await reportsOf(page)).toEqual([{ height, seq: 1 }]);
                })
            );
        }

        it('a height: 100% chain under html, body { height: 100% }: the height of its content, not none', () =>
            inStage('html, body { height: 100%; } body { margin: 0; }', '<div style="height: 100%"><div style="height: 300px">Shell</div></div>', async (page) => {
                await page.waitForTimeout(500);
                expect(await reportsOf(page)).toEqual([{ height: 300, seq: 1 }]);
            }));
    });

    describe('shows what overflows the content to its end, as the document would scroll to it', () => {
        for (const [what, content, height] of [
            [
                'a dropdown positioned absolutely under its trigger: the bottom of the list and the margins of the body',
                '<div style="position: relative"><button>Choose</button><ul style="position: absolute; top: 100%; height: 300px; margin: 0">Options</ul></div>',
                337
            ],
            ['a card of a fixed height whose content overflows it', '<div style="height: 100px"><div style="height: 400px">Long text</div></div>', 416],
            ['an element moved down by a transform', '<div style="height: 200px">Page</div><div style="height: 100px; transform: translateY(120px)">Moved</div>', 436]
        ] as const) {
            it(what, () =>
                inStage('', content, async (page) => {
                    await page.waitForTimeout(500);
                    expect(await reportsOf(page)).toEqual([{ height, seq: 1 }]);
                })
            );
        }
    });

    for (const delay of [0, 60]) {
        it(`follows rows of the same height added one after another (shown ${delay} ms late)`, () =>
            inStage(
                '',
                '<p style="height: 200px; margin: 0">Head</p>',
                async (page, stage) => {
                    for (let step = 1; step <= 6; step++) {
                        await stageApi(stage, 'addRow()');
                        await page.waitForTimeout(300);
                        expect({ step, shown: await shownHeight(page) }).toEqual({ step, shown: await contentEnd(stage) });
                    }
                },
                delay
            ));
    }

    it('follows a stream of rows, one every 16 ms, to its end, though shown late', () =>
        inStage(
            '',
            '<p style="height: 100px; margin: 0">Head</p>',
            async (page, stage) => {
                await stageApi(stage, 'stream(12)');
                await page.waitForTimeout(1200);
                expect(await contentEnd(stage)).toBe(596);
                expect(await shownHeight(page)).toBe(596);
            },
            60
        ));

    it('follows a stream of rows past the screen up to the screen height, and reports it once', () =>
        inStage(
            '',
            '<p style="height: 100px; margin: 0">Head</p>',
            async (page, stage) => {
                await stageApi(stage, 'stream(30)');
                await page.waitForTimeout(1500);

                const reports = await reportsOf(page);

                expect(await shownHeight(page)).toBe(SCREEN);
                expect(reports.filter(({ height }) => height === SCREEN)).toHaveLength(1);
                expect(reports.at(-1)).toEqual({ height: SCREEN, seq: 1 });
            },
            33
        ));

    it('follows a linear max-height transition to its end, though shown late', () =>
        inStage(
            '.panel { max-height: 0; overflow: hidden; transition: max-height 300ms linear; } .panel.open { max-height: 600px; }',
            '<p style="height: 100px; margin: 0">Head</p><div class="panel"><div style="height: 600px">Body</div></div>',
            async (page, stage) => {
                await run(stage, "document.querySelector('.panel').classList.add('open');");
                await page.waitForTimeout(1200);
                expect(await contentEnd(stage)).toBe(716);
                expect(await shownHeight(page)).toBe(716);
            },
            60
        ));

    it('follows a transition while it runs, not only at its end', () =>
        inStage(
            '.panel { max-height: 0; overflow: hidden; transition: max-height 1200ms linear; } .panel.open { max-height: 600px; }',
            '<p style="height: 100px; margin: 0">Head</p><div class="panel"><div style="height: 600px">Body</div></div>',
            async (page, stage) => {
                await run(stage, "document.querySelector('.panel').classList.add('open');");
                await page.waitForTimeout(600);
                // About halfway: some 300px of the panel are open.
                expect(await shownHeight(page)).toBeGreaterThan(300);
                expect(await shownHeight(page)).toBeLessThan(716);
            }
        ));

    describe('stays at the screen height, with no further report, for content that takes it and changes every 16 ms', () => {
        for (const [what, css, content] of [
            ['min-height: 100vh with a padding', '', '<div style="min-height: 100vh; padding: 16px">Elapsed <span id="tick">0</span></div>'],
            [
                'a header, calc(100vh - 64px) and a footer',
                'body { margin: 0; }',
                '<header style="height: 64px">Bar</header><main style="height: calc(100vh - 64px)">Elapsed <span id="tick">0</span></main><footer style="height: 80px">Foot</footer>'
            ]
        ]) {
            it(what, () =>
                inStage(
                    css,
                    content,
                    async (page, stage) => {
                        await run(stage, "let ticks = 0; setInterval(() => (document.getElementById('tick').textContent = String(++ticks)), 16);");
                        await page.waitForTimeout(2000);
                        expect(await reportsOf(page)).toEqual([{ height: SCREEN, seq: 1 }]);
                        expect(Number(await stage.evaluate(() => document.getElementById('tick')?.textContent))).toBeGreaterThan(20);
                    },
                    33
                )
            );
        }
    });

    it('gives a list that becomes a shell of height: 100vh later the screen height, and its own height again as a list', () =>
        inStage('html, body { height: 100%; } body { margin: 0; }', '<ul id="list" style="margin: 0"><li>One</li><li>Two</li></ul>', async (page, stage) => {
            await page.waitForTimeout(300);
            expect(await shownHeight(page)).toBe(150);
            await run(stage, 'document.getElementById(\'list\').outerHTML = \'<div id="shell" style="height: 100vh">Shell</div>\';');
            await page.waitForTimeout(300);
            expect(await shownHeight(page)).toBe(SCREEN);
            await run(stage, 'document.getElementById(\'shell\').outerHTML = \'<ul id="list" style="margin: 0"><li>One</li></ul>\';');
            await page.waitForTimeout(300);
            expect(await shownHeight(page)).toBe(150);
        }));

    it('gives a dialog over a fixed backdrop, opened later outside the wrapper, the screen height while it is open', () =>
        inStage(
            '.overlay { position: fixed; inset: 0; display: grid; place-items: center; background: rgb(0 0 0 / 40%); } .dialog { width: 400px; height: 420px; background: #fff; }',
            '<div style="height: 200px">Page</div>',
            async (page, stage) => {
                await page.waitForTimeout(300);
                expect(await shownHeight(page)).toBe(216);
                await run(
                    stage,
                    "const overlay = document.createElement('div'); overlay.className = 'overlay'; overlay.innerHTML = '<div class=\"dialog\">Delete?</div>'; document.body.append(overlay);"
                );
                await page.waitForTimeout(300);
                expect(await shownHeight(page)).toBe(SCREEN);
                await run(stage, "document.querySelector('.overlay').remove();");
                await page.waitForTimeout(300);
                expect(await shownHeight(page)).toBe(216);
            }
        ));

    it('counts a fixed layer that lets pointer events through (an overlay container) by what it holds', () =>
        inStage(
            '.layer { position: fixed; inset: 0; pointer-events: none; } .pane { position: absolute; left: 20px; width: 200px; height: 30px; pointer-events: auto; }',
            '<div style="height: 300px">Page</div><div class="layer"><div class="pane" style="top: 20px">Tooltip</div></div>',
            async (page, stage) => {
                await page.waitForTimeout(300);
                // A tooltip within the content: its own height.
                expect(await shownHeight(page)).toBe(316);
                // A snackbar at the bottom of the screen: the screen height.
                await run(stage, "const pane = document.querySelector('.pane'); pane.style.top = ''; pane.style.bottom = '24px';");
                await page.waitForTimeout(300);
                expect(await shownHeight(page)).toBe(SCREEN);
            }
        ));

    describe('gives a bar fixed at the bottom of the screen the screen height once it has moved onto it by a transform', () => {
        // The move starts 100 ms after the class changed, so that the measure the class change causes sees the bar off the screen.
        for (const [what, css] of [
            ['a transition', '.bar.in { transform: none; transition: transform 200ms 100ms; }'],
            ['an animation', '.bar.in { animation: slide-in 200ms 100ms both; } @keyframes slide-in { from { transform: translateY(100%); } to { transform: none; } }']
        ]) {
            it(what, () =>
                inStage(
                    `.bar { position: fixed; left: 0; right: 0; bottom: 0; height: 56px; transform: translateY(100%); } ${css}`,
                    '<div style="height: 200px">Page</div><nav class="bar">Tabs</nav>',
                    async (page, stage) => {
                        await page.waitForTimeout(300);
                        expect(await shownHeight(page)).toBe(216);
                        await run(stage, "document.querySelector('.bar').classList.add('in');");
                        await page.waitForTimeout(800);
                        expect(await shownHeight(page)).toBe(SCREEN);
                    }
                )
            );
        }
    });

    it('reports for each new screen, with its seq, even at the same height, and the screen height of content that takes it', () =>
        inStage('', '<div style="height: 300px">Page</div><div id="shell"></div>', async (page, stage) => {
            await page.waitForTimeout(300);
            await page.evaluate(() => (window as unknown as { harness: Parent }).harness.switchScreen(812));
            await page.waitForTimeout(300);
            expect(await reportsOf(page)).toEqual([
                { height: 316, seq: 1 },
                { height: 316, seq: 2 }
            ]);
            await run(stage, "document.getElementById('shell').style.height = '100vh';");
            await page.waitForTimeout(300);
            expect((await reportsOf(page)).at(-1)).toEqual({ height: 812, seq: 2 });
            expect(await shownHeight(page)).toBe(812);
        }));

    it('measures again when the stage has its new size only after the message about it', () =>
        inStage(
            '.bar { position: fixed; left: 0; right: 0; bottom: 0; display: none; height: 56px; } @media (min-height: 810px) { .bar { display: block; } }',
            '<div style="height: 200px">Page</div><nav class="bar">Tabs</nav>',
            async (page) => {
                expect(await shownHeight(page)).toBe(216);
                // At 812px a media query shows a bar fixed at the bottom of the screen, which changes nothing in the flow.
                await page.evaluate(() => (window as unknown as { harness: Parent }).harness.switchScreen(812, 150));
                await page.waitForTimeout(500);
                expect(await shownHeight(page)).toBe(812);
            }
        ));

    it('judges the content again at a new screen height, where a media query makes it take the height of the screen', () =>
        inStage('.page { height: 200px; } @media (min-height: 810px) { .page { height: 100vh; } }', '<div class="page">Page</div>', async (page) => {
            expect(await shownHeight(page)).toBe(216);
            await page.evaluate(() => (window as unknown as { harness: Parent }).harness.switchScreen(812));
            await page.waitForTimeout(300);
            expect(await shownHeight(page)).toBe(812);
        }));
});
