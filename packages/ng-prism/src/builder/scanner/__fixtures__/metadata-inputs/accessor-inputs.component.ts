import { Component, Directive, EventEmitter, Input, Output } from '@angular/core';

function Showcase(config: { title: string }): ClassDecorator {
    return () => {};
}

/** An input on a setter, which the scan does not read, next to one on a property, which it does. */
@Showcase({ title: 'Setter input' })
@Component({ selector: 'inputs-setter', template: '' })
export class SetterInputComponent {
    @Input() label = '';

    protected isDisabled = false;

    @Input()
    set disabled(value: boolean) {
        this.isDisabled = value;
    }
}

/** A `value` setter with its change event, a model Angular's forms bind as a custom control: its only input is the setter. */
@Showcase({ title: 'Value setter' })
@Component({ selector: 'inputs-value-setter', template: '' })
export class ValueSetterComponent {
    @Output() readonly valueChange = new EventEmitter<string>();

    private current = '';

    @Input()
    set value(value: string) {
        this.current = value;
    }

    get value(): string {
        return this.current;
    }
}

/** An output on a getter. */
@Showcase({ title: 'Getter output' })
@Directive({ selector: '[outputsGetter]' })
export class GetterOutputDirective {
    private readonly emitter = new EventEmitter<void>();

    @Output()
    get changed(): EventEmitter<void> {
        return this.emitter;
    }
}

@Directive({ selector: '[inputsSetterBase]' })
export class SetterInputBase {
    @Input()
    set size(value: string) {}
}

@Showcase({ title: 'Inherited setter input' })
@Component({ selector: 'inputs-inherited-setter', template: '' })
export class InheritedSetterInputComponent extends SetterInputBase {}
