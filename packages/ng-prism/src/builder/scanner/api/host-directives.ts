import ts from 'typescript';
import type { CatalogInput, CatalogOutput } from '../../../catalog/index.js';
import type { InputMeta } from '../../../plugin/plugin.types.js';
import { findDecorator, getDecoratorArgument, getJsDocComment, memberKey } from '../ast-utils.js';
import { getClassChain } from '../class-hierarchy.js';
import { type CompiledDefinition, INPUT_SIGNAL_TYPES, readDefinition } from '../compiled-definition.js';
import { extractInputs, extractOutputs, mapType } from '../input.extractor.js';

/** What the scan knows of an input of a host directive it cannot read: its name. */
const UNKNOWN_INPUT: InputFields = { type: 'unknown', required: false };

/** What a class exposes through its host directives, as {@link readHostDirectives} reads it. */
export interface HostDirectiveBindings {
    inputs: CatalogInput[];
    outputs: CatalogOutput[];
    /**
     * The class may expose more than `inputs` and `outputs` list: a `hostDirectives` the scan cannot read in place (a
     * spread, a constant, metadata that is no object literal), a host directive whose class it cannot find, or one from
     * a declaration file that has host directives of its own.
     */
    unreadable: boolean;
}

/** What a host directive's own declaration says of one of its inputs: everything of a catalog input but its names. */
type InputFields = Omit<CatalogInput, 'name' | 'alias' | 'hostDirective'>;

/** `'inner: outer'` of a host directive's `inputs` or `outputs`: the host directive's public name, and the one the host exposes it by. */
interface Binding {
    inner: string;
    outer: string;
}

/** One entry of `hostDirectives`: its class when the scan finds one, the name the catalog gives it, and what the host exposes of it. */
interface HostDirective {
    classDecl: ts.ClassDeclaration | undefined;
    name: string;
    inputs: Binding[];
    outputs: Binding[];
}

/** The inputs and outputs of a directive by their public names. */
interface DirectiveApi {
    inputs: Map<string, InputFields>;
    outputs: Map<string, Pick<CatalogOutput, 'doc'>>;
}

/**
 * The inputs and outputs a component or directive exposes through `hostDirectives`, as Angular applies them: those of
 * its `@Component` or `@Directive` and of every decorated base class, and those its host directives expose of their own
 * host directives in turn. Only the names in a host directive's `inputs` and `outputs` are exposed; `'b: c'` is the
 * host directive's `b` under the public name `c`, so `name: 'b'` and `alias: 'c'`. `hostDirective` names its class.
 *
 * Type, values, default, doc, transform and `required` come from the host directive's declaration, with source or in a
 * declaration file, where the compiler's maps in `ɵdir` say which member an input is. `defaultValue` is as the scan read
 * it: the catalog builder writes it as it does for the class's own inputs. A host directive whose class the scan cannot
 * find gives the name only, with `type: 'unknown'`, and sets `unreadable`. `model` is never set: the change event is an
 * output of its own, which the host exposes or not. Each public name is listed once, the first wins.
 */
export function readHostDirectives(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): HostDirectiveBindings {
    const bindings: HostDirectiveBindings = { inputs: [], outputs: [], unreadable: false };

    collect(classDecl, checker, bindings, new Set());

    return bindings;
}

/** Add what the host directives of `classDecl` expose, then, as Angular applies them too, what theirs expose. */
function collect(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker, bindings: HostDirectiveBindings, visited: Set<ts.ClassDeclaration>): void {
    const hosts: HostDirective[] = [];

    visited.add(classDecl);

    // Angular applies the host directives of every decorated base class, too.
    for (const current of getClassChain(classDecl, checker)) {
        const definition = readDefinition(current);

        // A compiled class lists its host directives as a type, which the scan does not follow.
        if (definition) {
            if (definition.hostDirectives) bindings.unreadable = true;
        } else {
            hosts.push(...readHostDirectiveList(current, checker, bindings));
        }
    }

    for (const host of hosts) expose(host, checker, bindings);

    for (const { classDecl: hostClass } of hosts) {
        if (hostClass && !visited.has(hostClass)) collect(hostClass, checker, bindings, visited);
    }
}

/** Add the inputs and outputs `host` exposes, under a public name no earlier entry has. */
function expose(host: HostDirective, checker: ts.TypeChecker, bindings: HostDirectiveBindings): void {
    if (!host.classDecl) bindings.unreadable = true;
    if (host.inputs.length === 0 && host.outputs.length === 0) return;

    const api = host.classDecl && readDirectiveApi(host.classDecl, checker);

    for (const { inner, outer } of host.inputs) {
        if (bindings.inputs.some(({ name, alias }) => (alias ?? name) === outer)) continue;

        bindings.inputs.push({ name: inner, ...(outer !== inner && { alias: outer }), ...(api?.inputs.get(inner) ?? UNKNOWN_INPUT), hostDirective: host.name });
    }

    for (const { inner, outer } of host.outputs) {
        if (bindings.outputs.some(({ name, alias }) => (alias ?? name) === outer)) continue;

        bindings.outputs.push({ name: inner, ...(outer !== inner && { alias: outer }), ...api?.outputs.get(inner), hostDirective: host.name });
    }
}

