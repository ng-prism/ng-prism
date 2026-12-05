import type { TokenHit } from '@ng-prism/mcp';
import { tokenHints } from './token-hints.js';

interface TokenOptions {
    library?: string;
    usage?: string;
    description?: string;
    file?: string;
}

function token(
    name: string,
    value: string,
    kind: TokenHit['kind'],
    { library = 'fixture-lib', usage = `tokens.${name}`, description, file = 'styles/_tokens.scss' }: TokenOptions = {}
): TokenHit {
    return { library, name, value, kind, usage, file, ...(description !== undefined && { description }) };
}

const tokens: TokenHit[] = [token('$fx-space-small', '16px', 'size'), token('$fx-space-gap', '16px', 'size'), token('$fx-color-brand', '#0055ff', 'color')];

/** The hard values of the hints, as the styles wrote them. */
const valuesOf = (hints: { message: string }[]): string[] => hints.map(({ message }) => message.split(' is ')[0]);

/** The hints for styles in SCSS, which can use every token. */
const scssHints = (styles: string[], list: TokenHit[]): ReturnType<typeof tokenHints> => tokenHints(styles, list, { scss: true });

/** The tokens that the hint for one declaration names, by their usage without the namespace. */
const namedBy = (declaration: string, list: TokenHit[]): string[] =>
    scssHints([`a { ${declaration}; }`], list).flatMap(({ message }) => [...message.matchAll(/`tokens\.([^`]+)`/g)].map(([, name]) => name));

describe('tokenHints', () => {
    it('names every token with the value of a hard size, with its line and stylesheet', () => {
        expect(scssHints(['.box { padding: 16px; }'], tokens)).toEqual([
            { kind: 'token', message: '`16px` is `tokens.$fx-space-small` or `tokens.$fx-space-gap` (fixture-lib)', line: 1, sheet: 0 }
        ]);
    });

    it('matches a color in another case and short form', () => {
        expect(scssHints(['a { color: #05F; }'], tokens)).toEqual([{ kind: 'token', message: '`#05F` is `tokens.$fx-color-brand` (fixture-lib)', line: 1, sheet: 0 }]);
        expect(scssHints(['a { color: #0055FF; }'], tokens)[0].message).toContain('$fx-color-brand');
    });

    it('matches a color with an alpha channel in short form', () => {
        const translucent = [token('$fx-color-veil', '#0055ff88', 'color')];

        expect(scssHints(['a { color: #05f8; }'], translucent)).toHaveLength(1);
    });

    it('leaves out 0, var() and Sass references', () => {
        expect(scssHints(['a { margin: 0; color: var(--x); padding: tokens.$fx-space-small; }'], tokens)).toEqual([]);
        expect(scssHints(['a { margin: 0px; gap: var(--gap, 16px); border-color: $fx-color-brand; }'], tokens)).toEqual([]);
    });

    it('does not read what a var() is part of as a hard value, however deep', () => {
        expect(scssHints(['a { padding: calc(var(--x) + 16px); }'], tokens)).toEqual([]);
    });

    it('reads a shorthand part by part', () => {
        const spacing = [token('$fx-space-y', '24px', 'size'), token('$fx-space-x', '28px', 'size')];

        expect(scssHints(['a { padding: 24px 28px 5px; }'], spacing)).toEqual([
            { kind: 'token', message: '`24px` is `tokens.$fx-space-y` (fixture-lib)', line: 1, sheet: 0 },
            { kind: 'token', message: '`28px` is `tokens.$fx-space-x` (fixture-lib)', line: 1, sheet: 0 }
        ]);
    });

    it('reads the parts of a border and of a list separated by commas or slashes', () => {
        const fitting = [token('$fx-border-width', '16px', 'size'), token('$fx-text-large', '16px', 'size'), token('$fx-color-brand', '#0055ff', 'color')];
        const styles = ['a { border: 16px solid #05f; box-shadow: 0 0 16px #0055ff, 0 0 4px red; font: 16px/1.5 sans-serif; }'];

        // The border takes its width and the font its size; the shadow has no family, so any token with the value fits.
        expect(valuesOf(scssHints(styles, fitting))).toEqual(['`16px`', '`#05f`', '`16px`', '`16px`']);
    });

    it('names a hard value once per family, however often the styles have it', () => {
        const styles = ['.a { padding: 16px; margin: 16px; }', '.b { gap: 16px; top: 16px; }'];

        expect(scssHints(styles, tokens)).toHaveLength(1);
    });

    it('names a color once, whatever the property', () => {
        expect(scssHints(['a { color: #05f; border-color: #0055FF; background: #0055ff; }'], tokens)).toHaveLength(1);
    });

    it('lists the hints in the order the values first appear', () => {
        expect(valuesOf(scssHints(['a { color: #0055ff; padding: 16px; }'], tokens))).toEqual(['`#0055ff`', '`16px`']);
    });

    it('compares colors and sizes only', () => {
        const others = [token('$fx-font', '16px', 'font'), token('$fx-shadow', '16px', 'shadow'), token('$fx-misc', '#0055ff', 'other')];

        expect(scssHints(['a { padding: 16px; color: #0055ff; }'], others)).toEqual([]);
    });

    it('ignores whitespace and a leading dot of a number when it compares', () => {
        const values = [token('$fx-brand-rgb', 'rgb(0, 85, 255)', 'color'), token('$fx-space-half', '0.5rem', 'size')];

        expect(scssHints(['a { color: rgb( 0,85,255 ); margin: .5rem; }'], values)).toHaveLength(2);
    });

    it('names tokens of several libraries, each library once', () => {
        const libraries = [
            token('$a-gap', '16px', 'size', { library: 'lib-a' }),
            token('$a-space', '16px', 'size', { library: 'lib-a' }),
            token('--b-gap', '16px', 'size', { library: 'lib-b', usage: 'var(--b-gap)' })
        ];

        expect(scssHints(['a { gap: 16px; }'], libraries)).toEqual([
            { kind: 'token', message: '`16px` is `tokens.$a-gap` or `tokens.$a-space` (lib-a) or `var(--b-gap)` (lib-b)', line: 1, sheet: 0 }
        ]);
    });

    it('names a custom property that several selectors set to the same value once', () => {
        const themed = [token('--gap', '16px', 'size', { usage: 'var(--gap)' }), token('--gap', '16px', 'size', { usage: 'var(--gap)' })];

        expect(scssHints(['a { gap: 16px; }'], themed)[0].message).toBe('`16px` is `var(--gap)` (fixture-lib)');
    });

    it('reads a declaration inside a nested rule and an at-rule', () => {
        const styles = ['.a { &:hover { color: #0055ff; } @media (min-width: 600px) { padding: 16px; } }'];

        expect(scssHints(styles, tokens)).toHaveLength(2);
    });

    it('skips comments and strings', () => {
        const styles = ['/* padding: 16px; */ a { // color: #0055ff;\n content: "16px"; }'];

        expect(scssHints(styles, tokens)).toEqual([]);
    });

    it('has nothing to say without styles or tokens', () => {
        expect(scssHints([], tokens)).toEqual([]);
        expect(scssHints(['a { padding: 16px; }'], [])).toEqual([]);
    });

    describe('by what a token is for', () => {
        // One token of each family, all with the value 8px: a declaration names the tokens that fit its property.
        const family = [
            token('$t-text-large', '8px', 'size'),
            token('$t-space', '8px', 'size'),
            token('$t-radius', '8px', 'size'),
            token('$t-border-width', '8px', 'size'),
            token('$t-icon', '8px', 'size')
        ];

        it.each([
            ['font-size', '$t-text-large'],
            ['line-height', '$t-text-large'],
            ['letter-spacing', '$t-text-large'],
            ['font', '$t-text-large'],
            ['margin', '$t-space'],
            ['margin-inline-start', '$t-space'],
            ['padding-top', '$t-space'],
            ['gap', '$t-space'],
            ['row-gap', '$t-space'],
            ['column-gap', '$t-space'],
            ['inset', '$t-space'],
            ['inset-block-end', '$t-space'],
            ['top', '$t-space'],
            ['left', '$t-space'],
            ['scroll-margin-top', '$t-space'],
            ['scroll-padding', '$t-space'],
            ['border-radius', '$t-radius'],
            ['border-top-left-radius', '$t-radius'],
            ['border-width', '$t-border-width'],
            ['border-top-width', '$t-border-width'],
            ['outline-width', '$t-border-width'],
            ['outline-offset', '$t-border-width'],
            ['border', '$t-border-width'],
            ['outline', '$t-border-width'],
            ['width', '$t-icon'],
            ['min-height', '$t-icon'],
            ['max-width', '$t-icon'],
            ['flex-basis', '$t-icon'],
            ['block-size', '$t-icon'],
            ['inline-size', '$t-icon']
        ])('names for %s the token that is for it', (property, name) => {
            expect(namedBy(`${property}: 8px`, family)).toEqual([name]);
        });

        it('names every token with the value for a property that has no family', () => {
            expect(namedBy('translate: 8px', family)).toEqual(['$t-text-large', '$t-space', '$t-radius', '$t-border-width', '$t-icon']);
            expect(namedBy('box-shadow: 0 0 8px', family)).toHaveLength(5);
        });

        it('names a color token for any property', () => {
            const colors = [token('$t-ink', '#111111', 'color')];

            for (const declaration of ['color: #111', 'background: #111', 'border-color: #111', 'fill: #111', 'box-shadow: 0 0 2px #111']) {
                expect(namedBy(declaration, colors)).toEqual(['$t-ink']);
            }
        });

        it('leaves out a token whose name says it is for another family: a radius is no border, and a spacing or border no size', () => {
            const others = [token('$t-border-radius', '8px', 'size'), token('$t-space-border', '8px', 'size'), token('$t-icon-radius', '8px', 'size')];

            expect(namedBy('border-width: 8px', others)).toEqual(['$t-space-border']);
            expect(namedBy('width: 8px', others)).toEqual([]);
            expect(namedBy('border-radius: 8px', others)).toEqual(['$t-border-radius', '$t-icon-radius']);
        });

        it('offers no font size for a width or a height, and no letter spacing for a padding', () => {
            const typography = [
                token('$t-font-size-base', '24px', 'size'),
                token('$t-letter-spacing-wide', '24px', 'size'),
                token('$t-spacing-xl', '24px', 'size'),
                token('$t-icon-size', '24px', 'size')
            ];

            expect(namedBy('width: 24px', typography)).toEqual(['$t-icon-size']);
            expect(namedBy('height: 24px', typography)).toEqual(['$t-icon-size']);
            expect(namedBy('padding: 24px', typography)).toEqual(['$t-spacing-xl']);
            expect(namedBy('font-size: 24px', typography)).toEqual(['$t-font-size-base', '$t-letter-spacing-wide']);
            expect(namedBy('letter-spacing: 24px', typography)).toEqual(['$t-font-size-base', '$t-letter-spacing-wide']);
        });

        it('offers no font size for a width because of the heading above it either', () => {
            const sectioned = [token('$t-small', '24px', 'size', { description: 'Font sizes' }), token('$t-large', '24px', 'size'), token('$t-avatar', '24px', 'size')];

            expect(namedBy('width: 24px', sectioned)).toEqual(['$t-avatar']);
            expect(namedBy('font-size: 24px', sectioned)).toEqual(['$t-small', '$t-large']);
        });

        it('takes the family from the section of a token whose name says none', () => {
            const sectioned = [
                token('$t-xs', '8px', 'size', { description: 'Spacings' }),
                token('$t-s', '8px', 'size'),
                token('$t-body', '8px', 'size', { description: 'Fonts' }),
                token('$t-lead', '8px', 'size')
            ];

            expect(namedBy('padding: 8px', sectioned)).toEqual(['$t-xs', '$t-s']);
            expect(namedBy('font-size: 8px', sectioned)).toEqual(['$t-body', '$t-lead']);
            expect(namedBy('width: 8px', sectioned)).toEqual([]);
        });

        it('lets the section decide only for a token whose name says no family, so that a spacing under a Fonts heading stays a spacing', () => {
            const sectioned = [token('$t-body', '8px', 'size', { description: 'Fonts' }), token('$t-spacing-xl', '8px', 'size'), token('$t-lead', '8px', 'size')];

            expect(namedBy('padding: 8px', sectioned)).toEqual(['$t-spacing-xl']);
            expect(namedBy('font-size: 8px', sectioned)).toEqual(['$t-body', '$t-lead']);
        });

        it('leaves a section as it is for a description that is no heading', () => {
            const sectioned = [
                token('$t-xs', '8px', 'size', { description: 'Spacings' }),
                token('$t-s', '8px', 'size', { description: 'Fonts and more.' }),
                token('$t-m', '8px', 'size', { description: 'lowercase' }),
                token('$t-l', '8px', 'size', { description: '' })
            ];

            expect(namedBy('padding: 8px', sectioned)).toEqual(['$t-xs', '$t-s', '$t-m', '$t-l']);
            expect(namedBy('font-size: 8px', sectioned)).toEqual([]);
        });

        it('takes a heading from a token of any kind, and keeps the sections of two files and two libraries apart', () => {
            const sectioned = [
                token('$a-sans', 'Inter, sans-serif', 'font', { description: 'Fonts' }),
                token('$a-big', '8px', 'size'),
                token('$b-xs', '8px', 'size', { file: 'styles/_other.scss' }),
                token('$b-colors', '#111111', 'color', { description: 'Colors', file: 'styles/_other.scss' }),
                token('$b-small', '8px', 'size', { file: 'styles/_other.scss' }),
                token('$c-small', '8px', 'size', { library: 'other-lib' })
            ];

            expect(namedBy('font-size: 8px', sectioned)).toEqual(['$a-big']);
            expect(namedBy('padding: 8px', sectioned)).toEqual([]);
        });

        it('names the spacing token for a padding and the font token for a font size of the same value, and neither for a heading or a hidden helper', () => {
            const sg = [
                token('$mpg-spacing-border-offset', '1px', 'size', { description: 'Spacings' }),
                token('$mpg-spacing-xmedium', '24px', 'size'),
                token('$mpg-font-default', '16px', 'size', { description: 'Fonts' }),
                token('$mpg-spacing-small', '16px', 'size', { description: 'Spacings' })
            ];

            expect(scssHints(['h1 { font-size: 24px; }'], sg)).toEqual([]);
            expect(scssHints(['.sr { width: 1px; height: 1px; }'], sg)).toEqual([]);
            expect(scssHints(['a { padding: 16px; } b { font-size: 16px; }'], sg).map(({ message }) => message)).toEqual([
                '`16px` is `tokens.$mpg-spacing-small` (fixture-lib)',
                '`16px` is `tokens.$mpg-font-default` (fixture-lib)'
            ]);
        });
    });

    describe('where a hard value is', () => {
        it('gives the line of its declaration in the stylesheet', () => {
            const styles = ['', '.a {', '    color: red;', '    padding: 16px;', '}', '.b { margin: 16px; color: #05f; }'].join('\n');

            expect(scssHints([styles], tokens)).toEqual([
                { kind: 'token', message: expect.stringContaining('`16px`'), line: 4, sheet: 0 },
                { kind: 'token', message: expect.stringContaining('`#05f`'), line: 6, sheet: 0 }
            ]);
        });

        it('keeps counting through the comments it skips', () => {
            const styles = ['/* a comment', '   of three', '   lines */', '.a { // and one more', '    padding: 16px;', '}'].join('\n');

            expect(scssHints([styles], tokens)[0]).toMatchObject({ line: 5 });
        });

        it('gives the line of the first of a value that comes more than once', () => {
            const styles = ['.a { color: red; }', '.b { padding: 16px; }', '.c { margin: 16px; }'].join('\n');

            expect(scssHints([styles], tokens)).toEqual([expect.objectContaining({ line: 2, sheet: 0 })]);
        });

        it('says which stylesheet the value is in, with the line counting in that stylesheet', () => {
            const styles = ['.a { color: red; }', '.b {\n    color: #05f;\n}'];

            expect(scssHints(styles, tokens)).toEqual([expect.objectContaining({ message: expect.stringContaining('`#05f`'), line: 2, sheet: 1 })]);
        });

        it('counts a line break between a value and the comment that names its token', () => {
            const styles = ['.a {', '    padding: 16px\n    /* tokens.$fx-space-small */;', '    margin: 16px;', '}'].join('\n');

            expect(tokenHints([styles], tokens, { scss: false })).toEqual([expect.objectContaining({ line: 4, sheet: 0 })]);
        });
    });

    describe('in plain CSS styles, which cannot use an SCSS token', () => {
        it('names an SCSS token as the value with the token in a comment, never as SCSS to write', () => {
            expect(tokenHints(['.box { padding: 16px; }'], tokens, { scss: false })).toEqual([
                {
                    kind: 'token',
                    message:
                        '`16px` is a token of SCSS, which plain CSS cannot use: write `16px /* tokens.$fx-space-small */` or `16px /* tokens.$fx-space-gap */` (fixture-lib)',
                    line: 1,
                    sheet: 0
                }
            ]);
        });

        it('names only the tokens that CSS can use when the value has such a token', () => {
            const libraries = [token('$a-gap', '16px', 'size', { library: 'lib-a' }), token('--b-gap', '16px', 'size', { library: 'lib-b', usage: 'var(--b-gap)' })];

            expect(tokenHints(['a { gap: 16px; }'], libraries, { scss: false })).toEqual([
                { kind: 'token', message: '`16px` is `var(--b-gap)` (lib-b)', line: 1, sheet: 0 }
            ]);
        });

        it('takes a value with its token in a comment as done', () => {
            expect(tokenHints(['.box { padding: 16px /* tokens.$fx-space-small */; color: #0055ff/*tokens.$fx-color-brand*/; }'], tokens, { scss: false })).toEqual([]);
        });
    });
});
