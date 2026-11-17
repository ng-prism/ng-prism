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
    /** The libraries, from their catalogs: entry points, setup and styles. */
    sources: ComponentSource[];
    /** The global stylesheets, absolute, in order. */
    styleFiles: string[];
    zone: boolean;
    angularVersion: string;
    /** The version of @ng-prism/prototype, whose runtime code may differ from one release to the next. */
    prototypeVersion: string;
}

const LOCKFILES = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'];

/** `runtime-<sha256>.json` */
const CACHE_FILE = /^runtime-[\da-f]{64}\.json$/;

/**
 * The key of the runtime that `input` builds: a SHA-256 of the app's lockfile (any installed or updated package changes
 * it), the sources from the catalogs, the path and modification time of each global stylesheet, `zone`, the Angular
 * and the package version. A stylesheet that the global ones load (a partial) is no part of it.
 */
export function runtimeCacheKey(input: RuntimeCacheKeyInput): string {
    return sha256(
        JSON.stringify({
            lockfiles: LOCKFILES.map((name) => contentHash(join(input.root, name))),
            sources: input.sources,
            styles: input.styleFiles.map((file) => [file, modified(file)]),
            zone: input.zone,
            angularVersion: input.angularVersion,
            prototypeVersion: input.prototypeVersion
        })
    );
}

/** The runtime cached under `key` in `cacheDir`, or `undefined` when there is none or the file is no runtime. */
export function readCachedRuntime(cacheDir: string, key: string): CachedRuntime | undefined {
    try {
        const value: unknown = JSON.parse(readFileSync(join(cacheDir, fileName(key)), 'utf-8'));

        return isCachedRuntime(value) ? value : undefined;
    } catch {
        return undefined;
    }
}

/** Caches `runtime` under `key` in `cacheDir` and removes the runtimes cached there before: only the newest is used. */
export function writeCachedRuntime(cacheDir: string, key: string, runtime: CachedRuntime): void {
    const name = fileName(key);

    for (const old of readdirSync(cacheDir)) {
        if (old !== name && CACHE_FILE.test(old)) rmSync(join(cacheDir, old), { force: true });
    }
    writeFileSync(join(cacheDir, name), JSON.stringify(runtime));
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
        strings('bundledPackages') &&
        strings('warnings')
    );
}
