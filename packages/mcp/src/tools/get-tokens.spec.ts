import type { CatalogToken } from '@ng-prism/core/catalog';
import { discovered, emptyCatalog, testLibCatalog, tokensCatalog } from '../__test-utils__/catalogs.js';
import { isToolError } from './entries.js';
import { DEFAULT_TOKEN_LIMIT, getTokens, MAX_TOKEN_LIMIT, type TokensResult } from './get-tokens.js';

const catalogs = [discovered(tokensCatalog())];

function resultOf(answer: ReturnType<typeof getTokens>): TokensResult {
    if (isToolError(answer)) throw new Error(answer.error);
    return answer;
}

function token(name: string, extra: Partial<CatalogToken> = {}): CatalogToken {
    return { name, value: '1px', kind: 'size', usage: `var(${name})`, file: 'tokens.css', ...extra };
}

describe('getTokens', () => {
    it('lists the tokens of a kind, with how to write them', () => {
        expect(getTokens(catalogs, { kind: 'size' })).toMatchObject({
            total: 3,
            tokens: [
                expect.objectContaining({ library: 'fixture-lib', usage: 'tokens.$fx-space-small' }),
                expect.objectContaining({ library: 'fixture-lib', usage: 'tokens.$fx-space-gap' }),
                expect.objectContaining({ library: 'fixture-lib', usage: 'tokens.$fx-space-large' })
            ]
        });
    });

    it('gives each token whole, with the library and the line an SCSS file needs', () => {
        expect(resultOf(getTokens(catalogs, { kind: 'color' })).tokens).toEqual([
            {
                library: 'fixture-lib',
                name: '$fx-color-brand',
                value: '#0055ff',
                kind: 'color',
                usage: 'tokens.$fx-color-brand',
                use: "@use 'fixture-lib/assets/tokens';",
                description: 'The color of primary actions.',
                file: 'assets/_tokens.scss'
            }
        ]);
    });

    it('lists every token without a filter, in the order of the catalog', () => {
        const { tokens, total } = resultOf(getTokens(catalogs, {}));

        expect(total).toBe(4);
        expect(tokens.map(({ name }) => name)).toEqual(['$fx-space-small', '$fx-space-gap', '$fx-space-large', '$fx-color-brand']);
    });

    it('finds tokens by a query on name, value and description', () => {
        expect(resultOf(getTokens(catalogs, { query: 'space 16px' })).tokens).toHaveLength(2);
        expect(resultOf(getTokens(catalogs, { query: '#0055FF' })).tokens.map(({ name }) => name)).toEqual(['$fx-color-brand']);
        expect(resultOf(getTokens(catalogs, { query: 'primary actions' })).tokens.map(({ name }) => name)).toEqual(['$fx-color-brand']);
    });

    it('needs every word of the query to match, each somewhere, ignoring case', () => {
        expect(resultOf(getTokens(catalogs, { query: 'SPACE 32px' })).tokens.map(({ name }) => name)).toEqual(['$fx-space-large']);
        expect(resultOf(getTokens(catalogs, { query: 'space zzzzzz' })).tokens).toEqual([]);
    });

    it('applies the kind and the query together', () => {
        expect(resultOf(getTokens(catalogs, { kind: 'color', query: 'space' }))).toEqual({ tokens: [], total: 0 });
        expect(resultOf(getTokens(catalogs, { kind: 'size', query: 'large' })).tokens.map(({ name }) => name)).toEqual(['$fx-space-large']);
    });

    it('treats a blank query as none', () => {
        expect(resultOf(getTokens(catalogs, { query: '   ' })).total).toBe(4);
    });

    it('lists the tokens of one library when asked to, ignoring case', () => {
        const other = emptyCatalog('other-lib', { tokens: [token('--other-gap')] });
        const both = [...catalogs, discovered(other)];

        expect(resultOf(getTokens(both, {})).tokens.map(({ library }) => library)).toEqual(['fixture-lib', 'fixture-lib', 'fixture-lib', 'fixture-lib', 'other-lib']);
        expect(resultOf(getTokens(both, { library: 'OTHER-LIB' })).tokens).toEqual([expect.objectContaining({ library: 'other-lib', name: '--other-gap' })]);
    });

    it('answers an unknown library with the ones there are', () => {
        const answer = getTokens(catalogs, { library: 'nope' });

        expect(isToolError(answer)).toBe(true);
        expect(answer).toEqual({ error: expect.stringContaining('nope'), libraries: ['fixture-lib'] });
    });

    it('limits the tokens, 100 by default, and counts all of them', () => {
        const many = emptyCatalog('many', { tokens: Array.from({ length: 150 }, (_, i) => token(`--gap-${i}`)) });
        const all = resultOf(getTokens([discovered(many)], {}));

        expect(DEFAULT_TOKEN_LIMIT).toBe(100);
        expect(MAX_TOKEN_LIMIT).toBe(500);
        expect(all.tokens).toHaveLength(100);
        expect(all.total).toBe(150);
        expect(resultOf(getTokens([discovered(many)], { limit: 5 })).tokens).toHaveLength(5);
        expect(resultOf(getTokens([discovered(many)], { limit: 1000 })).tokens).toHaveLength(150);
        expect(resultOf(getTokens([discovered(many)], { limit: 0 })).tokens).toHaveLength(1);
    });

    it('finds nothing, and is no error, in a catalog without tokens and in no catalog', () => {
        expect(getTokens([discovered(testLibCatalog())], {})).toEqual({ tokens: [], total: 0 });
        expect(getTokens([discovered(emptyCatalog('plain', { tokens: [] }))], { kind: 'color', query: 'brand' })).toEqual({ tokens: [], total: 0 });
        expect(getTokens([], {})).toEqual({ tokens: [], total: 0 });
    });

    it('lists a custom property that several rules set once per rule', () => {
        const dark = token('--surface', { value: '#111', kind: 'color', selector: '.dark', usage: 'var(--surface)' });
        const light = token('--surface', { value: '#fff', kind: 'color', selector: ':root', usage: 'var(--surface)' });
        const { tokens } = resultOf(getTokens([discovered(emptyCatalog('themed', { tokens: [light, dark] }))], { query: 'surface' }));

        expect(tokens.map(({ selector }) => selector)).toEqual([':root', '.dark']);
    });

    it('reads a hand-edited catalog whose tokens are not what it expects', () => {
        const catalog = { ...emptyCatalog('bare'), tokens: [token('--ok'), null, { name: 'no-value' }, { value: '1px' }, 'text'] } as never;

        expect(resultOf(getTokens([discovered(catalog)], { query: 'ok' })).tokens).toEqual([expect.objectContaining({ name: '--ok' })]);
        expect(resultOf(getTokens([discovered(catalog)], {})).total).toBe(1);
    });

    it('does not change the catalog', () => {
        const catalog = tokensCatalog();
        const before = JSON.stringify(catalog);

        resultOf(getTokens([discovered(catalog)], {})).tokens[0].name = 'changed';
        expect(JSON.stringify(catalog)).toBe(before);
    });
});
