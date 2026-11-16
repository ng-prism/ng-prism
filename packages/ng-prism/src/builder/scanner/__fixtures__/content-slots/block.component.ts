import { Component, input } from '@angular/core';

/** A slot inside control flow and one inside an `<ng-template>`. */
@Component({
    selector: 'slots-block',
    template: `
        @if (open()) {
            <ng-content select="[prefix]" />
        }
        <ng-template #body><ng-content /></ng-template>
    `
})
export class SlotsBlockComponent {
    readonly open = input(true);
}
