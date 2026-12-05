import path from 'node:path';
import ts from 'typescript';
import { getClassHierarchy } from '../class-hierarchy.js';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { readCatalogFields } from './catalog-fields.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__');

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

/** `readCatalogFields` of an exported class of a fixture entry file. */
function fieldsReader(entryFile: string): (className: string) => ReturnType<typeof readCatalogFields> {
    const result = resolveEntryPointExports([{ entryFile: path.join(FIXTURES_DIR, entryFile), importPath: 'fixture' }], compilerOptions);
    const checker = result.program.getTypeChecker();

    return (className) => {
        const symbol = result.entries[0].exports.find((sym) => sym.name === className);
        const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

        if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

        return readCatalogFields(classDecl, getClassHierarchy(classDecl, checker), classDecl.getSourceFile().fileName, checker);
    };
}

describe('readCatalogFields and the inputs and outputs of a base class', () => {
    let fieldsOf: ReturnType<typeof fieldsReader>;

    beforeAll(() => {
        fieldsOf = fieldsReader('catalog-fields/catalog-fields-api.ts');
    });

    it.each([
        ['a compiled base class with an input, which the scan names but does not list', 'InputBaseComponent'],
        ['a compiled base class with an output, which the scan does not read', 'OutputBaseComponent'],
        ['a source base class on top of a compiled one with an input', 'NestedInputBaseComponent'],
        ['a mixin, which has no class declaration to read members from', 'MixinComponent'],
        ['a source base class on top of a mixin', 'NestedMixinComponent']
    ])('marks the inputs incomplete for %s', (_, className) => {
        expect(fieldsOf(className).inputsIncomplete).toBe(true);
    });

    it.each([
        ['a class without a base class', 'PlainComponent'],
        ['a base class with source, which the scan reads', 'SourceBaseComponent'],
        ['a compiled base class with empty input and output maps: Angular inherits nothing from it', 'EmptyBaseComponent'],
        ['an undecorated base class in a declaration file: it has no definition, Angular inherits nothing from it', 'UtilityBaseComponent']
    ])('leaves the mark out for %s', (_, className) => {
        expect(fieldsOf(className)).not.toHaveProperty('inputsIncomplete');
    });
});

describe('readCatalogFields and what only the forms support cannot read', () => {
    let fieldsOf: ReturnType<typeof fieldsReader>;

    beforeAll(() => {
        fieldsOf = fieldsReader('forms-support/forms-support-api.ts');
    });

    it('leaves the mark out for host directives it reads in full, providers and an injected NgControl', () => {
        expect(fieldsOf('HostDirectivesComponent')).not.toHaveProperty('inputsIncomplete');
        expect(fieldsOf('ConstProvidersComponent')).not.toHaveProperty('inputsIncomplete');
        expect(fieldsOf('InjectsNgControlComponent')).not.toHaveProperty('inputsIncomplete');
    });

    it('leaves the mark out for a base class that only the forms support takes for unreadable: a compiled one with empty maps', () => {
        expect(fieldsOf('LibraryBaseComponent')).not.toHaveProperty('inputsIncomplete');
    });

    it('marks the inputs incomplete for a mixin', () => {
        expect(fieldsOf('MixinComponent').inputsIncomplete).toBe(true);
    });
});
