import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** The files at the root of an Angular CLI or an Nx workspace. */
const WORKSPACE_FILES = ['angular.json', 'nx.json'];

/**
 * The folder to look for catalogs in: `root` (`--root`) as given, relative to `cwd`. Without one, the nearest folder
 * from `cwd` up that holds an `angular.json` or `nx.json`, else the nearest that holds a `package.json`, else `cwd`
 * itself. A client starts the server in the folder it was started in, which may be any folder of the app; and a library
 * of a workspace has a `package.json` of its own, which is why the root of the workspace above it wins.
 */
export function findRoot({ cwd, root }: { cwd: string; root?: string }, exists: (path: string) => boolean = existsSync): string {
    if (root !== undefined) return resolve(cwd, root);

    const folders = foldersUp(resolve(cwd));
    const holds = (files: string[]) => folders.find((dir) => files.some((file) => exists(join(dir, file))));

    return holds(WORKSPACE_FILES) ?? holds(['package.json']) ?? folders[0];
}

/** Whether `dir` is the folder of an app or a workspace: one with a `package.json`, `angular.json` or `nx.json`. */
export function isProjectFolder(dir: string, exists: (path: string) => boolean = existsSync): boolean {
    return [...WORKSPACE_FILES, 'package.json'].some((file) => exists(join(dir, file)));
}

/** `dir` and every folder above it, up to the root of the file system. */
function foldersUp(dir: string): string[] {
    const folders = [dir];

    for (let parent = dirname(dir); parent !== folders[folders.length - 1]; parent = dirname(parent)) folders.push(parent);
    return folders;
}
