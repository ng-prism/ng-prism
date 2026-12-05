import type { CatalogToken } from '../../catalog/index.js';
import type { ScannedPipe } from '../../plugin/pipe.types.js';
import type { ComponentApi, InputMeta, PrismManifest, ScannedComponent } from '../../plugin/plugin.types.js';
import type { ApiTypeDoc, ScannedService } from '../../plugin/service.types.js';
import { COMPOSITION_SUBJECT_SLOT } from '../../shared/composition.js';
import { StaticDate } from '../scanner/static-date.js';
import { buildCatalog, type BuildCatalogInput } from './build-catalog.js';
import { deriveRules } from './derive-rules.js';

function api(overrides: Partial<ComponentApi> = {}): ComponentApi {
    return { tags: {}, inputTypes: {}, outputTypes: {}, modelChanges: [], memberTags: {}, methods: [], types: [], ...overrides };
}

function typeDoc(name: string, importPath: string, overrides: Partial<ApiTypeDoc> = {}): ApiTypeDoc {
    return { id: name, name, kind: 'interface', importPath, tags: {}, ...overrides };
}

function component(className: string, selector: string, overrides: Partial<ScannedComponent> = {}): ScannedComponent {
    return {
        className,
        filePath: `/home/dev/my-lib/src/${className}.ts`,
        showcaseConfig: { title: className },
        inputs: [],
        outputs: [],
        componentMeta: { selector, standalone: true, isDirective: false },
        ...overrides
    };
}

const TONE = typeDoc('ButtonTone', 'my-lib/button', { kind: 'type', union: ["'primary'", "'danger'"] });
const TOAST_OPTIONS = typeDoc('ToastOptions', 'my-lib/toast', { properties: [{ name: 'duration', type: { text: 'number' }, readonly: false, tags: {} }] });

const BUTTON = component('ButtonComponent', 'lib-button', {
    importPath: 'my-lib/button',
    showcaseConfig: {
        title: 'Button',
        description: 'Primary action.',
        category: 'Inputs',
        status: 'beta',
        tags: ['action'],
        // What only the styleguide reads.
        bg: 'dark',
        canvasLayout: 'stretch',
        states: [{ name: 'Hover', pseudo: { hover: true } }],
        renderPage: 'Button page',
        meta: { figma: 'https://figma.example/button' },
        variants: [{ name: 'Danger', inputs: { tone: 'danger' }, content: 'Delete', pseudo: { hover: true }, bg: 'light', meta: { a11y: { disable: true } } }]
    },
    inputs: [
        {
            name: 'tone',
            alias: 'variant',
            type: 'union',
            rawType: 'ButtonTone',
            values: ['primary', 'danger'],
            defaultValue: 'primary',
            required: false,
            transform: 'other'
        },
        { name: 'label', type: 'string', required: true, doc: 'The text.' }
    ],
    outputs: [{ name: 'pressed', alias: 'press', doc: 'Fires on click.' }],
    meta: { coverage: { lines: 80 } },
    api: api({
        description: 'Renders a native button.',
        tags: { since: '22.1.0' },
        inputTypes: { tone: { text: 'ButtonTone', links: ['ButtonTone'] }, label: { text: 'string' } },
        outputTypes: { pressed: { text: 'MouseEvent' } },
        memberTags: { tone: { deprecated: 'Use variant.' } },
        methods: [{ name: 'focus', params: [], returnType: { text: 'void' }, description: 'Moves the focus.', tags: {} }],
        types: [TONE]
    })
});

const TOGGLE = component('ToggleComponent', 'lib-toggle', {
    importPath: 'my-lib/toggle',
    inputs: [{ name: 'checked', alias: 'on', type: 'boolean', defaultValue: false, required: false, model: true }],
    api: api({
        inputTypes: { checked: { text: 'boolean' } },
        modelChanges: [{ input: 'checked', event: 'onChange', type: { text: 'boolean' } }],
        contentSlots: ['*', '[toggle-label]'],
        forms: { valueAccessor: true, unreadable: true },
        inputsIncomplete: true
    })
});

