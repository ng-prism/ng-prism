import { readFileSync } from 'fs';
import { basename, extname, resolve } from 'path';
import type { PrismCatalog } from '../../catalog/index.js';

export interface GuideFile {
    /** The guide's id, and the name of its file in `guides/`. */
    id: string;
    content: string;
}

const MARKDOWN_EXTENSION = '.md';

/**
 * Read the Markdown guides a library lists in `catalog.guides` of its config. A guide's id is its file name without the
 * extension, which is what it is called under `guides/` in the catalog, so two guides must not share a file name. Its
 * title is the first `#` heading, or the id when there is none.
 *
 * @param paths Relative to `configDir`, the directory of the config file.
 */
export function readGuides(paths: string[], configDir: string): { guides: PrismCatalog['guides']; files: GuideFile[] } {
    const guides: PrismCatalog['guides'] = [];
    const files: GuideFile[] = [];
    const listedAs = new Map<string, string>();

    for (const path of paths) {
        if (extname(path).toLowerCase() !== MARKDOWN_EXTENSION) {
            throw new Error(`ng-prism: catalog.guides lists "${path}", which is not a Markdown (${MARKDOWN_EXTENSION}) file.`);
        }

        const fileName = basename(path);
        const id = basename(path, extname(path));
        const duplicate = listedAs.get(fileName);

        if (duplicate !== undefined) {
            throw new Error(
                `ng-prism: catalog.guides lists two guides called "${fileName}" ("${duplicate}" and "${path}"). A guide's file name is its id in the catalog, so rename one of them.`
            );
        }
        listedAs.set(fileName, path);

        const absolute = resolve(configDir, path);
        let content: string;

        try {
            content = readFileSync(absolute, 'utf-8');
        } catch {
            throw new Error(`ng-prism: catalog.guides lists "${path}", but ${absolute} cannot be read. The paths are relative to the directory of the config file.`);
        }

        guides.push({ id, title: firstHeading(content) ?? id, file: `guides/${id}.md` });
        files.push({ id, content });
    }

    return { guides, files };
}

/** The text of the first `#` heading outside a code fence. */
function firstHeading(markdown: string): string | undefined {
    let fence: string | undefined;

    for (const line of markdown.split(/\r?\n/)) {
        const marker = /^ {0,3}(```|~~~)/.exec(line)?.[1];

        if (marker !== undefined) {
            fence = fence === undefined ? marker : fence === marker ? undefined : fence;
            continue;
        }
        if (fence !== undefined) continue;

        const heading = /^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line)?.[1];

        if (heading !== undefined) return heading;
    }
    return undefined;
}
