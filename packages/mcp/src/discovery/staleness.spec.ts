import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isStale } from './staleness.js';

const GENERATED_AT = '2026-03-01T00:00:00.000Z';
const BEFORE = new Date('2026-01-01T00:00:00.000Z');
const AFTER = new Date('2026-06-01T00:00:00.000Z');

let dir: string;
let sourceRoot: string;

beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'ng-prism-mcp-stale-'));

    dir = join(root, 'cache');
    sourceRoot = join(root, 'src');
    mkdirSync(dir);
    mkdirSync(sourceRoot);
});

afterEach(() => {
    rmSync(dirname(dir), { recursive: true, force: true });
});

function writeLocal(content: unknown = { sourceRoot, generatedAt: GENERATED_AT, project: 'lib', target: 'catalog' }): void {
    writeFileSync(join(dir, 'catalog.local.json'), typeof content === 'string' ? content : JSON.stringify(content));
}

function writeSource(relativePath: string, mtime: Date): void {
    const path = join(sourceRoot, relativePath);

    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
    utimesSync(path, mtime, mtime);
}

describe('isStale', () => {
    it('is stale when a source file is newer than generatedAt', () => {
        writeLocal();
        writeSource('button.ts', BEFORE);
        writeSource('nested/deeper/card.ts', AFTER);

        expect(isStale(dir)).toBe(true);
    });

    it.each(['button.ts', 'button.html', 'button.css', 'README.md'])('looks at %s', (file) => {
        writeLocal();
        writeSource(file, AFTER);

        expect(isStale(dir)).toBe(true);
    });

    it('is not stale when every source file is older than generatedAt', () => {
        writeLocal();
        writeSource('button.ts', BEFORE);
        writeSource('nested/card.html', BEFORE);

        expect(isStale(dir)).toBe(false);
    });

    it('ignores files that are no source of the catalog, and node_modules', () => {
        writeLocal();
        writeSource('button.ts', BEFORE);
        writeSource('notes.txt', AFTER);
        writeSource('data.json', AFTER);
        writeSource('node_modules/dep/index.ts', AFTER);

        expect(isStale(dir)).toBe(false);
    });

    it('is not stale without catalog.local.json', () => {
        writeSource('button.ts', AFTER);

        expect(isStale(dir)).toBe(false);
    });

    it('is not stale when catalog.local.json cannot be used', () => {
        writeSource('button.ts', AFTER);

        for (const content of [
            '{ nope',
            '[]',
            { sourceRoot },
            { generatedAt: GENERATED_AT },
            { sourceRoot, generatedAt: 'yesterday' },
            { sourceRoot: 7, generatedAt: GENERATED_AT }
        ]) {
            writeLocal(content);
            expect(isStale(dir)).toBe(false);
        }
    });

    it('is not stale when the source root is gone, as on a machine the cache was copied to', () => {
        writeLocal({ sourceRoot: join(sourceRoot, 'missing'), generatedAt: GENERATED_AT, project: 'lib', target: 'catalog' });

        expect(isStale(dir)).toBe(false);
    });

    it('is not stale for a catalog directory that does not exist', () => {
        expect(isStale(join(dir, 'missing'))).toBe(false);
    });
});
