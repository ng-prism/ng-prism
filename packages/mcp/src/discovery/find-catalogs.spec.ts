import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { findCatalogs, SUPPORTED_FORMAT_VERSION } from './find-catalogs.js';
import { walkFiles } from './walk-files.js';

// The real walk with a seam: a test checks that discovery does not walk at all.
jest.mock('./walk-files.js', () => {
    const actual = jest.requireActual('./walk-files.js');

    return { ...actual, walkFiles: jest.fn(actual.walkFiles) };
});

let root: string;

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ng-prism-mcp-find-'));
    jest.mocked(walkFiles).mockClear();
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
}

function catalogOf(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        formatVersion: 1,
        generator: { name: '@ng-prism/core', version: '22.10.0' },
        library: { name, version: '1.0.0' },
        entryPoints: [],
        guides: [],
        rules: [],
        components: [],
        services: [],
        pipes: [],
        types: [],
        ...extra
    };
}

function packageJson(dependencies: string[], devDependencies: string[] = []): void {
    write(join(root, 'package.json'), {
        name: 'app',
        dependencies: Object.fromEntries(dependencies.map((name) => [name, '*'])),
        devDependencies: Object.fromEntries(devDependencies.map((name) => [name, '*']))
    });
}

function npmCatalog(name: string, content: unknown = catalogOf(name)): void {
    write(join(root, 'node_modules', name, 'ng-prism', 'catalog.json'), content);
}

function angularJson(projects: Record<string, Record<string, unknown>>): void {
    write(join(root, 'angular.json'), {
        projects: Object.fromEntries(Object.entries(projects).map(([name, targets]) => [name, { architect: targets }]))
    });
}

function catalogTarget(options: Record<string, unknown>, key: 'builder' | 'executor' = 'builder'): Record<string, unknown> {
    return { [key]: '@ng-prism/core:catalog', options };
}

function cacheCatalog(prismProject: string, libraryName: string, cacheDir = 'ng-prism-cache'): string {
    const dir = join(root, cacheDir, prismProject);

    write(join(dir, 'catalog.json'), catalogOf(libraryName));
    return dir;
}

describe('findCatalogs, npm', () => {
    it('finds a catalog in node_modules for a dependency', () => {
        packageJson(['lib-a']);
        npmCatalog('lib-a');

        expect(findCatalogs(root)).toEqual({
            catalogs: [
                expect.objectContaining({
                    source: 'npm',
                    dir: join(root, 'node_modules', 'lib-a', 'ng-prism'),
                    catalog: expect.objectContaining({ library: { name: 'lib-a', version: '1.0.0' } })
                })
            ],
            warnings: []
        });
    });

    it('also reads devDependencies and scoped packages, and skips packages without a catalog', () => {
        packageJson(['@acme/ui', 'plain'], ['lib-dev']);
        npmCatalog('@acme/ui');
        npmCatalog('lib-dev');
        write(join(root, 'node_modules', 'plain', 'package.json'), { name: 'plain' });

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs.map((found) => found.catalog.library.name)).toEqual(['@acme/ui', 'lib-dev']);
        expect(warnings).toEqual([]);
    });

    it('warns and skips invalid JSON and a catalog without formatVersion', () => {
        packageJson(['lib-broken', 'lib-old', 'lib-fine']);
        npmCatalog('lib-broken', '{ "formatVersion": ');
        npmCatalog('lib-old', { library: { name: 'lib-old' }, components: [] });
        npmCatalog('lib-fine');

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs.map((found) => found.catalog.library.name)).toEqual(['lib-fine']);
        expect(warnings).toEqual([expect.stringContaining('lib-broken'), expect.stringContaining('lib-old')]);
        expect(warnings[0]).toMatch(/not valid JSON/);
        expect(warnings[1]).toMatch(/formatVersion/);
    });

    it('skips a catalog that is no object or has no library name, with a warning', () => {
        packageJson(['lib-array', 'lib-nameless']);
        npmCatalog('lib-array', '[]');
        npmCatalog('lib-nameless', { formatVersion: 1, library: {} });

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('lib-array'), expect.stringContaining('lib-nameless')]);
    });

    it('reads a catalog with a higher formatVersion and warns to update @ng-prism/mcp', () => {
        packageJson(['lib-new']);
        npmCatalog('lib-new', catalogOf('lib-new', { formatVersion: SUPPORTED_FORMAT_VERSION + 1 }));

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toEqual([expect.objectContaining({ source: 'npm', catalog: expect.objectContaining({ formatVersion: 2 }) })]);
        expect(warnings).toEqual([expect.stringContaining('lib-new')]);
        expect(warnings[0]).toContain('@ng-prism/mcp');
        expect(warnings[0]).toMatch(/update/i);
    });

    it('warns about an unreadable package.json and finds no npm catalogs', () => {
        write(join(root, 'package.json'), '{ not json');
        npmCatalog('lib-a');

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('package.json')]);
    });

    it('has nothing to say about a workspace without package.json', () => {
        angularJson({});

        expect(findCatalogs(root)).toEqual({ catalogs: [], warnings: [] });
    });

    it('says that a root without package.json, angular.json or nx.json is no app or workspace, and what to do', () => {
        const { catalogs, warnings, rootWarning } = findCatalogs(root);

        expect(catalogs).toEqual([]);
        expect(warnings).toEqual([]);
        expect(rootWarning).toContain(`${root} has no package.json, angular.json or nx.json`);
        expect(rootWarning).toMatch(/start the client in the app .*--root/);
    });

    it('looks no further in a root that is no app or workspace, such as a home folder', () => {
        write(join(root, 'projects', 'lib-a', 'project.json'), { name: 'lib-a', targets: { catalog: catalogTarget({ prismProject: 'lib-a-prism' }, 'executor') } });
        cacheCatalog('lib-a-prism', 'lib-a');

        expect(findCatalogs(root)).toEqual({ catalogs: [], warnings: [], rootWarning: expect.stringContaining(root) });
        expect(walkFiles).not.toHaveBeenCalled();
    });

    it('lists every dependency once, however often package.json names it', () => {
        packageJson(['lib-a'], ['lib-a']);
        npmCatalog('lib-a');

        expect(findCatalogs(root).catalogs).toHaveLength(1);
    });
});

