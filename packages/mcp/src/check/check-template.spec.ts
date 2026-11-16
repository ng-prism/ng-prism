import type { CatalogComponent, CatalogInput, PrismCatalog } from '@ng-prism/core/catalog';
import { checkTemplate } from './check-template.js';
import { type CheckClass, type CheckView, checkViewFromCatalogs } from './check-view.js';

function input(name: string, extra: Partial<CatalogInput> = {}): CatalogInput {
    return { name, type: 'string', required: false, ...extra };
}

function checkClass(className: string, selector: string, inputs: CatalogInput[], extra: Partial<CheckClass> = {}): CheckClass {
    return { library: 'my-lib', className, importPath: 'my-lib', selector, kind: 'component', standalone: true, inputs, outputs: [], valueAccessor: false, ...extra };
}

const view: CheckView = {
    classes: [
        checkClass(
            'ButtonComponent',
            'lib-button',
            [
                input('tone', { type: 'union', values: ['solid', 'outline', 'ghost'] }),
                input('disabled', { type: 'boolean', transform: 'boolean' }),
                input('fullWidth', { type: 'boolean' }),
                input('compact', { type: 'boolean', transform: 'other' }),
                input('density', { type: 'union', values: ['comfortable', 'compact'], transform: 'other' })
            ],
            { importPath: 'my-lib/button' }
        ),
        checkClass('FieldComponent', 'lib-field', [input('hideLabel', { type: 'boolean', transform: 'boolean' })]),
        checkClass('IconComponent', 'lib-icon', [input('name', { required: true })]),
        checkClass('ChipComponent', 'lib-chip', [input('label', { alias: 'chipLabel' })]),
        checkClass('InputDirective', 'input[libInput], textarea[libInput]', [input('size', { type: 'union', values: ['sm', 'md', 'lg'] })], { kind: 'directive' }),
        checkClass('TooltipDirective', '[libTooltip]', [input('libTooltip'), input('tooltipPosition', { type: 'union', values: ['top', 'bottom'] })], {
            kind: 'directive'
        }),
        checkClass('EmailDirective', 'input[type=email]', [input('domain', { required: true })], { kind: 'directive' }),
        checkClass('IfDirective', '[libIf]', [input('libIf', { required: true }), input('libIfMode', { type: 'union', values: ['eager', 'lazy'] })], {
            kind: 'directive'
        })
    ]
};

const check = (template: string) => checkTemplate(template, view);
const rules = (template: string) => check(template).map((finding) => finding.rule);

describe('checkTemplate', () => {
    it('reports a union value that does not exist, with the allowed values', () => {
        expect(check('<lib-button tone="primary" />')).toEqual([expect.objectContaining({ rule: 'unknown-value', severity: 'error', line: 1, column: 13 })]);
        expect(check('<lib-button tone="primary" />')[0].message).toContain('"solid", "outline", "ghost"');
    });

    it('checks a string literal in a binding', () => {
        expect(rules(`<lib-button [tone]="'primary'" />`)).toEqual(['unknown-value']);
    });

    it('accepts a value of the union', () => {
        expect(check(`<lib-button tone="ghost" [tone]="'solid'" />`)).toEqual([]);
    });

    it('ignores interpolation and other expressions', () => {
        expect(check('<lib-button tone="{{ t }}" [disabled]="busy" />')).toEqual([]);
    });

    it('does not check a value against the union when the input has a transform, which may accept more', () => {
        expect(check(`<lib-button density="dense" [density]="'tight'" />`)).toEqual([]);
    });

    it('reports a bare boolean attribute without a transform, with the fix', () => {
        expect(check('<lib-button fullWidth />')[0]).toMatchObject({ rule: 'bare-boolean', fix: '[fullWidth]="true"' });
    });

    it('accepts a bare boolean attribute with booleanAttribute', () => {
        expect(check('<lib-field hideLabel />')).toEqual([]);
    });

    it('accepts a bare boolean attribute when a transform of its own may accept the empty string', () => {
        expect(check('<lib-button compact />')).toEqual([]);
    });

    it('reports a missing required input', () => {
        expect(rules('<lib-icon />')).toEqual(['missing-required']);
        expect(check('<lib-icon />')[0]).toMatchObject({ severity: 'error', line: 1, column: 1 });
    });

    it('takes a required input as set by an attribute, an interpolation, a binding or a two-way binding', () => {
        expect(check('<lib-icon name="add" /><lib-icon name="{{ n }}" /><lib-icon [name]="n" /><lib-icon [(name)]="n" />')).toEqual([]);
    });

    it('accepts a binding by alias and reports one by member name', () => {
        expect(check('<lib-chip [chipLabel]="x" />')).toEqual([]);
        expect(rules('<lib-chip [label]="x" />')).toEqual(['unknown-input']);
    });

    it('keeps an unknown input a hint and says why', () => {
        const [finding] = check('<lib-chip [label]="x" />');

        expect(finding).toMatchObject({ severity: 'hint', line: 1, column: 11 });
        expect(finding.message).toContain('chipLabel');
        expect(finding.message).toContain('imports');
    });

    it('matches selector lists and attribute selectors on native elements', () => {
        expect(rules('<textarea libInput size="huge"></textarea>')).toEqual(['unknown-value']);
    });

    it('counts a bound attribute for matching', () => {
        expect(rules(`<button [libTooltip]="t" tooltipPosition="up"></button>`)).toEqual(['unknown-value']);
    });

    it('ignores a class whose selector matches nothing the author wrote for it', () => {
        expect(check('<input type="email" />')).toEqual([]);
    });

    it('reads the microsyntax of a structural directive, not the attributes of its element', () => {
        expect(check('<div *libIf="x" [title]="t"></div>')).toEqual([]);
        expect(rules('<div *libIf="x; mode: \'later\'"></div>')).toEqual(['unknown-value']);
    });

    it('walks into @if, @for, @switch, @defer, ng-template and ng-container', () => {
        expect(check('@if (a) { @for (x of xs; track x) { <ng-container><ng-template><lib-button tone="nope" /></ng-template></ng-container> } }')).toHaveLength(1);
        expect(check('@switch (a) { @case (1) { <lib-icon /> } } @defer { <lib-icon /> } @placeholder { <lib-icon /> }')).toHaveLength(3);
    });

    it('leaves out what ngNonBindable keeps Angular from compiling', () => {
        expect(check('<pre ngNonBindable><lib-icon /></pre>')).toEqual([]);
    });

    it('reports the position of the line and column, 1-based', () => {
        expect(check('<div>\n    <lib-button tone="nope" />\n</div>')[0]).toMatchObject({ line: 2, column: 17 });
    });

    it('ignores DOM properties and attr/class/style bindings on library elements', () => {
        expect(check('<lib-button [id]="i" [attr.data-x]="1" [class.big]="b" [style.width.px]="2" [class]="c" [style]="s" />')).toEqual([]);
    });

    it('ignores elements of no catalog', () => {
        expect(check('<my-widget foo bar="baz" />')).toEqual([]);
    });

    it('turns a parse error into one hint', () => {
        expect(check('<lib-button')).toEqual([expect.objectContaining({ rule: 'parse-error', severity: 'hint' })]);
    });
});

