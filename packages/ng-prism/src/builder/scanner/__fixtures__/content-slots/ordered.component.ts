import { Component } from '@angular/core';

/** The compiler lists the `@empty` and `@placeholder` slots before the ones of the main blocks; the template does not. */
@Component({
    selector: 'slots-ordered',
    template: `
        @for (item of []; track item) {
            <ng-content select="[loop]" />
        } @empty {
            <ng-content select="[empty]" />
        }
        @defer {
            <ng-content select="[deferred]" />
        } @placeholder {
            <ng-content select="[placeholder]" />
        }
    `
})
export class SlotsOrderedComponent {}
