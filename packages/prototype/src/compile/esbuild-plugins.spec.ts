import { realpathSync, rmSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as vm from 'node:vm';
import * as esbuild from 'esbuild';
import ts from 'typescript';
import { assertNativeImport } from '../__test-utils__/native-import.js';
import { PARTIAL_DECLARATION } from '../__test-utils__/partial-declarations.js';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { loadToolchain, type Toolchain } from '../app/toolchain.js';
import { globalsPlugin, linkerPlugin, SHOWCASE_DECORATORS, showcaseStubPlugin } from './esbuild-plugins.js';
import { exposeEntries } from './runtime-entry.js';

const REPO = resolve(__dirname, '../../../..');

let dir: string;

beforeEach(() => {
    dir = makeTempDir('esbuild-plugins');
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

/** Bundles `entry` (a file in the temp folder) with `plugins` into one ES module and returns its code. */
async function bundle(entry: string, plugins: esbuild.Plugin[]): Promise<string> {
    const result = await esbuild.build({ entryPoints: [join(dir, entry)], bundle: true, format: 'esm', write: false, logLevel: 'silent', plugins });

    return result.outputFiles[0].text;
}

/**
 * The names of the decorators that `@ng-prism/core` exports at runtime: every exported function of its `src/index.ts`
 * whose declared return type is a decorator type.
 */
function decoratorsOfCore(): string[] {
    const index = join(REPO, 'packages/ng-prism/src/index.ts');
    const program = ts.createProgram([index], {
        noEmit: true,
        skipLibCheck: true,
        types: [],
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext
    });
    const checker = program.getTypeChecker();
    const module = checker.getSymbolAtLocation(program.getSourceFile(index)!)!;

    return checker
        .getExportsOfModule(module)
        .map((symbol) => (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol))
        .filter((symbol) =>
            (symbol.declarations ?? []).some(
                (declaration) => ts.isFunctionDeclaration(declaration) && /^(Class|Property|Method|Parameter)Decorator$/.test(declaration.type?.getText() ?? '')
            )
        )
        .map((symbol) => symbol.name)
        .sort();
}

describe('showcaseStubPlugin', () => {
    it('stubs every decorator that @ng-prism/core exports, so that a new one cannot be missed', () => {
        expect([...SHOWCASE_DECORATORS].sort()).toEqual(decoratorsOfCore());
    });

    it('bundles a library that imports @ng-prism/core without it, the class left as it is', async () => {
        write(
            join(dir, 'lib.js'),
            "import { Showcase } from '@ng-prism/core';\nclass Button {}\nexport const result = Showcase({ title: 'Button' })(Button);\nexport { Button };\n"
        );

        const code = await bundle('lib.js', [showcaseStubPlugin]);

        expect(code).not.toContain('@ng-prism/core"');
        expect(await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)).toMatchObject({ result: undefined });
    });
});

describe('globalsPlugin', () => {
    it('takes a module of the runtime from window.__prism.modules and bundles every other one', async () => {
        write(join(dir, 'node_modules/other/package.json'), { name: 'other', version: '1.0.0', type: 'module', exports: './index.js' });
        write(join(dir, 'node_modules/other/index.js'), "export const other = 'bundled';\n");
        write(join(dir, 'entry.js'), "import { Component } from '@angular/core';\nimport { other } from 'other';\nexport { Component, other };\n");

        const code = await bundle('entry.js', [globalsPlugin({ modules: ['@angular/core'], files: [], commonjs: [] })]);

        expect(code).toContain('window.__prism.modules["@angular/core"]');
        expect(code).toContain('var other = "bundled"');
    });

    // An .mjs file is what esbuild treats as Node's ES modules, which take the whole CommonJS object as the default.
    it.each(['js', 'mjs'])('hands a .%s file the default and the named exports of a runtime module, the named ones live', async (extension) => {
        let named = 'first';
        const lib = Object.defineProperties({}, { default: { value: 'the default', enumerable: true }, named: { get: () => named, enumerable: true } });

        write(
            join(dir, `entry.${extension}`),
            "import value, { named } from 'lib';\nimport * as all from 'lib';\nexport const read = () => [value, named, all.named];\n"
        );

        const code = await bundle(`entry.${extension}`, [globalsPlugin({ modules: ['lib'], files: [], commonjs: [] })]);
        const { read } = await runWith({ modules: { lib }, files: {} }, code);

        named = 'second';
        expect(read()).toEqual(['the default', 'second', 'second']);
    });

    it('takes a file that the runtime holds from window.__prism.files, as the import resolves', async () => {
        write(join(dir, 'node_modules/shared/package.json'), { name: 'shared', version: '1.0.0', type: 'module', exports: './index.js' });
        write(join(dir, 'node_modules/shared/index.js'), "export { chunk } from './chunk.js';\nexport const own = 'bundled own';\n");
        write(join(dir, 'node_modules/shared/chunk.js'), "export const chunk = 'bundled chunk';\n");
        write(join(dir, 'entry.js'), "import { chunk, own } from 'shared';\nexport const read = () => [chunk, own];\n");

        const code = await bundle('entry.js', [globalsPlugin({ modules: [], files: ['shared/chunk.js'], commonjs: [] })]);
        const { read } = await runWith({ modules: {}, files: { 'shared/chunk.js': { chunk: 'from the runtime' } } }, code);

        expect(code).toContain('window.__prism.files["shared/chunk.js"]');
        expect(code).not.toContain('bundled chunk');
        expect(read()).toEqual(['from the runtime', 'bundled own']);
    });

    it('takes a file that the app layer holds from window.__prism.app.files, by its real path, in the form the layer holds it', async () => {
        write(join(dir, 'src/tokens.js'), "export const token = 'bundled token';\nexport default 'bundled default';\n");
        write(join(dir, 'src/legacy.cjs'), "module.exports = function legacy() { return 'bundled legacy'; };\n");
        write(join(dir, 'src/own.js'), "export const own = 'bundled own';\n");
        write(
            join(dir, 'entry.js'),
            "import title, { token } from './src/tokens.js';\nimport legacy from './src/legacy.cjs';\nimport { own } from './src/own.js';\nexport const read = () => [title, token, legacy(), own];\n"
        );

        const root = realpathSync(dir);
        const layer = {
            keys: new Map([
                [join(root, 'src/tokens.js'), 'src/tokens.js'],
                [join(root, 'src/legacy.cjs'), 'src/legacy.cjs']
            ]),
            commonjs: new Set(['src/legacy.cjs'])
        };
        const standIns = new Set<string>();
        const code = await bundle('entry.js', [globalsPlugin({ modules: [], files: [], commonjs: [] }, { layer, standIns })]);
        const files = { 'src/tokens.js': { token: 'from the layer', default: 'layer default' }, 'src/legacy.cjs': () => 'legacy from the layer' };
        const { read } = await runWith({ modules: {}, files: {}, app: { files } }, code);

        expect(read()).toEqual(['layer default', 'from the layer', 'legacy from the layer', 'bundled own']);
        expect(code).not.toContain('bundled token');
        expect(code).not.toContain('bundled legacy');
        expect([...standIns].sort()).toEqual([...layer.keys.keys()].sort());
    });

    describe('with CommonJS and ES module files the runtime holds', () => {
        /** Files of node_modules that the runtime holds; the rest of the two packages is bundled with the prototype. */
        const HELD = ['cjslib/debounce.js', 'cjslib/flagged.js', 'esmlib/chunk.js'];
        const IMPORTS = [
            // throttle.js and cjs-user.cjs are bundled; they require() files of the runtime, a CommonJS one and an ES module.
            "import throttle from 'cjslib/throttle';",
            "import debounce from 'cjslib/debounce';",
            "import flagged, { named as flaggedNamed } from 'cjslib/flagged';",
            "import esmDefault, { named } from 'esmlib/chunk.js';",
            "import cjsUser from 'esmlib/cjs-user.cjs';",
            'export const read = () => [throttle(), debounce(), flagged, flaggedNamed, esmDefault, named, cjsUser()];',
            ''
        ].join('\n');

        beforeEach(() => {
            write(join(dir, 'node_modules/cjslib/package.json'), { name: 'cjslib', version: '1.0.0' });
            write(join(dir, 'node_modules/cjslib/debounce.js'), "module.exports = function debounce() { return 'debounced'; };\n");
            write(
                join(dir, 'node_modules/cjslib/throttle.js'),
                "var debounce = require('./debounce');\nmodule.exports = function throttle() { return 'throttle->' + debounce(); };\n"
            );
            write(
                join(dir, 'node_modules/cjslib/flagged.js'),
                "Object.defineProperty(exports, '__esModule', { value: true });\nexports.default = 'flagged default';\nexports.named = 'flagged named';\n"
            );
            write(join(dir, 'node_modules/esmlib/package.json'), { name: 'esmlib', version: '1.0.0', type: 'module' });
            write(join(dir, 'node_modules/esmlib/chunk.js'), "export const named = 'esm named';\nexport default 'esm default';\n");
            write(
                join(dir, 'node_modules/esmlib/cjs-user.cjs'),
                "var chunk = require('./chunk.js');\nmodule.exports = function () { return [chunk.named, chunk.default]; };\n"
            );
        });

        // .mjs is what esbuild treats as Node's ES modules: there a CommonJS default is the whole module.exports, __esModule or not.
        it.each(['js', 'mjs'])('gives a .%s file what bundling everything gives it, require() of a CommonJS file of the runtime included', async (extension) => {
            write(join(dir, `entry.${extension}`), IMPORTS);

            const native = await bundleAndRead(`entry.${extension}`, []);
            const { code, read } = await againstRuntime(`entry.${extension}`, HELD);

            expect(read).toEqual(native);
            expect(native).toContain('throttle->debounced');
            expect(code).toContain('window.__prism.files["cjslib/debounce.js"]');
            expect(code).not.toContain("'debounced'");
        });
    });
});

/** Bundles `entry` of the temp folder as a prototype (IIFE) with `plugins`, runs it alone and returns what its `read()` gives. */
async function bundleAndRead(entry: string, plugins: esbuild.Plugin[]): Promise<unknown> {
    const context = vm.createContext({});

    vm.runInContext(await iife(entry, plugins), context);
    return JSON.parse(vm.runInContext('JSON.stringify(__prismPrototype.read())', context));
}

/**
 * Builds a runtime that holds the files `held` (keys below the temp folder's node_modules), exposed as the real runtime
 * exposes its files, and a prototype of `entry` against it with {@link globalsPlugin}; runs both in one context.
 */
async function againstRuntime(entry: string, held: string[]): Promise<{ code: string; read: unknown }> {
    const root = realpathSync(dir);
    const formats = (await esbuild.build({ entryPoints: [join(root, entry)], absWorkingDir: root, bundle: true, write: false, metafile: true, logLevel: 'silent' }))
        .metafile.inputs;
    const files = new Map(held.map((key) => [key, join(root, 'node_modules', key)]));
    const commonjs = new Set(held.filter((key) => formats[`node_modules/${key}`]?.format === 'cjs'));
    const runtime = await esbuild.build({
        stdin: { contents: `${exposeEntries({ modules: [], files, commonjs })}\nwindow.__prism = { modules, files };\n`, resolveDir: root, loader: 'js' },
        absWorkingDir: root,
        bundle: true,
        format: 'iife',
        write: false,
        logLevel: 'silent'
    });
    const code = await iife(entry, [globalsPlugin({ modules: [], files: held, commonjs: [...commonjs] })]);
    const context = vm.createContext({});

    context['window'] = context;
    vm.runInContext(runtime.outputFiles[0].text, context);
    vm.runInContext(code, context);
    return { code, read: JSON.parse(vm.runInContext('JSON.stringify(__prismPrototype.read())', context)) };
}

async function iife(entry: string, plugins: esbuild.Plugin[]): Promise<string> {
    const result = await esbuild.build({
        entryPoints: [join(realpathSync(dir), entry)],
        absWorkingDir: realpathSync(dir),
        bundle: true,
        format: 'iife',
        globalName: '__prismPrototype',
        write: false,
        logLevel: 'silent',
        plugins
    });

    return result.outputFiles[0].text;
}

/** Runs an ES module bundle with `prism` as `window.__prism`, as the runtime in the page provides it, and returns its exports. */
async function runWith(
    prism: { modules: Record<string, unknown>; files: Record<string, unknown>; app?: { files: Record<string, unknown> } },
    code: string
): Promise<{ read: () => unknown[] }> {
    const scope = globalThis as { window?: unknown };

    scope.window = { __prism: prism };
    try {
        return await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    } finally {
        delete scope.window;
    }
}

describe('linkerPlugin', () => {
    let toolchain: Toolchain;

    beforeAll(async () => {
        assertNativeImport();
        toolchain = await loadToolchain(REPO);
    });

    it('links a partially compiled file once per path and modification time', async () => {
        const calls: string[] = [];
        const counting: Toolchain = {
            ...toolchain,
            babel: {
                transformAsync: (code, options) => {
                    calls.push(code);
                    return toolchain.babel.transformAsync(code, options);
                }
            }
        };
        const cache = new Map<string, string>();
        const file = join(dir, 'example.mjs');

        write(join(dir, 'plain.mjs'), 'export const plain = 1;\n');
        write(
            file,
            [
                "import * as i0 from '@angular/core';",
                "import { plain } from './plain.mjs';",
                'export class Example {}',
                `Example.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: '12.0.0', version: '${toolchain.angularVersion}', ngImport: i0, type: Example, deps: [], target: i0.ɵɵFactoryTarget.Injectable });`,
                'export { plain };',
                ''
            ].join('\n')
        );
        const plugins = [globalsPlugin({ modules: ['@angular/core'], files: [], commonjs: [] }), linkerPlugin(counting, cache)];

        const unlinked = await bundle('example.mjs', [globalsPlugin({ modules: ['@angular/core'], files: [], commonjs: [] })]);
        const first = await bundle('example.mjs', plugins);

        await bundle('example.mjs', plugins);
        utimesSync(file, new Date(2020, 0, 1), new Date(2020, 0, 1));
        await bundle('example.mjs', plugins);

        // The pattern finds the declaration where the linker has not run, so its absence below means something.
        expect(unlinked).toMatch(PARTIAL_DECLARATION);
        expect(first).toContain('Example_Factory');
        expect(first).not.toMatch(PARTIAL_DECLARATION);
        // plain.mjs has nothing to link; example.mjs is linked once, then once more after it changed.
        expect(calls).toHaveLength(2);
    });
});
