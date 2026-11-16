import type { ScannedComponent } from '../../plugin/plugin.types.js';
import { COMPOSITION_SUBJECT_SLOT } from '../../shared/composition.js';
import { StaticDate } from '../scanner/static-date.js';
import { catalogExamples } from './catalog-examples.js';

function component(overrides: Partial<ScannedComponent> & Pick<ScannedComponent, 'className'>): ScannedComponent {
    return {
        filePath: `src/${overrides.className}.ts`,
        showcaseConfig: { title: overrides.className },
        inputs: [],
        outputs: [],
        componentMeta: { selector: 'lib-x', standalone: true, isDirective: false },
        ...overrides
    };
}

const BUTTON = component({
    className: 'ButtonComponent',
    importPath: 'my-lib/button',
    showcaseConfig: {
        title: 'Button',
        variants: [
            { name: 'Primary', description: 'The default tone.', inputs: { tone: 'primary' }, content: 'Save' },
            { name: 'Danger', inputs: { tone: 'danger' }, content: 'Delete' }
        ]
    },
    inputs: [
        { name: 'tone', type: 'union', values: ['primary', 'danger'], defaultValue: 'primary', required: false },
        { name: 'size', type: 'union', values: ['s', 'm'], defaultValue: 'm', required: false },
        { name: 'disabled', type: 'boolean', defaultValue: false, required: false }
    ],
    componentMeta: { selector: 'lib-button', standalone: true, isDirective: false }
});

const FORM_FIELD = component({
    className: 'FormFieldComponent',
    importPath: 'my-lib/form-field',
    showcaseConfig: {
        title: 'Form field',
        variants: [{ name: 'E-Mail', inputs: { label: 'E-Mail', hint: 'We never share it' } }, { name: 'Plain' }]
    },
    inputs: [
        { name: 'label', type: 'string', defaultValue: '', required: false },
        { name: 'hint', type: 'string', defaultValue: '', required: false }
    ],
    componentMeta: { selector: 'lib-form-field', standalone: true, isDirective: false },
    composition: {
        variantCases: [0, -1],
        cases: [
            {
                template: `<lib-form-field${COMPOSITION_SUBJECT_SLOT}><input libInput type="email" /></lib-form-field>`,
                // The template writes the hint itself, so the variant's value is not bound.
                unbound: [{ name: 'hint', reason: 'template' }],
                origin: 'src/form-field.ts:12 (E-Mail)'
            }
        ],
        imports: [{ name: 'InputDirective', from: 'my-lib/input' }]
    }
});

const TOOLTIP = component({
    className: 'TooltipDirective',
    importPath: 'my-lib/tooltip',
    showcaseConfig: {
        title: 'Tooltip',
        host: '<button>Hover me</button>',
        variants: [{ name: 'Text', inputs: { text: 'Hi' } }]
    },
    inputs: [{ name: 'text', alias: 'libTooltip', type: 'string', defaultValue: '', required: false }],
    componentMeta: { selector: '[libTooltip]', standalone: true, isDirective: true }
});

const DIVIDER = component({
    className: 'DividerComponent',
    importPath: 'my-lib/divider',
    showcaseConfig: { title: 'Divider' },
    componentMeta: { selector: 'lib-divider', standalone: true, isDirective: false }
});

