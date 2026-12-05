import type { CatalogComponent, CatalogInput, CatalogOutput, CatalogPipe, CatalogService, CatalogSetup, CatalogToken, PrismCatalog } from '../../catalog/index.js';
import type { ScannedPipe } from '../../plugin/pipe.types.js';
import type { ComponentApi, InputMeta, PrismManifest, ScannedComponent } from '../../plugin/plugin.types.js';
import type { ApiTypeDoc, ScannedService } from '../../plugin/service.types.js';
import { modelChangeOutput, wrapperForwardsModel } from '../../shared/model-outputs.js';
import { catalogDefault } from './catalog-default.js';
import { catalogExamples } from './catalog-examples.js';
import { deriveRules } from './derive-rules.js';
import { CATALOG_FORMAT_VERSION } from './format-version.js';
import { catalogTypeId, catalogTypeIds, remapTypeLinks } from './type-ids.js';

export interface BuildCatalogInput {
    /** The manifest the plugin hooks produced: its parts are nested on their parents already, see `nestParts`. */
    manifest: PrismManifest;
    library: PrismCatalog['library'];
    /** Every entry point of the library, whether or not a showcased class is exported from it. */
    entryPoints: { importPath: string; primary: boolean }[];
    guides: PrismCatalog['guides'];
    /** {@link PrismCatalog.styles}, already checked against the package. Left out of the catalog when empty. */
    styles?: string[];
    /** {@link PrismCatalog.setup}, already checked against the library's exports. Left out of the catalog when empty. */
    setup?: CatalogSetup[];
    /** {@link PrismCatalog.tokens}, already read from the package. Left out of the catalog when empty. */
    tokens?: CatalogToken[];
    generatorVersion: string;
    /**
     * `false` gives every class `examples: []`, for classes without a showcase, such as those of an app: the one
     * `Default` example each would get says no more than its selector. `true` when not given.
     */
    examples?: boolean;
}

/**
 * The catalog of a library: its scan, projected to what an agent that writes code against the library needs. It keeps
 * the showcased classes with their API, and one usage example per variant, and drops source paths, the styleguide's
 * own settings and plugin metadata, and adds the usage rules that follow from it. The same manifest gives the same
 * catalog.
 */
export function buildCatalog({ manifest, library, entryPoints, guides, styles, setup, tokens, generatorVersion, examples = true }: BuildCatalogInput): PrismCatalog {
    const types = new Map<string, ApiTypeDoc>();
    const components = manifest.components.map((component) => catalogComponent(component, types, examples));
    const services = (manifest.services ?? []).map((service) => catalogService(service, types));
    const pipes = (manifest.pipes ?? []).map((pipe) => catalogPipe(pipe, types));
    const classes = [...manifest.components.flatMap((component) => [component, ...(component.parts ?? [])]), ...(manifest.services ?? []), ...(manifest.pipes ?? [])];

    const header: Pick<PrismCatalog, 'formatVersion' | 'generator' | 'library' | 'entryPoints' | 'guides' | 'styles' | 'setup' | 'tokens'> = {
        formatVersion: CATALOG_FORMAT_VERSION,
        generator: { name: '@ng-prism/core', version: generatorVersion },
        library,
        entryPoints: entryPoints.map(({ importPath, primary }) => ({
            importPath,
            primary,
            exports: classes.filter((showcased) => showcased.importPath === importPath).map(({ className }) => className)
        })),
        guides,
        // A library that sets none of them keeps the catalog it always had: no key rather than an empty one.
        ...(styles !== undefined && styles.length > 0 && { styles }),
        ...(setup !== undefined && setup.length > 0 && { setup }),
        ...(tokens !== undefined && tokens.length > 0 && { tokens })
    };
    const body: Pick<PrismCatalog, 'components' | 'services' | 'pipes' | 'types'> = { components, services, pipes, types: [...types.values()] };

    // The rules come from the rest of the catalog, and stay between the guides and the classes, where the file lists them.
    return { ...header, rules: deriveRules({ ...header, ...body }), ...body };
}

/**
 * Add the types of one page to the catalog's, under their catalog ids and without a type that is there already, and
 * return which catalog id each of them has by the id the page knows it by: what the links on that page are moved with.
 */
function collectTypes(catalogTypes: Map<string, ApiTypeDoc>, pageTypes: readonly ApiTypeDoc[]): ReadonlyMap<string, string> {
    const ids = catalogTypeIds(pageTypes);

    for (const type of pageTypes) {
        const id = catalogTypeId(type);

        if (!catalogTypes.has(id)) catalogTypes.set(id, { ...remapTypeLinks(type, ids), id });
    }
    return ids;
}

function catalogComponent(component: ScannedComponent, types: Map<string, ApiTypeDoc>, withExamples: boolean): CatalogComponent {
    const { className, importPath, componentMeta, showcaseConfig, api } = component;
    const ids = collectTypes(types, api?.types ?? []);

    return withoutUndefined<CatalogComponent>({
        className,
        kind: componentMeta.isDirective ? 'directive' : 'component',
        selector: componentMeta.selector,
        exportAs: api?.exportAs,
        importPath,
        standalone: componentMeta.standalone,
        title: showcaseConfig.title,
        description: joinDescriptions(showcaseConfig.description, api?.description),
        status: showcaseConfig.status,
        category: showcaseConfig.category,
        tags: showcaseConfig.tags,
        docTags: api && remapTypeLinks(api.tags, ids),
        inputs: catalogInputs(component, ids),
        outputs: catalogOutputs(component, ids),
        methods: api && remapTypeLinks(api.methods, ids),
        contentSlots: api?.contentSlots,
        forms: api?.forms,
        inputsIncomplete: api?.inputsIncomplete,
        partOf: showcaseConfig.partOf,
        // A part renders in the variants of its parent, so its own examples would repeat them.
        parts: component.parts?.map((part) => catalogComponent(part, types, false)),
        examples: withExamples ? catalogExamples(component) : []
    });
}

