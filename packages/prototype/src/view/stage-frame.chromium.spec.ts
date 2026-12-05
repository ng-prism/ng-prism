import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright';
import { scopeCss } from '../frame/scope-css.js';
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

    /**
     * Mounts `prototype` (HTML, with its styles in `prototypeCss`, which come after the page's, as Angular adds a
     * component's) into the area `n2` of a page whose root has the class `jh` and whose CSS, scoped as the lift scopes it,
     * is `pageCss`. Gives back what `measure` evaluates to.
     */
    async function mount<T>(pageCss: string, prototype: string, prototypeCss: string, measure: string): Promise<T> {
        await page.setContent('<!doctype html><html><body><div data-prism-stage style="display: flow-root"></div></body></html>');
        await page.addScriptTag({ content: script });

        const load: StageFrameLoad = {
            page: {
                width: 1280,
                html: '<div class="ngp-frame jh" data-ngp-id="n1"><section class="area" data-ngp-id="n2"><p>The jobs as they are</p></section></div>',
                css: scopeCss(pageCss, '.ngp-frame'),
                bytes: 0
            },
            area: 'n2',
            visible: true,
            scale: 1
        };

        return page.evaluate(
            ({ load, prototype, prototypeCss, measure }) => {
                const create = (window as unknown as { createStageFrame: typeof createStageFrame }).createStageFrame;
                const frame = create(document.querySelector('[data-prism-stage]') as HTMLElement, load, { picked: () => undefined, areaFound: () => undefined });
                const style = document.createElement('style');

                style.textContent = prototypeCss;
                document.head.append(style);
                frame.host.innerHTML = prototype;
                return (0, eval)(measure) as T;
            },
            { load, prototype, prototypeCss, measure }
        );
    }

    it("lets the prototype's styles win over the page's where they would in the app", async () => {
        // `.jh ul` (0,1,1) gives way to `.list[_ngcontent-a]` (0,2,0) in the app; scoped, it has to as well.
        const margin = await mount<string>(
            '.jh ul { margin: 0 0 0.75rem 1.5rem; }',
            '<ul class="list" _ngcontent-a><li>Job</li></ul>',
            '.list[_ngcontent-a] { margin: 0; padding: 0; }',
            "getComputedStyle(document.querySelector('.list')).marginLeft"
        );

        expect(margin).toBe('0px');
    });

    it('leaves out the background images of the area, which its content covered, and keeps the rest of its box', async () => {
        // A list that draws its loading skeleton as a background, under the items that cover it once they are there.
        const skeleton = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='100' height='40' fill='white'/%3E%3C/svg%3E\")";
        const area = await mount<{ image: string; color: string; border: string }>(
            `.area { background: #f5f5f9 ${skeleton} repeat-y; border: 2px solid #ccc; }`,
            '<p>Job</p>',
            '',
            "(() => { const s = getComputedStyle(document.querySelector('.area')); return { image: s.backgroundImage, color: s.backgroundColor, border: s.borderTopWidth }; })()"
        );

        expect(area).toEqual({ image: 'none', color: 'rgb(245, 245, 249)', border: '2px' });
    });
});
