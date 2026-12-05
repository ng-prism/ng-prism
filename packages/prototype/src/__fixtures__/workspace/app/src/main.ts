import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { LooseComponent } from './app/loose.component';
import { SharedModule } from './app/shared/shared.module';
import { TagComponent } from './app/tag.component';

@Component({
    selector: 'app-root',
    imports: [SharedModule, TagComponent, LooseComponent],
    template: '<app-badge /><app-tag>Tag</app-tag><app-loose />'
})
class AppComponent {}

void bootstrapApplication(AppComponent);
