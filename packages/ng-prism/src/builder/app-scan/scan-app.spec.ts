import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AppCatalog, type AppCatalogComponent, type AppCatalogPipe, scanApp, type ScanAppOptions } from './scan-app.js';

const APP_ROOT = join(__dirname, '__fixtures__', 'app');

function scanFixture(options: Partial<ScanAppOptions> = {}): ReturnType<typeof scanApp> {
    return scanApp({
        appRoot: APP_ROOT,
        tsconfig: join(APP_ROOT, 'tsconfig.json'),
        name: 'fixture-app',
        importFrom: join(APP_ROOT, '.ng-prism', 'prototype'),
        generatorVersion: '1.2.3',
        ...options
    });
}

describe('scanApp', () => {
    let catalog: AppCatalog;
    let warnings: string[];

    const entry = (className: string): AppCatalogComponent | undefined => catalog.components.find((component) => component.className === className);
    const pipe = (className: string): AppCatalogPipe | undefined => catalog.pipes.find((candidate) => candidate.className === className);

    beforeAll(() => {
        ({ catalog, warnings } = scanFixture());
    });

    it('lists a standalone component with inputs, outputs, content slots and an import path relative to importFrom', () => {
        expect(entry('ApplicationCardComponent')).toMatchObject({
            selector: 'app-application-card',
            standalone: true,
            title: 'Application Card',
            file: 'src/app/standalone/application-card.component.ts',
            importPath: 'src/app/standalone/application-card.component',
            contentSlots: ['*'],
            inputs: [expect.objectContaining({ name: 'tone', values: ['info', 'warn'] })]
        });
        expect(entry('ApplicationCardComponent')?.outputs).toEqual([expect.objectContaining({ name: 'opened' })]);
    });

    it('imports a declared and exported component through its module, by the paths alias', () => {
        expect(entry('BadgeComponent')).toMatchObject({ standalone: false, ngModules: [{ className: 'SharedModule', importPath: '@shared/shared.module' }] });
        expect(entry('BadgeComponent')).not.toHaveProperty('private');
    });

    it('follows a module that another module re-exports, the declaring module first', () => {
        expect(entry('ChipComponent')?.ngModules?.map(({ className }) => className)).toEqual(['UiModule', 'SharedModule']);
    });

    it('gives a module outside every paths alias the path below baseUrl', () => {
        expect(entry('ChipComponent')?.ngModules?.[0]).toEqual({ className: 'UiModule', importPath: 'src/app/ui/ui.module' });
    });

    it('marks a declared component that no module exports as private, with its module', () => {
        expect(entry('SecretComponent')?.private).toEqual({ declaredIn: 'SharedModule', file: 'src/app/shared/shared.module.ts' });
        expect(entry('SecretComponent')).not.toHaveProperty('ngModules');
    });

    it('lists a pipe with its module', () => {
        expect(pipe('InitialsPipe')).toMatchObject({ pipeName: 'initials', ngModules: [expect.objectContaining({ className: 'SharedModule' })] });
    });

    it('reaches a component that only a lazy route imports', () => {
        expect(entry('LazyPageComponent')).toBeDefined();
    });

    it('leaves out what exclude matches', () => {
        expect(entry('OldComponent')).toBeDefined();

        const { catalog: withoutLegacy } = scanFixture({ exclude: (relativePath) => relativePath.startsWith('src/app/legacy/') });

        expect(withoutLegacy.components.map(({ className }) => className)).not.toContain('OldComponent');
        expect(withoutLegacy.components.map(({ className }) => className)).toContain('ApplicationCardComponent');
    });

    it('lists the classes by file, without services and without examples', () => {
        expect(catalog.components.map(({ file }) => file)).toEqual([...catalog.components.map(({ file }) => file)].sort());
        expect(catalog.components.every(({ examples }) => examples.length === 0)).toBe(true);
        expect(catalog.services).toEqual([]);
    });

    it('names the app and the generator, with the two app rules and no entry points or guides', () => {
        expect(catalog).toMatchObject({
            formatVersion: 1,
            generator: { name: '@ng-prism/core', version: '1.2.3' },
            library: { name: 'fixture-app' },
            entryPoints: [],
            guides: []
        });
        expect(catalog.library).toEqual({ name: 'fixture-app' });
        expect(catalog.rules.map(({ id, source }) => [id, source])).toEqual([
            ['app-imports', 'derived'],
            ['app-private', 'derived']
        ]);
        expect(catalog.rules[1].text).toContain('data-prism-mock="<ClassName>"');
    });

    it('links a type the app exports, by the import path of its file', () => {
        expect(entry('ApplicationCardComponent')?.outputs[0].payload).toEqual({
            text: 'CardOpened',
            links: ['CardOpened@src/app/standalone/application-card.component']
        });
        expect(catalog.types).toEqual([expect.objectContaining({ id: 'CardOpened@src/app/standalone/application-card.component', name: 'CardOpened' })]);
    });

    it('takes the description from the JSDoc of the class', () => {
        expect(entry('BadgeComponent')?.description).toBe('A count next to a label.');
    });

    it('warns about declarations it cannot read, with the module and its file', () => {
        expect(warnings).toEqual([expect.stringMatching(/^AppModule \(src\/app\/app\.module\.ts\): .*`lateDeclarations\(\)`.* declarations/)]);
    });

    it('reads no API without readApi', () => {
        const { catalog: withoutApi } = scanFixture({ readApi: false });
        const card = withoutApi.components.find(({ className }) => className === 'ApplicationCardComponent');

        expect(card).toMatchObject({ selector: 'app-application-card', inputs: [expect.objectContaining({ name: 'tone' })] });
        expect(card).not.toHaveProperty('contentSlots');
        expect(card?.outputs[0]).not.toHaveProperty('payload');
        expect(withoutApi.pipes.find(({ className }) => className === 'InitialsPipe')?.api.transform).toEqual([]);
        expect(withoutApi.types).toEqual([]);
    });

    it('names the version of @ng-prism/core as the generator when no version is given', () => {
        const { catalog: ownVersion } = scanFixture({ generatorVersion: undefined, readApi: false });
        const { version } = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf-8')) as { version: string };

        expect(ownVersion.generator).toEqual({ name: '@ng-prism/core', version });
    });

    it('warns about what TypeScript finds wrong with the tsconfig, and scans what it can', () => {
        const dir = mkdtempSync(join(tmpdir(), 'ng-prism-app-scan-'));

        try {
            writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: join(APP_ROOT, 'tsconfig.json'), compilerOptions: { notAnOption: true } }), 'utf-8');

            const result = scanFixture({ tsconfig: join(dir, 'tsconfig.json'), readApi: false });

            expect(result.warnings).toContainEqual(expect.stringContaining("Unknown compiler option 'notAnOption'"));
            expect(result.catalog.components.map(({ className }) => className)).toContain('ApplicationCardComponent');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('throws when the tsconfig cannot be read', () => {
        expect(() => scanFixture({ tsconfig: join(APP_ROOT, 'missing.json') })).toThrow(/missing\.json/);
    });
});
