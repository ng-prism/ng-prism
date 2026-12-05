import { Pipe, type PipeTransform } from '@angular/core';

@Pipe({ name: 'initials', standalone: false })
export class InitialsPipe implements PipeTransform {
    /** The first letter of each word, upper case. */
    transform(name: string): string {
        return name
            .split(' ')
            .map((word) => word.charAt(0).toUpperCase())
            .join('');
    }
}
