import { existsSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import type { ComponentSource } from '../sources/component-source.js';
import { readCachedRuntime, runtimeCacheKey, type RuntimeCacheKeyInput, writeCachedRuntime } from './runtime-cache.js';

let root: string;

beforeEach(() => {
    root = makeTempDir('runtime-cache');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

const source: ComponentSource = { kind: 'library', name: 'lib', runtimeModules: ['lib'], setup: [], styles: [] };

function keyInput(change: Partial<RuntimeCacheKeyInput> = {}): RuntimeCacheKeyInput {
    return { root, sources: [source], styleFiles: [], includePaths: [], polyfills: [], angularVersion: '22.1.7', prototypeVersion: '22.10.0', ...change };
}

const runtime = {
    js: 'js',
    css: 'css',
    modules: ['lib'],
    files: ['lib/index.js'],
    commonjs: [],
    zone: false,
    dropped: [],
    bundledPackages: ['/x/node_modules/lib'],
    warnings: []
};

describe('runtimeCacheKey', () => {
    it('stays the same while nothing changes', () => {
        expect(runtimeCacheKey(keyInput())).toBe(runtimeCacheKey(keyInput()));
        expect(runtimeCacheKey(keyInput())).toMatch(/^[0-9a-f]{64}$/);
    });

    it.each(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'])('changes with the content of %s', (lockfile) => {
        write(join(root, lockfile), 'one');
        const before = runtimeCacheKey(keyInput());

        write(join(root, lockfile), 'two');

        expect(runtimeCacheKey(keyInput())).not.toBe(before);
    });

    it('changes with the sources, the include paths, the polyfills, the Angular and the package version', () => {
        const key = runtimeCacheKey(keyInput());

        expect(runtimeCacheKey(keyInput({ sources: [{ ...source, runtimeModules: ['lib', 'lib/icons'] }] }))).not.toBe(key);
        expect(runtimeCacheKey(keyInput({ includePaths: [join(root, 'src/styles')] }))).not.toBe(key);
        expect(runtimeCacheKey(keyInput({ polyfills: ['zone.js'] }))).not.toBe(key);
        expect(runtimeCacheKey(keyInput({ angularVersion: '22.1.8' }))).not.toBe(key);
        expect(runtimeCacheKey(keyInput({ prototypeVersion: '22.10.1' }))).not.toBe(key);
    });

    it('changes with the content and the modification time of the catalog of a source', () => {
        const catalogFile = join(root, 'node_modules/lib/ng-prism/catalog.json');
        const sources = [{ ...source, catalogFile }];

        write(catalogFile, { library: { name: 'lib', version: '1.0.0' } });
        utimesSync(catalogFile, new Date(2020, 0, 1), new Date(2020, 0, 1));
        const key = runtimeCacheKey(keyInput({ sources }));

        write(catalogFile, { library: { name: 'lib', version: '1.0.1' } });
        utimesSync(catalogFile, new Date(2020, 0, 1), new Date(2020, 0, 1));
        const edited = runtimeCacheKey(keyInput({ sources }));

        utimesSync(catalogFile, new Date(2021, 0, 1), new Date(2021, 0, 1));

        expect(edited).not.toBe(key);
        expect(runtimeCacheKey(keyInput({ sources }))).not.toBe(edited);
    });

    it('changes when a style file is touched, added or removed', () => {
        const style = join(root, 'styles.scss');

        writeFileSync(style, 'a {}');
        const key = runtimeCacheKey(keyInput({ styleFiles: [style] }));

        utimesSync(style, new Date(2020, 0, 1), new Date(2020, 0, 1));
        const touched = runtimeCacheKey(keyInput({ styleFiles: [style] }));

        rmSync(style);

        expect(touched).not.toBe(key);
        expect(runtimeCacheKey(keyInput({ styleFiles: [style] }))).not.toBe(touched);
        expect(runtimeCacheKey(keyInput())).not.toBe(touched);
    });
});

describe('readCachedRuntime and writeCachedRuntime', () => {
    it('reads back what was written under the key, as runtime-<key>.json', () => {
        writeCachedRuntime(root, 'a'.repeat(64), runtime, []);

        expect(existsSync(join(root, `runtime-${'a'.repeat(64)}.json`))).toBe(true);
        expect(readCachedRuntime(root, 'a'.repeat(64))).toEqual(runtime);
        expect(readCachedRuntime(root, 'b'.repeat(64))).toBeUndefined();
    });

    it('takes no runtime whose stylesheets changed since: a partial that the global styles load, edited or removed', () => {
        const partial = join(root, 'styles/_theme.scss');

        write(partial, '$text: #111;\n');
        writeCachedRuntime(root, 'a'.repeat(64), runtime, [partial]);
        expect(readCachedRuntime(root, 'a'.repeat(64))).toEqual(runtime);

        utimesSync(partial, new Date(2020, 0, 1), new Date(2020, 0, 1));
        expect(readCachedRuntime(root, 'a'.repeat(64))).toBeUndefined();

        writeCachedRuntime(root, 'a'.repeat(64), runtime, [partial]);
        rmSync(partial);
        expect(readCachedRuntime(root, 'a'.repeat(64))).toBeUndefined();
    });

    it('keeps only the newest runtime', () => {
        writeCachedRuntime(root, 'a'.repeat(64), runtime, []);
        writeCachedRuntime(root, 'b'.repeat(64), runtime, []);
        writeFileSync(join(root, 'app-catalog-c.json'), '{}');

        expect(readdirSync(root).sort()).toEqual(['app-catalog-c.json', `runtime-${'b'.repeat(64)}.json`]);
    });

    it('takes a file that is no runtime as no cache', () => {
        writeFileSync(join(root, `runtime-${'a'.repeat(64)}.json`), '{"js": 1');
        writeFileSync(join(root, `runtime-${'b'.repeat(64)}.json`), JSON.stringify(runtime));

        expect(readCachedRuntime(root, 'a'.repeat(64))).toBeUndefined();
        expect(readCachedRuntime(root, 'b'.repeat(64))).toBeUndefined();
    });
});
