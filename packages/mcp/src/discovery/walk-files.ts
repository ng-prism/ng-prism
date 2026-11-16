import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Folders that hold no source of a library: dependencies, build output, tool caches and the catalog cache. */
const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.git', '.angular', 'ng-prism-cache']);

/**
 * The files below `dir`, folder by folder: a folder's own files first, then its subfolders, each sorted by name. It
 * skips {@link SKIPPED_DIRS} and does not follow symlinks. `maxDepth` is how many folders below `dir` it looks into
 * (`0`: `dir` alone). A folder that cannot be read counts as empty.
 */
export function* walkFiles(dir: string, maxDepth = Infinity, depth = 0): Generator<string> {
    let entries;

    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
        if (entry.isFile()) yield join(dir, entry.name);
    }
    if (depth >= maxDepth) return;

    for (const entry of entries) {
        if (entry.isDirectory() && !SKIPPED_DIRS.has(entry.name)) yield* walkFiles(join(dir, entry.name), maxDepth, depth + 1);
    }
}
