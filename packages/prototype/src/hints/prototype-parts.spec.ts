import ts from 'typescript';
import { readPrototypeParts } from './prototype-parts.js';

const read = (source: string) => readPrototypeParts(source, ts);

const component = [
    "import { Component } from '@angular/core';", // 1
    "import { ButtonComponent } from 'fixture-lib';", // 2
    '', // 3
    '@Component({', // 4
    "    selector: 'app-demo',", // 5
    '    imports: [ButtonComponent],', // 6
    '    template: `', // 7
    '        <lib-button>Save</lib-button>', // 8
    '    `,', // 9
    '    styles: [`', // 10
    '        .box { padding: 16px; }', // 11
    '    `]', // 12
    '})', // 13
    'export default class DemoComponent {}' // 14
].join('\n');

describe('readPrototypeParts', () => {
    it('reads template, imports and styles of the default-exported component, with their lines', () => {
        expect(read(component)).toEqual({
            template: '\n        <lib-button>Save</lib-button>\n    ',
            imports: ['ButtonComponent'],
            styles: ['\n        .box { padding: 16px; }\n    '],
            templateLine: 7,
            stylesLine: 10,
            stylesLines: [10]
        });
    });

    it('reads string literals and a styles string as well', () => {
        const source = ["@Component({ template: '<p>Hi</p>', styles: '.a { margin: 8px; }' })", 'export default class A {}'].join('\n');

        expect(read(source)).toEqual({ template: '<p>Hi</p>', imports: [], styles: ['.a { margin: 8px; }'], templateLine: 1, stylesLine: 1, stylesLines: [1] });
    });

    it('reads several styles, and the line each of them begins on', () => {
        const source = [
            '@Component({',
            "    styles: ['.a { margin: 8px; }',",
            '        ".b { margin: 4px; }", `.c { margin: 2px; }`]',
            '})',
            'class A {}',
            'export default A;'
        ].join('\n');
        const parts = read(source);

        expect(parts.styles).toEqual(['.a { margin: 8px; }', '.b { margin: 4px; }', '.c { margin: 2px; }']);
        expect(parts.stylesLine).toBe(2);
        expect(parts.stylesLines).toEqual([2, 3, 3]);
    });

    it('keeps the lines parallel to the styles it can read, and skips what it cannot', () => {
        const source = ['const t = ".b {}";', '@Component({ styles: [', '    `.a {}`,', '    t,', "    '.c {}'", '] })', 'export default class A {}'].join('\n');
        const parts = read(source);

        expect(parts.styles).toEqual(['.a {}', '.c {}']);
        expect(parts.stylesLines).toEqual([3, 5]);
    });

    it('gives no line to a style whose escapes make its lines differ from the file, and keeps the others', () => {
        const source = [
            '@Component({ styles: [', // 1
            "    '.a { padding: 16px; }\\n.b { margin: 8px; }',", // 2: an escaped line break
            "    '.c { padding: 16px; \\", // 3: a line continuation
            "    margin: 8px; }',", // 4
            '    `.d { margin: 2px; }`', // 5
            '] })',
            'export default class A {}'
        ].join('\n');
        const parts = read(source);

        expect(parts.styles).toHaveLength(3);
        expect(parts.stylesLines).toEqual([undefined, undefined, 5]);
        expect(parts.stylesLine).toBe(2);
    });

    it('finds the component that is exported as default by name or by an export list', () => {
        const other = '@Component({ template: "<i>other</i>" })\nclass Other {}\n';
        const first = '@Component({ template: "<b>first</b>" })\nclass First {}\n';

        expect(read(`${other}${first}export default First;`).template).toBe('<b>first</b>');
        expect(read(`${other}${first}export { First as default };`).template).toBe('<b>first</b>');
    });

    it('leaves a component that is not the default export alone', () => {
        const source = '@Component({ template: "<i>other</i>" })\nexport class Other {}\n@Component({ template: "<b>mine</b>" })\nexport default class Mine {}';

        expect(read(source).template).toBe('<b>mine</b>');
    });

    it('keeps what it cannot read as an import by its text, so that the check does not take the imports for complete', () => {
        const names = read('@Component({ imports: [ButtonComponent, ...SHARED, RouterModule.forRoot([])] })\nexport default class A {}').imports;

        expect(names).toEqual(['ButtonComponent', '...SHARED', 'RouterModule.forRoot([])']);
        expect(read('@Component({ imports: SHARED })\nexport default class A {}').imports).toEqual(['SHARED']);
    });

    it('does not read a template with a substitution, a templateUrl or a reference', () => {
        const source = [
            'const t = "<p></p>";',
            '@Component({ template: `<p>${t}</p>`, templateUrl: "./a.html", styleUrl: "./a.css", styles: [t] })',
            'export default class A {}'
        ].join('\n');

        expect(read(source)).toEqual({ imports: [], styles: [], stylesLines: [] });
        expect(read('@Component({ template: t })\nexport default class A {}')).toEqual({ imports: [], styles: [], stylesLines: [] });
    });

    it('sets no line for a string whose escapes make its lines differ from the file', () => {
        const parts = read("@Component({ template: '<p>a</p>\\n<p>b</p>' })\nexport default class A {}");

        expect(parts.template).toBe('<p>a</p>\n<p>b</p>');
        expect(parts).not.toHaveProperty('templateLine');
    });

    it('finds nothing without a default-exported component', () => {
        expect(read('@Component({ template: "<p></p>" })\nexport class A {}')).toEqual({ imports: [], styles: [], stylesLines: [] });
        expect(read('export default class A {}')).toEqual({ imports: [], styles: [], stylesLines: [] });
        expect(read('export default 42;')).toEqual({ imports: [], styles: [], stylesLines: [] });
        expect(read('')).toEqual({ imports: [], styles: [], stylesLines: [] });
    });
});
