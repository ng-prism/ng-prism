import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertNativeImport } from '../__test-utils__/native-import.js';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { PrototypeSetupError } from './angular-project.js';
import { loadToolchain } from './toolchain.js';

let root: string;

beforeEach(() => {
    root = makeTempDir('toolchain');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

interface FakeApp {
    /** The version of `@angular/core`; the default is Angular 20.1.0. */
    angular?: string;
    /** What `@angular/compiler-cli` declares as `dependencies["@babel/core"]`. */
    wanted?: string;
    /** The Babel in `node_modules` of `@angular/compiler-cli`, of `@angular/build`, of `@angular-devkit/build-angular`. */
    babel?: { cli?: string; build?: string; devkit?: string };
    /** Packages left out of the tree. */
    omit?: string[];
}

/** A Babel whose `transformAsync` says where it is from, so that a test sees which copy it got. */
function fakeBabel(packageDir: string, version: string, owner: string): void {
    const dir = join(packageDir, 'node_modules', '@babel', 'core');

    write(join(dir, 'package.json'), { name: '@babel/core', version, main: 'index.mjs' });
    write(join(dir, 'index.mjs'), `export async function transformAsync(code) { return { code: '${owner}@${version}:' + code }; }\n`);
}

/** An app whose node_modules hold just enough of Angular, TypeScript and Babel for the toolchain to be found. */
function fakeApp({ angular = '20.1.0', wanted = '8.0.1', babel = { cli: '8.0.1' }, omit = [] }: FakeApp = {}): string {
    const modules = join(root, 'node_modules');
    const has = (name: string): boolean => !omit.includes(name);

    write(join(root, 'package.json'), { name: 'app' });

    if (has('@angular/core')) write(join(modules, '@angular/core/package.json'), { name: '@angular/core', version: angular });
    if (has('typescript')) {
        write(join(modules, 'typescript/package.json'), { name: 'typescript', version: '5.9.2', main: 'index.js' });
        write(join(modules, 'typescript/index.js'), "module.exports = { version: '5.9.2' };\n");
    }
    if (has('@angular/compiler-cli')) {
        const cli = join(modules, '@angular/compiler-cli');

        write(join(cli, 'package.json'), {
            name: '@angular/compiler-cli',
            version: angular,
            type: 'module',
            dependencies: { '@babel/core': wanted },
            exports: { '.': { default: './index.mjs' }, './package.json': './package.json', './linker/babel': { default: './linker-babel.mjs' } }
        });
        write(join(cli, 'index.mjs'), 'export class NgtscProgram {}\n');
        write(join(cli, 'linker-babel.mjs'), 'export default function fakeLinkerPlugin() {}\n');
        if (babel.cli) fakeBabel(cli, babel.cli, 'cli');
    }
    if (babel.build) {
        write(join(modules, '@angular/build/package.json'), { name: '@angular/build', version: angular });
        fakeBabel(join(modules, '@angular/build'), babel.build, 'build');
    }
    if (babel.devkit) {
        write(join(modules, '@angular-devkit/build-angular/package.json'), { name: '@angular-devkit/build-angular', version: angular });
        fakeBabel(join(modules, '@angular-devkit/build-angular'), babel.devkit, 'devkit');
    }
    return root;
}

describe('loadToolchain', () => {
    it('loads TypeScript, the compiler, the linker and the Babel of compiler-cli from the app', async () => {
        const toolchain = await loadToolchain(fakeApp());

        expect(toolchain.angularVersion).toBe('20.1.0');
        expect(toolchain.ts.version).toBe('5.9.2');
        expect(typeof toolchain.ngc.NgtscProgram).toBe('function');
        expect(typeof toolchain.linkerPlugin).toBe('function');
        await expect(toolchain.babel.transformAsync('x', {})).resolves.toEqual({ code: 'cli@8.0.1:x' });
    });

    it('prefers the Babel next to compiler-cli when its major fits', async () => {
        const toolchain = await loadToolchain(fakeApp({ babel: { cli: '8.0.1', build: '8.0.1', devkit: '8.0.1' } }));

        await expect(toolchain.babel.transformAsync('x', {})).resolves.toEqual({ code: 'cli@8.0.1:x' });
    });

    it('takes Babel from @angular/build when the one next to compiler-cli does not fit', async () => {
        const toolchain = await loadToolchain(fakeApp({ babel: { cli: '7.28.0', build: '8.0.1', devkit: '7.28.0' } }));

        await expect(toolchain.babel.transformAsync('x', {})).resolves.toEqual({ code: 'build@8.0.1:x' });
    });

    it('takes Babel from @angular-devkit/build-angular when neither of the others fits', async () => {
        const toolchain = await loadToolchain(fakeApp({ wanted: '^7.17.2', babel: { cli: '8.0.1', devkit: '7.28.0' } }));

        await expect(toolchain.babel.transformAsync('x', {})).resolves.toEqual({ code: 'devkit@7.28.0:x' });
    });

    it('names the version it needs when no Babel fits', async () => {
        const app = fakeApp({ babel: { cli: '7.28.0', build: '7.29.7' } });

        await expect(loadToolchain(app)).rejects.toThrow(/@babel\/core 8\.0\.1.*7\.28\.0.*7\.29\.7/s);
        await expect(loadToolchain(app)).rejects.toThrow(PrototypeSetupError);
    });

    it('refuses Angular 19', async () => {
        await expect(loadToolchain(fakeApp({ angular: '19.2.0' }))).rejects.toThrow('needs Angular 20 or later, found 19.2.0');
    });

    it('takes a prerelease of Angular 20 for Angular 20', async () => {
        await expect(loadToolchain(fakeApp({ angular: '20.0.0-next.4' }))).resolves.toMatchObject({ angularVersion: '20.0.0-next.4' });
    });

    it.each(['@angular/core', 'typescript', '@angular/compiler-cli'])('says that %s is not installed in the app', async (missing) => {
        const app = fakeApp({ omit: [missing] });

        await expect(loadToolchain(app)).rejects.toThrow(new RegExp(`${missing}.*not installed`, 's'));
        await expect(loadToolchain(app)).rejects.toThrow(PrototypeSetupError);
    });
});

describe('loadToolchain with a real Angular', () => {
    it("loads the repository's compiler, whose linker links a partial declaration with the Babel it found", async () => {
        assertNativeImport();

        const toolchain = await loadToolchain(resolve(__dirname, '../../../..'));
        const partial = [
            "import * as i0 from '@angular/core';",
            'export class Example {}',
            `Example.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: '12.0.0', version: '${toolchain.angularVersion}', ngImport: i0, type: Example, deps: [], target: i0.ɵɵFactoryTarget.Injectable });`
        ].join('\n');
        const linked = await toolchain.babel.transformAsync(partial, { filename: 'example.mjs', plugins: [toolchain.linkerPlugin], configFile: false, babelrc: false });

        expect(linked?.code).toContain('function Example_Factory');
        expect(linked?.code).not.toContain('ɵɵngDeclare');
    });
});
