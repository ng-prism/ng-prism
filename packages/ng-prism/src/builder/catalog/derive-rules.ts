import type { CatalogComponent, CatalogInput, PrismCatalog } from '../../catalog/index.js';
import type { ApiDocTags } from '../../plugin/service.types.js';
import { modelChangeOutput } from '../../shared/model-outputs.js';

type CatalogWithoutRules = Omit<PrismCatalog, 'rules'>;

/** How many names a rule gives as examples, so that a large library does not turn a rule into a list of its API. */
const MAX_EXAMPLES = 5;

/**
 * The usage rules that follow from the data of a catalog: short instructions for an agent that writes templates with
 * the library, each naming the selectors, inputs and entry points it concerns. A rule is left out when its data does not
 * occur, so a library gets only the rules it needs, and the same catalog gives the same rules in the same order.
 *
 * It reads the catalog and builds new arrays: the catalog shares some of its arrays and objects with the scanned
 * manifest, which the styleguide reads too.
 */
export function deriveRules(catalog: CatalogWithoutRules): PrismCatalog['rules'] {
    // A part is a class of its own: it has its own selector, inputs and tags.
    const components = withParts(catalog.components);
    const texts: [id: string, text: string | undefined][] = [
        ['entry-points', entryPointsText(catalog)],
        ['standalone-imports', standaloneImportsText(components)],
        ['bind-booleans', bindBooleansText(components)],
        ['model-two-way', modelTwoWayText(components)],
        ['parts', partsText(components)],
        ['deprecated', deprecatedText(components, catalog)],
        ['experimental', experimentalText(components, catalog)]
    ];

    return texts.flatMap(([id, text]) => (text === undefined ? [] : [{ id, text, source: 'derived' as const }]));
}

/** `components`, each followed by its parts, at any depth. */
function withParts(components: readonly CatalogComponent[]): CatalogComponent[] {
    return components.flatMap((component) => [component, ...withParts(component.parts ?? [])]);
}

/**
 * A library whose classes all sit in secondary entry points: an import from the package itself finds none of them.
 * Without a primary entry point in the list, the catalog cannot show that the primary exports no showcased class, nor
 * what its import path is, so there is no rule.
 */
function entryPointsText({ entryPoints }: CatalogWithoutRules): string | undefined {
    const primary = entryPoints.find((entryPoint) => entryPoint.primary);
    const secondary = entryPoints.filter((entryPoint) => !entryPoint.primary);

    if (!primary || primary.exports.length > 0 || secondary.length === 0) return undefined;

    const examples = secondary
        .filter((entryPoint) => entryPoint.exports.length > 0)
        .map((entryPoint) => `${code(entryPoint.exports[0])} from ${code(entryPoint.importPath)}`);
    const example = examples.length > 0 ? ` For example, ${list(examples.slice(0, MAX_EXAMPLES))}.` : '';

    return `Import each class from the entry point named by its \`importPath\`, not from ${code(primary.importPath)} itself.${example}`;
}

function standaloneImportsText(components: readonly CatalogComponent[]): string | undefined {
    const standalone = components.filter((component) => component.standalone).map((component) => code(component.className));

    return standalone.length === 0
        ? undefined
        : `Standalone classes, ${suchAs(standalone)}, go into the \`imports\` of the component or NgModule that uses them, never into \`declarations\`.`;
}

/** An input that provably has no transform: `'other'` may be one, so the rule says nothing about it. */
function bindBooleansText(components: readonly CatalogComponent[]): string | undefined {
    const bindings = components.flatMap((component) =>
        component.inputs
            .filter((input) => input.type === 'boolean' && input.transform === undefined)
            .map((input) => ({ selector: component.selector, name: bindingName(input) }))
    );

    return bindings.length === 0
        ? undefined
        : `Bind a boolean input with a property binding such as ${code(`[${bindings[0].name}]="true"`)}: without a \`booleanAttribute\` transform, a bare attribute passes an empty string, not \`true\`. ` +
              `This applies to inputs ${suchAs(bindings.map(({ selector, name }) => code(`${selector} [${name}]`)))}.`;
}

