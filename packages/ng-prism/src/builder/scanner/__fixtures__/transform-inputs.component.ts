/* eslint-disable @angular-eslint/no-input-rename -- a transform next to an alias, or an alias alone, is what this fixture is about */
import { booleanAttribute, Component, Input, input, numberAttribute } from '@angular/core';

function toSize(value: string): number {
    return value.length;
}

@Component({ selector: 'transform-inputs', standalone: true, template: '' })
export class TransformInputsComponent {
    readonly open = input(false, { transform: booleanAttribute });
    readonly count = input.required({ transform: numberAttribute });
    @Input({ transform: booleanAttribute }) legacy = false;
    readonly size = input<number, string>(0, { transform: toSize });
    readonly inline = input<number, string>(0, { transform: (value: string) => value.length });
    readonly aliased = input(false, { alias: 'on', transform: booleanAttribute });
    @Input({ alias: 'legacyCount', transform: numberAttribute }) legacyNumber = 0;
    readonly label = input('');
    readonly aliasOnly = input(0, { alias: 'amount' });
    @Input('legacyName') legacyNamed = '';
}
