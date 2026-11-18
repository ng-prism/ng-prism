import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';
import type { BuilderContext } from '@angular-devkit/architect';
import type { CatalogLocalInfo, PrismCatalog } from '../../catalog/index.js';
import { loadConfig } from '../config-loader/config-loader.js';
import { nestParts } from '../plugin-runner/nest-parts.js';
import { createPipelineState, findLibraryRoot, isDirectory, type PrismPipelineOptions, resolveEntryPoints, scanEntryPoints } from '../shared/prism-pipeline.js';
import { resolveCacheDir } from '../shared/resolve-cache-dir.js';
import { buildCatalog } from './build-catalog.js';
import { checkSetup } from './check-setup.js';
import { checkPackageFiles } from './package-files.js';
import { type GuideFile, readGuides } from './read-guides.js';
import { readTokens } from './read-tokens.js';
import type { CatalogBuilderSchema } from './schema.js';

export interface CatalogResult {
    catalog: PrismCatalog;
    /** The library's package folder, whose `ng-prism/` the catalog was written into. Not set when there was none to write into. */
    packageDir?: string;
    /** `<cacheDir>/<prismProject>`, where the copy for the workspace is. */
    cacheDir: string;
}

/**
 * Scan the library and write its catalog: into `ng-prism/` of the package folder, which is what the library publishes,
 * and into the cache, where the MCP server finds it in the workspace. It reads what the catalog needs whatever the
 * plugins in the config ask for, and runs none of their hooks, so the catalog does not depend on the styleguide's
 * plugins. The styleguide's `prism-manifest.ts` is not touched: a running `serve` would rebuild over it.
 */
export async function runCatalog(options: CatalogBuilderSchema, context: BuilderContext): Promise<CatalogResult> {
    const { workspaceRoot } = context;
    const configFile = options.configFile ?? 'ng-prism.config.ts';
    const absoluteEntryPoint = join(workspaceRoot, options.entryPoint);
    const libraryRoot = isDirectory(absoluteEntryPoint) ? absoluteEntryPoint : findLibraryRoot(absoluteEntryPoint);
    const packageJson = libraryRoot === undefined ? undefined : readJsonIfPresent(join(libraryRoot, 'package.json'));
    // Apps import the library by the name of its package. The import path only labels the entry points: the scan resolves the entry files.
    const libraryImportPath = options.libraryImportPath ?? text(packageJson?.['name']) ?? options.libraryProject ?? options.prismProject;
    const pipelineOptions: PrismPipelineOptions = { entryPoint: options.entryPoint, libraryImportPath, prismProject: options.prismProject, configFile };

    context.reportStatus('Loading ng-prism config...');
    const config = await loadConfig({ workspaceRoot, configFileName: configFile });

    context.reportStatus('Scanning components...');
    const { entryPoints } = resolveEntryPoints(workspaceRoot, pipelineOptions);

    if (entryPoints.length === 0) {
        throw new Error(`ng-prism: entryPoint "${options.entryPoint}" resolves to no entry file, so there is no catalog to write; see the warning above.`);
    }

    const { components, services, pipes, diagnostics, exportNames } = scanEntryPoints(workspaceRoot, pipelineOptions, createPipelineState(), {
        componentApi: true,
        catalogApi: true,
        services: true,
        pipes: true
    });

    if (config.strictShowcase && diagnostics.length > 0) {
        throw new Error(`ng-prism: strictShowcase is enabled and ${diagnostics.length} @Showcase value(s) were dropped; see the warnings above.`);
    }

    const { guides, files: guideFiles } = readGuides(config.catalog?.guides ?? [], dirname(resolve(workspaceRoot, configFile)));
    const setup = config.catalog?.setup ?? [];
    const setupProblems = checkSetup(setup, exportNames);

    // A setup that names what the library does not export would break every prototype that follows it: no catalog rather than that one.
    if (setupProblems.length > 0) {
        throw new Error(`ng-prism: catalog.setup does not match what the library exports, so there is no catalog to write.\n${setupProblems.join('\n')}`);
    }

    const packageDir = resolvePackageDir(options, workspaceRoot, libraryRoot);
    const styles = checkPackageFiles(config.catalog?.styles ?? [], packageDir, 'catalog.styles');
    const tokenFiles = checkPackageFiles(config.catalog?.tokens ?? [], packageDir, 'catalog.tokens');
    const library = readLibrary(packageJson, libraryImportPath);
    // Tokens are read from the built package, like the styles are checked against it. No sass, no catalog: it stops here, before anything is written.
    const tokens = packageDir === undefined ? { tokens: [], warnings: [] } : await readTokens(tokenFiles.kept, { packageDir, libraryName: library.name });

    for (const warning of [...styles.warnings, ...tokenFiles.warnings, ...tokens.warnings]) context.logger.warn(`⚠ ng-prism: ${warning}`);

    const catalog = buildCatalog({
        manifest: { components: nestParts(components), services, pipes },
        library,
        // The entry point of the package's `.` comes with `primary`, unless it is the one a root ng-package.json without a `dest` names.
        entryPoints: entryPoints.map(({ importPath, primary }) => ({ importPath, primary: primary === true || importPath === libraryImportPath })),
        guides,
        styles: styles.kept,
        setup,
        tokens: tokens.tokens,
        generatorVersion: createRequire(import.meta.url)('@ng-prism/core/package.json').version
    });
    const catalogJson = `${JSON.stringify(catalog, null, 2)}\n`;
    const summary =
        `ng-prism: Wrote catalog with ${catalog.components.length} component(s)` +
        (catalog.services.length > 0 ? `, ${catalog.services.length} service(s)` : '') +
        (catalog.pipes.length > 0 ? `, ${catalog.pipes.length} pipe(s)` : '');

    context.reportStatus('Writing catalog...');

    const published = packageDir !== undefined && existsSync(packageDir);

    if (published) {
        context.logger.info(`${summary} to ${writeCatalogFiles(join(packageDir, 'ng-prism'), catalogJson, guideFiles)}`);
    } else if (packageDir !== undefined) {
        context.logger.info(`ng-prism: ${packageDir} does not exist, so the catalog went to the cache only. Build the library first to publish it with the package.`);
    } else {
        context.logger.info(
            "ng-prism: no package folder is known for the library, so the catalog went to the cache only. Set outputPath, or dest in the ng-package.json at the library's root, to publish it with the package."
        );
    }

    const cacheDir = join(resolveCacheDir(options.cacheDir, workspaceRoot) ?? join(workspaceRoot, 'ng-prism-cache'), options.prismProject);
    const local: CatalogLocalInfo = {
        sourceRoot: libraryRoot ?? dirname(absoluteEntryPoint),
        generatedAt: new Date().toISOString(),
        project: context.target?.project ?? options.libraryProject ?? options.prismProject,
        target: context.target?.target ?? 'prism-catalog'
    };
    const cachePath = writeCatalogFiles(cacheDir, catalogJson, guideFiles);

    writeFileSync(join(cacheDir, 'catalog.local.json'), `${JSON.stringify(local, null, 2)}\n`, 'utf-8');
    context.reportStatus('');
    context.logger.info(`${summary} to ${cachePath}`);

    return { catalog, packageDir: published ? packageDir : undefined, cacheDir };
}

