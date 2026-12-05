import { Component } from '@angular/core';

/** A standalone component whose stylesheet uses the SCSS tokens of the library (`tag.component.scss`). */
@Component({
    selector: 'app-tag',
    template: '<span class="tag"><ng-content /></span>',
    styleUrl: './tag.component.scss'
})
export class TagComponent {}
