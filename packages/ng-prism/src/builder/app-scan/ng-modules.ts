import ts from 'typescript';
import { findDecorator, getDecoratorArgument } from '../scanner/ast-utils.js';

/** An NgModule of the app, with what it declares and what it exports. */
export interface NgModuleInfo {
    className: string;
    classDecl: ts.ClassDeclaration;
    /** The classes it declares, as far as the scan can read them. */
    declarations: readonly ts.ClassDeclaration[];
    /**
     * Every class it exports: the classes in its `exports`, and what each NgModule of the app among them exports in
     * turn. A module from a library counts as one class, since only its `.d.ts` is there to read.
     */
    exported: ReadonlySet<ts.ClassDeclaration>;
}

/** An entry of `declarations` or `exports` that the scan cannot resolve to classes, such as a function call or a `let`. */
export interface UnreadableEntry {
    module: NgModuleInfo;
    field: 'declarations' | 'exports';
    /** The expression that could not be read, a spread in the metadata that may set the field, or the whole metadata when that is no object literal. */
    node: ts.Node;
}

export interface NgModuleGraph {
    /** In the order of the source files, and of the classes in each. */
    modules: readonly NgModuleInfo[];
    unreadable: readonly UnreadableEntry[];
    /**
     * The modules that export the class, best first: the one that declares it, then the ones that export fewer classes,
     * which bring less along into a template, then by name. Empty for a class no module exports.
     */
    exportersOf(classDecl: ts.ClassDeclaration): readonly NgModuleInfo[];
    /** The module that declares the class; the first one when several do, which Angular does not allow. */
    declaringModuleOf(classDecl: ts.ClassDeclaration): NgModuleInfo | undefined;
}

type Field = UnreadableEntry['field'];

/** What a module lists before its re-exported modules are followed. */
interface ListedModule {
    className: string;
    classDecl: ts.ClassDeclaration;
    declarations: ts.ClassDeclaration[];
    exports: ts.ClassDeclaration[];
    unreadable: { field: Field; node: ts.Node }[];
}

/**
 * Read the `@NgModule` classes of the given source files: their `declarations` and `exports`, each an array of classes,
 * also through spreads of `const` arrays (`...COMPONENTS`, from another file too) and a `ModuleWithProviders` call
 * (`UiModule.forRoot()` is `UiModule`). A module exports a class when its `exports` list it, or list a module that
 * exports it, at any depth; a cycle of modules exporting each other ends where it closes.
 *
 * An entry that resolves into a declaration file is a library's, which names no class of the app, and is passed over
 * silently; what else cannot be read is in `unreadable`. Like the rest of the scanner, the decorator is found by name.
 */
export function readNgModules(sourceFiles: readonly ts.SourceFile[], checker: ts.TypeChecker): NgModuleGraph {
    const listed = sourceFiles.flatMap((sourceFile) =>
        sourceFile.statements.filter(ts.isClassDeclaration).flatMap((classDecl) => {
            const decorator = findDecorator(classDecl, 'NgModule');

            return decorator ? [listModule(classDecl, decorator, checker)] : [];
        })
    );
    const byClass = new Map(listed.map((module) => [module.classDecl, module]));
    const modules = listed.map(({ className, classDecl, declarations }): NgModuleInfo => ({
        className,
        classDecl,
        declarations,
        exported: exportedBy(classDecl, byClass)
    }));
    const declaringModules = new Map<ts.ClassDeclaration, NgModuleInfo>();
    const exporters = new Map<ts.ClassDeclaration, NgModuleInfo[]>();

    for (const module of modules) {
        for (const declared of module.declarations) if (!declaringModules.has(declared)) declaringModules.set(declared, module);

        for (const exported of module.exported) {
            const list = exporters.get(exported);

            if (list) list.push(module);
            else exporters.set(exported, [module]);
        }
    }

    for (const [classDecl, list] of exporters) {
        const declaring = declaringModules.get(classDecl);

        list.sort((a, b) => Number(b === declaring) - Number(a === declaring) || a.exported.size - b.exported.size || a.className.localeCompare(b.className));
    }

    return {
        modules,
        unreadable: listed.flatMap(({ unreadable }, index) => unreadable.map(({ field, node }) => ({ module: modules[index], field, node }))),
        exportersOf: (classDecl) => exporters.get(classDecl) ?? [],
        declaringModuleOf: (classDecl) => declaringModules.get(classDecl)
    };
}

