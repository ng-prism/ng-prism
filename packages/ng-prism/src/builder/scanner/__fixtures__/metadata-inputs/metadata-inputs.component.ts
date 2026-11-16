/* eslint-disable @angular-eslint/no-inputs-metadata-property, @angular-eslint/no-input-rename -- inputs in the decorator's metadata are what this fixture is about */
import { Component, Directive, input } from '@angular/core';

function Showcase(config: { title: string }): ClassDecorator {
    return () => {};
}

const SHARED_METADATA = { template: '' };
const WHOLE_METADATA = { selector: 'inputs-constant', template: '' };
const KEY = 'host';
const INPUTS = ['size'];

function metadata(): { selector: string; template: string } {
    return { selector: 'inputs-call', template: '' };
}

/** Declares its inputs in the decorator, the way Angular allows next to `input()`. */
@Showcase({ title: 'Metadata inputs' })
@Directive({ selector: '[inputsMetadata]', inputs: ['size', 'tone: variant'] })
export class MetadataInputsDirective {}

@Directive({ selector: '[inputsBase]', inputs: ['size'] })
export class MetadataInputsBase {}

@Showcase({ title: 'Inherited metadata inputs' })
@Component({ selector: 'inputs-inherited', template: '' })
export class InheritedMetadataInputsComponent extends MetadataInputsBase {}

@Showcase({ title: 'Shorthand inputs' })
@Directive({ selector: '[inputsShorthand]', inputs: INPUTS })
export class ShorthandInputsDirective {}

@Showcase({ title: 'Spread metadata' })
@Component({ ...SHARED_METADATA, selector: 'inputs-spread' })
export class SpreadMetadataComponent {}

@Showcase({ title: 'Constant metadata' })
@Component(WHOLE_METADATA)
export class ConstantMetadataComponent {}

@Showcase({ title: 'Call metadata' })
@Component(metadata())
export class CallMetadataComponent {}

@Showcase({ title: 'Computed key' })
@Component({ selector: 'inputs-computed', template: '', [KEY]: { class: 'computed' } })
export class ComputedKeyComponent {}

/** Plain metadata: every input is a member the scan reads. */
@Showcase({ title: 'Plain metadata' })
@Component({ selector: 'inputs-plain', template: '' })
export class PlainMetadataComponent {
    readonly size = input('md');
}

class UndecoratedBase {}

@Showcase({ title: 'Undecorated base' })
@Component({ selector: 'inputs-undecorated-base', template: '' })
export class UndecoratedBaseComponent extends UndecoratedBase {}
