import { Component, input, output } from '@angular/core';
import { Showcase } from './showcase.js';

/**
 * A button for the main action of a page.
 *
 * @since 1.0.0
 */
@Showcase({
    title: 'Button',
    category: 'Inputs',
    variants: [
        { name: 'Primary', inputs: { label: 'Save' } },
        { name: 'Danger', inputs: { label: 'Delete', variant: 'danger' } }
    ]
})
@Component({
    selector: 'my-button',
    standalone: true,
    template: `<button>{{ label() }}</button>`
})
export class ButtonComponent {
    /** What the button says. */
    readonly label = input('Button');

    /** How the button looks. */
    readonly variant = input<'primary' | 'danger'>('primary');

    /** Fires on click. */
    readonly clicked = output<void>();
}
