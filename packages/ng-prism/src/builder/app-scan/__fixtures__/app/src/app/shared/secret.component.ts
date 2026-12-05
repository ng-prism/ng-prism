import { Component } from '@angular/core';

/** Declared in SharedModule, which keeps it to itself. */
@Component({
    selector: 'app-secret',
    standalone: false,
    template: '<app-badge [count]="3" />'
})
export class SecretComponent {}
