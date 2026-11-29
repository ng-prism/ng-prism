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
        }),
        // Signal Forms custom controls: a FormValueControl with a required value, a FormCheckboxControl with a required checked.
        checkClass('ControlComponent', 'lib-control', [
            input('value', { required: true, model: true }),
            input('disabled', { type: 'boolean', required: true }),
            input('label', { required: true })
        ]),
        checkClass('CheckComponent', 'lib-check', [input('checked', { type: 'boolean', required: true, model: true })]),
        checkClass('SelectComponent', 'lib-select', [input('placeholder')], { valueAccessor: true }),
        checkClass('OptionComponent', 'lib-option', [input('value')], { partOf: 'lib-select' }),
        checkClass('OptgroupComponent', 'lib-optgroup', [input('label')], { partOf: 'lib-select' }),
        checkClass('FileInputComponent', 'lib-file-input', [input('accept')]),
        checkClass('LegacyButtonComponent', 'lib-legacy-button', [input('tone', { docTags: { deprecated: 'Use variant instead.' } }), input('variant')], {
            docTags: { deprecated: 'Use lib-button instead.' }
        }),
        checkClass('OldBadgeComponent', 'lib-old-badge', [], { status: 'deprecated' }),
        checkClass('ChartComponent', 'lib-chart', [], { docTags: { experimental: true } })
    ]
};

