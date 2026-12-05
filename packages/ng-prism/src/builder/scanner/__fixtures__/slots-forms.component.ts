import { Component, Directive, forwardRef } from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

function Showcase(config: { title: string }): ClassDecorator {
    return () => {};
}

/** A value accessor with two slots. */
@Showcase({ title: 'Slots and forms' })
@Component({
    selector: 'slots-forms',
    template: `<ng-content select="[label]" /><ng-content />`,
    providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SlotsFormsComponent), multi: true }]
})
export class SlotsFormsComponent implements ControlValueAccessor {
    writeValue(): void {}
    registerOnChange(): void {}
    registerOnTouched(): void {}
}

/** A directive has no template, whatever it provides. */
@Showcase({ title: 'Slots and forms directive' })
@Directive({
    selector: 'input[slotsFormsInput]',
    providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SlotsFormsDirective), multi: true }]
})
export class SlotsFormsDirective {}
