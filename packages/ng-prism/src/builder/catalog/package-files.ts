import { statSync } from 'fs';
import { join } from 'path';

/** A path that starts at the root of a drive or of the file system, with either kind of slash. */
const ABSOLUTE_PATH = /^([/\\]|[A-Za-z]:)/;
/** A path that has a `..` segment, so that it can leave the folder it is relative to. */
const LEAVING_PATH = /(^|[/\\])\.\.([/\\]|$)/;

/**
 * Check files the catalog names by a path inside the published package, such as `catalog.styles`. A path that is
 * absolute or leaves the package is a mistake in the config and stops the run, since no app could ever load it. A path
 * to a file that is not in the package folder (yet, or at all) is left out with a warning instead: the library may not be
 * built when the catalog is written, and a catalog must not name a file an app cannot load.
 *
 * @param paths Relative to the package's root, with forward slashes.
 * @param packageDir The library's package folder, `undefined` when none is known.
 * @param option The config option the paths come from, such as `catalog.styles`, named in every message.
 */
export function checkPackageFiles(paths: readonly string[], packageDir: string | undefined, option: string): { kept: string[]; warnings: string[] } {
    for (const path of paths) {
        if (ABSOLUTE_PATH.test(path) || LEAVING_PATH.test(path)) {
            throw new Error(
                `ng-prism: ${option} lists "${path}", which is not a path inside the package. Paths are relative to the package's root, with no leading "/" and no "..".`
            );
        }
    }

    const kept: string[] = [];
    const warnings: string[] = [];

    for (const path of paths) {
        if (packageDir !== undefined && isFile(join(packageDir, path))) {
            kept.push(path);
        } else {
            const where = packageDir === undefined ? '(no package folder is known)' : `at ${packageDir}`;

            warnings.push(`${option}: ${path} is not in the package ${where}, so apps cannot load it; it is left out.`);
        }
    }

    return { kept, warnings };
}

function isFile(path: string): boolean {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}
