import { NgModule } from '@angular/core';
import { UiModule } from '../ui/ui.module';
import { BadgeComponent } from './badge.component';
import { InitialsPipe } from './initials.pipe';
import { SecretComponent } from './secret.component';

@NgModule({
    declarations: [BadgeComponent, SecretComponent, InitialsPipe],
    imports: [UiModule],
    exports: [BadgeComponent, InitialsPipe, UiModule]
})
export class SharedModule {}
