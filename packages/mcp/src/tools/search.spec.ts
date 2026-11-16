import { component, discovered, emptyCatalog, testLibCatalog, unionInput } from '../__test-utils__/catalogs.js';
import { search } from './search.js';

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
});
