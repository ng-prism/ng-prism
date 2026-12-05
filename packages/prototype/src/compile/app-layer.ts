import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { type AppBundle, type AppBundleInput, bundleApp, type BundledFile } from './bundle-prototype.js';
import type { CompilerMessage } from './diagnostics.js';
import type { LayerFiles } from './esbuild-plugins.js';
import { runtimeFileKey } from './runtime-file-key.js';
import type { Runtime } from './runtime.js';

/**
 * How much of the app's code (bytes of the files a layer would hold) a prototype has to reach for it to use the layer.
 * Below it, the prototype is bundled on its own, which takes a fraction of a second for that little code, and the view
 * need not load a layer that has grown with every large prototype before: a view loads all of it. What only
 * `ng-prism.prototype.ts` reaches, such as the translations it imports, does not count (see `AppLayers.reach`): it would
 * put every prototype on the layer.
 */
export const LAYER_THRESHOLD = 1024 * 1024;

/**
 * The app layer of the prototypes: the app's code that the large prototypes reached so far, bundled once, as the
 * runtime bundles Angular and the libraries once. A prototype that uses an app component can reach much of the app (an
 * NgModule, the stores and services its components inject, the packages only they use); when that is more than
 * {@link LAYER_THRESHOLD}, its bundle takes all of it from the layer, so that it holds little more than its own file.
 * The view loads the runtime, the layer of the prototype, then the prototype's bundle.
 */
export interface AppLayer {
    /** Changes whenever the layer's content changes; the view loads a layer once per version. */
    version: string;
    /**
     * IIFE that registers every file it holds on `window.__prism.app` (by key), taking Angular, the libraries and every
     * runtime file from `window.__prism`. Loaded after the runtime, before a prototype bundle. A file runs when a
     * prototype first takes it, not when the layer loads.
     */
    js: string;
    /** Keys of the files it holds: app sources by their posix path below the app root, node_modules files by `runtimeFileKey`. */
    files: string[];
}

/**
 * A layer, with what a bundle needs to take its files from it (see `globalsPlugin`), and `code`: each file its bundle
 * holds (those it registers, and any they import), by real path, which tells how much of it a prototype reaches.
 */
export interface HeldLayer extends LayerFiles {
    layer: AppLayer;
    code: ReadonlyMap<string, BundledFile>;
}

export type LayerResult = { ok: true; held: HeldLayer } | { ok: false; errors: CompilerMessage[] };

/** The layer of one compiler, in memory: the current one, built anew only when what it holds changes. */
export interface AppLayers {
    /** The layer that holds nothing: what a prototype that does not use the layer is loaded with. */
    readonly empty: AppLayer;
    /** The current layer as it is, without building it anew: what a prototype is first bundled against, to tell what it reaches. */
    peek(): HeldLayer;
    /**
     * How much of the app's code the prototype `from` (its real path) reaches in `bundle`, built against `held`, in bytes:
     * the files it imports, directly or through others, that the bundle holds itself, and those it takes from the layer,
     * with every file of the layer they import; not the prototype itself, which no layer holds, nor the runtime's files.
     * A file that only `ng-prism.prototype.ts`, the other entry of the bundle, imports does not count.
     */
    reach(held: HeldLayer, bundle: Pick<Extract<AppBundle, { ok: true }>, 'files'>, from: string): number;
    /**
     * The current layer: the same as before, or built anew with the same files when the code of one of them changed,
     * such as the code that the compiler emitted for an app file that was edited.
     */
    current(app: AppBundleInput): Promise<LayerResult>;
    /**
     * The current layer with each of `files` it lacks, the files that a bundle against it held itself: a new layer when
     * there is one, the current one otherwise. A prototype's own file is no part of a layer, and a file that has the key
     * of another one in the layer (a second copy of a package) stays with the bundles.
     */
    extend(app: AppBundleInput, files: Iterable<string>): Promise<LayerResult>;
    /** Makes the empty layer the current one, so that the next one holds what the prototypes from now on reach. */
    reset(): void;
}

export interface AppLayersInput {
    /** The app root, real: an app file's key is its path below it. */
    root: string;
    /** The work folder, real, where the prototypes are. */
    work: string;
    /** The runtime that the layer takes Angular, the libraries and their files from. */
    runtime: Pick<Runtime, 'modules' | 'files' | 'commonjs' | 'zone' | 'dropped'>;
}

/**
 * The layer of a compiler (see {@link AppLayers}). It grows as large prototypes reach more of the app: each layer holds
 * every file of the one before, so that the prototypes before stay valid with theirs, and a new one replaces the current
 * layer only when a prototype reaches a file it lacks or the content of one of its files changed. Its version is a hash
 * of the keys and the content of its files (the emitted code of an app file, the modification time and size of any
 * other) and of the runtime it takes from.
 */
