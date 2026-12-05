import { chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { makeTempDir } from '../__test-utils__/tree.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import { appCatalogSource, type AppSourceInput } from './app-source.js';

let fixture: FixtureWorkspace;
let input: AppSourceInput;

beforeAll(async () => {
    fixture = await createFixtureWorkspace();

    const toolchain = await loadToolchain(fixture.root);

    input = {
        project: readAngularProject(fixture.root),
        ts: toolchain.ts,
        config: readPrototypeConfig(fixture.root, toolchain.ts),
        workDir: prepareWorkDir(fixture.root),
        version: '9.9.9-test'
    };
}, 120_000);

afterAll(() => fixture.cleanup());

/** The app catalogs in the cache folder. */
function cachedFiles(): string[] {
    return readdirSync(input.workDir.cache).filter((name) => /^app-catalog-[0-9a-f]{64}\.json$/.test(name));
}

/** The longest time between two ticks of a 5 ms interval while `work` runs: how long the event loop was blocked. */
async function longestBlock<T>(work: () => Promise<T>): Promise<{ result: T; block: number; took: number }> {
    let last = performance.now();
    let block = 0;
    const timer = setInterval(() => {
        const now = performance.now();

        block = Math.max(block, now - last);
        last = now;
    }, 5);
    const started = performance.now();

    try {
        const result = await work();

        return { result, block: Math.max(block, performance.now() - last), took: performance.now() - started };
    } finally {
        clearInterval(timer);
    }
}

describe('appCatalogSource', () => {
    it('scans the app off the event loop, without its API, with this package as the generator', async () => {
        const { result, block, took } = await longestBlock(() => appCatalogSource(input));
        const { catalog, fromCache } = result;
        const badge = catalog.components.find(({ className }) => className === 'BadgeComponent');

        expect(fromCache).toBe(false);
        // The scan of a real app takes seconds: on the event loop, the server would answer nothing meanwhile.
        expect(block).toBeLessThan(took / 2);
        expect(catalog.library.name).toBe('fixture-app');
        expect(catalog.generator.version).toBe('9.9.9-test');
        expect(badge).toMatchObject({ selector: 'app-badge', file: 'src/app/shared/shared.module.ts', ngModules: [{ className: 'SharedModule' }] });
        // readApi: false, as measured on a real app: no methods, which only the API read gives.
        expect(badge?.methods).toBeUndefined();
        expect(cachedFiles()).toHaveLength(1);
    });

    it('keeps a scan whose catalog cannot be cached, and says so in a warning', async () => {
        const folder = makeTempDir('app-source-read-only');
        const workDir = prepareWorkDir(folder);

        // A cache folder the server may not write to.
        chmodSync(workDir.cache, 0o555);
        try {
            const found = await appCatalogSource({ ...input, workDir });

            expect(found.fromCache).toBe(false);
            expect(found.catalog.components.some(({ className }) => className === 'BadgeComponent')).toBe(true);
            expect(found.warnings).toEqual(
                expect.arrayContaining([expect.stringMatching(/^The catalog of the app could not be cached in .*: the next start scans the app again\.$/)])
            );
        } finally {
            chmodSync(workDir.cache, 0o755);
            rmSync(folder, { recursive: true, force: true });
        }
    });

    it('reuses the cached app catalog while nothing it is built from changed', async () => {
        const first = await appCatalogSource(input);
        const second = await appCatalogSource(input);

        expect(second.fromCache).toBe(true);
        expect(second.catalog).toEqual(first.catalog);
    });

    it('scans again when a source file of the app changes, and keeps one cached catalog', async () => {
        const file = join(fixture.root, 'src/app/tag.component.ts');
        const original = readFileSync(file, 'utf-8');

        await appCatalogSource(input);
        try {
            writeFileSync(file, original.replace("selector: 'app-tag'", "selector: 'app-label'"));

            const changed = await appCatalogSource(input);

            expect(changed.fromCache).toBe(false);
            expect(changed.catalog.components.find(({ className }) => className === 'TagComponent')?.selector).toBe('app-label');
            expect(cachedFiles()).toHaveLength(1);
        } finally {
            writeFileSync(file, original);
        }
    });

    it('scans again when the tsconfig changes', async () => {
        const file = join(fixture.root, 'tsconfig.json');
        const original = readFileSync(file, 'utf-8');

        await appCatalogSource(input);
        try {
            writeFileSync(file, original.replace('"strict": true', '"strict": true, "noUnusedLocals": false'));

            expect((await appCatalogSource(input)).fromCache).toBe(false);
        } finally {
            writeFileSync(file, original);
        }
    });

    it('leaves out the files that scan.exclude names, by glob', async () => {
        const excluded = await appCatalogSource({ ...input, config: { ...input.config, scan: { exclude: ['src/app/*.component.ts'] } } });
        const names = excluded.catalog.components.map(({ className }) => className);

        expect(excluded.fromCache).toBe(false);
        expect(names).toContain('BadgeComponent');
        expect(names).not.toContain('TagComponent');
        expect(names).not.toContain('LooseComponent');
    });
});
