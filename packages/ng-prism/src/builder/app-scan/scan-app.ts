import { createRequire } from 'node:module';
import { dirname, relative } from 'node:path';
import ts from 'typescript';
import type { CatalogComponent, CatalogPipe, PrismCatalog } from '../../catalog/index.js';
import type { PipeApi, ScannedPipe } from '../../plugin/pipe.types.js';
import type { ComponentApi, ScannedComponent } from '../../plugin/plugin.types.js';
import { buildCatalog } from '../catalog/build-catalog.js';
import { readPipeOptions } from '../scanner/api/angular-decorators.js';
import { readCatalogFields } from '../scanner/api/catalog-fields.js';
import { extractComponentApi } from '../scanner/api/component-api.extractor.js';
import { buildExportIndex, type ExportIndex } from '../scanner/api/export-index.js';
import { extractPipeApi } from '../scanner/api/pipe-api.extractor.js';
import { findDecorator } from '../scanner/ast-utils.js';
import { getClassHierarchy } from '../scanner/class-hierarchy.js';
import { type DeclarableShape, readDeclarable } from '../scanner/composition/declarables.js';
import { extractInputs, extractOutputs } from '../scanner/input.extractor.js';
import { importSpecifier } from './import-specifier.js';
import { type NgModuleGraph, readNgModules } from './ng-modules.js';

/**
 * What {@link scanApp} scans and how it names import paths.
 *
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export interface ScanAppOptions {
    /** The app's root folder, absolute. `file`, `private.file` and the paths `exclude` gets are relative to it. */
    appRoot: string;
    /** The `tsConfig` of the app's build target, absolute. Its `extends` are followed. */
    tsconfig: string;
    /** The catalog's `library.name`: the Angular project name of the app. */
    name: string;
    /** The absolute folder that relative import paths start from: where the prototypes live. */
    importFrom: string;
    /** Leaves out the files it returns `true` for, given their path relative to `appRoot` with forward slashes. */
    exclude?: (relativePath: string) => boolean;
    /** Whether to read what the library scan reads beyond inputs and outputs: types with links, methods, content slots, descriptions. `true` when not given. */
    readApi?: boolean;
    /**
     * The version of `@ng-prism/core` the catalog names as its generator. Read from the package when not given; a
     * bundle that carries the scan without the package passes its own.
     */
    generatorVersion?: string;
}

/**
 * Where a class of the app lives and how a prototype imports it.
 *
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export interface AppClassOrigin {
    /** The source file of the class, relative to the app's root, with forward slashes. */
    file: string;
    /** Of a class that is not standalone: the NgModules that export it, best first, the one that declares it leading. */
    ngModules?: { className: string; importPath: string }[];
    /** Of a class that is not standalone and that its module declares but no module exports: no template outside that module can use it. */
    private?: { declaredIn: string; file: string };
}

/**
 * A component or directive of the app. `importPath` is the import path of its own file.
 *
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export interface AppCatalogComponent extends CatalogComponent, AppClassOrigin {}

/**
 * A pipe of the app. `importPath` is the import path of its own file.
 *
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export interface AppCatalogPipe extends CatalogPipe, AppClassOrigin {}

/**
 * The catalog of an app: every component, directive and pipe in its sources, with or without `@Showcase`, in the format
 * of a library's catalog, each with its file and how a prototype imports it. It has no entry points, guides, services
 * or examples.
 *
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export interface AppCatalog extends Omit<PrismCatalog, 'components' | 'pipes'> {
    components: AppCatalogComponent[];
    pipes: AppCatalogPipe[];
}

/**
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export interface ScanAppResult {
    catalog: AppCatalog;
    /** What the scan could not read, such as an NgModule's `declarations` given by a function call. Nothing of it stops the scan. */
    warnings: string[];
}

/** The rules of every app catalog: how to import a class, and what to do with one that cannot be imported. */
const APP_RULES: PrismCatalog['rules'] = [
    { id: 'app-imports', text: 'Import app classes by `importPath`; a class with `ngModules` through the first module listed.', source: 'derived' },
    {
        id: 'app-private',
        text: 'A class marked `private` cannot be imported by a prototype: rebuild it as a mock whose root element has `data-prism-mock="<ClassName>"`.',
        source: 'derived'
    }
];

/** A component, directive or pipe the scan found, before it is read. */
interface FoundClass {
    classDecl: ts.ClassDeclaration;
    shape: DeclarableShape;
    fileName: string;
}

/**
 * Scan a whole Angular app, with one program for its tsconfig: every component, directive and pipe with a selector or
 * a name in the app's own source files (no `.d.ts`, nothing below `node_modules`), those only a lazy route imports
 * included. Each class is read as the library scan reads a showcased one, and gets the import path of its file. A class
 * that is not standalone also gets the NgModules that export it, or, when none does, `private` with the module that
 * declares it.
 *
 * @experimental Experimental until 23.0.0, and for ng-prism's own packages: the shape may change in a 22.x minor
 * release. Since 22.10.0.
 */
