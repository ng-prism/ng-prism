import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { BuilderContext } from '@angular-devkit/architect';
import type { CatalogLocalInfo, PrismCatalog } from '../../catalog/index.js';
import { createTokensPackage } from './__test-utils__/tokens-package.js';
import { runCatalog } from './run-catalog.js';
import type { CatalogBuilderSchema } from './schema.js';

const LIB_FIXTURE = join(__dirname, '__fixtures__', 'catalog-lib');

/** A workspace with the fixture library in `lib`, a guide, a config that lists it, and the built library in `dist/my-lib`. */
function createWorkspace(): string {
    const tmp = mkdtempSync(join(tmpdir(), 'ng-prism-catalog-'));

    cpSync(LIB_FIXTURE, join(tmp, 'lib'), { recursive: true });
    writeFileSync(join(tmp, 'lib', 'package.json'), JSON.stringify({ name: 'my-lib', version: '1.2.3', description: 'A test library.' }), 'utf-8');
    mkdirSync(join(tmp, 'docs'));
    writeFileSync(join(tmp, 'docs', 'conventions.md'), '# Conventions\n\nName things well.\n', 'utf-8');
    writeFileSync(join(tmp, 'ng-prism.config.ts'), "export default { catalog: { guides: ['docs/conventions.md'] } };", 'utf-8');
    mkdirSync(join(tmp, 'dist', 'my-lib'), { recursive: true });
    return tmp;
}

function createContext(workspaceRoot: string): BuilderContext {
    return {
        workspaceRoot,
        target: { project: 'my-lib', target: 'prism-catalog' },
        reportStatus: jest.fn(),
        logger: { info: jest.fn(), warn: jest.fn() }
    } as unknown as BuilderContext;
}

function readJson<T = Record<string, unknown>>(path: string): T {
    return JSON.parse(readFileSync(path, 'utf-8')) as T;
}

