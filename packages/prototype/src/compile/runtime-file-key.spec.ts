import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { runtimeFileKey } from './runtime-file-key.js';

let dir: string;

beforeEach(() => {
    dir = makeTempDir('runtime-file-key');
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

describe('runtimeFileKey', () => {
    it('is the path below node_modules, with forward slashes', () => {
        expect(runtimeFileKey('/app/node_modules/@angular/core/fesm2022/_pending_tasks-chunk.mjs')).toBe('@angular/core/fesm2022/_pending_tasks-chunk.mjs');
        expect(runtimeFileKey('/app/node_modules/rxjs/dist/esm5/index.js')).toBe('rxjs/dist/esm5/index.js');
    });

    it('starts below the nearest node_modules', () => {
        expect(runtimeFileKey('/app/node_modules/lib/node_modules/dep/index.js')).toBe('dep/index.js');
    });

    it('has none for a file outside node_modules', () => {
        expect(runtimeFileKey('/app/src/app/badge.component.ts')).toBeUndefined();
        expect(runtimeFileKey('/app/node_modules/')).toBeUndefined();
    });

    it('follows a link to the real file', () => {
        write(join(dir, 'store/node_modules/lib/index.js'), 'export {};\n');
        mkdirSync(join(dir, 'app/node_modules'), { recursive: true });
        symlinkSync(join(dir, 'store/node_modules/lib'), join(dir, 'app/node_modules/linked'), 'dir');

        expect(runtimeFileKey(join(dir, 'app/node_modules/linked/index.js'))).toBe('lib/index.js');
    });
});
