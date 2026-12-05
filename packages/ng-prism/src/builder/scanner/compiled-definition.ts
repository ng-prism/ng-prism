import ts from 'typescript';

/**
 * The types Angular gives a signal input, which is all a declaration shows of one: a `declare class` written by hand, or
 * a member of a compiled class in a `.d.ts`. Each is a function that returns the input's value.
 */
export const INPUT_SIGNAL_TYPES = new Set(['InputSignal', 'InputSignalWithTransform', 'ModelSignal']);

/** The static fields the Angular compiler writes a class's directive definition into. */
const DEFINITION_FIELDS = new Set(['ɵdir', 'ɵcmp']);

/** An entry of the input or output map of a compiled class. */
export interface DeclaredBinding {
    /** The class member; `undefined` for a key the scan cannot read. */
    member: string | undefined;
    /** The name a template binds it by. */
    publicName: string;
}

/**
 * What the definition of a compiled class says, the `static ɵdir: ɵɵDirectiveDeclaration<…>` or
 * `static ɵcmp: ɵɵComponentDeclaration<…>` the Angular compiler writes into its `.d.ts`.
 */
export interface CompiledDefinition {
    /**
     * The input map, its fourth type argument. It is complete, decorator inputs and aliases included. An entry is
     * `{ alias, required }` since Angular 16, a plain public name before; a `null` alias means the member name.
     */
    inputs: (DeclaredBinding & { required: boolean })[];
    /** The output map, its fifth type argument: the member and its event name. */
    outputs: DeclaredBinding[];
    /** Whether it lists host directives: its ninth type argument is there and not `never`. */
    hostDirectives: boolean;
}

/**
 * The definition of a compiled class. The compiler writes one for every decorated class, so a compiled class without
 * it is one Angular does not inherit from, and a class with source has none.
 */
export function readDefinition(classDecl: ts.ClassDeclaration): CompiledDefinition | undefined {
    const field = classDecl.members.find(
        (member): member is ts.PropertyDeclaration => ts.isPropertyDeclaration(member) && DEFINITION_FIELDS.has(getPropertyNameText(member.name) ?? '')
    );

    if (!field) return undefined;

    const typeArguments = field.type && ts.isTypeReferenceNode(field.type) ? field.type.typeArguments : undefined;
    const [, , , inputMap, outputMap, , , , hostDirectives] = typeArguments ?? [];

    return {
        inputs: mapEntries(inputMap).flatMap(readInputEntry),
        outputs: mapEntries(outputMap).flatMap((entry) => {
            const member = getPropertyNameText(entry.name);
            const publicName = stringLiteralOf(entry.type) ?? member;

            return publicName === undefined ? [] : [{ member, publicName }];
        }),
        hostDirectives: hostDirectives !== undefined && hostDirectives.kind !== ts.SyntaxKind.NeverKeyword
    };
}

export function getPropertyNameText(name: ts.PropertyName | undefined): string | undefined {
    return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
}

function readInputEntry(entry: ts.PropertySignature): CompiledDefinition['inputs'] {
    const member = getPropertyNameText(entry.name);
    const fields = entry.type && ts.isTypeLiteralNode(entry.type) ? entry.type.members : undefined;
    const publicName = stringLiteralOf(fields ? fieldType(fields, 'alias') : entry.type) ?? member;
    const required = fieldType(fields, 'required');

    return publicName === undefined
        ? []
        : [{ member, publicName, required: !!required && ts.isLiteralTypeNode(required) && required.literal.kind === ts.SyntaxKind.TrueKeyword }];
}

function mapEntries(map: ts.TypeNode | undefined): ts.PropertySignature[] {
    return map && ts.isTypeLiteralNode(map) ? map.members.filter(ts.isPropertySignature) : [];
}

function fieldType(fields: ts.NodeArray<ts.TypeElement> | undefined, name: string): ts.TypeNode | undefined {
    const field = fields?.find((member) => getPropertyNameText(member.name) === name);

    return field && ts.isPropertySignature(field) ? field.type : undefined;
}

/** The text of a string literal type, `undefined` for any other type, `null` included. */
function stringLiteralOf(type: ts.TypeNode | undefined): string | undefined {
    return type && ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal) ? type.literal.text : undefined;
}
