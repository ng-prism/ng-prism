// Stand in for base classes shipped by an npm package: only declarations. What is left to read is the `ɵdir` that the
// Angular compiler writes for a decorated class, and nothing for an undecorated one.
import * as i0 from '@angular/core';

/** Decorated, with an input. */
export declare class LibraryInputBase {
    readonly label: i0.InputSignal<string>;
    static ɵfac: i0.ɵɵFactoryDeclaration<LibraryInputBase, never>;
    // prettier-ignore
    static ɵdir: i0.ɵɵDirectiveDeclaration<LibraryInputBase, never, never, { "label": { "alias": "label"; "required": false; "isSignal": true; }; }, Record<string, never>, never, never, true, never>;
}

/** Decorated, with an output and no input. */
export declare class LibraryOutputBase {
    readonly picked: i0.OutputEmitterRef<void>;
    static ɵfac: i0.ɵɵFactoryDeclaration<LibraryOutputBase, never>;
    // prettier-ignore
    static ɵdir: i0.ɵɵDirectiveDeclaration<LibraryOutputBase, never, never, Record<string, never>, { "picked": "picked"; }, never, never, true, never>;
}

/** Decorated, but declares nothing: its maps are empty, so Angular inherits no input and no output from it. */
export declare class LibraryEmptyBase {
    static ɵfac: i0.ɵɵFactoryDeclaration<LibraryEmptyBase, never>;
    static ɵdir: i0.ɵɵDirectiveDeclaration<LibraryEmptyBase, never, never, Record<string, never>, Record<string, never>, never, never, true, never>;
}

/** Not decorated, a utility class: it has no `ɵdir`, so Angular inherits nothing from it. */
export declare class LibraryUtilityBase {
    format(value: string): string;
    static ɵfac: i0.ɵɵFactoryDeclaration<LibraryUtilityBase, never>;
}
