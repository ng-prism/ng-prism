import path from 'node:path';
import ts from 'typescript';
import { getClassHierarchy } from '../class-hierarchy.js';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { mayHaveMetadataInputs } from './metadata-inputs.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__', 'metadata-inputs');

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

describe('mayHaveMetadataInputs', () => {
    let inputsOf: (className: string) => boolean;

    beforeAll(() => {
        const entryFile = path.join(FIXTURES_DIR, 'metadata-inputs-api.ts');
        const result = resolveEntryPointExports([{ entryFile, importPath: 'fixture/inputs' }], compilerOptions);
        const checker = result.program.getTypeChecker();

        inputsOf = (className) => {
            const symbol = result.entries[0].exports.find((sym) => sym.name === className);
            const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

            if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

            return mayHaveMetadataInputs(getClassHierarchy(classDecl, checker));
        };
    });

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