function listModule(classDecl: ts.ClassDeclaration, decorator: ts.Decorator, checker: ts.TypeChecker): ListedModule {
    const unreadable: ListedModule['unreadable'] = [];
    const argument = getDecoratorArgument(decorator);
    const metadata = argument && metadataLiteral(argument, checker, new Set());
    const read = (field: Field): ts.ClassDeclaration[] => {
        if (!argument) return [];
        if (!metadata) {
            unreadable.push({ field, node: argument });
            return [];
        }

        const value = fieldValue(metadata, field);

        if (value && ts.isSpreadAssignment(value)) {
            unreadable.push({ field, node: value });
            return [];
        }

        return value ? resolveClasses(value, checker, (node) => unreadable.push({ field, node }), new Set()) : [];
    };

    return { className: classDecl.name?.text ?? 'Anonymous', classDecl, declarations: read('declarations'), exports: read('exports'), unreadable };
}

/** The object literal the metadata is, also behind a `const`; `undefined` when it is something else. */
function metadataLiteral(expression: ts.Expression, checker: ts.TypeChecker, visiting: Set<ts.Node>): ts.ObjectLiteralExpression | undefined {
    const inner = skipOuterExpressions(expression);

    if (ts.isObjectLiteralExpression(inner)) return inner;

    const initializer = ts.isIdentifier(inner) ? constInitializer(checker.getSymbolAtLocation(inner), checker, visiting) : undefined;

    return initializer && metadataLiteral(initializer, checker, visiting);
}

/**
 * The expression `field` is set to, `undefined` when the metadata does not set it, and the first spread of the metadata
 * when that may set it from somewhere the scan does not follow.
 */
function fieldValue(metadata: ts.ObjectLiteralExpression, field: Field): ts.Expression | ts.SpreadAssignment | undefined {
    for (const property of metadata.properties) {
        if (ts.isPropertyAssignment(property) && propertyName(property.name) === field) return property.initializer;
        if (ts.isShorthandPropertyAssignment(property) && property.name.text === field) return property.name;
    }

    return metadata.properties.find(ts.isSpreadAssignment);
}

/**
 * The classes `expression` lists: a class, an array of them, a spread, a `const` that holds one, or the `X` of
 * `X.forRoot()`. What cannot be resolved goes to `onUnreadable`, which costs that entry only.
 */
function resolveClasses(expression: ts.Expression, checker: ts.TypeChecker, onUnreadable: (node: ts.Node) => void, visiting: Set<ts.Node>): ts.ClassDeclaration[] {
    const inner = skipOuterExpressions(expression);

    if (ts.isArrayLiteralExpression(inner)) {
        return inner.elements.flatMap((element) => resolveClasses(ts.isSpreadElement(element) ? element.expression : element, checker, onUnreadable, visiting));
    }

    if (ts.isIdentifier(inner) || ts.isPropertyAccessExpression(inner)) {
        // A shorthand property `{ declarations }` names the property, not the value it takes.
        const symbol =
            ts.isIdentifier(inner) && ts.isShorthandPropertyAssignment(inner.parent)
                ? checker.getShorthandAssignmentValueSymbol(inner.parent)
                : checker.getSymbolAtLocation(inner);

        return resolveSymbol(symbol, inner, checker, onUnreadable, visiting);
    }

    if (ts.isCallExpression(inner)) {
        const callee = skipOuterExpressions(inner.expression);
        // `X.forRoot()` and the like: a ModuleWithProviders stands for the module it is called on.
        const owner = ts.isPropertyAccessExpression(callee) ? classOf(checker.getSymbolAtLocation(callee.expression), checker) : undefined;

        if (owner) return [owner];
        if (isFromDeclarationFile(checker.getSymbolAtLocation(callee), checker)) return [];
    }

    onUnreadable(inner);
    return [];
}

