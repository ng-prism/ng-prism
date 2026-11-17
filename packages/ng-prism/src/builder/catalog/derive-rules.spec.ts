import type { CatalogComponent, CatalogInput, CatalogPipe, CatalogService, PrismCatalog } from '../../catalog/index.js';
import { deriveRules } from './derive-rules.js';

type CatalogWithoutRules = Omit<PrismCatalog, 'rules'>;

function input(name: string, overrides: Partial<CatalogInput> = {}): CatalogInput {
    return { name, type: 'string', required: false, ...overrides };
}

function component(className: string, selector: string, overrides: Partial<CatalogComponent> = {}): CatalogComponent {
    return { className, kind: 'component', selector, standalone: true, title: className, inputs: [], outputs: [], examples: [], ...overrides };
}

function service(className: string, overrides: Partial<CatalogService> = {}): CatalogService {
    return {
        className,
        title: className,
        provision: 'auto',
        api: { tags: {}, properties: [], methods: [], setup: [], types: [] },
        ...overrides
    };
}

function pipe(className: string, overrides: Partial<CatalogPipe> = {}): CatalogPipe {
    return { className, title: className, pipeName: 'x', api: { tags: {}, transform: [], setup: [], types: [] }, ...overrides };
}

/** A library without a showcased class, whose one entry point is its primary one. */
function catalogOf(overrides: Partial<CatalogWithoutRules> = {}): CatalogWithoutRules {
    return {
        formatVersion: 1,
        generator: { name: '@ng-prism/core', version: '22.10.0' },
        library: { name: 'my-lib' },
        entryPoints: [{ importPath: 'my-lib', primary: true, exports: [] }],
        guides: [],
        components: [],
        services: [],
        pipes: [],
        types: [],
        ...overrides
    };
}

const ids = (catalog: CatalogWithoutRules) => deriveRules(catalog).map((rule) => rule.id);
const text = (catalog: CatalogWithoutRules, id: string) => deriveRules(catalog).find((rule) => rule.id === id)?.text ?? '';

function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
        for (const item of Object.values(value)) deepFreeze(item);
        Object.freeze(value);
    }
    return value;
}

