import { Component, Directive, Input, input, output } from '@angular/core';
import { Showcase } from './showcase.js';

/** A base class whose input carries a tag the subclass inherits. */
@Directive()
export abstract class FixtureTaggedBase {
    /** @deprecated */
    readonly legacyMode = input(false);
}

/** Inputs and outputs with doc tags, and some without. */
@Showcase({ title: 'Tagged' })
@Component({ selector: 'fx-tagged', template: '' })
export class FixtureTaggedComponent extends FixtureTaggedBase {
    /** @deprecated Use tone. */
    readonly color = input('');
    readonly tone = input('');
    /** Documented, but without tags. */
    readonly shown = input(true);
    /** @experimental */
    @Input() preview = false;
    /** @since 22.4 */
    readonly closed = output<void>();
    /** Documented, but without tags. */
    readonly opened = output<void>();
}
