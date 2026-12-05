import { Component } from '@angular/core';

/**
 * A component whose template builds only without `strictTemplates`, as the app compiles it: there `$event` is `any`,
 * while a strict check types it as a `PointerEvent`, whose `target` may be `null` and has no `value`.
 */
@Component({
    selector: 'app-loose',
    template: '<button type="button" (click)="pick($event.target.value)">{{ picked }}</button>'
})
export class LooseComponent {
    protected picked = '';

    protected pick(value: string): void {
        this.picked = value;
    }
}
