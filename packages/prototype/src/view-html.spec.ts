import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { runScript } from './__test-utils__/page.js';
import { readViewScript, unavailableViewHtml, VIEW_MIME, VIEW_URI, viewHtml } from './view-html.js';

/** The page as the browser parses it, without running anything. */
function parse(html: string): Document {
    return new JSDOM(html).window.document;
}

describe('viewHtml', () => {
    it('names the resource of the view and its MIME type as MCP Apps want them', () => {
        expect(VIEW_URI).toBe('ui://ng-prism/prototype.html');
        expect(VIEW_MIME).toBe('text/html;profile=mcp-app');
    });

    it('carries the runtime as inert text for the stage, and the view script inline', () => {
        const document = parse(viewHtml({ js: 'window.__runtime = 1;', css: 'body { color: red; }' }, 'window.__view = 1;'));
        const runtime = document.getElementById('prism-runtime');
        const css = document.getElementById('prism-runtime-css');
        const scripts = [...document.querySelectorAll('script')].filter((script) => !script.hasAttribute('type'));

        expect(runtime?.tagName).toBe('SCRIPT');
        expect(runtime?.getAttribute('type')).toBe('text/plain');
        expect(runtime?.textContent).toBe('window.__runtime = 1;');
        expect(css?.tagName).toBe('STYLE');
        expect(css?.getAttribute('type')).toBe('text/plain');
        expect(css?.textContent).toBe('body { color: red; }');
        expect(scripts.map((script) => script.textContent)).toEqual(['window.__view = 1;']);
    });

    it('lets no frame of the page load an address, before anything else of its head', () => {
        const document = parse(viewHtml({ js: '', css: '' }, ''));
        const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]');

        expect(policy?.getAttribute('content')).toBe("frame-src 'none'");
        expect([...document.head.children].indexOf(policy as Element)).toBeLessThan(document.head.children.length - 2);
    });

    it('masks what would end the runtime early, and the runtime still does the same', () => {
        const js = 'window.__probe = ["</script>", "</SCRIPT >", "<!-- <script>", /<\\/script>/.source, `</script>`];';
        const css = '.a::before { content: "</style>"; }';
        const dom = new JSDOM(viewHtml({ js, css }, 'window.__view = 1;'), { runScripts: 'dangerously' });
        const { document } = dom.window;
        const window = dom.window as unknown as { __view?: number; __probe?: string[] };

        // The view script after the runtime ran: nothing in the runtime ended its element and started another.
        expect(window.__view).toBe(1);
        expect(document.querySelectorAll('script')).toHaveLength(2);
        expect(document.querySelectorAll('style')).toHaveLength(1);
        expect(document.getElementById('prism-runtime-css')?.textContent).toBe('.a::before { content: "<\\/style>"; }');

        runScript(dom, document.getElementById('prism-runtime')?.textContent ?? '');
        expect(window.__probe).toEqual(['</script>', '</SCRIPT >', '<!-- <script>', '<\\/script>', '</script>']);
    });

    it('masks the view script as well', () => {
        const dom = new JSDOM(viewHtml({ js: '', css: '' }, 'window.__view = "</script><!--<script>";'), { runScripts: 'dangerously' });

        expect((dom.window as unknown as { __view?: string }).__view).toBe('</script><!--<script>');
    });

    it('inlines the view that the build writes to dist/view/view.js', () => {
        const built = readFileSync(join(__dirname, '../dist/view/view.js'), 'utf-8');

        expect(readViewScript()).toBe(built);
        expect(viewHtml({ js: '', css: '' })).toContain(built.slice(0, 200));
    });
});

describe('unavailableViewHtml', () => {
    it('says why there is no prototype, escaped', () => {
        const document = parse(unavailableViewHtml('Nx workspaces are not supported <yet>'));

        expect(document.body.textContent).toContain('Nx workspaces are not supported <yet>');
        expect(document.querySelectorAll('yet')).toHaveLength(0);
    });
});
