/**
 * A partial declaration (`i0.ɵɵngDeclareComponent({ …, ngImport: i0 })`), which the Angular linker replaces: what code
 * that is not linked has and linked code does not. It looks for the `ngImport` key that every declaration object
 * carries, not for the name: `@angular/core` keeps exporting the `ɵɵngDeclare…` functions, so a bundle that exposes it
 * (`import * as`) has the names either way, and a minified bundle calls the function by a mangled local name.
 */
export const PARTIAL_DECLARATION = /\bngImport\s*:/;
