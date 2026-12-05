import { Component } from '@angular/core';

/** Three slots, the default one between the others. */
@Component({
    selector: 'slots-card',
    template: `
        <header><ng-content select="[card-header]" /></header>
        <ng-content />
        <footer><ng-content select="[card-footer]"></ng-content></footer>
    `
})
export class SlotsCardComponent {}
