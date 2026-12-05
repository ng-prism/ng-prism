import type { AppCatalog, AppCatalogComponent } from '@ng-prism/core/app-scan';
import ts from 'typescript';
import { compilerMessages, explainNotStandalone, explainUnknownElement } from './diagnostics.js';

const NG8001 = (tag: string): string =>
    `'${tag}' is not a known element:\n1. If '${tag}' is an Angular component, then verify that it is included in the '@Component.imports' of this component.`;

function component(className: string, selector: string, origin: Partial<AppCatalogComponent>): AppCatalogComponent {
    return {
        className,
        kind: 'component',
        selector,
        importPath: `../../../src/app/${className.toLowerCase()}`,
        standalone: !origin.ngModules && !origin.private,
        title: className,
        inputs: [],
        outputs: [],
        file: `src/app/${className.toLowerCase()}.ts`,
        ...origin
    } as AppCatalogComponent;
}

const catalog = {
    formatVersion: 1,
    generator: { name: '@ng-prism/core', version: '0.0.0-test' },
    library: { name: 'fixture-app', version: '0.0.0' },
    entryPoints: [],
    guides: [],
    rules: [],
    components: [
        component('SecretComponent', 'app-secret', { private: { declaredIn: 'SharedModule', file: 'src/app/shared/shared.module.ts' } }),
        component('BadgeComponent', 'app-badge, [appBadge]', {
            ngModules: [
                { className: 'SharedModule', importPath: '@shared/shared.module' },
                { className: 'OtherModule', importPath: '@shared/other.module' }
            ]
        }),
        component('CardComponent', 'app-card:not(.flat)', {})
    ],
    services: [],
    pipes: [],
    types: []
} as unknown as AppCatalog;

describe('explainUnknownElement', () => {
    it('tells to mock a component that its module declares and no module exports', () => {
        expect(explainUnknownElement(NG8001('app-secret'), catalog)).toBe(
            'SecretComponent is declared in SharedModule (src/app/shared/shared.module.ts) and no module exports it, so a prototype cannot import it:' +
                ' rebuild it as a mock whose root element has data-prism-mock="SecretComponent".'
        );
    });

    it('names the first module that exports a component, by one of its selectors', () => {
        expect(explainUnknownElement(NG8001('app-badge'), catalog)).toBe("Import SharedModule from '@shared/shared.module'.");
    });

    it('names a standalone component itself, whatever else its selector asks for', () => {
        expect(explainUnknownElement(NG8001('app-card'), catalog)).toBe("Import CardComponent from '../../../src/app/cardcomponent'.");
    });

    it('explains nothing for an element that is no app component, another message or no catalog yet', () => {
        expect(explainUnknownElement(NG8001('lib-button'), catalog)).toBeUndefined();
        expect(explainUnknownElement("Can't bind to 'value' since it isn't a known property of 'app-secret'.", catalog)).toBeUndefined();
        expect(explainUnknownElement(NG8001('app-secret'), undefined)).toBeUndefined();
    });
});

/** Angular's NG2011 for a class of `imports` that is not standalone. */
const NG2011 = (kind: string, className: string): string => `The ${kind} '${className}' appears in 'imports', but is not standalone and cannot be imported directly.`;

