import { Component, Directive } from '@angular/core';
import { LibraryEmptyBase, LibraryInputBase, LibraryOutputBase, LibraryUtilityBase } from './library-bases.js';

@Component({ selector: 'cf-plain', template: '' })
export class PlainComponent {}

@Directive()
abstract class SourceBase {}

@Component({ selector: 'cf-source-base', template: '' })
export class SourceBaseComponent extends SourceBase {}

@Component({ selector: 'cf-input-base', template: '' })
export class InputBaseComponent extends LibraryInputBase {}

@Component({ selector: 'cf-output-base', template: '' })
export class OutputBaseComponent extends LibraryOutputBase {}

@Component({ selector: 'cf-empty-base', template: '' })
export class EmptyBaseComponent extends LibraryEmptyBase {}

@Component({ selector: 'cf-utility-base', template: '' })
export class UtilityBaseComponent extends LibraryUtilityBase {}

/** A source base class on top of a compiled one with an input: the chain has one more link before it ends. */
@Directive()
abstract class SourceOnInputBase extends LibraryInputBase {}

@Component({ selector: 'cf-nested-input-base', template: '' })
export class NestedInputBaseComponent extends SourceOnInputBase {}

function withValue<T extends abstract new (...args: never[]) => object>(base: T): T {
    return base;
}

// A call is no class declaration the scan could follow.
@Component({ selector: 'cf-mixin', template: '' })
export class MixinComponent extends withValue(PlainComponent) {}

@Directive()
abstract class SourceOnMixinBase extends withValue(PlainComponent) {}

@Component({ selector: 'cf-nested-mixin', template: '' })
export class NestedMixinComponent extends SourceOnMixinBase {}
