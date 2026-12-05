import type { ApiTypeDoc } from '../../plugin/service.types.js';

/**
 * The id of a type in a catalog. Unlike the id on the page of a component, service or pipe, which is the name unless
 * two types on that page share it, this one is unique across the library, because the types of every page share one
 * list.
 */
export function catalogTypeId(type: Pick<ApiTypeDoc, 'name' | 'importPath'>): string {
    return `${type.name}@${type.importPath}`;
}

/** The catalog id of each type on a page, by the id it has there. */
export function catalogTypeIds(pageTypes: readonly ApiTypeDoc[]): ReadonlyMap<string, string> {
    return new Map(pageTypes.map((type) => [type.id, catalogTypeId(type)]));
}

/**
 * `value`, a part of a page's API, as a copy with every `ApiTypeRef.links` moved from page ids to catalog ids. A link
 * the page does not list is dropped: it would point nowhere in the catalog either, and a reader looks each one up.
 *
 * It walks the value instead of knowing each shape, so a field that carries a type ref later needs no change here:
 * nothing but `ApiTypeRef` has a `links` key.
 */
export function remapTypeLinks<T>(value: T, ids: ReadonlyMap<string, string>): T {
    if (Array.isArray(value)) return value.map((item) => remapTypeLinks(item, ids)) as T;
    if (value === null || typeof value !== 'object') return value;

    const copy: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(value)) {
        if (key === 'links' && Array.isArray(entry)) {
            const links = entry.flatMap((link: string) => ids.get(link) ?? []);

            if (links.length > 0) copy[key] = links;
        } else {
            copy[key] = remapTypeLinks(entry, ids);
        }
    }
    return copy as T;
}
