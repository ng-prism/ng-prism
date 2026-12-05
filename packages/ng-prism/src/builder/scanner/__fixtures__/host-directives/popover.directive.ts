import { Directive, input, output, TemplateRef } from '@angular/core';

/** Places an element next to an anchor. Not showcased: it only serves as a host directive. */
@Directive({ selector: '[libAnchored]', standalone: true })
export class AnchoredDirective {
    /** The id of the element to place the popover at. */
    readonly anchor = input<string>();
}

/**
 * Opens a popover. Not showcased: it only serves as a host directive. Whoever uses it as one gets `popoverAnchor` as
 * well, which it exposes from its own host directive.
 */
@Directive({
    selector: '[libPopover]',
    standalone: true,
    hostDirectives: [{ directive: AnchoredDirective, inputs: ['anchor: popoverAnchor'] }]
})
export class PopoverDirective {
    /** The content of the popover. */
    readonly sguiPopover = input<TemplateRef<unknown>>();

    /** Where the popover opens. */
    readonly placement = input<'top' | 'bottom'>('bottom');

    /** No host exposes it. */
    readonly offset = input(4);

    /** Fires when the popover opens or closes. */
    readonly openedChange = output<boolean>();
}