describe('runCatalog', () => {
    let tmp: string;
    let pkgDir: string;
    let cacheDir: string;
    let context: BuilderContext;

    const options: CatalogBuilderSchema = {
        entryPoint: 'lib/public-api.ts',
        prismProject: 'my-lib-prism',
        libraryProject: 'my-lib',
        libraryImportPath: 'my-lib'
    };

    beforeEach(() => {
        tmp = createWorkspace();
        pkgDir = join(tmp, 'dist', 'my-lib');
        cacheDir = join(tmp, 'ng-prism-cache', 'my-lib-prism');
        context = createContext(tmp);
    });

    afterEach(() => {
        rmSync(tmp, { recursive: true, force: true });
    });

    it('writes the catalog and its guides into the package and the cache', async () => {
        const result = await runCatalog(options, context);

        expect(readJson<PrismCatalog>(join(pkgDir, 'ng-prism/catalog.json')).formatVersion).toBe(1);
        expect(readFileSync(join(pkgDir, 'ng-prism/guides/conventions.md'), 'utf-8')).toBe('# Conventions\n\nName things well.\n');
        expect(readJson<PrismCatalog>(join(cacheDir, 'catalog.json')).guides).toEqual([{ id: 'conventions', title: 'Conventions', file: 'guides/conventions.md' }]);
        expect(existsSync(join(cacheDir, 'guides/conventions.md'))).toBe(true);
        expect(readJson(join(cacheDir, 'catalog.local.json'))).toMatchObject({ project: 'my-lib', target: 'prism-catalog' });
        expect(result.packageDir).toBe(pkgDir);
        expect(result.cacheDir).toBe(cacheDir);
        expect(result.catalog.library).toEqual({ name: 'my-lib', version: '1.2.3', description: 'A test library.' });
    });

    it('keeps the time and the source root out of the published catalog and in the cache only', async () => {
        await runCatalog(options, context);

        const local = readJson<CatalogLocalInfo>(join(cacheDir, 'catalog.local.json'));

        expect(local.sourceRoot).toBe(join(tmp, 'lib'));
        expect(Number.isNaN(Date.parse(local.generatedAt))).toBe(false);
        expect(readFileSync(join(pkgDir, 'ng-prism/catalog.json'), 'utf-8')).not.toContain('generatedAt');
        expect(readFileSync(join(pkgDir, 'ng-prism/catalog.json'), 'utf-8')).not.toContain(tmp);
        expect(existsSync(join(pkgDir, 'ng-prism/catalog.local.json'))).toBe(false);
    });

    it('writes the same bytes into the package and the cache, and the same bytes on every run', async () => {
        await runCatalog(options, context);

        const first = readFileSync(join(pkgDir, 'ng-prism/catalog.json'), 'utf-8');

        expect(readFileSync(join(cacheDir, 'catalog.json'), 'utf-8')).toBe(first);
        expect(first.endsWith('}\n')).toBe(true);

        await runCatalog(options, context);

        expect(readFileSync(join(pkgDir, 'ng-prism/catalog.json'), 'utf-8')).toBe(first);
    });

    it('writes the cache copy only and says so when the library is not built', async () => {
        rmSync(pkgDir, { recursive: true, force: true });

        const result = await runCatalog(options, context);

        expect(existsSync(join(cacheDir, 'catalog.json'))).toBe(true);
        expect(existsSync(pkgDir)).toBe(false);
        expect(result.packageDir).toBeUndefined();
        expect(context.logger.info).toHaveBeenCalledWith(expect.stringContaining('Build the library first'));
        expect(context.logger.info).toHaveBeenCalledWith(expect.stringContaining(pkgDir));
    });

    it('takes the package folder from outputPath, relative to the workspace root', async () => {
        writeFileSync(join(tmp, 'lib', 'ng-package.json'), JSON.stringify({ lib: { entryFile: 'public-api.ts' } }), 'utf-8');
        mkdirSync(join(tmp, 'out', 'my-lib'), { recursive: true });

        const result = await runCatalog({ ...options, outputPath: 'out/my-lib' }, context);

        expect(result.packageDir).toBe(join(tmp, 'out', 'my-lib'));
        expect(existsSync(join(tmp, 'out/my-lib/ng-prism/catalog.json'))).toBe(true);
        expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
    });

    it('says that it knows no package folder when there is neither an outputPath nor a dest', async () => {
        writeFileSync(join(tmp, 'lib', 'ng-package.json'), JSON.stringify({ lib: { entryFile: 'public-api.ts' } }), 'utf-8');

        const result = await runCatalog(options, context);

        expect(result.packageDir).toBeUndefined();
        expect(existsSync(join(cacheDir, 'catalog.json'))).toBe(true);
        expect(context.logger.info).toHaveBeenCalledWith(expect.stringContaining('outputPath'));
    });

    it('reads services and pipes and the component API without any plugin', async () => {
        writeFileSync(join(tmp, 'ng-prism.config.ts'), 'export default {};', 'utf-8');

        const { catalog } = await runCatalog(options, context);

        expect(catalog.components.map(({ className }) => className)).toEqual(['ButtonComponent']);
        expect(catalog.services.map(({ className }) => className)).toEqual(['ToastService']);
        expect(catalog.pipes.map(({ className }) => className)).toEqual(['TruncatePipe']);
        expect(catalog.components[0].docTags).toEqual({ since: '1.0.0' });
        expect(catalog.components[0].inputs.find(({ name }) => name === 'label')?.doc).toBe('What the button says.');
        expect(catalog.guides).toEqual([]);
        expect(existsSync(join(pkgDir, 'ng-prism/guides'))).toBe(false);
    });

    it('lists the secondary entry points, and marks the primary one', async () => {
        const { catalog } = await runCatalog(options, context);

        expect(catalog.entryPoints).toEqual([
            { importPath: 'my-lib/toast', primary: false, exports: ['ToastService'] },
            { importPath: 'my-lib', primary: true, exports: ['ButtonComponent', 'TruncatePipe'] }
        ]);
    });

    it('marks the entry point of the library import path as primary when it is found as an ordinary one', async () => {
        // Without a `dest`, the root ng-package.json is discovered like a secondary entry point's, and carries no `primary`.
        writeFileSync(join(tmp, 'lib', 'ng-package.json'), JSON.stringify({ lib: { entryFile: 'public-api.ts' } }), 'utf-8');

        const { catalog } = await runCatalog(options, context);

        expect(catalog.entryPoints.filter(({ primary }) => primary)).toEqual([{ importPath: 'my-lib', primary: true, exports: ['ButtonComponent', 'TruncatePipe'] }]);
        expect(catalog.entryPoints.map(({ importPath }) => importPath).sort()).toEqual(['my-lib', 'my-lib/toast']);
    });

    describe('styles and setup', () => {
        const setup = [{ provider: 'provideFixtureIcons', from: 'my-lib', args: [{ name: 'FIXTURE_ICONS', from: 'my-lib' }] }];

        function configure(catalogConfig: Record<string, unknown>): void {
            writeFileSync(join(tmp, 'ng-prism.config.ts'), `export default { catalog: ${JSON.stringify(catalogConfig)} };`, 'utf-8');
        }

        it('writes styles and setup of the config into the catalog, and fails on a setup export that does not exist', async () => {
            mkdirSync(join(pkgDir, 'assets'));
            writeFileSync(join(pkgDir, 'assets', 'fonts-bundled.css'), 'body {}', 'utf-8');
            configure({ styles: ['assets/fonts-bundled.css'], setup });

            const { catalog } = await runCatalog(options, context);

            expect(catalog.styles).toEqual(['assets/fonts-bundled.css']);
            expect(catalog.setup).toEqual(setup);
            expect(readJson<PrismCatalog>(join(pkgDir, 'ng-prism/catalog.json'))).toMatchObject({ styles: ['assets/fonts-bundled.css'], setup });
            expect(readJson<PrismCatalog>(join(cacheDir, 'catalog.json'))).toMatchObject({ styles: ['assets/fonts-bundled.css'], setup });
            expect(context.logger.warn).not.toHaveBeenCalled();

            configure({ setup: [{ provider: 'provideNothing', from: 'my-lib' }] });
            rmSync(join(tmp, 'ng-prism-cache'), { recursive: true });
            rmSync(join(pkgDir, 'ng-prism'), { recursive: true });

            await expect(runCatalog(options, context)).rejects.toThrow('provideNothing is not exported from my-lib');
            expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
            expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
        });

        it('fails on a setup argument or entry point the library does not have, naming the entry points there are', async () => {
            configure({ setup: [{ provider: 'provideFixtureIcons', from: 'my-lib', args: [{ name: 'NOTHING', from: 'my-lib/nowhere' }] }] });

            await expect(runCatalog(options, context)).rejects.toThrow('my-lib/nowhere is no entry point of the library (my-lib/toast, my-lib)');
            expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
        });

        it('leaves a style out with a warning when the package does not have it', async () => {
            configure({ styles: ['assets/missing.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog).not.toHaveProperty('styles');
            expect(context.logger.warn).toHaveBeenCalledWith(
                `⚠ ng-prism: catalog.styles: assets/missing.css is not in the package at ${pkgDir}, so apps cannot load it; it is left out.`
            );
            expect(readFileSync(join(pkgDir, 'ng-prism/catalog.json'), 'utf-8')).not.toContain('"styles"');
        });

        it('leaves a style out with a warning when the library is not built yet', async () => {
            rmSync(pkgDir, { recursive: true, force: true });
            configure({ styles: ['assets/fonts-bundled.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog).not.toHaveProperty('styles');
            expect(context.logger.warn).toHaveBeenCalledWith(expect.stringContaining(`assets/fonts-bundled.css is not in the package at ${pkgDir}`));
        });

        it('leaves a style out with a warning when no package folder is known', async () => {
            writeFileSync(join(tmp, 'lib', 'ng-package.json'), JSON.stringify({ lib: { entryFile: 'public-api.ts' } }), 'utf-8');
            configure({ styles: ['assets/fonts-bundled.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog).not.toHaveProperty('styles');
            expect(context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('no package folder is known'));
        });

        it('fails on a style that leaves the package before it writes anything', async () => {
            configure({ styles: ['../outside.css'] });

            await expect(runCatalog(options, context)).rejects.toThrow('catalog.styles');
            expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
            expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
        });

        it('writes neither field when the config sets none', async () => {
            const { catalog } = await runCatalog(options, context);

            expect(Object.keys(catalog)).toEqual(['formatVersion', 'generator', 'library', 'entryPoints', 'guides', 'rules', 'components', 'services', 'pipes', 'types']);
        });
    });

    describe('tokens', () => {
        function configure(catalogConfig: Record<string, unknown>): void {
            writeFileSync(join(tmp, 'ng-prism.config.ts'), `export default { catalog: ${JSON.stringify(catalogConfig)} };`, 'utf-8');
        }

        /** The token files of the fixture package, in the built package of the library. */
        function buildTokenFiles(files?: Record<string, string>): void {
            const tokensPackage = createTokensPackage(files);

            cpSync(tokensPackage.dir, pkgDir, { recursive: true });
            tokensPackage.cleanup();
        }

        it('writes the tokens of the package into the catalog, named by the package and read from the built files', async () => {
            buildTokenFiles();
            configure({ tokens: ['styles/_tokens.scss', 'styles/theme.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog.tokens?.map(({ name }) => name)).toEqual([
                '$fx-color-brand',
                '$fx-space-small',
                '$fx-space-large',
                '--surface',
                '--text',
                '--space-unit',
                '--surface'
            ]);
            expect(catalog.tokens?.[2]).toStrictEqual({
                name: '$fx-space-large',
                value: '32px',
                kind: 'size',
                usage: 'tokens.$fx-space-large',
                use: "@use 'my-lib/styles/tokens';",
                file: 'styles/_tokens.scss'
            });
            expect(readJson<PrismCatalog>(join(pkgDir, 'ng-prism/catalog.json')).tokens).toEqual(catalog.tokens);
            expect(readJson<PrismCatalog>(join(cacheDir, 'catalog.json')).tokens).toEqual(catalog.tokens);
            // After the setup, before the rules and the classes.
            expect(Object.keys(catalog)).toEqual([
                'formatVersion',
                'generator',
                'library',
                'entryPoints',
                'guides',
                'tokens',
                'rules',
                'components',
                'services',
                'pipes',
                'types'
            ]);
            expect(context.logger.warn).not.toHaveBeenCalled();
        });

        it('names the SCSS tokens after the name of the package, not the folder it was built into', async () => {
            writeFileSync(join(tmp, 'lib', 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.2.3' }), 'utf-8');
            buildTokenFiles();
            configure({ tokens: ['styles/_tokens.scss'] });

            const { catalog } = await runCatalog({ ...options, libraryImportPath: undefined }, context);

            expect(catalog.tokens?.map(({ use }) => use)).toEqual(Array(3).fill("@use '@acme/ui/styles/tokens';"));
        });

        it('reads CSS tokens without sass, and leaves tokens out of the catalog when the files have none', async () => {
            buildTokenFiles({ 'styles/empty.css': 'body { color: red; }' });
            configure({ tokens: ['styles/empty.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog).not.toHaveProperty('tokens');
            expect(readFileSync(join(pkgDir, 'ng-prism/catalog.json'), 'utf-8')).not.toContain('"tokens"');
        });

        it('leaves a token file out with a warning when the package does not have it, and reads the others', async () => {
            buildTokenFiles();
            configure({ tokens: ['styles/missing.scss', 'styles/theme.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog.tokens?.map(({ file }) => file)).toEqual(Array(4).fill('styles/theme.css'));
            expect(context.logger.warn).toHaveBeenCalledWith(
                `⚠ ng-prism: catalog.tokens: styles/missing.scss is not in the package at ${pkgDir}, so apps cannot load it; it is left out.`
            );
        });

        it('leaves the tokens out with a warning when the library is not built yet', async () => {
            rmSync(pkgDir, { recursive: true, force: true });
            configure({ tokens: ['styles/_tokens.scss'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog).not.toHaveProperty('tokens');
            expect(context.logger.warn).toHaveBeenCalledWith(expect.stringContaining(`catalog.tokens: styles/_tokens.scss is not in the package at ${pkgDir}`));
        });

        it('warns about a token file that Sass cannot compile, and still writes the catalog', async () => {
            buildTokenFiles({ 'styles/_broken.scss': "@use 'does-not-exist';\n$a: 1px;\n" });
            configure({ tokens: ['styles/_broken.scss', 'styles/theme.css'] });

            const { catalog } = await runCatalog(options, context);

            expect(catalog.tokens?.map(({ file }) => file)).toEqual(Array(4).fill('styles/theme.css'));
            expect(context.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/^⚠ ng-prism: catalog\.tokens: Sass cannot compile styles\/_broken\.scss/));
        });

        it('fails on a token path that leaves the package before it writes anything', async () => {
            configure({ tokens: ['../outside.scss'] });

            await expect(runCatalog(options, context)).rejects.toThrow('catalog.tokens');
            expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
            expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
        });

        it('fails with what to install when there are SCSS tokens and no sass, before it writes anything', async () => {
            buildTokenFiles();
            configure({ tokens: ['styles/_tokens.scss'] });
            jest.resetModules();
            jest.doMock('sass', () => {
                throw Object.assign(new Error("Cannot find module 'sass'"), { code: 'MODULE_NOT_FOUND' });
            });

            try {
                const { runCatalog: runWithoutSass } = await import('./run-catalog.js');

                await expect(runWithoutSass(options, context)).rejects.toThrow('catalog.tokens needs sass: install it with npm i -D sass');
                expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
                expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
            } finally {
                jest.dontMock('sass');
                jest.resetModules();
            }
        });
    });

    it('leaves prism-manifest.ts alone', async () => {
        const manifest = join(cacheDir, 'prism-manifest.ts');

        mkdirSync(cacheDir, { recursive: true });
        writeFileSync(manifest, '// a running styleguide watches this\n', 'utf-8');
        utimesSync(manifest, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'));

        const before = statSync(manifest);

        await runCatalog(options, context);

        expect(statSync(manifest).mtimeMs).toBe(before.mtimeMs);
        expect(readFileSync(manifest, 'utf-8')).toBe('// a running styleguide watches this\n');
        expect(readdirSync(cacheDir).sort()).toEqual(['catalog.json', 'catalog.local.json', 'guides', 'prism-manifest.ts']);
    });

    it('does not write a manifest when there was none', async () => {
        await runCatalog(options, context);

        expect(existsSync(join(cacheDir, 'prism-manifest.ts'))).toBe(false);
    });

    it('leaves no guide behind that the config no longer lists', async () => {
        await runCatalog(options, context);
        writeFileSync(join(tmp, 'ng-prism.config.ts'), 'export default {};', 'utf-8');
        await runCatalog(options, context);

        expect(existsSync(join(pkgDir, 'ng-prism/guides'))).toBe(false);
        expect(existsSync(join(cacheDir, 'guides'))).toBe(false);
        expect(readJson<PrismCatalog>(join(pkgDir, 'ng-prism/catalog.json')).guides).toEqual([]);
    });

    it('reads the cache folder from cacheDir, relative to the workspace root', async () => {
        const result = await runCatalog({ ...options, cacheDir: 'custom-cache' }, context);

        expect(result.cacheDir).toBe(join(tmp, 'custom-cache', 'my-lib-prism'));
        expect(existsSync(join(tmp, 'custom-cache/my-lib-prism/catalog.json'))).toBe(true);
        expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
    });

    it('takes the project and target from the options when it runs without a target', async () => {
        const withoutTarget = { ...context, target: undefined } as BuilderContext;

        await runCatalog(options, withoutTarget);

        expect(readJson(join(cacheDir, 'catalog.local.json'))).toMatchObject({ project: 'my-lib', target: 'prism-catalog' });

        await runCatalog({ ...options, libraryProject: undefined }, withoutTarget);

        expect(readJson(join(cacheDir, 'catalog.local.json'))).toMatchObject({ project: 'my-lib-prism', target: 'prism-catalog' });
    });

    it('takes the import path from the name of the package.json when libraryImportPath is not set: apps import the library by it', async () => {
        writeFileSync(join(tmp, 'lib', 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.2.3' }), 'utf-8');

        const { catalog } = await runCatalog({ ...options, libraryImportPath: undefined }, context);

        expect(catalog.entryPoints.map(({ importPath, primary }) => [importPath, primary])).toEqual([
            ['@acme/ui/toast', false],
            ['@acme/ui', true]
        ]);
        expect(catalog.components[0].importPath).toBe('@acme/ui');
    });

    it('keeps an explicit libraryImportPath over the name of the package.json', async () => {
        writeFileSync(join(tmp, 'lib', 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.2.3' }), 'utf-8');

        const { catalog } = await runCatalog({ ...options, libraryImportPath: 'my-lib' }, context);

        expect(catalog.entryPoints.map(({ importPath }) => importPath)).toEqual(['my-lib/toast', 'my-lib']);
    });

    it('falls back to libraryProject for the import path when the library has no package.json', async () => {
        rmSync(join(tmp, 'lib', 'package.json'));

        const { catalog } = await runCatalog({ ...options, libraryImportPath: undefined, libraryProject: 'lib-project' }, context);

        expect(catalog.entryPoints.map(({ importPath }) => importPath)).toEqual(['lib-project/toast', 'lib-project']);
        expect(catalog.library).toEqual({ name: 'lib-project' });
    });

    it('names the library after the library import path when there is no package.json', async () => {
        rmSync(join(tmp, 'lib', 'package.json'));

        const { catalog } = await runCatalog(options, context);

        expect(catalog.library).toEqual({ name: 'my-lib' });
    });

    it('records the version of @ng-prism/core as the generator', async () => {
        const { catalog } = await runCatalog(options, context);

        expect(catalog.generator).toEqual({ name: '@ng-prism/core', version: readJson<{ version: string }>(join(__dirname, '..', '..', '..', 'package.json')).version });
    });

    it('logs the counts and where the catalog went', async () => {
        await runCatalog(options, context);

        expect(context.logger.info).toHaveBeenCalledWith(
            `ng-prism: Wrote catalog with 1 component(s), 1 service(s), 1 pipe(s) to ${join(pkgDir, 'ng-prism/catalog.json')}`
        );
        expect(context.logger.info).toHaveBeenCalledWith(`ng-prism: Wrote catalog with 1 component(s), 1 service(s), 1 pipe(s) to ${join(cacheDir, 'catalog.json')}`);
    });

    it('fails on a missing guide before it writes anything', async () => {
        writeFileSync(join(tmp, 'ng-prism.config.ts'), "export default { catalog: { guides: ['docs/missing.md'] } };", 'utf-8');

        await expect(runCatalog(options, context)).rejects.toThrow('docs/missing.md');
        expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
        expect(existsSync(join(pkgDir, 'ng-prism'))).toBe(false);
    });

    it('fails when the entry point resolves to no entry file', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        try {
            // A directory without an ng-package.json, and none below it.
            await expect(runCatalog({ ...options, entryPoint: 'docs' }, context)).rejects.toThrow('"docs"');
            expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
        } finally {
            warn.mockRestore();
        }
    });

    describe('strictShowcase', () => {
        beforeEach(() => {
            writeFileSync(join(tmp, 'ng-prism.config.ts'), 'export default { strictShowcase: true };', 'utf-8');
            writeFileSync(
                join(tmp, 'lib', 'broken.component.ts'),
                [
                    "import { Component } from '@angular/core';",
                    "import { Showcase } from './showcase.js';",
                    '',
                    "@Showcase({ title: 'Broken', bg: 'rainbow' })",
                    "@Component({ selector: 'my-broken', standalone: true, template: '' })",
                    'export class BrokenComponent {}',
                    ''
                ].join('\n'),
                'utf-8'
            );
            writeFileSync(join(tmp, 'lib', 'public-api.ts'), "export { BrokenComponent } from './broken.component.js';\n", 'utf-8');
        });

        it('fails on dropped values, as the build does, and writes nothing', async () => {
            const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

            try {
                await expect(runCatalog(options, context)).rejects.toThrow(/strictShowcase is enabled and 1 @Showcase value\(s\) were dropped/);
                expect(existsSync(join(tmp, 'ng-prism-cache'))).toBe(false);
            } finally {
                warn.mockRestore();
            }
        });

        it('only warns while strictShowcase is off', async () => {
            writeFileSync(join(tmp, 'ng-prism.config.ts'), 'export default {};', 'utf-8');

            const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

            try {
                const { catalog } = await runCatalog(options, context);

                expect(catalog.components.map(({ className }) => className)).toEqual(['BrokenComponent']);
                expect(warn).toHaveBeenCalledWith(expect.stringContaining('BrokenComponent'));
            } finally {
                warn.mockRestore();
            }
        });
    });
});
