// Stands in for directives shipped by an npm package: only declarations, no initializers, so `input()` calls and
// defaults are gone. What is left are the types and the maps the Angular compiler writes into `ɵdir`.
import * as i0 from '@angular/core';

export declare class ExternalTooltipDirective {
    /** The text of the tooltip. */
    readonly text: i0.InputSignal<string>;
    /** Where the tooltip opens. */
    readonly position: i0.InputSignal<'above' | 'below'>;
    /** Keeps the tooltip hidden. */
    disabled: boolean;
    static ngAcceptInputType_disabled: unknown;
    /** Fires when the tooltip shows. */
    readonly shown: i0.OutputEmitterRef<void>;
    static ɵfac: i0.ɵɵFactoryDeclaration<ExternalTooltipDirective, never>;
    // Quoted the way the Angular compiler writes it.
    // prettier-ignore
    static ɵdir: i0.ɵɵDirectiveDeclaration<ExternalTooltipDirective, "[extTooltip]", ["extTooltip"], { "text": { "alias": "extTooltip"; "required": true; "isSignal": true; }; "position": { "alias": "extTooltipPosition"; "required": false; "isSignal": true; }; "disabled": { "alias": "extTooltipDisabled"; "required": false; }; }, { "shown": "extTooltipShown"; }, never, never, true, never>;
}

/** Has a host directive of its own, which the scan does not follow into a declaration file. */
export declare class ExternalHintDirective {
    static ɵfac: i0.ɵɵFactoryDeclaration<ExternalHintDirective, never>;
    // prettier-ignore
    static ɵdir: i0.ɵɵDirectiveDeclaration<ExternalHintDirective, "[extHint]", never, Record<string, never>, Record<string, never>, never, never, true, [{ directive: typeof ExternalTooltipDirective; inputs: { "extTooltip": "extHint"; }; outputs: Record<string, never>; }]>;
}
