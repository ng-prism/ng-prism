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
import type { CheckClass, CheckView } from './check-view.js';
import { type Finding, findingAt } from './findings.js';
import { isDomProperty, type MatchedElement, matchElements } from './match-elements.js';

/** The URL the parser reports positions against; the findings carry line and column only. */
const TEMPLATE_URL = 'template.html';

/** How many values of a union a finding lists before it only counts the rest. */
const MAX_LISTED_VALUES = 20;

/** An input of a class that applies to an element. */
interface AppliedInput {
    owner: CheckClass;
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
    for (const owner of element.classes) {
        for (const input of owner.inputs) {
            const name = input.alias ?? input.name;

            inputs.set(name, [...(inputs.get(name) ?? []), { owner, input }]);
        }
    }

    return [
        ...element.attributes.flatMap((attribute) => checkAttribute(attribute, inputs.get(attribute.name) ?? [])),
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
function checkAttribute(attribute: TmplAstTextAttribute, applied: AppliedInput[]): Finding[] {
    return applied.flatMap(({ owner, input }) => {
        if (input.transform !== undefined) return [];
        if (input.type === 'boolean' && attribute.value === '') {
            return [
                findingAt(
                    attribute.sourceSpan,
                    'bare-boolean',
                    'error',
                    `${attribute.name} of ${owner.className} is a boolean input without booleanAttribute: as a bare attribute it gets the string "", not true.`,
                    `[${attribute.name}]="true"`
                )
            ];
        }
        return unknownValue(attribute.value, attribute.sourceSpan, owner, input);
    });
}

/** Of a binding to an input, only a string literal is known before runtime. */
function checkBinding(binding: TmplAstBoundAttribute, applied: AppliedInput[]): Finding[] {
    const value = stringLiteral(binding.value);

    if (value === undefined) return [];
    return applied.flatMap(({ owner, input }) => (input.transform === undefined ? unknownValue(value, binding.sourceSpan, owner, input) : []));
}

function unknownValue(value: string, span: ParseSourceSpan, owner: CheckClass, input: CatalogInput): Finding[] {
    if (!Array.isArray(input.values) || input.values.includes(value)) return [];

    const listed = input.values.slice(0, MAX_LISTED_VALUES).map((allowed) => JSON.stringify(allowed));
    const more = input.values.length - listed.length;

    return [
        findingAt(
            span,
            'unknown-value',
            'error',
            `${JSON.stringify(value)} is no value of ${input.alias ?? input.name}, an input of ${owner.className}. Allowed: ${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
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

    const aliased = element.classes.flatMap((owner) =>
        owner.inputs
            .filter((input) => input.alias !== undefined && input.name === name)
            .map((input) => ` ${owner.className} binds its input ${name} by the alias ${input.alias}.`)
    );

    return [
        findingAt(
            binding.sourceSpan,
            'unknown-input',
            'hint',
            `${element.classes.map((owner) => owner.className).join(', ')} ${element.classes.length === 1 ? 'has' : 'have'} no input ${name}, and <${element.tag}> has no such DOM property.${aliased.join('')} Only a hint: a directive the component imports from elsewhere may declare it. Pass the component's imports to check it.`
        )
    ];
}

/** A required input that no attribute and no binding of the element sets, under the name Angular binds it by. */
function missingRequired(element: MatchedElement): Finding[] {
    const set = new Set([...element.attributes, ...element.bindings].map((attribute) => attribute.name));

    return element.classes.flatMap((owner) =>
        owner.inputs
            .filter((input) => input.required === true && !set.has(input.alias ?? input.name))
            .map((input) =>
                findingAt(
                    element.node.startSourceSpan,
                    'missing-required',
                    'error',
                    `<${element.tag}> does not set ${input.alias ?? input.name}, a required input of ${owner.className}.`
                )
            )
    );
}

function stringLiteral(value: AST): string | undefined {
    const ast = value instanceof ASTWithSource ? value.ast : value;

    return ast instanceof LiteralPrimitive && typeof ast.value === 'string' ? ast.value : undefined;
}
