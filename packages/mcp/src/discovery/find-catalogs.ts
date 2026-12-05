import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import type { PrismCatalog } from '@ng-prism/core/catalog';
import { isProjectFolder } from './find-root.js';
import { isStale } from './staleness.js';
import { walkFiles } from './walk-files.js';

/** The `formatVersion` of the catalog format this version of the package reads in full. */
export const SUPPORTED_FORMAT_VERSION = 1;

/** The builder whose targets write the catalog of a library in the workspace. */
const CATALOG_BUILDER = '@ng-prism/core:catalog';

/** How many folders below the root the search for `project.json` files goes. */
const PROJECT_SEARCH_DEPTH = 6;

export interface DiscoveredCatalog {
    catalog: PrismCatalog;
    /**
     * `npm`: shipped with a dependency in `node_modules`. `workspace`: written by a target of this workspace. `app`: the
     * catalog of the app's own components, which a caller of `createServer` hands in through `extraCatalogs`; discovery
     * itself never returns one.
     */
    source: 'npm' | 'workspace' | 'app';
    /** The folder of `catalog.json`, which the guides are next to. */
    dir: string;
    /** Set when the library changed since the catalog was written; `command` writes it anew. */
    stale?: { command: string };
}

export interface FoundCatalogs {
    catalogs: DiscoveredCatalog[];
    /** What the agent should know about catalogs that were skipped, are missing or are not what this version expects. */
    warnings: string[];
    /** Set when the root is no app or workspace, which is why nothing can be found there: what to do instead. */
    rootWarning?: string;
}

interface CatalogTarget {
    project: string;
    target: string;
    options: Record<string, unknown>;
    /** The file that declares it, relative to the root: `angular.json` or a `project.json`. */
    file: string;
}

type JsonObject = Record<string, unknown>;

/**
 * The catalogs an app can use: those that its dependencies ship (`node_modules/<name>/ng-prism/catalog.json`, for
 * every dependency and devDependency of the `package.json` in `root`) and those that targets of the workspace write
 * (`@ng-prism/core:catalog`, in `angular.json` and in `project.json` files, where the build cache keeps them). A
 * library in both is taken from the workspace.
 *
 * Whatever is wrong with a file ends as a warning, never as an error: a catalog that is not JSON, has no
 * `formatVersion` or names no library is skipped, one with a higher `formatVersion` is read for the fields known here.
 */
export function findCatalogs(root: string): FoundCatalogs {
    const warnings: string[] = [];
    const absoluteRoot = resolve(root);

    // A client may start the server in `/` or a home folder: nothing can be found there, and nothing is looked for.
    if (!isProjectFolder(absoluteRoot)) {
        return {
            catalogs: [],
            warnings,
            rootWarning: `${absoluteRoot} has no package.json, angular.json or nx.json, so it is not the folder of an app or workspace and no catalogs can be found there. Ask the user to start the client in the app or workspace (any folder inside it will do), or to pass --root <folder of the app> to the server.`
        };
    }

    const npm = findNpmCatalogs(absoluteRoot, warnings);
    const workspace = findWorkspaceCatalogs(absoluteRoot, warnings);
    const inWorkspace = new Set(workspace.map(({ catalog }) => catalog.library.name));
    const shadowed = npm.filter(({ catalog }) => inWorkspace.has(catalog.library.name));

    for (const { catalog } of shadowed) {
        warnings.push(`${catalog.library.name} is in node_modules and in the workspace: its catalog is the workspace copy, the one in node_modules is ignored.`);
    }
    return { catalogs: [...workspace, ...npm.filter((found) => !shadowed.includes(found))], warnings };
}

function findNpmCatalogs(root: string, warnings: string[]): DiscoveredCatalog[] {
    const manifest = readJsonObject(join(root, 'package.json'), warnings);
    const names = new Set([...Object.keys(objectOrEmpty(manifest?.['dependencies'])), ...Object.keys(objectOrEmpty(manifest?.['devDependencies']))]);
    const found: DiscoveredCatalog[] = [];

    for (const name of names) {
        const dir = join(root, 'node_modules', name, 'ng-prism');
        // A dependency without a catalog is the rule, not a finding: readCatalog says nothing about a file that is not there.
        const catalog = readCatalog(join(dir, 'catalog.json'), warnings);

        if (catalog !== undefined) found.push({ catalog, source: 'npm', dir });
    }
    return found;
}

