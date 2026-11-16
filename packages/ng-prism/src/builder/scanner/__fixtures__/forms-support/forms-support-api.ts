import { Component, Directive, forwardRef, inject, Optional, Self } from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR, NgControl } from '@angular/forms';
import { type FormCheckboxControl, type FormValueControl } from '@angular/forms/signals';
import { LibraryAccessorBase } from './library-base.js';

const OTHER_TOKEN = 'other';
const ACCESSOR_PROVIDER = { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ConstProviderComponent), multi: true };
const ACCESSOR_PROVIDERS = [ACCESSOR_PROVIDER];

function accessorProvider(): { provide: typeof NG_VALUE_ACCESSOR; useValue: ControlValueAccessor } {
    return { provide: NG_VALUE_ACCESSOR, useValue: { writeValue() {}, registerOnChange() {}, registerOnTouched() {} } };
}

abstract class AccessorBase implements ControlValueAccessor {
    writeValue(): void {}
    registerOnChange(): void {}
    registerOnTouched(): void {}
}

@Component({
    selector: 'forms-provided-accessor',
    template: '',
    providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ProvidedAccessorComponent), multi: true }]
})
export class ProvidedAccessorComponent {}

@Directive({
    selector: '[formsStringKeyAccessor]',
    // prettier-ignore
    providers: [{ 'provide': NG_VALUE_ACCESSOR, 'useExisting': forwardRef(() => StringKeyAccessorDirective), 'multi': true }]
})
export class StringKeyAccessorDirective {}

@Component({ selector: 'forms-inherited-accessor', template: '' })
export class InheritedAccessorComponent extends AccessorBase {}

@Component({ selector: 'forms-implemented-accessor', template: '' })
export class ImplementedAccessorComponent implements ControlValueAccessor {
    writeValue(): void {}
    registerOnChange(): void {}
    registerOnTouched(): void {}
}

@Component({ selector: 'forms-signal', template: '' })
export class SignalFormsComponent implements FormValueControl<string>, FormCheckboxControl {
    readonly value = undefined as never;
    readonly checked = undefined as never;
}

@Component({
    selector: 'forms-both',
    template: '',
    providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => BothComponent), multi: true }]
})
export class BothComponent implements FormValueControl<string> {
    readonly value = undefined as never;
}

@Component({ selector: 'forms-plain', template: '' })
export class PlainComponent {}

/** Providers that cannot be a value accessor: object literals whose token is another identifier. */
@Component({
    selector: 'forms-unrelated-providers',
    template: '',
    providers: [
        { provide: OTHER_TOKEN, useValue: 2, multi: true },
        { provide: Date, useClass: Date }
    ]
})
export class UnrelatedProvidersComponent {}

@Component({ selector: 'forms-base-providers', template: '', providers: [{ provide: OTHER_TOKEN, useValue: 1 }] })
class ProvidingBase {}

@Component({ selector: 'forms-inherits-providers', template: '' })
export class InheritedProvidersComponent extends ProvidingBase {}

@Component({ selector: 'forms-const-providers', template: '', providers: ACCESSOR_PROVIDERS })
export class ConstProvidersComponent {}

@Component({ selector: 'forms-const-provider', template: '', providers: [ACCESSOR_PROVIDER] })
export class ConstProviderComponent {}

@Component({ selector: 'forms-factory-call', template: '', providers: [accessorProvider()] })
export class FactoryCallComponent {}

@Component({ selector: 'forms-spread-providers', template: '', providers: [...ACCESSOR_PROVIDERS] })
export class SpreadProvidersComponent {}

const providers = ACCESSOR_PROVIDERS;

@Component({ selector: 'forms-shorthand-providers', template: '', providers })
export class ShorthandProvidersComponent {}

@Component({ selector: 'forms-computed-token', template: '', providers: [{ provide: forwardRef(() => NG_VALUE_ACCESSOR), useValue: 1 }] })
export class ComputedTokenComponent {}

@Component({ selector: 'forms-spread-in-provider', template: '', providers: [{ ...ACCESSOR_PROVIDER }] })
export class SpreadInProviderComponent {}

@Directive({ selector: '[formsInner]', providers: [{ provide: NG_VALUE_ACCESSOR, useValue: 1, multi: true }] })
export class InnerAccessorDirective {}

@Component({ selector: 'forms-host-directives', template: '', hostDirectives: [InnerAccessorDirective] })
export class HostDirectivesComponent {}

const COMMON_METADATA = { selector: 'forms-spread-metadata', template: '' };

@Component({ ...COMMON_METADATA })
export class SpreadMetadataComponent {}

/** The self-registering value accessor: no provider, the class sets `ngControl.valueAccessor = this`. */
@Component({ selector: 'forms-injects-ng-control', template: '' })
export class InjectsNgControlComponent {
    private readonly ngControl = inject(NgControl, { self: true, optional: true });
}

/* eslint-disable @angular-eslint/prefer-inject -- the constructor parameter is what this fixture is about */
@Directive()
abstract class NgControlParamBase {
    constructor(@Self() @Optional() protected readonly ngControl: NgControl) {}
}
/* eslint-enable @angular-eslint/prefer-inject */

@Component({ selector: 'forms-inherits-ng-control', template: '' })
export class InheritedNgControlComponent extends NgControlParamBase {}

@Component({ selector: 'forms-library-base', template: '' })
export class LibraryBaseComponent extends LibraryAccessorBase {}

function withValue<T extends abstract new (...args: never[]) => object>(base: T): T {
    return base;
}

// A call is no class declaration the scan could follow.
@Component({ selector: 'forms-mixin', template: '' })
export class MixinComponent extends withValue(PlainComponent) {}
