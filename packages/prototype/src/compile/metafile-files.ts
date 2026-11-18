import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Metafile } from 'esbuild';

/**
 * The inputs of an esbuild metafile that are files on disk, by absolute path: not the entry (`<stdin>`, or the name it
 * was given), not a module that a plugin made up (`namespace:path`), and not one that a `browser` field disabled, which
 * esbuild names `(disabled):path` and bundles as an empty module.
 */
export function metafileFiles(metafile: Metafile, root: string): Map<string, Metafile['inputs'][string]> {
    const files = new Map<string, Metafile['inputs'][string]>();

    for (const [input, entry] of Object.entries(metafile.inputs)) {
        if (input.startsWith('<') || /^(?:\([\w-]+\)|[\w-]+):/.test(input)) continue;

        const path = resolve(root, input);

        if (statSync(path, { throwIfNoEntry: false })?.isFile() === true) files.set(path, entry);
    }
    return files;
}
