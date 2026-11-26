import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright';
import type { createStageFrame } from './stage-frame.js';
import type { StageFrameLoad } from './stage-messages.js';

/**
 * `createStageFrame` on its own, in a page as the stage has it: the page of a frame in the stage's root, and the host of
 * a prototype in its area, whatever the area's own layout. The view's specs (view.chromium.spec.ts) cover the frame in
 * the whole stack.
 */

/** `createStageFrame`, bundled for the page as `window.createStageFrame`. */
async function bundleStageFrame(): Promise<string> {
    const result = await build({
        stdin: {
            contents: "import { createStageFrame } from './stage-frame.ts';\n(window as any).createStageFrame = createStageFrame;\n",
            resolveDir: __dirname,
            loader: 'ts'
        },
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        loader: { '.css': 'text' },
        write: false,
        logLevel: 'error'
    });

    return result.outputFiles[0].text;
}

/** The areas a prototype goes into, by the layout they give their children; each has a padding and a border. */
const AREAS: [string, string][] = [
    ['a block', 'display: block'],
    ['a flex container in a row', 'display: flex; gap: 8px'],
    ['a flex container in a column that aligns its items at the start', 'display: flex; flex-direction: column; align-items: flex-start'],
    ['an inline flex container of a width', 'display: inline-flex; width: 900px'],
    ['a grid of three columns', 'display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: 100px 1fr; gap: 16px'],
    ['a grid that centres its items', 'display: grid; place-items: center']
];

/** Where the host of the prototype is, and the content box of the area it went into. */
interface Placed {
    host: { x: number; width: number };
    content: { x: number; width: number };
}

describe('the frame in the stage', () => {
    let browser: Browser;
    let script: string;
    let page: Page;

    beforeAll(async () => {
        [browser, script] = await Promise.all([chromium.launch(), bundleStageFrame()]);
        page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    });

    afterAll(async () => {
        await browser?.close();
    });

    /** Mounts a prototype of one short line into the area `n2` of a page, whose CSS gives the area `layout`. */
    async function place(layout: string): Promise<Placed> {
        await page.setContent('<!doctype html><html><body><div data-prism-stage style="display: flow-root"></div></body></html>');
        await page.addScriptTag({ content: script });

        const load: StageFrameLoad = {
            page: {
                width: 1280,
                html: '<div class="ngp-frame" data-ngp-id="n1"><section class="area" data-ngp-id="n2"><p>The filters as they are</p><p>Two of them</p></section></div>',
                css: `.ngp-frame { margin: 0 } .ngp-frame .area { ${layout}; padding: 10px 30px; border: 2px solid #ccc; }`,
                bytes: 0
            },
            area: 'n2',
            visible: true,
            scale: 1
        };

        return page.evaluate((load) => {
            const create = (window as unknown as { createStageFrame: typeof createStageFrame }).createStageFrame;
            const root = document.querySelector('[data-prism-stage]') as HTMLElement;
            const frame = create(root, load, { picked: () => undefined, areaFound: () => undefined });

            frame.host.innerHTML = '<span>Filter</span>';

            const area = document.querySelector('[data-ngp-id="n2"]') as HTMLElement;
            const style = getComputedStyle(area);
            const box = area.getBoundingClientRect();
            const host = frame.host.getBoundingClientRect();

            return {
                host: { x: host.x, width: host.width },
                content: {
                    x: box.x + area.clientLeft + parseFloat(style.paddingLeft),
                    width: area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
                }
            };
        }, load);
    }

    it.each(AREAS)('gives the prototype the whole content box of %s', async (_kind, layout) => {
        const { host, content } = await place(layout);

        expect(content.width).toBeGreaterThan(100);
        expect(host).toEqual(content);
    });
});
