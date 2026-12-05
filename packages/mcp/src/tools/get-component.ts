import type { CatalogComponent, CatalogInput, PrismCatalog } from '@ng-prism/core/catalog';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';
import { candidateOf, catalogsOfLibrary, entriesOf, type Entry, type EntryKind, isToolError, queryTerms, type ToolError } from './entries.js';
import { search } from './search.js';

/** How many values of a union input `get_component` lists; a union with more is cut here and says how many it has. */
export const MAX_UNION_VALUES = 30;

/** How many values of one input `get_component` lists when it is asked for them with `input`; `total` counts all that match. */
export const MAX_MATCHED_VALUES = 500;

/** How many close entries an unknown name is answered with. */
const MAX_SUGGESTIONS = 5;

/**
 * The catalog entry of a component, directive, service or pipe, with its library and kind added and long unions cut,
 * and the `types` it reaches (empty when it reaches none).
 */
export type ComponentResult = { library: string; kind: EntryKind; types: CatalogType[] } & Record<string, unknown>;

/** An exported type of the catalog, which the `links` of a type reference name by id. */
type CatalogType = PrismCatalog['types'][number];

/** An input whose union was cut: `values` holds the first {@link MAX_UNION_VALUES} of `valuesTotal`. */
type CutInput = CatalogInput & { valuesTotal?: number; valuesNote?: string };

/** The values of one input of an entry that contain every word asked for: what `get_component` answers with `input`. */
export interface InputValuesResult {
    /** The class name of the entry. */
    entry: string;
    /** The input as a template names it: its alias, else its name. */
    input: string;
    /** The values that match, at most {@link MAX_MATCHED_VALUES}. */
    values: string[];
    /** How many values match, which may be more than `values` holds. */
    total: number;
    /** Said only when `values` was cut. */
    note?: string;
}

/**
 * The entry that `name` is the class of, then the selector, an entry of the selector list or an attribute one requires
 * of, the name of a pipe, then the title of; ignoring case. Each of those only counts when the one before found nothing,
 * so that a title does not stand in the way of a class. A name several entries have is an error that lists them.
 *
 * With `input`, the answer is not the entry but the values of that input (by name or alias) that contain every word of
 * `match`, all of them without `match`: the way to see past the cut of a large union.
 */
export function getComponent(
    catalogs: DiscoveredCatalog[],
    { name, library, input, match }: { name: string; library?: string; input?: string; match?: string }
): ComponentResult | InputValuesResult | ToolError {
    const entry = findEntry(catalogs, name, library);

    if (isToolError(entry)) return entry;
    if (input !== undefined) return valuesOf(entry, input, match);
    if (match !== undefined) return { error: 'match narrows the values of one input: give input as well, the name of the input whose values you want.' };

    return resultOf(entry);
}

function findEntry(catalogs: DiscoveredCatalog[], name: string, library: string | undefined): Entry | ToolError {
    const scoped = catalogsOfLibrary(catalogs, library);

    if (isToolError(scoped)) return scoped;
    if (scoped.length === 0) return { error: 'No catalogs were found, so there is nothing to look up. See the instructions of this server for how a library gets one.' };

    const wanted = name.trim().toLowerCase();
    const entries = entriesOf(scoped);

    for (const namesOf of [classNames, selectorNames, titleNames]) {
        const found = entries.filter((entry) => namesOf(entry).some((candidate) => candidate.toLowerCase() === wanted));

        if (found.length === 1) return found[0];
        if (found.length > 1) {
            // Classes of the same name differ by their selector: in an app, both may be in the one catalog of the app.
            const other = namesOf === classNames ? 'the selector' : 'the class name';

            return {
                error: `"${name}" is the name of ${found.length} entries (see candidates, each with its import path). Call get_component again with ${other} of one, or with library, to pick one.`,
                candidates: found.map(candidateOf)
            };
        }
    }

    const close = search(scoped, { query: name, limit: MAX_SUGGESTIONS });
    const candidates = isToolError(close) ? [] : close.hits.map(({ match: _match, ...candidate }) => candidate);

    return {
        error: `No component, directive, service or pipe is named "${name}". Use search to find the name${candidates.length > 0 ? '; candidates lists the closest entries' : ''}.`,
        candidates
    };
}

