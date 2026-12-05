import { Component, NgModule } from '@angular/core';
import { SharedModule } from '@shared/shared.module';
import { OldComponent } from './legacy/old.component';
import { ApplicationCardComponent } from './standalone/application-card.component';

/** What a router would get: the page is only reached through the dynamic import. */
export const routes = [{ path: 'lazy', loadComponent: () => import('./lazy/lazy-page.component').then((m) => m.LazyPageComponent) }];

@Component({
    selector: 'app-root',
    standalone: false,
    template: '<app-application-card />'
})
export class AppComponent {}

/** A list only running the code would tell: the scan warns about it. */
function lateDeclarations(): unknown[] {
    return [];
}

@NgModule({
    declarations: [AppComponent, OldComponent, ...lateDeclarations()],
    imports: [SharedModule, ApplicationCardComponent],
    bootstrap: [AppComponent]
})
export class AppModule {}