/** The name, version and description of the library's package, which is `libraryImportPath` itself when it has no package.json. */
function readLibrary(packageJson: Record<string, unknown> | undefined, libraryImportPath: string): PrismCatalog['library'] {
    const version = text(packageJson?.['version']);
    const description = text(packageJson?.['description']);

    return {
        name: text(packageJson?.['name']) ?? libraryImportPath,
        ...(version !== undefined && { version }),
        ...(description !== undefined && { description })
    };
}

/** `outputPath`, or the `dest` of the ng-package.json at the library's root, which is where ng-packagr builds the package. */
function resolvePackageDir(options: CatalogBuilderSchema, workspaceRoot: string, libraryRoot: string | undefined): string | undefined {
    if (options.outputPath) return resolve(workspaceRoot, options.outputPath);
    if (libraryRoot === undefined) return undefined;

    const dest = readJsonIfPresent(join(libraryRoot, 'ng-package.json'))?.['dest'];

    return typeof dest === 'string' ? resolve(libraryRoot, dest) : undefined;
}

function text(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined;
}

function readJsonIfPresent(path: string): Record<string, unknown> | undefined {
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>) : undefined;
}

/** Write `catalog.json` and `guides/` into `dir`, and return the path of the catalog. */
function writeCatalogFiles(dir: string, catalogJson: string, guideFiles: GuideFile[]): string {
    const catalogPath = join(dir, 'catalog.json');
    const guidesDir = join(dir, 'guides');

    mkdirSync(dir, { recursive: true });
    // A guide the config no longer lists must not stay behind: the package would publish it.
    rmSync(guidesDir, { recursive: true, force: true });
    writeFileSync(catalogPath, catalogJson, 'utf-8');

    if (guideFiles.length > 0) {
        mkdirSync(guidesDir);
        for (const { id, content } of guideFiles) writeFileSync(join(guidesDir, `${id}.md`), content, 'utf-8');
    }
    return catalogPath;
}
