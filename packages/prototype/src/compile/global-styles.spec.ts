import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { write } from '../__test-utils__/tree.js';
import { compileGlobalStyles } from './global-styles.js';

let fixture: FixtureWorkspace;
let root: string;

beforeAll(async () => {
    fixture = await createFixtureWorkspace();
    root = fixture.root;
});

afterAll(() => fixture.cleanup());

const options = (): { root: string; includePaths: string[] } => ({ root, includePaths: [join(root, 'src/styles')] });

describe('compileGlobalStyles', () => {
    it('compiles library and app styles with includePaths and node_modules, a small font inline, a big image dropped', async () => {
        const files = [join(root, 'node_modules/fixture-lib/styles/global.css'), join(root, 'src/styles.scss')];

        const { css, warnings } = await compileGlobalStyles(files, options());

        expect(css).toContain('url(data:font/woff2;base64,');
        expect(css).toContain('background-image: none');
        // The token from the library in node_modules, the colour from the theme in the include paths.
        expect(css).toMatch(/body\s*{[^}]*padding: 16px;[^}]*color: #1a1a1a;/);
        expect(css.indexOf('Fixture Icons')).toBeLessThan(css.indexOf('body'));
        expect(warnings).toEqual([expect.stringContaining('1 image')]);
    });

    it('names every stylesheet it read, the partials that Sass loaded included', async () => {
        const files = [join(root, 'node_modules/fixture-lib/styles/global.css'), join(root, 'src/styles.scss')];

        const { loadedFiles } = await compileGlobalStyles(files, options());

        expect(loadedFiles.map((file) => realpathSync(file)).sort()).toEqual(
            [...files, join(root, 'src/styles/_theme.scss'), join(root, 'node_modules/fixture-lib/styles/_tokens.scss')].map((file) => realpathSync(file)).sort()
        );
    });

    it('names a partial that failed to compile, so that fixing it counts as a change', async () => {
        write(join(root, 'src/styles/_broken-partial.scss'), '.broken { color: $nowhere; }\n');
        write(join(root, 'src/uses-broken.scss'), "@use 'broken-partial';\n");

        const { loadedFiles } = await compileGlobalStyles([join(root, 'src/uses-broken.scss')], options());

        expect(loadedFiles.map((file) => realpathSync(file))).toEqual(
            expect.arrayContaining([realpathSync(join(root, 'src/uses-broken.scss')), realpathSync(join(root, 'src/styles/_broken-partial.scss'))])
        );
    });

    it('finds a url next to the file, then in the include paths, then in node_modules', async () => {
        write(join(root, 'src/extra/near.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
        write(join(root, 'src/styles/shared.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
        write(
            join(root, 'src/extra/extra.scss'),
            ".near { background: url('./near.svg'); }\n.shared { background: url('shared.svg'); }\n.package { background: url('fixture-lib/styles/fixture-icons.woff2'); }\n"
        );

        const { css } = await compileGlobalStyles([join(root, 'src/extra/extra.scss')], options());

        expect(css.match(/url\(data:image\/svg\+xml;base64,/g)).toHaveLength(2);
        expect(css).toContain('url(data:font/woff2;base64,');
    });

    it('takes plain CSS as it is written, native nesting included', async () => {
        const nested = '.card {\n    color: red;\n    @media (width > 600px) {\n        color: green;\n    }\n}\n';

        write(join(root, 'src/nested.css'), nested);

        expect((await compileGlobalStyles([join(root, 'src/nested.css')], options())).css).toBe(nested);
    });

    it('resolves a ~ import from node_modules', async () => {
        write(join(root, 'src/tilde.scss'), "@use '~fixture-lib/styles/tokens';\n.tilde { color: tokens.$fx-color-brand; }\n");

        const { css, warnings } = await compileGlobalStyles([join(root, 'src/tilde.scss')], options());

        expect(css).toContain('color: #0055ff');
        expect(warnings).toEqual([]);
    });

    it('leaves out a stylesheet that does not compile, and says which', async () => {
        write(join(root, 'src/broken.scss'), '.broken { color: $nowhere; }\n');

        const { css, warnings } = await compileGlobalStyles([join(root, 'src/broken.scss'), join(root, 'src/styles.scss')], options());

        expect(css).toContain('padding: 16px');
        expect(warnings).toEqual([expect.stringMatching(/src\/broken\.scss.*left out.*Undefined variable/s)]);
    });
});
