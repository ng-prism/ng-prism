import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ComponentSource } from '../sources/component-source.js';
import type { Runtime } from './runtime.js';

/** A runtime as the cache keeps it: everything but whether it came from there. */
export type CachedRuntime = Omit<Runtime, 'fromCache'>;

/** What a runtime is built from, as far as it can change between two starts of the server. */
export interface RuntimeCacheKeyInput {
    /** The app root, with the lockfile. */
    root: string;
    /** The libraries, from their catalogs: entry points, setup and styles, and the catalog file. */
    sources: ComponentSource[];
    /** The global stylesheets, absolute, in order. */
    styleFiles: string[];
    /** `stylePreprocessorOptions.includePaths` of the build target, where Sass looks for what the stylesheets load. */
    includePaths: string[];
    /** The `polyfills` of the build target (see `AngularProject.polyfills`); the files they load are inputs of the cache entry. */
    polyfills: string[];
    angularVersion: string;
    /** The version of @ng-prism/prototype, whose runtime code may differ from one release to the next. */
    prototypeVersion: string;
}

/** What the file of a cached runtime holds: the runtime, and every stylesheet it read with its modification time. */
interface CacheEntry {
    runtime: CachedRuntime;
    inputs: [path: string, modified: number | null][];
}

const LOCKFILES = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'];

/** `runtime-<sha256>.json` */
const CACHE_FILE = /^runtime-[\da-f]{64}\.json$/;

/**
 * The key of the runtime that `input` builds: a SHA-256 of the app's lockfile (any installed or updated package changes
 * it), the sources, the content and modification time of each source's catalog, the path and modification time of
 * each global stylesheet, the include paths, the polyfills, the Angular and the package version. The stylesheets that the
 * global ones load (partials) are not known before Sass ran, nor the files of the app that the polyfills load before
 * they are bundled: the cache entry keeps them (see {@link readCachedRuntime}).
 */
export function runtimeCacheKey(input: RuntimeCacheKeyInput): string {
    return sha256(
        JSON.stringify({
            lockfiles: LOCKFILES.map((name) => contentHash(join(input.root, name))),
            sources: input.sources,
            catalogs: input.sources.map(({ catalogFile }) => (catalogFile === undefined ? null : [contentHash(catalogFile), modified(catalogFile)])),
            styles: input.styleFiles.map((file) => [file, modified(file)]),
            includePaths: input.includePaths,
            polyfills: input.polyfills,
            angularVersion: input.angularVersion,
            prototypeVersion: input.prototypeVersion
        })
    );
}

/**
 * The runtime cached under `key` in `cacheDir`, or `undefined` when there is none, the file is no cache entry, or a
 * file it read changed since (a partial that a global stylesheet loads, a file of the polyfills, edited or removed).
 */
export function readCachedRuntime(cacheDir: string, key: string): CachedRuntime | undefined {
    try {
        const value: unknown = JSON.parse(readFileSync(join(cacheDir, fileName(key)), 'utf-8'));

        return isCacheEntry(value) && value.inputs.every(([path, time]) => modified(path) === time) ? value.runtime : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Caches `runtime` under `key` in `cacheDir`, with the modification time of each of `inputs` (the stylesheets and the
 * files of the polyfills that the build read), and removes the runtimes cached there before: only the newest is used.
 */
export function writeCachedRuntime(cacheDir: string, key: string, runtime: CachedRuntime, inputs: string[]): void {
    const name = fileName(key);
    const entry: CacheEntry = { runtime, inputs: [...new Set(inputs)].map((path) => [path, modified(path)]) };

    for (const old of readdirSync(cacheDir)) {
        if (old !== name && CACHE_FILE.test(old)) rmSync(join(cacheDir, old), { force: true });
    }
    writeFileSync(join(cacheDir, name), JSON.stringify(entry));
}

function fileName(key: string): string {
    return `runtime-${key}.json`;
}

function sha256(content: string | Buffer): string {
    return createHash('sha256').update(content).digest('hex');
}

function contentHash(file: string): string | null {
    try {
        return sha256(readFileSync(file));
    } catch {
        return null;
    }
}

function modified(file: string): number | null {
    try {
        return statSync(file).mtimeMs;
    } catch {
        return null;
    }
}

function isCacheEntry(value: unknown): value is CacheEntry {
    if (typeof value !== 'object' || value === null) return false;

    const { runtime, inputs } = value as Record<string, unknown>;

    return (
        isCachedRuntime(runtime) &&
        Array.isArray(inputs) &&
        inputs.every((input) => Array.isArray(input) && typeof input[0] === 'string' && (typeof input[1] === 'number' || input[1] === null))
    );
}

function isCachedRuntime(value: unknown): value is CachedRuntime {
    if (typeof value !== 'object' || value === null) return false;

    const runtime = value as Record<string, unknown>;
    const strings = (key: string): boolean => Array.isArray(runtime[key]) && (runtime[key] as unknown[]).every((entry) => typeof entry === 'string');

    return (
        typeof runtime['js'] === 'string' &&
        typeof runtime['css'] === 'string' &&
        typeof runtime['zone'] === 'boolean' &&
        strings('modules') &&
        strings('files') &&
        strings('commonjs') &&
        strings('bundledPackages') &&
        strings('warnings') &&
        Array.isArray(runtime['dropped']) &&
        (runtime['dropped'] as unknown[]).every(
            (entry) =>
                typeof entry === 'object' &&
                entry !== null &&
                typeof (entry as Record<string, unknown>)['module'] === 'string' &&
                typeof (entry as Record<string, unknown>)['reason'] === 'string'
        )
    );
}
