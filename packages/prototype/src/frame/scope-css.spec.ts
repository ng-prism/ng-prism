import { scopeCss } from './scope-css.js';

describe('scopeCss', () => {
    it('scopes :root, html and body as the root, as specific as they were', () => {
        // The root is a `div`: `html` and `body` keep the weight of an element's name, `:root` that of a class.
        expect(scopeCss('body{margin:0}:root{--a:1px}', '.ngp-frame')).toBe('div:where(.ngp-frame){margin:0}.ngp-frame{--a:1px}');
        expect(scopeCss('html { color: red; }', '.ngp-frame')).toBe('div:where(.ngp-frame) { color: red; }');
    });

    it('keeps what qualifies the root, and merges html and body into the one root', () => {
        expect(scopeCss('body.dark .card{color:#fff}', '.ngp-frame')).toBe('div:where(.ngp-frame).dark .card{color:#fff}');
        expect(scopeCss('html[dir="rtl"] > body:not(.x) > app-root{}', '.ngp-frame')).toBe('div:is(div):where(.ngp-frame)[dir="rtl"]:not(.x) > app-root{}');
        // `:root` is always true of the root, and would never be of the element that stands for it.
        expect(scopeCss(':root:root{--b:2px}html:root.dark{--c:3px}', '.ngp-frame')).toBe('.ngp-frame:is(.ngp-frame){--b:2px}div.ngp-frame.dark{--c:3px}');
    });

    it('puts a selector of an element below the scope', () => {
        expect(scopeCss('button:hover > span{x:1}', '.ngp-frame')).toBe(':where(.ngp-frame) button:hover > span{x:1}');
        expect(scopeCss('app-root + aside{x:1}', '.ngp-frame')).toBe(':where(.ngp-frame) app-root + aside{x:1}');
    });

    it('adds nothing to the specificity of a selector below the scope, so that the styles of a prototype win where they win in the app', () => {
        // In the app, `.list[_ngcontent-a]` of a component (0,2,0) wins over `.jh ul` (0,1,1); `.ngp-frame .jh ul` would win.
        expect(scopeCss('.jh ul{margin-left:1.5rem}', '.ngp-frame')).toBe(':where(.ngp-frame) .jh ul, :where(.ngp-frame).jh ul{margin-left:1.5rem}');
    });

    it('lets a selector that may name the root (a class of body, say) also match the scope itself', () => {
        // The page's html and body become the scope's element, with their classes: `.mat-typography h1` has to match it.
        expect(scopeCss('.mat-typography h1{x:1}', '.ngp-frame')).toBe(':where(.ngp-frame) .mat-typography h1, :where(.ngp-frame).mat-typography h1{x:1}');
        expect(scopeCss('[data-theme="dark"] > .card, .a::before{x:1}', '.ngp-frame')).toBe(
            ':where(.ngp-frame) [data-theme="dark"] > .card, :where(.ngp-frame)[data-theme="dark"] > .card, :where(.ngp-frame) .a::before, :where(.ngp-frame).a::before{x:1}'
        );
        expect(scopeCss('*, *::after{box-sizing:border-box}', '.ngp-frame')).toBe(
            ':where(.ngp-frame) *, :where(.ngp-frame), :where(.ngp-frame) *::after, :where(.ngp-frame)::after{box-sizing:border-box}'
        );
    });

    it('gives the root no sibling', () => {
        expect(scopeCss('.a ~ .b{x:1}', '.ngp-frame')).toBe(':where(.ngp-frame) .a ~ .b{x:1}');
    });

    it('does not take an element whose name starts like a root for the root', () => {
        expect(scopeCss('html-viewer, body-text{x:1}', '.ngp-frame')).toBe(':where(.ngp-frame) html-viewer, :where(.ngp-frame) body-text{x:1}');
    });

    it('splits a list at its own commas only, and reads escapes as part of a name', () => {
        expect(scopeCss(':is(.a, .b) .c, [title="x, y"] p{x:1}', '.ngp-frame')).toBe(
            ':where(.ngp-frame) :is(.a, .b) .c, :where(.ngp-frame):is(.a, .b) .c, :where(.ngp-frame) [title="x, y"] p, :where(.ngp-frame)[title="x, y"] p{x:1}'
        );
        expect(scopeCss('.md\\:flex p{x:1}', '.ngp-frame')).toBe(':where(.ngp-frame) .md\\:flex p, :where(.ngp-frame).md\\:flex p{x:1}');
    });

    it('scopes the rules inside @media, @supports, @layer and @container', () => {
        const css = '@media (max-width: 400px){body{x:1}p{y:2}}@supports (display:grid){p{z:3}}@layer base{p{}}@container card (min-width: 1px){p{}}';

        expect(scopeCss(css, '.ngp-frame')).toBe(
            '@media (max-width: 400px){div:where(.ngp-frame){x:1}:where(.ngp-frame) p{y:2}}@supports (display:grid){:where(.ngp-frame) p{z:3}}@layer base{:where(.ngp-frame) p{}}@container card (min-width: 1px){:where(.ngp-frame) p{}}'
        );
    });

    it('leaves the insides of @font-face, @keyframes and statements as they are', () => {
        const css = '@layer a, b;@font-face{font-family:"X";src:url("data:font/woff2;base64,AA")}@keyframes spin{from{opacity:0}50%{opacity:1}to{opacity:0}}';

        expect(scopeCss(css, '.ngp-frame')).toBe(css);
    });

    it('does not scope rules nested in a rule a second time', () => {
        expect(scopeCss('p{color:red;&:hover{color:blue}.title{x:1}}', '.ngp-frame')).toBe(':where(.ngp-frame) p{color:red;&:hover{color:blue}.title{x:1}}');
    });

    it('is not misled by braces and commas in strings, urls and comments', () => {
        const css = '/* a{b} */p::before{content:"}{,"}p{background:url("x{y}.png")}';

        expect(scopeCss(css, '.ngp-frame')).toBe('/* a{b} */:where(.ngp-frame) p::before{content:"}{,"}:where(.ngp-frame) p{background:url("x{y}.png")}');
    });
});
