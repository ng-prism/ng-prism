import { rmSync } from 'fs';
import { join } from 'path';
import type { CatalogToken } from '../../catalog/index.js';
import { createTokensPackage, type TokensPackage } from './__test-utils__/tokens-package.js';
import { readTokens } from './read-tokens.js';

describe('readTokens', () => {
    let pkg: TokensPackage;

    const read = (files: string[], libraryName = 'fixture-lib') => readTokens(files, { packageDir: pkg.dir, libraryName });
    const find = (tokens: CatalogToken[], name: string) => tokens.filter((token) => token.name === name);

    beforeEach(() => {
        pkg = createTokensPackage();
    });

    afterEach(() => {
        pkg.cleanup();
    });

    describe('SCSS', () => {
        it('resolves an SCSS variable that refers to another one through Sass', async () => {
            const { tokens, warnings } = await read(['styles/_tokens.scss']);

            expect(warnings).toEqual([]);
            expect(find(tokens, '$fx-space-large')).toStrictEqual([
                {
                    name: '$fx-space-large',
                    value: '32px',
                    kind: 'size',
                    usage: 'tokens.$fx-space-large',
                    use: "@use 'fixture-lib/styles/tokens';",
                    file: 'styles/_tokens.scss'
                }
            ]);
        });

        it('reads only the variables of the file itself, with the comment right above as description', async () => {
            const { tokens } = await read(['styles/_tokens.scss']);

            // `$blue` comes in through `@use './colours' as *`, `$-private` is private to the file.
            expect(tokens.map(({ name }) => name)).toEqual(['$fx-color-brand', '$fx-space-small', '$fx-space-large']);
            expect(tokens[0]).toMatchObject({ name: '$fx-color-brand', value: '#0055ff', kind: 'color', description: 'Brand blue' });
            expect(tokens[1]).toStrictEqual({
                name: '$fx-space-small',
                value: '16px',
                kind: 'size',
                usage: 'tokens.$fx-space-small',
                use: "@use 'fixture-lib/styles/tokens';",
                file: 'styles/_tokens.scss'
            });
        });

        it('reads the file of a package the way an app loads it: by the name of the package, the folder and the name without its partial underscore and extension', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({
                'assets/_tokens.scss': '$mpg-spacing-small: 16px;\n',
                'assets/colours/base.scss': '$mpg-blue: #0055ff;\n',
                '_root.scss': '$mpg-root: 1px;\n'
            });

            const { tokens } = await read(['assets/_tokens.scss', 'assets/colours/base.scss', '_root.scss'], '@softgarden/sg-ui-lib');

            expect(tokens.map(({ name, usage, use, file }) => ({ name, usage, use, file }))).toEqual([
                {
                    name: '$mpg-spacing-small',
                    usage: 'tokens.$mpg-spacing-small',
                    use: "@use '@softgarden/sg-ui-lib/assets/tokens';",
                    file: 'assets/_tokens.scss'
                },
                {
                    name: '$mpg-blue',
                    usage: 'base.$mpg-blue',
                    use: "@use '@softgarden/sg-ui-lib/assets/colours/base';",
                    file: 'assets/colours/base.scss'
                },
                { name: '$mpg-root', usage: 'root.$mpg-root', use: "@use '@softgarden/sg-ui-lib/root';", file: '_root.scss' }
            ]);
        });

        it('evaluates what Sass evaluates: functions, maps, lists, strings and colors', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({
                'styles/_values.scss': [
                    "@use 'sass:math';",
                    "@use 'sass:color';",
                    '$half: math.div(10px, 4);',
                    '$mixed: rgba(#0055ff, 0.5);',
                    "$font: 'Inter', sans-serif;",
                    '$breakpoints: (small: 600px, large: 1200px);',
                    '$shadow: 0 2px 4px rgba(0, 0, 0, 0.2);',
                    '$text: "a;b: c";',
                    '$named: red;',
                    ''
                ].join('\n')
            });

            const { tokens, warnings } = await read(['styles/_values.scss']);

            expect(warnings).toEqual([]);
            expect(tokens.map(({ name, value, kind }) => [name, value, kind])).toEqual([
                ['$half', '2.5px', 'size'],
                ['$mixed', 'rgba(0, 85, 255, 0.5)', 'color'],
                ['$font', '"Inter", sans-serif', 'font'],
                ['$breakpoints', '(small: 600px, large: 1200px)', 'other'],
                ['$shadow', '0 2px 4px rgba(0, 0, 0, 0.2)', 'shadow'],
                ['$text', '"a;b: c"', 'other'],
                ['$named', 'red', 'other']
            ]);
        });

        it('lists a name once even when the file assigns it twice, with the value Sass ends up with', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({ 'styles/_twice.scss': '$gap: 4px;\n// The larger gap.\n$gap: 8px;\n$other: 1px;\n' });

            const { tokens } = await read(['styles/_twice.scss']);

            expect(tokens.map(({ name, value, description }) => [name, value, description])).toEqual([
                ['$gap', '8px', 'The larger gap.'],
                ['$other', '1px', undefined]
            ]);
        });

        it('leaves out a variable that is null, and keeps one whose name is written with underscores', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({ 'styles/_odd.scss': '$off: null;\n$my_gap: 3px;\n' });

            const { tokens } = await read(['styles/_odd.scss']);

            expect(tokens.map(({ name, value, usage }) => [name, value, usage])).toEqual([['$my_gap', '3px', 'odd.$my_gap']]);
        });

        it('does not list what the file forwards, and does not take the rules of the file for tokens', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({
                'styles/_all.scss': "@forward './colours';\n$own: 1px;\n.leak { --not-a-token: 2px; }\n:root { --also-not: 3px; }\n"
            });

            const { tokens } = await read(['styles/_all.scss']);

            expect(tokens.map(({ name }) => name)).toEqual(['$own']);
        });

        it('leaves a file out with a warning when Sass cannot compile it, and reads the others', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({ 'styles/_broken.scss': "@use 'does-not-exist';\n$a: 1px;\n" });

            const { tokens, warnings } = await read(['styles/_broken.scss', 'styles/_tokens.scss']);

            expect(tokens.map(({ name }) => name)).toEqual(['$fx-color-brand', '$fx-space-small', '$fx-space-large']);
            expect(warnings).toHaveLength(1);
            expect(warnings[0]).toMatch(/^catalog\.tokens: Sass cannot compile styles\/_broken\.scss, so its variables are left out: /);
            expect(warnings[0]).toContain("Can't find stylesheet to import");
        });

        it('compiles a file that imports from a sibling folder of the package, and from the package folder itself', async () => {
            pkg.cleanup();
            pkg = createTokensPackage({
                'styles/deep/_tokens.scss': "@use '../colours' as c;\n@use 'styles/colours' as c2;\n$brand: c.$blue;\n$brand2: c2.$blue;\n"
            });

            const { tokens, warnings } = await read(['styles/deep/_tokens.scss']);

            expect(warnings).toEqual([]);
            expect(tokens.map(({ name, value }) => [name, value])).toEqual([
                ['$brand', '#0055ff'],
                ['$brand2', '#0055ff']
            ]);
        });

        it('says what to install when sass is not there, and only for a library that has SCSS tokens', async () => {
            jest.resetModules();
            jest.doMock('sass', () => {
                throw Object.assign(new Error("Cannot find module 'sass' from 'read-tokens.ts'"), { code: 'MODULE_NOT_FOUND' });
            });

            try {
                const { readTokens: readWithoutSass } = await import('./read-tokens.js');
                const options = { packageDir: pkg.dir, libraryName: 'fixture-lib' };

                await expect(readWithoutSass(['styles/_tokens.scss'], options)).rejects.toThrow('ng-prism: catalog.tokens needs sass: install it with npm i -D sass');

                const css = await readWithoutSass(['styles/theme.css'], options);

                expect(css.tokens.map(({ name }) => name)).toEqual(['--surface', '--text', '--space-unit', '--surface']);
            } finally {
                jest.dontMock('sass');
                jest.resetModules();
            }
        });

        it('does not hide another reason why sass cannot be loaded behind that hint', async () => {
            jest.resetModules();
            jest.doMock('sass', () => {
                throw new Error('sass is broken');
            });

            try {
                const { readTokens: readWithBrokenSass } = await import('./read-tokens.js');

                await expect(readWithBrokenSass(['styles/_tokens.scss'], { packageDir: pkg.dir, libraryName: 'fixture-lib' })).rejects.toThrow('sass is broken');
            } finally {
                jest.dontMock('sass');
                jest.resetModules();
            }
        });
    });

    describe('CSS', () => {
        it('reads custom properties per selector, with the media condition', async () => {
            const { tokens, warnings } = await read(['styles/theme.css']);

            expect(warnings).toEqual([]);
            expect(find(tokens, '--surface').map(({ selector }) => selector)).toEqual([':root', '@media (prefers-color-scheme: dark) :root']);
            expect(find(tokens, '--surface').map(({ value }) => value)).toEqual(['#fff', '#1b1f23']);
        });

        it('gives a custom property the var() of its name as usage, a kind by its value, and no SCSS fields', async () => {
            const { tokens } = await read(['styles/theme.css']);

            expect(tokens[0]).toStrictEqual({
                name: '--surface',
                value: '#fff',
                kind: 'color',
                usage: 'var(--surface)',
                selector: ':root',
                file: 'styles/theme.css'
            });
            expect(find(tokens, '--space-unit')[0]).toMatchObject({ value: '8px', kind: 'size' });
        });

        it('takes the comment right above a custom property as its description, and not the one above the rule', async () => {
            const { tokens } = await read(['styles/theme.css']);

            // `--text` has a comment inside `:root`; the file's own comment above `:root` is about the rule.
            expect(tokens[1]).toStrictEqual({
                name: '--text',
                value: '#091e42',
                kind: 'color',
                usage: 'var(--text)',
                selector: ':root',
                description: 'Text on the surface.',
                file: 'styles/theme.css'
            });
            expect(tokens.filter(({ description }) => description !== undefined).map(({ name }) => name)).toEqual(['--text']);
        });
    });

    it('reads the files in the order given, and the variables of a file in the order it writes them', async () => {
        const { tokens } = await read(['styles/theme.css', 'styles/_tokens.scss']);

        expect(tokens.map(({ name }) => name)).toEqual(['--surface', '--text', '--space-unit', '--surface', '$fx-color-brand', '$fx-space-small', '$fx-space-large']);
    });

    it('gives the same tokens on every run', async () => {
        const files = ['styles/_tokens.scss', 'styles/theme.css'];

        expect(JSON.stringify(await read(files))).toBe(JSON.stringify(await read(files)));
    });

    it('reads nothing, and warns about nothing, for no files', async () => {
        await expect(read([])).resolves.toEqual({ tokens: [], warnings: [] });
    });

    it('leaves a file out with a warning when it is no CSS or SCSS file', async () => {
        pkg.cleanup();
        pkg = createTokensPackage({ 'styles/tokens.json': '{}', 'styles/_indented.sass': '$a: 1px\n' });

        const { tokens, warnings } = await read(['styles/tokens.json', 'styles/_indented.sass', 'styles/theme.css']);

        expect(tokens.map(({ name }) => name)).toEqual(['--surface', '--text', '--space-unit', '--surface']);
        expect(warnings).toEqual([
            'catalog.tokens: styles/tokens.json is neither a .css nor a .scss file, so its tokens are left out.',
            'catalog.tokens: styles/_indented.sass is neither a .css nor a .scss file, so its tokens are left out.'
        ]);
    });

    it('leaves a file out with a warning when it cannot be read', async () => {
        rmSync(join(pkg.dir, 'styles', 'theme.css'));

        const { tokens, warnings } = await read(['styles/theme.css']);

        expect(tokens).toEqual([]);
        expect(warnings).toEqual([expect.stringMatching(/^catalog\.tokens: styles\/theme\.css cannot be read, so its tokens are left out: /)]);
    });
});
