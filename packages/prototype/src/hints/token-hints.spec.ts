import type { TokenHit } from '@ng-prism/mcp';
import { tokenHints } from './token-hints.js';

function token(name: string, value: string, kind: TokenHit['kind'], library = 'fixture-lib', usage = `tokens.${name}`): TokenHit {
    return { library, name, value, kind, usage, file: 'styles/_tokens.scss' };
}

const tokens: TokenHit[] = [token('$fx-space-small', '16px', 'size'), token('$fx-space-gap', '16px', 'size'), token('$fx-color-brand', '#0055ff', 'color')];

/** The hard values of the hints, as the styles wrote them. */
const valuesOf = (hints: { message: string }[]): string[] => hints.map(({ message }) => message.split(' is ')[0]);

/** The hints for styles in SCSS, which can use every token. */
const scssHints = (styles: string[], list: TokenHit[]): ReturnType<typeof tokenHints> => tokenHints(styles, list, { scss: true });

describe('tokenHints', () => {
    it('names every token with the value of a hard size', () => {
        expect(scssHints(['.box { padding: 16px; }'], tokens)).toEqual([
            { kind: 'token', message: '`16px` is `tokens.$fx-space-small` or `tokens.$fx-space-gap` (fixture-lib)' }
        ]);
    });

    it('matches a color in another case and short form', () => {
        expect(scssHints(['a { color: #05F; }'], tokens)).toEqual([{ kind: 'token', message: '`#05F` is `tokens.$fx-color-brand` (fixture-lib)' }]);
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
        const spacing = [token('$fx-pad-y', '24px', 'size'), token('$fx-pad-x', '28px', 'size')];

        expect(scssHints(['a { padding: 24px 28px 5px; }'], spacing)).toEqual([
            { kind: 'token', message: '`24px` is `tokens.$fx-pad-y` (fixture-lib)' },
            { kind: 'token', message: '`28px` is `tokens.$fx-pad-x` (fixture-lib)' }
        ]);
    });

    it('reads the parts of a border and of a list separated by commas or slashes', () => {
        const styles = ['a { border: 16px solid #05f; box-shadow: 0 0 16px #0055ff, 0 0 4px red; font: 16px/1.5 sans-serif; }'];

        expect(valuesOf(scssHints(styles, tokens))).toEqual(['`16px`', '`#05f`']);
    });

    it('names a hard value once, however often the styles have it', () => {
        const styles = ['.a { padding: 16px; margin: 16px; }', '.b { gap: 16px; }'];

        expect(scssHints(styles, tokens)).toHaveLength(1);
    });

    it('lists the hints in the order the values first appear', () => {
        expect(valuesOf(scssHints(['a { color: #0055ff; padding: 16px; }'], tokens))).toEqual(['`#0055ff`', '`16px`']);
    });

    it('compares colors and sizes only', () => {
        const others = [token('$fx-font', '16px', 'font'), token('$fx-shadow', '16px', 'shadow'), token('$fx-misc', '#0055ff', 'other')];

        expect(scssHints(['a { padding: 16px; color: #0055ff; }'], others)).toEqual([]);
    });

    it('ignores whitespace and a leading dot of a number when it compares', () => {
        const values = [token('$fx-brand-rgb', 'rgb(0, 85, 255)', 'color'), token('$fx-half', '0.5rem', 'size')];

        expect(scssHints(['a { color: rgb( 0,85,255 ); margin: .5rem; }'], values)).toHaveLength(2);
    });

    it('names tokens of several libraries, each library once', () => {
        const libraries = [token('$a-gap', '16px', 'size', 'lib-a'), token('$a-pad', '16px', 'size', 'lib-a'), token('--b-gap', '16px', 'size', 'lib-b', 'var(--b-gap)')];

        expect(scssHints(['a { gap: 16px; }'], libraries)).toEqual([
            { kind: 'token', message: '`16px` is `tokens.$a-gap` or `tokens.$a-pad` (lib-a) or `var(--b-gap)` (lib-b)' }
        ]);
    });

    it('names a custom property that several selectors set to the same value once', () => {
        const themed = [token('--gap', '16px', 'size', 'fixture-lib', 'var(--gap)'), token('--gap', '16px', 'size', 'fixture-lib', 'var(--gap)')];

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

    describe('in plain CSS styles, which cannot use an SCSS token', () => {
        it('names an SCSS token as the value with the token in a comment, never as SCSS to write', () => {
            expect(tokenHints(['.box { padding: 16px; }'], tokens, { scss: false })).toEqual([
                {
                    kind: 'token',
                    message:
                        '`16px` is a token of SCSS, which plain CSS cannot use: write `16px /* tokens.$fx-space-small */` or `16px /* tokens.$fx-space-gap */` (fixture-lib)'
                }
            ]);
        });

        it('names only the tokens that CSS can use when the value has such a token', () => {
            const libraries = [token('$a-gap', '16px', 'size', 'lib-a'), token('--b-gap', '16px', 'size', 'lib-b', 'var(--b-gap)')];

            expect(tokenHints(['a { gap: 16px; }'], libraries, { scss: false })).toEqual([{ kind: 'token', message: '`16px` is `var(--b-gap)` (lib-b)' }]);
        });

        it('takes a value with its token in a comment as done', () => {
            expect(tokenHints(['.box { padding: 16px /* tokens.$fx-space-small */; color: #0055ff/*tokens.$fx-color-brand*/; }'], tokens, { scss: false })).toEqual([]);
        });
    });
});
