import type { ComponentStatus, ShowcaseImport } from '../decorator/showcase.types.js';
import type { PipeApi } from '../plugin/pipe.types.js';
import type { ComponentApi, InputMeta } from '../plugin/plugin.types.js';
import type { ApiDocTags, ApiMethod, ApiTypeDoc, ApiTypeRef, ServiceApi, ServiceProvision } from '../plugin/service.types.js';

/**
 * The catalog of a library: a deterministic JSON description of its showcased components, services and pipes, which
 * the library publishes as `catalog.json` for AI coding agents. It carries no source paths and nothing that only the
 * styleguide uses (pseudo states, backgrounds, canvas layout, custom pages, plugin metadata).
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface PrismCatalog {
    /**
     * Raised when a change breaks a reader of the file. A reader that finds a higher version reads the fields it knows
     * and points to an update; a catalog without `formatVersion` is rejected.
     */
    formatVersion: 1;
    generator: { name: '@ng-prism/core'; version: string };
    library: { name: string; version?: string; description?: string };
    /**
     * Every entry point of the library, the primary one (the package's `.`) marked with `primary`. `exports` lists the
     * showcased classes it exports, empty when it exports none.
     */
    entryPoints: { importPath: string; primary: boolean; exports: string[] }[];
    /** Markdown guides next to the catalog. `file` is relative to `catalog.json`: `guides/<id>.md`. */
    guides: { id: string; title: string; file: string }[];
    /**
     * Global stylesheets of the library that an app loads for the components to look right, such as a font or a reset.
     * Paths inside the published package, relative to its root, with forward slashes, e.g. `assets/fonts-bundled.css`.
     * Not set when the library lists none.
     *
     * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
     */
    styles?: string[];
    /**
     * What an app has to provide at the top level for the components to work, such as an icon set, in the order it is
     * provided. Not set when the library lists none.
     *
     * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
     */
    setup?: CatalogSetup[];
    /**
     * The design tokens of the library: the CSS custom properties and the top-level SCSS variables of the files that
     * `catalog.tokens` names, so that an agent can point to `tokens.$mpg-spacing-small` or `var(--surface)` instead of a
     * hard `16px`. Not set when the library lists no token file, or its files have no token.
     *
     * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
     */
    tokens?: CatalogToken[];
    /** Usage rules that follow from the data, such as the entry point a class has to be imported from. */
    rules: { id: string; text: string; source: 'derived' }[];
    components: CatalogComponent[];
    services: CatalogService[];
    pipes: CatalogPipe[];
    /**
     * The exported types that the inputs, outputs, methods and signatures of the above reach. Every entry has the
     * catalog-wide id `${name}@${importPath}`, and every `ApiTypeRef.links` in the catalog (an input's `typeRef`, an
     * output's `payload`, the methods, and the types' own members) points into this list by that id.
     * `CatalogService.api.types` and `CatalogPipe.api.types` are empty: their types are listed here.
     */
    types: ApiTypeDoc[];
}

/**
 * A provider function an app calls among its top-level providers for the library's components to work, named as an
 * export of the library: `provideSguiIcons(completeIconsSet)` is
 * `{ provider: 'provideSguiIcons', from: '@acme/ui/icon', args: [{ name: 'completeIconsSet', from: '@acme/ui/icon-data' }] }`.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogSetup {
    /** A function the app calls among its providers, e.g. `provideSguiIcons`. */
    provider: string;
    /** The entry point that exports it. */
    from: string;
    /** Exports passed to it as arguments, in order. */
    args?: { name: string; from: string }[];
}

/**
 * What a design token is, by its name and value: `'other'` for what the others do not fit, such as an easing or a map.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */
export type CatalogTokenKind = 'color' | 'size' | 'font' | 'shadow' | 'other';

/**
 * A design token of the library: a CSS custom property or a top-level SCSS variable of a file that
 * `catalog.tokens` names.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogToken {
    /** `'--brand'` for a custom property, `'$mpg-spacing-small'` for an SCSS variable, as written in the file. */
    name: string;
    /** SCSS: the value Sass resolves, so that `$large: $small * 2` is `32px`. CSS: as written, with its whitespace collapsed. */
    value: string;
    kind: CatalogTokenKind;
    /** What to write to use it: `'var(--brand)'` for a custom property, `'tokens.$mpg-spacing-small'` for an SCSS variable. */
    usage: string;
    /** SCSS: the rule that loads its file, `"@use '@softgarden/sg-ui-lib/assets/tokens';"`, whose namespace `usage` goes by. */
    use?: string;
    /** CSS: where the custom property is set, `':root'`, `'.dark'` or `'@media (prefers-color-scheme: dark) :root'`. */
    selector?: string;
    /**
     * The comment right above the token, with no blank line between: SCSS, the `//` or `///` lines or the block comment
     * above the variable; CSS, the block comment above the custom property inside its rule.
     */
    description?: string;
    /** The file the token is in: a path inside the published package, relative to its root, with forward slashes. */
    file: string;
}

