import { scanScssVariables } from './scss-variables.js';

const names = (source: string): string[] => scanScssVariables(source).map(({ name }) => name);

describe('scanScssVariables', () => {
    it('lists the variables of the file in the order they are written, with the comment right above as description', () => {
        const source = [
            "@use './colours' as *;",
            '',
            '// Brand blue',
            '$fx-color-brand: $blue;',
            '$fx-space-small: 16px;',
            '$fx-space-large: $fx-space-small * 2;',
            '$-private: 1px;',
            ''
        ].join('\n');

        expect(scanScssVariables(source)).toEqual([{ name: 'fx-color-brand', description: 'Brand blue' }, { name: 'fx-space-small' }, { name: 'fx-space-large' }]);
    });

    it('leaves out a variable that is private to the file, with a leading hyphen or underscore', () => {
        expect(names('$-hidden: 1px;\n$_hidden: 2px;\n$shown: 3px;\n$a-b_c: 4px;')).toEqual(['shown', 'a-b_c']);
    });

    it('leaves out the variables in blocks, and finds the next one after a block', () => {
        const source = [
            '$first: 1px;',
            '.a {',
            '    $local: 2px;',
            '    .b { $deeper: 3px; }',
            '}',
            '@mixin m($x) { $in-mixin: $x; }',
            '@function f($x) { $in-function: 1px; @return $x; }',
            '@if true { $in-if: 1px; } @else { $in-else: 2px; }',
            '.c-#{$first} { $interpolated: 3px; }',
            '$last: 4px;'
        ].join('\n');

        expect(names(source)).toEqual(['first', 'last']);
    });

    it('leaves out what is not an assignment of the file itself', () => {
        const source = ["@use 'lib' with ($lib-color: red);", "@use 'other' as o;", '@include theme($ignored: 1px);', 'o.$assigned: 2px;', '$kept: 1px;'].join('\n');

        expect(names(source)).toEqual(['kept']);
    });

    it('reads a variable whose value spans lines, has semicolons in strings, or has an unquoted url', () => {
        const source = [
            '$breakpoints: (',
            '    small: 600px,',
            '    $nested: 1200px',
            ');',
            '$text: "a;b } c";',
            "$other: 'it''s; {';",
            '$image: url(http://example.com/a;b.png);',
            '$interpolated: "#{1 + 1}";',
            '$after: 1px;'
        ].join('\n');

        expect(names(source)).toEqual(['breakpoints', 'text', 'other', 'image', 'interpolated', 'after']);
    });

    it('is not led astray by comments', () => {
        const source = ['/* $in-block-comment: 1px; */', '// $in-line-comment: 2px;', '$one: 1px; // $trailing: 3px;', '$two: 2px /* ; */;', '$three: 3px;'].join('\n');

        expect(names(source)).toEqual(['one', 'two', 'three']);
    });

    it('reads flags, spaces before the colon, and a last variable without a semicolon', () => {
        expect(names('$a : 1px !default;\n$b:2px !global;\n$c: 3px')).toEqual(['a', 'b', 'c']);
    });

    it('reads a variable that starts on the line after a block, and several on one line', () => {
        expect(names('.a { color: red; }\n$x: 1px;$y: 2px; $z: 3px;')).toEqual(['x', 'y', 'z']);
    });

    describe('description', () => {
        it('joins the comment lines right above, whether they start with // or ///', () => {
            const source = ['// The small space.', '/// Used between icons', '//   and labels.', '$space-small: 16px;'].join('\n');

            expect(scanScssVariables(source)[0].description).toBe('The small space.\nUsed between icons\n  and labels.');
        });

        it('reads a block comment right above', () => {
            const source = ['/**', ' * The gap', ' * between cards.', ' */', '$gap: 24px;', '/* One line */', '$other: 1px;'].join('\n');

            expect(scanScssVariables(source)).toEqual([
                { name: 'gap', description: 'The gap\nbetween cards.' },
                { name: 'other', description: 'One line' }
            ]);
        });

        it('has none when a blank line is between, or the line above is code', () => {
            const source = ['// A comment about the file', '', '$apart: 1px;', '$one: 1px; // trailing, about $one', '$next: 2px;'].join('\n');

            expect(scanScssVariables(source)).toEqual([{ name: 'apart' }, { name: 'one' }, { name: 'next' }]);
        });

        it('goes to the variable that starts the line, not to one that follows it on the same line', () => {
            expect(scanScssVariables('// About a\n$a: 1px; $b: 2px;')).toEqual([{ name: 'a', description: 'About a' }, { name: 'b' }]);
        });

        it('reads Windows line endings', () => {
            expect(scanScssVariables('// Brand blue\r\n$brand: #0055ff;\r\n$next: 1px;\r\n')).toEqual([{ name: 'brand', description: 'Brand blue' }, { name: 'next' }]);
        });

        it('has none for an empty comment', () => {
            expect(scanScssVariables('//\n$a: 1px;')).toEqual([{ name: 'a' }]);
        });
    });
});
