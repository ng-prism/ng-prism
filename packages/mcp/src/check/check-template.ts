import {
    type AST,
    ASTWithSource,
    LiteralPrimitive,
    type ParseSourceSpan,
    parseTemplate,
    type TmplAstBoundAttribute,
    type TmplAstElement,
    TmplAstTemplate,
    type TmplAstTextAttribute
} from '@angular/compiler';
import type { CatalogInput } from '@ng-prism/core/catalog';
import { BUILTIN_INPUTS, builtinDirectivesOf } from './angular-builtins.js';
import type { CheckClass, CheckView } from './check-view.js';
import { type Finding, findingAt, type FindingRule } from './findings.js';
import { isDomProperty, type MatchedClass, type MatchedElement, matchElements, matchesSelector } from './match-elements.js';
import { type ResolvedImports, resolveImports } from './resolve-imports.js';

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

/**
 * The attributes of `FormsModule` and `ReactiveFormsModule` that need a value accessor on their element, with the names
 * a component imports their directive by: the directive itself, or its module.
 */
const FORMS_DIRECTIVES: ReadonlyMap<string, readonly string[]> = new Map([
    ['formControlName', ['ReactiveFormsModule', 'FormControlName']],
    ['formControl', ['ReactiveFormsModule', 'FormControlDirective']],
    ['ngModel', ['FormsModule', 'NgModel']]
]);

/**
 * The models a form directive binds to when no value accessor is there, the way Signal Forms bind a custom control:
 * Angular's `NgControl` takes a directive with a `value` or `checked` input and its `…Change` output as the control.
 */
const CONTROL_MODELS: readonly string[] = ['value', 'checked'];

/** What a template is checked with besides the catalogs. */
interface CheckContext {
    /** `imports` was given, resolvable or not. */
    given: boolean;
    imports: ResolvedImports;
    /** The matched elements by their node, to look up the classes of an element around another. */
    byNode: Map<TmplAstElement | TmplAstTemplate, MatchedElement>;
    /** The class names that several classes of the catalogs have: an import by such a name does not tell which one. */
    sharedClassNames: Set<string>;
}

/** A class that applies to an element, as far as the template and the imports tell. */
interface AppliedClass {
    match: MatchedClass;
    /** `imports` names the class. */
    imported: boolean;
    /**
     * Why the class may not apply, the reason a finding about it is only a hint; unset when the imports or the template
     * prove that it applies.
     */
    doubt?: string;
    /** That other classes define what the class matches, while the imports do not tell which one the element uses. */
    ambiguity?: string;
}

/** An input of a class that applies to an element. */
interface AppliedInput {
    applied: AppliedClass;
    input: CatalogInput;
}

/**
 * Check an Angular template against the classes of the catalogs, sorted by position. It reports an error only where
 * the template, the catalog and the component's `imports` prove it, and a hint where something else, such as a
 * directive of the app, may make the template right. Elements no class applies to are not checked. A template Angular
 * cannot parse gets one hint with the parser's first message, and no other finding.
 *
 * `imports` are the names in the `imports` of the template's component. When each of them is a class of the catalogs
 * or a building block of Angular, nothing else can bring a directive into the template, and a missing import or an
 * unknown input becomes an error.
 */
export function checkTemplate(template: string, view: CheckView, options: { imports?: string[] } = {}): Finding[] {
    const parsed = parseTemplate(template, TEMPLATE_URL);
    const error = parsed.errors?.[0];

    if (error) return [findingAt(error.span, 'parse-error', 'hint', `Angular cannot parse the template, so it was not checked: ${error.msg}`)];

    const elements = matchElements(parsed.nodes, view.classes);
    const context: CheckContext = {
        given: options.imports !== undefined,
        imports: resolveImports(options.imports, view),
        byNode: new Map(elements.map((element) => [element.node, element])),
        sharedClassNames: new Set(view.classes.map(({ className }) => className).filter((name, i, names) => names.indexOf(name) !== i))
    };
    const applied = elements.map((element) => ({ element, classes: appliedClasses(element, context) }));

    return [...applied.flatMap(({ element, classes }) => checkElement(element, classes, context)), ...missingImports(applied, context)].sort(
        (a, b) => a.line - b.line || a.column - b.column
    );
}

/**
 * The classes of an element that apply to it and are checked. With resolvable imports a class applies only when it is
 * imported or the template proves that it is used, so a class that matches through attributes alone and is not
 * imported is left out, as is one whose element the imports resolve to another class.
 *
 * The template proves a class when the element is its component's custom element, or a binding names its selector that
 * nothing else explains: neither a DOM property, nor another class of the element, nor a building block of Angular the
 * component may import. Classes that match through the same name are rivals when they are of different libraries, or
 * two components of one, which Angular never applies to one element together.
 */