export function scanApp(options: ScanAppOptions): ScanAppResult {
    const { appRoot, name, readApi = true } = options;
    const relativePath = (fileName: string): string => relative(appRoot, fileName).replace(/\\/g, '/');
    const { program, configErrors } = createProgram(options.tsconfig);
    const checker = program.getTypeChecker();
    const warnings = new Set(configErrors.map((error) => `${relativePath(options.tsconfig)}: ${error}`));
    const sourceFiles = program
        .getSourceFiles()
        .filter((sourceFile) => isAppSource(sourceFile, program) && !options.exclude?.(relativePath(sourceFile.fileName)))
        .sort((a, b) => compareText(relativePath(a.fileName), relativePath(b.fileName)));
    const specifierOf = memoizedSpecifiers(program.getCompilerOptions(), options.importFrom);
    const modules = readNgModules(sourceFiles, checker);
    // What links a type to its card: each type under the import path of the file that declares it, as a class gets.
    const exportIndex: ExportIndex = readApi
        ? buildExportIndex(
              sourceFiles.map((sourceFile) => ({ exports: ownExportsOf(sourceFile, checker), importPath: specifierOf(sourceFile.fileName) })),
              checker
          )
        : new Map();
    const components: ScannedComponent[] = [];
    const componentOrigins: AppClassOrigin[] = [];
    const pipes: ScannedPipe[] = [];
    const pipeOrigins: AppClassOrigin[] = [];

    for (const { module, field, node } of modules.unreadable) {
        warnings.add(
            `${module.className} (${relativePath(module.classDecl.getSourceFile().fileName)}): cannot read \`${excerpt(node)}\` in its ${field}, ` +
                (field === 'declarations'
                    ? 'so the classes it declares there are not known to be its own.'
                    : 'so the classes it exports there do not name it in ngModules.')
        );
    }

    for (const found of sourceFiles.flatMap(findClasses(checker))) {
        const className = found.classDecl.name?.text ?? 'Anonymous';

        // A class the scan cannot read is left out on its own: the catalog of the app is worth having without it.
        try {
            readClass(found, className);
        } catch (error) {
            warnings.add(
                `${className} (${relativePath(found.fileName)}) is left out of the app's catalog: it cannot be read (${error instanceof Error ? error.message : String(error)}).`
            );
        }
    }

    /** Reads a component, directive or pipe into `components` or `pipes`, with its origin; throws, having added nothing, when it cannot. */
    function readClass({ classDecl, shape, fileName }: FoundClass, className: string): void {
        const common = { className, filePath: fileName, showcaseConfig: { title: titleOf(className) }, importPath: specifierOf(fileName) };
        const origin: AppClassOrigin = { file: relativePath(fileName), ...importOrigin(classDecl, shape.standalone, modules, specifierOf, relativePath) };

        if (shape.kind === 'pipe') {
            const pipe: ScannedPipe = {
                ...common,
                pipeName: shape.pipeName ?? '',
                api: readPipeApi(classDecl, readApi, checker, exportIndex, (error) => warnings.add(apiWarning(className, origin.file, error)))
            };
            const pipeDecorator = findDecorator(classDecl, 'Pipe');
            const pure = pipeDecorator && readPipeOptions(pipeDecorator, checker).pure;

            if (pure !== undefined) pipe.pure = pure;
            pipes.push(pipe);
            pipeOrigins.push(origin);
            return;
        }

        const hierarchy = getClassHierarchy(classDecl, checker);
        const inputs = extractInputs(classDecl, checker, hierarchy);
        const outputs = extractOutputs(classDecl, checker, hierarchy);
        let api: ComponentApi | undefined;

        // A class whose API cannot be read stays in the catalog with its inputs and outputs, as in the library scan.
        try {
            if (readApi)
                api = Object.assign(
                    extractComponentApi(classDecl, inputs, outputs, hierarchy, checker, exportIndex),
                    readCatalogFields(classDecl, hierarchy, fileName, checker)
                );
        } catch (error) {
            warnings.add(apiWarning(className, origin.file, error));
        }

        const component: ScannedComponent = {
            ...common,
            inputs,
            outputs,
            componentMeta: { selector: shape.selector ?? '', standalone: shape.standalone, isDirective: shape.kind === 'directive' },
            ...(api && { api })
        };

        components.push(component);
        componentOrigins.push(origin);
    }

    const catalog = buildCatalog({
        manifest: { components, pipes },
        library: { name },
        entryPoints: [],
        guides: [],
        generatorVersion: options.generatorVersion ?? createRequire(import.meta.url)('@ng-prism/core/package.json').version,
        examples: false
    });

    return {
        catalog: {
            ...catalog,
            rules: APP_RULES,
            // buildCatalog keeps the order of the manifest, one entry per class.
            components: catalog.components.map((entry, index) => ({ ...entry, ...componentOrigins[index] })),
            pipes: catalog.pipes.map((entry, index) => ({ ...entry, ...pipeOrigins[index] }))
        },
        warnings: [...warnings]
    };
}