const check = (template: string, options?: { imports?: string[] }) => checkTemplate(template, view, options);
const rules = (template: string, options?: { imports?: string[] }) => check(template, options).map((finding) => finding.rule);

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

    it('takes value and the state inputs as set by [formField], as Angular does for a Signal Forms control', () => {
        expect(check('<lib-control [formField]="form.name" label="Name" />').map((finding) => finding.rule)).not.toContain('missing-required');
        expect(check('<lib-control [field]="form.name" label="Name" />').map((finding) => finding.rule)).not.toContain('missing-required');
    });

    it('takes checked as set by [formField]', () => {
        expect(check('<lib-check [formField]="form.agree" />').map((finding) => finding.rule)).not.toContain('missing-required');
    });

    it('still reports a required input that [formField] does not set', () => {
        expect(check('<lib-control [formField]="form.name" />').filter((finding) => finding.rule === 'missing-required')).toEqual([
            expect.objectContaining({ severity: 'error', message: expect.stringContaining('label') })
        ]);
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

describe('checkTemplate with the imports of the component', () => {
    it('reports an unknown input as an error when every import resolves', () => {
        expect(check('<lib-button [size]="s" />', { imports: ['ButtonComponent'] })[0]).toMatchObject({ rule: 'unknown-input', severity: 'error' });
    });

    it('lets ReactiveFormsModule own formControl on a library element', () => {
        expect(check('<lib-select [formControl]="c" />', { imports: ['SelectComponent', 'ReactiveFormsModule'] })).toEqual([]);
    });

    it('takes a pipe of a catalog in the imports as known, since it brings no directive', () => {
        const withPipe: CheckView = { ...view, pipes: ['TimeAgoPipe'] };

        expect(checkTemplate('<lib-button [size]="s" />', withPipe, { imports: ['ButtonComponent', 'TimeAgoPipe'] })[0]).toMatchObject({
            rule: 'unknown-input',
            severity: 'error'
        });
        expect(checkTemplate('<lib-button />', withPipe, { imports: ['TimeAgoPipe'] })[0]).toMatchObject({ rule: 'missing-import', severity: 'error' });
    });

    it('keeps an unknown input a hint when an import does not resolve, and names the import', () => {
        const [finding] = check('<lib-button [size]="s" />', { imports: ['ButtonComponent', 'SharedModule'] });

        expect(finding.severity).toBe('hint');
        expect(finding.message).toContain('SharedModule');
    });

    it('reports a missing import with the import line', () => {
        expect(check('<lib-button />', { imports: [] })[0]).toMatchObject({
            rule: 'missing-import',
            severity: 'error',
            fix: "import { ButtonComponent } from 'my-lib/button';"
        });
    });

    it('says nothing about imports when none are given', () => {
        expect(rules('<lib-button />')).toEqual([]);
    });

    it('reports a missing import once per class', () => {
        expect(rules('<lib-button /><div><lib-button tone="solid" /></div>', { imports: [] })).toEqual(['missing-import']);
    });

    it('keeps a missing import a hint when an import does not resolve, and names the import', () => {
        const [finding] = check('<lib-button />', { imports: ['SharedModule'] });

        expect(finding).toMatchObject({ rule: 'missing-import', severity: 'hint' });
        expect(finding.message).toContain('SharedModule');
    });

    it('gives no import line for a class without an import path', () => {
        const classes = [checkClass('HiddenComponent', 'lib-hidden', [], { importPath: undefined })];

        const findings = checkTemplate('<lib-hidden />', { classes }, { imports: [] });

        expect(findings).toEqual([expect.objectContaining({ rule: 'missing-import', severity: 'error' })]);
        expect(findings[0]).not.toHaveProperty('fix');
    });

    it('takes an imported class as proof that it applies', () => {
        expect(check('<textarea libInput size="huge"></textarea>', { imports: ['InputDirective'] })[0]).toMatchObject({ rule: 'unknown-value', severity: 'error' });
    });

    it('leaves out a class that only attributes match and the resolvable imports do not name', () => {
        expect(check('<textarea libInput size="huge"></textarea>', { imports: [] })).toEqual([]);
        expect(check('<lib-button libTooltip="Hi" tooltipPosition="up" />', { imports: ['ButtonComponent'] })).toEqual([]);
    });

    it('names the Angular built-in that declares an input the imports lack', () => {
        expect(check('<lib-button [ngClass]="c" />', { imports: ['ButtonComponent'] })).toEqual([
            expect.objectContaining({ rule: 'unknown-input', severity: 'error', message: expect.stringContaining('NgClass') })
        ]);
        expect(check('<lib-button [ngClass]="c" />', { imports: ['ButtonComponent', 'NgClass'] })).toEqual([]);
        expect(check('<lib-button [ngClass]="c" />', { imports: ['ButtonComponent', 'CommonModule'] })).toEqual([]);
    });

    it('lets FormField of Signal Forms own [formField], and Field [field]', () => {
        expect(check('<lib-control [formField]="f.name" label="Name" />', { imports: ['ControlComponent', 'FormField'] })).toEqual([]);
        expect(check('<lib-control [field]="f.name" label="Name" />', { imports: ['ControlComponent', 'Field'] })).toEqual([]);
    });

    it('knows the inputs of an imported class whose selector names nothing the author wrote', () => {
        const classes = [
            checkClass('MailDirective', 'input[libMail]', [], { kind: 'directive' }),
            checkClass('EmailDirective', 'input[type=email]', [input('domain')], { kind: 'directive' })
        ];

        expect(checkTemplate('<input type="email" libMail [domain]="d" />', { classes }, { imports: ['MailDirective', 'EmailDirective'] })).toEqual([]);
    });

    describe('on a class with host directives', () => {
        // As the scan writes `hostDirectives: [{ directive: Popover, inputs: ['content: libMenuTriggerFor'] }]`: the class is
        // `forms.unreadable`, since a host directive may provide a value accessor, and lists the inputs of its host
        // directives after its own, with `inputsIncomplete` only for what the scan could not read of them.
        const trigger = {
            className: 'MenuTriggerDirective',
            kind: 'directive',
            selector: '[libMenuTriggerFor]',
            standalone: true,
            title: 'Menu Trigger',
            methods: [],
            forms: { unreadable: true },
            outputs: [],
            examples: [],
            inputs: [
                input('closeOnSelect', { type: 'boolean', transform: 'boolean' }),
                input('content', { alias: 'libMenuTriggerFor', hostDirective: 'PopoverDirective' })
            ]
        };
        const triggerView = (extra: object = {}) =>
            checkViewFromCatalogs([{ formatVersion: 1, library: { name: 'my-lib' }, components: [{ ...trigger, ...extra }] } as unknown as PrismCatalog]);
        const imports = ['MenuTriggerDirective'];

        it('takes the input of a host directive as an input of the class', () => {
            expect(checkTemplate('<button [libMenuTriggerFor]="menu" [closeOnSelect]="false"></button>', triggerView(), { imports })).toEqual([]);
        });

        it('reports an input that nothing declares as an error once the scan has read the host directives', () => {
            expect(checkTemplate('<button [libMenuTriggerFor]="menu" [closeOnSlect]="false"></button>', triggerView(), { imports })).toEqual([
                expect.objectContaining({ rule: 'unknown-input', severity: 'error', message: expect.stringContaining('MenuTriggerDirective has no input closeOnSlect') })
            ]);
        });

        it('keeps it a hint when the scan could not read the host directives in full', () => {
            const findings = checkTemplate('<button [libMenuTriggerFor]="menu" [closeOnSlect]="false"></button>', triggerView({ inputsIncomplete: true }), { imports });

            expect(findings).toEqual([expect.objectContaining({ rule: 'unknown-input', severity: 'hint' })]);
            expect(findings[0].message).toContain('host directives');
        });

        it('still takes the class for a value accessor, which a host directive may provide, but not for one with inputs the catalog does not list', () => {
            const [checked] = triggerView().classes;

            expect(checked.valueAccessor).toBe(true);
            expect(checked).not.toHaveProperty('inputsIncomplete');
        });
    });

    it('keeps an unknown input a hint on a class that may declare inputs in its decorator metadata', () => {
        const classes = [
            checkClass('PanelComponent', 'lib-panel', [], { inputsIncomplete: true }),
            checkClass('SizeDirective', '[libSize]', [input('libSize'), input('libSizeUnit', { required: true })], { kind: 'directive' })
        ];

        expect(checkTemplate('<lib-panel [heading]="h" />', { classes }, { imports: ['PanelComponent'] })).toEqual([
            expect.objectContaining({
                rule: 'unknown-input',
                severity: 'hint',
                message: expect.stringContaining(
                    'PanelComponent may declare inputs the catalog does not list: in its decorator metadata, on a setter, in a base class without source'
                )
            })
        ]);
        // Nor does a binding it may declare prove another class.
        expect(checkTemplate('<lib-panel [libSize]="s" />', { classes }, { imports: ['PanelComponent'] })).toEqual([]);
    });

    it('takes the mark from the catalog', () => {
        const panel = {
            className: 'PanelComponent',
            kind: 'component',
            selector: 'lib-panel',
            standalone: true,
            title: 'Panel',
            inputs: [],
            outputs: [],
            methods: [],
            examples: []
        };
        const view = checkViewFromCatalogs([
            {
                formatVersion: 1,
                library: { name: 'my-lib' },
                components: [
                    { ...panel, inputsIncomplete: true },
                    { ...panel, className: 'BoxComponent', selector: 'lib-box' }
                ]
            } as unknown as PrismCatalog
        ]);

        expect(view.classes.map((checked) => checked.inputsIncomplete)).toEqual([true, undefined]);
    });

    describe('on inputs declared on a setter', () => {
        // As the scan writes `@Input() set disabled(…)` next to `@Input() label`, and `@Input() set value(…)` next to
        // `@Output() valueChange`: no entry for the setter in `inputs`, and the mark set.
        const entry = { kind: 'component', standalone: true, methods: [], inputsIncomplete: true, examples: [] };
        const setterView = checkViewFromCatalogs([
            {
                formatVersion: 1,
                library: { name: 'my-lib' },
                components: [
                    { ...entry, className: 'ButtonComponent', selector: 'lib-button', title: 'Button', inputs: [input('label')], outputs: [] },
                    { ...entry, className: 'RatingComponent', selector: 'lib-rating', title: 'Rating', inputs: [], outputs: [{ name: 'valueChange' }] }
                ]
            } as unknown as PrismCatalog
        ]);

        it('reports an input on a setter as a hint at most, with resolvable imports too', () => {
            const findings = checkTemplate('<lib-button [disabled]="busy" label="Save" />', setterView, { imports: ['ButtonComponent'] });

            expect(findings).toEqual([expect.objectContaining({ rule: 'unknown-input', severity: 'hint' })]);
            expect(findings[0].message).toContain('ButtonComponent may declare inputs the catalog does not list');
        });

        it('accepts a forms binding on a value model whose input is a setter', () => {
            const imports = ['RatingComponent', 'ReactiveFormsModule', 'FormsModule'];

            expect(checkTemplate('<lib-rating formControlName="stars" />', setterView, { imports })).toEqual([]);
            expect(checkTemplate('<lib-rating [(ngModel)]="v" />', setterView, { imports })).toEqual([]);
        });
    });

    it('reports neither a missing import nor a forms binding for a class that is not standalone', () => {
        const classes = [checkClass('LegacyFieldComponent', 'lib-legacy-field', [], { standalone: false })];

        expect(checkTemplate('<lib-legacy-field formControlName="name" />', { classes }, { imports: ['ReactiveFormsModule'] })).toEqual([]);
        expect(checkTemplate('<lib-legacy-field formControlName="name" />', { classes })).toEqual([]);
    });
});

describe('checkTemplate on forms bindings', () => {
    it('reports formControlName on a library element that is no value accessor', () => {
        expect(check('<lib-file-input formControlName="cv" />', { imports: ['FileInputComponent', 'ReactiveFormsModule'] })[0]).toMatchObject({
            rule: 'forms-binding',
            severity: 'error'
        });
    });

    it('accepts formControlName on a native input with a library directive', () => {
        expect(check('<input libInput formControlName="mail" />', { imports: ['InputDirective', 'ReactiveFormsModule'] })).toEqual([]);
    });

    it('reports [formControl], ngModel and [(ngModel)] too, as a hint without resolvable imports', () => {
        expect(rules('<lib-file-input [(ngModel)]="cv" />', { imports: ['FileInputComponent', 'FormsModule'] })).toEqual(['forms-binding']);
        expect(rules('<lib-file-input ngModel name="cv" />', { imports: ['FileInputComponent', 'FormsModule'] })).toEqual(['forms-binding']);
        expect(check('<lib-file-input [formControl]="cv" />').filter((finding) => finding.rule === 'forms-binding')).toEqual([
            expect.objectContaining({ severity: 'hint' })
        ]);
        expect(
            check('<lib-file-input [formControl]="cv" />', { imports: ['FileInputComponent', 'SharedModule'] }).filter((finding) => finding.rule === 'forms-binding')
        ).toEqual([expect.objectContaining({ severity: 'hint' })]);
    });

    it('accepts a value accessor that another library directive on the element provides', () => {
        const classes = [...view.classes, checkClass('FileInputCvaDirective', 'lib-file-input[formControlName]', [], { kind: 'directive', valueAccessor: true })];

        expect(
            checkTemplate('<lib-file-input formControlName="cv" />', { classes }, { imports: ['FileInputComponent', 'FileInputCvaDirective', 'ReactiveFormsModule'] })
        ).toEqual([]);
        expect(checkTemplate('<lib-file-input formControlName="cv" />', { classes })).toEqual([]);
    });

    it('reports nothing while the imports bring no forms directive for the attribute, which leaves it inert', () => {
        const fileInput = (attribute: string, imports: string[]) => check(`<lib-file-input ${attribute} />`, { imports });

        expect(fileInput('formControlName="x"', ['FileInputComponent'])).toEqual([]);
        expect(fileInput('formControlName="x"', ['FileInputComponent', 'FormsModule'])).toEqual([]);
        expect(fileInput('formControlName="x"', ['FileInputComponent', 'NgModel'])).toEqual([]);
        expect(fileInput('ngModel', ['FileInputComponent', 'ReactiveFormsModule'])).toEqual([]);
        expect(fileInput('ngModel', ['FileInputComponent'])).toEqual([]);
    });

    it('takes the directive of the attribute in the imports as well as its module', () => {
        const severities = (attribute: string, imports: string[]) =>
            check(`<lib-file-input ${attribute} />`, { imports }).map((finding) => `${finding.severity} ${finding.rule}`);

        expect(severities('formControlName="x"', ['FileInputComponent', 'FormControlName'])).toEqual(['error forms-binding']);
        expect(severities('[formControl]="c"', ['FileInputComponent', 'FormControlDirective'])).toEqual(['error forms-binding']);
        expect(severities('[(ngModel)]="v"', ['FileInputComponent', 'NgModel'])).toEqual(['error forms-binding']);
    });

    it('leaves ngModel next to formControl or formControlName to the reactive directive, as NgModel does', () => {
        const findings = check('<lib-file-input [formControl]="c" [(ngModel)]="v" />', { imports: ['FileInputComponent', 'ReactiveFormsModule', 'FormsModule'] });

        expect(findings).toEqual([expect.objectContaining({ rule: 'forms-binding', message: expect.stringContaining('gets formControl,') })]);
        expect(check('<lib-file-input formControlName="x" ngModel />').map((finding) => finding.message)).toEqual([expect.stringContaining('gets formControlName,')]);
    });

    it('says nothing about a component that declares the forms attribute as an input of its own', () => {
        const classes = [checkClass('OwnControlComponent', 'lib-own-control', [input('formControl'), input('formControlName'), input('ngModel')])];
        const own = (attribute: string, imports?: string[]) => checkTemplate(`<lib-own-control ${attribute} />`, { classes }, { imports });

        expect(own('[formControl]="c"', ['OwnControlComponent'])).toEqual([]);
        expect(own('formControlName="x"', ['OwnControlComponent', 'ReactiveFormsModule'])).toEqual([]);
        expect(own('[ngModel]="v"', ['OwnControlComponent', 'FormsModule'])).toEqual([]);
        expect(own('[ngModel]="v"')).toEqual([]);
    });

    it('accepts a class that may declare a value model in its decorator metadata', () => {
        const classes = [checkClass('RatingComponent', 'lib-rating', [], { inputsIncomplete: true, outputs: ['valueChange'] })];

        expect(checkTemplate('<lib-rating formControlName="stars" />', { classes }, { imports: ['RatingComponent', 'ReactiveFormsModule'] })).toEqual([]);
        expect(checkTemplate('<lib-rating [(ngModel)]="v" />', { classes }, { imports: ['RatingComponent', 'FormsModule'] })).toEqual([]);
    });

    it('accepts a value or checked model, which Angular binds a form control to without a value accessor', () => {
        const classes = [
            checkClass('RatingComponent', 'lib-rating', [input('value', { model: true })], { outputs: ['valueChange'] }),
            checkClass('SwitchComponent', 'lib-switch', [input('on', { alias: 'checked' })], { outputs: ['checkedChange'] }),
            checkClass('ValueOnlyComponent', 'lib-value-only', [input('value')])
        ];
        const imports = ['RatingComponent', 'SwitchComponent', 'ValueOnlyComponent', 'ReactiveFormsModule', 'FormsModule'];

        expect(checkTemplate('<lib-rating formControlName="stars" /><lib-switch [(ngModel)]="on" />', { classes }, { imports })).toEqual([]);
        expect(checkTemplate('<lib-value-only [formControl]="c" />', { classes }, { imports }).map((finding) => finding.rule)).toEqual(['forms-binding']);
    });

    it('accepts ngDefaultControl, which puts the default value accessor on the element', () => {
        expect(check('<lib-file-input formControlName="cv" ngDefaultControl />', { imports: ['FileInputComponent', 'ReactiveFormsModule'] })).toEqual([]);
    });

    it('says nothing about an element of the app that a library directive sits on', () => {
        expect(check('<app-upload formControlName="cv" libTooltip="Hi"></app-upload>', { imports: ['TooltipDirective', 'ReactiveFormsModule'] })).toEqual([]);
    });
});

describe('checkTemplate on status and parts', () => {
    it('warns about a deprecated class and a deprecated input', () => {
        expect(check('<lib-legacy-button [tone]="t" />')).toEqual([
            expect.objectContaining({ rule: 'deprecated', severity: 'warning', column: 1, message: expect.stringContaining('Use lib-button instead.') }),
            expect.objectContaining({ rule: 'deprecated', severity: 'warning', column: 20, message: expect.stringContaining('Use variant instead.') })
        ]);
        expect(check('<lib-old-badge />')).toEqual([expect.objectContaining({ rule: 'deprecated', severity: 'warning' })]);
    });

    it('keeps a deprecated class a hint while only attributes match it', () => {
        const classes = [checkClass('OldDirective', '[libOld]', [], { kind: 'directive', docTags: { deprecated: true } })];

        expect(checkTemplate('<div libOld></div>', { classes })).toEqual([expect.objectContaining({ rule: 'deprecated', severity: 'hint' })]);
        expect(checkTemplate('<div libOld></div>', { classes }, { imports: ['OldDirective'] })).toEqual([
            expect.objectContaining({ rule: 'deprecated', severity: 'warning' })
        ]);
    });

    it('hints at an experimental class', () => {
        expect(check('<lib-chart />')).toEqual([expect.objectContaining({ rule: 'experimental', severity: 'hint' })]);
    });

    it('hints at a part inside a foreign element, but not at one without a surrounding element', () => {
        expect(rules('<lib-card><lib-option value="a" /></lib-card>')).toEqual(['part-outside-parent']);
        expect(check('<lib-option value="a" />')).toEqual([]);
        expect(check('<lib-select>@if (x) { <div><lib-option value="a" /></div> }</lib-select>')).toEqual([]);
    });

    it('finds the parent across ng-template, ng-container and blocks, and takes no element of Angular as foreign', () => {
        expect(check('<ng-container><lib-option value="a" /></ng-container>')).toEqual([]);
        expect(check('<lib-select><ng-template #t><ng-container><lib-option value="a" /></ng-container></ng-template></lib-select>')).toEqual([]);
        expect(check('<lib-select><div *ngIf="x">@for (o of os; track o) { <lib-option [value]="o" /> }</div></lib-select>')).toEqual([]);
    });

    it('takes another part of the same parent as a place a part may be in', () => {
        expect(check('<lib-optgroup label="A"><lib-option value="a" /></lib-optgroup>')).toEqual([]);
        expect(check('<div><lib-optgroup label="A"><lib-option value="a" /></lib-optgroup></div>')).toEqual([
            expect.objectContaining({ rule: 'part-outside-parent', column: 6 })
        ]);
    });
});

describe('checkTemplate on a part in an ng-template', () => {
    // A menu, as sg-ui writes it: the panel is a part of the trigger, rendered by the trigger from the ng-template.
    const classes = [
        checkClass('MenuTriggerDirective', '[libMenuTriggerFor]', [input('libMenuTriggerFor')], { kind: 'directive' }),
        checkClass('MenuComponent', 'lib-menu', [], { partOf: '[libMenuTriggerFor]' }),
        checkClass('OptionComponent', 'lib-option', [], { partOf: 'lib-select' })
    ];
    const checkIn = (template: string) => checkTemplate(template, { classes });
    const codes = (template: string) => checkIn(template).map((finding) => finding.rule);

    it('leaves a part inside an explicit ng-template alone: the template is rendered elsewhere, often in the parent itself', () => {
        expect(checkIn('<div><button [libMenuTriggerFor]="m"></button><ng-template #m><div><lib-menu></lib-menu></div></ng-template></div>')).toEqual([]);
    });

    it('leaves it alone however deep the part is in the ng-template, also in a block and in a template of a * directive', () => {
        expect(checkIn('<div><ng-template #m><section>@if (open) { <p><lib-menu></lib-menu></p> }</section></ng-template></div>')).toEqual([]);
        expect(checkIn('<div><ng-template #m><section><lib-menu *ngIf="open"></lib-menu></section></ng-template></div>')).toEqual([]);
        expect(checkIn('<div><ng-template #m><ng-template #n><span><lib-menu></lib-menu></span></ng-template></ng-template></div>')).toEqual([]);
    });

    it('still reports a part outside its parent in the template of a * directive', () => {
        expect(codes('<div><lib-option *ngIf="x"></lib-option></div>')).toContain('part-outside-parent');
    });

    it('still reports a part outside its parent beside an ng-template, and in an element that holds one', () => {
        expect(codes('<div><ng-template #m></ng-template><lib-menu></lib-menu></div>')).toEqual(['part-outside-parent']);
        expect(codes('<div><ng-template #m><lib-menu></lib-menu></ng-template><lib-option></lib-option></div>')).toEqual(['part-outside-parent']);
    });
});

describe('checkTemplate with classes of several libraries', () => {
    const classes = [
        checkClass('AButtonComponent', 'lib-button', [input('tone', { type: 'union', values: ['solid'] })], { library: 'lib-a', importPath: 'lib-a' }),
        checkClass('BButtonComponent', 'lib-button', [input('tone', { type: 'union', values: ['primary'] })], { library: 'lib-b', importPath: 'lib-b' }),
        checkClass('TipDirective', '[libTip]', [input('libTip')], { library: 'lib-c', importPath: 'lib-c', kind: 'directive' })
    ];
    const checkIn = (template: string, imports?: string[]) => checkTemplate(template, { classes }, { imports });
    const severities = (template: string, imports?: string[]) => checkIn(template, imports).map((finding) => `${finding.severity} ${finding.rule}`);

    it('keeps the findings a hint while the imports do not tell which library the element is from', () => {
        const findings = checkIn('<lib-button tone="primary" />');

        expect(findings).toEqual([
            expect.objectContaining({ rule: 'unknown-value', severity: 'hint', message: expect.stringContaining('several libraries define lib-button') })
        ]);
        expect(severities('<lib-button tone="primary" />', ['AButtonComponent', 'BButtonComponent'])).toEqual(['hint unknown-value']);
        expect(severities('<lib-button />', [])).toEqual(['hint missing-import', 'hint missing-import']);
    });

    it('checks only the class the imports name', () => {
        expect(checkIn('<lib-button tone="primary" />', ['BButtonComponent'])).toEqual([]);
        expect(severities('<lib-button tone="primary" />', ['AButtonComponent'])).toEqual(['error unknown-value']);
    });

    it('treats two components of one library for the same element alike, which Angular never applies together', () => {
        const twins = [
            checkClass('XComponent', 'lib-x', [input('tone', { type: 'union', values: ['solid'] })]),
            checkClass('LegacyXComponent', 'lib-x', [input('label', { required: true })])
        ];

        expect(checkTemplate('<lib-x tone="solid" />', { classes: twins }, { imports: ['XComponent'] })).toEqual([]);
        expect(checkTemplate('<lib-x tone="solid" />', { classes: twins })).toEqual([
            expect.objectContaining({ rule: 'missing-required', severity: 'hint', message: expect.stringContaining('several components define lib-x') })
        ]);
    });

    it('takes no import as proof whose class name several catalogs share', () => {
        const shared = [
            checkClass('HintDirective', '[libHint]', [input('libHintText', { required: true })], { kind: 'directive', library: 'lib-a' }),
            checkClass('HintDirective', '[bHint]', [], { kind: 'directive', library: 'lib-b' })
        ];

        expect(checkTemplate('<div libHint></div>', { classes: shared }, { imports: ['HintDirective'] })).toEqual([
            expect.objectContaining({ rule: 'missing-required', severity: 'hint', message: expect.stringContaining('several catalogs have a class HintDirective') })
        ]);
    });

    it('takes classes of other libraries that match through other names as no ambiguity', () => {
        expect(severities('<lib-button tone="x" [libTip]="t" />', ['AButtonComponent', 'BButtonComponent', 'TipDirective'])).toEqual([
            'hint unknown-value',
            'hint unknown-value'
        ]);
        expect(checkTemplate('<lib-button tone="x" [libTip]="t" />', { classes: [classes[0], classes[2]] })).toEqual([
            expect.objectContaining({ rule: 'unknown-value', severity: 'error' })
        ]);
    });
});

describe('checkTemplate on what proves that a class applies', () => {
    it('does not take the custom element in the selector of a directive as proof', () => {
        const classes = [
            checkClass('XComponent', 'lib-x', []),
            checkClass('DenseDirective', 'lib-x[dense]', [input('denseLevel', { required: true })], { kind: 'directive' })
        ];

        expect(checkTemplate('<lib-x dense />', { classes }).map((finding) => `${finding.severity} ${finding.rule}`)).toEqual(['hint missing-required']);
        expect(checkTemplate('<lib-x dense />', { classes }, { imports: ['XComponent'] })).toEqual([]);
        expect(checkTemplate('<lib-x dense />', { classes }, { imports: ['XComponent', 'DenseDirective'] })[0].severity).toBe('error');
    });

    it('does not take a binding that an Angular built-in declares as proof', () => {
        const classes = [checkClass('LinkDirective', 'a[routerLink]', [input('linkTone', { type: 'union', values: ['plain'] })], { kind: 'directive' })];
        const severities = (imports?: string[]) =>
            checkTemplate('<a [routerLink]="r" linkTone="loud"></a>', { classes }, { imports }).map((finding) => `${finding.severity} ${finding.rule}`);

        expect(severities()).toEqual(['hint unknown-input', 'hint unknown-value']);
        expect(severities(['RouterLink'])).toEqual([]);
        expect(severities(['RouterLink', 'LinkDirective'])).toEqual(['error unknown-value']);
    });

    it('does not take a binding as proof that another class of the element has as an input', () => {
        const classes = [
            checkClass('XComponent', 'lib-x', [input('libSize')]),
            checkClass('SizeDirective', '[libSize]', [input('libSizeUnit', { required: true })], { kind: 'directive' })
        ];

        expect(checkTemplate('<lib-x [libSize]="s" />', { classes }).map((finding) => `${finding.severity} ${finding.rule}`)).toEqual(['hint missing-required']);
        expect(checkTemplate('<lib-x [libSize]="s" />', { classes }, { imports: ['XComponent'] })).toEqual([]);
    });

    it('does not take a binding as proof on an element whose class may have inputs the catalog does not list', () => {
        const classes = [
            checkClass('YComponent', 'lib-y', [], { inputsIncomplete: true, valueAccessor: true }),
            checkClass('SizeDirective', '[libSize]', [input('libSize'), input('libSizeUnit', { required: true })], { kind: 'directive' })
        ];

        expect(checkTemplate('<lib-y [libSize]="s" />', { classes }).map((finding) => `${finding.severity} ${finding.rule}`)).toEqual(['hint missing-required']);
        expect(checkTemplate('<lib-y [libSize]="s" />', { classes }, { imports: ['YComponent'] })).toEqual([]);
    });
});

describe('checkTemplate on a class matched by attributes only', () => {
    const classes = [
        checkClass('SizeDirective', '[size]', [input('size', { type: 'union', values: ['sm', 'md', 'lg'] })], { kind: 'directive' }),
        checkClass('XComponent', 'lib-x', [input('size', { type: 'union', values: ['sm', 'md', 'lg'] })]),
        checkClass('LibSizeDirective', '[libSize]', [input('libSize', { type: 'union', values: ['sm', 'md', 'lg'] })], { kind: 'directive' }),
        checkClass('LoadingDirective', '[loading]', [input('loading', { type: 'boolean' })], { kind: 'directive' }),
        checkClass('HintDirective', '[libHint]', [input('libHintText', { required: true })], { kind: 'directive' }),
        checkClass('FlagDirective', '[libFlag]', [input('libFlag', { type: 'boolean' })], { kind: 'directive' }),
        checkClass('TipDirective', '[libTip][title]', [input('tipPlacement', { type: 'union', values: ['top', 'bottom'] })], { kind: 'directive' }),
        checkClass('TemplateDirective', 'ng-template', [input('mode', { required: true })], { kind: 'directive' })
    ];
    const checkIn = (template: string) => checkTemplate(template, { classes });
    const severities = (template: string) => checkIn(template).map((finding) => `${finding.severity} ${finding.rule}`);

    it('keeps the input findings a hint, and says why', () => {
        const [finding] = checkIn('<div size="huge"></div>');

        expect(finding).toMatchObject({ rule: 'unknown-value', severity: 'hint' });
        expect(finding.message).toContain('matched by attributes only; pass the component');
        expect(severities('<app-card loading></app-card>')).toEqual(['hint bare-boolean']);
        expect(severities('<div libHint></div>')).toEqual(['hint missing-required']);
        expect(check('<textarea libInput size="huge"></textarea>')[0].severity).toBe('hint');
    });

    it('reports an error for the class whose custom element the element is', () => {
        expect(severities('<lib-x size="huge"></lib-x>')).toContain('error unknown-value');
    });

    it('reports an error for a class that a binding no DOM property explains matches', () => {
        expect(severities(`<div [libSize]="'huge'"></div>`)).toEqual(['error unknown-value']);
        expect(check(`<button [libTooltip]="t" tooltipPosition="up"></button>`)[0].severity).toBe('error');
        expect(check(`<div *libIf="x; mode: 'later'"></div>`)[0].severity).toBe('error');
    });

    it('does not take a binding to a DOM property as proof', () => {
        expect(severities(`<input [size]="'huge'" />`)).toEqual([]);
        expect(severities('<div libTip [title]="t" tipPlacement="up"></div>')).toEqual(['hint unknown-value']);
    });

    it('does not take an element of Angular as a custom element', () => {
        expect(checkIn('<div *ngIf="a"></div><ng-template #t></ng-template><ng-container *ngTemplateOutlet="t"></ng-container>')).toEqual([]);
    });

    it('writes the fix of a bare boolean in a structural directive as microsyntax', () => {
        expect(checkIn('<div *libFlag></div>')[0]).toMatchObject({ rule: 'bare-boolean', fix: '*libFlag="true"' });
    });
});

describe('checkViewFromCatalogs', () => {
    function component(className: string, selector: string, extra: Partial<CatalogComponent> = {}): CatalogComponent {
        return { className, kind: 'component', selector, standalone: true, title: className, inputs: [], outputs: [], methods: [], examples: [], ...extra };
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

    it('lists the class names of the pipes', () => {
        const pipe = { className: 'TimeAgoPipe', title: 'Time Ago', pipeName: 'timeAgo', pure: true };

        expect(checkViewFromCatalogs([{ ...catalog([]), pipes: [pipe] } as unknown as PrismCatalog]).pipes).toEqual(['TimeAgoPipe']);
    });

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

    it('takes a class whose API the scan could not read as one that may have any input and a value accessor', () => {
        const picker = component('PickerComponent', 'lib-picker', { inputs: [input('label')], methods: undefined });
        const view = checkViewFromCatalogs([catalog([picker])]);

        expect(view.classes).toEqual([expect.objectContaining({ className: 'PickerComponent', valueAccessor: true, inputsIncomplete: true })]);
        expect(checkTemplate('<lib-picker formControlName="x" />', view, { imports: ['PickerComponent', 'ReactiveFormsModule'] })).toEqual([]);
        expect(checkTemplate('<lib-picker [extra]="x" />', view, { imports: ['PickerComponent'] })).toEqual([
            expect.objectContaining({ rule: 'unknown-input', severity: 'hint' })
        ]);
    });

    it('reads a catalog with missing lists without failing', () => {
        const handEdited = { formatVersion: 1, library: { name: 'my-lib' }, components: [{ className: 'XComponent', kind: 'component', selector: 'lib-x' }] };
        const view = checkViewFromCatalogs([handEdited as unknown as PrismCatalog, { formatVersion: 1 } as unknown as PrismCatalog]);

        expect(view.classes).toEqual([expect.objectContaining({ className: 'XComponent', inputs: [], outputs: [] })]);
        expect(checkTemplate('<lib-x [y]="z" />', view)).toEqual([expect.objectContaining({ rule: 'unknown-input' })]);
    });
});