describe('explainNotStandalone', () => {
    it('names the first module that exports the class, to import instead', () => {
        expect(explainNotStandalone(NG2011('component', 'BadgeComponent'), catalog)).toBe(
            "BadgeComponent is declared in an NgModule: import SharedModule from '@shared/shared.module' instead, and remove BadgeComponent from imports."
        );
    });

    it('tells to mock a class that its module declares and no module exports', () => {
        expect(explainNotStandalone(NG2011('component', 'SecretComponent'), catalog)).toBe(
            'SecretComponent is declared in SharedModule (src/app/shared/shared.module.ts) and no module exports it, so a prototype cannot import it:' +
                ' rebuild it as a mock whose root element has data-prism-mock="SecretComponent".'
        );
    });

    it('finds a pipe of the app too', () => {
        const withPipe = {
            ...catalog,
            pipes: [
                {
                    className: 'AgePipe',
                    name: 'age',
                    importPath: '../../../src/app/age.pipe',
                    standalone: false,
                    file: 'src/app/age.pipe.ts',
                    ngModules: [{ className: 'PipesModule', importPath: '@app/pipes.module' }]
                }
            ]
        } as unknown as AppCatalog;

        expect(explainNotStandalone(NG2011('pipe', 'AgePipe'), withPipe)).toBe(
            "AgePipe is declared in an NgModule: import PipesModule from '@app/pipes.module' instead, and remove AgePipe from imports."
        );
    });

    it('explains nothing for a class that is no app class, another message or no catalog yet', () => {
        expect(explainNotStandalone(NG2011('component', 'LibComponent'), catalog)).toBeUndefined();
        expect(explainNotStandalone(NG8001('app-badge'), catalog)).toBeUndefined();
        expect(explainNotStandalone(NG2011('component', 'BadgeComponent'), undefined)).toBeUndefined();
    });
});

describe('compilerMessages', () => {
    const prototypeFile = '/app/.ng-prism/prototype/work/p1.ts';
    const configFile = '/app/ng-prism.prototype.ts';
    const source = (fileName: string): ts.SourceFile => ts.createSourceFile(fileName, 'const a = 1;\nconst b = 2;\nconst c = 3;\n', ts.ScriptTarget.Latest);
    const at = (file: ts.SourceFile | undefined, line: number, overrides: Partial<ts.Diagnostic> = {}): ts.Diagnostic => ({
        file,
        start: file?.getPositionOfLineAndCharacter(line - 1, 0),
        length: 1,
        category: ts.DiagnosticCategory.Error,
        code: 2322,
        messageText: 'Wrong.',
        ...overrides
    });

    it('takes errors and warnings of the prototype with their line and code, Angular codes as NG', () => {
        const file = source(prototypeFile);

        expect(
            compilerMessages([at(file, 2), at(file, 3, { category: ts.DiagnosticCategory.Warning, code: -998102, messageText: 'Not nullable.' })], {
                ts,
                prototypeFile,
                catalog
            })
        ).toEqual({ errors: [{ message: 'Wrong.', line: 2, code: 'TS2322' }], warnings: [{ message: 'Not nullable.', line: 3, code: 'NG8102' }] });
    });

    it('names ng-prism.prototype.ts and its line in the message, and keeps what has no file', () => {
        const { errors } = compilerMessages([at(source(configFile), 3), at(undefined, 1, { code: 5101, messageText: 'Option is deprecated.' })], {
            ts,
            prototypeFile,
            configFile,
            catalog
        });

        expect(errors).toEqual([
            { message: 'ng-prism.prototype.ts, line 3: Wrong.', code: 'TS2322' },
            { message: 'Option is deprecated.', code: 'TS5101' }
        ]);
    });

    it('leaves out what other files of the app have, and messages that are neither errors nor warnings', () => {
        const file = source(prototypeFile);

        expect(
            compilerMessages([at(source('/app/src/app/loose.component.ts'), 1), at(file, 1, { category: ts.DiagnosticCategory.Suggestion })], {
                ts,
                prototypeFile,
                catalog
            })
        ).toEqual({ errors: [], warnings: [] });
    });

    it('adds the explanation of an unknown app element to the message', () => {
        const [error] = compilerMessages([at(source(prototypeFile), 1, { code: -998001, messageText: NG8001('app-secret') })], {
            ts,
            prototypeFile,
            catalog
        }).errors;

        expect(error.message).toBe(`${NG8001('app-secret')}\n${explainUnknownElement(NG8001('app-secret'), catalog)}`);
    });

    it('adds the explanation of an app class that is not standalone to the message', () => {
        const [error] = compilerMessages([at(source(prototypeFile), 1, { code: -992011, messageText: NG2011('component', 'BadgeComponent') })], {
            ts,
            prototypeFile,
            catalog
        }).errors;

        expect(error).toEqual({
            message: `${NG2011('component', 'BadgeComponent')}\n${explainNotStandalone(NG2011('component', 'BadgeComponent'), catalog)}`,
            line: 1,
            code: 'NG2011'
        });
    });
});
