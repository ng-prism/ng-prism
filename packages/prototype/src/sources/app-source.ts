import { createHash } from 'node:crypto';
import { type Dirent, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { AppCatalog, ScanAppOptions } from '@ng-prism/core/app-scan';
import type { AngularProject } from '../app/angular-project.js';
import { tsconfigFiles } from '../app/tsconfig-files.js';
import type { WorkDir } from '../app/work-dir.js';
import { distFile } from '../dist-file.js';
import type { PrototypeConfigStatic } from '../shared/prototype-config.types.js';

export interface AppSourceInput {
    project: AngularProject;
    /** The app's TypeScript, which follows the `extends` of its tsconfig for the cache key. */
    ts: typeof import('typescript');
    config: PrototypeConfigStatic;
    workDir: WorkDir;
    /**
     * The version of @ng-prism/prototype: part of the cache key, and the generator the catalog names. The scan of the
     * core is bundled into this package, whose version is the one of the core it was built with.
     */
    version: string;
}

/** The catalog of the app's own components, directives and pipes, with what the scan could not read. */
export interface AppCatalogFound {
    catalog: AppCatalog;
    warnings: string[];
    /** Whether it was read from the cache of the work folder rather than scanned. */
    fromCache: boolean;
}

/** What the worker of the scan is handed (`workerData`): the options of `scanApp`, with the globs of `scan.exclude`. */
export type AppScanRequest = Omit<ScanAppOptions, 'exclude'> & { exclude: string[] };

/** What the worker of the scan answers with. */
export type AppScanReply = { ok: true; catalog: AppCatalog; warnings: string[] } | { ok: false; message: string };

/** The files below `sourceRoot` whose path, time and size go into the cache key: what a component is made of. */
const SOURCE_FILE = /\.(?:ts|html|scss|sass|css)$/;

/** Part of the cache key: changes when the cache file or the scan's options change their shape. */
const CACHE_FORMAT = 1;

const CACHE_FILE = /^app-catalog-[0-9a-f]{64}\.json$/;

/**
 * The catalog of the app, which the catalog tools show as the source `app` beside the libraries: every component,
 * directive and pipe of the program of its build target's tsconfig, but those that `scan.exclude` names (globs relative
 * to the app root), with how a prototype imports each (relative to the work folder, where the prototypes are).
 *
 * The scan reads no API beyond inputs and outputs (`readApi: false`): on a real app that halves both its time and the
 * size of the catalog. It runs in a worker, since it blocks for seconds (5 to 27 on an app with 1,600 components), and
 * the server has to answer meanwhile. Its result is kept in `cache/app-catalog-<key>.json`, the key a SHA-256 of the
 * contents of the tsconfig and the configs it extends, the path, modification time and size of each `.ts`, `.html`,
 * `.scss`, `.sass` and `.css` file below `sourceRoot`, `scan.exclude` and the version of this package. A new scan
 * replaces the cached catalog of an older key; one that cannot be cached is kept, with a warning.
 *
 * @throws Error when the scan fails, with what the scan says.
 */
export async function appCatalogSource(input: AppSourceInput): Promise<AppCatalogFound> {
    const { project, config, workDir, version } = input;
    const request: AppScanRequest = {
        appRoot: project.root,
        tsconfig: project.tsConfig,
        name: project.name,
        importFrom: workDir.work,
        exclude: config.scan.exclude,
        readApi: false,
        generatorVersion: version
    };
    const file = join(workDir.cache, `app-catalog-${cacheKey(input, request)}.json`);
    const cached = readCached(file);

    if (cached !== undefined) return { ...cached, fromCache: true };

    const scanned = await scanInWorker(request);

    try {
        writeCached(workDir.cache, file, scanned);
    } catch (error) {
        // The scan is good without its cache: only the next start takes longer.
        const reason = error instanceof Error ? error.message : String(error);

        return {
            ...scanned,
            warnings: [...scanned.warnings, `The catalog of the app could not be cached in ${workDir.cache} (${reason}): the next start scans the app again.`],
            fromCache: false
        };
    }
    return { ...scanned, fromCache: false };
}

function cacheKey({ project, ts }: AppSourceInput, request: AppScanRequest): string {
    const hash = createHash('sha256').update(JSON.stringify({ format: CACHE_FORMAT, request }));

    for (const config of tsconfigFiles(ts, project.tsConfig).configs) hash.update(`${config}\0${readOrEmpty(config)}\0`);
    for (const file of sourceFiles(project.sourceRoot)) {
        const stats = statSync(file, { throwIfNoEntry: false });

        hash.update(`${file}\0${stats?.mtimeMs ?? ''}\0${stats?.size ?? ''}\n`);
    }
    return hash.digest('hex');
}

/** The sources below `dir`, sorted, without `node_modules` and folders whose name starts with a dot. */
function sourceFiles(dir: string, files: string[] = []): string[] {
    let entries: Dirent[];

    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return files;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
            if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) sourceFiles(path, files);
        } else if (entry.isFile() && SOURCE_FILE.test(entry.name)) {
            files.push(path);
        }
    }
    return files;
}

/** Runs the scan in `dist/app-scan-worker.js`, the core's `scanApp` bundled, and resolves with what it found. */
function scanInWorker(request: AppScanRequest): Promise<Omit<AppCatalogFound, 'fromCache'>> {
    const script = distFile('app-scan-worker.js');

    if (!existsSync(script)) {
        return Promise.reject(new Error(`${fileURLToPath(script)} is missing, which scans the app: build @ng-prism/prototype first (nx build prototype).`));
    }

    return new Promise((resolve, reject) => {
        const worker = new Worker(script, { workerData: request, stdout: true, stderr: true });

        // stdout belongs to the protocol of the server: whatever the scan prints goes to stderr.
        worker.stdout.pipe(process.stderr, { end: false });
        worker.stderr.pipe(process.stderr, { end: false });
        worker.once('message', (reply: AppScanReply) => {
            if (reply.ok) resolve({ catalog: reply.catalog, warnings: reply.warnings });
            else reject(new Error(`The app's components cannot be scanned: ${reply.message}`));
        });
        worker.once('error', (error) => reject(new Error(`The scan of the app's components failed: ${error.message}`)));
        // After a message, the promise is settled and this does nothing.
        worker.once('exit', (code) => reject(new Error(`The scan of the app's components ended without a result (exit code ${code}).`)));
    });
}

function readCached(file: string): Omit<AppCatalogFound, 'fromCache'> | undefined {
    try {
        const { catalog, warnings } = JSON.parse(readFileSync(file, 'utf-8')) as Partial<Omit<AppCatalogFound, 'fromCache'>>;

        return typeof catalog === 'object' && catalog !== null && Array.isArray(catalog.components) && Array.isArray(warnings) ? { catalog, warnings } : undefined;
    } catch {
        return undefined;
    }
}

function writeCached(cache: string, file: string, found: Omit<AppCatalogFound, 'fromCache'>): void {
    for (const name of readdirSync(cache)) {
        if (CACHE_FILE.test(name)) rmSync(join(cache, name), { force: true });
    }
    writeFileSync(file, JSON.stringify(found));
}

function readOrEmpty(file: string): string {
    try {
        return readFileSync(file, 'utf-8');
    } catch {
        return '';
    }
}
