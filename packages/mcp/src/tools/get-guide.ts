import { readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';
import { catalogsOfLibrary, isToolError, type ToolError } from './entries.js';

/**
 * The Markdown of a guide of the library, read from `<catalog folder>/<file>` of the guide the catalog lists under `id`.
 * Only a guide the catalog lists is read, and only from inside the catalog's folder: the file name of a hand-edited
 * catalog does not lead anywhere else.
 */
export function getGuide(catalogs: DiscoveredCatalog[], { library, id }: { library: string; id: string }): string | ToolError {
    const found = catalogsOfLibrary(catalogs, library);

    if (isToolError(found)) return found;

    const { catalog, dir } = found[0];
    const guides = (catalog.guides ?? []).map(({ id: guideId, title }) => ({ id: guideId, title }));

    if (guides.length === 0) return { error: `${catalog.library.name} has no guides.`, guides };

    const guide = (catalog.guides ?? []).find((candidate) => candidate.id === id);

    if (guide === undefined) return { error: `${catalog.library.name} has no guide with the id "${id}". The ids it has are listed in \`guides\`.`, guides };

    const path = resolve(dir, guide.file);
    const fromDir = relative(resolve(dir), path);

    if (fromDir === '..' || fromDir.startsWith(`..${sep}`) || isAbsolute(fromDir)) {
        return { error: `The file of the guide "${id}" (${guide.file}) lies outside the folder of the catalog and is not read.` };
    }

    try {
        return readFileSync(path, 'utf-8');
    } catch (error) {
        return { error: `The guide "${id}" is listed by the catalog, but its file cannot be read (${error instanceof Error ? error.message : String(error)}).` };
    }
}
