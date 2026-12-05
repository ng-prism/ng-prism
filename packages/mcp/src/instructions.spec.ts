import { discovered, emptyCatalog, testLibCatalog, tokensCatalog } from './__test-utils__/catalogs.js';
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

    it('names get_tokens, with what to write and what an SCSS file needs, only when a library has tokens', () => {
        const withTokens = buildInstructions({ catalogs: [discovered(testLibCatalog()), discovered(tokensCatalog())], warnings: [] }, '/app');

        expect(withTokens).toMatch(/design tokens.*`get_tokens`.*`usage`.*`use`/s);
        // A custom property works in inline styles of plain CSS too, an SCSS token does not.
        expect(withTokens).toMatch(/`var\(--…\)`\) works in any stylesheet; an SCSS token only in styles compiled as SCSS/);
        expect(buildInstructions({ catalogs: [discovered(testLibCatalog())], warnings: [] }, '/app')).not.toContain('get_tokens');
        expect(buildInstructions({ catalogs: [discovered(emptyCatalog('plain', { tokens: [] }))], warnings: [] }, '/app')).not.toContain('get_tokens');
        expect(buildInstructions({ catalogs: [], warnings: [] }, '/app')).not.toContain('get_tokens');
    });

    it('names the source of an app catalog', () => {
        const text = buildInstructions({ catalogs: [discovered(emptyCatalog('my-app'), { source: 'app' })], warnings: [] }, '/app');

        expect(text).toContain('- my-app 1.0.0 (app)');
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

    it('says in one passive line that there are none, with the root it looked in and the documentation', () => {
        const text = buildInstructions({ catalogs: [], warnings: [] }, '/app');

        expect(text).toBe(
            'ng-prism catalog server: no catalogs of Angular libraries were found under /app. If the user asks about the components of an Angular library, https://ng-prism.github.io/ng-prism/#/guide/agent-catalog says how a library publishes one.'
        );
    });

    it('asks nothing of the agent without catalogs, and leaves the warning about the root to list_libraries', () => {
        const rootWarning = '/tmp has no package.json, angular.json or nx.json. Ask the user to start the client in the app.';
        const text = buildInstructions({ catalogs: [], warnings: [], rootWarning }, '/tmp');

        expect(text).not.toContain(rootWarning);
        expect(text).not.toMatch(/\bask\b|\brun\b|set it up/i);
        expect(text.split('\n')).toHaveLength(1);
    });

    it('mentions the warnings of list_libraries in the same line without catalogs', () => {
        const text = buildInstructions({ catalogs: [], warnings: ['a', 'b'] }, '/app');

        expect(text.split('\n')).toHaveLength(1);
        expect(text).toContain('`list_libraries` has 2 warnings about catalogs that were skipped or not written yet.');
    });
});
