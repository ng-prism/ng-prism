import { dirname, join } from 'node:path';
import type { CatalogSetup } from '@ng-prism/core/catalog';
import { findCatalogs } from '@ng-prism/mcp';

/** Where the components of a prototype come from: a library whose catalog the app can read, or the app itself. */
export interface ComponentSource {
    kind: 'library' | 'app';
    name: string;
    /** A library: every entry point of its catalog, which the runtime of a prototype loads. The app: none, its code is bundled per prototype. */
    runtimeModules: string[];
    /** What the app has to provide at the top level for the components to work, in the order given. */
    setup: CatalogSetup[];
    /** Global stylesheets of the source, as absolute paths. */
    styles: string[];
    /** A library: the `catalog.json` it was read from, absolute, which the cache of the runtime watches. */
    catalogFile?: string;
}

/**
 * The libraries an app can use in a prototype: those with a catalog in `node_modules`. A library of the workspace, whose
 * catalog a target writes from its sources, is left out with a warning, as are the catalogs the discovery skips.
 */
export function librarySources(root: string): { sources: ComponentSource[]; warnings: string[] } {
    const found = findCatalogs(root);
    const sources: ComponentSource[] = [];
    const warnings = [...found.warnings, ...(found.rootWarning === undefined ? [] : [found.rootWarning])];

    for (const { catalog, source, dir } of found.catalogs) {
        const name = catalog.library.name;

        if (source === 'workspace') {
            warnings.push(`${name}: libraries from the workspace's own sources are not supported yet, so its components are left out of the prototypes.`);
            continue;
        }

        // The catalog sits in `<package>/ng-prism/`, and its styles are paths inside the published package.
        const packageDir = dirname(dir);

        sources.push({
            kind: 'library',
            name,
            runtimeModules: catalog.entryPoints.map((entryPoint) => entryPoint.importPath),
            setup: catalog.setup ?? [],
            styles: (catalog.styles ?? []).map((path) => join(packageDir, path)),
            catalogFile: join(dir, 'catalog.json')
        });
    }
    return { sources, warnings };
}
