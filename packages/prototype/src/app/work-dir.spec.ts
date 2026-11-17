import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { prepareWorkDir } from './work-dir.js';

let root: string;

beforeEach(() => {
    root = makeTempDir('work-dir');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

describe('prepareWorkDir', () => {
    it('creates .ng-prism/prototype with its four folders and keeps the whole folder out of git', () => {
        const dir = prepareWorkDir(root);

        const base = join(root, '.ng-prism', 'prototype');

        expect(dir).toEqual({ base, work: join(base, 'work'), cache: join(base, 'cache'), frames: join(base, 'frames'), browser: join(base, 'browser') });
        for (const folder of [dir.work, dir.cache, dir.frames, dir.browser]) expect(statSync(folder).isDirectory()).toBe(true);
        expect(readFileSync(join(root, '.ng-prism', '.gitignore'), 'utf-8')).toBe('*\n');
    });

    it('leaves what is in the folders when it runs again', () => {
        const dir = prepareWorkDir(root);

        writeFileSync(join(dir.cache, 'kept.json'), '{}');
        prepareWorkDir(root);

        expect(existsSync(join(dir.cache, 'kept.json'))).toBe(true);
    });

    it('does not rewrite a .gitignore that is already there', () => {
        write(join(root, '.ng-prism', '.gitignore'), 'prototype/cache\n');

        prepareWorkDir(root);

        expect(readFileSync(join(root, '.ng-prism', '.gitignore'), 'utf-8')).toBe('prototype/cache\n');
    });
});
