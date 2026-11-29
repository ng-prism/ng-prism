import path from 'node:path';
import ts from 'typescript';
import { resolveEntryPointExports } from '../entry-point.scanner.js';
import { readHostDirectives } from './host-directives.js';

const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__', 'host-directives');
const entryPoints = [{ entryFile: path.join(FIXTURES_DIR, 'public-api.ts'), importPath: 'my-lib', primary: true }];

const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    experimentalDecorators: true,
    strict: true,
    skipLibCheck: true
};

const publicNames = ({ name, alias }: { name: string; alias?: string }) => alias ?? name;

describe('readHostDirectives', () => {
    let read: (className: string) => ReturnType<typeof readHostDirectives>;

    beforeAll(() => {
        const result = resolveEntryPointExports(entryPoints, compilerOptions);
        const checker = result.program.getTypeChecker();

        read = (className) => {
            const symbol = result.entries[0].exports.find((sym) => sym.name === className);
            const classDecl = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.find(ts.isClassDeclaration);

            if (!classDecl) throw new Error(`fixture class ${className} is not exported`);

            return readHostDirectives(classDecl, checker);
        };
    });

    it('reads everything of a literal list', () => {
        expect(read('MenuTriggerDirective').unreadable).toBe(false);
    });

    it.each(['SpreadHostsDirective', 'ConstantHostsDirective', 'ConstantInputsDirective', 'ConfigConstantDirective'])(
        'sets unreadable for what it cannot read in place: %s',
        (className) => {
            expect(read(className).unreadable).toBe(true);
        }
    );

    it('still lists what it can read next to what it cannot', () => {
        expect(read('ConstantInputsDirective').outputs.map(publicNames)).toEqual(['openedChange']);
    });

    it('lists only what a host directive exposes from its own host directives for a class that exposes none', () => {
        const { inputs, outputs, unreadable } = read('BareHostDirective');

        expect(inputs.map(publicNames)).toEqual(['popoverAnchor']);
        expect(outputs).toEqual([]);
        expect(unreadable).toBe(false);
    });

    it('follows forwardRef to the class', () => {
        const { inputs, unreadable } = read('ForwardRefHostDirective');

        expect(inputs).toContainEqual(expect.objectContaining({ name: 'placement', type: 'union', values: ['top', 'bottom'], hostDirective: 'PopoverDirective' }));
        expect(unreadable).toBe(false);
    });

    it('lists what the host directives of a decorated base class expose, as Angular applies them to a subclass', () => {
        const { inputs, unreadable } = read('InheritedHostDirective');

        expect(inputs.map(publicNames)).toEqual(['popoverPlacement', 'popoverAnchor']);
        expect(inputs[0]).toMatchObject({ name: 'placement', alias: 'popoverPlacement', type: 'union', values: ['top', 'bottom'], hostDirective: 'PopoverDirective' });
        expect(unreadable).toBe(false);
    });

    it('finds the input of a host directive with source by its public name, which an alias sets', () => {
        expect(read('TipHostDirective').inputs).toEqual([
            { name: 'tipText', alias: 'libTip', type: 'string', rawType: 'string', required: true, doc: 'The text of the tip.', hostDirective: 'TipDirective' }
        ]);
    });

    it('reads each class once, so that two directives that host each other end the scan', () => {
        const { inputs, unreadable } = read('CycleADirective');

        expect(inputs.map((input) => [publicNames(input), input.hostDirective])).toEqual([
            ['b', 'CycleBDirective'],
            ['a', 'CycleADirective']
        ]);
        expect(unreadable).toBe(false);
    });

    it('resolves a directive written in shorthand, { directive }', () => {
        const { inputs, unreadable } = read('ShorthandHostDirective');

        expect(inputs).toContainEqual(expect.objectContaining({ name: 'placement', type: 'union', values: ['top', 'bottom'], hostDirective: 'PopoverDirective' }));
        expect(unreadable).toBe(false);
    });

    it('sets unreadable for a host directive from a declaration file that has host directives of its own', () => {
        expect(read('HintDirective')).toEqual({ inputs: [], outputs: [], unreadable: true });
    });
});
