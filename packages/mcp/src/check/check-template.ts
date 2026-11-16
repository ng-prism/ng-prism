import {
    type AST,
    ASTWithSource,
    LiteralPrimitive,
    type ParseSourceSpan,
    parseTemplate,
    type TmplAstBoundAttribute,
    TmplAstTemplate,
    type TmplAstTextAttribute
} from '@angular/compiler';
import type { CatalogInput } from '@ng-prism/core/catalog';
import type { CheckView } from './check-view.js';
import { type Finding, findingAt, type FindingRule } from './findings.js';
import { isDomProperty, type MatchedClass, type MatchedElement, matchElements } from './match-elements.js';

/** The URL the parser reports positions against; the findings carry line and column only. */
const TEMPLATE_URL = 'template.html';

/** How many values of a union a finding lists before it only counts the rest. */
const MAX_LISTED_VALUES = 20;

/** The binding of Signal Forms that ties an element to a field: `[formField]`, called `[field]` before. */
const FIELD_BINDINGS: ReadonlySet<string> = new Set(['formField', 'field']);

/**
 * The inputs that Angular's type checker binds to the field for a custom form control with `[formField]`, and counts
 * as set: `value` or `checked`, and the state of the field (`formControlInputFields` in `@angular/compiler`).
 */
const FIELD_INPUTS: readonly string[] = [
    'value',
    'checked',
    'errors',
    'dirty',
    'disabled',
    'disabledReasons',
    'hidden',
    'invalid',
    'name',
    'pending',
    'readonly',
    'touched',
    'max',
    'maxLength',
    'min',
    'minLength',
    'pattern',
    'required'
];

/** An input of a class that applies to an element. */
interface AppliedInput {
    match: MatchedClass;
    input: CatalogInput;
}

/**
 * Check an Angular template against the classes of the catalogs, sorted by position. It reports an error only where
 * the template and the catalog prove it, and a hint where something else, such as a directive of the app, may make
 * the template right. Elements no class applies to are not checked. A template Angular cannot parse gets one hint
 * with the parser's first message, and no other finding.
 */
export function checkTemplate(template: string, view: CheckView, _options: { imports?: string[] } = {}): Finding[] {
    const parsed = parseTemplate(template, TEMPLATE_URL);
    const error = parsed.errors?.[0];

    if (error) return [findingAt(error.span, 'parse-error', 'hint', `Angular cannot parse the template, so it was not checked: ${error.msg}`)];

    return matchElements(parsed.nodes, view.classes)
        .flatMap(checkElement)
        .sort((a, b) => a.line - b.line || a.column - b.column);
}

function checkElement(element: MatchedElement): Finding[] {
    const inputs = new Map<string, AppliedInput[]>();

    // Angular binds an input by its public name only: the member name of an aliased input is no input.
    for (const match of element.classes) {
        for (const input of match.checkClass.inputs) {
            const name = input.alias ?? input.name;

            inputs.set(name, [...(inputs.get(name) ?? []), { match, input }]);
        }
    }

    return [
        ...element.attributes.flatMap((attribute) => checkAttribute(attribute, inputs.get(attribute.name) ?? [], element)),
        ...element.bindings.flatMap((binding) => {
            const applied = inputs.get(binding.name);

            return applied ? checkBinding(binding, applied) : unknownInput(binding, element);
        }),
        ...missingRequired(element)
    ];
}

/**
 * A static attribute sets the inputs of its name to its value, a string. An input with a `transform` is left alone:
 * the transform decides what it accepts, `booleanAttribute` the empty string included.
 */
function checkAttribute(attribute: TmplAstTextAttribute, applied: AppliedInput[], element: MatchedElement): Finding[] {
    return applied.flatMap(({ match, input }) => {
        if (input.transform !== undefined) return [];
        if (input.type === 'boolean' && attribute.value === '') {
            return [
                inputFinding(
                    match,
                    attribute.sourceSpan,
                    'bare-boolean',
                    `${attribute.name} of ${match.checkClass.className} is a boolean input without booleanAttribute: as a bare attribute it gets the string "", not true.`,
                    booleanFix(attribute.name, element)
                )
            ];
        }
        return unknownValue(attribute.value, attribute.sourceSpan, match, input);
    });
}