function findWorkspaceCatalogs(root: string, warnings: string[]): DiscoveredCatalog[] {
    const runner = existsSync(join(root, 'nx.json')) ? 'npx nx' : 'ng';
    const found: DiscoveredCatalog[] = [];
    // The target that took each folder first: a copy of the workspace below the root declares the same targets again.
    const byDir = new Map<string, string>();

    for (const { project, target, options, file } of findCatalogTargets(root, warnings)) {
        const id = `${project}:${target}`;
        const command = `${runner} run ${id}`;
        const { prismProject, cacheDir } = options;

        if (typeof prismProject !== 'string' || prismProject === '') {
            warnings.push(`The target ${id} has no prismProject option, so its catalog cannot be located.`);
            continue;
        }

        // The builder writes to <cacheDir>/<prismProject>; a relative cacheDir is relative to the workspace root.
        const dir = resolve(root, typeof cacheDir === 'string' && cacheDir !== '' ? cacheDir : 'ng-prism-cache', prismProject);
        const path = join(dir, 'catalog.json');
        const first = byDir.get(dir);
        const named = `${id} (${file})`;

        if (first !== undefined) {
            warnings.push(`The targets ${first} and ${named} both write their catalog to ${dir}: it is read once, for ${first}.`);
            continue;
        }
        byDir.set(dir, named);

        if (!existsSync(path)) {
            warnings.push(`The target ${id} has not written its catalog yet (expected at ${path}). Run \`${command}\` to write it.`);
            continue;
        }

        const catalog = readCatalog(path, warnings);

        if (catalog !== undefined) found.push({ catalog, source: 'workspace', dir, ...(isStale(dir) && { stale: { command } }) });
    }
    return found;
}

/**
 * The targets with the catalog builder: those of `angular.json` at the root, then, in an Nx workspace (`nx.json` at the
 * root), those of every `project.json` below it. An Angular CLI workspace lists all its projects in `angular.json`.
 */
function findCatalogTargets(root: string, warnings: string[]): CatalogTarget[] {
    const found: CatalogTarget[] = [];
    const angular = readJsonObject(join(root, 'angular.json'), warnings);

    for (const [project, config] of Object.entries(objectOrEmpty(angular?.['projects']))) {
        if (isObject(config)) collectCatalogTargets(project, config['architect'] ?? config['targets'], 'angular.json', found);
    }

    if (!existsSync(join(root, 'nx.json'))) return found;

    for (const file of walkFiles(root, PROJECT_SEARCH_DEPTH)) {
        if (basename(file) !== 'project.json') continue;

        const config = readJsonObject(file, warnings);

        if (config !== undefined) {
            collectCatalogTargets(typeof config['name'] === 'string' ? config['name'] : basename(dirname(file)), config['targets'], relative(root, file), found);
        }
    }
    return found;
}

function collectCatalogTargets(project: string, targets: unknown, file: string, found: CatalogTarget[]): void {
    for (const [target, config] of Object.entries(objectOrEmpty(targets))) {
        if (isObject(config) && (config['builder'] === CATALOG_BUILDER || config['executor'] === CATALOG_BUILDER)) {
            found.push({ project, target, options: objectOrEmpty(config['options']), file });
        }
    }
}

/** The catalog in the file at `path`, or `undefined` and a warning when it cannot be used. */
function readCatalog(path: string, warnings: string[]): PrismCatalog | undefined {
    const value = readJson(path, warnings);

    if (value === undefined) return undefined;

    const formatVersion = isObject(value) ? value['formatVersion'] : undefined;

    if (!isObject(value) || typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1) {
        warnings.push(`${path} has no valid formatVersion, so it is no catalog this reader can use and is skipped. Write it anew with a current @ng-prism/core.`);
        return undefined;
    }

    const library = value['library'];

    if (!isObject(library) || typeof library['name'] !== 'string') {
        warnings.push(`${path} names no library (library.name) and is skipped.`);
        return undefined;
    }

    if (formatVersion > SUPPORTED_FORMAT_VERSION) {
        warnings.push(
            `${path} has formatVersion ${formatVersion}, but this @ng-prism/mcp reads ${SUPPORTED_FORMAT_VERSION}: it uses the fields it knows. Update @ng-prism/mcp to read all of it.`
        );
    }
    return value as unknown as PrismCatalog;
}

/** The parsed file at `path`; `undefined` when there is none, and, with a warning, when it cannot be read or parsed. */
function readJson(path: string, warnings: string[]): unknown {
    if (!existsSync(path)) return undefined;

    let text: string;

    try {
        text = readFileSync(path, 'utf-8');
    } catch (error) {
        warnings.push(`${path} cannot be read (${errorMessage(error)}) and is skipped.`);
        return undefined;
    }

    try {
        return JSON.parse(text);
    } catch (error) {
        warnings.push(`${path} is not valid JSON (${errorMessage(error)}) and is skipped.`);
        return undefined;
    }
}

/** Like {@link readJson}, for a file that has to hold an object. */
function readJsonObject(path: string, warnings: string[]): JsonObject | undefined {
    const value = readJson(path, warnings);

    if (value !== undefined && !isObject(value)) warnings.push(`${path} is not a JSON object and is skipped.`);
    return isObject(value) ? value : undefined;
}

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function objectOrEmpty(value: unknown): JsonObject {
    return isObject(value) ? value : {};
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
