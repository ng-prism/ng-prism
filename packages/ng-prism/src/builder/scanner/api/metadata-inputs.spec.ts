import path from 'node:path';
import ts from 'typescript';
import { type ClassHierarchy, getClassHierarchy } from '../class-hierarchy.js';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { hasAccessorInputs, mayHaveMetadataInputs } from './metadata-inputs.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__', 'metadata-inputs');

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

let hierarchyOf: (className: string) => ClassHierarchy;

beforeAll(() => {
    const entryFile = path.join(FIXTURES_DIR, 'metadata-inputs-api.ts');
    const result = resolveEntryPointExports([{ entryFile, importPath: 'fixture/inputs' }], compilerOptions);
    const checker = result.program.getTypeChecker();

    hierarchyOf = (className) => {
        const symbol = result.entries[0].exports.find((sym) => sym.name === className);
        const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

        if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

        return getClassHierarchy(classDecl, checker);
    };
});

describe('mayHaveMetadataInputs', () => {
    const inputsOf = (className: string) => mayHaveMetadataInputs(hierarchyOf(className));

    it('detects inputs in the metadata of the class, an alias among them', () => {
        expect(inputsOf('MetadataInputsDirective')).toBe(true);
    });

    it('detects outputs in the metadata, which may make a member a model', () => {
        expect(inputsOf('MetadataOutputsDirective')).toBe(true);
    });

    it('detects inputs in the metadata of a base class', () => {
        expect(inputsOf('InheritedMetadataInputsComponent')).toBe(true);
    });

    it('detects inputs from a constant', () => {
        expect(inputsOf('ShorthandInputsDirective')).toBe(true);
    });

    it('takes metadata it cannot read as possibly declaring inputs: a spread, a constant, a call, a computed key', () => {
        expect(inputsOf('SpreadMetadataComponent')).toBe(true);
        expect(inputsOf('ConstantMetadataComponent')).toBe(true);
        expect(inputsOf('CallMetadataComponent')).toBe(true);
        expect(inputsOf('ComputedKeyComponent')).toBe(true);
    });

    it('finds nothing in plain metadata, nor in an undecorated base class', () => {
        expect(inputsOf('PlainMetadataComponent')).toBe(false);
        expect(inputsOf('UndecoratedBaseComponent')).toBe(false);
    });
});

describe('hasAccessorInputs', () => {
    const accessorsOf = (className: string) => hasAccessorInputs(hierarchyOf(className));

    it('detects an @Input() on a setter, next to one on a property', () => {
        expect(accessorsOf('SetterInputComponent')).toBe(true);
        expect(accessorsOf('ValueSetterComponent')).toBe(true);
    });

    it('detects an @Output() on a getter', () => {
        expect(accessorsOf('GetterOutputDirective')).toBe(true);
    });

    it('detects a setter input of a base class', () => {
        expect(accessorsOf('InheritedSetterInputComponent')).toBe(true);
    });

    it('finds nothing in a class with inputs on properties and in its metadata only', () => {
        expect(accessorsOf('PlainMetadataComponent')).toBe(false);
        expect(accessorsOf('MetadataInputsDirective')).toBe(false);
    });
});