/**
 * What to write for a bare boolean instead: a binding, or in the microsyntax of a structural directive an expression.
 * The microsyntax only gets one when the attribute is all of it: in `*libFor="let x of xs"` the key has no place for one.
 */
function booleanFix(name: string, element: MatchedElement): string | undefined {
    if (!element.structural) return `[${name}]="true"`;
    return element.attributes.length === 1 && element.bindings.length === 0 ? `*${name}="true"` : undefined;
}

/** Of a binding to an input, only a string literal is known before runtime. */
function checkBinding(binding: TmplAstBoundAttribute, applied: AppliedInput[]): Finding[] {
    const value = stringLiteral(binding.value);

    if (value === undefined) return [];
    return applied.flatMap(({ match, input }) => (input.transform === undefined ? unknownValue(value, binding.sourceSpan, match, input) : []));
}

function unknownValue(value: string, span: ParseSourceSpan, match: MatchedClass, input: CatalogInput): Finding[] {
    if (!Array.isArray(input.values) || input.values.includes(value)) return [];

    const listed = input.values.slice(0, MAX_LISTED_VALUES).map((allowed) => JSON.stringify(allowed));
    const more = input.values.length - listed.length;

    return [
        inputFinding(
            match,
            span,
            'unknown-value',
            `${JSON.stringify(value)} is no value of ${input.alias ?? input.name}, an input of ${match.checkClass.className}. Allowed: ${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
        )
    ];
}

/**
 * A binding that no class of the element has as an input, and that is no DOM property, may still be an input of a
 * directive the template's component imports from elsewhere: a hint, not an error.
 */
function unknownInput(binding: TmplAstBoundAttribute, element: MatchedElement): Finding[] {
    const { name } = binding;

    // Angular checks neither `[class]` nor `[style]` against the DOM, and a template has no DOM properties at all.
    if (name === 'class' || name === 'style') return [];
    if (!(element.node instanceof TmplAstTemplate) && isDomProperty(element.schemaTag, name)) return [];

    const classNames = element.classes.map(({ checkClass }) => checkClass.className);
    const aliased = element.classes.flatMap(({ checkClass }) =>
        checkClass.inputs
            .filter((input) => input.alias !== undefined && input.name === name)
            .map((input) => ` ${checkClass.className} binds its input ${name} by the alias ${input.alias}.`)
    );

    return [
        findingAt(
            binding.sourceSpan,
            'unknown-input',
            'hint',
            `${classNames.join(', ')} ${classNames.length === 1 ? 'has' : 'have'} no input ${name}, and <${element.tag}> has no such DOM property.${aliased.join('')} Only a hint: a directive the component imports from elsewhere may declare it. Pass the component's imports to check it.`
        )
    ];
}

/**
 * A required input that no attribute and no binding of the element sets, under the name Angular binds it by. With
 * `[formField]`, Angular sets the inputs of {@link FIELD_INPUTS} itself.
 */
function missingRequired(element: MatchedElement): Finding[] {
    const set = new Set([...element.attributes, ...element.bindings].map((attribute) => attribute.name));

    if (element.bindings.some((binding) => FIELD_BINDINGS.has(binding.name))) FIELD_INPUTS.forEach((name) => set.add(name));

    return element.classes.flatMap((match) =>
        match.checkClass.inputs
            .filter((input) => input.required === true && !set.has(input.alias ?? input.name))
            .map((input) =>
                inputFinding(
                    match,
                    element.node.startSourceSpan,
                    'missing-required',
                    `<${element.tag}> does not set ${input.alias ?? input.name}, a required input of ${match.checkClass.className}.`
                )
            )
    );
}

/**
 * A finding about an input of a class: an error when the template proves that the class applies, else a hint. Static
 * attributes alone may as well be those of HTML or of a directive of the app, which the component may import instead.
 */
function inputFinding(match: MatchedClass, span: ParseSourceSpan, rule: FindingRule, message: string, fix?: string): Finding {
    if (match.anchored) return findingAt(span, rule, 'error', message, fix);
    return findingAt(
        span,
        rule,
        'hint',
        `${message} Only a hint: ${match.checkClass.className} is matched by attributes only; pass the component's imports to be sure.`,
        fix
    );
}

function stringLiteral(value: AST): string | undefined {
    const ast = value instanceof ASTWithSource ? value.ast : value;

    return ast instanceof LiteralPrimitive && typeof ast.value === 'string' ? ast.value : undefined;
}
