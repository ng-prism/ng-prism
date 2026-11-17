import { discovered, emptyCatalog, testLibCatalog } from './__test-utils__/catalogs.js';
import { buildInstructions } from './instructions.js';

describe('buildInstructions', () => {
    it('names each library with its version and source, and its guides', () => {
        const text = buildInstructions({ catalogs: [discovered(testLibCatalog())], warnings: [] }, '/app');

        expect(text).toContain('- test-lib 0.0.1 (npm), guides: conventions');
    });

    it('says to look components up before writing a template and to check it afterwards', () => {
        const text = buildInstructions({ catalogs: [discovered(testLibCatalog())], warnings: [] }, '/app');

        expect(text).toMatch(/`search`.*`get_component`.*`get_guide`/s);
        expect(text).toContain('`check_template`');
    });

    it('asks for the names from the imports of the standalone component and explains what the findings are worth', () => {
        const text = buildInstructions({ catalogs: [discovered(testLibCatalog())], warnings: [] }, '/app');

        expect(text).toMatch(/`imports`.*`imports` array of the standalone component/s);
        expect(text).toContain('only applies to the template of a standalone component');
        expect(text).toContain('without `imports`, the check reports no missing imports at all, and an unknown input or a forms binding only as a hint');
        expect(text).toMatch(/severity `error` is provable/);
        expect(text).toMatch(/`hint` needs your judgement/);
    });

    it('gives the command for a stale catalog of the workspace', () => {
        const text = buildInstructions(
            { catalogs: [discovered(emptyCatalog('ws-lib'), { source: 'workspace', stale: { command: 'npx nx run ws-lib:prism-catalog' } })], warnings: [] },
            '/app'
        );

        expect(text).toContain('- ws-lib 1.0.0 (workspace)');
        expect(text).toContain('stale');
        expect(text).toContain('`npx nx run ws-lib:prism-catalog`');
    });

    it('points to list_libraries for the warnings', () => {
        expect(buildInstructions({ catalogs: [discovered(testLibCatalog())], warnings: ['a', 'b'] }, '/app')).toContain('2 warnings');
        expect(buildInstructions({ catalogs: [discovered(testLibCatalog())], warnings: [] }, '/app')).not.toMatch(/\d warning/);
    });

    it('tells how to get a catalog when there is none, with the root it looked in and the documentation', () => {
        const text = buildInstructions({ catalogs: [], warnings: [] }, '/app');

        expect(text).toContain('No ng-prism catalogs were found in /app');
        expect(text).toContain('node_modules/<package>/ng-prism/catalog.json');
        expect(text).toContain('@ng-prism/core:catalog');
        expect(text).toContain('ng generate @ng-prism/core:catalog --project <library>');
        expect(text).toContain('https://ng-prism.github.io/ng-prism/#/guide/agent-catalog');
    });

    it('says when there is none because the root is no app or workspace', () => {
        const rootWarning = '/tmp has no package.json, angular.json or nx.json.';

        expect(buildInstructions({ catalogs: [], warnings: [], rootWarning }, '/tmp')).toContain(rootWarning);
        expect(buildInstructions({ catalogs: [], warnings: [] }, '/app')).not.toContain('has no package.json');
    });
});
