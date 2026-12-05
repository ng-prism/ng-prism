import {
    BindingType,
    CssSelector,
    DomElementSchemaRegistry,
    SelectorMatcher,
    TmplAstBoundAttribute,
    TmplAstElement,
    type TmplAstNode,
    TmplAstRecursiveVisitor,
    TmplAstTemplate,
    TmplAstTextAttribute,
    tmplAstVisitAll
} from '@angular/compiler';
import type { CheckClass } from './check-view.js';

/** An element or `<ng-template>` of a template, with the catalog classes that apply to it. */
export interface MatchedElement {
    node: TmplAstElement | TmplAstTemplate;
    /** The element as the author wrote it; a template that `*libIf` creates is named after its element. */
    tag: string;
    /** The name the DOM schema knows the element by: `:svg:rect` for an SVG element, `ng-template` for a template. */
    schemaTag: string;
    /** A template that a structural directive creates (`*libIf`), whose attributes and bindings are its microsyntax. */
    structural: boolean;
    /** The static attributes; of a structural template, those of its microsyntax. */
    attributes: TmplAstTextAttribute[];
    /** The property and two-way bindings, the ones that can set an input; of a structural template, those of its microsyntax. */
    bindings: TmplAstBoundAttribute[];
    /** In the order of the view. */
    classes: MatchedClass[];
    /**
     * The elements the element is in, the nearest first, across control flow blocks and templates. Angular's own
     * elements (`ng-container`, `ng-template`, `ng-content`) are left out: they render no element of their own.
     */
    ancestors: TmplAstElement[];
    /**
     * The element is somewhere inside an explicit `<ng-template>`, which is rendered elsewhere than where it stands:
     * where the elements around it are no guide to where it ends up. Not so for the template that a `*` directive
     * creates, nor for the `<ng-template>` itself unless another one holds it.
     */
    inExplicitTemplate: boolean;
    /**
     * The classes whose selector matches the element but names nothing the author wrote for them (`input[type=email]`):
     * they apply only when the component imports them, which the check cannot rule out.
     */
    unwritten: CheckClass[];
}

/** A class whose selector matches an element, and what of the element the matched selector names. */
export interface MatchedClass {
    checkClass: CheckClass;
    /** The element is the custom element the matched selector names. */
    byElement: boolean;
    /**
     * The property and two-way bindings, interpolations included, that the matched selector names and no DOM property
     * explains; on a template, which has no DOM properties, every binding it names. Angular rejects such a binding
     * unless a directive declares it.
     */
    byBindings: string[];
    /** What the matched selector names of the element: its custom element, and attributes no DOM property explains as `[name]`. */
    names: string[];
}

/** Elements that Angular renders itself: no class has them as its custom element. */
const ANGULAR_ELEMENTS: ReadonlySet<string> = new Set(['ng-container', 'ng-template', 'ng-content']);

let domSchema: DomElementSchemaRegistry | undefined;

/**
 * Every element and `<ng-template>` of a template that a class of the view applies to, also those in control flow
 * blocks. A class applies when its selector matches the element the way Angular matches it, and the part that matched
 * names something the author wrote: a custom element, which has a `-` in its name, or an attribute that is no DOM
 * property of the element (`libInput`, but neither `type` nor `tabindex`). So `<input type="email">` does not count as
 * a use of a library directive for `input[type=email]`, which the component may well not import. A class whose
 * selector Angular's parser cannot read applies nowhere.
 */
