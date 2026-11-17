import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';

export interface ImportSpecifierOptions {
    /** The absolute folder a relative specifier starts from: where the file that imports lives. */
    importFrom: string;
    /** `compilerOptions.paths` of the app. */
    paths?: Readonly<Record<string, readonly string[]>>;
    /** `compilerOptions.baseUrl` of the app, absolute. */
    baseUrl?: string;
    /**
     * The absolute folder the targets of `paths` are relative to when there is no `baseUrl`: the folder of the tsconfig
     * that sets `paths`, which TypeScript keeps as the internal `pathsBasePath` of the parsed options.
     */
    pathsBasePath?: string;
}

/**
 * The module specifier a file of the app is imported by, without the file's extension and without a trailing `/index`:
 * the shortest `paths` alias that points to the file, else its path below `baseUrl`, else its path relative to
 * `importFrom`, which starts with `./` or `../`.
 */
export function importSpecifier(targetFile: string, { importFrom, paths, baseUrl, pathsBasePath }: ImportSpecifierOptions): string {
    const file = withoutExtension(toPosix(targetFile));
    // The folder of an index file is what an import names; the file itself is the fallback when the folder cannot be named.
    const module = basename(file) === 'index' ? dirname(file) : file;
    const pathsBase = baseUrl ?? pathsBasePath;
    const alias = paths && pathsBase !== undefined ? shortest(aliasesFor(module === file ? [file] : [module, file], paths, pathsBase)) : undefined;

    if (alias !== undefined) return alias;

    if (baseUrl !== undefined) {
        const below = [module, file].map((candidate) => toPosix(relative(baseUrl, candidate))).find(isBelow);

        if (below !== undefined) return below;
    }

    const fromImporter = toPosix(relative(importFrom, module)) || toPosix(relative(importFrom, file));

    return fromImporter === '..' || fromImporter.startsWith('../') ? fromImporter : `./${fromImporter}`;
}

/**
 * Every specifier a `paths` entry turns into one of `candidates`, read backwards: a target with a `*` matches a
 * candidate that starts and ends like it, and the key takes what the `*` stands for; a target without one has to be
 * the candidate itself. A target's own `.ts` extension does not count, since TypeScript adds it when it resolves.
 */
function aliasesFor(candidates: readonly string[], paths: Readonly<Record<string, readonly string[]>>, pathsBase: string): string[] {
    const aliases: string[] = [];

    for (const [key, targets] of Object.entries(paths)) {
        const keyStar = key.indexOf('*');

        for (const target of targets) {
            const absolute = toPosix(resolve(pathsBase, target));
            const star = absolute.indexOf('*');

            for (const candidate of candidates) {
                if (star < 0) {
                    if (keyStar < 0 && withoutExtension(absolute) === candidate) aliases.push(key);
                    continue;
                }

                const prefix = absolute.slice(0, star);
                const suffix = withoutExtension(absolute.slice(star + 1));
                const matched = candidate.length > prefix.length + suffix.length && candidate.startsWith(prefix) && candidate.endsWith(suffix);

                if (matched && keyStar >= 0)
                    aliases.push(key.slice(0, keyStar) + candidate.slice(prefix.length, candidate.length - suffix.length) + key.slice(keyStar + 1));
            }
        }
    }

    return aliases;
}

function shortest(specifiers: readonly string[]): string | undefined {
    return [...specifiers].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
}

/** A path relative to `baseUrl` that a bare specifier can name: inside it, and not the folder itself. */
function isBelow(path: string): boolean {
    return path !== '' && path !== '..' && !path.startsWith('../') && !isAbsolute(path);
}

function withoutExtension(path: string): string {
    return path.replace(/\.tsx?$/, '');
}

function toPosix(path: string): string {
    return path.replace(/\\/g, '/');
}
