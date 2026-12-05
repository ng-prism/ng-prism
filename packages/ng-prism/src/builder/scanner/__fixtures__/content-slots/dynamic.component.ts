import { Component } from '@angular/core';

function slot(): string {
    return '<ng-content />';
}

@Component({ selector: 'slots-dynamic', template: slot() })
export class SlotsDynamicComponent {}
