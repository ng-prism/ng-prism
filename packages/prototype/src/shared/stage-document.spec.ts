import { JSDOM } from 'jsdom';
import { STAGE_CSP, stageDocument } from './stage-document.js';

/** The document as the browser parses it, without running anything. */
function parse(html: string): Document {
    return new JSDOM(html).window.document;
}

describe('stageDocument', () => {
    it('puts the policy first and masks </script in the runner', () => {
        const html = stageDocument('a</script>b');
        const document = parse(html);
        const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]');

        expect(html).toContain('a<\\/script>b');
        expect(policy?.getAttribute('content')).toBe(STAGE_CSP);
        // After the charset, which has to come first, before anything that could load or run.
        expect([...document.head.children].map((element) => element.outerHTML)).toEqual([
            '<meta charset="utf-8">',
            `<meta http-equiv="Content-Security-Policy" content="${STAGE_CSP}">`,
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
        ]);
    });

    it('runs the runner as the one script at the end of the body, unchanged by the masking', () => {
        const runner = 'window.__probe = ["</script>", "<!-- <script>", `</SCRIPT >`];';
        const dom = new JSDOM(stageDocument(runner), { runScripts: 'dangerously' });
        const { document } = dom.window;

        expect(document.querySelectorAll('script')).toHaveLength(1);
        expect(document.body.lastElementChild?.tagName).toBe('SCRIPT');
        expect((dom.window as unknown as { __probe?: string[] }).__probe).toEqual(['</script>', '<!-- <script>', '</SCRIPT >']);
    });

    it('loads nothing from the network: scripts and styles inline, images, media and fonts only as data', () => {
        expect(STAGE_CSP).toBe(
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'"
        );
    });
});
