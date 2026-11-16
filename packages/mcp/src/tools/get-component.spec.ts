import type { CatalogComponent } from '@ng-prism/core/catalog';
import { component, discovered, emptyCatalog, testLibCatalog, unionInput } from '../__test-utils__/catalogs.js';
import { isToolError } from './entries.js';
import { getComponent, MAX_UNION_VALUES } from './get-component.js';

const testLib = [discovered(testLibCatalog())];

function entryOf(result: ReturnType<typeof getComponent>): CatalogComponent & { library: string } {
    if (isToolError(result)) throw new Error(result.error);
    return result as never;
}

describe('getComponent', () => {
    it('returns the entry of a component with its inputs and examples', () => {
        const button = entryOf(getComponent(testLib, { name: 'lib-button' }));

        expect(button).toMatchObject({
            library: 'test-lib',
            kind: 'component',
            className: 'ButtonComponent',
            selector: 'lib-button',
            importPath: 'test-lib',
            standalone: true
        });
        expect(button.inputs.map(({ name }) => name)).toEqual(expect.arrayContaining(['disabled', 'fullWidth']));
        expect(button.examples.length).toBeGreaterThan(0);
        expect(button.examples[0]).toMatchObject({ template: expect.stringContaining('lib-button'), imports: expect.any(Array) });
    });

    it('finds an entry by its class, by an entry of its selector list or by its title, ignoring case', () => {
        expect(entryOf(getComponent(testLib, { name: 'buttoncomponent' })).className).toBe('ButtonComponent');
        expect(entryOf(getComponent(testLib, { name: 'TEXTAREA[libInput]' })).className).toBe('InputDirective');
        expect(entryOf(getComponent(testLib, { name: 'Progress Bar' })).className).toBe('ProgressBarComponent');
    });

    it('finds an attribute directive by its selector with or without the brackets', () => {
        expect(entryOf(getComponent(testLib, { name: '[libTooltip]' })).className).toBe('TooltipDirective');
        expect(entryOf(getComponent(testLib, { name: 'libTooltip' })).className).toBe('TooltipDirective');
        expect(entryOf(getComponent(testLib, { name: 'libTooltip' })).kind).toBe('directive');
    });

    it('returns a service and a pipe with their kind', () => {
        expect(entryOf(getComponent(testLib, { name: 'NotificationService' }))).toMatchObject({
            library: 'test-lib',
            kind: 'service',
            className: 'NotificationService',
            provision: 'auto'
        });
        expect(entryOf(getComponent(testLib, { name: 'timeAgo' }))).toMatchObject({ library: 'test-lib', kind: 'pipe', className: 'TimeAgoPipe', pipeName: 'timeAgo' });
    });

    it('returns a part by its own name, and the parts with their parent', () => {
        const part = component('ItemComponent', 'lib-item', { partOf: 'lib-list' });
        const catalogs = [discovered(emptyCatalog('lib', { components: [component('ListComponent', 'lib-list', { parts: [part] })] }))];

        expect(entryOf(getComponent(catalogs, { name: 'lib-item' }))).toMatchObject({ className: 'ItemComponent', partOf: 'lib-list' });
        expect(entryOf(getComponent(catalogs, { name: 'lib-list' })).parts).toEqual([expect.objectContaining({ className: 'ItemComponent' })]);
    });

    it('prefers the class over a title and a selector that carry the same name', () => {
        const catalog = emptyCatalog('lib', {
            components: [component('CardComponent', 'lib-card', { title: 'Panel' }), component('PanelComponent', 'lib-panel', { title: 'CardComponent' })]
        });

        expect(entryOf(getComponent([discovered(catalog)], { name: 'CardComponent' })).selector).toBe('lib-card');
    });

    it('lists the candidates when a name is ambiguous, and takes the library to settle it', () => {
        const a = emptyCatalog('lib-a', { components: [component('ButtonComponent', 'a-button', { importPath: 'lib-a' })] });
        const b = emptyCatalog('lib-b', { components: [component('ButtonComponent', 'b-button', { importPath: 'lib-b' })] });
        const catalogs = [discovered(a), discovered(b)];
        const result = getComponent(catalogs, { name: 'ButtonComponent' });

        expect(result).toMatchObject({
            error: expect.stringContaining('ButtonComponent'),
            candidates: [expect.objectContaining({ library: 'lib-a', selector: 'a-button' }), expect.objectContaining({ library: 'lib-b', selector: 'b-button' })]
        });
        expect(entryOf(getComponent(catalogs, { name: 'ButtonComponent', library: 'lib-b' })).selector).toBe('b-button');
    });

    it('lists the candidates when two classes of a library share a title', () => {
        const catalog = emptyCatalog('lib', {
            components: [component('OneComponent', 'lib-one', { title: 'Same' }), component('TwoComponent', 'lib-two', { title: 'Same' })]
        });

        expect(getComponent([discovered(catalog)], { name: 'same' })).toMatchObject({
            candidates: [expect.objectContaining({ className: 'OneComponent' }), expect.objectContaining({ className: 'TwoComponent' })]
        });
    });

    it('suggests close names for an unknown one', () => {
        const result = getComponent(testLib, { name: 'butto' });

        expect(result).toMatchObject({
            error: expect.stringContaining('butto'),
            candidates: expect.arrayContaining([expect.objectContaining({ className: 'ButtonComponent' })])
        });
    });

    it('answers a name that is nowhere near with a message to use search', () => {
        expect(getComponent(testLib, { name: 'zzzzzz' })).toEqual({ error: expect.stringContaining('search'), candidates: [] });
    });

    it('answers an unknown library with the libraries there are', () => {
        expect(getComponent(testLib, { name: 'lib-button', library: 'nope' })).toEqual({ error: expect.stringContaining('nope'), libraries: ['test-lib'] });
    });

    it('answers when there are no catalogs at all', () => {
        expect(getComponent([], { name: 'lib-button' })).toEqual({ error: expect.stringContaining('No catalogs') });
    });

    describe('large unions', () => {
        const values = Array.from({ length: 40 }, (_, i) => `icon_${i}`);
        const catalog = emptyCatalog('icons', {
            components: [
                component('IconComponent', 'ic-icon', {
                    inputs: [unionInput('icon', values), unionInput('size', ['s', 'm', 'l']), unionInput('edge', values.slice(0, MAX_UNION_VALUES))],
                    parts: [component('BadgeComponent', 'ic-badge', { partOf: 'ic-icon', inputs: [unionInput('icon', values)] })]
                })
            ]
        });

        it('lists the first 30 values of a union with more, with their number and a pointer to search', () => {
            const icon = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' }));
            const input = icon.inputs.find(({ name }) => name === 'icon') as Record<string, unknown>;

            expect(MAX_UNION_VALUES).toBe(30);
            expect(input['values']).toEqual(values.slice(0, 30));
            expect(input['valuesTotal']).toBe(40);
            expect(input['valuesNote']).toEqual(expect.stringContaining('search'));
        });

        it('leaves a union of up to 30 values as it is', () => {
            const icon = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' }));

            expect(icon.inputs.find(({ name }) => name === 'size')).toEqual(unionInput('size', ['s', 'm', 'l']));
            expect(icon.inputs.find(({ name }) => name === 'edge')).toEqual(unionInput('edge', values.slice(0, 30)));
        });

        it('cuts the unions of the parts as well', () => {
            const badge = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' })).parts?.[0].inputs[0] as Record<string, unknown>;

            expect(badge['valuesTotal']).toBe(40);
        });

        it('does not change the catalog', () => {
            getComponent([discovered(catalog)], { name: 'ic-icon' });

            expect(catalog.components[0].inputs[0].values).toHaveLength(40);
        });
    });

    it('reads a hand-edited catalog without lists', () => {
        const catalog = { ...emptyCatalog('bare'), components: [{ className: 'BareComponent', kind: 'component', selector: 'b-bare', standalone: true }] } as never;

        expect(entryOf(getComponent([discovered(catalog)], { name: 'b-bare' }))).toMatchObject({ className: 'BareComponent', inputs: [] });
    });
});
