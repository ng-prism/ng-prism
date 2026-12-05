import { realpathSync } from 'node:fs';

const NODE_MODULES = '/node_modules/';

/**
 * The key of a file in `window.__prism.files` (`Runtime.files`): its real path below the nearest `node_modules`, with
 * forward slashes, such as `@angular/core/fesm2022/_pending_tasks-chunk.mjs`. A prototype bundle resolves each import
 * as usual and takes the file from the runtime when its key is one the runtime holds, so that code that the runtime
 * bundled, such as a chunk that two entry points of a package share, exists once in the page.
 *
 * `undefined` for a file outside `node_modules`.
 */
export function runtimeFileKey(path: string): string | undefined {
    const real = realPath(path).replace(/\\/g, '/');
    const index = real.lastIndexOf(NODE_MODULES);
    const key = index === -1 ? '' : real.slice(index + NODE_MODULES.length);

    return key === '' ? undefined : key;
}

/**
 * The real path of each path asked for, for the life of the process: a bundle asks for every file it loads, and a large
 * app's prototype loads thousands. The links in `node_modules` do not change while the server runs.
 */
const realPaths = new Map<string, string>();

function realPath(path: string): string {
    let real = realPaths.get(path);

    if (real === undefined) {
        try {
            // The system's realpath: Node's own walks the path with an lstat for each of its folders.
            real = realpathSync.native(path);
        } catch {
            real = path;
        }
        realPaths.set(path, real);
    }
    return real;
}
