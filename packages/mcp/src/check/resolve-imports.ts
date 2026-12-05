import { angularBuiltin } from './angular-builtins.js';
import type { CheckView } from './check-view.js';

/** What the `imports` of a component tell about the classes its template can use. */
export interface ResolvedImports {
    /**
     * `imports` was given, and each of its names is a class or a pipe of the catalogs or a building block of Angular:
     * nothing else can bring a directive into the template. A module, an array constant or a class of the app makes it
     * unresolvable.
     */
    resolvable: boolean;
    /** The names of `imports` that name a component or directive of the catalogs. */
    classes: Set<string>;
    /** The names of `imports` that name a building block of Angular. */
    builtins: Set<string>;
    /** The inputs that the building blocks of Angular in `imports` declare. */
    claimedInputs: Set<string>;
    /** The names of `imports` that resolve to nothing, in the order given. */
    unresolved: string[];
}

/** Resolve the names of a component's `imports` against the catalogs and the building blocks of Angular. */
export function resolveImports(imports: string[] | undefined, view: CheckView): ResolvedImports {
    const catalogClasses = new Set(view.classes.map((checkClass) => checkClass.className));
    const catalogPipes = new Set(view.pipes);
    const resolved: ResolvedImports = { resolvable: imports !== undefined, classes: new Set(), builtins: new Set(), claimedInputs: new Set(), unresolved: [] };

    for (const name of (imports ?? []).map((imported) => imported.trim())) {
        const builtin = angularBuiltin(name);

        if (catalogClasses.has(name)) resolved.classes.add(name);
        if (builtin) resolved.builtins.add(name);
        builtin?.inputs.forEach((input) => resolved.claimedInputs.add(input));
        if (!catalogClasses.has(name) && !catalogPipes.has(name) && !builtin) resolved.unresolved.push(name);
    }
    resolved.resolvable &&= resolved.unresolved.length === 0;
    return resolved;
}
