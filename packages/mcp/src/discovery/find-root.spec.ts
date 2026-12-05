import { join, resolve } from 'node:path';
import { findRoot, isProjectFolder } from './find-root.js';

/** A file system that holds only `files`, below a made-up folder. */
function fileSystem(...files: string[]): { base: string; exists: (path: string) => boolean } {
    const base = resolve('/fs');
    const paths = new Set(files.map((file) => join(base, file)));

    return { base, exists: (path) => paths.has(path) };
}

describe('findRoot', () => {
    it('walks up from a folder of an Angular CLI app to the app', () => {
        const { base, exists } = fileSystem('app/angular.json', 'app/package.json');

        expect(findRoot({ cwd: join(base, 'app/src/app/pages') }, exists)).toBe(join(base, 'app'));
    });

    it('walks up from a library of an Nx workspace to the workspace, past the package.json of the library', () => {
        const { base, exists } = fileSystem('ws/nx.json', 'ws/package.json', 'ws/libs/ui/package.json', 'ws/libs/ui/project.json');

        expect(findRoot({ cwd: join(base, 'ws/libs/ui/src/lib') }, exists)).toBe(join(base, 'ws'));
    });

    it('takes the nearest package.json when there is no angular.json or nx.json', () => {
        const { base, exists } = fileSystem('outer/package.json', 'outer/app/package.json');

        expect(findRoot({ cwd: join(base, 'outer/app/src') }, exists)).toBe(join(base, 'outer/app'));
    });

    it('stays in the current folder when no folder up to the root of the file system has a marker', () => {
        const { base, exists } = fileSystem();

        expect(findRoot({ cwd: join(base, 'somewhere/deep') }, exists)).toBe(join(base, 'somewhere/deep'));
    });

    it('takes --root as given, without walking up', () => {
        const { base, exists } = fileSystem('app/angular.json', 'app/package.json');

        expect(findRoot({ cwd: join(base, 'app'), root: 'src' }, exists)).toBe(join(base, 'app/src'));
        expect(findRoot({ cwd: base, root: join(base, 'app/src') }, exists)).toBe(join(base, 'app/src'));
    });
});

describe('isProjectFolder', () => {
    it('is true for a folder with a package.json, an angular.json or an nx.json, false for one with none', () => {
        const { base, exists } = fileSystem('a/package.json', 'b/angular.json', 'c/nx.json', 'd/project.json');

        expect(['a', 'b', 'c', 'd'].map((dir) => isProjectFolder(join(base, dir), exists))).toEqual([true, true, true, false]);
    });
});