export function matchElements(nodes: readonly TmplAstNode[], classes: readonly CheckClass[]): MatchedElement[] {
    const matcher = new SelectorMatcher<CheckClass>();
    const walker = new ElementWalker();

    for (const checkClass of classes) {
        const selectors = parseSelector(checkClass.selector);

        if (selectors) matcher.addSelectables(selectors, checkClass);
    }
    tmplAstVisitAll(walker, [...nodes]);

    return walker.nodes.flatMap(({ node, ancestors, inExplicitTemplate }) => {
        const isElement = node instanceof TmplAstElement;
        const schemaTag = isElement ? node.name : 'ng-template';
        const { attributes, bindings } = attributesAndBindings(node);
        // A template has no DOM properties: Angular rejects every binding on it that no directive declares.
        const proving = new Set(bindings.map(({ name }) => name).filter((name) => !isElement || !isDomProperty(schemaTag, name)));
        const matched = new Map<CheckClass, { byElement: boolean; byBindings: Set<string>; names: Set<string> }>();
        const unwritten = new Set<CheckClass>();

        matcher.match(elementSelector(node), (part, checkClass) => {
            if (!namesWritten(part, schemaTag)) {
                unwritten.add(checkClass);
                return;
            }

            const found = matched.get(checkClass) ?? { byElement: false, byBindings: new Set<string>(), names: new Set<string>() };

            if (isCustomElement(part.element)) {
                found.byElement = true;
                found.names.add(part.element);
            }
            part.attrs.forEach((name, i) => {
                if (i % 2 !== 0) return;
                if (proving.has(name)) found.byBindings.add(name);
                if (!isDomProperty(schemaTag, camelCase(name))) found.names.add(`[${name}]`);
            });
            matched.set(checkClass, found);
        });
        if (matched.size === 0) return [];
        return [
            {
                node,
                tag: localName(isElement ? node.name : (node.tagName ?? 'ng-template')),
                schemaTag,
                structural: isStructural(node),
                attributes,
                bindings,
                classes: classes.flatMap((checkClass) => {
                    const found = matched.get(checkClass);

                    return found ? [{ checkClass, byElement: found.byElement, byBindings: [...found.byBindings], names: [...found.names] }] : [];
                }),
                ancestors,
                inExplicitTemplate,
                unwritten: classes.filter((checkClass) => unwritten.has(checkClass) && !matched.has(checkClass))
            }
        ];
    });
}

/** Whether `selector`, a selector list included, matches the element the way Angular matches it. */
export function matchesSelector(element: TmplAstElement, selector: string): boolean {
    const selectors = parseSelector(selector);
    const matcher = new SelectorMatcher();

    if (!selectors) return false;
    matcher.addSelectables(selectors);
    return matcher.match(elementSelector(element), null);
}

/** Whether `name` is a DOM property of the element the schema knows as `schemaTag`. */
export function isDomProperty(schemaTag: string, name: string): boolean {
    const schema = (domSchema ??= new DomElementSchemaRegistry());

    return schema.hasProperty(schemaTag, schema.getMappedPropName(name), []);
}

/**
 * Every element and `<ng-template>` with the elements it is in, also in control flow blocks, and whether an explicit
 * `<ng-template>` holds it, but nothing inside `ngNonBindable`.
 */
class ElementWalker extends TmplAstRecursiveVisitor {
    readonly nodes: { node: TmplAstElement | TmplAstTemplate; ancestors: TmplAstElement[]; inExplicitTemplate: boolean }[] = [];
    /** The elements the walk is in, the outermost first. */
    private readonly open: TmplAstElement[] = [];
    /** How many explicit `<ng-template>`s the walk is in. */
    private explicitTemplates = 0;

    override visitElement(element: TmplAstElement): void {
        this.nodes.push({ node: element, ancestors: [...this.open].reverse(), inExplicitTemplate: this.explicitTemplates > 0 });
        // Angular creates the children of an `ngNonBindable` element with bindings disabled: no directive applies there.
        if (element.attributes.some((attribute) => attribute.name === 'ngNonBindable')) return;
        if (ANGULAR_ELEMENTS.has(element.name)) {
            super.visitElement(element);
            return;
        }
        this.open.push(element);
        super.visitElement(element);
        this.open.pop();
    }

