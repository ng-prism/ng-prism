import ts from 'typescript';
import { findDecorator } from './ast-utils.js';
import { getPropertyNameText, INPUT_SIGNAL_TYPES, readDefinition } from './compiled-definition.js';

export interface HierarchyClass {
    classDecl: ts.ClassDeclaration;
    /**
     * Whether Angular takes inputs and outputs from it: the class itself, or a
     * base class with @Directive() or @Component(). Angular passes over an
     * undecorated base class, although its fields are still initialized.
     */
    definesMetadata: boolean;
}

export interface UnreadableBase {
    classDecl: ts.ClassDeclaration;
    /** Public names of the inputs it declares. */
    inputs: string[];
}

export interface ClassHierarchy {
    /** The class itself, then each base class with source, nearest first. */
    classes: HierarchyClass[];
    /**
     * Base classes that only exist as a declaration and declare inputs:
     * typically a .d.ts shipped by an npm package, or a `declare class`.
     * Without the initializer there is no `input()` call, required flag or
     * default left to read.
     */
    unreadable: UnreadableBase[];
}

/**
 * The class, then each base class it extends, nearest first, the ones that
 * only exist as a declaration included. A mixin (`extends withX(Base)`) ends
 * the chain: what the call returns has no class declaration to read members from.
 */
export function getClassChain(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): ts.ClassDeclaration[] {
    const chain: ts.ClassDeclaration[] = [];

    for (let current: ts.ClassDeclaration | undefined = classDecl; current && !chain.includes(current); current = getBaseClass(current, checker)) {
        chain.push(current);
    }

    return chain;
}

/** The classes of {@link getClassChain} that have source, and the declaration-only ones among them that declare inputs. */
export function getClassHierarchy(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): ClassHierarchy {
    const classes: HierarchyClass[] = [];
    const unreadable: UnreadableBase[] = [];

    for (const current of getClassChain(classDecl, checker)) {
        if (!isDeclarationOnly(current)) {
            classes.push({ classDecl: current, definesMetadata: current === classDecl || isAngularClass(current) });
            continue;
        }

        const inputs = getDeclaredInputs(current, checker);

        if (inputs.length > 0) unreadable.push({ classDecl: current, inputs });
    }

    return { classes, unreadable };
}

/**
 * Whether Angular may take inputs or outputs from a base class that the scan does not list: the chain ends at an
 * `extends` the scan cannot follow, a mixin (`extends withX(Base)`) or a base class that does not resolve; or a base
 * class that only exists as a declaration, such as the `.d.ts` of a package, declares inputs (the ones named by
 * {@link ClassHierarchy.unreadable}) or outputs, which only its `ɵdir` shows. A declaration-only base class with empty
 * maps, or without a definition at all, gives Angular nothing to inherit, and the scan nothing to miss.
 */
export function inheritsUnlistedBindings(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): boolean {
    const chain = getClassChain(classDecl, checker);
    const last = chain[chain.length - 1];

    if (last.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword) && !getBaseClass(last, checker)) return true;

    return chain.some((current) => isDeclarationOnly(current) && (getDeclaredInputs(current, checker).length > 0 || (readDefinition(current)?.outputs.length ?? 0) > 0));
}

function isAngularClass(classDecl: ts.ClassDeclaration): boolean {
    return !!(findDecorator(classDecl, 'Directive') ?? findDecorator(classDecl, 'Component'));
}

function getBaseClass(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): ts.ClassDeclaration | undefined {
    const clause = classDecl.heritageClauses?.find((c) => c.token === ts.SyntaxKind.ExtendsKeyword);
    let expression: ts.Expression | undefined = clause?.types[0]?.expression;

    while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression;

    if (!expression || !(ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression))) return undefined;

    let symbol = checker.getSymbolAtLocation(expression);

    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);

    return symbol?.declarations?.find(ts.isClassDeclaration);
}

/** A class in a .d.ts, a `declare class`, or one inside `declare module` or `declare namespace`. */
function isDeclarationOnly(classDecl: ts.ClassDeclaration): boolean {
    if (classDecl.getSourceFile().isDeclarationFile) return true;

    for (let node: ts.Node = classDecl; !ts.isSourceFile(node); node = node.parent) {
        if ((ts.isClassDeclaration(node) || ts.isModuleDeclaration(node)) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) {
            return true;
        }
    }

    return false;
}

/**
 * The input map the Angular compiler writes into `ɵdir`/`ɵcmp` is complete,
 * decorator inputs and aliases included. It writes one for every decorated
 * class, so a compiled class without it is one Angular does not inherit from.
 * A `declare class` written by hand has no map at all; there the properties
 * typed as signal inputs are all there is to go by.
 */
function getDeclaredInputs(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): string[] {
    const definition = readDefinition(classDecl);

    if (definition) return definition.inputs.map(({ publicName }) => publicName);

    if (classDecl.getSourceFile().isDeclarationFile) return [];

    return classDecl.members.flatMap((member) => {
        const name = ts.isPropertyDeclaration(member) ? getPropertyNameText(member.name) : undefined;

        // Through the checker, so an import type or an alias of InputSignal counts too.
        return name && INPUT_SIGNAL_TYPES.has(checker.getTypeAtLocation(member).symbol?.name ?? '') ? [name] : [];
    });
}
