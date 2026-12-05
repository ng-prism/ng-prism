import { Component, input } from '@angular/core';

/** A count next to a label. */
@Component({
    selector: 'app-badge',
    standalone: false,
    template: '<span class="badge">{{ count() }}</span>'
})
export class BadgeComponent {
    readonly count = input(0);
}
