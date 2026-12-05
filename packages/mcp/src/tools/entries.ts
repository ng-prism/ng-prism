import type { CatalogComponent, CatalogInput, CatalogPipe, CatalogService, PrismCatalog } from '@ng-prism/core/catalog';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';

/** What a tool answers with when it cannot do what it was asked: a normal result, with what the agent needs to ask again. */
export interface ToolError {
    error: string;
    /** For a name no entry has, or that several have: entries it may be, closest first. */
    candidates?: Candidate[];
    /** For a library that is not among the found ones: the ones that are. */
    libraries?: string[];
    /** For a guide the library does not list: the ones it does. */
    guides?: { id: string; title: string }[];
}

/** An entry as the tools name it in a list. */
export interface Candidate {
    library: string;
    kind: EntryKind;
    className: string;
    selector?: string;
    title: string;
    importPath?: string;
}

export type EntryKind = 'component' | 'directive' | 'service' | 'pipe';

/** A component, directive, service or pipe of a catalog, with what a tool looks it up by. The parts of a component are entries of their own. */
export interface Entry extends Candidate {
    description?: string;
    category?: string;
    tags: string[];
    inputs: CatalogInput[];
    /** The name a pipe has in templates. */
    pipeName?: string;
    /** The catalog the entry is from, whose `types` its type references link to. */
    catalog: PrismCatalog;
    /** The catalog's own object, which a tool must not change. */
    source: CatalogComponent | CatalogService | CatalogPipe;
}

/**
 * The entries of the catalogs, in the order the catalogs and their lists have. A list a catalog lacks counts as empty,
 * so that a hand-edited catalog does not crash a tool.
 */
export function entriesOf(catalogs: DiscoveredCatalog[]): Entry[] {
    return catalogs.flatMap(({ catalog }) => {
        return [
            ...(catalog.components ?? []).flatMap((component) => [component, ...(component.parts ?? [])]).map((component) => componentEntry(catalog, component)),
            ...(catalog.services ?? []).map((service) => serviceEntry(catalog, service)),
            ...(catalog.pipes ?? []).map((pipe) => pipeEntry(catalog, pipe))
        ];
    });
}

function componentEntry(catalog: PrismCatalog, component: CatalogComponent): Entry {
    return {
        library: catalog.library.name,
        kind: component.kind ?? 'component',
        className: component.className,
        selector: component.selector,
        title: component.title ?? component.className,
        ...(component.importPath !== undefined && { importPath: component.importPath }),
        ...(component.description !== undefined && { description: component.description }),
        ...(component.category !== undefined && { category: component.category }),
        tags: component.tags ?? [],
        inputs: component.inputs ?? [],
        catalog,
        source: component
    };
}

function serviceEntry(catalog: PrismCatalog, service: CatalogService): Entry {
    return {
        library: catalog.library.name,
        kind: 'service',
        className: service.className,
        title: service.title ?? service.className,
        ...(service.importPath !== undefined && { importPath: service.importPath }),
        ...(service.description !== undefined && { description: service.description }),
        tags: service.tags ?? [],
        inputs: [],
        catalog,
        source: service
    };
}

function pipeEntry(catalog: PrismCatalog, pipe: CatalogPipe): Entry {
    return {
        library: catalog.library.name,
        kind: 'pipe',
        className: pipe.className,
        title: pipe.title ?? pipe.className,
        ...(pipe.importPath !== undefined && { importPath: pipe.importPath }),
        ...(pipe.description !== undefined && { description: pipe.description }),
        tags: pipe.tags ?? [],
        inputs: [],
        pipeName: pipe.pipeName,
        catalog,
        source: pipe
    };
}

/** An entry as a list shows it. */
export function candidateOf({ library, kind, className, selector, title, importPath }: Entry): Candidate {
    return { library, kind, className, ...(selector !== undefined && { selector }), title, ...(importPath !== undefined && { importPath }) };
}

/**
 * The catalogs of the library `name`, ignoring case, or all of them without a `name`. An unknown library is an error
 * that lists the libraries there are.
 */
export function catalogsOfLibrary(catalogs: DiscoveredCatalog[], name: string | undefined): DiscoveredCatalog[] | ToolError {
    if (name === undefined) return catalogs;

    const wanted = name.toLowerCase();
    const found = catalogs.filter(({ catalog }) => catalog.library.name.toLowerCase() === wanted);

    return found.length > 0 ? found : unknownLibrary(catalogs, name);
}

export function unknownLibrary(catalogs: DiscoveredCatalog[], name: string): ToolError {
    const libraries = catalogs.map(({ catalog }) => catalog.library.name);

    return {
        error: `No library named "${name}" was found.${libraries.length === 0 ? ' No catalogs were found at all.' : ' The libraries found are listed in `libraries`.'}`,
        libraries
    };
}

/** The words of a query, lower case: what `search` and `get_tokens` look for, each of which has to be found. */
export function queryTerms(query: string): string[] {
    return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function isToolError(value: unknown): value is ToolError {
    return typeof value === 'object' && value !== null && 'error' in value;
}
