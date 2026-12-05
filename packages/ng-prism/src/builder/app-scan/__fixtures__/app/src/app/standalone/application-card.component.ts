import { Component, input, output } from '@angular/core';

/** What the card says when it is opened. */
export interface CardOpened {
    applicationId: string;
}

/** One application in a list, with its tone and whatever the page projects into it. */
@Component({
    selector: 'app-application-card',
    template: '<article class="card"><ng-content></ng-content></article>'
})
export class ApplicationCardComponent {
    readonly tone = input<'info' | 'warn'>('info');
    readonly opened = output<CardOpened>();
}
