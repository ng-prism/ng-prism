import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { librarySources } from './component-source.js';

let root: string;

beforeEach(() => {
    root = makeTempDir('sources');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

function catalogOf(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        formatVersion: 1,
        generator: { name: '@ng-prism/core', version: '22.10.0' },
        library: { name, version: '1.0.0' },
        entryPoints: [{ importPath: name, primary: true, exports: [] }],
        guides: [],
        rules: [],
        components: [],
        services: [],
        pipes: [],
        types: [],
        ...extra
    };
}

function npmLibrary(name: string, extra: Record<string, unknown> = {}): void {
    write(join(root, 'node_modules', name, 'ng-prism', 'catalog.json'), catalogOf(name, extra));
}

describe('librarySources', () => {
    it('takes the npm catalogs as library sources, with every entry point, the setup and the styles of the library', () => {
        write(join(root, 'package.json'), { name: 'app', dependencies: { '@acme/ui': '*', 'lib-b': '*' } });
        npmLibrary('@acme/ui', {
            entryPoints: [
                { importPath: '@acme/ui', primary: true, exports: ['ButtonComponent'] },
                { importPath: '@acme/ui/icon', primary: false, exports: [] }
            ],
            styles: ['assets/fonts.css', 'assets/reset.css'],
            setup: [{ provider: 'provideAcmeIcons', from: '@acme/ui/icon', args: [{ name: 'icons', from: '@acme/ui/icon-data' }] }]
        });
        npmLibrary('lib-b');

        expect(librarySources(root)).toEqual({
            sources: [
                {
                    kind: 'library',
                    name: '@acme/ui',
                    runtimeModules: ['@acme/ui', '@acme/ui/icon'],
                    setup: [{ provider: 'provideAcmeIcons', from: '@acme/ui/icon', args: [{ name: 'icons', from: '@acme/ui/icon-data' }] }],
                    styles: [join(root, 'node_modules/@acme/ui/assets/fonts.css'), join(root, 'node_modules/@acme/ui/assets/reset.css')],
                    catalogFile: join(root, 'node_modules/@acme/ui/ng-prism/catalog.json')
                },
                {
                    kind: 'library',
                    name: 'lib-b',
                    runtimeModules: ['lib-b'],
                    setup: [],
                    styles: [],
                    catalogFile: join(root, 'node_modules/lib-b/ng-prism/catalog.json')
                }
            ],
            warnings: []
        });
    });

    it('warns about a library of the workspace and leaves it out', () => {
        write(join(root, 'package.json'), { name: 'app', dependencies: { 'lib-b': '*' } });
        npmLibrary('lib-b');
        write(join(root, 'angular.json'), {
            projects: { 'ws-lib': { architect: { 'prism-catalog': { builder: '@ng-prism/core:catalog', options: { prismProject: 'ws-lib-prism' } } } } }
        });
        write(join(root, 'ng-prism-cache', 'ws-lib-prism', 'catalog.json'), catalogOf('@acme/ws-lib'));

        const { sources, warnings } = librarySources(root);

        expect(sources.map((source) => source.name)).toEqual(['lib-b']);
        expect(warnings).toEqual([expect.stringContaining("libraries from the workspace's own sources are not supported yet")]);
        expect(warnings[0]).toContain('@acme/ws-lib');
    });

    it('passes on what the discovery warns about', () => {
        write(join(root, 'package.json'), { name: 'app', dependencies: { 'lib-broken': '*' } });
        write(join(root, 'node_modules', 'lib-broken', 'ng-prism', 'catalog.json'), '{ "formatVersion": ');

        const { sources, warnings } = librarySources(root);

        expect(sources).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('lib-broken')]);
    });

    it('has no sources and no warnings for an app without catalogs', () => {
        write(join(root, 'package.json'), { name: 'app', dependencies: {} });

        expect(librarySources(root)).toEqual({ sources: [], warnings: [] });
    });

    it('warns when the root is no app at all', () => {
        const { sources, warnings } = librarySources(root);

        expect(sources).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('no package.json, angular.json or nx.json')]);
    });
});
