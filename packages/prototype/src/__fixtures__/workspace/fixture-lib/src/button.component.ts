import { Component, input } from '@angular/core';
import { Showcase } from '@ng-prism/core';

/** A button of the fixture library, published with its `@Showcase`, as a library built without ng-prism-strip is. */
@Showcase({ title: 'Button', variants: [{ name: 'Primary', inputs: { variant: 'primary' } }] })
@Component({
    selector: 'lib-button',
    template: '<button type="button" [class]="variant()"><ng-content /></button>'
})
export class ButtonComponent {
    readonly variant = input<'primary' | 'secondary'>('primary');
}