export function createAppLayers({ root, work, runtime }: AppLayersInput): AppLayers {
    const runtimeIdentity = sha256(JSON.stringify([runtime.modules, runtime.files, runtime.commonjs, runtime.zone]));
    const emptyVersion = versionOf(new Map(), new Map());
    const empty: AppLayer = { version: emptyVersion, js: `window.__prism.app={version:${JSON.stringify(emptyVersion)},files:{}};\n`, files: [] };
    /** The real path of each file of the current layer, by key, sorted by key. */
    let paths = new Map<string, string>();
    let held = heldLayer(empty, paths, new Set(), new Map());

    function versionOf(files: ReadonlyMap<string, string>, emitted: ReadonlyMap<string, string>): string {
        const hash = createHash('sha256').update(runtimeIdentity);

        for (const [key, path] of files) hash.update(`\0${key}\0`).update(emitted.get(path) ?? stamp(path));
        return hash.digest('hex').slice(0, 16);
    }

    async function layerOf(app: AppBundleInput, files: Map<string, string>): Promise<LayerResult> {
        const version = versionOf(files, app.emitted);

        if (version === held.layer.version) return { ok: true, held };

        const bundle = await bundleApp(app, { contents: layerEntry(files, version), sourcefile: 'ng-prism-app-layer.js' });

        if (!bundle.ok) return bundle;

        const commonjs = new Set([...files].filter(([, path]) => bundle.files.get(path)?.commonjs === true).map(([key]) => key));

        paths = files;
        held = heldLayer({ version, js: bundle.js, files: [...files.keys()] }, files, commonjs, bundle.files);
        return { ok: true, held };
    }

    return {
        empty,
        peek: () => held,
        reach(layer, { files }, from) {
            let bytes = 0;
            const reached = new Set<string>();
            const pending = [from];

            for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
                // A file of the bundle, else one of the layer; a file of the runtime is neither, and its code is no app's.
                const file = files.get(path) ?? layer.code.get(path);

                if (file === undefined || reached.has(path)) continue;
                reached.add(path);
                if (!path.startsWith(work + sep)) bytes += file.bytes;
                pending.push(...file.imports);
            }
            return bytes;
        },
        current: (app) => layerOf(app, paths),
        async extend(app, files) {
            const additions = new Map<string, string>();

            for (const path of files) {
                const key = path.startsWith(work + sep) ? undefined : layerKey(root, path);

                if (key !== undefined && !paths.has(key) && !additions.has(key)) additions.set(key, path);
            }
            return additions.size === 0 ? { ok: true, held } : layerOf(app, sortedByKey([...paths, ...additions]));
        },
        reset() {
            paths = new Map();
            held = heldLayer(empty, paths, new Set(), new Map());
        }
    };
}

/** The key of a file in the layer: its posix path below the app root, or for a file of `node_modules`, its `runtimeFileKey`. */
function layerKey(root: string, path: string): string | undefined {
    return /[\\/]node_modules[\\/]/.test(path) ? runtimeFileKey(path) : relative(root, path).split(sep).join('/');
}

function heldLayer(layer: AppLayer, paths: ReadonlyMap<string, string>, commonjs: ReadonlySet<string>, code: ReadonlyMap<string, BundledFile>): HeldLayer {
    return { layer, keys: new Map([...paths].map(([key, path]) => [path, key])), commonjs, code };
}

/**
 * The entry of a layer: each file by its key, as a getter that requires the file when a prototype first takes it. The
 * layer holds what every prototype so far reached, and the page shows one of them: the code of the others, which may
 * read `localStorage` or register something as its module runs, does not run in its page. esbuild makes each module
 * that is required a function that runs it once (with the modules it imports), and hands an ES module to `require` as
 * an object with its exports as getters, so that they stay live.
 */
function layerEntry(files: ReadonlyMap<string, string>, version: string): string {
    return [
        'const files = {};',
        'function define(key, load) {',
        '    Object.defineProperty(files, key, {',
        '        configurable: true,',
        '        enumerable: true,',
        '        get() {',
        '            const value = load();',
        '            Object.defineProperty(files, key, { value, enumerable: true });',
        '            return value;',
        '        }',
        '    });',
        '}',
        ...[...files].map(([key, path]) => `define(${JSON.stringify(key)}, () => require(${JSON.stringify(path)}));`),
        `window.__prism.app = { version: ${JSON.stringify(version)}, files };`,
        ''
    ].join('\n');
}

/** What tells a change of a file whose code the layer reads from disk: its modification time and size. */
function stamp(path: string): string {
    try {
        const { mtimeMs, size } = statSync(path);

        return `${mtimeMs}:${size}`;
    } catch {
        return 'missing';
    }
}

function sortedByKey(entries: [string, string][]): Map<string, string> {
    return new Map(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function sha256(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}
