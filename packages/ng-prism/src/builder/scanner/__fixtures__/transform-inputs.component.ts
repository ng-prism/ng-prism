/* eslint-disable @angular-eslint/no-input-rename -- a transform next to an alias, or an alias alone, is what this fixture is about */
import { booleanAttribute, Component, Input, input, numberAttribute } from '@angular/core';

const SHARED_OPTIONS = { transform: booleanAttribute };
const NAME_ALIAS = 'constName';
const OPTION_KEY = 'transform';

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
    @Input(NAME_ALIAS) legacyConstNamed = '';
    @Input() legacyPlain = '';
    @Input({ required: true }) legacyRequired = '';
    readonly requiredPlain = input.required<string>();
    readonly shared = input(false, SHARED_OPTIONS);
    readonly spread = input(false, { ...SHARED_OPTIONS });
    readonly spreadThenOwn = input(false, { ...SHARED_OPTIONS, transform: numberAttribute });
    readonly ownThenSpread = input(false, { transform: booleanAttribute, ...SHARED_OPTIONS });
    @Input(SHARED_OPTIONS) legacyShared = false;
    @Input({ ...SHARED_OPTIONS }) legacySpread = false;
    readonly aliasX = input(false, { alias: 'x' });
    // The quotes are the point: Prettier would drop them from the key.
    // prettier-ignore
    readonly stringKey = input(false, { 'transform': booleanAttribute });
    readonly computedKey = input(0, { ['transform']: numberAttribute });
    @Input({ ['transform']: booleanAttribute }) legacyComputedKey = false;
    readonly constKey = input(false, { [OPTION_KEY]: booleanAttribute });
    readonly constKeyThenAlias = input(false, { [OPTION_KEY]: booleanAttribute, alias: 'y' });
    readonly otherKeys = input(false, { alias: 'z', ['debugName']: 'z' });
}
