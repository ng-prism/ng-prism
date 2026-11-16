/**
 * A building block of Angular that a component may name in its `imports`, with the inputs its directives declare on
 * elements of others. The first input is the one the directive is known by in a template (`ngClass`, `formControl`,
 * `routerLink`); a pipe, a module and a directive without inputs have none of their own.
 */
export interface AngularBuiltin {
    from: string;
    inputs: string[];
}

const COMMON = '@angular/common';
const FORMS = '@angular/forms';
const SIGNAL_FORMS = '@angular/forms/signals';
const ROUTER = '@angular/router';

// The inputs of each directive, as Angular declares them (`ɵɵDirectiveDeclaration`), the one it is known by first.
const NG_CLASS = ['ngClass', 'class'];
const NG_STYLE = ['ngStyle'];
const NG_IF = ['ngIf', 'ngIfThen', 'ngIfElse'];
const NG_FOR_OF = ['ngForOf', 'ngForTrackBy', 'ngForTemplate'];
const NG_SWITCH = ['ngSwitch'];
const NG_SWITCH_CASE = ['ngSwitchCase'];
const NG_PLURAL = ['ngPlural'];
const NG_TEMPLATE_OUTLET = ['ngTemplateOutlet', 'ngTemplateOutletContext', 'ngTemplateOutletInjector'];
const NG_COMPONENT_OUTLET = [
    'ngComponentOutlet',
    'ngComponentOutletInputs',
    'ngComponentOutletInjector',
    'ngComponentOutletEnvironmentInjector',
    'ngComponentOutletContent',
    'ngComponentOutletNgModule',
    'ngComponentOutletNgModuleFactory'
];
const NG_OPTIMIZED_IMAGE = [
    'ngSrc',
    'ngSrcset',
    'sizes',
    'width',
    'height',
    'decoding',
    'loading',
    'priority',
    'loaderParams',
    'disableOptimizedSrcset',
    'fill',
    'placeholder',
    'placeholderConfig',
    'src',
    'srcset'
];

const NG_MODEL = ['ngModel', 'ngModelOptions', 'name', 'disabled'];
const NG_MODEL_GROUP = ['ngModelGroup'];
const NG_FORM = ['ngFormOptions'];
const FORM_CONTROL_DIRECTIVE = ['formControl', 'disabled', 'ngModel'];
const FORM_CONTROL_NAME = ['formControlName', 'disabled', 'ngModel'];
const FORM_GROUP_DIRECTIVE = ['formGroup'];
const FORM_GROUP_NAME = ['formGroupName'];
const FORM_ARRAY_DIRECTIVE = ['formArray'];
const FORM_ARRAY_NAME = ['formArrayName'];
/** What FormsModule and ReactiveFormsModule both bring: the value accessors of native elements, and the validators. */
const FORMS_SHARED = ['compareWith', 'ngValue', 'value', 'name', 'formControlName', 'required', 'minlength', 'maxlength', 'pattern', 'min', 'max', 'email'];

const ROUTER_LINK = [
    'routerLink',
    'queryParams',
    'fragment',
    'queryParamsHandling',
    'state',
    'info',
    'relativeTo',
    'preserveFragment',
    'skipLocationChange',
    'replaceUrl',
    'target',
    'browserUrl'
];
const ROUTER_LINK_ACTIVE = ['routerLinkActive', 'routerLinkActiveOptions', 'ariaCurrentWhenActive'];
const ROUTER_OUTLET = ['routerOutletData', 'name'];

const PIPES = [
    'AsyncPipe',
    'CurrencyPipe',
    'DatePipe',
    'DecimalPipe',
    'I18nPluralPipe',
    'I18nSelectPipe',
    'JsonPipe',
    'KeyValuePipe',
    'LowerCasePipe',
    'PercentPipe',
    'SlicePipe',
    'TitleCasePipe',
    'UpperCasePipe'
];

/**
 * The building blocks of `@angular/common`, `@angular/forms` and `@angular/router` by the name a component imports
 * them by. A name of `imports` found here resolves, and the inputs it brings along are no unknown inputs.
 */