/**
 * A component or directive of the catalog.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogComponent {
    className: string;
    kind: 'component' | 'directive';
    selector: string;
    /**
     * The names a template reference takes the class by, `#menu="libMenu"`: its `exportAs`, with `'a, b'` as
     * `['a', 'b']`. Not set without one.
     *
     * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
     */
    exportAs?: string[];
    /** Import path of the entry point that exports the class. */
    importPath?: string;
    standalone: boolean;
    title: string;
    /** The description of the showcase, then the JSDoc of the class, separated by a blank line. */
    description?: string;
    status?: ComponentStatus;
    category?: string;
    tags?: string[];
    docTags?: ApiDocTags;
    /** The inputs the class declares, then those it exposes through `hostDirectives`, each with `hostDirective` set. */
    inputs: CatalogInput[];
    /**
     * The outputs the class declares, then the change outputs of its `model()` inputs, then those it exposes through
     * `hostDirectives`, each with `hostDirective` set.
     */
    outputs: CatalogOutput[];
    methods?: ApiMethod[];
    /** {@link ComponentApi.contentSlots}: the `select` of each `<ng-content>`, `'*'` for the default slot. */
    contentSlots?: string[];
    /** {@link ComponentApi.forms}: how the class takes part in forms, and whether the scan could tell. */
    forms?: ComponentApi['forms'];
    /**
     * {@link ComponentApi.inputsIncomplete}: the class may have inputs or outputs that `inputs` and `outputs` do not
     * list, e.g. from the decorator's `inputs` or `outputs` metadata, an `@Input()` on a setter, a base class without
     * source that declares some, or `hostDirectives` the scan cannot read in full.
     */
    inputsIncomplete?: true;
    /** The selector of the component or directive this one is a part of. */
    partOf?: string;
    parts?: CatalogComponent[];
    examples: CatalogExample[];
}

/**
 * An input of a catalog component: what the scan read of it, plus its type with links and its doc tags.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export type CatalogInput = Pick<
    InputMeta,
    'name' | 'alias' | 'type' | 'rawType' | 'values' | 'defaultValue' | 'defaultUnreadable' | 'required' | 'doc' | 'model' | 'transform'
> & {
    typeRef?: ApiTypeRef;
    docTags?: ApiDocTags;
    /**
     * The class of the host directive the input comes from, when the component exposes it through `hostDirectives`.
     * `name` is then the host directive's public name of the input and `alias` the one the component exposes it by,
     * `'b: c'` as `name: 'b'` and `alias: 'c'`. Such an input has no `typeRef`, `docTags` and `model`, and only `name`,
     * `type: 'unknown'` and `required: false` when the scan cannot find the host directive's class, or the input among
     * those it reads of the class, such as one from its decorator's `inputs` metadata.
     *
     * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
     */
    hostDirective?: string;
};

/**
 * An output of a catalog component. A `model()` input contributes one for the change event Angular adds, `modelOf`
 * naming the input.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogOutput {
    name: string;
    /** The public event name, when an `alias` makes it differ from `name`. */
    alias?: string;
    doc?: string;
    /** The type of the event's payload. */
    payload?: ApiTypeRef;
    docTags?: ApiDocTags;
    /** The member name of the `model()` input this output is the change event of. */
    modelOf?: string;
    /**
     * The class of the host directive the output comes from, when the component exposes it through `hostDirectives`,
     * as for {@link CatalogInput.hostDirective}. Such an output has no `payload` and `docTags`.
     *
     * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
     */
    hostDirective?: string;
}

/**
 * A usage example of a catalog component: the markup of a variant, with the classes it needs imported.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogExample {
    name: string;
    description?: string;
    template: string;
    imports: ShowcaseImport[];
}

/**
 * A service of the catalog.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogService {
    className: string;
    importPath?: string;
    title: string;
    description?: string;
    status?: ComponentStatus;
    tags?: string[];
    provision: ServiceProvision;
    /** `api.types` is empty here: the types are in {@link PrismCatalog.types}, and `ApiTypeRef.links` point there. */
    api: ServiceApi;
}

/**
 * A pipe of the catalog.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogPipe {
    className: string;
    importPath?: string;
    title: string;
    description?: string;
    status?: ComponentStatus;
    tags?: string[];
    /** The name used in templates, from `@Pipe({ name })`. */
    pipeName: string;
    pure?: boolean;
    /** `api.types` is empty here: the types are in {@link PrismCatalog.types}, and `ApiTypeRef.links` point there. */
    api: PipeApi;
}

/**
 * What only the copy of the catalog in the build cache carries: `catalog.local.json` next to `catalog.json`. The
 * published catalog has none of it.
 *
 * @experimental Experimental until 23.0.0: the shape may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogLocalInfo {
    /** Absolute path of the library's source root. */
    sourceRoot: string;
    /** ISO 8601 timestamp of the build that wrote the file. */
    generatedAt: string;
    /** The Nx or Angular project the catalog was built for. */
    project: string;
    /** The build target that wrote it. */
    target: string;
}
