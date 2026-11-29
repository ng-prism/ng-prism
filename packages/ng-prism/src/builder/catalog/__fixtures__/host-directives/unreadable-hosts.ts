import { Directive, forwardRef } from '@angular/core';
import { AnchoredDirective, PopoverDirective } from './popover.directive.js';
import { Showcase } from './showcase.js';

const SHARED_HOSTS = [{ directive: PopoverDirective, inputs: ['placement'] }];
const EXPOSED = ['placement'];
const POPOVER_HOST = { directive: PopoverDirective, inputs: ['placement'] };

@Showcase({ title: 'Spread hosts' })
@Directive({ selector: '[libSpreadHosts]', standalone: true, hostDirectives: [...SHARED_HOSTS, AnchoredDirective] })
export class SpreadHostsDirective {}

@Directive({ selector: '[libConstantHosts]', standalone: true, hostDirectives: SHARED_HOSTS })
export class ConstantHostsDirective {}

@Directive({ selector: '[libConstantInputs]', standalone: true, hostDirectives: [{ directive: PopoverDirective, inputs: EXPOSED, outputs: ['openedChange'] }] })
export class ConstantInputsDirective {}

@Directive({ selector: '[libConfigConstant]', standalone: true, hostDirectives: [POPOVER_HOST] })
export class ConfigConstantDirective {}

/** Exposes none of the popover's inputs, but gets what the popover exposes from its own host directive. */
@Directive({ selector: '[libBareHost]', standalone: true, hostDirectives: [PopoverDirective] })
export class BareHostDirective {}

@Directive({ selector: '[libForwardHost]', standalone: true, hostDirectives: [{ directive: forwardRef(() => PopoverDirective), inputs: ['placement'] }] })
export class ForwardRefHostDirective {}