/** The inputs the class declares, then those it exposes through its host directives under a public name none of them has. */
function catalogInputs({ inputs, api }: ScannedComponent, ids: ReadonlyMap<string, string>): CatalogInput[] {
    const declared = inputs.map((input) => catalogInput(input, api, ids));

    return [...declared, ...notDeclared(api?.hostDirectives?.inputs, declared).map(hostDirectiveInput)];
}

/** An input from a host directive as the scan read it, with its default written as for the class's own inputs. */
function hostDirectiveInput(input: CatalogInput): CatalogInput {
    const { name, alias, type, rawType, values, required, doc, transform, hostDirective } = input;

    return withoutUndefined<CatalogInput>({ name, alias, type, rawType, values, ...catalogDefault(input), required, doc, transform, hostDirective });
}

function catalogInput(input: InputMeta, api: ComponentApi | undefined, ids: ReadonlyMap<string, string>): CatalogInput {
    const { name, alias, type, rawType, values, required, doc, model, transform } = input;
    const typeRef = api?.inputTypes[name];
    const docTags = api?.memberTags[name];

    return withoutUndefined<CatalogInput>({
        name,
        alias,
        type,
        rawType,
        values,
        ...catalogDefault(input),
        required,
        doc,
        model,
        transform,
        typeRef: typeRef && remapTypeLinks(typeRef, ids),
        docTags: docTags && remapTypeLinks(docTags, ids)
    });
}

/**
 * The outputs the class declares, then the change output Angular adds for each `model()` input that none of them is,
 * then those it exposes through its host directives under a public name none of the others has.
 */
function catalogOutputs({ inputs, outputs, api }: ScannedComponent, ids: ReadonlyMap<string, string>): CatalogOutput[] {
    const declared = outputs.map(({ name, alias, doc }) => {
        const payload = api?.outputTypes[name];
        const docTags = api?.memberTags[name];

        return withoutUndefined<CatalogOutput>({
            name,
            alias,
            doc,
            payload: payload && remapTypeLinks(payload, ids),
            docTags: docTags && remapTypeLinks(docTags, ids)
        });
    });
    const modelChanges = inputs
        .filter((input) => input.model && wrapperForwardsModel(input, outputs))
        .map((input) => {
            const payload = api?.modelChanges.find((change) => change.input === input.name)?.type;

            return withoutUndefined<CatalogOutput>({
                name: modelChangeOutput(input.name),
                alias: input.alias === undefined ? undefined : modelChangeOutput(input.alias),
                payload: payload && remapTypeLinks(payload, ids),
                modelOf: input.name
            });
        });

    return [...declared, ...modelChanges, ...notDeclared(api?.hostDirectives?.outputs, [...declared, ...modelChanges])];
}

/** The entries of host directives whose public name the class's own entries do not take: those of the class win. */
function notDeclared<T extends { name: string; alias?: string }>(exposed: readonly T[] | undefined, own: readonly { name: string; alias?: string }[]): T[] {
    const taken = new Set(own.map(({ name, alias }) => alias ?? name));

    return (exposed ?? []).filter(({ name, alias }) => !taken.has(alias ?? name));
}

function catalogService(service: ScannedService, types: Map<string, ApiTypeDoc>): CatalogService {
    const { className, importPath, showcaseConfig, provision, api } = service;
    const ids = collectTypes(types, api.types);

    return withoutUndefined<CatalogService>({
        className,
        importPath,
        title: showcaseConfig.title,
        description: joinDescriptions(showcaseConfig.description, api.description),
        status: showcaseConfig.status,
        tags: showcaseConfig.tags,
        provision,
        api: { ...remapTypeLinks(api, ids), types: [] }
    });
}

function catalogPipe(pipe: ScannedPipe, types: Map<string, ApiTypeDoc>): CatalogPipe {
    const { className, importPath, showcaseConfig, pipeName, pure, api } = pipe;
    const ids = collectTypes(types, api.types);

    return withoutUndefined<CatalogPipe>({
        className,
        importPath,
        title: showcaseConfig.title,
        description: joinDescriptions(showcaseConfig.description, api.description),
        status: showcaseConfig.status,
        tags: showcaseConfig.tags,
        pipeName,
        pure,
        api: { ...remapTypeLinks(api, ids), types: [] }
    });
}

/** The showcase's description, then the class's JSDoc, as paragraphs. `undefined` when there is neither. */
function joinDescriptions(...texts: (string | undefined)[]): string | undefined {
    const written = texts.map((text) => text?.trim()).filter((text): text is string => !!text);

    return written.length > 0 ? written.join('\n\n') : undefined;
}

/** `object` without the keys that hold `undefined`: the catalog has no key for what the scan did not find. */
function withoutUndefined<T extends object>(object: T): T {
    return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T;
}