    override visitTemplate(template: TmplAstTemplate): void {
        this.nodes.push({ node: template, ancestors: [...this.open].reverse(), inExplicitTemplate: this.explicitTemplates > 0 });
        // The template of a `*` directive is rendered where it stands, in the view of the element's own parent.
        const explicit = !isStructural(template);

        if (explicit) this.explicitTemplates++;
        super.visitTemplate(template);
        if (explicit) this.explicitTemplates--;
    }
}

function parseSelector(selector: string): CssSelector[] | undefined {
    if (typeof selector !== 'string' || selector.trim() === '') return undefined;
    try {
        return CssSelector.parse(selector);
    } catch {
        return undefined;
    }
}

function attributesAndBindings(node: TmplAstElement | TmplAstTemplate): Pick<MatchedElement, 'attributes' | 'bindings'> {
    // A structural template carries the attributes and bindings of its element too, for content projection.
    const all = isStructural(node) ? node.templateAttrs : [...node.attributes, ...node.inputs];

    return {
        attributes: all.filter((attribute) => attribute instanceof TmplAstTextAttribute),
        bindings: all.filter((attribute): attribute is TmplAstBoundAttribute => attribute instanceof TmplAstBoundAttribute && isInputBinding(attribute.type))
    };
}

function isStructural(node: TmplAstElement | TmplAstTemplate): node is TmplAstTemplate {
    return node instanceof TmplAstTemplate && node.tagName !== 'ng-template';
}

function isCustomElement(name: string | null): name is string {
    return name !== null && name.includes('-') && !ANGULAR_ELEMENTS.has(name);
}

// From here on a copy of packages/ng-prism/src/builder/scanner/composition/{template-elements,match-declarables}.ts.

/**
 * What a directive matcher sees of an element or an `<ng-template>`, built the way Angular builds it: tag, static
 * attributes and classes, bound inputs and outputs. A template that a structural directive creates (`*libIf`) is an
 * `ng-template` with the attributes of its microsyntax.
 */
function elementSelector(node: TmplAstElement | TmplAstTemplate): CssSelector {
    const selector = new CssSelector();
    const isElement = node instanceof TmplAstElement;

    selector.setElement(isElement ? localName(node.name) : 'ng-template');
    if (!isElement && node.tagName !== 'ng-template') {
        for (const attribute of node.templateAttrs) selector.addAttribute(attribute.name, '');
        return selector;
    }

    for (const attribute of node.attributes) {
        selector.addAttribute(attribute.name, attribute.value);
        if (attribute.name.toLowerCase() === 'class') {
            for (const className of attribute.value.trim().split(/\s+/)) {
                if (className) selector.addClassName(className);
            }
        }
    }
    for (const bound of node.inputs) {
        if (isInputBinding(bound.type)) selector.addAttribute(bound.name, '');
    }
    for (const output of node.outputs) {
        selector.addAttribute(output.name, '');
    }
    return selector;
}

/** `[name]` and `[(name)]`; attribute, class, style and animation bindings set no input. */
function isInputBinding(type: BindingType): boolean {
    return type === BindingType.Property || type === BindingType.TwoWay;
}

/** The parser names an element in a namespace `:svg:rect`; selectors match the local name. */
function localName(name: string): string {
    return name.replace(/^:[^:]+:/, '');
}

/**
 * Whether the part of a selector that matched names something the author wrote: a custom element, or an attribute
 * that is no DOM property of `tag` (`libInput`, but neither `type` nor `tabindex`). Classes do not count. Unlike in
 * core, `ng-template` and `ng-container` are no custom elements: a selector of one of them alone would match every
 * `*ngIf`.
 */
function namesWritten(part: CssSelector, tag: string): boolean {
    if (isCustomElement(part.element)) return true;
    return part.attrs.some((name, i) => i % 2 === 0 && !isDomProperty(tag, camelCase(name)));
}

/** `aria-label` → `ariaLabel`, the way Angular maps an attribute to a property. */
function camelCase(name: string): string {
    return name.replace(/-+([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}