describe('deriveRules', () => {
    it('derives nothing from a library without a showcased class', () => {
        expect(deriveRules(catalogOf())).toEqual([]);
    });

    it('marks every rule as derived', () => {
        const rules = deriveRules(
            catalogOf({
                entryPoints: [
                    { importPath: 'my-lib', primary: true, exports: [] },
                    { importPath: 'my-lib/toggle', primary: false, exports: ['ToggleComponent'] }
                ],
                components: [component('ToggleComponent', 'lib-toggle', { inputs: [input('on', { type: 'boolean', model: true })] })]
            })
        );

        expect(rules.length).toBeGreaterThan(1);
        expect(rules.every((rule) => rule.source === 'derived')).toBe(true);
    });

    it('lists the rules in a fixed order, each with text', () => {
        const rules = deriveRules(
            catalogOf({
                entryPoints: [
                    { importPath: 'my-lib', primary: true, exports: [] },
                    { importPath: 'my-lib/select', primary: false, exports: ['SelectComponent'] }
                ],
                components: [
                    component('SelectComponent', 'lib-select', {
                        status: 'deprecated',
                        docTags: { experimental: true },
                        inputs: [input('open', { type: 'boolean' }), input('value', { model: true })],
                        parts: [component('OptionComponent', 'lib-option', { partOf: 'lib-select' })]
                    })
                ]
            })
        );

        expect(rules.map((rule) => rule.id)).toEqual(['entry-points', 'standalone-imports', 'bind-booleans', 'model-two-way', 'parts', 'deprecated', 'experimental']);
        expect(rules.every((rule) => rule.text.length > 0)).toBe(true);
    });

    describe('entry-points', () => {
        const entryPoints = [
            { importPath: 'my-lib', primary: true, exports: [] },
            { importPath: 'my-lib/button', primary: false, exports: ['ButtonComponent', 'ButtonGroupComponent'] },
            { importPath: 'my-lib/toggle', primary: false, exports: ['ToggleComponent'] }
        ];

        it('appears when a secondary entry point exists and the primary exports no showcased class', () => {
            expect(ids(catalogOf({ entryPoints }))).toContain('entry-points');
        });

        it('names the entry points that export the classes, and the primary one not to import from', () => {
            const rule = text(catalogOf({ entryPoints }), 'entry-points');

            expect(rule).toContain('`ButtonComponent` from `my-lib/button`');
            expect(rule).toContain('`ToggleComponent` from `my-lib/toggle`');
            expect(rule).not.toContain('ButtonGroupComponent');
            expect(rule).toContain('not from `my-lib` itself');
        });

        it('names at most five entry points', () => {
            const many = Array.from({ length: 6 }, (_, index) => ({ importPath: `my-lib/part-${index}`, primary: false, exports: [`Part${index}Component`] }));
            const rule = text(catalogOf({ entryPoints: [{ importPath: 'my-lib', primary: true, exports: [] }, ...many] }), 'entry-points');

            expect(rule).toContain('Part4Component');
            expect(rule).not.toContain('Part5Component');
        });

        it('is left out when the primary entry point exports a showcased class', () => {
            const withExport = [{ importPath: 'my-lib', primary: true, exports: ['CardComponent'] }, entryPoints[1]];

            expect(ids(catalogOf({ entryPoints: withExport }))).not.toContain('entry-points');
        });

        it('is left out when the library has only its primary entry point', () => {
            expect(ids(catalogOf({ entryPoints: [{ importPath: 'my-lib', primary: true, exports: [] }] }))).not.toContain('entry-points');
        });

        it('is left out when the catalog lists no primary entry point', () => {
            expect(ids(catalogOf({ entryPoints: entryPoints.slice(1) }))).not.toContain('entry-points');
        });

        it('names the import path of the primary entry point, not the name of the library', () => {
            const rule = text(
                catalogOf({ library: { name: 'my-lib' }, entryPoints: [{ importPath: '@acme/my-lib', primary: true, exports: [] }, entryPoints[1]] }),
                'entry-points'
            );

            expect(rule).toContain('not from `@acme/my-lib` itself');
            expect(rule).not.toContain('`my-lib` itself');
        });
    });

    describe('standalone-imports', () => {
        it('appears when a class is standalone, and names it', () => {
            const catalog = catalogOf({ components: [component('ButtonComponent', 'lib-button')] });

            expect(ids(catalog)).toContain('standalone-imports');
            expect(text(catalog, 'standalone-imports')).toContain('`ButtonComponent`');
            expect(text(catalog, 'standalone-imports')).toContain('imports');
        });

        it('names the standalone classes and not the others', () => {
            const rule = text(
                catalogOf({ components: [component('ButtonComponent', 'lib-button'), component('LegacyComponent', 'lib-legacy', { standalone: false })] }),
                'standalone-imports'
            );

            expect(rule).toContain('ButtonComponent');
            expect(rule).not.toContain('LegacyComponent');
        });

        it('counts a standalone part', () => {
            const parent = component('SelectComponent', 'lib-select', { standalone: false, parts: [component('OptionComponent', 'lib-option')] });

            expect(text(catalogOf({ components: [parent] }), 'standalone-imports')).toContain('OptionComponent');
        });

        it('is left out when no class is standalone', () => {
            expect(ids(catalogOf({ components: [component('LegacyComponent', 'lib-legacy', { standalone: false })] }))).not.toContain('standalone-imports');
        });
    });

    describe('bind-booleans', () => {
        const button = component('ButtonComponent', 'lib-button', {
            inputs: [input('disabled', { type: 'boolean' }), input('loading', { type: 'boolean', transform: 'boolean' }), input('label')]
        });

        it('appears when a boolean input has no transform, and names its selector and input', () => {
            const catalog = catalogOf({ components: [button] });

            expect(ids(catalog)).toContain('bind-booleans');
            expect(text(catalog, 'bind-booleans')).toContain('`lib-button [disabled]`');
            expect(text(catalog, 'bind-booleans')).toContain('[disabled]="true"');
        });

        it('leaves out an input with a boolean transform, and an input that is not a boolean', () => {
            const rule = text(catalogOf({ components: [button] }), 'bind-booleans');

            expect(rule).not.toContain('loading');
            expect(rule).not.toContain('label');
        });

        it('is left out when every boolean input has a boolean transform', () => {
            const catalog = catalogOf({
                components: [component('ButtonComponent', 'lib-button', { inputs: [input('loading', { type: 'boolean', transform: 'boolean' })] })]
            });

            expect(ids(catalog)).not.toContain('bind-booleans');
        });

        it('does not list an input whose transform may be set, and is left out for it alone', () => {
            const unknown = component('ButtonComponent', 'lib-button', { inputs: [input('flat', { type: 'boolean', transform: 'other' })] });

            expect(ids(catalogOf({ components: [unknown] }))).not.toContain('bind-booleans');
            expect(text(catalogOf({ components: [unknown, button] }), 'bind-booleans')).not.toContain('flat');
        });

        it('is left out for an input without a boolean type', () => {
            expect(ids(catalogOf({ components: [component('InputComponent', 'lib-input', { inputs: [input('size', { type: 'number' })] })] }))).not.toContain(
                'bind-booleans'
            );
        });

        it('names the binding by its alias, and a boolean input of a part', () => {
            const parent = component('SelectComponent', 'lib-select', {
                parts: [component('OptionComponent', 'lib-option', { inputs: [input('isDisabled', { alias: 'disabled', type: 'boolean' })] })]
            });

            expect(text(catalogOf({ components: [parent] }), 'bind-booleans')).toContain('`lib-option [disabled]`');
        });

        it('names at most five inputs', () => {
            const many = component('FlagsComponent', 'lib-flags', { inputs: Array.from({ length: 6 }, (_, index) => input(`flag${index}`, { type: 'boolean' })) });
            const rule = text(catalogOf({ components: [many] }), 'bind-booleans');

            expect(rule).toContain('lib-flags [flag4]');
            expect(rule).not.toContain('flag5');
        });
    });

    describe('model-two-way', () => {
        const toggle = component('ToggleComponent', 'lib-toggle', { inputs: [input('checked', { alias: 'on', type: 'boolean', model: true })] });

        it('appears when an input is a model, and names the two-way binding and the change event', () => {
            const catalog = catalogOf({ components: [toggle] });

            expect(ids(catalog)).toContain('model-two-way');
            expect(text(catalog, 'model-two-way')).toContain('`lib-toggle [(on)]`');
            expect(text(catalog, 'model-two-way')).toContain('(onChange)');
        });

        it('is left out when no input is a model', () => {
            expect(ids(catalogOf({ components: [component('ButtonComponent', 'lib-button', { inputs: [input('label')] })] }))).not.toContain('model-two-way');
        });
    });

    describe('parts', () => {
        const select = component('SelectComponent', 'lib-select', { parts: [component('OptionComponent', 'lib-option', { partOf: 'lib-select' })] });

        it('appears when a component has parts, and names the part and its parent', () => {
            const catalog = catalogOf({ components: [select] });

            expect(ids(catalog)).toContain('parts');
            expect(text(catalog, 'parts')).toBe(
                'Some components are parts of another and are placed inside their parent element, such as `lib-option` inside `lib-select`.'
            );
        });

        it('names a part of a part by its own parent', () => {
            const nested = component('MenuComponent', 'lib-menu', {
                parts: [component('GroupComponent', 'lib-group', { partOf: 'lib-menu', parts: [component('ItemComponent', 'lib-item', { partOf: 'lib-group' })] })]
            });
            const rule = text(catalogOf({ components: [nested] }), 'parts');

            expect(rule).toContain('`lib-group` inside `lib-menu`');
            expect(rule).toContain('`lib-item` inside `lib-group`');
        });

        it('is left out when no component has parts', () => {
            expect(ids(catalogOf({ components: [component('ButtonComponent', 'lib-button')] }))).not.toContain('parts');
        });
    });

    describe('deprecated', () => {
        it('appears when a class has the deprecated doc tag, and names it', () => {
            const catalog = catalogOf({ components: [component('OldComponent', 'lib-old', { docTags: { deprecated: 'Use lib-new.' } })] });

            expect(ids(catalog)).toContain('deprecated');
            expect(text(catalog, 'deprecated')).toContain('`OldComponent`');
        });

        it('appears for a doc tag without a text', () => {
            expect(ids(catalogOf({ components: [component('OldComponent', 'lib-old', { docTags: { deprecated: true } })] }))).toContain('deprecated');
        });

        it('appears when a class has the status deprecated', () => {
            expect(ids(catalogOf({ components: [component('OldComponent', 'lib-old', { status: 'deprecated' })] }))).toContain('deprecated');
        });

        it('appears for a deprecated service or pipe, and names it', () => {
            const catalog = catalogOf({
                services: [service('OldService', { status: 'deprecated' })],
                pipes: [pipe('OldPipe', { api: { tags: { deprecated: true }, transform: [], setup: [], types: [] } })]
            });

            expect(text(catalog, 'deprecated')).toContain('`OldService`');
            expect(text(catalog, 'deprecated')).toContain('`OldPipe`');
        });

        it('names where the tag is: docTags for components and inputs, api.tags for a service or pipe', () => {
            const oldComponent = component('OldComponent', 'lib-old', { docTags: { deprecated: true } });
            const onlyComponents = text(catalogOf({ components: [oldComponent] }), 'deprecated');
            const withService = text(catalogOf({ components: [oldComponent], services: [service('OldService', { status: 'deprecated' })] }), 'deprecated');
            const onlyService = text(catalogOf({ services: [service('OldService', { status: 'deprecated' })] }), 'deprecated');

            expect(onlyComponents).toContain('`docTags.deprecated`');
            expect(onlyComponents).not.toContain('api.tags');
            expect(withService).toContain('`docTags.deprecated`');
            expect(withService).toContain('`api.tags.deprecated` on a service or pipe');
            expect(onlyService).toContain('`api.tags.deprecated`');
            expect(onlyService).not.toContain('docTags');
        });

        it('says that the tag may name the replacement, as it is free text or just set', () => {
            expect(text(catalogOf({ components: [component('OldComponent', 'lib-old', { docTags: { deprecated: true } })] }), 'deprecated')).toContain(
                'may name the replacement'
            );
        });

        it('appears when an input is deprecated, and names its selector and input but not the others', () => {
            const catalog = catalogOf({
                components: [component('ButtonComponent', 'lib-button', { inputs: [input('tone', { docTags: { deprecated: 'Use variant.' } }), input('label')] })]
            });
            const rule = text(catalog, 'deprecated');

            expect(rule).toContain('`lib-button [tone]`');
            expect(rule).not.toContain('label');
            expect(rule).not.toContain('`ButtonComponent`');
        });

        it('names at most five', () => {
            const many = Array.from({ length: 6 }, (_, index) => component(`Old${index}Component`, `lib-old-${index}`, { status: 'deprecated' }));
            const rule = text(catalogOf({ components: many }), 'deprecated');

            expect(rule).toContain('Old4Component');
            expect(rule).not.toContain('Old5Component');
        });

        it('is left out when nothing is deprecated', () => {
            const catalog = catalogOf({
                components: [component('ButtonComponent', 'lib-button', { status: 'stable', inputs: [input('label')] })],
                services: [service('ToastService', { status: 'beta' })]
            });

            expect(ids(catalog)).not.toContain('deprecated');
        });
    });

    describe('experimental', () => {
        it('appears when a class has the experimental doc tag, and names it', () => {
            const catalog = catalogOf({ components: [component('PreviewComponent', 'lib-preview', { docTags: { experimental: true } })] });

            expect(ids(catalog)).toContain('experimental');
            expect(text(catalog, 'experimental')).toContain('`PreviewComponent`');
        });

        it('appears for an experimental service or pipe, and names it', () => {
            const experimental = { tags: { experimental: true as const }, setup: [], types: [] };
            const catalog = catalogOf({
                services: [service('PreviewService', { api: { ...experimental, properties: [], methods: [] } })],
                pipes: [pipe('PreviewPipe', { api: { ...experimental, transform: [] } })]
            });

            expect(text(catalog, 'experimental')).toContain('`PreviewService`');
            expect(text(catalog, 'experimental')).toContain('`PreviewPipe`');
        });

        it('is left out when no class is experimental', () => {
            expect(ids(catalogOf({ components: [component('ButtonComponent', 'lib-button', { docTags: { since: '22.1.0' } })] }))).not.toContain('experimental');
        });
    });

    it('does not change the catalog it derives from', () => {
        const catalog = catalogOf({
            entryPoints: [
                { importPath: 'my-lib', primary: true, exports: [] },
                { importPath: 'my-lib/select', primary: false, exports: ['SelectComponent', 'OptionComponent'] }
            ],
            components: [
                component('SelectComponent', 'lib-select', {
                    status: 'deprecated',
                    docTags: { experimental: true },
                    inputs: [input('value', { model: true }), input('open', { type: 'boolean' }), input('dense', { type: 'boolean', transform: 'other' })],
                    parts: [
                        component('OptionComponent', 'lib-option', {
                            partOf: 'lib-select',
                            inputs: [input('disabled', { type: 'boolean', docTags: { deprecated: true } })]
                        })
                    ]
                })
            ],
            services: [service('ToastService', { status: 'deprecated' })],
            pipes: [pipe('TruncatePipe')]
        });
        const before = structuredClone(catalog);

        // A write to a frozen object throws in strict mode, which the compiled module is in.
        const rules = deriveRules(deepFreeze(catalog));

        expect(rules.length).toBe(7);
        expect(catalog).toEqual(before);
    });
});
