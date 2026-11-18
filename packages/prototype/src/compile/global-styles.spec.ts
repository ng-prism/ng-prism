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

    describe('with a CSS @import, which Sass leaves to the Angular CLI', () => {
        const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';

        beforeAll(() => {
            // A theme that only the `style` condition of the package's exports names, with an image next to it.
            write(join(root, 'node_modules/fixture-theme/package.json'), {
                name: 'fixture-theme',
                version: '1.0.0',
                exports: { './theme.css': { style: './dist/theme.css' } }
            });
            write(
                join(root, 'node_modules/fixture-theme/dist/theme.css'),
                ':root {\n    --fx-theme-primary: #663399;\n}\n.fx-theme {\n    background: url(./mark.svg);\n}\n'
            );
            write(join(root, 'node_modules/fixture-theme/dist/mark.svg'), SVG);
            // Vendor CSS of the app that imports more of its own, each with an asset next to it.
            write(join(root, 'src/vendor/vendor.css'), "@charset \"utf-8\";\n@import './fonts/fonts.css';\n.vendor {\n    background: url('vendor.svg');\n}\n");
            write(join(root, 'src/vendor/vendor.svg'), SVG);
            write(join(root, 'src/vendor/fonts/fonts.css'), "@font-face {\n    font-family: Vendor;\n    src: url(vendor.woff2) format('woff2');\n}\n");
            write(join(root, 'src/vendor/fonts/vendor.woff2'), 'wOF2');
            write(join(root, 'src/vendor/print.css'), '.print {\n    color: black;\n}\n');
            write(join(root, 'src/vendor/grid.css'), '.grid {\n    display: grid;\n}\n');
            // A global SCSS and a plain CSS that import them.
            write(join(root, 'src/themed.scss'), "@use 'theme';\n@import 'fixture-theme/theme.css';\n.app {\n    color: theme.$app-text;\n}\n");
            write(join(root, 'src/plain-import.css'), "@import 'vendor/vendor.css';\n.plain {\n    color: red;\n}\n");
        });

        it('inlines a stylesheet of a package that a global SCSS imports, through the style condition of its exports', async () => {
            const { css, warnings } = await compileGlobalStyles([join(root, 'src/themed.scss')], options());

            expect(css).not.toContain('@import');
            expect(css).toContain('--fx-theme-primary: #663399');
            // The image of the theme, found next to the theme rather than next to themed.scss.
            expect(css).toMatch(/\.fx-theme\s*{\s*background: url\(data:image\/svg\+xml;base64,/);
            expect(css.indexOf('--fx-theme-primary')).toBeLessThan(css.indexOf('.app'));
            expect(warnings).toEqual([]);
        });

        it('inlines a relative import of plain CSS, and what that imports, with the url() of each found next to it', async () => {
            const { css, warnings } = await compileGlobalStyles([join(root, 'src/plain-import.css')], options());

            expect(css).not.toContain('@import');
            expect(css).not.toContain('@charset');
            expect(css).toContain('url(data:font/woff2;base64,');
            expect(css).toMatch(/\.vendor\s*{\s*background: url\(data:image\/svg\+xml;base64,/);
            expect(css.indexOf('@font-face')).toBeLessThan(css.indexOf('.vendor'));
            expect(css.indexOf('.vendor')).toBeLessThan(css.indexOf('.plain'));
            expect(warnings).toEqual([]);
        });

        it('resolves a ~ import of a package', async () => {
            write(join(root, 'src/tilde-import.css'), "@import '~fixture-theme/theme.css';\n");

            const { css, warnings } = await compileGlobalStyles([join(root, 'src/tilde-import.css')], options());

            expect(css).toContain('--fx-theme-primary: #663399');
            expect(warnings).toEqual([]);
        });

        it('keeps the media, supports and layer conditions of an import around the CSS it inlines', async () => {
            write(
                join(root, 'src/conditional-import.css'),
                '@import \'./vendor/print.css\' print;\n@import url("./vendor/grid.css") layer(vendor) supports(display: grid) screen and (min-width: 600px);\n'
            );

            const { css } = await compileGlobalStyles([join(root, 'src/conditional-import.css')], options());

            expect(css).not.toContain('@import');
            expect(css).toMatch(/@media print\s*{\s*\.print\s*{/);
            expect(css).toMatch(/@media screen and \(min-width: 600px\)\s*{\s*@supports \(display: grid\)\s*{\s*@layer vendor\s*{\s*\.grid\s*{/);
        });

        it('leaves out an import it cannot resolve and one of a remote address, and names each in a warning', async () => {
            write(
                join(root, 'src/missing-import.scss'),
                "/* @import 'commented/out.css'; */\n@import 'nowhere/theme.css';\n@import url('https://fonts.example.com/css?family=Inter');\n.kept {\n    color: red;\n}\n"
            );

            const { css, warnings } = await compileGlobalStyles([join(root, 'src/missing-import.scss')], options());

            expect(css).not.toContain('nowhere');
            expect(css).not.toContain('fonts.example.com');
            // A comment is no import.
            expect(css).toContain("/* @import 'commented/out.css'; */");
            expect(css).toContain('.kept');
            expect(warnings).toEqual([
                expect.stringMatching(/nowhere\/theme\.css.*src\/missing-import\.scss.*left out/s),
                expect.stringMatching(/https:\/\/fonts\.example\.com.*src\/missing-import\.scss.*left out/s)
            ]);
        });

        it('names each stylesheet it imported, so that changing one builds the runtime anew', async () => {
            const { loadedFiles } = await compileGlobalStyles([join(root, 'src/plain-import.css'), join(root, 'src/themed.scss')], options());

            expect(loadedFiles.map((file) => realpathSync(file))).toEqual(
                expect.arrayContaining(
                    ['src/vendor/vendor.css', 'src/vendor/fonts/fonts.css', 'node_modules/fixture-theme/dist/theme.css'].map((file) => realpathSync(join(root, file)))
                )
            );
        });
    });

    it('leaves out a stylesheet that does not compile, and says which', async () => {
        write(join(root, 'src/broken.scss'), '.broken { color: $nowhere; }\n');

        const { css, warnings } = await compileGlobalStyles([join(root, 'src/broken.scss'), join(root, 'src/styles.scss')], options());

        expect(css).toContain('padding: 16px');
        expect(warnings).toEqual([expect.stringMatching(/src\/broken\.scss.*left out.*Undefined variable/s)]);
    });
});
