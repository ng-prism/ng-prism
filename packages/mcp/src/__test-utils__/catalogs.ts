import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CatalogComponent, CatalogInput, PrismCatalog } from '@ng-prism/core/catalog';
import type { DiscoveredCatalog } from '../discovery/find-catalogs.js';

/** The catalog of test-lib, the demo library of the test workspace, as a copy that a test may change. */
export function testLibCatalog(): PrismCatalog {
    return JSON.parse(readFileSync(join(__dirname, '..', '__fixtures__', 'test-lib.catalog.json'), 'utf-8')) as PrismCatalog;
}

/** The catalog of fixture-lib, which has four design tokens and no entries, as a copy that a test may change. */
export function tokensCatalog(): PrismCatalog {
    return JSON.parse(readFileSync(join(__dirname, '..', '__fixtures__', 'tokens.catalog.json'), 'utf-8')) as PrismCatalog;
}

/** A catalog without entries, to give the entries a test needs. */
export function emptyCatalog(name: string, extra: Partial<PrismCatalog> = {}): PrismCatalog {
    return {
        formatVersion: 1,
        generator: { name: '@ng-prism/core', version: '22.10.0' },
        library: { name, version: '1.0.0' },
        entryPoints: [],
        guides: [],
        rules: [],
        components: [],
        services: [],
        pipes: [],
        types: [],
        ...extra
    };
}

export function component(className: string, selector: string, extra: Partial<CatalogComponent> = {}): CatalogComponent {
    return { className, kind: 'component', selector, standalone: true, title: className.replace(/Component$/, ''), inputs: [], outputs: [], examples: [], ...extra };
}

export function unionInput(name: string, values: string[]): CatalogInput {
    return { name, type: 'union', values, required: false };
}

/** A catalog as discovery returns it, from `node_modules` unless told otherwise. */
export function discovered(catalog: PrismCatalog, extra: Partial<DiscoveredCatalog> = {}): DiscoveredCatalog {
    return { catalog, source: 'npm', dir: '/nowhere', ...extra };
}

export function makeRoot(): string {
    return mkdtempSync(join(tmpdir(), 'ng-prism-mcp-server-'));
}

export function write(path: string, content: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
}

/**
 * Puts `catalog` where an app has it from npm: `node_modules/<library>/ng-prism/catalog.json`, with `guides` (file path
 * relative to the catalog, content) next to it, and lists the library in the root's `package.json`. Returns the folder
 * of `catalog.json`.
 */
export function installCatalog(root: string, catalog: PrismCatalog, guides: Record<string, string> = {}): string {
    const name = catalog.library.name;
    const dir = join(root, 'node_modules', name, 'ng-prism');
    const manifestPath = join(root, 'package.json');
    let dependencies: Record<string, string> = {};

    try {
        dependencies = (JSON.parse(readFileSync(manifestPath, 'utf-8')) as { dependencies: Record<string, string> }).dependencies;
    } catch {
        // No package.json yet.
    }
    write(manifestPath, { name: 'app', dependencies: { ...dependencies, [name]: '*' } });
    write(join(dir, 'catalog.json'), catalog);

    for (const [file, content] of Object.entries(guides)) write(join(dir, file), content);
    return dir;
}
