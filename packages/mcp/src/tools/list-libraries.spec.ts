import { discovered, emptyCatalog, testLibCatalog } from '../__test-utils__/catalogs.js';
import { listLibraries } from './list-libraries.js';

describe('listLibraries', () => {
    it('counts the components, services and pipes of a library and lists its guides and rules', () => {
        const { libraries } = listLibraries({ catalogs: [discovered(testLibCatalog())], warnings: [] });

        expect(libraries).toHaveLength(1);
        expect(libraries[0]).toMatchObject({
            name: 'test-lib',
            version: '0.0.1',
            source: 'npm',
            components: 23,
            services: 1,
            pipes: 1,
            guides: [{ id: 'conventions', title: 'Conventions of test-lib' }]
        });
        expect(libraries[0].rules).toHaveLength(4);
        expect(libraries[0].rules[0]).toContain('imports');
    });

    it('names the source of each library and the command that writes a stale catalog anew', () => {
        const { libraries } = listLibraries({
            catalogs: [
                discovered(emptyCatalog('from-npm')),
                discovered(emptyCatalog('from-workspace'), { source: 'workspace', stale: { command: 'npx nx run from-workspace:prism-catalog' } })
            ],
            warnings: []
        });

        expect(libraries.map(({ name, source }) => [name, source])).toEqual([
            ['from-npm', 'npm'],
            ['from-workspace', 'workspace']
        ]);
        expect(libraries[0]).not.toHaveProperty('stale');
        expect(libraries[1].stale).toEqual({ command: 'npx nx run from-workspace:prism-catalog' });
    });

    it('passes the warnings of discovery on', () => {
        expect(listLibraries({ catalogs: [], warnings: ['a.json is not valid JSON'] })).toEqual({ libraries: [], warnings: ['a.json is not valid JSON'] });
    });

    it('puts the warning about the root first', () => {
        expect(listLibraries({ catalogs: [], warnings: ['a.json is not valid JSON'], rootWarning: '/tmp is no app' }).warnings).toEqual([
            '/tmp is no app',
            'a.json is not valid JSON'
        ]);
    });

    it('reads a hand-edited catalog without lists and a library without a version', () => {
        const catalog = { ...emptyCatalog('bare'), library: { name: 'bare' } } as Record<string, unknown>;

        delete catalog['components'];
        delete catalog['guides'];
        delete catalog['rules'];

        const { libraries } = listLibraries({ catalogs: [discovered(catalog as never)], warnings: [] });

        expect(libraries).toEqual([{ name: 'bare', source: 'npm', components: 0, services: 0, pipes: 0, guides: [], rules: [] }]);
    });
});