/** The `hostDirectives` of a class's `@Component` or `@Directive`, none for a class without either. */
function readHostDirectiveList(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker, bindings: HostDirectiveBindings): HostDirective[] {
    const decorator = findDecorator(classDecl, 'Component') ?? findDecorator(classDecl, 'Directive');
    const metadata = decorator && getDecoratorArgument(decorator);

    if (!metadata) return [];

    if (!ts.isObjectLiteralExpression(metadata)) {
        bindings.unreadable = true;
        return [];
    }

    return metadata.properties.flatMap((member) => {
        const key = memberKey(member);

        // A spread, or a key that is no literal, could be the `hostDirectives` themselves.
        if (key === null) bindings.unreadable = true;
        if (key !== 'hostDirectives') return [];

        if (!ts.isPropertyAssignment(member) || !ts.isArrayLiteralExpression(member.initializer)) {
            bindings.unreadable = true;
            return [];
        }

        return member.initializer.elements.flatMap((element) => {
            if (ts.isObjectLiteralExpression(element)) return readHostDirectiveConfig(element, checker, bindings);

            // A class alone exposes nothing, but brings host directives of its own. A spread or a constant may expose anything.
            const hostClass = ts.isSpreadElement(element) ? undefined : resolveClass(element, checker);

            if (!hostClass) {
                bindings.unreadable = true;
                return [];
            }

            return [{ classDecl: hostClass, name: hostClass.name?.text ?? nameOf(element), inputs: [], outputs: [] }];
        });
    });
}

/** `{ directive, inputs, outputs }`, with what the scan reads of it in place. */
function readHostDirectiveConfig(config: ts.ObjectLiteralExpression, checker: ts.TypeChecker, bindings: HostDirectiveBindings): HostDirective[] {
    // `{ ...base }` or a computed key could set any of the three.
    if (config.properties.some((property) => memberKey(property) === null)) bindings.unreadable = true;

    const directive = config.properties.find((property) => memberKey(property) === 'directive');
    const shorthand = directive && ts.isShorthandPropertyAssignment(directive) ? directive : undefined;
    const expression = directive && ts.isPropertyAssignment(directive) ? directive.initializer : shorthand?.name;

    if (!expression) {
        bindings.unreadable = true;
        return [];
    }

    // The name of `{ directive }` is the key as well, whose symbol is the property: the value is found apart.
    const classDecl = shorthand ? classOf(checker.getShorthandAssignmentValueSymbol(shorthand), checker) : resolveClass(expression, checker);

    return [
        {
            classDecl,
            name: classDecl?.name?.text ?? nameOf(expression),
            inputs: readBindings(config, 'inputs', bindings),
            outputs: readBindings(config, 'outputs', bindings)
        }
    ];
}

/** `['a', 'b: c']` as `{ inner, outer }`; each entry that is no string literal sets `unreadable`. */
function readBindings(config: ts.ObjectLiteralExpression, key: 'inputs' | 'outputs', bindings: HostDirectiveBindings): Binding[] {
    const member = config.properties.find((property) => memberKey(property) === key);

    if (!member) return [];

    if (!ts.isPropertyAssignment(member) || !ts.isArrayLiteralExpression(member.initializer)) {
        bindings.unreadable = true;
        return [];
    }

    return member.initializer.elements.flatMap((element) => {
        if (!ts.isStringLiteralLike(element)) {
            bindings.unreadable = true;
            return [];
        }

        const colon = element.text.indexOf(':');
        const inner = (colon === -1 ? element.text : element.text.slice(0, colon)).trim();
        const outer = colon === -1 ? inner : element.text.slice(colon + 1).trim();

        return inner === '' ? [] : [{ inner, outer: outer || inner }];
    });
}

/** The class a `directive` names, also through an import alias or `forwardRef(() => X)`. `undefined` when there is none to find. */
function resolveClass(expression: ts.Expression, checker: ts.TypeChecker): ts.ClassDeclaration | undefined {
    const target = unwrapForwardRef(expression);

    return ts.isIdentifier(target) || ts.isPropertyAccessExpression(target) ? classOf(checker.getSymbolAtLocation(target), checker) : undefined;
}

/** The class a symbol stands for, also through an import alias. */
function classOf(symbol: ts.Symbol | undefined, checker: ts.TypeChecker): ts.ClassDeclaration | undefined {
    const target = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

    return target?.declarations?.find(ts.isClassDeclaration);
}

/** `forwardRef(() => X)` is `X`, as Angular resolves it. */
function unwrapForwardRef(expression: ts.Expression): ts.Expression {
    const node = skipParentheses(expression);

    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'forwardRef') {
        const [factory] = node.arguments;

        if (factory && ts.isArrowFunction(factory) && !ts.isBlock(factory.body)) return skipParentheses(factory.body);
    }

    return node;
}

