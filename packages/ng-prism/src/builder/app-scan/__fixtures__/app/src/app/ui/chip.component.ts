import { Component, input } from '@angular/core';

@Component({
    selector: 'app-chip',
    standalone: false,
    template: '<span class="chip">{{ label() }}</span>'
})
export class ChipComponent {
    readonly label = input.required<string>();
}
