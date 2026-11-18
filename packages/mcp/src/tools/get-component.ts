import type { CatalogComponent, CatalogInput, PrismCatalog } from '@ng-prism/core/catalog';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';
import { candidateOf, catalogsOfLibrary, entriesOf, type Entry, type EntryKind, isToolError, type ToolError } from './entries.js';
import { search } from './search.js';

/** How many values of a union input `get_component` lists; a union with more is cut here and says how many it has. */
export const MAX_UNION_VALUES = 30;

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

/**
 * The entry that `name` is the class of, then the selector, an entry of the selector list or an attribute one requires
 * of, the name of a pipe, then the title of; ignoring case. Each of those only counts when the one before found nothing,
 * so that a title does not stand in the way of a class. A name several entries have is an error that lists them.
 */
export function getComponent(catalogs: DiscoveredCatalog[], { name, library }: { name: string; library?: string }): ComponentResult | ToolError {
    const scoped = catalogsOfLibrary(catalogs, library);

    if (isToolError(scoped)) return scoped;
    if (scoped.length === 0) return { error: 'No catalogs were found, so there is nothing to look up. See the instructions of this server for how a library gets one.' };

    const wanted = name.trim().toLowerCase();
    const entries = entriesOf(scoped);

    for (const namesOf of [classNames, selectorNames, titleNames]) {
        const found = entries.filter((entry) => namesOf(entry).some((candidate) => candidate.toLowerCase() === wanted));

        if (found.length === 1) return resultOf(found[0]);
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
        inputs: (component.inputs ?? []).map(cutInput),
        ...(component.parts !== undefined && { parts: component.parts.map(cutUnions) })
    };
}

function cutInput(input: CatalogInput): CutInput {
    const { values } = input;

    if (values === undefined || values.length <= MAX_UNION_VALUES) return input;

    return {
        ...input,
        values: values.slice(0, MAX_UNION_VALUES),
        valuesTotal: values.length,
        valuesNote: `Only the first ${MAX_UNION_VALUES} of ${values.length} values are listed. To check a value, call search with it: a hit names the input that takes it.`
    };
}