const OPTION = component('OptionComponent', 'lib-option', {
    importPath: 'my-lib/select',
    showcaseConfig: { title: 'Option', partOf: 'lib-select', variants: [{ name: 'Plain' }] },
    parentClassName: 'SelectComponent'
});

const SELECT = component('SelectComponent', 'lib-select', {
    importPath: 'my-lib/select',
    parts: [OPTION]
});

const TOAST_SERVICE: ScannedService = {
    className: 'ToastService',
    filePath: '/home/dev/my-lib/src/toast.service.ts',
    importPath: 'my-lib/toast',
    showcaseConfig: { title: 'Toast', description: 'Shows toasts.', tags: ['feedback'], status: 'stable', meta: { owner: 'ui' } },
    provision: 'auto',
    meta: { coverage: 1 },
    api: {
        description: 'Queues and shows toasts.',
        tags: {},
        properties: [],
        methods: [
            {
                name: 'show',
                params: [{ name: 'options', type: { text: 'ToastOptions', links: ['ToastOptions'] }, optional: false }],
                returnType: { text: 'void' },
                tags: {}
            }
        ],
        setup: [{ name: 'provideToasts', kind: 'function', importPath: 'my-lib/toast', tags: {}, params: [], returnType: { text: 'void' }, config: [] }],
        types: [TOAST_OPTIONS]
    }
};

const TRUNCATE_PIPE: ScannedPipe = {
    className: 'TruncatePipe',
    filePath: '/home/dev/my-lib/src/truncate.pipe.ts',
    importPath: 'my-lib/text',
    showcaseConfig: { title: 'Truncate' },
    pipeName: 'truncate',
    pure: true,
    api: {
        tags: {},
        transform: [
            {
                name: 'transform',
                params: [{ name: 'options', type: { text: 'ToastOptions', links: ['ToastOptions'] }, optional: true }],
                returnType: { text: 'string' },
                tags: {}
            }
        ],
        setup: [],
        // The same type as the service reaches, under the same name.
        types: [TOAST_OPTIONS]
    }
};

const MANIFEST: PrismManifest = {
    components: [BUTTON, TOGGLE, SELECT],
    services: [TOAST_SERVICE],
    pipes: [TRUNCATE_PIPE],
    pages: [{ type: 'custom', title: 'Button page', data: { secret: 1 } }],
    meta: { coverage: { total: 80 } }
};

const INPUT: BuildCatalogInput = {
    manifest: MANIFEST,
    library: { name: 'my-lib', version: '3.1.0', description: 'A library.' },
    entryPoints: [
        { importPath: 'my-lib/button', primary: false },
        { importPath: 'my-lib', primary: true }
    ],
    guides: [{ id: 'getting-started', title: 'Getting started', file: 'guides/getting-started.md' }],
    generatorVersion: '22.10.0'
};

const catalog = buildCatalog(INPUT);
const button = catalog.components.find((c) => c.className === 'ButtonComponent')!;
const toggle = catalog.components.find((c) => c.className === 'ToggleComponent')!;
const select = catalog.components.find((c) => c.className === 'SelectComponent')!;

