import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Folders that hold no source of a library: dependencies, build and test output and the catalog cache. Every folder
 * whose name starts with a dot is skipped as well: tool caches such as `.angular` and `.nx`, and `.git` and `.claude`,
 * which can hold whole checkouts of the workspace.
 */
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'tmp', 'coverage', 'ng-prism-cache']);

/**
 * The files below `dir`, folder by folder: a folder's own files first, then its subfolders, each sorted by name. It
 * skips {@link SKIPPED_DIRS} and dot-folders, and does not follow symlinks. `maxDepth` is how many folders below `dir`
 * it looks into (`0`: `dir` alone). A folder that cannot be read counts as empty.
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
        if (entry.isDirectory() && !SKIPPED_DIRS.has(entry.name) && !entry.name.startsWith('.')) yield* walkFiles(join(dir, entry.name), maxDepth, depth + 1);
    }
}