describe('checkViewFromCatalogs', () => {
    function component(className: string, selector: string, extra: Partial<CatalogComponent> = {}): CatalogComponent {
        return { className, kind: 'component', selector, standalone: true, title: className, inputs: [], outputs: [], examples: [], ...extra };
    }

    function catalog(components: CatalogComponent[]): PrismCatalog {
        return {
            formatVersion: 1,
            generator: { name: '@ng-prism/core', version: '22.10.0' },
            library: { name: 'my-lib' },
            entryPoints: [],
            guides: [],
            rules: [],
            components,
            services: [],
            pipes: [],
            types: []
        };
    }

    it('makes a class of every component and of every part, the part naming the selector of its parent', () => {
        const select = component('SelectComponent', 'lib-select', {
            importPath: 'my-lib/select',
            inputs: [input('placeholder')],
            outputs: [{ name: 'opened' }, { name: 'changed', alias: 'selectionChange' }],
            status: 'beta',
            docTags: { experimental: true },
            parts: [component('OptionComponent', 'lib-option', { partOf: 'lib-select, lib-combobox' })]
        });

        expect(checkViewFromCatalogs([catalog([select])]).classes).toEqual([
            {
                library: 'my-lib',
                className: 'SelectComponent',
                importPath: 'my-lib/select',
                selector: 'lib-select',
                kind: 'component',
                standalone: true,
                inputs: [input('placeholder')],
                outputs: ['opened', 'selectionChange'],
                status: 'beta',
                docTags: { experimental: true },
                valueAccessor: false
            },
            expect.objectContaining({ className: 'OptionComponent', selector: 'lib-option', partOf: 'lib-select' })
        ]);
    });

    it('takes a class as a value accessor when it provides one or may provide one the scan cannot read', () => {
        const classes = checkViewFromCatalogs([
            catalog([
                component('AComponent', 'lib-a', { forms: { valueAccessor: true } }),
                component('BComponent', 'lib-b', { forms: { unreadable: true } }),
                component('CComponent', 'lib-c', { forms: { signalForms: true } }),
                component('DComponent', 'lib-d')
            ])
        ]).classes;

        expect(classes.map((checked) => checked.valueAccessor)).toEqual([true, true, false, false]);
    });

    it('reads a catalog with missing lists without failing', () => {
        const handEdited = { formatVersion: 1, library: { name: 'my-lib' }, components: [{ className: 'XComponent', kind: 'component', selector: 'lib-x' }] };
        const view = checkViewFromCatalogs([handEdited as unknown as PrismCatalog, { formatVersion: 1 } as unknown as PrismCatalog]);

        expect(view.classes).toEqual([expect.objectContaining({ className: 'XComponent', inputs: [], outputs: [] })]);
        expect(checkTemplate('<lib-x [y]="z" />', view)).toEqual([expect.objectContaining({ rule: 'unknown-input' })]);
    });
});
