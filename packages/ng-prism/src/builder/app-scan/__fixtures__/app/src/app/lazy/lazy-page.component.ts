import { Component } from '@angular/core';

/** Only a lazy route imports it. */
@Component({
    selector: 'app-lazy-page',
    template: '<h1>Lazy</h1>'
})
export class LazyPageComponent {}