function appliedClasses(element: MatchedElement, { given, imports, sharedClassNames }: CheckContext): AppliedClass[] {
    return element.classes.flatMap((match) => {
        const { checkClass } = match;
        const imported = imports.classes.has(checkClass.className);
        const anchored = isElementComponent(match) || match.byBindings.some((name) => !bindingExplained(name, match, element, imports));
        const rivals = element.classes.filter(
            (other) =>
                other !== match &&
                other.names.some((name) => match.names.includes(name)) &&
                (other.checkClass.library !== checkClass.library || (isElementComponent(match) && isElementComponent(other)))
        );
        const rivalImported = rivals.some((rival) => imports.classes.has(rival.checkClass.className));

        if (imports.resolvable && !imported && (!anchored || rivalImported)) return [];

        // Only resolvable imports that name this class and none of its rivals tell which one the element uses.
        const ambiguity =
            rivals.length > 0 && !(imports.resolvable && imported && !rivalImported)
                ? `several ${rivals.every((rival) => rival.checkClass.library === checkClass.library) ? 'components' : 'libraries'} define ${match.names.filter((name) => rivals.some((rival) => rival.names.includes(name))).join(', ')}`
                : undefined;
        let doubt: string | undefined;

        if (ambiguity) doubt = `${ambiguity}, and ${given ? 'the imports do not tell which one applies' : "only the component's imports can tell which one applies"}.`;
        else if (!anchored && imported && sharedClassNames.has(checkClass.className))
            doubt = `several catalogs have a class ${checkClass.className}, and the imports do not tell which one they name.`;
        else if (!anchored && !imported)
            doubt = `${checkClass.className} is matched by attributes only; ${given ? 'the imports do not name it' : "pass the component's imports to be sure"}.`;

        return [{ match, imported, ...(doubt !== undefined && { doubt }), ...(ambiguity !== undefined && { ambiguity }) }];
    });
}

/** The class is a component, and the element is its custom element. */
function isElementComponent({ checkClass, byElement }: MatchedClass): boolean {
    return checkClass.kind === 'component' && byElement;
}

/**
 * Whether something other than `match`'s class may declare the bound input `name`: another class whose selector
 * matches the element, one whose inputs the catalog may not list in full among them, or a building block of Angular.
 * With resolvable imports only those it imports can; otherwise any may.
 */
function bindingExplained(name: string, match: MatchedClass, element: MatchedElement, imports: ResolvedImports): boolean {
    const others = [...element.classes.filter((other) => other !== match).map(({ checkClass }) => checkClass), ...element.unwritten];

    if (others.some((other) => other.unreadable || other.inputsIncomplete || other.inputs.some((input) => (input.alias ?? input.name) === name))) return true;
    return imports.resolvable ? imports.claimedInputs.has(name) : BUILTIN_INPUTS.has(name);
}

/** Every class whose selector matches the element, also one that names nothing the author wrote for it. */
function matchingClasses(element: MatchedElement): CheckClass[] {
    return [...element.classes.map(({ checkClass }) => checkClass), ...element.unwritten];
}

function checkElement(element: MatchedElement, classes: AppliedClass[], context: CheckContext): Finding[] {
    if (classes.length === 0) return [];

    const inputs = new Map<string, AppliedInput[]>();

    // Angular binds an input by its public name only: the member name of an aliased input is no input.
    for (const applied of classes) {
        for (const input of applied.match.checkClass.inputs) {
            const name = input.alias ?? input.name;

            inputs.set(name, [...(inputs.get(name) ?? []), { applied, input }]);
        }
    }
    // An input of a class the imports leave out is no unknown input either: the class may still be meant.
    const known = new Set(matchingClasses(element).flatMap((checkClass) => checkClass.inputs.map((input) => input.alias ?? input.name)));

    return [
        ...element.attributes.flatMap((attribute) => checkAttribute(attribute, inputs.get(attribute.name) ?? [], element)),
        ...element.bindings.flatMap((binding) => {
            const applied = inputs.get(binding.name);

            if (applied) return checkBinding(binding, applied);
            return known.has(binding.name) ? [] : unknownInput(binding, element, classes, context);
        }),
        ...deprecatedInputs(element, inputs),
        ...missingRequired(element, classes),
        ...classStatus(element, classes),
        ...formsBinding(element, context),
        ...partOutsideParent(element, classes, context)
    ];
}