describe('catalogExamples', () => {
    it('renders a plain variant with only its own inputs', () => {
        expect(catalogExamples(BUTTON)[1]).toEqual({
            name: 'Danger',
            template: '<lib-button tone="danger">Delete</lib-button>',
            imports: [{ name: 'ButtonComponent', from: 'my-lib/button' }]
        });
    });

    it('carries the description of the variant', () => {
        expect(catalogExamples(BUTTON)[0]).toMatchObject({ name: 'Primary', description: 'The default tone.' });
        expect(catalogExamples(BUTTON)[1]).not.toHaveProperty('description');
    });

    it('writes an input that equals its default when the variant sets it', () => {
        // `tone="primary"` is the default, but the variant names it, so the example shows it.
        expect(catalogExamples(BUTTON)[0].template).toBe('<lib-button tone="primary">Save</lib-button>');
    });

    it('does not bind the inputs of the component the variant leaves alone', () => {
        const [example] = catalogExamples(BUTTON);

        expect(example.template).not.toContain('size');
        expect(example.template).not.toContain('disabled');
    });

    it('renders a composed variant from its case template, without the slot marker, with the composition imports', () => {
        const [composed] = catalogExamples(FORM_FIELD);

        // Only the input the case binds is written: `hint` belongs to the template, which is why it is unbound.
        expect(composed.template).toBe('<lib-form-field label="E-Mail"><input libInput type="email" /></lib-form-field>');
        expect(composed.template).not.toContain(COMPOSITION_SUBJECT_SLOT);
        expect(composed.imports).toEqual([
            { name: 'FormFieldComponent', from: 'my-lib/form-field' },
            { name: 'InputDirective', from: 'my-lib/input' }
        ]);
    });

    it('renders a variant without a composition as the class alone, and leaves out the imports of the compositions', () => {
        expect(catalogExamples(FORM_FIELD)[1]).toEqual({
            name: 'Plain',
            template: '<lib-form-field />',
            imports: [{ name: 'FormFieldComponent', from: 'my-lib/form-field' }]
        });
    });

    it('renders a directive on its host', () => {
        expect(catalogExamples(TOOLTIP)[0].template).toBe('<button libTooltip="Hi">Hover me</button>');
    });

    it('imports the class of an object host next to the directive', () => {
        const directive = component({
            className: 'BadgeDirective',
            importPath: 'my-lib/badge',
            showcaseConfig: {
                title: 'Badge',
                host: { selector: 'lib-card', import: { name: 'CardComponent', from: 'my-lib/card' }, inputs: { heading: 'Hi' } },
                variants: [{ name: 'Plain' }]
            },
            componentMeta: { selector: '[libBadge]', standalone: true, isDirective: true }
        });
        const [example] = catalogExamples(directive);

        expect(example.template).toBe('<lib-card heading="Hi" libBadge />');
        expect(example.imports).toEqual([
            { name: 'BadgeDirective', from: 'my-lib/badge' },
            { name: 'CardComponent', from: 'my-lib/card' }
        ]);
    });

    it('gives a showcase without variants one Default example', () => {
        expect(catalogExamples(DIVIDER)).toEqual([{ name: 'Default', template: '<lib-divider />', imports: [{ name: 'DividerComponent', from: 'my-lib/divider' }] }]);
    });

    it('gives a showcase without variants but with a host template its composed Default example', () => {
        const card = component({
            className: 'CardComponent',
            importPath: 'my-lib/card',
            showcaseConfig: { title: 'Card', host: { template: '<section><lib-card></lib-card></section>' } },
            componentMeta: { selector: 'lib-card', standalone: true, isDirective: false },
            composition: {
                variantCases: [0],
                cases: [{ template: `<section><lib-card${COMPOSITION_SUBJECT_SLOT}></lib-card></section>`, unbound: [] }],
                imports: []
            }
        });

        expect(catalogExamples(card)).toEqual([
            { name: 'Default', template: '<section><lib-card></lib-card></section>', imports: [{ name: 'CardComponent', from: 'my-lib/card' }] }
        ]);
    });

    it('binds a date a variant sets to a placeholder, as the code popover does, and writes no instant', () => {
        const dateField = component({
            className: 'DateFieldComponent',
            importPath: 'my-lib/date-field',
            showcaseConfig: {
                title: 'Date field',
                variants: [{ name: 'Dated', inputs: { value: new StaticDate([2026, 3, 28]), range: [new StaticDate(['2026-04-28'])] } }]
            },
            inputs: [
                { name: 'value', type: 'date', required: false },
                { name: 'range', type: 'array', required: false }
            ],
            componentMeta: { selector: 'lib-date-field', standalone: true, isDirective: false }
        });

        expect(catalogExamples(dateField)[0].template).toBe('<lib-date-field [value]="yourData" [range]="yourData" />');
    });

    it('leaves out the import of a class whose entry point is unknown', () => {
        const [example] = catalogExamples(component({ className: 'LooseComponent', componentMeta: { selector: 'lib-loose', standalone: true, isDirective: false } }));

        expect(example.imports).toEqual([]);
    });
});
