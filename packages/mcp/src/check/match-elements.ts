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
    /** The static attributes; of a template that a structural directive creates (`*libIf`), those of its microsyntax. */
    attributes: TmplAstTextAttribute[];
    /** The property and two-way bindings, the ones that can set an input; of such a template, those of its microsyntax. */
    bindings: TmplAstBoundAttribute[];
    /** In the order of the view. */
    classes: CheckClass[];
}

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

    return walker.nodes.flatMap((node) => {
        const isElement = node instanceof TmplAstElement;
        const schemaTag = isElement ? node.name : 'ng-template';
        const matched = new Set<CheckClass>();

        matcher.match(elementSelector(node), (part, checkClass) => {
            if (namesWritten(part, schemaTag)) matched.add(checkClass);
        });
        if (matched.size === 0) return [];
        return [
            {
                node,
                tag: localName(isElement ? node.name : (node.tagName ?? 'ng-template')),
                schemaTag,
                ...attributesAndBindings(node),
                classes: classes.filter((checkClass) => matched.has(checkClass))
            }
        ];
    });
}

/** Whether `name` is a DOM property of the element the schema knows as `schemaTag`. */
export function isDomProperty(schemaTag: string, name: string): boolean {
    const schema = (domSchema ??= new DomElementSchemaRegistry());

    return schema.hasProperty(schemaTag, schema.getMappedPropName(name), []);
}

/** Every element and `<ng-template>`, also in control flow blocks, but nothing inside `ngNonBindable`. */
class ElementWalker extends TmplAstRecursiveVisitor {
    readonly nodes: (TmplAstElement | TmplAstTemplate)[] = [];

    override visitElement(element: TmplAstElement): void {
        this.nodes.push(element);
        // Angular creates the children of an `ngNonBindable` element with bindings disabled: no directive applies there.
        if (!element.attributes.some((attribute) => attribute.name === 'ngNonBindable')) super.visitElement(element);
    }

    override visitTemplate(template: TmplAstTemplate): void {
        this.nodes.push(template);
        super.visitTemplate(template);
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
 * that is no DOM property of `tag` (`libInput`, but neither `type` nor `tabindex`). Classes do not count.
 */
function namesWritten(part: CssSelector, tag: string): boolean {
    if (part.element?.includes('-')) return true;
    return part.attrs.some((name, i) => i % 2 === 0 && !isDomProperty(tag, camelCase(name)));
}

/** `aria-label` → `ariaLabel`, the way Angular maps an attribute to a property. */
function camelCase(name: string): string {
    return name.replace(/-+([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}
