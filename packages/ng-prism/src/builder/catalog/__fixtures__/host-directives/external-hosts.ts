import { MissingDirective } from '@acme/not-installed';
import { Component, Directive } from '@angular/core';
import { ExternalHintDirective, ExternalTooltipDirective } from './external-tooltip.js';
import { Showcase } from './showcase.js';

/** Hosts a directive that only exists as a declaration file. */
@Showcase({ title: 'Help icon' })
@Component({
    selector: 'lib-help-icon',
    standalone: true,
    template: '?',
    hostDirectives: [{ directive: ExternalTooltipDirective, inputs: ['extTooltip: help', 'extTooltipDisabled'], outputs: ['extTooltipShown'] }]
})
export class HelpIconComponent {}

/** Hosts a directive whose class the scan cannot find: `@acme/not-installed` is not installed. */
@Showcase({ title: 'Ghost' })
@Directive({
    selector: '[libGhost]',
    standalone: true,
    hostDirectives: [{ directive: MissingDirective, inputs: ['ghost: libGhost'], outputs: ['vanished'] }]
})
export class GhostDirective {}

/** Hosts a directive from a declaration file that has host directives of its own. */
@Directive({ selector: '[libHint]', standalone: true, hostDirectives: [ExternalHintDirective] })
export class HintDirective {}
