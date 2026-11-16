import path from 'node:path';
import ts from 'typescript';
import { getClassHierarchy } from '../class-hierarchy.js';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { readFormsSupport } from './forms-support.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__', 'forms-support');

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

describe('readFormsSupport', () => {
    let formsOf: (className: string) => ReturnType<typeof readFormsSupport>;

    beforeAll(() => {
        const entryFile = path.join(FIXTURES_DIR, 'forms-support-api.ts');
        const result = resolveEntryPointExports([{ entryFile, importPath: 'fixture/forms' }], compilerOptions);
        const checker = result.program.getTypeChecker();

        formsOf = (className) => {
            const symbol = result.entries[0].exports.find((sym) => sym.name === className);
            const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

            if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

            return readFormsSupport(getClassHierarchy(classDecl, checker));
        };
    });

    describe('value accessor', () => {
        it('detects an NG_VALUE_ACCESSOR provider', () => {
            expect(formsOf('ProvidedAccessorComponent')).toEqual({ valueAccessor: true });
        });

        it('reads quoted keys of the provider', () => {
            expect(formsOf('StringKeyAccessorDirective')).toEqual({ valueAccessor: true });
        });

        it('detects implements ControlValueAccessor on a base class', () => {
            expect(formsOf('InheritedAccessorComponent')).toEqual({ valueAccessor: true });
        });

        it('detects implements ControlValueAccessor on the class itself', () => {
            expect(formsOf('ImplementedAccessorComponent')).toEqual({ valueAccessor: true });
        });
    });

    describe('signal forms', () => {
        it('detects implements FormValueControl and FormCheckboxControl', () => {
            expect(formsOf('SignalFormsComponent')).toEqual({ signalForms: true });
        });

        it('reports both, next to each other', () => {
            expect(formsOf('BothComponent')).toEqual({ valueAccessor: true, signalForms: true });
        });
    });

    describe('without forms support', () => {
        it('returns undefined for a plain component', () => {
            expect(formsOf('PlainComponent')).toBeUndefined();
        });

        it('returns undefined for providers that are object literals with another token', () => {
            expect(formsOf('UnrelatedProvidersComponent')).toBeUndefined();
        });

        it('returns undefined for a base class with such providers', () => {
            expect(formsOf('InheritedProvidersComponent')).toBeUndefined();
        });
    });

    describe('what the scan cannot read', () => {
        it.each([
            ['providers from a constant', 'ConstProvidersComponent'],
            ['a provider that is a constant', 'ConstProviderComponent'],
            ['a provider factory call', 'FactoryCallComponent'],
            ['a spread in the providers', 'SpreadProvidersComponent'],
            ['a shorthand providers property', 'ShorthandProvidersComponent'],
            ['a token that is no identifier', 'ComputedTokenComponent'],
            ['a spread in a provider', 'SpreadInProviderComponent'],
            ['hostDirectives', 'HostDirectivesComponent'],
            ['a spread in the decorator', 'SpreadMetadataComponent'],
            ['a base class without source', 'LibraryBaseComponent'],
            ['a mixin as base class', 'MixinComponent'],
            ['inject(NgControl)', 'InjectsNgControlComponent'],
            ['an NgControl constructor parameter of a base class', 'InheritedNgControlComponent']
        ])('marks %s as unreadable, since a value accessor may hide there', (_, className) => {
            expect(formsOf(className)).toEqual({ unreadable: true });
        });

        it.each([
            ['a property typed NgControl', 'class Field { ngControl?: NgControl; }'],
            ['a namespace member NgControl', 'class Field { ngControl = inject(forms.NgControl); }'],
            ['a constructor parameter typed with the namespace member', 'class Field { constructor(private control: forms.NgControl) {} }'],
            ['NgControl in a method body', 'class Field { bind() { return this.injector.get(NgControl); } }']
        ])('marks %s as unreadable', (_, source) => {
            const file = ts.createSourceFile('inline.ts', source, ts.ScriptTarget.ES2022, true);
            const classDecl = file.statements.find(ts.isClassDeclaration)!;

            expect(readFormsSupport({ classes: [{ classDecl, definesMetadata: true }], unreadable: [] })).toEqual({ unreadable: true });
        });

        it('does not take another name that merely contains NgControl for it', () => {
            const file = ts.createSourceFile('inline.ts', 'class Field { control?: NgControlStatus; }', ts.ScriptTarget.ES2022, true);
            const classDecl = file.statements.find(ts.isClassDeclaration)!;

            expect(readFormsSupport({ classes: [{ classDecl, definesMetadata: true }], unreadable: [] })).toBeUndefined();
        });
    });
});
