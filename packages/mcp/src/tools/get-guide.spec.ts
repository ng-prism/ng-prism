import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { discovered, emptyCatalog, makeRoot, testLibCatalog } from '../__test-utils__/catalogs.js';
import { getGuide } from './get-guide.js';

let root: string;
let dir: string;

beforeEach(() => {
    root = makeRoot();
    dir = join(root, 'catalog');
    mkdirSync(join(dir, 'guides'), { recursive: true });
    writeFileSync(join(dir, 'guides', 'conventions.md'), '# Conventions\n\nUse `lib-button` for actions.\n');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

function catalogs() {
    return [discovered(testLibCatalog(), { dir })];
}

describe('getGuide', () => {
    it('returns the Markdown of a guide the catalog lists, read from next to the catalog', () => {
        expect(getGuide(catalogs(), { library: 'test-lib', id: 'conventions' })).toBe('# Conventions\n\nUse `lib-button` for actions.\n');
    });

    it('takes the name of the library without regard to case', () => {
        expect(getGuide(catalogs(), { library: 'TEST-LIB', id: 'conventions' })).toEqual(expect.stringContaining('# Conventions'));
    });

    it('answers an unknown guide with the guides of the library', () => {
        expect(getGuide(catalogs(), { library: 'test-lib', id: 'nope' })).toEqual({
            error: expect.stringContaining('no guide with the id "nope"'),
            guides: [{ id: 'conventions', title: 'Conventions of test-lib' }]
        });
    });

    it('answers an unknown library with the libraries there are', () => {
        expect(getGuide(catalogs(), { library: 'nope', id: 'conventions' })).toEqual({ error: expect.stringContaining('nope'), libraries: ['test-lib'] });
    });

    it('answers a library without guides', () => {
        expect(getGuide([discovered(emptyCatalog('bare'))], { library: 'bare', id: 'conventions' })).toEqual({ error: expect.stringContaining('no guides'), guides: [] });
    });

    it('answers a listed guide whose file is missing', () => {
        rmSync(join(dir, 'guides', 'conventions.md'));

        expect(getGuide(catalogs(), { library: 'test-lib', id: 'conventions' })).toEqual({ error: expect.stringContaining('cannot be read') });
    });

    it('reads no file but the ones the catalog lists, and none outside its folder', () => {
        writeFileSync(join(root, 'secret.md'), 'secret');

        const catalog = testLibCatalog();

        catalog.guides = [{ id: 'escape', title: 'Escape', file: '../secret.md' }];

        expect(getGuide([discovered(catalog, { dir })], { library: 'test-lib', id: 'escape' })).toEqual({ error: expect.stringContaining('outside') });
        expect(getGuide([discovered(catalog, { dir })], { library: 'test-lib', id: '../secret.md' })).toMatchObject({
            error: expect.stringContaining('no guide with the id')
        });
    });
});
