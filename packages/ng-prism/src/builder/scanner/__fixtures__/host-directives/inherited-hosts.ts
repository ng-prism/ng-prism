import { Directive, forwardRef, input } from '@angular/core';
import { PopoverDirective } from './popover.directive.js';

/** A decorated base class: Angular applies its host directives to every subclass. */
@Directive({ standalone: true, hostDirectives: [{ directive: PopoverDirective, inputs: ['placement: popoverPlacement'] }] })
export abstract class PopoverHostBase {}

@Directive({ selector: '[libInheritedHost]', standalone: true })
export class InheritedHostDirective extends PopoverHostBase {}

/** A host directive whose input has an alias, which is the name a host exposes it by. */
@Directive({ selector: '[libTip]', standalone: true })
export class TipDirective {
    /** The text of the tip. */
    // eslint-disable-next-line @angular-eslint/no-input-rename -- the alias is the name a host exposes the input by
    readonly text = input.required<string>({ alias: 'tipText' });
}

@Directive({ selector: '[libTipHost]', standalone: true, hostDirectives: [{ directive: TipDirective, inputs: ['tipText: libTip'] }] })
export class TipHostDirective {}

/** Two directives that host each other, which Angular refuses at runtime: the scan still has to end. */
@Directive({ selector: '[libCycleA]', standalone: true, hostDirectives: [{ directive: forwardRef(() => CycleBDirective), inputs: ['b'] }] })
export class CycleADirective {
    readonly a = input('');
}

@Directive({ selector: '[libCycleB]', standalone: true, hostDirectives: [{ directive: CycleADirective, inputs: ['a'] }] })
export class CycleBDirective {
    readonly b = input('');
}
