import { readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { CatalogLocalInfo } from '@ng-prism/core/catalog';
import { walkFiles } from './walk-files.js';

/** What a catalog is built from: the library's code, templates, styles and the markdown its descriptions come from. */
const SOURCE_EXTENSIONS = new Set(['.ts', '.html', '.css', '.md']);

/**
 * Whether the library changed after the catalog in `dir` was written, so that the catalog may describe an older
 * state: a `*.ts`, `*.html`, `*.css` or `*.md` file under the `sourceRoot` of `catalog.local.json` is newer than its
 * `generatedAt`. A catalog without `catalog.local.json` (one from a package in `node_modules`), or with one that does
 * not say, is never stale: there is nothing to compare with.
 */
export function isStale(dir: string): boolean {
    const local = readLocalInfo(dir);

    if (local === undefined) return false;

    const generatedAt = Date.parse(local.generatedAt);

    if (Number.isNaN(generatedAt)) return false;

    for (const file of walkFiles(local.sourceRoot)) {
        if (SOURCE_EXTENSIONS.has(extname(file)) && modifiedAfter(file, generatedAt)) return true;
    }
    return false;
}

function readLocalInfo(dir: string): Pick<CatalogLocalInfo, 'sourceRoot' | 'generatedAt'> | undefined {
    try {
        const info: unknown = JSON.parse(readFileSync(join(dir, 'catalog.local.json'), 'utf-8'));

        if (typeof info !== 'object' || info === null) return undefined;

        const { sourceRoot, generatedAt } = info as Partial<Record<keyof CatalogLocalInfo, unknown>>;

        return typeof sourceRoot === 'string' && typeof generatedAt === 'string' ? { sourceRoot, generatedAt } : undefined;
    } catch {
        return undefined;
    }
}

function modifiedAfter(file: string, time: number): boolean {
    try {
        return statSync(file).mtimeMs > time;
    } catch {
        // Deleted since the walk saw it.
        return false;
    }
}