export const ANGULAR_BUILTINS: Record<string, AngularBuiltin> = {
    CommonModule: common(NG_CLASS, NG_COMPONENT_OUTLET, NG_FOR_OF, NG_IF, NG_TEMPLATE_OUTLET, NG_STYLE, NG_SWITCH, NG_SWITCH_CASE, NG_PLURAL),
    NgIf: common(NG_IF),
    NgFor: common(NG_FOR_OF),
    NgForOf: common(NG_FOR_OF),
    NgClass: common(NG_CLASS),
    NgStyle: common(NG_STYLE),
    NgSwitch: common(NG_SWITCH),
    NgSwitchCase: common(NG_SWITCH_CASE),
    NgSwitchDefault: common(),
    NgPlural: common(NG_PLURAL),
    NgPluralCase: common(),
    NgTemplateOutlet: common(NG_TEMPLATE_OUTLET),
    NgComponentOutlet: common(NG_COMPONENT_OUTLET),
    NgOptimizedImage: common(NG_OPTIMIZED_IMAGE),
    ...Object.fromEntries(PIPES.map((pipe) => [pipe, common()])),

    FormsModule: builtin(FORMS, NG_MODEL, NG_MODEL_GROUP, NG_FORM, FORMS_SHARED),
    ReactiveFormsModule: builtin(
        FORMS,
        FORM_CONTROL_DIRECTIVE,
        FORM_GROUP_DIRECTIVE,
        FORM_ARRAY_DIRECTIVE,
        FORM_CONTROL_NAME,
        FORM_GROUP_NAME,
        FORM_ARRAY_NAME,
        FORMS_SHARED
    ),
    NgModel: builtin(FORMS, NG_MODEL),
    NgModelGroup: builtin(FORMS, NG_MODEL_GROUP),
    NgForm: builtin(FORMS, NG_FORM),
    FormControlDirective: builtin(FORMS, FORM_CONTROL_DIRECTIVE),
    FormControlName: builtin(FORMS, FORM_CONTROL_NAME),
    FormGroupDirective: builtin(FORMS, FORM_GROUP_DIRECTIVE),
    FormGroupName: builtin(FORMS, FORM_GROUP_NAME),
    FormArrayDirective: builtin(FORMS, FORM_ARRAY_DIRECTIVE),
    FormArrayName: builtin(FORMS, FORM_ARRAY_NAME),
    // Signal Forms; `Field` is the name `FormField` had before.
    FormField: builtin(SIGNAL_FORMS, ['formField']),
    Field: builtin(SIGNAL_FORMS, ['field']),
    FormRoot: builtin(SIGNAL_FORMS, ['formRoot']),

    RouterModule: builtin(ROUTER, ROUTER_OUTLET, ROUTER_LINK, ROUTER_LINK_ACTIVE),
    RouterLink: builtin(ROUTER, ROUTER_LINK),
    RouterLinkActive: builtin(ROUTER, ROUTER_LINK_ACTIVE),
    RouterOutlet: builtin(ROUTER, ROUTER_OUTLET)
};

/** Every input a building block of Angular declares on elements of others. */
export const BUILTIN_INPUTS: ReadonlySet<string> = new Set(Object.values(ANGULAR_BUILTINS).flatMap(({ inputs }) => inputs));

/** The building block a component imports by `name`, if it is one of Angular's. */
export function angularBuiltin(name: string): AngularBuiltin | undefined {
    return Object.hasOwn(ANGULAR_BUILTINS, name) ? ANGULAR_BUILTINS[name] : undefined;
}

/** The directives of Angular known by the input `name` in a template, such as `NgClass` for `ngClass`; no modules. */
export function builtinDirectivesOf(name: string): { name: string; from: string }[] {
    return Object.entries(ANGULAR_BUILTINS)
        .filter(([builtinName, { inputs }]) => !builtinName.endsWith('Module') && inputs[0] === name)
        .map(([builtinName, { from }]) => ({ name: builtinName, from }));
}

function builtin(from: string, ...inputs: string[][]): AngularBuiltin {
    return { from, inputs: [...new Set(inputs.flat())] };
}

function common(...inputs: string[][]): AngularBuiltin {
    return builtin(COMMON, ...inputs);
}