function modelTwoWayText(components: readonly CatalogComponent[]): string | undefined {
    const models = components.flatMap((component) =>
        component.inputs.filter((input) => input.model).map((input) => ({ selector: component.selector, name: bindingName(input) }))
    );

    return models.length === 0
        ? undefined
        : `Bind a \`model()\` input two-way, as in ${code(`[(${models[0].name})]="value"`)}, or listen to its changes with ${code(`(${modelChangeOutput(models[0].name)})`)}. ` +
              `This applies to inputs ${suchAs(models.map(({ selector, name }) => code(`${selector} [(${name})]`)))}.`;
}

function partsText(components: readonly CatalogComponent[]): string | undefined {
    const parts = components.flatMap((parent) => (parent.parts ?? []).map((part) => `${code(part.selector)} inside ${code(parent.selector)}`));

    return parts.length === 0 ? undefined : `Some components are parts of another and are placed inside their parent element, ${suchAs(parts)}.`;
}

/**
 * Deprecated classes and inputs, named as an import or a template uses them: a component, then its inputs, then services
 * and pipes. A service or pipe carries the tag in `api.tags`, the rest in `docTags`, and the text names the places of the
 * names it gives.
 */
function deprecatedText(components: readonly CatalogComponent[], { services, pipes }: CatalogWithoutRules): string | undefined {
    const deprecated = [
        ...components.flatMap((component) => [
            ...(isDeprecated(component.status, component.docTags) ? [{ name: code(component.className), inApi: false }] : []),
            ...component.inputs
                .filter((input) => input.docTags?.deprecated !== undefined)
                .map((input) => ({ name: code(`${component.selector} [${bindingName(input)}]`), inApi: false }))
        ]),
        ...[...services, ...pipes].filter(({ status, api }) => isDeprecated(status, api.tags)).map(({ className }) => ({ name: code(className), inApi: true }))
    ].slice(0, MAX_EXAMPLES);

    if (deprecated.length === 0) return undefined;

    const where = [
        ...(deprecated.some(({ inApi }) => !inApi) ? [code('docTags.deprecated')] : []),
        ...(deprecated.some(({ inApi }) => inApi) ? [`${code('api.tags.deprecated')} on a service or pipe`] : [])
    ];

    return `Do not use deprecated API in new code, ${suchAs(deprecated.map(({ name }) => name))}. In the catalog, ${list(where)} may name the replacement.`;
}

function experimentalText(components: readonly CatalogComponent[], { services, pipes }: CatalogWithoutRules): string | undefined {
    const experimental = [
        ...components.filter((component) => component.docTags?.experimental).map((component) => code(component.className)),
        ...services.filter((service) => service.api.tags.experimental).map((service) => code(service.className)),
        ...pipes.filter((pipe) => pipe.api.tags.experimental).map((pipe) => code(pipe.className))
    ];

    return experimental.length === 0
        ? undefined
        : `Experimental classes, ${suchAs(experimental)}, may change in a minor release. Prefer a stable alternative, and point it out when you use one.`;
}

function isDeprecated(status: string | undefined, tags: ApiDocTags | undefined): boolean {
    return status === 'deprecated' || tags?.deprecated !== undefined;
}

/** The name a template binds an input by. */
function bindingName({ alias, name }: Pick<CatalogInput, 'alias' | 'name'>): string {
    return alias ?? name;
}

function code(text: string): string {
    return `\`${text}\``;
}

/** `such as a, b and c`: the first {@link MAX_EXAMPLES} of `examples`, which has at least one. */
function suchAs(examples: readonly string[]): string {
    return `such as ${list(examples.slice(0, MAX_EXAMPLES))}`;
}

/** `a`, `a and b`, `a, b and c`. */
function list(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
