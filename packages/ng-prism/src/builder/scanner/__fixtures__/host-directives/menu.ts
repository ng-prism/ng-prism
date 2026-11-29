import { Component, Directive, input, output } from '@angular/core';
import { PopoverDirective } from './popover.directive.js';
import { Showcase } from './showcase.js';

/** Opens a menu, as sg-ui's menu trigger does: its main input comes from the popover it hosts. */
@Showcase({ title: 'Menu trigger' })
@Directive({
    selector: '[libMenuTriggerFor]',
    standalone: true,
    exportAs: 'libMenuTrigger',
    // The output twice, as sg-ui writes it.
    hostDirectives: [{ directive: PopoverDirective, inputs: ['sguiPopover: libMenuTriggerFor', 'placement'], outputs: ['openedChange', 'openedChange'] }]
})
export class MenuTriggerDirective {
    /** Keeps the menu closed. */
    readonly readonly = input(false);
}

/** Declares an input and an output of the names it also exposes from its host directive: its own win. */
@Showcase({ title: 'Dropdown trigger' })
@Directive({
    selector: '[libDropdown]',
    standalone: true,
    hostDirectives: [{ directive: PopoverDirective, inputs: ['placement', 'sguiPopover: libDropdown'], outputs: ['openedChange'] }]
})
export class DropdownTriggerDirective {
    /** Where the dropdown opens. */
    readonly placement = input<'start' | 'end'>('start');

    /** Fires when the dropdown opens or closes. */
    readonly openedChange = output<boolean>();
}

@Showcase({ title: 'Menu' })
@Component({ selector: 'lib-menu', standalone: true, template: '<ng-content />' })
export class MenuComponent {}

@Showcase({ title: 'Menu item', partOf: 'lib-menu' })
@Component({ selector: 'lib-menu-item', standalone: true, exportAs: 'libMenuItem, menuItem', template: '<ng-content />' })
export class MenuItemComponent {}
