import { readCssCustomProperties } from './css-custom-properties.js';

const pairs = (css: string): [name: string, value: string, selector: string][] =>
    readCssCustomProperties(css).map(({ name, value, selector }) => [name, value, selector]);

describe('readCssCustomProperties', () => {
    it('reads every custom property of a rule, in the order they are written, with the selector of the rule', () => {
        expect(pairs(':root {\n    --brand: #0055ff;\n    --space: 16px;\n}')).toEqual([
            ['--brand', '#0055ff', ':root'],
            ['--space', '16px', ':root']
        ]);
    });

    it('gives a name that is set under several selectors one entry per selector', () => {
        const css = [':root { --surface: #fff; }', '.dark { --surface: #000; }', '@media (prefers-color-scheme: dark) {', '    :root { --surface: #111; }', '}'].join(
            '\n'
        );

        expect(pairs(css).map(([name, , selector]) => [name, selector])).toEqual([
            ['--surface', ':root'],
            ['--surface', '.dark'],
            ['--surface', '@media (prefers-color-scheme: dark) :root']
        ]);
    });

    it('puts the condition of @media, @supports, @layer and @container in front of the selector, outermost first', () => {
        const css = [
            '@supports (color: oklch(0 0 0)) {',
            '    @media (min-width: 40rem) {',
            '        :root { --a: 1px; }',
            '    }',
            '}',
            '@layer tokens { :root { --b: 2px; } }',
            '@container card (min-width: 20rem) { .card { --c: 3px; } }'
        ].join('\n');

        expect(pairs(css).map(([name, , selector]) => [name, selector])).toEqual([
            ['--a', '@supports (color: oklch(0 0 0)) @media (min-width: 40rem) :root'],
            ['--b', '@layer tokens :root'],
            ['--c', '@container card (min-width: 20rem) .card']
        ]);
    });

    it('keeps a selector list as written, with its whitespace collapsed', () => {
        expect(pairs(':root,\n.light  ,\n  [data-theme="light"] {\n    --a: 1px;\n}')).toEqual([['--a', '1px', ':root, .light , [data-theme="light"]']]);
    });

    it('reads the custom properties of a rule nested in a rule, which CSS nesting allows', () => {
        const css = ':root { --a: 1px; .inner { --b: 2px; } &.dark { --c: 3px; } @media (min-width: 40rem) { --d: 4px; } }';

        expect(pairs(css).map(([name, , selector]) => [name, selector])).toEqual([
            ['--a', ':root'],
            ['--b', ':root .inner'],
            ['--c', ':root.dark'],
            ['--d', '@media (min-width: 40rem) :root']
        ]);
    });

    it('collapses whitespace in a value, and drops !important', () => {
        expect(pairs(':root { --shadow: 0 1px 2px red,\n        0 2px 4px blue !important; }')).toEqual([['--shadow', '0 1px 2px red, 0 2px 4px blue', ':root']]);
    });

    it('is not led astray by semicolons, braces and comment marks inside strings, parentheses and braces', () => {
        const css = [
            ':root {',
            '    --icon: url(data:image/svg+xml;base64,AAA=);',
            '    --quote: "a;b}{c /* not a comment */";',
            "    --single: 'it\\'s; }';",
            '    --block: { a: b; c: d };',
            '    --after: 1px;',
            '}'
        ].join('\n');

        expect(pairs(css)).toEqual([
            ['--icon', 'url(data:image/svg+xml;base64,AAA=)', ':root'],
            ['--quote', '"a;b}{c /* not a comment */"', ':root'],
            ['--single', "'it\\'s; }'", ':root'],
            ['--block', '{ a: b; c: d }', ':root'],
            ['--after', '1px', ':root']
        ]);
    });

    it('ignores comments, also in the middle of a declaration', () => {
        const css = '/* :root { --gone: 1px; } */ :root { /* --also-gone: 2px; */ --kept: /* c */ 3px; }';

        expect(pairs(css)).toEqual([['--kept', '3px', ':root']]);
    });

    it('reads a last declaration without a semicolon, and leaves out one with an empty value, which says nothing', () => {
        expect(pairs(':root { --a: 1px; --b: 2px }')).toEqual([
            ['--a', '1px', ':root'],
            ['--b', '2px', ':root']
        ]);
        expect(pairs(':root { --empty:; --blank: ; --kept: 1px }')).toEqual([['--kept', '1px', ':root']]);
    });

    it('leaves out everything that is no custom property', () => {
        const css = [
            '@charset "UTF-8";',
            '@import url("other.css");',
            '@font-face { font-family: X; --in-font-face: 1px; }',
            '@keyframes spin { from { --in-keyframes: 0; } to { --in-keyframes: 1; } }',
            '@property --registered { syntax: "<length>"; inherits: false; initial-value: 0px; }',
            'body { color: red; background: var(--brand); }',
            '@media print { body { color: black; } }'
        ].join('\n');

        expect(pairs(css)).toEqual([]);
    });

    it('reads a custom property with upper case letters and underscores as written', () => {
        expect(pairs(':root { --Brand_Blue: #00f; }')).toEqual([['--Brand_Blue', '#00f', ':root']]);
    });

    describe('description', () => {
        const descriptions = (css: string): [name: string, description: string | undefined][] =>
            readCssCustomProperties(css).map(({ name, description }) => [name, description]);

        it('is the comment right before a custom property, inside its rule', () => {
            const css = ':root {\n    /* Brand blue */\n    --brand: #0055ff;\n    --space: 16px;\n}';

            expect(descriptions(css)).toEqual([
                ['--brand', 'Brand blue'],
                ['--space', undefined]
            ]);
        });

        it('has no key at all for a custom property without one', () => {
            expect(readCssCustomProperties(':root { --space: 16px; }')[0]).toStrictEqual({ name: '--space', value: '16px', selector: ':root' });
        });

        it('reads a comment of several lines, with or without a star at the start of each', () => {
            const css = [
                '.a {',
                '    /**',
                '     * The gap',
                '     * between cards.',
                '     */',
                '    --gap: 24px;',
                '    /*',
                '      Plain',
                '      lines',
                '    */',
                '    --plain: 1px;',
                '}'
            ].join('\n');

            expect(descriptions(css)).toEqual([
                ['--gap', 'The gap\nbetween cards.'],
                ['--plain', 'Plain\nlines']
            ]);
        });

        it('does not count when a blank line is between the comment and the property', () => {
            expect(descriptions(':root {\n    /* About the colours */\n\n    --brand: #0055ff;\n}')).toEqual([['--brand', undefined]]);
        });

        it('does not count a comment right before the rule: it is about the rule', () => {
            expect(descriptions('/* The theme */\n:root {\n    --brand: #0055ff;\n}')).toEqual([['--brand', undefined]]);
            expect(descriptions('/* The theme */\n:root {\n    /* Brand blue */\n    --brand: #0055ff;\n    --next: 1px;\n}')).toEqual([
                ['--brand', 'Brand blue'],
                ['--next', undefined]
            ]);
        });

        it('does not count a comment behind the declaration before, which is about that one', () => {
            expect(descriptions(':root {\n    --a: 1px; /* about a */\n    --b: 2px;\n}')).toEqual([
                ['--a', undefined],
                ['--b', undefined]
            ]);
        });

        it('does not take a comment inside a value, and none that is only text in a string', () => {
            const css = [
                ':root {',
                '    --a: 1px /* note on the value */;',
                '    --b: 2px;',
                '    --quote: "/* not a comment */";',
                '    --c: 3px;',
                '    --d: /* before the value */ 4px;',
                '}'
            ].join('\n');

            expect(descriptions(css)).toEqual([
                ['--a', undefined],
                ['--b', undefined],
                ['--quote', undefined],
                ['--c', undefined],
                ['--d', undefined]
            ]);
            expect(readCssCustomProperties(css).map(({ value }) => value)).toEqual(['1px', '2px', '"/* not a comment */"', '3px', '4px']);
        });

        it('belongs to the rule that sets the property, so one name has a description per selector', () => {
            const css = [
                ':root {',
                '    /* Light surface */',
                '    --surface: #fff;',
                '}',
                '@media (prefers-color-scheme: dark) {',
                '    :root {',
                '        /* Dark surface */',
                '        --surface: #111;',
                '    }',
                '}',
                '.plain { --surface: #eee; }'
            ].join('\n');

            expect(readCssCustomProperties(css).map(({ selector, description }) => [selector, description])).toEqual([
                [':root', 'Light surface'],
                ['@media (prefers-color-scheme: dark) :root', 'Dark surface'],
                ['.plain', undefined]
            ]);
        });

        it('reads Windows line endings, and leaves out an empty comment', () => {
            expect(descriptions(':root {\r\n    /* Brand blue */\r\n    --brand: #0055ff;\r\n    /* */\r\n    --empty: 1px;\r\n}')).toEqual([
                ['--brand', 'Brand blue'],
                ['--empty', undefined]
            ]);
        });
    });

    it('survives CSS that is cut off, and CSS that is empty', () => {
        expect(pairs('')).toEqual([]);
        expect(pairs(':root { --a: 1px; --b: 2')).toEqual([
            ['--a', '1px', ':root'],
            ['--b', '2', ':root']
        ]);
        expect(pairs('@media (min-width: 1px) { :root { --a: 1px;')).toEqual([['--a', '1px', '@media (min-width: 1px) :root']]);
        expect(pairs('}}} :root { --a: 1px; }')).toEqual([['--a', '1px', ':root']]);
    });
});
