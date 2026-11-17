import { Component, input } from '@angular/core';

/** A component whose input has a type that only a global declaration of the app gives (`src/globals.d.ts`). */
@Component({
    selector: 'app-tone',
    template: '<span class="tone">{{ tone() }}</span>'
})
export class ToneComponent {
    readonly tone = input<FixtureTone>('calm');
}
