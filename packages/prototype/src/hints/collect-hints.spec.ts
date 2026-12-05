import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CatalogToken, PrismCatalog } from '@ng-prism/core/catalog';
import type { DiscoveredCatalog } from '@ng-prism/mcp';
import ts from 'typescript';
import { collectHints } from './collect-hints.js';
import { type PrototypeParts, readPrototypeParts } from './prototype-parts.js';

const FIXTURE_CATALOG = resolve(__dirname, '../__fixtures__/workspace/fixture-lib/ng-prism/catalog.json');

/** The catalog of fixture-lib (a button, an icon and three tokens) as a copy that a test may change. */
function fixtureCatalog(): PrismCatalog {
    return JSON.parse(readFileSync(FIXTURE_CATALOG, 'utf-8')) as PrismCatalog;
}

function discovered(catalog: PrismCatalog): DiscoveredCatalog {
    return { catalog, source: 'npm', dir: '/nowhere' };
}

const catalogs = [discovered(fixtureCatalog())];
const parts = (extra: Partial<PrototypeParts> = {}): PrototypeParts => ({ imports: [], styles: [], stylesLines: [], ...extra });

describe('collectHints', () => {
    it('turns a finding of the template check into a hint with its severity, on the line of the prototype', () => {
        const template = '\n<lib-button variant="nope"></lib-button>';
        const hints = collectHints({ parts: parts({ template, imports: ['ButtonComponent'], templateLine: 7 }), catalogs, compilerWarnings: [], styleLanguage: 'scss' });

        expect(hints).toEqual([{ kind: 'template', message: expect.stringMatching(/^error: .*variant/), line: 8 }]);
    });

    it('turns a warning of the template check, a deprecated input, into a hint that starts with warning', () => {
        const catalog = fixtureCatalog();

        catalog.components[0].inputs[0].docTags = { deprecated: 'Use appearance.' };

        const hints = collectHints({
            parts: parts({ template: '<lib-button variant="primary"></lib-button>', imports: ['ButtonComponent'], templateLine: 3 }),
            catalogs: [discovered(catalog)],
            compilerWarnings: [],
            styleLanguage: 'scss'
        });

        expect(hints).toEqual([{ kind: 'template', message: 'warning: variant, an input of ButtonComponent, is deprecated: Use appearance.', line: 3 }]);
    });

    it('adds what to write instead, where the finding knows it', () => {
        const [hint] = collectHints({
            parts: parts({ template: '<lib-button></lib-button>', imports: [], templateLine: 1 }),
            catalogs,
            compilerWarnings: [],
            styleLanguage: 'scss'
        });

        expect(hint.message).toBe(
            "error: <lib-button> uses ButtonComponent, which is not in the imports of the component. Fix: import { ButtonComponent } from 'fixture-lib';"
        );
    });

    it('has no line for a finding when the template has none in the prototype', () => {
        const [hint] = collectHints({
            parts: parts({ template: '<lib-button variant="nope"></lib-button>', imports: ['ButtonComponent'] }),
            catalogs,
            compilerWarnings: [],
            styleLanguage: 'scss'
        });

        expect(hint.kind).toBe('template');
        expect(hint).not.toHaveProperty('line');
    });

    it('turns the warnings of the compiler into hints', () => {
        const hints = collectHints({
            parts: parts(),
            catalogs,
            compilerWarnings: [{ message: 'Banana in box is wrong.', line: 12, code: 'NG8101' }, { message: 'Something else.' }],
            styleLanguage: 'scss'
        });

        expect(hints).toEqual([
            { kind: 'compiler', message: 'warning NG8101: Banana in box is wrong.', line: 12 },
            { kind: 'compiler', message: 'warning: Something else.' }
        ]);
    });

    it('points to the token that a hard value of the styles equals, at the line of its declaration', () => {
        const hints = collectHints({
            parts: parts({ styles: ['.box { padding: 16px; color: #05f; }'], stylesLines: [10] }),
            catalogs,
            compilerWarnings: [],
            styleLanguage: 'scss'
        });

        expect(hints).toEqual([
            { kind: 'token', message: '`16px` is `tokens.$fx-space-small` or `tokens.$fx-space-gap` (fixture-lib)', line: 10 },
            { kind: 'token', message: '`#05f` is `tokens.$fx-color-brand` (fixture-lib)', line: 10 }
        ]);
    });

    it('gives each hint the line of its declaration in the file, in whichever of the styles it is', () => {
        const source = [
            "import { Component } from '@angular/core';", // 1
            '', // 2
            '@Component({', // 3
            "    selector: 'app-demo',", // 4
            '    styles: [', // 5
            '        `', // 6
            '            .a { color: red; }', // 7
            '            /* the spacing of the box */', // 8
            '            .box {', // 9
            '                padding: 16px;', // 10
            '            }', // 11
            '        `,', // 12
            "        '.b { color: #05f; }'", // 13
            '    ]', // 14
            '})', // 15
            'export default class DemoComponent {}' // 16
        ].join('\n');
        const hints = collectHints({ parts: readPrototypeParts(source, ts), catalogs, compilerWarnings: [], styleLanguage: 'scss' });

        expect(hints.map(({ message, line }) => [message.split(' is ')[0], line])).toEqual([
            ['`16px`', 10],
            ['`#05f`', 13]
        ]);
    });

    it('gives a hint no line when the lines of its style differ from the file, and the hints of the other styles theirs', () => {
        const source = [
            '@Component({ styles: [', // 1
            "    '.a { padding: 16px; }\\n.b { margin: 8px; }',", // 2: an escaped line break
            '    `',
            '    .c { color: #05f; }`', // 4
            '] })',
            'export default class A {}'
        ].join('\n');
        const hints = collectHints({ parts: readPrototypeParts(source, ts), catalogs, compilerWarnings: [], styleLanguage: 'scss' });

        expect(hints).toEqual([
            { kind: 'token', message: expect.stringContaining('`16px`') },
            { kind: 'token', message: expect.stringContaining('`#05f`'), line: 4 }
        ]);
        expect(hints[0]).not.toHaveProperty('line');
    });

    it('takes the section of a token from the description in the catalog', () => {
        const catalog = fixtureCatalog();
        const sized = (name: string, description?: string): CatalogToken => ({
            name,
            value: '8px',
            kind: 'size',
            usage: `tokens.${name}`,
            file: 'styles/_other.scss',
            ...(description !== undefined && { description })
        });

        catalog.tokens = [...(catalog.tokens ?? []), sized('$fx-xs', 'Spacings'), sized('$fx-s'), sized('$fx-body', 'Fonts'), sized('$fx-lead')];

        const hints = collectHints({
            parts: parts({ styles: ['a { padding: 8px; font-size: 8px; width: 8px; }'], stylesLines: [3] }),
            catalogs: [discovered(catalog)],
            compilerWarnings: [],
            styleLanguage: 'scss'
        });

        expect(hints.map(({ message }) => message)).toEqual([
            '`8px` is `tokens.$fx-xs` or `tokens.$fx-s` (fixture-lib)',
            '`8px` is `tokens.$fx-body` or `tokens.$fx-lead` (fixture-lib)'
        ]);
    });

    it('names an SCSS token as a value with the token in a comment when the prototype writes plain CSS', () => {
        const hints = collectHints({ parts: parts({ styles: ['.box { color: #05f; }'], stylesLines: [10] }), catalogs, compilerWarnings: [], styleLanguage: 'css' });

        expect(hints).toEqual([
            { kind: 'token', message: '`#05f` is a token of SCSS, which plain CSS cannot use: write `#05f /* tokens.$fx-color-brand */` (fixture-lib)', line: 10 }
        ]);
    });

    it('compares against every token, however many a library has', () => {
        const catalog = fixtureCatalog();
        const filler = Array.from({ length: 700 }, (_, index) => ({
            name: `$fx-space-filler-${index}`,
            value: `${index + 100}px`,
            kind: 'size' as const,
            usage: `tokens.$fx-space-filler-${index}`,
            file: 'styles/_tokens.scss'
        }));

        catalog.tokens = [...filler, ...(catalog.tokens ?? [])];

        // The 601st filler token, and the first of the library's own, both come after the 500th.
        const hints = collectHints({
            parts: parts({ styles: ['a { padding: 700px; color: #0055ff; }'] }),
            catalogs: [discovered(catalog)],
            compilerWarnings: [],
            styleLanguage: 'scss'
        });

        expect(hints.map(({ message }) => message)).toEqual([
            '`700px` is `tokens.$fx-space-filler-600` (fixture-lib)',
            '`#0055ff` is `tokens.$fx-color-brand` (fixture-lib)'
        ]);
    });

    it('lists template findings first, then warnings of the compiler, then tokens', () => {
        const hints = collectHints({
            parts: parts({ template: '<lib-button variant="nope"></lib-button>', imports: ['ButtonComponent'], styles: ['a { padding: 16px; }'] }),
            catalogs,
            compilerWarnings: [{ message: 'Careful.' }],
            styleLanguage: 'scss'
        });

        expect(hints.map(({ kind }) => kind)).toEqual(['template', 'compiler', 'token']);
    });

    it('does not check a template that the prototype does not have, and compares no styles it does not have', () => {
        expect(collectHints({ parts: parts(), catalogs, compilerWarnings: [], styleLanguage: 'scss' })).toEqual([]);
    });

    it('says when the template could not be checked, so that no hint is not taken for a clean template', () => {
        const hints = collectHints({ parts: parts({ template: '<lib-button></lib-button>' }), catalogs: [], compilerWarnings: [], styleLanguage: 'scss' });

        expect(hints).toEqual([{ kind: 'template', message: expect.stringMatching(/^hint: No catalogs were found/) }]);
    });

    it('does not fail on a catalog without tokens', () => {
        const catalog = fixtureCatalog();

        delete catalog.tokens;
        expect(
            collectHints({ parts: parts({ styles: ['a { padding: 16px; }'] }), catalogs: [discovered(catalog)], compilerWarnings: [], styleLanguage: 'scss' })
        ).toEqual([]);
    });
});
