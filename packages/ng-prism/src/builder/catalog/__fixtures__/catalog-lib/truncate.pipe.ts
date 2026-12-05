import { Pipe, type PipeTransform } from '@angular/core';
import { Showcase } from './showcase.js';

/** Cuts a text to a length. */
@Showcase({ title: 'Truncate', category: 'Formatting' })
@Pipe({ name: 'truncate' })
export class TruncatePipe implements PipeTransform {
    /**
     * @param value The text to cut.
     * @param length How many characters stay.
     */
    transform(value: string, length = 10): string {
        return value.slice(0, length);
    }
}
