import { scopeCss } from './scope-css.js';

describe('scopeCss', () => {
    it('scopes :root, html and body under .ngp-frame', () => {
        expect(scopeCss('body{margin:0}:root{--a:1px}', '.ngp-frame')).toBe('.ngp-frame{margin:0}.ngp-frame{--a:1px}');
        expect(scopeCss('html { color: red; }', '.ngp-frame')).toBe('.ngp-frame { color: red; }');
    });

    it('keeps what qualifies the root, and merges html and body into the one root', () => {
        expect(scopeCss('body.dark .card{color:#fff}', '.ngp-frame')).toBe('.ngp-frame.dark .card{color:#fff}');
        expect(scopeCss('html[dir="rtl"] > body:not(.x) > app-root{}', '.ngp-frame')).toBe('.ngp-frame[dir="rtl"]:not(.x) > app-root{}');
        // `:root` is always true of the root, and would never be of the element that stands for it.
        expect(scopeCss(':root:root{--b:2px}html:root.dark{--c:3px}', '.ngp-frame')).toBe('.ngp-frame{--b:2px}.ngp-frame.dark{--c:3px}');
    });

    it('puts a selector of an element below the scope', () => {
        expect(scopeCss('button:hover > span{x:1}', '.ngp-frame')).toBe('.ngp-frame button:hover > span{x:1}');
        expect(scopeCss('app-root + aside{x:1}', '.ngp-frame')).toBe('.ngp-frame app-root + aside{x:1}');
    });

    it('lets a selector that may name the root (a class of body, say) also match the scope itself', () => {
        // The page's html and body become the scope's element, with their classes: `.mat-typography h1` has to match it.
        expect(scopeCss('.mat-typography h1{x:1}', '.ngp-frame')).toBe('.ngp-frame .mat-typography h1, .ngp-frame.mat-typography h1{x:1}');
        expect(scopeCss('[data-theme="dark"] > .card, .a::before{x:1}', '.ngp-frame')).toBe(
            '.ngp-frame [data-theme="dark"] > .card, .ngp-frame[data-theme="dark"] > .card, .ngp-frame .a::before, .ngp-frame.a::before{x:1}'
        );
        expect(scopeCss('*, *::after{box-sizing:border-box}', '.ngp-frame')).toBe(
            '.ngp-frame *, .ngp-frame, .ngp-frame *::after, .ngp-frame::after{box-sizing:border-box}'
        );
    });

    it('gives the root no sibling', () => {
        expect(scopeCss('.a ~ .b{x:1}', '.ngp-frame')).toBe('.ngp-frame .a ~ .b{x:1}');
    });

    it('does not take an element whose name starts like a root for the root', () => {
        expect(scopeCss('html-viewer, body-text{x:1}', '.ngp-frame')).toBe('.ngp-frame html-viewer, .ngp-frame body-text{x:1}');
    });

    it('splits a list at its own commas only, and reads escapes as part of a name', () => {
        expect(scopeCss(':is(.a, .b) .c, [title="x, y"] p{x:1}', '.ngp-frame')).toBe(
            '.ngp-frame :is(.a, .b) .c, .ngp-frame:is(.a, .b) .c, .ngp-frame [title="x, y"] p, .ngp-frame[title="x, y"] p{x:1}'
        );
        expect(scopeCss('.md\\:flex p{x:1}', '.ngp-frame')).toBe('.ngp-frame .md\\:flex p, .ngp-frame.md\\:flex p{x:1}');
    });

    it('scopes the rules inside @media, @supports, @layer and @container', () => {
        const css = '@media (max-width: 400px){body{x:1}p{y:2}}@supports (display:grid){p{z:3}}@layer base{p{}}@container card (min-width: 1px){p{}}';

        expect(scopeCss(css, '.ngp-frame')).toBe(
            '@media (max-width: 400px){.ngp-frame{x:1}.ngp-frame p{y:2}}@supports (display:grid){.ngp-frame p{z:3}}@layer base{.ngp-frame p{}}@container card (min-width: 1px){.ngp-frame p{}}'
        );
    });

    it('leaves the insides of @font-face, @keyframes and statements as they are', () => {
        const css = '@layer a, b;@font-face{font-family:"X";src:url("data:font/woff2;base64,AA")}@keyframes spin{from{opacity:0}50%{opacity:1}to{opacity:0}}';

        expect(scopeCss(css, '.ngp-frame')).toBe(css);
    });

    it('does not scope rules nested in a rule a second time', () => {
        expect(scopeCss('p{color:red;&:hover{color:blue}.title{x:1}}', '.ngp-frame')).toBe('.ngp-frame p{color:red;&:hover{color:blue}.title{x:1}}');
    });

    it('is not misled by braces and commas in strings, urls and comments', () => {
        const css = '/* a{b} */p::before{content:"}{,"}p{background:url("x{y}.png")}';

        expect(scopeCss(css, '.ngp-frame')).toBe('/* a{b} */.ngp-frame p::before{content:"}{,"}.ngp-frame p{background:url("x{y}.png")}');
    });
});
