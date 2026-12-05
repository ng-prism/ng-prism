import { booleanAttribute, Component, Directive, Input, input } from '@angular/core';

/** A base class that widens what an input accepts in a template, the way libraries did before `transform`. */
@Directive()
export abstract class AcceptingBaseDirective {
    static ngAcceptInputType_inherited: boolean | '';

    @Input() inherited = false;
    @Input() widenedBySubclass = false;
    @Input() plainInherited = false;
}

@Component({ selector: 'accept-input-type', standalone: true, template: '' })
export class AcceptInputTypeComponent extends AcceptingBaseDirective {
    static ngAcceptInputType_widenedBySubclass: boolean | '';
    static ngAcceptInputType_own: boolean | '' | null;
    static ngAcceptInputType_withTransform: boolean | '';
    static ngAcceptInputType_signal: boolean | '';

    @Input() own = false;
    @Input({ transform: booleanAttribute }) withTransform = false;
    @Input() plain = false;
    // Angular ignores ngAcceptInputType for a signal input.
    readonly signal = input(false);
}
