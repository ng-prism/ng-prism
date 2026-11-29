import { readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { build } from 'esbuild';
import { type BrowserContext, chromium, type Page } from 'playwright';
import { TEST_FONT_TYPES, testFont, type TestFontFormat } from '../__test-utils__/font.js';
import { makeTempDir } from '../__test-utils__/tree.js';
import { prepareWorkDir, type WorkDir } from '../app/work-dir.js';
import type { PrototypeConfigStatic } from '../shared/prototype-config.types.js';
import { createFrameBrowser, type FrameBrowser } from './browser.js';
import { createFrameStore } from './frame-store.js';
import { forgetIds, type LiftedPage, liftPageScript } from './lift-page.js';
import type { LiftedFrame } from './lift.js';
import type { FrameNode } from './structure.js';

const FIXTURE = join(__dirname, '__fixtures__', 'page');

const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

/** The cookie of the logged-in session: the server sends the logo only with it. */
const SESSION = { name: 'session', value: 'fixture-session' };

/** Serves `handle` on a port of its own, which makes an origin of its own. */
async function serve(handle: (request: IncomingMessage, response: ServerResponse) => void): Promise<{ server: Server; origin: string }> {
    const server = createServer(handle);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

function send(response: ServerResponse, status: number, type: string, body: string | Buffer): void {
    response.writeHead(status, { 'content-type': type });
    response.end(body);
}

/**
 * Sends the font a path names, `…/fixture-sans.woff2` a font of the family "Fixture Sans" as WOFF2, with CORS, which a
 * font from another origin needs; `false` when the path names none.
 */
function sendFont(response: ServerResponse, pathname: string): boolean {
    const [, name, format] = /\/([a-z-]+)\.(woff2|woff|ttf)$/.exec(pathname) ?? [];

    if (name === undefined) return false;

    const family = name.replace(/(^|-)([a-z])/g, (_match, dash: string, letter: string) => `${dash === '' ? '' : ' '}${letter.toUpperCase()}`);

    response.writeHead(200, { 'content-type': TEST_FONT_TYPES[format as TestFontFormat], 'access-control-allow-origin': '*' });
    response.end(testFont(family, format as TestFontFormat));
    return true;
}

/** What the page shows of the logged-in app, which must reach neither the structure nor what is stored about the frame. */
const PAGE_DATA = [
    'Max',
    'Mustermann',
    'Kandidat',
    '12345',
    'example.com',
    'mailto',
    'hunter2',
    'Call ',
    'Search for',
    'Photo of',
    'Menu of',
    'Filters of',
    'Profile of',
    'Write to',
    'Interview',
    'fixture-session'
];

const REDACT: PrototypeConfigStatic['frame']['redact'] = [
    { pattern: 'Max \\w+', replacement: 'Name' },
    { pattern: '[\\w.]+@example\\.com', replacement: 'mail@example.org' },
    { selector: '.secret-id', replacement: 'Candidate ID' }
];

function nodes(node: FrameNode): FrameNode[] {
    return [node, ...(node.children ?? []).flatMap(nodes)];
}

describe('the frame browser', () => {
    let app: { server: Server; origin: string };
    let remote: { server: Server; origin: string };
    let root: string;
    let workDir: WorkDir;
    let browser: FrameBrowser;
    let context: BrowserContext;
    let page: Page;
    const frames: LiftedFrame[] = [];
    let frame: LiftedFrame;
    /** The answers to the requests for fonts under `/assets/held-fonts/`, which the server holds until a spec sends them. */
    const heldFonts: (() => void)[] = [];

    /** Takes the page through the binding the guide bar calls, and waits for the frame. */
    async function take(): Promise<LiftedFrame> {
        const count = frames.length;

        await page.evaluate(() => (window as unknown as { __ngPrismTakePage(): Promise<unknown> }).__ngPrismTakePage());
        expect(frames).toHaveLength(count + 1);
        return frames[count];
    }

    beforeAll(async () => {
        remote = await serve((request, response) => {
            if (request.url === '/remote.css') send(response, 200, 'text/css', readFileSync(join(FIXTURE, 'remote.css')));
            else if (!sendFont(response, request.url ?? '')) send(response, 404, 'text/plain', 'Not found');
        });
        app = await serve((request, response) => {
            const url = new URL(request.url ?? '/', 'http://localhost');

            if (url.pathname === '/candidates/12345/profile') {
                send(response, 200, 'text/html', readFileSync(join(FIXTURE, 'index.html'), 'utf-8').replace('REMOTE_ORIGIN', remote.origin));
            } else if (url.pathname === '/assets/logo.png' && !(request.headers.cookie ?? '').includes(`${SESSION.name}=${SESSION.value}`)) {
                send(response, 401, 'text/plain', 'Log in first');
            } else if (url.pathname.startsWith('/assets/fonts/')) {
                if (!sendFont(response, url.pathname)) send(response, 404, 'text/plain', 'Not found');
            } else if (url.pathname.startsWith('/assets/held-fonts/')) {
                heldFonts.push(() => {
                    if (!sendFont(response, url.pathname)) send(response, 404, 'text/plain', 'Not found');
                });
            } else if (url.pathname.startsWith('/assets/') && TYPES[extname(url.pathname)] !== undefined) {
                try {
                    send(response, 200, TYPES[extname(url.pathname)], readFileSync(join(FIXTURE, url.pathname.slice('/assets/'.length))));
                } catch {
                    send(response, 404, 'text/plain', 'Not found');
                }
            } else {
                send(response, 404, 'text/plain', 'Not found');
            }
        });

        root = makeTempDir('frame-browser');
        workDir = prepareWorkDir(root);
        browser = createFrameBrowser({
            workDir,
            config: { hasProviders: false, frame: { url: `${app.origin}/candidates/12345/profile?tab=cv#notes`, redact: REDACT }, scan: { exclude: [] } },
            launch: async (profileDir) => {
                context = await chromium.launchPersistentContext(profileDir, { headless: true, viewport: { width: 1280, height: 800 } });
                await context.addCookies([{ ...SESSION, url: app.origin }]);
                return context;
            }
        });
        browser.onTake((taken) => frames.push(taken));

        expect(browser.status()).toBe('closed');
        await browser.open();
        expect(browser.status()).toBe('open');

        page = context.pages()[0];
        await page.waitForLoadState('load');
        frame = await take();
    });

    afterAll(async () => {
        await browser?.close();
        app?.server.close();
        remote?.server.close();
        if (root !== undefined) rmSync(root, { recursive: true, force: true });
    });

    it('lifts the page at three widths without scripts and with ids for the structure', () => {
        expect(frame.widths.map(({ width }) => width)).toEqual([1280, 768, 375]);
        for (const { html } of frame.widths) {
            expect(html).not.toContain('<script');
            expect(html).not.toContain('<noscript');
            expect(html).not.toContain('<template');
            expect(html).toContain('data-ngp-id=');
            expect(html).not.toContain('ng-prism-guide');
        }
    });

    it('stands the html and body of the page in for one root element of the frame, with their classes', () => {
        const html = frame.widths[0].html;

        expect(html).toMatch(/^<div class="ngp-frame theme-light app-body" [^>]*data-ngp-id="n1"/);
        expect(html).toContain('data-theme="light"');
        expect(frame.structure.root).toMatchObject({ id: 'n1', tag: 'body' });
    });

    it('takes no event handler, no Angular debug attribute and no live element with it', () => {
        const html = frame.widths[0].html;

        expect(html).not.toMatch(/\son\w+=/);
        expect(html).not.toContain('ng-reflect-');
        expect(html).not.toContain('<canvas');
        expect(html).not.toContain('<iframe');
        expect(html).toMatch(/<div class="chart" data-ngp-id="n\d+" data-ngp-placeholder="canvas" style="[^"]*width: 200px; height: 100px;/);
        expect(html).toMatch(/<div class="embed" data-ngp-id="n\d+" data-ngp-placeholder="iframe" style="[^"]*width: 300px; height: 150px;/);
    });

    it('writes what the designer typed and picked into the attributes, but no password', () => {
        const html = frame.widths[0].html;

        expect(html).toMatch(/<input class="search" [^>]*value="Name"/);
        expect(html).toMatch(/<input class="flag" type="checkbox" [^>]*checked=""/);
        expect(html).toMatch(/<textarea class="notes"[^>]*>Call Name<\/textarea>/);
        expect(html).toMatch(/<option[^>]*selected="">Interview<\/option>/);
        expect(html).not.toContain('hunter2');
    });

    it('keeps the media rule that only applies at 375', () => {
        expect(frame.widths[2].css).toContain('@media (width <= 400px)');
        expect(frame.widths[2].css).toContain('.mobile-only');
        expect(frame.widths[0].css).not.toContain('@media (width <= 400px)');
        expect(frame.widths[1].css).not.toContain('@media (width <= 400px)');
        for (const { css } of frame.widths) expect(css).not.toContain('@media print');
    });

    it('keeps the rules that are used, and their fonts and keyframes, and drops the rest', () => {
        const css = frame.widths[0].css;

        expect(css).toContain(':where(.ngp-frame) .avatar');
        expect(css).toContain(':where(.ngp-frame) .inline-rule');
        expect(css).toMatch(/\.ngp-frame\s*\{[^}]*--brand/);
        expect(css).toContain('@keyframes pulse');
        expect(css).toMatch(/@font-face \{ font-family: "Fixture Sans"; src: url\("data:font\/woff2;base64,/);
        expect(css).not.toContain('never-used-anywhere');
        expect(css).not.toContain('never-run');
        expect(css).not.toContain('Unused Face');
    });

    it('keeps only the fonts the page loaded, from another origin too, each with the one file Chrome took of it', () => {
        for (const { css } of frame.widths) {
            const faces = css.match(/@font-face \{[^}]*\}/g) ?? [];

            // Not the weight of Fixture Sans that no text has, nor its range that no text is in, nor Remote Sans in italic.
            expect(faces).toHaveLength(2);
            expect(faces[0]).toMatch(/^@font-face \{ font-family: "Fixture Sans"; src: url\("data:font\/woff2;base64,[^"]+"\) format\("woff2"\); \}$/);
            expect(faces[1]).toMatch(/^@font-face \{ font-family: "Remote Sans"; src: .*url\("data:font\/woff2;base64,[^"]+"\) format\("woff2"\).*; \}$/);
            expect(faces.map((face) => face.split('url(').length - 1)).toEqual([1, 1]);
        }
        expect(frame.dropped).toEqual({ images: 1, fonts: 0 });
    });

    it('keeps the local() sources of a face where they are, around its one file', () => {
        // Remote Sans lists a local font, its woff2 and ttf, and another local font.
        for (const { css } of frame.widths) {
            expect(css).toMatch(
                /@font-face \{ font-family: "Remote Sans"; src: local\("Remote Sans Local"\), url\("data:font\/woff2;base64,[^"]+"\) format\("woff2"\), local\("Remote Sans Last"\); \}/
            );
        }
    });

    it('reads the stylesheet of another origin through the browser context', () => {
        expect(frame.widths[0].css).toContain(':where(.ngp-frame) .remote-badge');
        expect(frame.widths[0].css).not.toContain('remote-unused');
    });

    it('scopes the root of the page under .ngp-frame, a class of html included', () => {
        const css = frame.widths[0].css;

        // `body` as an element's name, `:root` (with `--brand`, checked above) as a class: as specific as they were.
        expect(css).toMatch(/div:where\(\.ngp-frame\) \{ margin: 0px; font-family: "Fixture Sans", sans-serif;/);
        expect(css).toContain(':where(.ngp-frame).theme-light .topbar');
        expect(css).not.toMatch(/(^|[},]\s*)(body|html|:root)\b/);
    });

    it('redacts names in text and attributes', () => {
        for (const { html } of frame.widths) {
            expect(html).not.toContain('Max Mustermann');
            expect(html).toContain('<h1 class="candidate-name" data-ngp-id="n');
            expect(html).toMatch(/<h1 class="candidate-name" data-ngp-id="n\d+">Name<\/h1>/);
            expect(html).toMatch(/<img class="avatar" [^>]*alt="Name"/);
            expect(html).toContain('title="Write to Name"');
            expect(html).toContain('placeholder="Search for Name"');
            expect(html).toContain('aria-label="Menu of Name"');
            expect(html).toContain('>mail@example.org</p>');
            expect(html).toMatch(/<span class="secret-id" data-ngp-id="n\d+">Candidate ID<\/span>/);
        }
    });

    it('inlines a small image and drops a big one', () => {
        const html = frame.widths[0].html;

        expect(html).toMatch(/<img class="avatar" src="data:image\/png;base64,/);
        expect(html).toMatch(/<img class="photo" src="data:image\/svg\+xml,[^"]*" [^>]*width="240" height="160"/);
        expect(frame.widths[0].css).toContain('url("data:image/png;base64,');
        expect(frame.dropped).toEqual({ images: 1, fonts: 0 });
    });

    it('keeps nothing of the page that the view could load from elsewhere', () => {
        for (const { html, css } of frame.widths) {
            expect(html).not.toContain(app.origin);
            expect(css).not.toContain(app.origin);
            expect(css).not.toContain(remote.origin);
            expect(html).not.toContain('__ngp_asset');
            expect(css).not.toContain('__ngp_asset');
        }
    });

    it('counts the bytes of each width', () => {
        for (const { html, css, bytes } of frame.widths) expect(bytes).toBe(Buffer.byteLength(html) + Buffer.byteLength(css));
    });

    it('stores the url masked, and redacted, and when it was taken', () => {
        expect(frame.url).toBe(`${app.origin}/candidates/:id/profile`);
        expect(Date.parse(frame.takenAt)).toBeGreaterThan(Date.now() - 60_000);
    });

    it('describes the structure without any text', () => {
        const structure = JSON.stringify(frame.structure);

        expect(structure).not.toMatch(/Max|Mustermann|Kandidaten/);
        for (const data of PAGE_DATA) expect(structure).not.toContain(data);
        // Of the attributes only class and role: no id, title, alt, aria-label, data-*, href or src value.
        expect(structure).not.toMatch(/candidate-12345|data-|href|src|alt|title|aria-/);
    });

    it('names a frame after the component of its route, so that what the store lists holds no page data either', () => {
        const store = createFrameStore(workDir.frames);
        const name = store.save(frame);

        store.saveArea(name, nodes(frame.structure.root).find(({ tag }) => tag === 'app-candidate-page')?.id ?? '');

        const listed = JSON.stringify(store.list());

        expect(name).toBe('Candidate Page');
        expect(listed).not.toContain('candidates');
        for (const data of PAGE_DATA) expect(listed).not.toContain(data);
    });

    it('describes landmarks, headings, the outlet and up to five classes, and leaves out what cannot be seen', () => {
        const all = nodes(frame.structure.root);
        const byTag = (tag: string): FrameNode | undefined => all.find((node) => node.tag === tag);
        const main = byTag('main');

        expect(byTag('header')).toMatchObject({ landmark: 'banner', classes: ['topbar'] });
        expect(byTag('nav')).toMatchObject({ landmark: 'navigation' });
        expect(byTag('footer')).toMatchObject({ landmark: 'contentinfo', role: 'contentinfo' });
        expect(byTag('form')).toMatchObject({ landmark: 'form' });
        expect(byTag('h1')).toMatchObject({ heading: 1 });
        expect(byTag('h2')).toMatchObject({ heading: 2 });
        expect(byTag('app-candidate-page')?.classes).toEqual(['page', 'one', 'two', 'three', 'four']);
        // A plain div with one child is drawn together onto it; the inner one holds two, the outlet and the routed page.
        const inner = all.find(({ classes }) => classes?.includes('layout-inner'));

        expect(main?.children).toEqual([inner]);
        expect(inner?.children?.map(({ tag }) => tag)).toEqual(['router-outlet', 'app-candidate-page']);
        expect(inner?.children?.[0]).toMatchObject({ outlet: true, size: { width: 0, height: 0 } });
        expect(main?.size.width).toBe(1280);
        expect(all.filter(({ classes }) => classes?.includes('layout'))).toEqual([]);
        // Not shown at 1280, 2 × 2 px, hidden: not there.
        expect(all.filter(({ classes }) => classes?.some((name) => ['mobile-only', 'tiny'].includes(name)))).toEqual([]);
        expect(all.filter(({ tag }) => ['script', 'template', 'noscript', 'style', 'link'].includes(tag))).toEqual([]);
        expect(frame.structure.truncated).toBeUndefined();
    });

    it('gives the page back at 1280, without ids, with the guide bar, for the next take', async () => {
        expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });
        expect(await page.locator('[data-ngp-id]').count()).toBe(0);
        expect(await page.locator('#ng-prism-guide').count()).toBe(1);
        expect(browser.status()).toBe('open');
        // The page itself is left as it was: no redaction in the live page.
        expect(await page.locator('h1').textContent()).toBe('Max Mustermann');

        const again = await take();

        expect(again.widths.map(({ width }) => width)).toEqual([1280, 768, 375]);
        expect(again.structure).toEqual(frame.structure);
    });

    it('keeps the guide bar in a closed shadow root on top, and its clicks from the page', async () => {
        const guide = await page.evaluate(() => {
            const host = document.getElementById('ng-prism-guide') as HTMLElement;

            return { shadowRoot: host.shadowRoot, zIndex: getComputedStyle(host).zIndex, inBody: document.body.contains(host) };
        });

        expect(guide).toEqual({ shadowRoot: null, zIndex: '2147483647', inBody: false });

        const box = await page.locator('#ng-prism-guide').boundingBox();

        await page.evaluate(() => ((window as unknown as { __events: string[] }).__events.length = 0));
        await page.mouse.click((box?.x ?? 0) + 20, (box?.y ?? 0) + (box?.height ?? 0) / 2);
        expect(await page.evaluate(() => (window as unknown as { __events: string[] }).__events)).toEqual([]);
    });

    it('takes the page when the designer clicks the button of the guide bar', async () => {
        const count = frames.length;
        const cdp = await context.newCDPSession(page);
        const { root: documentNode } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: CdpNode };
        const button = findButton(documentNode, 'Take this page');

        expect(button).toBeDefined();

        const { model } = (await cdp.send('DOM.getBoxModel', { nodeId: button?.nodeId ?? 0 })) as { model: { content: number[] } };
        const [x1, y1, , , x3, y3] = model.content;

        await page.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
        // The listeners get the frame before the bar says so and the browser is done taking.
        for (const start = Date.now(); (frames.length === count || browser.status() !== 'open') && Date.now() - start < 20_000;) await page.waitForTimeout(50);
        expect(frames).toHaveLength(count + 1);
        expect(browser.status()).toBe('open');
        expect(await page.evaluate(() => (window as unknown as { __events: string[] }).__events)).toEqual([]);
    });

    it('lifts with the page functions as a bundle carries them, which the page gets as source', async () => {
        // bin.js is bundled by esbuild (scripts/bundle-dist.mjs): a helper it adds to a function body, or a name it
        // renames, would break the copy in the page, where nothing of the module exists.
        const out = join(root, 'lift-page.bundle.cjs');

        await build({ entryPoints: [join(__dirname, 'lift-page.ts')], outfile: out, bundle: true, format: 'cjs', platform: 'node', target: 'node22', logLevel: 'error' });

        const bundled = require(out) as typeof import('./lift-page.js');
        const lifted = (await page.evaluate(
            bundled.liftPageScript({ first: true, redact: REDACT, foreignSheets: {}, guideId: 'not-the-guide', idAttribute: 'data-ngp-id' })
        )) as LiftedPage;

        await page.evaluate(bundled.forgetIds, 'data-ngp-id');
        expect(lifted.html).toMatch(/<h1 class="candidate-name" data-ngp-id="n\d+">Name<\/h1>/);
        expect(lifted.structure?.root.tag).toBe('body');
        expect(await page.locator('#ng-prism-guide').count()).toBe(1);
    });

    it('lifts nothing with a selector rule that is no selector, and names the rule, so that no text escapes it', async () => {
        const redact = [...REDACT, { selector: '.secret-id[', replacement: 'Candidate ID' }];

        await expect(page.evaluate(liftPageScript({ first: true, redact, foreignSheets: {}, guideId: 'ng-prism-guide', idAttribute: 'data-ngp-id' }))).rejects.toThrow(
            'The redaction rule { selector: ".secret-id[" } is no valid CSS selector, so the page is not taken: fix it in the frame.redact of ng-prism.prototype.ts.'
        );
        // Refused before the page got its ids.
        expect(await page.locator('[data-ngp-id]').count()).toBe(0);
    });

    it('keeps a face that the page still loads when the lift stops waiting for the fonts', async () => {
        /** The status of the face of Slow Sans in the page. */
        const slowFace = (): Promise<string | undefined> =>
            page.evaluate(() => {
                let status: string | undefined;

                document.fonts.forEach((face) => {
                    if (face.family === 'Slow Sans') status = face.status;
                });
                return status;
            });

        // Text in a face whose file the server holds back: Chrome has started to load it, and does not finish.
        await page.evaluate(() => {
            const style = document.createElement('style');
            const text = document.createElement('p');

            style.id = 'slow-face';
            style.textContent =
                "@font-face { font-family: 'Slow Sans'; src: url('/assets/held-fonts/slow-sans.woff2') format('woff2'); } .slow { font-family: 'Slow Sans'; }";
            text.className = 'slow';
            text.textContent = 'Slow';
            document.head.append(style);
            document.body.append(text);
        });
        try {
            for (const start = Date.now(); (await slowFace()) !== 'loading' && Date.now() - start < 5000;) await page.waitForTimeout(20);

            const lifted = (await page.evaluate(
                liftPageScript({ first: true, redact: REDACT, foreignSheets: {}, guideId: 'not-the-guide', idAttribute: 'data-ngp-id' })
            )) as LiftedPage;

            await page.evaluate(forgetIds, 'data-ngp-id');
            expect(await slowFace()).toBe('loading');
            expect(lifted.css).toMatch(/@font-face \{ font-family: "Slow Sans"; src: url\("__ngp_asset_\d+__"\) format\("woff2"\); \}/);
        } finally {
            for (const send of heldFonts.splice(0)) send();
            await page.evaluate(() => {
                document.getElementById('slow-face')?.remove();
                document.querySelector('p.slow')?.remove();
            });
        }
    });

    it('closes', async () => {
        await browser.close();
        expect(browser.status()).toBe('closed');
    });
});

interface CdpNode {
    nodeId: number;
    nodeName: string;
    nodeValue?: string;
    children?: CdpNode[];
    shadowRoots?: CdpNode[];
}

/** The `<button>` with `text` in a document of the DevTools protocol, closed shadow roots included. */
function findButton(node: CdpNode, text: string): CdpNode | undefined {
    if (node.nodeName === 'BUTTON' && (node.children ?? []).some((child) => child.nodeValue?.includes(text))) return node;
    for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) {
        const found = findButton(child, text);

        if (found !== undefined) return found;
    }
    return undefined;
}
