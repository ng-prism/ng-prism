import { cssImports, underConditions } from './css-imports.js';

describe('cssImports', () => {
    it('finds each top-level import with its address and conditions', () => {
        const css = [
            '@charset "utf-8";',
            '@import "a.css";',
            "@IMPORT url( 'b.css' ) print;",
            '@import url(c.css) layer;',
            '@import "d.css" layer(base.theme) supports(not (display: grid)) screen, print;',
            '.rule { color: red; }',
            ''
        ].join('\n');

        expect(cssImports(css).map(({ url, layer, supports, media }) => ({ url, layer, supports, media }))).toEqual([
            { url: 'a.css', layer: undefined, supports: undefined, media: undefined },
            { url: 'b.css', layer: undefined, supports: undefined, media: 'print' },
            { url: 'c.css', layer: '', supports: undefined, media: undefined },
            { url: 'd.css', layer: 'base.theme', supports: 'not (display: grid)', media: 'screen, print' }
        ]);
    });

    it('spans each rule from its @import to its semicolon', () => {
        const css = '.a {}\n@import "x.css" screen;\n.b {}\n';
        const [rule] = cssImports(css);

        expect(css.slice(rule.start, rule.end)).toBe('@import "x.css" screen;');
        expect(rule.text).toBe('@import "x.css" screen;');
    });

    it('takes no import from a comment, a string or a block, nor an at-rule that only starts like one', () => {
        const css = [
            '/* @import "comment.css"; */',
            '.a::before { content: "@import \\"string.css\\";"; }',
            '@media print { @import "block.css"; }',
            '@imports "other.css";',
            ''
        ].join('\n');

        expect(cssImports(css)).toEqual([]);
    });

    it('reports an import that names no stylesheet without an address', () => {
        expect(cssImports('@import screen;\n')).toEqual([expect.objectContaining({ url: undefined, text: '@import screen;' })]);
    });
});

describe('underConditions', () => {
    it('wraps the CSS in media, then supports, then layer', () => {
        expect(underConditions('.a {}', { media: 'print', supports: 'display: grid', layer: 'base' })).toBe(
            '@media print {\n@supports (display: grid) {\n@layer base {\n.a {}\n}\n}\n}'
        );
    });

    it('puts an anonymous layer into a layer block without a name, and leaves CSS without conditions as it is', () => {
        expect(underConditions('.a {}', { layer: '' })).toBe('@layer {\n.a {}\n}');
        expect(underConditions('.a {}', {})).toBe('.a {}');
    });
});
