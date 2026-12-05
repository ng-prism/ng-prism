import path from 'node:path';
import ts from 'typescript';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { readContentSlots } from './content-slots.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__', 'content-slots');

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

/** The slots of a component with this `template`, written in the test because a fixture would have the linter parse it. */
function slotsOfSource(template: string): string[] | undefined {
    const source = ts.createSourceFile('inline.ts', `@Component({ template: ${JSON.stringify(template)} }) class Inline {}`, ts.ScriptTarget.ES2022, true);

    return readContentSlots(source.statements.find(ts.isClassDeclaration)!, 'inline.ts');
}

describe('readContentSlots', () => {
    let slotsOf: (className: string) => string[] | undefined;

    beforeAll(() => {
        const entryFile = path.join(FIXTURES_DIR, 'content-slots-api.ts');
        const result = resolveEntryPointExports([{ entryFile, importPath: 'fixture/slots' }], compilerOptions);
        const checker = result.program.getTypeChecker();

        slotsOf = (className) => {
            const symbol = result.entries[0].exports.find((sym) => sym.name === className);
            const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

            if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

            return readContentSlots(classDecl, classDecl.getSourceFile().fileName);
        };
    });

    it('lists the selects of an inline template in order, with * for the default slot', () => {
        expect(slotsOf('SlotsCardComponent')).toEqual(['[card-header]', '*', '[card-footer]']);
    });

    it('reads a templateUrl relative to the component file', () => {
        expect(slotsOf('SlotsExternalComponent')).toEqual(['*']);
    });

    it('finds ng-content inside @if and ng-template', () => {
        expect(slotsOf('SlotsBlockComponent')).toEqual(['[prefix]', '*']);
    });

    it('lists the slots in the order of the template, not the compiler', () => {
        expect(slotsOf('SlotsOrderedComponent')).toEqual(['[loop]', '[empty]', '[deferred]', '[placeholder]']);
    });

    it('returns undefined for a template it cannot read', () => {
        expect(slotsOf('SlotsDynamicComponent')).toBeUndefined();
    });

    it('returns undefined for a templateUrl whose file is missing', () => {
        expect(slotsOf('SlotsMissingFileComponent')).toBeUndefined();
    });

    it('returns undefined for a template Angular rejects', () => {
        expect(slotsOfSource('<div><ng-content></div>')).toBeUndefined();
    });

    it('returns undefined when a spread could set the template', () => {
        const source = ts.createSourceFile('spread.ts', "@Component({ ...COMMON, template: '<ng-content />' }) class Spread {}", ts.ScriptTarget.ES2022, true);

        expect(readContentSlots(source.statements.find(ts.isClassDeclaration)!, 'spread.ts')).toBeUndefined();
    });

    it('reads a template written as a string literal', () => {
        expect(slotsOfSource('<ng-content select="a" /><ng-content />')).toEqual(['a', '*']);
    });

    it('returns [] for a template without ng-content', () => {
        expect(slotsOf('SlotsPlainComponent')).toEqual([]);
    });

    it('returns undefined for a directive', () => {
        expect(slotsOf('SlotsDirective')).toBeUndefined();
    });
});
