import ts from 'typescript';
import { type NgModuleGraph, readNgModules } from './ng-modules.js';

const ROOT = '/virtual';

/** The decorators, found by name as everywhere in the scanner, so the sources need no Angular. */
const CORE = `
export const NgModule = (metadata?: unknown) => (target: unknown) => target;
export const Component = (metadata?: unknown) => (target: unknown) => target;
`;

/** A program of the given files (paths relative to {@link ROOT}), with `core.ts` and a declaration file `lib.d.ts` added. */
function graphOf(files: Record<string, string>): { graph: NgModuleGraph; classOf: (name: string) => ts.ClassDeclaration } {
    const sources: Record<string, string> = {
        [`${ROOT}/core.ts`]: CORE,
        [`${ROOT}/lib.d.ts`]: 'export declare class LibModule {}\nexport declare const LIB_EXPORTS: unknown[];\n',
        ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`${ROOT}/${name}`, text]))
    };
    const options: ts.CompilerOptions = {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        experimentalDecorators: true,
        noLib: true,
        types: []
    };
    const host = ts.createCompilerHost(options);

    host.getSourceFile = (fileName, languageVersion) => (fileName in sources ? ts.createSourceFile(fileName, sources[fileName], languageVersion, true) : undefined);
    host.fileExists = (fileName) => fileName in sources;
    host.readFile = (fileName) => sources[fileName];
    host.directoryExists = (directory) => Object.keys(sources).some((fileName) => fileName.startsWith(`${directory}/`));

    const program = ts.createProgram(
        Object.keys(sources).filter((fileName) => !fileName.endsWith('.d.ts')),
        options,
        host
    );
    const appFiles = program.getSourceFiles().filter((sourceFile) => !sourceFile.isDeclarationFile && sourceFile.fileName !== `${ROOT}/core.ts`);
    const classes = appFiles.flatMap((sourceFile) => sourceFile.statements.filter(ts.isClassDeclaration));

    return {
        graph: readNgModules(appFiles, program.getTypeChecker()),
        classOf: (name) => {
            const found = classes.find((classDecl) => classDecl.name?.text === name);

            if (!found) throw new Error(`no class ${name} in the sources`);
            return found;
        }
    };
}

const names = (modules: readonly { className: string }[]): string[] => modules.map(({ className }) => className);

describe('readNgModules', () => {
    it('reads declarations and exports written as class names', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
@Component({ selector: 'x-b' }) export class BComponent {}
@NgModule({ declarations: [AComponent, BComponent], exports: [AComponent] }) export class AModule {}`
        });

        expect(names(graph.modules)).toEqual(['AModule']);
        expect(names(graph.exportersOf(classOf('AComponent')))).toEqual(['AModule']);
        expect(graph.exportersOf(classOf('BComponent'))).toEqual([]);
        expect(graph.declaringModuleOf(classOf('BComponent'))?.className).toBe('AModule');
        expect(graph.unreadable).toEqual([]);
    });

    it('follows spreads of const arrays, also from another file and nested', () => {
        const { graph, classOf } = graphOf({
            'parts.ts': `import { Component } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
@Component({ selector: 'x-b' }) export class BComponent {}
const INNER = [BComponent] as const;
export const PARTS = [AComponent, ...INNER];`,
            'a.module.ts': `import { NgModule } from './core';
import { PARTS } from './parts';
@NgModule({ declarations: [...PARTS], exports: PARTS }) export class PartsModule {}`
        });

        expect(graph.declaringModuleOf(classOf('BComponent'))?.className).toBe('PartsModule');
        expect(names(graph.exportersOf(classOf('AComponent')))).toEqual(['PartsModule']);
        expect(names(graph.exportersOf(classOf('BComponent')))).toEqual(['PartsModule']);
    });

    it('takes the module of a ModuleWithProviders call', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
@NgModule({ declarations: [AComponent], exports: [AComponent] }) export class UiModule { static forRoot() { return { ngModule: UiModule }; } }
@NgModule({ exports: [UiModule.forRoot()] }) export class RootModule {}`
        });

        expect(names(graph.exportersOf(classOf('AComponent')))).toEqual(['UiModule', 'RootModule']);
    });

    it('follows re-exported modules transitively and ends a cycle', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
@NgModule({ declarations: [AComponent], exports: [AComponent, OuterModule] }) export class InnerModule {}
@NgModule({ exports: [InnerModule] }) export class OuterModule {}
@NgModule({ exports: [OuterModule] }) export class TopModule {}`
        });

        expect(names(graph.exportersOf(classOf('AComponent')))).toEqual(['InnerModule', 'OuterModule', 'TopModule']);
    });

    it('lists the declaring module first, then the one exporting fewer classes, then by name', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
@Component({ selector: 'x-b' }) export class BComponent {}
@Component({ selector: 'x-c' }) export class CComponent {}
@NgModule({ exports: [HomeModule, SlimModule] }) export class AllModule {}
@NgModule({ exports: [HomeModule] }) export class BetaModule {}
@NgModule({ exports: [HomeModule] }) export class AlphaModule {}
@NgModule({ imports: [HomeModule], exports: [AComponent] }) export class SlimModule {}
@NgModule({ declarations: [AComponent, BComponent, CComponent], exports: [AComponent, BComponent, CComponent] }) export class HomeModule {}`
        });

        // HomeModule exports 3 classes and SlimModule 1, but HomeModule declares it. AlphaModule and BetaModule export 4 each, AllModule 5.
        expect(names(graph.exportersOf(classOf('AComponent')))).toEqual(['HomeModule', 'SlimModule', 'AlphaModule', 'BetaModule', 'AllModule']);
    });

    it('reports an entry it cannot read, with its module and field, and keeps the rest', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
function more(): unknown[] { return []; }
let later = [AComponent];
@NgModule({ declarations: [AComponent, ...more()], exports: later }) export class AModule {}`
        });

        expect(graph.unreadable.map(({ module, field, node }) => [module.className, field, node.getText()])).toEqual([
            ['AModule', 'declarations', 'more()'],
            ['AModule', 'exports', 'later']
        ]);
        expect(graph.declaringModuleOf(classOf('AComponent'))?.className).toBe('AModule');
    });

    it('reports metadata that is no object literal, once per field', () => {
        const { graph } = graphOf({
            'a.ts': `import { NgModule } from './core';
declare const META: object;
@NgModule(META) export class AModule {}`
        });

        expect(graph.unreadable.map(({ field }) => field)).toEqual(['declarations', 'exports']);
    });

    it('reports a spread in the metadata for a field it does not set, and reads the field it does', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
@Component({ selector: 'x-a' }) export class AComponent {}
declare const BASE: object;
@NgModule({ ...BASE, declarations: [AComponent] }) export class AModule {}`
        });

        expect(graph.unreadable.map(({ field, node }) => [field, node.getText()])).toEqual([['exports', '...BASE']]);
        expect(graph.declaringModuleOf(classOf('AComponent'))?.className).toBe('AModule');
    });

    it('takes what a declaration file names as a module of a library, without a warning', () => {
        const { graph, classOf } = graphOf({
            'a.ts': `import { Component, NgModule } from './core';
import { LIB_EXPORTS, LibModule } from './lib';
@Component({ selector: 'x-a' }) export class AComponent {}
@NgModule({ declarations: [AComponent], exports: [AComponent, LibModule, ...LIB_EXPORTS] }) export class AModule {}`
        });

        expect(graph.unreadable).toEqual([]);
        expect(names(graph.exportersOf(classOf('AComponent')))).toEqual(['AModule']);
    });
});