describe('findCatalogs, workspace', () => {
    it('finds a workspace catalog through an angular.json target', () => {
        angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'projects/lib-a/src', prismProject: 'lib-a-prism' }) } });
        const dir = cacheCatalog('lib-a-prism', 'lib-a');

        expect(findCatalogs(root)).toEqual({
            catalogs: [expect.objectContaining({ source: 'workspace', dir, catalog: expect.objectContaining({ library: { name: 'lib-a', version: '1.0.0' } }) })],
            warnings: []
        });
        expect(findCatalogs(root).catalogs[0].stale).toBeUndefined();
    });

    it('finds a workspace catalog through an angular.json target, with the ng run command when stale', () => {
        const sourceRoot = join(root, 'projects', 'lib-a', 'src');

        angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'projects/lib-a/src', prismProject: 'lib-a-prism' }) } });

        const dir = cacheCatalog('lib-a-prism', 'lib-a');

        write(join(dir, 'catalog.local.json'), { sourceRoot, generatedAt: '2026-01-01T00:00:00.000Z', project: 'lib-a', target: 'prism-catalog' });
        write(join(sourceRoot, 'button.ts'), 'export class Button {}');
        utimesSync(join(sourceRoot, 'button.ts'), new Date('2026-06-01T00:00:00.000Z'), new Date('2026-06-01T00:00:00.000Z'));

        expect(findCatalogs(root).catalogs).toEqual([expect.objectContaining({ source: 'workspace', stale: { command: 'ng run lib-a:prism-catalog' } })]);
    });

    it('does not mark a workspace catalog stale when its sources are older', () => {
        const sourceRoot = join(root, 'projects', 'lib-a', 'src');

        angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'projects/lib-a/src', prismProject: 'lib-a-prism' }) } });

        const dir = cacheCatalog('lib-a-prism', 'lib-a');

        write(join(dir, 'catalog.local.json'), { sourceRoot, generatedAt: '2026-06-01T00:00:00.000Z', project: 'lib-a', target: 'prism-catalog' });
        write(join(sourceRoot, 'button.ts'), 'export class Button {}');
        utimesSync(join(sourceRoot, 'button.ts'), new Date('2026-01-01T00:00:00.000Z'), new Date('2026-01-01T00:00:00.000Z'));

        expect(findCatalogs(root).catalogs[0].stale).toBeUndefined();
    });

    it('uses npx nx run when the workspace has nx.json', () => {
        const sourceRoot = join(root, 'libs', 'ui', 'src');

        write(join(root, 'nx.json'), {});
        write(join(root, 'libs', 'ui', 'project.json'), {
            name: 'ui',
            targets: { 'prism-catalog': catalogTarget({ entryPoint: 'libs/ui/src', prismProject: 'ui-prism' }, 'executor') }
        });

        const dir = cacheCatalog('ui-prism', 'ui');

        write(join(dir, 'catalog.local.json'), { sourceRoot, generatedAt: '2026-01-01T00:00:00.000Z', project: 'ui', target: 'prism-catalog' });
        write(join(sourceRoot, 'ui.ts'), '');
        utimesSync(join(sourceRoot, 'ui.ts'), new Date('2026-06-01T00:00:00.000Z'), new Date('2026-06-01T00:00:00.000Z'));

        expect(findCatalogs(root).catalogs).toEqual([expect.objectContaining({ source: 'workspace', stale: { command: 'npx nx run ui:prism-catalog' } })]);
    });

    it('names a project.json project after its folder when it has no name', () => {
        write(join(root, 'nx.json'), {});
        write(join(root, 'libs', 'ui', 'project.json'), { targets: { catalog: catalogTarget({ entryPoint: 'libs/ui/src', prismProject: 'ui-prism' }, 'executor') } });

        expect(findCatalogs(root).warnings).toEqual([expect.stringContaining('ui:catalog')]);
    });

    it('reads angular.json targets under targets as well as architect, with executor as well as builder', () => {
        write(join(root, 'angular.json'), {
            projects: { 'lib-a': { targets: { catalog: catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism' }, 'executor') } } }
        });
        const dir = cacheCatalog('lib-a-prism', 'lib-a');

        expect(findCatalogs(root).catalogs).toEqual([expect.objectContaining({ source: 'workspace', dir })]);
    });

    it('ignores targets of other builders', () => {
        angularJson({
            'lib-a': { build: { builder: '@angular/build:ng-packagr', options: {} }, test: { builder: '@ng-prism/core:build', options: { prismProject: 'x' } } }
        });

        expect(findCatalogs(root)).toEqual({ catalogs: [], warnings: [] });
    });

    it('reads the catalog from the cacheDir of the target, relative to the workspace root', () => {
        angularJson({ 'lib-a': { catalog: catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism', cacheDir: '.cache/prism' }) } });
        const dir = cacheCatalog('lib-a-prism', 'lib-a', '.cache/prism');

        expect(findCatalogs(root).catalogs).toEqual([expect.objectContaining({ source: 'workspace', dir })]);
    });

    it('reads the catalog from an absolute cacheDir', () => {
        const absolute = join(root, 'elsewhere');

        angularJson({ 'lib-a': { catalog: catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism', cacheDir: absolute }) } });
        write(join(absolute, 'lib-a-prism', 'catalog.json'), catalogOf('lib-a'));

        expect(findCatalogs(root).catalogs).toEqual([expect.objectContaining({ source: 'workspace', dir: join(absolute, 'lib-a-prism') })]);
    });

    it('names the command for a catalog target whose catalog was never written', () => {
        angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism' }) } });

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('ng run lib-a:prism-catalog')]);
    });

    it('names the nx command for a catalog target whose catalog was never written, in an nx workspace', () => {
        write(join(root, 'nx.json'), {});
        angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism' }) } });

        expect(findCatalogs(root).warnings).toEqual([expect.stringContaining('npx nx run lib-a:prism-catalog')]);
    });

    it('warns about a catalog target without prismProject', () => {
        angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'src' }) } });

        expect(findCatalogs(root)).toEqual({ catalogs: [], warnings: [expect.stringContaining('lib-a:prism-catalog')] });
    });

    it('warns and skips a workspace catalog without formatVersion', () => {
        angularJson({ 'lib-a': { catalog: catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism' }) } });
        write(join(root, 'ng-prism-cache', 'lib-a-prism', 'catalog.json'), { library: { name: 'lib-a' } });

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('lib-a-prism')]);
        expect(warnings[0]).toMatch(/formatVersion/);
    });

    it('warns about an angular.json or project.json that is not valid JSON, and carries on', () => {
        write(join(root, 'nx.json'), {});
        write(join(root, 'angular.json'), '{');
        write(join(root, 'libs', 'ui', 'project.json'), 'nope');
        write(join(root, 'libs', 'ok', 'project.json'), { name: 'ok', targets: { catalog: catalogTarget({ prismProject: 'ok-prism' }, 'executor') } });
        cacheCatalog('ok-prism', 'ok');

        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toHaveLength(1);
        expect(warnings).toEqual([expect.stringContaining('angular.json'), expect.stringContaining(join('libs', 'ui', 'project.json'))]);
    });

    it('tolerates an angular.json whose shape is not the usual one', () => {
        write(join(root, 'angular.json'), { projects: { 'lib-a': 'libs/lib-a', 'lib-b': { architect: 'nope' }, 'lib-c': { architect: { catalog: null } } } });

        expect(findCatalogs(root)).toEqual({ catalogs: [], warnings: [] });
    });

    it('prefers the workspace copy of a library that is also in node_modules, and warns', () => {
        packageJson(['lib-a']);
        npmCatalog('lib-a');
        angularJson({ 'lib-a': { catalog: catalogTarget({ entryPoint: 'src', prismProject: 'lib-a-prism' }) } });

        const dir = cacheCatalog('lib-a-prism', 'lib-a');
        const { catalogs, warnings } = findCatalogs(root);

        expect(catalogs).toEqual([expect.objectContaining({ source: 'workspace', dir })]);
        expect(warnings).toEqual([expect.stringContaining('lib-a')]);
        expect(warnings[0]).toMatch(/workspace/);
    });

    describe('search for project.json', () => {
        const target = catalogTarget({ prismProject: 'ui-prism' }, 'executor');

        it('skips node_modules, dist, tmp, coverage, ng-prism-cache and every dot-folder', () => {
            write(join(root, 'nx.json'), {});
            for (const skipped of ['node_modules', 'dist', 'tmp', 'coverage', 'ng-prism-cache', '.git', '.angular', '.nx', '.claude', '.cache']) {
                write(join(root, 'libs', skipped, 'project.json'), { name: skipped, targets: { catalog: target } });
            }

            expect(findCatalogs(root)).toEqual({ catalogs: [], warnings: [] });
        });

        it('finds a project.json at the root and six folders down, but not seven', () => {
            write(join(root, 'nx.json'), {});
            write(join(root, 'project.json'), { name: 'root', targets: { catalog: target } });
            write(join(root, 'a', 'b', 'c', 'd', 'e', 'f', 'project.json'), { name: 'deep', targets: { catalog: target } });
            write(join(root, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'project.json'), { name: 'too-deep', targets: { catalog: target } });

            expect(findCatalogs(root).warnings).toEqual([expect.stringContaining('root:catalog'), expect.stringContaining('deep:catalog')]);
        });

        it('lists a catalog once when a checkout of the workspace in a dot-folder declares its target again', () => {
            const project = {
                name: 'test-lib',
                targets: { 'prism-catalog': catalogTarget({ entryPoint: 'libs/test-lib', prismProject: 'test-lib-prism' }, 'executor') }
            };

            write(join(root, 'nx.json'), {});
            write(join(root, 'libs', 'test-lib', 'project.json'), project);
            write(join(root, '.claude', 'worktrees', 'feature-x', 'libs', 'test-lib', 'project.json'), project);

            const dir = cacheCatalog('test-lib-prism', 'test-lib');

            expect(findCatalogs(root)).toEqual({ catalogs: [expect.objectContaining({ source: 'workspace', dir })], warnings: [] });
        });

        it('reads a catalog that two targets write to the same folder once, and names both targets', () => {
            const project = (name: string) => ({ name, targets: { 'prism-catalog': catalogTarget({ prismProject: 'ui-prism' }, 'executor') } });

            write(join(root, 'nx.json'), {});
            write(join(root, 'libs', 'ui', 'project.json'), project('ui'));
            write(join(root, 'vendor', 'copy', 'libs', 'ui', 'project.json'), project('ui-copy'));

            const dir = cacheCatalog('ui-prism', 'ui');
            const { catalogs, warnings } = findCatalogs(root);

            expect(catalogs).toEqual([expect.objectContaining({ source: 'workspace', dir })]);
            expect(warnings).toEqual([expect.stringContaining(dir)]);
            expect(warnings[0]).toContain(`ui:prism-catalog (${join('libs', 'ui', 'project.json')})`);
            expect(warnings[0]).toContain(`ui-copy:prism-catalog (${join('vendor', 'copy', 'libs', 'ui', 'project.json')})`);
        });

        it('tells two targets of the same name apart by their file', () => {
            const project = { name: 'ui', targets: { 'prism-catalog': catalogTarget({ prismProject: 'ui-prism' }, 'executor') } };

            write(join(root, 'nx.json'), {});
            write(join(root, 'libs', 'ui', 'project.json'), project);
            write(join(root, 'vendor', 'ui', 'project.json'), project);
            cacheCatalog('ui-prism', 'ui');

            const { catalogs, warnings } = findCatalogs(root);

            expect(catalogs).toHaveLength(1);
            expect(warnings).toEqual([expect.stringMatching(/ui:prism-catalog \(libs.ui.project\.json\).*ui:prism-catalog \(vendor.ui.project\.json\)/)]);
        });

        it('does not search for project.json without nx.json: an Angular CLI workspace lists its projects in angular.json', () => {
            angularJson({ 'lib-a': { 'prism-catalog': catalogTarget({ entryPoint: 'projects/lib-a', prismProject: 'lib-a-prism' }) } });
            write(join(root, 'projects', 'lib-b', 'project.json'), { name: 'lib-b', targets: { catalog: target } });

            const dir = cacheCatalog('lib-a-prism', 'lib-a');

            expect(findCatalogs(root)).toEqual({ catalogs: [expect.objectContaining({ source: 'workspace', dir })], warnings: [] });
            expect(walkFiles).not.toHaveBeenCalled();
        });
    });
});
