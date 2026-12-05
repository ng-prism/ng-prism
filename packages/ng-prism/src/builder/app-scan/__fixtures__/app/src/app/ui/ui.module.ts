import { NgModule } from '@angular/core';
import { ChipComponent } from './chip.component';

const UI = [ChipComponent];

@NgModule({
    declarations: [...UI],
    exports: [...UI]
})
export class UiModule {}