describe('buildCatalog', () => {
    it('drops source paths, styleguide fields and plugin meta', () => {
        const json = JSON.stringify(catalog);

        for (const key of ['filePath', 'origin', 'pseudo', '"states"', 'canvasLayout', 'renderPage', '"bg"', '"meta"', '/home/dev', 'secret']) {
            expect(json).not.toContain(key);
        }
    });

    it('writes formatVersion 1, the generator and what it was given about the library', () => {
        expect(catalog).toMatchObject({
            formatVersion: 1,
            generator: { name: '@ng-prism/core', version: '22.10.0' },
            library: { name: 'my-lib', version: '3.1.0', description: 'A library.' },
            guides: [{ id: 'getting-started', title: 'Getting started', file: 'guides/getting-started.md' }]
        });
    });

    it('derives the usage rules from the catalog it builds', () => {
        const { rules, ...withoutRules } = catalog;

        expect(rules).toEqual(deriveRules(withoutRules));
        expect(rules.map((rule) => rule.id)).toEqual(['entry-points', 'standalone-imports', 'bind-booleans', 'model-two-way', 'parts', 'deprecated']);
    });

    it('writes the rules between the guides and the components', () => {
        expect(Object.keys(catalog)).toEqual(['formatVersion', 'generator', 'library', 'entryPoints', 'guides', 'rules', 'components', 'services', 'pipes', 'types']);
    });

    it('passes styles and setup through and leaves them out when empty', () => {
        const styles = ['assets/fonts-bundled.css'];
        const setup = [{ provider: 'provideIcons', from: 'my-lib/icons', args: [{ name: 'ALL_ICONS', from: 'my-lib/icons/data' }] }];
        const configured = buildCatalog({ ...INPUT, styles, setup });

        expect(configured.styles).toEqual(styles);
        expect(configured.setup).toEqual(setup);
        // After the guides, before the rules and the classes.
        expect(Object.keys(configured)).toEqual([
            'formatVersion',
            'generator',
            'library',
            'entryPoints',
            'guides',
            'styles',
            'setup',
            'rules',
            'components',
            'services',
            'pipes',
            'types'
        ]);

        for (const empty of [buildCatalog({ ...INPUT, styles: [], setup: [] }), buildCatalog({ ...INPUT, styles: undefined, setup: undefined })]) {
            expect(empty).not.toHaveProperty('styles');
            expect(empty).not.toHaveProperty('setup');
            // The same bytes as a catalog built without the fields: existing catalogs stay as they are.
            expect(JSON.stringify(empty)).toBe(JSON.stringify(catalog));
        }
    });

    it('passes the tokens through, after the setup, and leaves them out when empty', () => {
        const tokens: CatalogToken[] = [
            { name: '$fx-space-small', value: '16px', kind: 'size', usage: 'tokens.$fx-space-small', use: "@use 'my-lib/styles/tokens';", file: 'styles/_tokens.scss' },
            { name: '--surface', value: '#fff', kind: 'color', usage: 'var(--surface)', selector: ':root', file: 'styles/theme.css' }
        ];
        const configured = buildCatalog({ ...INPUT, styles: ['a.css'], setup: [{ provider: 'provideIcons', from: 'my-lib/icons' }], tokens });

        expect(configured.tokens).toEqual(tokens);
        expect(Object.keys(configured)).toEqual([
            'formatVersion',
            'generator',
            'library',
            'entryPoints',
            'guides',
            'styles',
            'setup',
            'tokens',
            'rules',
            'components',
            'services',
            'pipes',
            'types'
        ]);

        for (const empty of [buildCatalog({ ...INPUT, tokens: [] }), buildCatalog({ ...INPUT, tokens: undefined })]) {
            expect(empty).not.toHaveProperty('tokens');
            // The same bytes as a catalog built without the field: existing catalogs stay as they are.
            expect(JSON.stringify(empty)).toBe(JSON.stringify(catalog));
        }
    });

    it('projects what the scan read of a component', () => {
        expect(button).toMatchObject({
            className: 'ButtonComponent',
            kind: 'component',
            selector: 'lib-button',
            importPath: 'my-lib/button',
            standalone: true,
            title: 'Button',
            status: 'beta',
            category: 'Inputs',
            tags: ['action'],
            docTags: { since: '22.1.0' }
        });
    });

    it('marks a directive as such', () => {
        const directive = buildCatalog({
            ...INPUT,
            manifest: {
                components: [component('HighlightDirective', '[libHighlight]', { componentMeta: { selector: '[libHighlight]', standalone: true, isDirective: true } })]
            }
        });

        expect(directive.components[0].kind).toBe('directive');
    });

    it('joins the showcase description and the class JSDoc', () => {
        expect(button.description).toBe('Primary action.\n\nRenders a native button.');
    });

    it('keeps whichever of the showcase description and the class JSDoc there is, and none when there is neither', () => {
        const only = (showcase: string | undefined, jsdoc: string | undefined) =>
            buildCatalog({
                ...INPUT,
                manifest: { components: [component('XComponent', 'lib-x', { showcaseConfig: { title: 'X', description: showcase }, api: api({ description: jsdoc }) })] }
            }).components[0].description;

        expect(only('From the showcase.', undefined)).toBe('From the showcase.');
        expect(only(undefined, 'From the class.')).toBe('From the class.');
        expect(only(undefined, undefined)).toBeUndefined();
    });

    it('takes type refs, payloads, doc tags and methods from the API', () => {
        expect(button.inputs.find((i) => i.name === 'tone')).toMatchObject({
            typeRef: { text: 'ButtonTone', links: ['ButtonTone@my-lib/button'] },
            docTags: { deprecated: 'Use variant.' }
        });
        expect(button.outputs.find((o) => o.name === 'pressed')).toMatchObject({ payload: { text: 'MouseEvent' } });
        expect(button.methods).toEqual([{ name: 'focus', params: [], returnType: { text: 'void' }, description: 'Moves the focus.', tags: {} }]);
    });

    it('keeps what the scan read of an input, the transform as scanned, and nothing the styleguide alone needs', () => {
        const [tone, label] = button.inputs;

        expect(tone).toEqual({
            name: 'tone',
            alias: 'variant',
            type: 'union',
            rawType: 'ButtonTone',
            values: ['primary', 'danger'],
            defaultValue: 'primary',
            required: false,
            transform: 'other',
            typeRef: { text: 'ButtonTone', links: ['ButtonTone@my-lib/button'] },
            docTags: { deprecated: 'Use variant.' }
        });
        expect(label).toEqual({ name: 'label', type: 'string', required: true, doc: 'The text.', typeRef: { text: 'string' } });
    });

    it('keeps the name, alias and doc of an output', () => {
        expect(button.outputs).toEqual([{ name: 'pressed', alias: 'press', doc: 'Fires on click.', payload: { text: 'MouseEvent' } }]);
    });

    it('adds the change output of a model() input', () => {
        expect(toggle.outputs).toContainEqual({ name: 'checkedChange', alias: 'onChange', modelOf: 'checked', payload: { text: 'boolean' } });
    });

    it('does not add the change output of a model() input twice when the class declares it', () => {
        const declared = buildCatalog({
            ...INPUT,
            manifest: { components: [{ ...TOGGLE, outputs: [{ name: 'checkedChange', alias: 'onChange' }] }] }
        });

        expect(declared.components[0].outputs.map((o) => o.name)).toEqual(['checkedChange']);
    });

    it('takes the content slots and the forms support as the scan read them', () => {
        expect(toggle.contentSlots).toEqual(['*', '[toggle-label]']);
        expect(toggle.forms).toEqual({ valueAccessor: true, unreadable: true });
        expect(button).not.toHaveProperty('contentSlots');
        expect(button).not.toHaveProperty('forms');
    });

    it('marks the inputs incomplete where the scan may not have read all of them', () => {
        expect(toggle.inputsIncomplete).toBe(true);
        expect(button).not.toHaveProperty('inputsIncomplete');
    });

    it('leaves out what the API would have said when the scan read none', () => {
        const [bare] = buildCatalog({
            ...INPUT,
            manifest: {
                components: [component('BareComponent', 'lib-bare', { inputs: [{ name: 'size', type: 'string', required: false }], outputs: [{ name: 'done' }] })]
            }
        }).components;

        expect(bare).not.toHaveProperty('docTags');
        expect(bare).not.toHaveProperty('methods');
        expect(bare).not.toHaveProperty('contentSlots');
        expect(bare).not.toHaveProperty('forms');
        expect(bare).not.toHaveProperty('inputsIncomplete');
        expect(bare.inputs[0]).toEqual({ name: 'size', type: 'string', required: false });
        expect(bare.outputs[0]).toEqual({ name: 'done' });
    });

    it('nests parts with partOf and no examples', () => {
        expect(select.parts?.[0]).toMatchObject({ className: 'OptionComponent', partOf: 'lib-select', examples: [] });
        expect(select).not.toHaveProperty('partOf');
        expect(catalog.components.map((c) => c.className)).not.toContain('OptionComponent');
    });

    it('gives a component examples', () => {
        expect(button.examples).toEqual([
            { name: 'Danger', template: '<lib-button variant="danger">Delete</lib-button>', imports: [{ name: 'ButtonComponent', from: 'my-lib/button' }] }
        ]);
    });

    it('lists each entry point with the showcased classes it exports', () => {
        expect(catalog.entryPoints).toEqual([
            { importPath: 'my-lib/button', primary: false, exports: ['ButtonComponent'] },
            { importPath: 'my-lib', primary: true, exports: [] }
        ]);
    });

    it('counts parts, services and pipes among the classes an entry point exports', () => {
        const exported = buildCatalog({
            ...INPUT,
            entryPoints: [
                { importPath: 'my-lib/select', primary: false },
                { importPath: 'my-lib/toast', primary: false },
                { importPath: 'my-lib/text', primary: false }
            ]
        });

        expect(exported.entryPoints.map((entry) => entry.exports)).toEqual([['SelectComponent', 'OptionComponent'], ['ToastService'], ['TruncatePipe']]);
    });

    it('projects a service without its types, its meta or its source path', () => {
        expect(catalog.services).toEqual([
            {
                className: 'ToastService',
                importPath: 'my-lib/toast',
                title: 'Toast',
                description: 'Shows toasts.\n\nQueues and shows toasts.',
                status: 'stable',
                tags: ['feedback'],
                provision: 'auto',
                api: {
                    description: 'Queues and shows toasts.',
                    tags: {},
                    properties: [],
                    methods: [
                        {
                            name: 'show',
                            params: [{ name: 'options', type: { text: 'ToastOptions', links: ['ToastOptions@my-lib/toast'] }, optional: false }],
                            returnType: { text: 'void' },
                            tags: {}
                        }
                    ],
                    setup: [{ name: 'provideToasts', kind: 'function', importPath: 'my-lib/toast', tags: {}, params: [], returnType: { text: 'void' }, config: [] }],
                    types: []
                }
            }
        ]);
    });

    it('projects a pipe without its types and moves the links of its signatures', () => {
        expect(catalog.pipes).toEqual([
            {
                className: 'TruncatePipe',
                importPath: 'my-lib/text',
                title: 'Truncate',
                pipeName: 'truncate',
                pure: true,
                api: {
                    tags: {},
                    transform: [
                        {
                            name: 'transform',
                            params: [{ name: 'options', type: { text: 'ToastOptions', links: ['ToastOptions@my-lib/toast'] }, optional: true }],
                            returnType: { text: 'string' },
                            tags: {}
                        }
                    ],
                    setup: [],
                    types: []
                }
            }
        ]);
    });

    it('collects the types of components, services and pipes once each, under their catalog ids', () => {
        expect(catalog.types.map((t) => t.id)).toEqual(['ButtonTone@my-lib/button', 'ToastOptions@my-lib/toast']);
        expect(catalog.types[0]).toMatchObject({ name: 'ButtonTone', importPath: 'my-lib/button', union: ["'primary'", "'danger'"] });
    });

    it('keeps two types of one name from different entry points apart, with the links of each page moved to its own', () => {
        const sizeA = typeDoc('Size', 'my-lib/a', { kind: 'type', union: ["'s'", "'m'"] });
        const sizeB = typeDoc('Size', 'my-lib/b', { kind: 'type', union: ["'wide'", "'narrow'"] });
        // A type of its own page that mentions `Size`, with the id that page knows it by.
        const boxOptions = typeDoc('BoxOptions', 'my-lib/b', { properties: [{ name: 'size', type: { text: 'Size', links: ['Size'] }, readonly: false, tags: {} }] });
        const a = component('AComponent', 'lib-a', {
            inputs: [{ name: 'size', type: 'union', required: false }],
            api: api({ inputTypes: { size: { text: 'Size', links: ['Size'] } }, types: [sizeA] })
        });
        const b = component('BComponent', 'lib-b', {
            inputs: [
                { name: 'size', type: 'union', required: false },
                { name: 'options', type: 'object', required: false }
            ],
            api: api({
                inputTypes: { size: { text: 'Size', links: ['Size'] }, options: { text: 'BoxOptions', links: ['BoxOptions'] } },
                types: [sizeB, boxOptions]
            })
        });
        const result = buildCatalog({ ...INPUT, manifest: { components: [a, b] } });
        const [resultA, resultB] = result.components;

        // The same page id, two catalog entries.
        expect(result.types.map((t) => t.id)).toEqual(['Size@my-lib/a', 'Size@my-lib/b', 'BoxOptions@my-lib/b']);
        expect(result.types.find((t) => t.id === 'Size@my-lib/a')).toMatchObject({ union: ["'s'", "'m'"] });
        expect(result.types.find((t) => t.id === 'Size@my-lib/b')).toMatchObject({ union: ["'wide'", "'narrow'"] });
        expect(resultA.inputs[0].typeRef?.links).toEqual(['Size@my-lib/a']);
        expect(resultB.inputs[0].typeRef?.links).toEqual(['Size@my-lib/b']);
        expect(resultB.inputs[1].typeRef?.links).toEqual(['BoxOptions@my-lib/b']);
        // The types' own members are moved as well.
        expect(result.types.find((t) => t.id === 'BoxOptions@my-lib/b')?.properties?.[0].type.links).toEqual(['Size@my-lib/b']);
    });

    it('keeps a type that two pages share as one entry', () => {
        const shared = typeDoc('Size', 'my-lib/size', { kind: 'type', union: ["'s'"] });
        const result = buildCatalog({
            ...INPUT,
            manifest: {
                components: [
                    component('AComponent', 'lib-a', { api: api({ types: [shared] }) }),
                    component('BComponent', 'lib-b', { api: api({ types: [{ ...shared, id: 'Size@my-lib/size' }] }) })
                ]
            }
        });

        expect(result.types.map((t) => t.id)).toEqual(['Size@my-lib/size']);
    });

    it('drops a link the page does not list rather than leave it dangling', () => {
        const result = buildCatalog({
            ...INPUT,
            manifest: {
                components: [
                    component('AComponent', 'lib-a', {
                        inputs: [{ name: 'size', type: 'string', required: false }],
                        api: api({ inputTypes: { size: { text: 'Size', links: ['Size'] } } })
                    })
                ]
            }
        });

        expect(result.components[0].inputs[0].typeRef).toEqual({ text: 'Size' });
    });

    it('does not change the manifest it reads', () => {
        const before = JSON.stringify(MANIFEST);

        buildCatalog(INPUT);
        expect(JSON.stringify(MANIFEST)).toBe(before);
        expect(TOAST_SERVICE.api.types).toEqual([TOAST_OPTIONS]);
        expect(TOAST_SERVICE.api.methods[0].params[0].type.links).toEqual(['ToastOptions']);
    });

    it('gives the same catalog for the same manifest', () => {
        expect(JSON.stringify(buildCatalog(INPUT))).toBe(JSON.stringify(buildCatalog(INPUT)));
    });

    it('gives a part no examples, composed or not', () => {
        const composedPart = component('ItemComponent', 'lib-item', {
            showcaseConfig: { title: 'Item', partOf: 'lib-list' },
            composition: { variantCases: [0], cases: [{ template: `<lib-item${COMPOSITION_SUBJECT_SLOT}></lib-item>`, unbound: [] }] }
        });
        const list = component('ListComponent', 'lib-list', { parts: [composedPart] });
        const result = buildCatalog({ ...INPUT, manifest: { components: [list] } });

        expect(result.components[0].parts?.[0].examples).toEqual([]);
    });

    it('gives no class examples with examples: false, and keeps the rest', () => {
        const result = buildCatalog({ ...INPUT, examples: false });

        expect(result.components.map(({ examples }) => examples)).toEqual([[], [], []]);
        expect(result.components.find((c) => c.className === 'ButtonComponent')).toEqual({ ...button, examples: [] });
    });

    describe('dates in a default', () => {
        const defaultOf = (defaultValue: unknown, overrides: Partial<InputMeta> = {}) =>
            buildCatalog({
                ...INPUT,
                manifest: {
                    components: [
                        component('DateFieldComponent', 'lib-date-field', { inputs: [{ name: 'value', type: 'date', required: false, defaultValue, ...overrides }] })
                    ]
                }
            }).components[0].inputs[0];

        it('writes a date the scan read from new Date(…) as the source wrote it', () => {
            expect(defaultOf(new StaticDate([2026, 3, 28])).defaultValue).toBe('new Date(2026, 3, 28)');
            expect(defaultOf(new StaticDate(['2026-04-28T00:00'])).defaultValue).toBe('new Date("2026-04-28T00:00")');
        });

        it('writes a date inside an object or an array the same way, at any depth', () => {
            const range = {
                from: new StaticDate([2026, 0, 1]),
                to: new StaticDate([2026, 11, 31]),
                closed: [new StaticDate(['2026-07-04']), { on: new StaticDate([2026, 6, 5]) }]
            };

            expect(defaultOf(range).defaultValue).toEqual({
                from: 'new Date(2026, 0, 1)',
                to: 'new Date(2026, 11, 31)',
                closed: ['new Date("2026-07-04")', { on: 'new Date(2026, 6, 5)' }]
            });
        });

        it('keeps the rest of such a default as it is, and does not change the manifest value', () => {
            const value = { label: 'Due', at: new StaticDate([2026, 3, 28]), days: [1, 2] };

            expect(defaultOf(value).defaultValue).toEqual({ label: 'Due', at: 'new Date(2026, 3, 28)', days: [1, 2] });
            expect(value.at).toBeInstanceOf(StaticDate);
        });

        it('drops any other Date, which names an instant, and marks the default as unreadable', () => {
            const plugin = defaultOf(new Date(Date.UTC(2026, 3, 28)));

            expect(plugin).not.toHaveProperty('defaultValue');
            expect(plugin.defaultUnreadable).toBe(true);
        });

        it('drops a default that holds such a Date at any depth as a whole', () => {
            const mixed = defaultOf({ from: new StaticDate([2026, 0, 1]), to: [new Date(0)] });

            expect(mixed).not.toHaveProperty('defaultValue');
            expect(mixed.defaultUnreadable).toBe(true);
        });

        it('leaves a default without a date, and an unreadable one, as the scan read them', () => {
            expect(defaultOf({ a: [1, 'b', null, true] }).defaultValue).toEqual({ a: [1, 'b', null, true] });
            expect(defaultOf(undefined, { defaultUnreadable: true })).toMatchObject({ defaultUnreadable: true });
            expect(defaultOf(undefined, { defaultUnreadable: true })).not.toHaveProperty('defaultValue');
        });
    });
});
