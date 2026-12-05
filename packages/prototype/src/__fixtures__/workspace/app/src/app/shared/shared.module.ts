import { Component, inject, NgModule } from '@angular/core';
import { FIXTURE_JS } from 'fixture-js';
import { FIXTURE_SHARED } from 'fixture-shared';

/** A badge that the shared module declares and exports, so a prototype reaches it through the module. */
@Component({
    selector: 'app-badge',
    standalone: false,
    template: '<span class="badge">{{ shared }} {{ js }}</span>'
})
export class BadgeComponent {
    protected readonly shared = inject(FIXTURE_SHARED);
    protected readonly js = FIXTURE_JS;
}

/** Declared in the shared module and exported by none: a prototype cannot import it. */
@Component({
    selector: 'app-secret',
    standalone: false,
    template: '<span class="secret">secret</span>'
})
export class SecretComponent {}

@NgModule({
    declarations: [BadgeComponent, SecretComponent],
    exports: [BadgeComponent]
})
export class SharedModule {}
