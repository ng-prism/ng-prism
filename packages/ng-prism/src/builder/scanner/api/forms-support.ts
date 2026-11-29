import ts from 'typescript';
import type { ComponentApi } from '../../../plugin/plugin.types.js';
import { findDecorator, getDecoratorArgument, memberKey } from '../ast-utils.js';
import type { ClassHierarchy } from '../class-hierarchy.js';

const VALUE_ACCESSOR_TOKEN = 'NG_VALUE_ACCESSOR';
const VALUE_ACCESSOR_INTERFACE = 'ControlValueAccessor';
const NG_CONTROL = 'NgControl';
const SIGNAL_FORMS_INTERFACES = new Set(['FormValueControl', 'FormCheckboxControl']);

type Forms = NonNullable<ComponentApi['forms']>;

/**
 * How a component or directive takes part in forms, read from the class and the classes Angular inherits from:
 * an `NG_VALUE_ACCESSOR` provider or `implements ControlValueAccessor` make it a value accessor (`formControlName`,
 * `ngModel`), `implements FormValueControl` or `FormCheckboxControl` a signal forms control. Names are compared at the
 * identifier, as the scanner recognises decorators.
 *
 * What the scan cannot read is marked `unreadable`, so that a missing value accessor stays provable: `providers` that are
 * not an array of object literals with an identifier as `provide`, `hostDirectives`, metadata with a spread, a base
 * class that is a mixin or has no source, and any mention of `NgControl` in a class (the self-registering value
 * accessor), each of which may bring a value accessor along. `undefined` when none of the three holds.
 *
 * A token is recognised by its name: an `NG_VALUE_ACCESSOR` imported under another name, or behind an alias constant,
 * goes undetected.
 */
export function readFormsSupport(hierarchy: ClassHierarchy): ComponentApi['forms'] {
    const forms: Forms = {};

    for (const { classDecl } of hierarchy.classes) {
        for (const name of readImplemented(classDecl)) {
            if (name === VALUE_ACCESSOR_INTERFACE) forms.valueAccessor = true;
            if (SIGNAL_FORMS_INTERFACES.has(name)) forms.signalForms = true;
        }

        readMetadata(classDecl, forms);

        if (classDecl.members.some(referencesNgControl)) forms.unreadable = true;
    }

    // The chain stops at a base class without source, such as one from a package, and at a mixin call. Any such class
    // counts, one with empty maps too: its definition shows neither providers nor an implements clause.
    const last = hierarchy.classes.at(-1)?.classDecl;

    if (last?.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)) forms.unreadable = true;

    return Object.keys(forms).length > 0 ? forms : undefined;
}

/**
 * Whether the node names `NgControl`, as a type, in `inject(NgControl)` or as the member of a namespace import. A class
 * that injects it can register itself, `this.ngControl.valueAccessor = this`, with no `NG_VALUE_ACCESSOR` provider.
 */
function referencesNgControl(node: ts.Node): boolean {
    if (ts.isIdentifier(node)) return node.text === NG_CONTROL;

    return ts.forEachChild(node, referencesNgControl) ?? false;
}

/** The names in the `implements` clause, `FormValueControl<string>` and `forms.ControlValueAccessor` as `FormValueControl` and `ControlValueAccessor`. */
function readImplemented(classDecl: ts.ClassDeclaration): string[] {
    const clause = classDecl.heritageClauses?.find((c) => c.token === ts.SyntaxKind.ImplementsKeyword);

    return (clause?.types ?? []).flatMap(({ expression }) => {
        if (ts.isIdentifier(expression)) return [expression.text];

        return ts.isPropertyAccessExpression(expression) ? [expression.name.text] : [];
    });
}

/** The `providers` and `hostDirectives` of the `@Component` or `@Directive` of a class. */
function readMetadata(classDecl: ts.ClassDeclaration, forms: Forms): void {
    const decorator = findDecorator(classDecl, 'Component') ?? findDecorator(classDecl, 'Directive');
    const metadata = decorator && getDecoratorArgument(decorator);

    if (!metadata) return;

    if (!ts.isObjectLiteralExpression(metadata)) {
        forms.unreadable = true;
        return;
    }

    for (const member of metadata.properties) {
        const key = memberKey(member);

        // A spread, or a key that is no literal, could be the `providers` or `hostDirectives` themselves.
        if (key === null || key === 'hostDirectives') forms.unreadable = true;
        else if (key === 'providers') readProviders(member, forms);
    }
}

/** An array literal of object literals; anything else, a bare identifier included, may be or contain a provider of the token. */
function readProviders(member: ts.ObjectLiteralElementLike, forms: Forms): void {
    if (!ts.isPropertyAssignment(member) || !ts.isArrayLiteralExpression(member.initializer)) {
        forms.unreadable = true;
        return;
    }

    for (const provider of member.initializer.elements) {
        if (!ts.isObjectLiteralExpression(provider)) {
            forms.unreadable = true;
            continue;
        }

        const provide = provider.properties.find((property) => memberKey(property) === 'provide');
        const token = provide && ts.isPropertyAssignment(provide) ? provide.initializer : undefined;

        // `{ ...base }` or a computed key could set `provide` too, so the literal is read only when it holds none.
        if (provider.properties.some((property) => memberKey(property) === null) || !token) {
            forms.unreadable = true;
        } else if (isValueAccessorToken(token)) {
            forms.valueAccessor = true;
        } else if (!ts.isIdentifier(token)) {
            forms.unreadable = true;
        }
    }
}

/** `NG_VALUE_ACCESSOR`, also as the member of a namespace import. */
function isValueAccessorToken(token: ts.Expression): boolean {
    if (ts.isIdentifier(token)) return token.text === VALUE_ACCESSOR_TOKEN;

    return ts.isPropertyAccessExpression(token) && token.name.text === VALUE_ACCESSOR_TOKEN;
}
