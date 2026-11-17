import type { DiscoveredCatalog, FoundCatalogs } from '../discovery/find-catalogs.js';

export interface LibrarySummary {
    name: string;
    version?: string;
    source: DiscoveredCatalog['source'];
    components: number;
    services: number;
    pipes: number;
    guides: { id: string; title: string }[];
    /** The text of the library's usage rules. */
    rules: string[];
    /** Set when the library changed since its catalog was written; `command` writes it anew. */
    stale?: { command: string };
}

export interface LibrariesResult {
    libraries: LibrarySummary[];
    /** What discovery found wrong with the root, then with catalogs that were skipped, are missing or are not what this version expects. */
    warnings: string[];
}

/** The libraries the catalogs describe, with the counts of what they have and where the catalog is from. */
export function listLibraries({ catalogs, warnings, rootWarning }: FoundCatalogs): LibrariesResult {
    return {
        libraries: catalogs.map(({ catalog, source, stale }) => ({
            name: catalog.library.name,
            ...(catalog.library.version !== undefined && { version: catalog.library.version }),
            source,
            components: (catalog.components ?? []).length,
            services: (catalog.services ?? []).length,
            pipes: (catalog.pipes ?? []).length,
            guides: (catalog.guides ?? []).map(({ id, title }) => ({ id, title })),
            rules: (catalog.rules ?? []).map(({ text }) => text),
            ...(stale !== undefined && { stale })
        })),
        warnings: rootWarning === undefined ? warnings : [rootWarning, ...warnings]
    };
}
