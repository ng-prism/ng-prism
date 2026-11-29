import type { CatalogToken } from '@ng-prism/core/catalog';
import { component, discovered, emptyCatalog, testLibCatalog, tokensCatalog, unionInput } from '../__test-utils__/catalogs.js';
import { MAX_VALUE_MATCHES, search } from './search.js';

const testLib = [discovered(testLibCatalog())];

function hitsOf(result: ReturnType<typeof search>) {
    if ('error' in result) throw new Error(result.error);
    return result.hits;
}

describe('search', () => {
    it('finds a directive by a word of its name', () => {
        const hits = hitsOf(search(testLib, { query: 'tooltip' }));

        expect(hits.map(({ className }) => className)).toEqual(expect.arrayContaining(['TooltipDirective', 'TooltipComponent']));
        expect(hits.find(({ className }) => className === 'TooltipDirective')).toEqual({
            library: 'test-lib',
            kind: 'directive',
            className: 'TooltipDirective',
            selector: '[libTooltip]',
            title: 'Tooltip Directive',
            importPath: 'test-lib',
            match: 'class'
        });
    });

    it('finds services and pipes, which have no selector', () => {
        const pipe = hitsOf(search(testLib, { query: 'time ago' })).find(({ className }) => className === 'TimeAgoPipe');

        expect(pipe).toEqual({ library: 'test-lib', kind: 'pipe', className: 'TimeAgoPipe', title: 'Time Ago', importPath: 'test-lib', match: 'class' });
        expect(hitsOf(search(testLib, { query: 'notification service' }))[0]).toMatchObject({ kind: 'service', className: 'NotificationService' });
    });

    it('finds a component by the selector, the pipe by the name it has in templates', () => {
        expect(hitsOf(search(testLib, { query: 'lib-button' }))[0]).toMatchObject({ className: 'ButtonComponent', match: 'selector' });
        expect(hitsOf(search(testLib, { query: 'timeAgo' }))[0]).toMatchObject({ className: 'TimeAgoPipe' });
    });

    it('finds a component by a tag, a category and a word of its description', () => {
        expect(hitsOf(search(testLib, { query: 'tabbar' })).find(({ className }) => className === 'TabsComponent')).toMatchObject({ match: 'tag tabbar' });
        expect(hitsOf(search(testLib, { query: 'feedback' })).find(({ className }) => className === 'AlertComponent')).toMatchObject({
            match: expect.stringMatching(/^(tag|category)/)
        });
        expect(hitsOf(search(testLib, { query: 'visual variants' })).find(({ className }) => className === 'ButtonComponent')).toMatchObject({ match: 'description' });
    });

    it('finds the input that takes a value of a union, and says which', () => {
        const catalog = emptyCatalog('icons', {
            components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('icon', ['home', 'check_circle', 'check_m'])] })]
        });
        const hits = hitsOf(search([discovered(catalog)], { query: 'check_m' }));

        expect(hits).toEqual([expect.objectContaining({ className: 'IconComponent', match: 'input icon: value check_m' })]);
    });

    it('names an input by the alias a template uses', () => {
        const input = { ...unionInput('size', ['small', 'huge']), alias: 'density' };
        const catalog = emptyCatalog('lib', { components: [component('CardComponent', 'lib-card', { inputs: [input] })] });

        expect(hitsOf(search([discovered(catalog)], { query: 'huge' }))[0].match).toBe('input density: value huge');
    });

    describe('values of a union', () => {
        const buttons = (...values: string[]) =>
            emptyCatalog('icons', {
                components: [component('ButtonComponent', 'ic-button', { inputs: [unionInput('size', ['s', 'm']), unionInput('leftIcon', values)] })]
            });
        const matchOf = (catalog: ReturnType<typeof buttons>, query: string) => hitsOf(search([discovered(catalog)], { query }))[0].match;

        it('names all matching values of an input in a search hit', () => {
            expect(matchOf(buttons('add_user_m', 'check_m', 'single_user_s'), 'user')).toBe('input leftIcon: values add_user_m, single_user_s');
        });

        it('names a single matching value as a value', () => {
            expect(matchOf(buttons('add_user_m', 'check_m'), 'user')).toBe('input leftIcon: value add_user_m');
        });

        it('names at most 20 values and counts the rest', () => {
            const values = Array.from({ length: 23 }, (_, i) => `user_${i}`);

            expect(MAX_VALUE_MATCHES).toBe(20);
            expect(matchOf(buttons(...values, 'check_m'), 'user')).toBe(`input leftIcon: values ${values.slice(0, 20).join(', ')} (+3 more)`);
        });

        it('names the matching values of the input by the alias a template uses', () => {
            const input = { ...unionInput('size', ['small', 'huge', 'huge_2']), alias: 'density' };
            const catalog = emptyCatalog('lib', { components: [component('CardComponent', 'lib-card', { inputs: [input] })] });

            expect(matchOf(catalog, 'huge')).toBe('input density: values huge, huge_2');
        });

        it('names the values that contain a word, per input, when several words match values of one input', () => {
            expect(matchOf(buttons('add_user_m', 'star_m', 'single_user_s', 'star_full_m'), 'user star')).toBe(
                'input leftIcon: values add_user_m, star_m, single_user_s, star_full_m'
            );
            expect(matchOf(buttons('add_user_m', 'star_user_m', 'star_m'), 'user star')).toBe('input leftIcon: values star_user_m, add_user_m, star_m');
        });

        it('names the first input that has a matching value', () => {
            const catalog = emptyCatalog('lib', {
                components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('a', ['x_1']), unionInput('b', ['x_2', 'x_3'])] })]
            });

            expect(matchOf(catalog, 'x_')).toBe('input a: value x_1');
        });
    });

    it('needs every word of the query to match, each somewhere', () => {
        expect(hitsOf(search(testLib, { query: 'tooltip directive' })).map(({ className }) => className)).toContain('TooltipDirective');
        expect(hitsOf(search(testLib, { query: 'tooltip zzzzzz' }))).toEqual([]);
    });

    it('ignores case', () => {
        expect(hitsOf(search(testLib, { query: 'TOOLTIPDIRECTIVE' }))[0].className).toBe('TooltipDirective');
    });

    it('ranks a match on the name above one in the description', () => {
        const catalog = emptyCatalog('lib', {
            components: [
                component('AlphaComponent', 'lib-alpha', { description: 'Works like a widget.' }),
                component('WidgetComponent', 'lib-widget'),
                component('ZetaComponent', 'lib-zeta', { title: 'Widget Zeta' })
            ]
        });

        expect(hitsOf(search([discovered(catalog)], { query: 'widget' })).map(({ className }) => className)).toEqual([
            'WidgetComponent',
            'ZetaComponent',
            'AlphaComponent'
        ]);
    });

    it('finds the parts of a component as components of their own', () => {
        const part = component('ItemComponent', 'lib-item', { partOf: 'lib-list' });
        const catalog = emptyCatalog('lib', { components: [component('ListComponent', 'lib-list', { parts: [part] })] });

        expect(hitsOf(search([discovered(catalog)], { query: 'lib-item' }))).toEqual([expect.objectContaining({ className: 'ItemComponent' })]);
    });

    it('limits the hits, 20 by default, and counts all of them', () => {
        const catalog = emptyCatalog('many', {
            components: Array.from({ length: 30 }, (_, i) => component(`Item${String(i).padStart(2, '0')}Component`, `m-item-${i}`))
        });
        const all = search([discovered(catalog)], { query: 'item' });

        expect(hitsOf(all)).toHaveLength(20);
        expect(all).toMatchObject({ total: 30 });
        expect(hitsOf(search([discovered(catalog)], { query: 'item', limit: 5 }))).toHaveLength(5);
        expect(hitsOf(search([discovered(catalog)], { query: 'item', limit: 50 }))).toHaveLength(30);
    });

    it('searches one library only when asked to', () => {
        const other = emptyCatalog('other', { components: [component('TooltipComponent', 'o-tooltip')] });
        const both = [...testLib, discovered(other)];

        expect(hitsOf(search(both, { query: 'tooltip' })).map(({ library }) => library)).toEqual(expect.arrayContaining(['test-lib', 'other']));
        expect(new Set(hitsOf(search(both, { query: 'tooltip', library: 'other' })).map(({ library }) => library))).toEqual(new Set(['other']));
    });

    it('answers an unknown library with the libraries there are', () => {
        expect(search(testLib, { query: 'tooltip', library: 'nope' })).toEqual({ error: expect.stringContaining('nope'), libraries: ['test-lib'] });
    });

    it('answers an empty query with a message', () => {
        expect(search(testLib, { query: '  ' })).toEqual({ error: expect.stringContaining('empty') });
    });

    it('finds nothing in no catalogs', () => {
        expect(hitsOf(search([], { query: 'tooltip' }))).toEqual([]);
    });

    it('reads a hand-edited catalog without lists', () => {
        const catalog = { ...emptyCatalog('bare'), components: [{ className: 'BareComponent', kind: 'component', selector: 'b-bare' }] } as never;

        expect(hitsOf(search([discovered(catalog)], { query: 'bare' }))).toEqual([expect.objectContaining({ className: 'BareComponent', title: 'BareComponent' })]);
    });

    describe('tokens', () => {
        const withTokens = [discovered(tokensCatalog())];

        it('adds token hits to search', () => {
            expect(search(withTokens, { query: 'brand' })).toMatchObject({ tokens: [expect.objectContaining({ name: '$fx-color-brand' })] });
        });

        it('gives a token hit what a style needs and where the query matched', () => {
            expect(search(withTokens, { query: 'brand' })).toEqual({
                hits: [],
                total: 0,
                tokens: [{ library: 'fixture-lib', name: '$fx-color-brand', usage: 'tokens.$fx-color-brand', value: '#0055ff', kind: 'color', match: 'name' }]
            });
        });

        it('says whether a word matched the name, the value or the description', () => {
            const matches = (query: string) =>
                (search(withTokens, { query }) as { tokens: { name: string; match: string }[] }).tokens.map(({ name, match }) => [name, match]);

            expect(matches('32px')).toEqual([['$fx-space-large', 'value']]);
            expect(matches('primary')).toEqual([['$fx-color-brand', 'description']]);
            expect(matches('space 16px')).toEqual([
                ['$fx-space-small', 'name, value'],
                ['$fx-space-gap', 'name, value']
            ]);
        });

        it('leaves out `tokens` when no token matches, and for catalogs without tokens', () => {
            expect(search(withTokens, { query: 'zzzzzz' })).toEqual({ hits: [], total: 0 });
            expect(search(testLib, { query: 'tooltip' })).not.toHaveProperty('tokens');
            expect(search([discovered(emptyCatalog('plain', { tokens: [] }))], { query: 'x' })).toEqual({ hits: [], total: 0 });
        });

        it('returns the hits of entries and the tokens that match the same query', () => {
            const catalog = emptyCatalog('lib', {
                components: [component('BrandComponent', 'lib-brand')],
                tokens: [{ name: '--brand', value: '#fff', kind: 'color', usage: 'var(--brand)', file: 'tokens.css' }]
            });
            const result = search([discovered(catalog)], { query: 'brand' });

            expect(result).toMatchObject({
                total: 1,
                hits: [expect.objectContaining({ className: 'BrandComponent' })],
                tokens: [expect.objectContaining({ name: '--brand' })]
            });
        });

        it('lists at most ten tokens, the ones with the name that matches first', () => {
            const tokens = Array.from({ length: 15 }, (_, i): CatalogToken => ({
                name: `--gap-${i}`,
                value: '1px',
                kind: 'size',
                usage: `var(--gap-${i})`,
                file: 'tokens.css'
            }));
            const noted: CatalogToken = {
                name: '--spacing',
                value: '2px',
                kind: 'size',
                usage: 'var(--spacing)',
                description: 'A gap between rows.',
                file: 'tokens.css'
            };
            const result = search([discovered(emptyCatalog('many', { tokens: [noted, ...tokens] }))], { query: 'gap' }) as { tokens: { name: string }[] };

            expect(result.tokens).toHaveLength(10);
            expect(result.tokens.map(({ name }) => name)).not.toContain('--spacing');
        });

        it('searches the tokens of one library only when asked to', () => {
            const other = emptyCatalog('other', { tokens: [{ name: '--brand', value: '#000', kind: 'color', usage: 'var(--brand)', file: 'tokens.css' }] });
            const both = [...withTokens, discovered(other)];
            const libraries = (library?: string) => (search(both, { query: 'brand', library }) as { tokens: { library: string }[] }).tokens.map((hit) => hit.library);

            expect(libraries()).toEqual(['fixture-lib', 'other']);
            expect(libraries('other')).toEqual(['other']);
        });
    });
});
