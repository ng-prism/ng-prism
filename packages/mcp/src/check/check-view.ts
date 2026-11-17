import type { CatalogComponent, CatalogInput, PrismCatalog } from '@ng-prism/core/catalog';

/** A component or directive as the check sees it: what a template can use of it, and which library it is from. */
export interface CheckClass {
    library: string;
    className: string;
    importPath?: string;
    /** As the class declares it, a selector list included. */
    selector: string;
    kind: 'component' | 'directive';
    standalone: boolean;
    inputs: CatalogInput[];
    /** The public names of the outputs. */
    outputs: string[];
    status?: CatalogComponent['status'];
    docTags?: CatalogComponent['docTags'];
    /**
     * The class provides a value accessor, or may provide one the scan cannot read: either way `formControlName` and
     * `ngModel` may work on it.
     */
    valueAccessor: boolean;
    /**
     * The scan could not read all of the class's metadata (`forms.unreadable`): host directives, a base class without
     * source, a spread in the decorator; or it could not read the class's API at all. The class may then have inputs the
     * catalog does not list.
     */
    unreadable?: true;
    /**
     * The class may have inputs or outputs the catalog does not list, e.g. from the decorator's `inputs` or `outputs`
     * metadata, or because the scan could not read its API.
     */
    inputsIncomplete?: true;
    /** For a part, the selector of the class it is a part of. */
    partOf?: string;
}

/** The classes a template is checked against, from every catalog the app can use. */
export interface CheckView {
    classes: CheckClass[];
    /** The class names of the pipes of the catalogs, which a component's `imports` may name: a pipe brings no directive. */
    pipes?: string[];
}

/**
 * The components and directives of the catalogs, every part as a class of its own. A list a catalog lacks counts as
 * empty, so that a hand-edited catalog, or one of a newer format, does not fail the check. A class without `methods`,
 * which the catalog lists exactly when the scan read the class's API, may have any input, output and value accessor.
 */
export function checkViewFromCatalogs(catalogs: PrismCatalog[]): CheckView {
    return {
        classes: catalogs.flatMap((catalog) =>
            (catalog.components ?? []).flatMap((component) => [
                checkClass(catalog, component),
                ...(component.parts ?? []).map((part) => checkClass(catalog, part, component.selector))
            ])
        ),
        pipes: catalogs.flatMap((catalog) => (catalog.pipes ?? []).map((pipe) => pipe.className))
    };
}

function checkClass(catalog: PrismCatalog, component: CatalogComponent, partOf?: string): CheckClass {
    const { className, importPath, selector, kind, standalone, status, docTags, forms, inputsIncomplete } = component;
    // The scan writes `methods` whenever it read the API, empty or not; without it, `forms` and `inputsIncomplete` say nothing.
    const apiRead = component.methods !== undefined;

    return {
        library: catalog.library?.name ?? '',
        className,
        ...(importPath !== undefined && { importPath }),
        selector,
        kind,
        standalone,
        inputs: component.inputs ?? [],
        outputs: (component.outputs ?? []).map((output) => output.alias ?? output.name),
        ...(status !== undefined && { status }),
        ...(docTags !== undefined && { docTags }),
        valueAccessor: !!(forms?.valueAccessor || forms?.unreadable) || !apiRead,
        ...((forms?.unreadable || !apiRead) && { unreadable: true as const }),
        ...((inputsIncomplete || !apiRead) && { inputsIncomplete: true as const }),
        ...(partOf !== undefined && { partOf })
    };
}