/**
 * A static attribute sets the inputs of its name to its value, a string. An input with a `transform` is left alone:
 * the transform decides what it accepts, `booleanAttribute` the empty string included.
 */
function checkAttribute(attribute: TmplAstTextAttribute, inputs: AppliedInput[], element: MatchedElement): Finding[] {
    return inputs.flatMap(({ applied, input }) => {
        if (input.transform !== undefined) return [];
        if (input.type === 'boolean' && attribute.value === '') {
            return [
                classFinding(
                    applied,
                    attribute.sourceSpan,
                    'bare-boolean',
                    'error',
                    `${attribute.name} of ${applied.match.checkClass.className} is a boolean input without booleanAttribute: as a bare attribute it gets the string "", not true.`,
                    booleanFix(attribute.name, element)
                )
            ];
        }
        return unknownValue(attribute.value, attribute.sourceSpan, applied, input);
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
function checkBinding(binding: TmplAstBoundAttribute, inputs: AppliedInput[]): Finding[] {
    const value = stringLiteral(binding.value);

    if (value === undefined) return [];
    return inputs.flatMap(({ applied, input }) => (input.transform === undefined ? unknownValue(value, binding.sourceSpan, applied, input) : []));
}

function unknownValue(value: string, span: ParseSourceSpan, applied: AppliedClass, input: CatalogInput): Finding[] {
    if (!Array.isArray(input.values) || input.values.includes(value)) return [];

    const listed = input.values.slice(0, MAX_LISTED_VALUES).map((allowed) => JSON.stringify(allowed));
    const more = input.values.length - listed.length;

    return [
        classFinding(
            applied,
            span,
            'unknown-value',
            'error',
            `${JSON.stringify(value)} is no value of ${input.alias ?? input.name}, an input of ${applied.match.checkClass.className}. Allowed: ${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
        )
    ];
}

/**
 * A binding that no class of the element has as an input, and that is no DOM property. With resolvable imports it is
 * an error, unless a building block of Angular in the imports declares it, or a class of the element may have inputs
 * the catalog does not list: from host directives, its decorator metadata or a setter. Otherwise a directive the
 * component imports from elsewhere may declare it: a hint.
 */
function unknownInput(binding: TmplAstBoundAttribute, element: MatchedElement, classes: AppliedClass[], { given, imports }: CheckContext): Finding[] {
    const { name } = binding;

    // Angular checks neither `[class]` nor `[style]` against the DOM, and a template has no DOM properties at all.
    if (name === 'class' || name === 'style') return [];
    if (!(element.node instanceof TmplAstTemplate) && isDomProperty(element.schemaTag, name)) return [];
    if (imports.resolvable && imports.claimedInputs.has(name)) return [];

    const classNames = classes.map(({ match }) => match.checkClass.className);
    const aliased = classes.flatMap(({ match: { checkClass } }) =>
        checkClass.inputs
            .filter((input) => input.alias !== undefined && input.name === name)
            .map((input) => ` ${checkClass.className} binds its input ${name} by the alias ${input.alias}.`)
    );
    const builtins = builtinDirectivesOf(name);
    const builtinNote = builtins.length
        ? ` ${builtins.map((builtin) => `${builtin.name} of ${builtin.from}`).join(' or ')} declares it${given ? ', and the imports do not name it' : ''}.`
        : '';
    const message = `${classNames.join(', ')} ${classNames.length === 1 ? 'has' : 'have'} no input ${name}, and <${element.tag}> has no such DOM property.${aliased.join('')}${builtinNote}`;
    const unreadable = matchingClasses(element).find((checkClass) => checkClass.unreadable);
    const incomplete = matchingClasses(element).find((checkClass) => checkClass.inputsIncomplete);

    if (imports.resolvable && !unreadable && !incomplete) return [findingAt(binding.sourceSpan, 'unknown-input', 'error', message)];

    let reason = "a directive the component imports from elsewhere may declare it. Pass the component's imports to check it.";

    if (given && !imports.resolvable) reason = `${imports.unresolved.join(', ')} in the imports may declare it.`;
    else if (incomplete) reason = `${incomplete.className} may declare inputs the catalog does not list, in its decorator metadata or on a setter.`;
    else if (unreadable) reason = `${unreadable.className} has metadata the scan cannot read, such as host directives, which may declare it.`;
    return [findingAt(binding.sourceSpan, 'unknown-input', 'hint', `${message} Only a hint: ${reason}`)];
}

/** A deprecated input that an attribute or a binding sets, with the text of its `@deprecated`. */
function deprecatedInputs(element: MatchedElement, inputs: Map<string, AppliedInput[]>): Finding[] {
    return [...element.attributes, ...element.bindings].flatMap((attribute) =>
        (inputs.get(attribute.name) ?? [])
            .filter(({ input }) => input.docTags?.deprecated !== undefined)
            .map(({ applied, input }) =>
                classFinding(
                    applied,
                    attribute.sourceSpan,
                    'deprecated',
                    'warning',
                    `${attribute.name}, an input of ${applied.match.checkClass.className}, is deprecated${deprecationText(input.docTags?.deprecated)}`
                )
            )
    );
}

/**
 * A required input that no attribute and no binding of the element sets, under the name Angular binds it by. With
 * `[formField]`, Angular sets the inputs of {@link FIELD_INPUTS} itself.
 */
function missingRequired(element: MatchedElement, classes: AppliedClass[]): Finding[] {
    const set = new Set([...element.attributes, ...element.bindings].map((attribute) => attribute.name));

    if (element.bindings.some((binding) => FIELD_BINDINGS.has(binding.name))) FIELD_INPUTS.forEach((name) => set.add(name));

    return classes.flatMap((applied) =>
        applied.match.checkClass.inputs
            .filter((input) => input.required === true && !set.has(input.alias ?? input.name))
            .map((input) =>
                classFinding(
                    applied,
                    element.node.startSourceSpan,
                    'missing-required',
                    'error',
                    `<${element.tag}> does not set ${input.alias ?? input.name}, a required input of ${applied.match.checkClass.className}.`
                )
            )
    );
}

/** A deprecated class, by `@deprecated` or by its status, and an experimental one. */
function classStatus(element: MatchedElement, classes: AppliedClass[]): Finding[] {
    return classes.flatMap((applied) => {
        const { className, docTags, status } = applied.match.checkClass;
        const span = element.node.startSourceSpan;

        return [
            ...(docTags?.deprecated !== undefined || status === 'deprecated'
                ? [classFinding(applied, span, 'deprecated', 'warning', `${className} is deprecated${deprecationText(docTags?.deprecated)}`)]
                : []),
            ...(docTags?.experimental
                ? [findingAt(span, 'experimental', 'hint', `${className} is experimental: its inputs and behaviour may still change in a minor release.`)]
                : [])
        ];
    });
}

function deprecationText(deprecated: string | true | undefined): string {
    return typeof deprecated === 'string' && deprecated.trim() !== '' ? `: ${deprecated.trim()}` : '.';
}

/**
 * `formControlName`, `[formControl]` or `ngModel` on a library component that provides no value accessor and no
 * `value` or `checked` model, nor does any other class of the catalogs on the element: the forms directive of the
 * attribute fails at runtime with "No value accessor". With resolvable imports it is an error when they name that
 * directive, and nothing when they do not: the attribute is inert then. Otherwise a directive of the app may provide a
 * value accessor: a hint.
 *
 * Left alone: an attribute a class of the element declares as an input of its own, `ngModel` next to `formControl` or
 * `formControlName` (NgModel's selector excludes them), an element with `ngDefaultControl`, which puts Angular's
 * default value accessor on it, a class that may declare a model the catalog does not list, in its decorator metadata
 * or on a setter, and a component that is not standalone.
 */
function formsBinding(element: MatchedElement, { given, imports }: CheckContext): Finding[] {
    if (element.node instanceof TmplAstTemplate) return [];

    const components = element.classes.filter(({ checkClass, byElement }) => checkClass.kind === 'component' && byElement);
    const attributes = [...element.attributes, ...element.bindings];
    const matching = matchingClasses(element);

    if (components.length === 0 || components.some(({ checkClass }) => !checkClass.standalone)) return [];
    if (matching.some((checkClass) => checkClass.valueAccessor || checkClass.inputsIncomplete || CONTROL_MODELS.some((name) => hasModel(checkClass, name)))) {
        return [];
    }
    if (attributes.some((attribute) => attribute.name === 'ngDefaultControl')) return [];

    const classNames = components.map(({ checkClass }) => checkClass.className).join(', ');
    const reactive = attributes.some((attribute) => attribute.name === 'formControl' || attribute.name === 'formControlName');

    return attributes
        .filter(({ name }) => FORMS_DIRECTIVES.has(name) && !(name === 'ngModel' && reactive))
        .filter(({ name }) => !matching.some((checkClass) => checkClass.inputs.some((input) => (input.alias ?? input.name) === name)))
        .filter(({ name }) => !imports.resolvable || (FORMS_DIRECTIVES.get(name) ?? []).some((directive) => imports.builtins.has(directive)))
        .map((attribute) => {
            const message = `<${element.tag}> gets ${attribute.name}, but ${classNames} provides no value accessor (NG_VALUE_ACCESSOR or ControlValueAccessor) and no value or checked model: Angular fails at runtime with "No value accessor".`;

            if (imports.resolvable) return findingAt(attribute.sourceSpan, 'forms-binding', 'error', message);
            return findingAt(
                attribute.sourceSpan,
                'forms-binding',
                'hint',
                `${message} Only a hint: ${given ? `${imports.unresolved.join(', ')} in the imports may provide one.` : "a directive the component imports from elsewhere may provide one. Pass the component's imports to check it."}`
            );
        });
}

/** Whether the class has an input `name` and an output `${name}Change` by their public names, as `model()` declares them. */
function hasModel(checkClass: CheckClass, name: string): boolean {
    return checkClass.inputs.some((input) => (input.alias ?? input.name) === name) && checkClass.outputs.includes(`${name}Change`);
}

/**
 * A part in an element that is neither its parent nor another part of the same parent. A part without an element
 * around it in the template is left alone: it may find its parent by injection, rendered inside the parent elsewhere.
 * So is one inside an explicit `<ng-template>`, which is rendered elsewhere, often in the parent itself: the panel of a
 * menu, a dialog or a popover stands beside its trigger, not in it.
 */
function partOutsideParent(element: MatchedElement, classes: AppliedClass[], { byNode }: CheckContext): Finding[] {
    if (element.ancestors.length === 0 || element.inExplicitTemplate) return [];

    return classes.flatMap(({ match: { checkClass } }) => {
        const { partOf, className } = checkClass;

        if (partOf === undefined) return [];
        if (
            element.ancestors.some((ancestor) => matchesSelector(ancestor, partOf) || byNode.get(ancestor)?.classes.some((other) => other.checkClass.partOf === partOf))
        ) {
            return [];
        }
        return [
            findingAt(
                element.node.startSourceSpan,
                'part-outside-parent',
                'hint',
                `<${element.tag}> is a part of ${partOf}, but none of the elements around it is. Only a hint: ${className} may find its parent by injection, when the template is rendered inside ${partOf}.`
            )
        ];
    });
}

/**
 * A class the template uses that its component does not import, once per class. An error only with resolvable imports
 * and a class the template proves; a hint where the imports may provide it or several libraries define the element.
 * A class that is not standalone cannot be imported by name and is left alone.
 */
function missingImports(elements: { element: MatchedElement; classes: AppliedClass[] }[], { given, imports }: CheckContext): Finding[] {
    if (!given) return [];

    const findings = new Map<CheckClass, Finding>();

    for (const { element, classes } of elements) {
        for (const applied of classes) {
            const { checkClass } = applied.match;

            if (applied.imported || !checkClass.standalone) continue;

            const fix = checkClass.importPath !== undefined ? `import { ${checkClass.className} } from '${checkClass.importPath}';` : undefined;
            const message = `<${element.tag}> uses ${checkClass.className}, which is not in the imports of the component.`;
            let reason: string | undefined;

            if (applied.ambiguity) reason = `${applied.ambiguity}; import the one the component means.`;
            else if (!imports.resolvable) reason = `${imports.unresolved.join(', ')} in the imports may provide it.`;

            const finding = reason
                ? findingAt(element.node.startSourceSpan, 'missing-import', 'hint', `${message} Only a hint: ${reason}`, fix)
                : findingAt(element.node.startSourceSpan, 'missing-import', 'error', message, fix);
            const found = findings.get(checkClass);

            if (!found || (found.severity !== 'error' && finding.severity === 'error')) findings.set(checkClass, finding);
        }
    }
    return [...findings.values()];
}

/**
 * A finding about a class or one of its inputs: `severity` when the imports or the template prove that the class
 * applies, else a hint with the doubt. Static attributes alone may as well be those of HTML or of a directive of the
 * app, and a selector that several classes define may be that of another one.
 */
function classFinding(applied: AppliedClass, span: ParseSourceSpan, rule: FindingRule, severity: Finding['severity'], message: string, fix?: string): Finding {
    if (applied.doubt === undefined) return findingAt(span, rule, severity, message, fix);
    return findingAt(span, rule, 'hint', `${message} Only a hint: ${applied.doubt}`, fix);
}

function stringLiteral(value: AST): string | undefined {
    const ast = value instanceof ASTWithSource ? value.ast : value;

    return ast instanceof LiteralPrimitive && typeof ast.value === 'string' ? ast.value : undefined;
}
