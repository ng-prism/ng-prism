import { readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

/** The `browser` map of a package.json, and the folder it is in. */
interface BrowserScope {
    dir: string;
    map: Record<string, unknown>;
}

/** The browser scope of each folder asked for, for the life of the process (`null`: none). */
const scopes = new Map<string, BrowserScope | null>();

/**
 * Whether the `browser` field of the package around `file` disables it (`"browser": { "./node.js": false }`), as a
 * package does with a file that only runs in Node. esbuild bundles an empty module in its place, but still asks the
 * plugins to load it, at its own path in the `file` namespace like any other file: a plugin that returned its code
 * would bundle the code for Node, whose imports of built-ins a browser build cannot resolve.
 *
 * The map of the nearest package.json above the file that has one applies, as in esbuild, to the file's path relative
 * to it: with or without its extension, or its folder for an index file.
 */
export function disabledInBrowser(file: string): boolean {
    const scope = scopeOf(dirname(file));

    if (scope === null) return false;

    const path = `./${relative(scope.dir, file).split(sep).join('/')}`;
    const withoutExtension = path.replace(/\.[^./]+$/, '');
    const keys = [path, withoutExtension, ...(withoutExtension.endsWith('/index') ? [withoutExtension.slice(0, -'/index'.length)] : [])];

    return keys.some((key) => scope.map[key] === false || scope.map[key.slice(2)] === false);
}

function scopeOf(dir: string): BrowserScope | null {
    const known = scopes.get(dir);

    if (known !== undefined) return known;

    const map = browserMap(dir);
    const parent = dirname(dir);
    const scope = map !== undefined ? { dir, map } : parent === dir ? null : scopeOf(parent);

    scopes.set(dir, scope);
    return scope;
}

/** The `browser` field of the package.json in `dir` when it is a map; a string only names another entry file. */
function browserMap(dir: string): Record<string, unknown> | undefined {
    try {
        const { browser } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as { browser?: unknown };

        return typeof browser === 'object' && browser !== null ? (browser as Record<string, unknown>) : undefined;
    } catch {
        return undefined;
    }
}