/** The values of the input `wanted` (name or alias, ignoring case) of the entry that contain every word of `match`. */
function valuesOf(entry: Entry, wanted: string, match: string | undefined): InputValuesResult | ToolError {
    const withValues = entry.inputs.filter(({ values }) => (values ?? []).length > 0);
    const lower = wanted.trim().toLowerCase();
    const input = withValues.find(({ name, alias }) => [name, alias].some((candidate) => candidate?.toLowerCase() === lower));

    if (input === undefined) {
        const names = withValues.map(({ name, alias }) => alias ?? name);

        return {
            error:
                names.length === 0
                    ? `${entry.className} has no input with values.`
                    : `${entry.className} has no input "${wanted}" with values. The inputs with values are: ${names.join(', ')}.`
        };
    }

    const terms = queryTerms(match ?? '');
    const matching = (input.values ?? []).filter((value) => terms.every((term) => value.toLowerCase().includes(term)));
    const listed = matching.slice(0, MAX_MATCHED_VALUES);
    const cut = matching.length > listed.length;

    return {
        entry: entry.className,
        input: input.alias ?? input.name,
        values: listed,
        total: matching.length,
        ...(cut && {
            note: `Only the first ${listed.length} of ${matching.length} values are listed. ${terms.length > 0 ? 'Add more words to match' : 'Give match, the words a value contains,'} to narrow them.`
        })
    };
}

function classNames({ className }: Entry): string[] {
    return [className];
}

/**
 * Every entry of the selector list, the attributes an entry requires without their brackets (`libTooltip` for
 * `[libTooltip]`, `libInput` for `input[libInput]`), and a pipe's name. An attribute in `:not()` is one the element must
 * not have, so it names nothing.
 */
function selectorNames({ selector, pipeName }: Entry): string[] {
    const entries = (selector ?? '').split(',').map((entry) => entry.trim());
    const attributes = entries.flatMap((entry) => [...entry.replace(/:not\([^)]*\)/g, '').matchAll(/\[([^\]=]+)\]/g)].map((match) => match[1].trim()));

    return [...(selector === undefined ? [] : [selector.trim()]), ...entries, ...attributes, ...(pipeName === undefined ? [] : [pipeName])].filter(
        (entry) => entry !== ''
    );
}

function titleNames({ title }: Entry): string[] {
    return [title];
}

function resultOf({ library, kind, source, catalog }: Entry): ComponentResult {
    return { library, kind, ...(kind === 'component' || kind === 'directive' ? cutUnions(source as CatalogComponent) : source), types: linkedTypes(catalog, source) };
}

/**
 * The types of the catalog that `source` reaches: those named in the `links` of any type reference in it (an input's
 * type, an output's payload, the parameters and return types of methods, the setup of a service or pipe, the parts),
 * then those that these types link to in turn, each once, in the order they are first reached. An id the catalog has
 * no type for is skipped.
 */
function linkedTypes(catalog: PrismCatalog, source: object): CatalogType[] {
    const byId = new Map((catalog.types ?? []).map((type) => [type.id, type]));
    const queue = linksIn(source);
    const reached = new Map<string, CatalogType>();

    for (let i = 0; i < queue.length; i++) {
        const type = byId.get(queue[i]);

        if (type === undefined || reached.has(type.id)) continue;

        reached.set(type.id, type);
        queue.push(...linksIn(type));
    }
    return [...reached.values()];
}

/** The ids in every `links` array inside `value`, in the order they are met. */
function linksIn(value: unknown, ids: string[] = []): string[] {
    if (Array.isArray(value)) {
        for (const item of value) linksIn(item, ids);
    } else if (typeof value === 'object' && value !== null) {
        for (const [key, child] of Object.entries(value)) {
            if (key === 'links' && Array.isArray(child)) ids.push(...child.filter((id): id is string => typeof id === 'string'));
            else linksIn(child, ids);
        }
    }
    return ids;
}

/** The component with the unions of its inputs, and of its parts' inputs, cut to {@link MAX_UNION_VALUES}. The catalog's own objects stay as they are. */
function cutUnions(component: CatalogComponent): CatalogComponent {
    return {
        ...component,
        inputs: (component.inputs ?? []).map((input) => cutInput(input, component.className)),
        ...(component.parts !== undefined && { parts: component.parts.map(cutUnions) })
    };
}

/** `className` is the entry that has the input, which a part is of its own: the note names it, so that the agent asks that one. */
function cutInput(input: CatalogInput, className: string): CutInput {
    const { values } = input;

    if (values === undefined || values.length <= MAX_UNION_VALUES) return input;

    return {
        ...input,
        values: values.slice(0, MAX_UNION_VALUES),
        valuesTotal: values.length,
        valuesNote: `Only the first ${MAX_UNION_VALUES} of ${values.length} values are listed. To find the others, call get_component with name \`${className}\`, input "${input.alias ?? input.name}" and match: the words a value contains.`
    };
}