function resolveSymbol(
    symbol: ts.Symbol | undefined,
    node: ts.Expression,
    checker: ts.TypeChecker,
    onUnreadable: (node: ts.Node) => void,
    visiting: Set<ts.Node>
): ts.ClassDeclaration[] {
    const classDecl = classOf(symbol, checker);

    if (classDecl) return [classDecl];
    if (isFromDeclarationFile(symbol, checker)) return [];

    const initializer = constInitializer(symbol, checker, visiting);

    if (initializer) return resolveClasses(initializer, checker, onUnreadable, visiting);

    // A constant met before in this field, listed twice or referring back to itself: its classes are read already.
    if (!isVisitedConst(symbol, checker, visiting)) onUnreadable(node);
    return [];
}

/** The class a symbol stands for, through imports. */
function classOf(symbol: ts.Symbol | undefined, checker: ts.TypeChecker): ts.ClassDeclaration | undefined {
    return resolveAlias(symbol, checker)?.declarations?.find(ts.isClassDeclaration);
}

/** Whether the symbol is declared in a `.d.ts`: a library's, which names no class of the app. */
function isFromDeclarationFile(symbol: ts.Symbol | undefined, checker: ts.TypeChecker): boolean {
    const declarations = resolveAlias(symbol, checker)?.declarations ?? [];

    return declarations.length > 0 && declarations.every((declaration) => declaration.getSourceFile().isDeclarationFile);
}

/** The initializer of the `const` the symbol stands for, the first time it is met in this read; `undefined` otherwise. */
function constInitializer(symbol: ts.Symbol | undefined, checker: ts.TypeChecker, visiting: Set<ts.Node>): ts.Expression | undefined {
    const declaration = constDeclaration(symbol, checker);

    if (!declaration?.initializer || visiting.has(declaration)) return undefined;

    visiting.add(declaration);
    return declaration.initializer;
}

function isVisitedConst(symbol: ts.Symbol | undefined, checker: ts.TypeChecker, visiting: Set<ts.Node>): boolean {
    const declaration = constDeclaration(symbol, checker);

    return declaration !== undefined && visiting.has(declaration);
}

function constDeclaration(symbol: ts.Symbol | undefined, checker: ts.TypeChecker): ts.VariableDeclaration | undefined {
    const declaration = resolveAlias(symbol, checker)?.valueDeclaration;

    return declaration && ts.isVariableDeclaration(declaration) && ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const ? declaration : undefined;
}

function resolveAlias(symbol: ts.Symbol | undefined, checker: ts.TypeChecker): ts.Symbol | undefined {
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

/**
 * Every class `classDecl` exports, following the modules of the app among them; each module is entered once, which ends
 * a cycle. The module itself is left out, should a cycle lead back to it.
 */
function exportedBy(classDecl: ts.ClassDeclaration, byClass: ReadonlyMap<ts.ClassDeclaration, ListedModule>): Set<ts.ClassDeclaration> {
    const exported = new Set<ts.ClassDeclaration>();
    const entered = new Set<ts.ClassDeclaration>([classDecl]);
    const pending = [...(byClass.get(classDecl)?.exports ?? [])];

    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
        exported.add(next);

        const module = byClass.get(next);

        if (module && !entered.has(next)) {
            entered.add(next);
            pending.push(...module.exports);
        }
    }

    exported.delete(classDecl);
    return exported;
}

function propertyName(name: ts.PropertyName): string | undefined {
    return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

function skipOuterExpressions(expression: ts.Expression): ts.Expression {
    return ts.isParenthesizedExpression(expression) ||
        ts.isAsExpression(expression) ||
        ts.isSatisfiesExpression(expression) ||
        ts.isNonNullExpression(expression) ||
        ts.isTypeAssertionExpression(expression)
        ? skipOuterExpressions(expression.expression)
        : expression;
}
