import ts from 'typescript';
import { isDocumented, isInternal, readDescription, readDocTags, readParamDescriptions } from './doc-tags.js';

/** The class `Subject` of a source text, parsed with parent nodes so that JSDoc resolves. */
function parseClass(source: string): ts.ClassDeclaration {
    const sourceFile = ts.createSourceFile('subject.ts', source, ts.ScriptTarget.ES2022, true);
    const decl = sourceFile.statements.find(ts.isClassDeclaration);

    if (!decl) throw new Error('no class in the source');
    return decl;
}

describe('doc tags', () => {
    describe('readDocTags', () => {
        it('reads @default as written', () => {
            const decl = parseClass(`/** @default 'bottom-right' */ class Subject {}`);

            expect(readDocTags(decl).default).toBe("'bottom-right'");
        });

        it('reads @since', () => {
            const decl = parseClass(`/** @since 1.2.0 */ class Subject {}`);

            expect(readDocTags(decl).since).toBe('1.2.0');
        });

        it('reads @version', () => {
            const decl = parseClass(`/** Text. @version 2.1.0 */ class Subject {}`);

            expect(readDocTags(decl)).toEqual({ version: '2.1.0' });
        });

        it('collects every @example', () => {
            const decl = parseClass(['/**', ' * @example one()', ' * @example two()', ' */', 'class Subject {}'].join('\n'));

            expect(readDocTags(decl).example).toEqual(['one()', 'two()']);
        });

        it('keeps the fence and the line breaks of an @example', () => {
            const decl = parseClass(['/**', ' * @example', ' * ```typescript', ' * const x = 1;', ' * ```', ' */', 'class Subject {}'].join('\n'));

            expect(readDocTags(decl).example).toEqual(['```typescript\nconst x = 1;\n```']);
        });

        describe('Angular control flow in an @example', () => {
            /** The examples of a doc block with `lines` after its ` * `. */
            function exampleOf(...lines: string[]): string[] | undefined {
                return readDocTags(parseClass(['/**', ...lines.map((line) => ` * ${line}`.trimEnd()), ' */', 'class Subject {}'].join('\n'))).example;
            }

            it('keeps @for and @empty in the example, as written', () => {
                const template = [
                    '<lib-select>',
                    '  @for (item of items; track item.id) {',
                    '    <lib-option [value]="item">{{ item.label }}</lib-option>',
                    '  } @empty {',
                    '    <p>None</p>',
                    '  }',
                    '</lib-select>'
                ];

                expect(exampleOf('@example', '```html', ...template, '```')).toEqual([['```html', ...template, '```'].join('\n')]);
            });

            it('keeps @if, @else if and @else in the example', () => {
                const template = ['@if (user) {', '  <p>{{ user.name }}</p>', '} @else if (loading) {', '  <lib-spinner />', '} @else {', '  <p>Nobody</p>', '}'];

                expect(exampleOf('@example', ...template)).toEqual([template.join('\n')]);
            });

            it('keeps @switch, @case and @default in the example, and @let and @defer with its blocks', () => {
                const template = [
                    '@let size = sizes[0];',
                    '@switch (size) {',
                    "  @case ('sm') { <lib-icon small /> }",
                    '  @default { <lib-icon /> }',
                    '}',
                    '@defer (on viewport) { <lib-chart /> } @placeholder { <p>Chart</p> } @loading (minimum 1s) { <lib-spinner /> } @error { <p>Failed</p> }'
                ];

                expect(exampleOf('@example', ...template)).toEqual([template.join('\n')]);
            });

            it('keeps a JSDoc @default after an example as a tag of its own', () => {
                const decl = parseClass(
                    ['/**', ' * @example', ' * @if (open) {', ' *   <p>Open</p>', ' * }', ' * @default 5', ' * @since 1.0.0', ' */', 'class Subject {}'].join('\n')
                );

                expect(readDocTags(decl)).toEqual({ example: ['@if (open) {\n  <p>Open</p>\n}'], default: '5', since: '1.0.0' });
            });

            it('keeps a JSDoc @default that looks like a block after an example as a tag, when no @switch came before it', () => {
                const object = parseClass(['/**', ' * @example', ' * <lib-chart />', ' * @default { a: 1 }', ' */', 'class Subject {}'].join('\n'));
                const call = parseClass(
                    ['/**', ' * @example', ' * @if (open) {', ' *   <p>Open</p>', ' * }', ' * @default (none)', ' */', 'class Subject {}'].join('\n')
                );

                expect(readDocTags(object)).toEqual({ example: ['<lib-chart />'], default: '{ a: 1 }' });
                expect(readDocTags(call)).toEqual({ example: ['@if (open) {\n  <p>Open</p>\n}'], default: '(none)' });
            });

            it('keeps @case and @default in the example after an @case, as after an @switch', () => {
                const template = [
                    '@switch (size) {',
                    "  @case ('sm') { <lib-icon small /> }",
                    "  @case ('lg') { <lib-icon large /> }",
                    '  @default { <lib-icon /> }',
                    '}'
                ];

                expect(exampleOf('@example', ...template)).toEqual([template.join('\n')]);
            });

            it('keeps @case and @default in the example after an @switch that TypeScript left in the text', () => {
                const inline = '<span>@switch (size) { @case (1) { a } @default { b } }</span>';
                const nested = ['@if (open) {@switch (size) {', "  @case ('sm') { <lib-icon small /> }", '  @default { <lib-icon /> }', '}}'];

                expect(exampleOf('@example', inline)).toEqual([inline]);
                expect(exampleOf('@example', ...nested)).toEqual([nested.join('\n')]);
            });

            it('leaves a block-like tag alone that follows no example', () => {
                const decl = parseClass(['/**', ' * @since 1.0.0', ' * @default { a: 1 }', ' */', 'class Subject {}'].join('\n'));

                expect(readDocTags(decl)).toEqual({ since: '1.0.0', default: '{ a: 1 }' });
            });
        });

        it('reads @deprecated with and without a reason', () => {
            expect(readDocTags(parseClass(`/** @deprecated Use other(). */ class Subject {}`)).deprecated).toBe('Use other().');
            expect(readDocTags(parseClass(`/** @deprecated */ class Subject {}`)).deprecated).toBe(true);
        });

        it('reads @experimental as a flag', () => {
            expect(readDocTags(parseClass(['/**', ' * Preview.', ' * @experimental', ' */', 'class Subject {}'].join('\n')))).toEqual({ experimental: true });
        });

        it('does not take the text after @experimental for a reason', () => {
            expect(readDocTags(parseClass(`/** @experimental Experimental until 23.0.0. */ class Subject {}`))).toEqual({ experimental: true });
        });

        it('collects @see references, by name or as written', () => {
            const decl = parseClass(['/**', ' * @see ToastRef', ' * @see https://example.com/toast', ' */', 'class Subject {}'].join('\n'));

            expect(readDocTags(decl).see).toEqual(['ToastRef', 'https://example.com/toast']);
        });

        it('reads a {@link} in @see as its target', () => {
            const decl = parseClass(['/**', ' * @see {@link ToastRef.dismiss}', ' * @see {@link https://example.com/toast Docs}', ' */', 'class Subject {}'].join('\n'));

            expect(readDocTags(decl).see).toEqual(['ToastRef.dismiss', 'https://example.com/toast']);
        });

        it('returns no keys for a node without tags', () => {
            expect(readDocTags(parseClass(`/** Just a description. */ class Subject {}`))).toEqual({});
            expect(readDocTags(parseClass(`class Subject {}`))).toEqual({});
        });

        it('ignores a comment that is not directly above the node', () => {
            const decl = parseClass(['/** @since 9.9.9 */', '', '', 'class Subject {}'].join('\n'));

            expect(readDocTags(decl)).toEqual({});
        });

        it('keeps a block that only line comments separate from the node', () => {
            const decl = parseClass(['/** @since 1.0.0 */', '// eslint-disable-next-line some-rule', '// @ts-expect-error', 'class Subject {}'].join('\n'));

            expect(readDocTags(decl)).toEqual({ since: '1.0.0' });
        });

        it('ignores a block that a blank line separates from the node, line comments or not', () => {
            expect(readDocTags(parseClass(['/** @since 1.0.0 */', '// some comment', '', 'class Subject {}'].join('\n')))).toEqual({});
            expect(readDocTags(parseClass(['/** @since 1.0.0 */', '', '// some comment', 'class Subject {}'].join('\n')))).toEqual({});
        });
    });

    describe('isInternal', () => {
        it('is true for @internal', () => {
            expect(isInternal(parseClass(`/** @internal */ class Subject {}`))).toBe(true);
        });

        it('is false without it', () => {
            expect(isInternal(parseClass(`/** Public. */ class Subject {}`))).toBe(false);
            expect(isInternal(parseClass(`class Subject {}`))).toBe(false);
        });
    });

    describe('readParamDescriptions', () => {
        it('reads @param with and without the TSDoc dash', () => {
            const decl = parseClass(
                [
                    'class Subject {',
                    '  /**',
                    '   * @param first - With a dash.',
                    '   * @param second Without.',
                    '   */',
                    '  run(first: string, second: string) {}',
                    '}'
                ].join('\n')
            );
            const method = decl.members[0];

            expect([...readParamDescriptions(method)]).toEqual([
                ['first', 'With a dash.'],
                ['second', 'Without.']
            ]);
        });
    });

    describe('isDocumented', () => {
        it('is true for a block of tags only, false for none or for a ruler', () => {
            expect(isDocumented(parseClass(`/** @since 1.0.0 */ class Subject {}`))).toBe(true);
            expect(isDocumented(parseClass(`class Subject {}`))).toBe(false);
            expect(isDocumented(parseClass(`/** ======== */ class Subject {}`))).toBe(false);
        });
    });

    describe('readDescription', () => {
        it('keeps the markdown of the comment', () => {
            const decl = parseClass(['/**', ' * Shows messages.', ' *', ' * - first', ' * - second', ' *', ' * @since 1.0.0', ' */', 'class Subject {}'].join('\n'));

            expect(readDescription(decl)).toBe('Shows messages.\n\n- first\n- second');
        });

        it('is undefined without a comment text', () => {
            expect(readDescription(parseClass(`/** @since 1.0.0 */ class Subject {}`))).toBeUndefined();
            expect(readDescription(parseClass(`class Subject {}`))).toBeUndefined();
        });

        it('takes the last block of several', () => {
            const decl = parseClass(['/** First. */', '/** Second. */', 'class Subject {}'].join('\n'));

            expect(readDescription(decl)).toBe('Second.');
        });

        it('ignores a decorative comment', () => {
            expect(readDescription(parseClass(`/** ======== */ class Subject {}`))).toBeUndefined();
        });

        it('keeps a {@link} in the text', () => {
            expect(readDescription(parseClass(`/** See {@link ToastRef} for more. */ class Subject {}`))).toBe('See {@link ToastRef} for more.');
        });
    });
});