/**
 * The program of the tsconfig, with its `extends`, its `files` and `include`, and every file they import, dynamically
 * too, and what TypeScript found wrong with the config, such as an `extends` that does not exist. A config that cannot
 * be read at all leaves nothing to scan and throws.
 */
function createProgram(tsconfig: string): { program: ts.Program; configErrors: string[] } {
    const configFile = ts.readConfigFile(tsconfig, ts.sys.readFile);

    if (configFile.error) {
        throw new Error(`ng-prism: cannot read ${tsconfig}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, ' ')}`);
    }

    const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, dirname(tsconfig), undefined, tsconfig);

    return {
        program: ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options, projectReferences: parsed.projectReferences }),
        configErrors: parsed.errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, ' '))
    };
}

/** A TypeScript source of the app itself: no declaration file and nothing from a package. */
function isAppSource(sourceFile: ts.SourceFile, program: ts.Program): boolean {
    return (
        !sourceFile.isDeclarationFile &&
        /\.tsx?$/.test(sourceFile.fileName) &&
        !program.isSourceFileFromExternalLibrary(sourceFile) &&
        !/[\\/]node_modules[\\/]/.test(sourceFile.fileName)
    );
}

/** The components, directives and pipes declared at the top of a file that a template can use: with a selector or a name. */
function findClasses(checker: ts.TypeChecker): (sourceFile: ts.SourceFile) => FoundClass[] {
    return (sourceFile) =>
        sourceFile.statements.filter(ts.isClassDeclaration).flatMap((classDecl) => {
            const shape = readDeclarable(classDecl, checker);

            return shape ? [{ classDecl, shape, fileName: sourceFile.fileName }] : [];
        });
}

/** What a file exports that it declares itself: a barrel's re-exports are left to the files they come from. */
function ownExportsOf(sourceFile: ts.SourceFile, checker: ts.TypeChecker): ts.Symbol[] {
    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);

    return (moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : []).filter((symbol) => {
        const resolved = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

        return resolved.declarations?.some((declaration) => declaration.getSourceFile() === sourceFile) ?? false;
    });
}

/** {@link importSpecifier} with the paths of the app's compiler options, once per file. */
function memoizedSpecifiers(compilerOptions: ts.CompilerOptions, importFrom: string): (fileName: string) => string {
    const pathsBasePath = compilerOptions['pathsBasePath'];
    const options = {
        importFrom,
        paths: compilerOptions.paths,
        baseUrl: compilerOptions.baseUrl,
        pathsBasePath: typeof pathsBasePath === 'string' ? pathsBasePath : undefined
    };
    const specifiers = new Map<string, string>();

    return (fileName) => {
        let specifier = specifiers.get(fileName);

        if (specifier === undefined) {
            specifier = importSpecifier(fileName, options);
            specifiers.set(fileName, specifier);
        }
        return specifier;
    };
}

/** `ngModules` or `private` of a class that is not standalone; nothing for one that is, or that no module declares. */
function importOrigin(
    classDecl: ts.ClassDeclaration,
    standalone: boolean,
    modules: NgModuleGraph,
    specifierOf: (fileName: string) => string,
    relativePath: (fileName: string) => string
): Pick<AppClassOrigin, 'ngModules' | 'private'> {
    if (standalone) return {};

    const exporters = modules.exportersOf(classDecl);

    if (exporters.length > 0) {
        return { ngModules: exporters.map((module) => ({ className: module.className, importPath: specifierOf(module.classDecl.getSourceFile().fileName) })) };
    }

    const declaredIn = modules.declaringModuleOf(classDecl);

    return declaredIn ? { private: { declaredIn: declaredIn.className, file: relativePath(declaredIn.classDecl.getSourceFile().fileName) } } : {};
}

/** The API of a pipe, an empty one without `readApi` or when it cannot be read. */
function readPipeApi(classDecl: ts.ClassDeclaration, readApi: boolean, checker: ts.TypeChecker, exportIndex: ExportIndex, onError: (error: unknown) => void): PipeApi {
    if (readApi) {
        try {
            return extractPipeApi(classDecl, [], checker, exportIndex);
        } catch (error) {
            onError(error);
        }
    }
    return { tags: {}, transform: [], setup: [], types: [] };
}

function apiWarning(className: string, file: string, error: unknown): string {
    return `${className} (${file}): could not read its API (${error instanceof Error ? error.message : String(error)}); the app catalog lists it without.`;
}

/** The class name without its `Component`, `Directive` or `Pipe`, in words: `ApplicationCardComponent` is `Application Card`. */
function titleOf(className: string): string {
    const stem = className.replace(/(?:Component|Directive|Pipe)$/, '') || className;

    return stem.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
}

/** The source text of a node on one line, shortened for a warning. */
function excerpt(node: ts.Node): string {
    const text = node.getText().replace(/\s+/g, ' ');

    return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
