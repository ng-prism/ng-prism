import type { CatalogComponent, CatalogInput, PrismCatalog } from '@ng-prism/core/catalog';
import { component, discovered, emptyCatalog, testLibCatalog, unionInput } from '../__test-utils__/catalogs.js';
import { isToolError } from './entries.js';
import { getComponent, MAX_MATCHED_VALUES, MAX_UNION_VALUES } from './get-component.js';

type CatalogType = PrismCatalog['types'][number];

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

    it('finds a directive by an attribute of a compound selector without the brackets', () => {
        expect(entryOf(getComponent(testLib, { name: 'libInput' })).className).toBe('InputDirective');
        expect(entryOf(getComponent(testLib, { name: 'LIBINPUT' })).className).toBe('InputDirective');
    });

    it('does not take an attribute that a selector excludes with :not() for one of its names', () => {
        const catalog = emptyCatalog('lib', { components: [component('PlainDirective', 'input:not([libFancy])', { kind: 'directive' })] });

        expect(getComponent([discovered(catalog)], { name: 'libFancy' })).toMatchObject({ error: expect.stringContaining('No component') });
    });

    it('lists the candidates when several selectors have the attribute', () => {
        const catalog = emptyCatalog('lib', {
            components: [
                component('InputDirective', 'input[libField]', { kind: 'directive' }),
                component('TextareaDirective', 'textarea[libField], [libField][multiline]', { kind: 'directive' })
            ]
        });

        expect(getComponent([discovered(catalog)], { name: 'libField' })).toMatchObject({
            error: expect.stringContaining('"libField" is the name of 2 entries'),
            candidates: [expect.objectContaining({ className: 'InputDirective' }), expect.objectContaining({ className: 'TextareaDirective' })]
        });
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

    it('lists both classes of one catalog that have the same name, as an app has them, and points to the selector to pick one', () => {
        const catalog = emptyCatalog('app', {
            components: [
                component('FooterComponent', 'app-jobs-footer', { importPath: './jobs/footer.component' }),
                component('FooterComponent', 'app-shell-footer', { importPath: './shell/footer.component' })
            ]
        });
        const catalogs = [discovered(catalog, { source: 'app' })];

        expect(getComponent(catalogs, { name: 'FooterComponent' })).toEqual({
            error: '"FooterComponent" is the name of 2 entries (see candidates, each with its import path). Call get_component again with the selector of one, or with library, to pick one.',
            candidates: [
                expect.objectContaining({ selector: 'app-jobs-footer', importPath: './jobs/footer.component' }),
                expect.objectContaining({ selector: 'app-shell-footer', importPath: './shell/footer.component' })
            ]
        });
        expect(entryOf(getComponent(catalogs, { name: 'app-shell-footer' })).importPath).toBe('./shell/footer.component');
    });

    it('points to the class name when a selector or title is ambiguous', () => {
        const catalog = emptyCatalog('lib', {
            components: [component('OneComponent', 'lib-one', { title: 'Same' }), component('TwoComponent', 'lib-two', { title: 'Same' })]
        });

        expect(getComponent([discovered(catalog)], { name: 'same' })).toMatchObject({
            error: expect.stringContaining('Call get_component again with the class name of one, or with library, to pick one.')
        });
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

        it('lists the first 30 values of a union with more, with their number and a pointer to input and match', () => {
            const icon = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' }));
            const input = icon.inputs.find(({ name }) => name === 'icon') as Record<string, unknown>;

            expect(MAX_UNION_VALUES).toBe(30);
            expect(input['values']).toEqual(values.slice(0, 30));
            expect(input['valuesTotal']).toBe(40);
            expect(input['valuesNote']).toMatch(/get_component.*input.*match/);
        });

        it('leaves a union of up to 30 values as it is', () => {
            const icon = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' }));

            expect(icon.inputs.find(({ name }) => name === 'size')).toEqual(unionInput('size', ['s', 'm', 'l']));
            expect(icon.inputs.find(({ name }) => name === 'edge')).toEqual(unionInput('edge', values.slice(0, 30)));
        });

        it('cuts the unions of the parts as well, and names the part in the note, which is an entry of its own', () => {
            const badge = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' })).parts?.[0].inputs[0] as Record<string, unknown>;

            expect(badge['valuesTotal']).toBe(40);
            expect(badge['valuesNote']).toEqual(expect.stringContaining('name `BadgeComponent`'));
            expect(getComponent([discovered(catalog)], { name: 'BadgeComponent', input: 'icon', match: 'icon_3' })).toMatchObject({ entry: 'BadgeComponent', total: 11 });
        });

        it('names the entry of the union in the note of the entry itself', () => {
            const icon = entryOf(getComponent([discovered(catalog)], { name: 'ic-icon' }));

            expect((icon.inputs[0] as Record<string, unknown>)['valuesNote']).toMatch(/get_component with name `IconComponent`, input "icon" and match/);
        });

        it('does not change the catalog', () => {
            getComponent([discovered(catalog)], { name: 'ic-icon' });

            expect(catalog.components[0].inputs[0].values).toHaveLength(40);
        });
    });

    describe('the values of one input', () => {
        const catalog = emptyCatalog('icons', {
            components: [
                component('ButtonComponent', 'ic-button', {
                    inputs: [
                        unionInput('leftIcon', ['add_user_m', 'single_user_s', 'star_m', 'star_full_m', 'check_m']),
                        { ...unionInput('size', ['small', 'large']), alias: 'density' },
                        { name: 'label', type: 'string', required: false }
                    ]
                }),
                component('BadgeComponent', 'ic-badge'),
                component('Badge2Component', 'ic-badge-2', { inputs: [unionInput('icon', ['a', 'b'])] })
            ]
        });
        const ask = (extra: { input?: string; match?: string }, name = 'ButtonComponent') => getComponent([discovered(catalog)], { name, ...extra });

        it('lists every value of an input that matches', () => {
            expect(ask({ input: 'leftIcon', match: 'user' })).toEqual({ entry: 'ButtonComponent', input: 'leftIcon', values: ['add_user_m', 'single_user_s'], total: 2 });
        });

        it('lists all values of an input without match', () => {
            expect(ask({ input: 'leftIcon' })).toEqual({
                entry: 'ButtonComponent',
                input: 'leftIcon',
                values: ['add_user_m', 'single_user_s', 'star_m', 'star_full_m', 'check_m'],
                total: 5
            });
        });

        it('needs every word of match in a value, ignoring case', () => {
            expect(ask({ input: 'leftIcon', match: 'STAR full' })).toMatchObject({ values: ['star_full_m'], total: 1 });
            expect(ask({ input: 'leftIcon', match: 'star user' })).toMatchObject({ values: [], total: 0 });
            expect(ask({ input: 'leftIcon', match: '  ' })).toMatchObject({ total: 5 });
        });

        it('names the input by its alias or its name, ignoring case, and answers with the name a template uses', () => {
            expect(ask({ input: 'density' })).toMatchObject({ input: 'density', values: ['small', 'large'] });
            expect(ask({ input: 'SIZE' })).toMatchObject({ input: 'density', values: ['small', 'large'] });
        });

        it('lists at most 500 values and counts all that match, with a note that says it was cut', () => {
            const many = Array.from({ length: MAX_MATCHED_VALUES + 20 }, (_, i) => `icon_${i}`);
            const big = emptyCatalog('big', { components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('icon', many)] })] });
            const result = getComponent([discovered(big)], { name: 'IconComponent', input: 'icon', match: 'icon' }) as unknown as {
                values: string[];
                total: number;
                note: string;
            };

            expect(MAX_MATCHED_VALUES).toBe(500);
            expect(result.values).toEqual(many.slice(0, 500));
            expect(result.total).toBe(520);
            expect(result.note).toEqual(expect.stringContaining('500 of 520'));
            expect(result.note).toMatch(/Add more words to match/);
        });

        it('tells a cut answer without match to give match', () => {
            const many = Array.from({ length: MAX_MATCHED_VALUES + 20 }, (_, i) => `icon_${i}`);
            const big = emptyCatalog('big', { components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('icon', many)] })] });
            const result = getComponent([discovered(big)], { name: 'IconComponent', input: 'icon' }) as unknown as { note: string };

            expect(result.note).toMatch(/Give match, the words a value contains/);
            expect(result.note).not.toMatch(/more words/);
        });

        it('refuses an unknown input and one without values, and names the inputs with values', () => {
            const error = { error: expect.stringContaining('leftIcon, density') };

            expect(ask({ input: 'nope' })).toEqual(error);
            expect(ask({ input: 'label' })).toEqual(error);
            expect(ask({ input: 'icon' }, 'ic-badge')).toEqual({ error: expect.stringContaining('has no input with values') });
            expect(getComponent(testLib, { name: 'NotificationService', input: 'icon' })).toEqual({ error: expect.stringContaining('has no input with values') });
        });

        it('refuses a match without an input', () => {
            expect(ask({ match: 'user' })).toEqual({ error: expect.stringContaining('input') });
        });

        it('looks up the entry as it does without an input', () => {
            expect(ask({ input: 'icon' }, 'nope')).toEqual({ error: expect.stringContaining('No component'), candidates: [] });
            expect(getComponent([discovered(catalog)], { name: 'ic-button', library: 'nope', input: 'leftIcon' })).toEqual({
                error: expect.stringContaining('nope'),
                libraries: ['icons']
            });
        });
    });

    describe('linked types', () => {
        /** A type of the catalog `lib` whose properties have the types that `links` name. */
        function typeDoc(name: string, links: string[] = [], extra: Partial<CatalogType> = {}): CatalogType {
            return {
                id: `${name}@lib`,
                name,
                kind: 'interface',
                importPath: 'lib',
                tags: {},
                properties: links.map((link, i) => ({ name: `p${i}`, type: { text: link, links: [link] }, readonly: false, tags: {} })),
                ...extra
            };
        }

        function typedInput(name: string, ...links: string[]): CatalogInput {
            return { name, type: 'object', required: false, typeRef: { text: 'T', links } };
        }

        function typesOf(components: CatalogComponent[], types: CatalogType[], name: string): string[] {
            const result = entryOf(getComponent([discovered(emptyCatalog('lib', { components, types }))], { name }));

            return (result as unknown as { types: CatalogType[] }).types.map(({ id }) => id);
        }

        it('returns the type an input links to and the type that one links to', () => {
            const types = [typeDoc('Options', ['Position@lib']), typeDoc('Position'), typeDoc('Unrelated')];

            expect(typesOf([component('BoxComponent', 'lib-box', { inputs: [typedInput('options', 'Options@lib')] })], types, 'lib-box')).toEqual([
                'Options@lib',
                'Position@lib'
            ]);
        });

        it('returns the types themselves, as the catalog has them', () => {
            const types = [typeDoc('Options', [], { description: 'What the box takes.', union: ['a', 'b'] })];
            const result = getComponent(
                [discovered(emptyCatalog('lib', { types, components: [component('BoxComponent', 'lib-box', { inputs: [typedInput('options', 'Options@lib')] })] }))],
                {
                    name: 'lib-box'
                }
            );

            expect((result as unknown as { types: CatalogType[] }).types).toEqual(types);
        });

        it('reaches the types of outputs, methods and parts, each once, the entry first and then what those types link to', () => {
            const box = component('BoxComponent', 'lib-box', {
                inputs: [typedInput('a', 'A@lib', 'C@lib')],
                outputs: [{ name: 'changed', payload: { text: 'D', links: ['D@lib', 'A@lib'] } }],
                methods: [
                    {
                        name: 'open',
                        params: [{ name: 'x', type: { text: 'E', links: ['E@lib'] }, optional: false }],
                        returnType: { text: 'F', links: ['F@lib'] },
                        tags: {}
                    }
                ],
                parts: [component('ItemComponent', 'lib-item', { partOf: 'lib-box', inputs: [typedInput('g', 'G@lib')] })]
            });
            const types = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => typeDoc(name, name === 'A' ? ['B@lib'] : []));

            expect(typesOf([box], types, 'lib-box')).toEqual(['A@lib', 'C@lib', 'D@lib', 'E@lib', 'F@lib', 'G@lib', 'B@lib']);
        });

        it('returns the types of a part when the part is asked for', () => {
            const box = component('BoxComponent', 'lib-box', {
                parts: [component('ItemComponent', 'lib-item', { partOf: 'lib-box', inputs: [typedInput('g', 'G@lib')] })]
            });

            expect(typesOf([box], [typeDoc('G'), typeDoc('H')], 'lib-item')).toEqual(['G@lib']);
        });

        it('stops at a cycle and skips an id the catalog has no type for', () => {
            const types = [typeDoc('A', ['B@lib']), typeDoc('B', ['A@lib', 'Missing@lib'])];

            expect(typesOf([component('BoxComponent', 'lib-box', { inputs: [typedInput('a', 'A@lib', 'Missing@lib')] })], types, 'lib-box')).toEqual(['A@lib', 'B@lib']);
        });

        it('does not cut the unions of a type', () => {
            const union = Array.from({ length: 40 }, (_, i) => `'v${i}'`);
            const result = getComponent(
                [
                    discovered(
                        emptyCatalog('lib', {
                            types: [typeDoc('Big', [], { union })],
                            components: [component('BoxComponent', 'lib-box', { inputs: [typedInput('a', 'Big@lib')] })]
                        })
                    )
                ],
                {
                    name: 'lib-box'
                }
            );

            expect((result as unknown as { types: CatalogType[] }).types[0].union).toEqual(union);
        });

        it('returns no types for an entry without links', () => {
            const result = getComponent([discovered(emptyCatalog('lib', { types: [typeDoc('A')], components: [component('BoxComponent', 'lib-box')] }))], {
                name: 'lib-box'
            });

            expect(result).toMatchObject({ className: 'BoxComponent', types: [] });
        });

        it('returns the types of a service and a component of the demo library', () => {
            expect((entryOf(getComponent(testLib, { name: 'ButtonComponent' })) as unknown as { types: CatalogType[] }).types.map(({ id }) => id)).toEqual([
                'ButtonVariantType@test-lib'
            ]);

            const ids = (entryOf(getComponent(testLib, { name: 'NotificationService' })) as unknown as { types: CatalogType[] }).types.map(({ id }) => id);

            expect(ids).toEqual(
                expect.arrayContaining(['NotificationOptions@test-lib', 'NotificationRef@test-lib', 'NotificationConfig@test-lib', 'NotificationPosition@test-lib'])
            );
            expect(new Set(ids).size).toBe(ids.length);
        });
    });

    it('reads a hand-edited catalog without lists', () => {
        const catalog = { ...emptyCatalog('bare'), components: [{ className: 'BareComponent', kind: 'component', selector: 'b-bare', standalone: true }] } as never;

        expect(entryOf(getComponent([discovered(catalog)], { name: 'b-bare' }))).toMatchObject({ className: 'BareComponent', inputs: [] });
    });
});