function skipParentheses(expression: ts.Expression): ts.Expression {
    let node = expression;

    while (ts.isParenthesizedExpression(node)) node = node.expression;

    return node;
}

/** The name a host directive the scan cannot find goes by: as written, without `forwardRef` and a namespace. */
function nameOf(expression: ts.Expression): string {
    const target = unwrapForwardRef(expression);

    if (ts.isIdentifier(target)) return target.text;
    if (ts.isPropertyAccessExpression(target)) return target.name.text;

    return target.getText();
}

/**
 * The inputs and outputs of a host directive by public name. A class with source has them read as the scan reads a
 * showcased class, through its base classes with source; a compiled class, and each compiled base class, names them in
 * the maps of its definition. The nearest class wins.
 */
function readDirectiveApi(classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): DirectiveApi {
    const api: DirectiveApi = { inputs: new Map(), outputs: new Map() };

    if (!readDefinition(classDecl)) {
        for (const input of extractInputs(classDecl, checker)) setOnce(api.inputs, input.alias ?? input.name, sourceInputFields(input));
        for (const { name, alias, doc } of extractOutputs(classDecl, checker)) setOnce(api.outputs, alias ?? name, doc ? { doc } : {});
    }

    for (const current of getClassChain(classDecl, checker)) {
        const definition = readDefinition(current);

        if (definition) readDefinitionMaps(definition, classDecl, checker, api);
    }

    return api;
}

/** What the scan read of an input with source, but its names and what a host directive does not pass on (`model`, `emptyValue`). */
function sourceInputFields({ type, rawType, values, defaultValue, defaultUnreadable, required, doc, transform }: InputMeta): InputFields {
    return {
        type,
        ...(rawType !== undefined && { rawType }),
        ...(values !== undefined && { values }),
        ...(defaultValue !== undefined && { defaultValue }),
        ...(defaultUnreadable && { defaultUnreadable }),
        required,
        ...(doc !== undefined && { doc }),
        ...(transform !== undefined && { transform })
    };
}

/** The inputs and outputs of a compiled class's definition, each with the type and doc of its member as `classDecl`, the host directive, sees it. */
function readDefinitionMaps(definition: CompiledDefinition, classDecl: ts.ClassDeclaration, checker: ts.TypeChecker, api: DirectiveApi): void {
    for (const { member, publicName, required } of definition.inputs) {
        if (member !== undefined) setOnce(api.inputs, publicName, declaredInputFields(member, required, classDecl, checker));
    }

    for (const { member, publicName } of definition.outputs) {
        const property = member === undefined ? undefined : checker.getPropertyOfType(checker.getTypeAtLocation(classDecl), member);
        const declaration = property?.valueDeclaration ?? property?.declarations?.[0];
        const doc = declaration && getJsDocComment(declaration, checker);

        if (member !== undefined) setOnce(api.outputs, publicName, doc ? { doc } : {});
    }
}

/**
 * An input of a compiled class: the member's type, the value type of an `InputSignal`, `InputSignalWithTransform` or
 * `ModelSignal`. A transform shows in a declaration file as `InputSignalWithTransform`, or for an `@Input()` as a
 * `static ngAcceptInputType_<member>`, and is `'other'` either way: which function it is, is gone.
 */
function declaredInputFields(member: string, required: boolean, classDecl: ts.ClassDeclaration, checker: ts.TypeChecker): InputFields {
    const property = checker.getPropertyOfType(checker.getTypeAtLocation(classDecl), member);

    if (!property) return { ...UNKNOWN_INPUT, required };

    const declared = checker.getTypeOfSymbolAtLocation(property, classDecl);
    const signal = declared.getSymbol()?.getName();
    const isSignal = signal !== undefined && INPUT_SIGNAL_TYPES.has(signal);
    const value = isSignal ? declared.getCallSignatures()[0]?.getReturnType() : declared;
    const mapped = value && mapType(value, checker);
    const widened = isSignal ? signal === 'InputSignalWithTransform' : hasStatic(classDecl, `ngAcceptInputType_${member}`, checker);
    const declaration = property.valueDeclaration ?? property.declarations?.[0];
    const doc = declaration && getJsDocComment(declaration, checker);

    return {
        type: mapped?.type ?? 'unknown',
        ...(mapped && { rawType: mapped.rawType }),
        ...(mapped?.values && { values: mapped.values }),
        required,
        ...(doc && { doc }),
        ...(widened && { transform: 'other' as const })
    };
}

/** Whether the class or a base class has a static member of that name. */
function hasStatic(classDecl: ts.ClassDeclaration, name: string, checker: ts.TypeChecker): boolean {
    const symbol = classDecl.name && checker.getSymbolAtLocation(classDecl.name);
    const constructorType = symbol && checker.getTypeOfSymbolAtLocation(symbol, classDecl);

    return !!constructorType && !!checker.getPropertyOfType(constructorType, name);
}

function setOnce<T>(map: Map<string, T>, key: string, value: T): void {
    if (!map.has(key)) map.set(key, value);
}
