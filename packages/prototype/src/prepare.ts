import type { AppCatalog } from '@ng-prism/core/app-scan';
import { type AngularProject, PrototypeSetupError, readAngularProject } from './app/angular-project.js';
import { readPrototypeConfig } from './app/prototype-config.js';
import { loadToolchain, type Toolchain } from './app/toolchain.js';
import { prepareWorkDir, type WorkDir } from './app/work-dir.js';
import type { PrototypeCompiler } from './compile/prototype-compiler.js';
import { createRebuildingCompiler } from './compile/rebuilding-compiler.js';
import { buildRuntime, type Runtime } from './compile/runtime.js';
import type { PrototypeConfigStatic } from './shared/prototype-config.types.js';
import { appCatalogSource } from './sources/app-source.js';
import { type ComponentSource, librarySources } from './sources/component-source.js';

/** The app, ready for prototypes: what the server read of it, the runtime and the compiler. */
export interface Prepared {
    project: AngularProject;
    toolchain: Toolchain;
    config: PrototypeConfigStatic;
    workDir: WorkDir;
    /** The libraries whose components a prototype can use. */
    sources: ComponentSource[];
    /** The catalog of the app's own components; not set when the scan failed, which a warning says. */
    appCatalog: AppCatalog | undefined;
    runtime: Runtime;
    /** Created anew when the app's tsconfig setup changes (see `createRebuildingCompiler`). */
    compiler: PrototypeCompiler;
    /** What the user should know about the setup: libraries left out, styles and assets that did not make it, the scan. */
    warnings: string[];
}

/** One attempt to prepare the app (see `prepare`). */
export interface Preparation {
    /** Resolves when the app is ready for prototypes; rejects with what keeps it from being prepared (a `PrototypeSetupError` for what the user has to fix). */
    ready: Promise<Prepared>;
    /** The catalog of the app as soon as it is scanned, which may be before `ready`; `undefined` until then. */
    appCatalog(): AppCatalog | undefined;
}

/** The preparation of the app for the server: attempts, of which a failed one is followed by the next (see `preparing`). */
export interface Preparing {
    /**
     * The prepared app: the outcome of the attempt that runs or succeeded. After an attempt failed, the next call starts
     * a new one, and every call until that one ends shares it.
     */
    ready(): Promise<Prepared>;
    /** The catalog of the app from the latest attempt that scanned one; `undefined` until one did. */
    appCatalog(): AppCatalog | undefined;
}

/**
 * The preparation of the app, started at once with `start` and started again by the next call after an attempt
 * failed: what keeps the app from being prepared, such as `ng-prism.prototype.ts` that is no literal or a package that is
 * not installed, is fixed in the app's files, and the server goes on without a restart. An attempt that succeeded is
 * kept for the run of the server.
 */
export function preparing(start: () => Preparation): Preparing {
    let current = start();
    let failed = false;
    let catalog: AppCatalog | undefined;

    const watch = (attempt: Preparation): void => {
        attempt.ready.catch(() => {
            if (attempt === current) failed = true;
        });
    };

    watch(current);
    return {
        ready() {
            if (failed) {
                failed = false;
                current = start();
                watch(current);
            }
            return current.ready;
        },
        appCatalog() {
            catalog = current.appCatalog() ?? catalog;
            return catalog;
        }
    };
}

/** What keeps the app from being prepared, as the tools and the view say it: the text of a setup error as it is. */
export function setupFailure(error: unknown): string {
    return error instanceof PrototypeSetupError
        ? error.message
        : `The server could not prepare the app for prototypes: ${error instanceof Error ? error.message : String(error)}`;
}

/**
 * Prepares the app in `root` for prototypes, in the background: reads its build target and the config, loads its
 * toolchain, and then builds the runtime and scans the app's components at the same time. The compiler is created
 * once both are there. A failed scan is no failure of the preparation: the prototypes work without the app's catalog,
 * the catalog tools just do not list the app.
 *
 * `version` is that of @ng-prism/prototype, part of the cache keys.
 */
export function prepare(root: string, project: string | undefined, version: string): Preparation {
    let appCatalog: AppCatalog | undefined;

    const ready = (async (): Promise<Prepared> => {
        // Each step starts after the I/O that waits: a client's `initialize`, sent as the process starts, and the
        // requests after it are answered between the steps, which each hold the main thread for up to a second on a
        // large app (loading the compiler, reading the tsconfig and the caches), and not after all of them.
        await nextTurn();

        const angular = readAngularProject(root, project);
        const toolchain = await loadToolchain(angular.root);

        await nextTurn();

        const config = readPrototypeConfig(angular.root, toolchain.ts);
        const workDir = prepareWorkDir(angular.root);
        const libraries = librarySources(angular.root);
        const scanning = appCatalogSource({ project: angular, ts: toolchain.ts, config, workDir, version }).then(
            (found) => {
                appCatalog = found.catalog;
                return found.warnings;
            },
            (error: unknown) => [`${error instanceof Error ? error.message : String(error)} The catalog tools do not list the app's components.`]
        );

        await nextTurn();

        const [scanWarnings, runtime] = await Promise.all([
            scanning,
            buildRuntime({ project: angular, toolchain, sources: libraries.sources, config, workDir, prototypeVersion: version })
        ]);

        await nextTurn();

        const compiler = createRebuildingCompiler({ project: angular, toolchain, config, workDir, runtime, appCatalog: () => appCatalog });

        return {
            project: angular,
            toolchain,
            config,
            workDir,
            sources: libraries.sources,
            appCatalog,
            runtime,
            compiler,
            warnings: [...libraries.warnings, ...runtime.warnings, ...scanWarnings]
        };
    })();

    // A preparation that fails before anything waits for it must not end the process as an unhandled rejection:
    // whoever awaits `ready` still gets the error.
    ready.catch(() => undefined);
    return { ready, appCatalog: () => appCatalog };
}

/** Resolves after the I/O that waits has run: what a step of the preparation awaits first. */
function nextTurn(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}
