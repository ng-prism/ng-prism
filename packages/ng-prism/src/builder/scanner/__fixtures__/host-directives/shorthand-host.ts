import { Directive } from '@angular/core';
import { PopoverDirective as directive } from './popover.directive.js';

/** Imports its host directive under the name of the key, so that the config names it in shorthand: `{ directive }`. */
@Directive({ selector: '[libShorthandHost]', standalone: true, hostDirectives: [{ directive, inputs: ['placement'] }] })
export class ShorthandHostDirective {}
