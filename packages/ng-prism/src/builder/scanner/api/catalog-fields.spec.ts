import path from 'node:path';
import ts from 'typescript';
import { getClassHierarchy } from '../class-hierarchy.js';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { readCatalogFields } from './catalog-fields.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__', 'forms-support');

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

describe('readCatalogFields and the inputs of a base class', () => {
    let fieldsOf: (className: string) => ReturnType<typeof readCatalogFields>;

    beforeAll(() => {
        const entryFile = path.join(FIXTURES_DIR, 'forms-support-api.ts');
        const result = resolveEntryPointExports([{ entryFile, importPath: 'fixture/forms' }], compilerOptions);
        const checker = result.program.getTypeChecker();

        fieldsOf = (className) => {
            const symbol = result.entries[0].exports.find((sym) => sym.name === className);
            const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

            if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

            return readCatalogFields(classDecl, getClassHierarchy(classDecl, checker), classDecl.getSourceFile().fileName, checker);
        };
    });

    it.each([
        ['a base class that only exists as a declaration', 'LibraryBaseComponent'],
        ['a mixin', 'MixinComponent']
    ])('marks the inputs incomplete for %s, whose inputs the scan does not read', (_, className) => {
        expect(fieldsOf(className).inputsIncomplete).toBe(true);
    });

    it('leaves the mark out for a class without a base class, and for one whose base class has source', () => {
        expect(fieldsOf('PlainComponent')).not.toHaveProperty('inputsIncomplete');
        expect(fieldsOf('InheritedAccessorComponent')).not.toHaveProperty('inputsIncomplete');
    });

    it('leaves the mark out for what only the forms support cannot read: host directives it reads in full, and providers', () => {
        expect(fieldsOf('HostDirectivesComponent')).not.toHaveProperty('inputsIncomplete');
        expect(fieldsOf('ConstProvidersComponent')).not.toHaveProperty('inputsIncomplete');
        expect(fieldsOf('InjectsNgControlComponent')).not.toHaveProperty('inputsIncomplete');
    });
});
