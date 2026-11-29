# Catalog Format

> **Experimental until 23.0.0: the format may change in a 22.x minor release.** This covers `PrismCatalog`, every `Catalog*` type and `catalog.local.json`. A reader checks [`formatVersion`](#formatversion) before it reads anything else.

The shape of the catalog that the [`catalog`](api/builders.md#catalog) builder writes for a library (since 22.10.0). What the catalog is for, how a library publishes it and how an app reads it is under [Agent Catalog](guide/agent-catalog.md).

The types are exported from `@ng-prism/core/catalog`, an entry point without values. A reader imports them with `import type` and needs nothing of `@ng-prism/core` at runtime:

```typescript
import type { PrismCatalog } from '@ng-prism/core/catalog';
```

## Files

```
<package folder>/ng-prism/
  catalog.json        ← PrismCatalog
  guides/
    <id>.md           ← one per entry of PrismCatalog.guides
```

The copy in the build cache, `<cacheDir>/<prismProject>/`, holds the same files and [`catalog.local.json`](#cataloglocalinfo) next to them.

`catalog.json` is JSON with an indent of two spaces and a final newline, and the same library gives the same file on every machine with the same version of ng-prism: it holds no source path and no timestamp, and a date is written in its source form.

## `PrismCatalog`

The whole catalog of one library.

```typescript
interface PrismCatalog {
    formatVersion: 1;
    generator: { name: '@ng-prism/core'; version: string };
    library: { name: string; version?: string; description?: string };
    entryPoints: { importPath: string; primary: boolean; exports: string[] }[];
    guides: { id: string; title: string; file: string }[];
    styles?: string[];
    setup?: CatalogSetup[];
    tokens?: CatalogToken[];
    rules: { id: string; text: string; source: 'derived' }[];
    components: CatalogComponent[];
    services: CatalogService[];
    pipes: CatalogPipe[];
    types: ApiTypeDoc[];
}
```

| Field           | Description                                                                                                                                                                                                                                                                                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `formatVersion` | The version of the format, see [below](#formatversion)                                                                                                                                                                                                                                                                                                                                   |
| `generator`     | The package that wrote the file, and its version                                                                                                                                                                                                                                                                                                                                         |
| `library`       | `name`, `version` and `description` from the `package.json` at the library's root. Without one, `name` is the builder's [`libraryImportPath`](api/builders.md#libraryimportpath)                                                                                                                                                                                                         |
| `entryPoints`   | Every entry point of the library. `primary` marks the package's own entry point, whose `importPath` is the builder's `libraryImportPath`, and `exports` lists the showcased classes the entry point exports: components, directives, parts, services and pipes. It is `[]` for an entry point that exports none                                                                          |
| `guides`        | The guides of [`catalog.guides`](api/ng-prism-config.md#catalog). `id` is the file name without `.md`, `title` the first `#` heading or the `id` without one, `file` the path relative to `catalog.json`, `guides/<id>.md`                                                                                                                                                               |
| `styles`        | The global stylesheets of the library that an app loads for the components to look right, from [`catalog.styles`](api/ng-prism-config.md#catalog): paths inside the published package, relative to its root, with forward slashes, such as `assets/fonts-bundled.css`. Only those that are in the package folder when the catalog is written. Missing when there are none, since 22.10.0 |
| `setup`         | What an app has to provide at the top level for the components to work, from [`catalog.setup`](api/ng-prism-config.md#catalog), see [`CatalogSetup`](#catalogsetup). Missing when the library lists none, since 22.10.0                                                                                                                                                                  |
| `tokens`        | The design tokens of the library, from [`catalog.tokens`](api/ng-prism-config.md#catalog), see [`CatalogToken`](#catalogtoken). Missing when the library lists no token file, or its files have no token, since 22.10.0                                                                                                                                                                  |
| `rules`         | The usage rules that follow from the data, see [Derived rules](guide/agent-catalog.md#derived-rules). `source` is always `'derived'`                                                                                                                                                                                                                                                     |
| `components`    | Every showcased component and directive, see [`CatalogComponent`](#catalogcomponent). A part is not in the list: it sits in the `parts` of its parent                                                                                                                                                                                                                                    |
| `services`      | Every showcased service, see [`CatalogService`](#catalogservice)                                                                                                                                                                                                                                                                                                                         |
| `pipes`         | Every showcased pipe, see [`CatalogPipe`](#catalogpipe)                                                                                                                                                                                                                                                                                                                                  |
| `types`         | The exported types that the inputs, outputs, methods and signatures above reach, see [`ApiTypeDoc`](api/types.md#apitypedoc). Each `id` is `${name}@${importPath}`, unique in the catalog, and every `links` entry of an [`ApiTypeRef`](api/types.md#apityperef) in the file names one of them                                                                                           |

Only a class with `@Showcase` is a component, directive, service or pipe of the catalog. Other classes appear as types at most.

Left out, because only the styleguide or the build uses it: source paths (`filePath`, `baseClasses`, the `origin` of a composition), `pseudo`, `states`, `bg`, `canvasLayout`, `renderPage`, component pages, and the `meta` of a showcase and of a plugin.

### `formatVersion`

**Type** `1`

Raised when a change breaks a reader of the file. A reader that finds a higher version reads the fields it knows and points to an update of itself. A file without a `formatVersion` is no catalog and is rejected. `@ng-prism/mcp` does both, with a warning in [`list_libraries`](guide/agent-catalog.md#tools).

A new optional field does not raise it, such as `exportAs` or the `hostDirective` of an input and an output: a reader that does not know the field reads the file as before.

## `CatalogComponent`

A component or directive.

```typescript
interface CatalogComponent {
    className: string;
    kind: 'component' | 'directive';
    selector: string;
    exportAs?: string[];
    importPath?: string;
    standalone: boolean;
    title: string;
    description?: string;
    status?: ComponentStatus;
    category?: string;
    tags?: string[];
    docTags?: ApiDocTags;
    inputs: CatalogInput[];
    outputs: CatalogOutput[];
    methods?: ApiMethod[];
    contentSlots?: string[];
    forms?: { valueAccessor?: true; signalForms?: true; unreadable?: true };
    inputsIncomplete?: true;
    partOf?: string;
    parts?: CatalogComponent[];
    examples: CatalogExample[];
}
```

| Field                        | Description                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `className`                  | The class name                                                                                                                                                                                                                       |
| `kind`                       | `'directive'` for a class with `@Directive`, else `'component'`                                                                                                                                                                      |
| `selector`                   | As `@Component` or `@Directive` declares it, a selector list included                                                                                                                                                                |
| `exportAs`                   | The names a template reference takes the class by, as in `#trigger="libMenuTrigger"`: its `exportAs`, `'a, b'` as `['a', 'b']`. Missing without one                                                                                  |
| `importPath`                 | The entry point that exports the class. Missing when the scan could not place it                                                                                                                                                     |
| `standalone`                 | Whether the class is standalone                                                                                                                                                                                                      |
| `title`                      | The `title` of the showcase                                                                                                                                                                                                          |
| `description`                | The `description` of the showcase, then the JSDoc of the class, separated by a blank line                                                                                                                                            |
| `status`, `category`, `tags` | From the showcase, see [`status`](api/showcase-config.md#status)                                                                                                                                                                     |
| `docTags`                    | The tags of the class's doc block, `experimental` included, see [`ApiDocTags`](api/types.md#apidoctags)                                                                                                                              |
| `inputs`                     | One [`CatalogInput`](#cataloginput) per input, base classes with source included, then one per input the class exposes through [host directives](#inputs-and-outputs-from-host-directives)                                           |
| `outputs`                    | One [`CatalogOutput`](#catalogoutput) per declared output, then one per `model()` input for the change event Angular adds, then one per output the class exposes through [host directives](#inputs-and-outputs-from-host-directives) |
| `methods`                    | The public methods with a doc block, see [`ComponentApi`](api/types.md#componentapi)                                                                                                                                                 |
| `contentSlots`               | The `select` of each `<ng-content>`, `'*'` for the default slot. `[]` for a component that projects nothing                                                                                                                          |
| `forms`                      | How the class takes part in forms, see [`ComponentApi.forms`](api/types.md#componentapi)                                                                                                                                             |
| `inputsIncomplete`           | The class may have inputs or outputs that `inputs` and `outputs` do not list, see [`ComponentApi.inputsIncomplete`](api/types.md#componentapi)                                                                                       |
| `partOf`                     | On a [part](guide/parts.md): the selector of its parent                                                                                                                                                                              |
| `parts`                      | The parts of the class, each a `CatalogComponent` of its own                                                                                                                                                                         |
| `examples`                   | One [`CatalogExample`](#catalogexample) per variant, one named `Default` for a showcase without variants, and none for a part, whose use shows in the examples of its parent                                                         |

`docTags`, `methods`, `contentSlots`, `forms`, `inputsIncomplete`, `exportAs`, the inputs and outputs from host directives and the `typeRef`, `payload` and `docTags` of the inputs and outputs come from the API of the class, and are all missing when the scan could not read it. `methods` is set, `[]` included, exactly when the API was read, so a reader that finds no `methods` cannot rule out an input, an output or a value accessor the catalog does not list.

## `CatalogInput`

An input: what the scan read of it, its type with links and its doc tags.

```typescript
type CatalogInput = Pick<
    InputMeta,
    'name' | 'alias' | 'type' | 'rawType' | 'values' | 'defaultValue' | 'defaultUnreadable' | 'required' | 'doc' | 'model' | 'transform'
> & {
    typeRef?: ApiTypeRef;
    docTags?: ApiDocTags;
    hostDirective?: string;
};
```

The fields of [`InputMeta`](api/types.md#inputmeta) keep their meaning, with one difference: a `defaultValue` that holds a `new Date(…)` is the string of that expression, with the arguments as the source writes them (`"new Date(2026, 3, 28)"`), so that it names no instant of a time zone. A default with any other `Date` is left out and marked `defaultUnreadable`.

| Field           | Description                                                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `typeRef`       | The type as written, with `links` into `PrismCatalog.types`, from [`ComponentApi.inputTypes`](api/types.md#componentapi)                                   |
| `docTags`       | The tags of the input's doc block, such as `deprecated`, `since` and `experimental`, from [`ComponentApi.memberTags`](api/types.md#componentapi)           |
| `hostDirective` | The class of the host directive the input comes from, see [below](#inputs-and-outputs-from-host-directives). Missing on an input the class declares itself |

A template binds the input by `alias` when there is one, else by `name`.

### Inputs and outputs from host directives

A component or directive also has the inputs and outputs that the `hostDirectives` of its `@Component` or `@Directive` expose, so the catalog lists them after its own, each with `hostDirective` set to the class of the host directive. A menu trigger, for example, takes its main input from the popover directive it hosts:

```typescript
@Directive({
    selector: '[libMenuTriggerFor]',
    exportAs: 'libMenuTrigger',
    hostDirectives: [{ directive: PopoverDirective, inputs: ['content: libMenuTriggerFor', 'placement'], outputs: ['openedChange'] }]
})
export class MenuTriggerDirective {}
```

```json
{ "name": "content", "alias": "libMenuTriggerFor", "type": "object", "rawType": "TemplateRef<unknown>", "required": false, "hostDirective": "PopoverDirective" }
```

Only the names in `inputs` and `outputs` are exposed, the rest of the host directive's are not. `'b: c'` exposes the host directive's input `b` under the name `c`, which the catalog writes as `name: 'b'` and `alias: 'c'`, as `content` above. A class's own input or output wins over one of the same public name from a host directive, and a name is listed once. As Angular applies them, the host directives of a decorated base class count too, and so does what a host directive exposes of its own host directives.

`type`, `rawType`, `values`, `defaultValue`, `doc`, `transform` and `required` come from the host directive's declaration, in the library or in the `.d.ts` of a package, where `transform` is `'other'` for any transform and a default is not known. Such an input has no `typeRef`, `docTags` or `model`: the change event of a `model()` is an output of its own, which the class exposes or not, and an output from a host directive has no `payload` or `docTags`. When the scan cannot find the host directive's class, such as one imported from a package it cannot resolve, the input is only its name with `type: 'unknown'` and `required: false`, and the class gets `inputsIncomplete`. An input the scan finds the class for, but not among the inputs it reads of it, such as one from the decorator's `inputs` metadata of the host directive, is listed the same way, but without `inputsIncomplete`: the input is listed, only its type is not known. The class gets `inputsIncomplete` as well for a `hostDirectives` that is no array literal, a spread or a constant in it, an `inputs` or `outputs` that is no array of strings, and a host directive from a `.d.ts` that has host directives of its own.

The styleguide is not affected: [`ScannedComponent.inputs`](api/types.md#scannedcomponent), which its controls come from, leaves them out.

## `CatalogOutput`

An output.

```typescript
interface CatalogOutput {
    name: string;
    alias?: string;
    doc?: string;
    payload?: ApiTypeRef;
    docTags?: ApiDocTags;
    modelOf?: string;
    hostDirective?: string;
}
```

| Field           | Description                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | The member name. For the change event of a `model()` input, `${name}Change` of the input                                                                                                                      |
| `alias`         | The public event name, when an alias makes it differ from `name`                                                                                                                                              |
| `doc`           | The JSDoc of the member                                                                                                                                                                                       |
| `payload`       | The type of the event, see [`ComponentApi.outputTypes`](api/types.md#componentapi)                                                                                                                            |
| `docTags`       | The tags of the member's doc block                                                                                                                                                                            |
| `modelOf`       | On the change event of a `model()` input, that input's member name. A class with an output of that name already gets no second entry                                                                          |
| `hostDirective` | The class of the host directive the output comes from, see [Inputs and outputs from host directives](#inputs-and-outputs-from-host-directives). `name` is then the host directive's public name of the output |

## `CatalogExample`

A usage example of a component or directive, from one variant.

```typescript
interface CatalogExample {
    name: string;
    description?: string;
    template: string;
    imports: ShowcaseImport[];
}
```

| Field         | Description                                                                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | The variant's `name`                                                                                                                                                                                                                                    |
| `description` | The variant's `description`                                                                                                                                                                                                                             |
| `template`    | The snippet the styleguide's code popover shows for the variant, with the inputs and content the variant sets and none of a control. A [composed](guide/compositions.md) variant is its template as written, the subject with the variant's inputs      |
| `imports`     | What the template needs imported, as [`ShowcaseImport`](api/types.md#showcaseimport): the class from its entry point, then the classes the compositions of the showcase use, or for a directive the class of an object host. Each `{ name, from }` once |

## `CatalogService`

A service.

```typescript
interface CatalogService {
    className: string;
    importPath?: string;
    title: string;
    description?: string;
    status?: ComponentStatus;
    tags?: string[];
    provision: ServiceProvision;
    api: ServiceApi;
}
```

`description` joins the showcase's and the class's as for a component. `provision` is a [`ServiceProvision`](api/types.md#serviceprovision). `api` is the [`ServiceApi`](api/types.md#serviceapi) with an empty `types`: the types it reaches are in `PrismCatalog.types`, where its `links` point.

## `CatalogPipe`

A pipe.

```typescript
interface CatalogPipe {
    className: string;
    importPath?: string;
    title: string;
    description?: string;
    status?: ComponentStatus;
    tags?: string[];
    pipeName: string;
    pure?: boolean;
    api: PipeApi;
}
```

`pipeName` is the name a template calls the pipe by, and `pure` is missing when the scan could not read it, as in [`ScannedPipe`](api/types.md#scannedpipe). `api` is the [`PipeApi`](api/types.md#pipeapi) with an empty `types`, as for a service.

## `CatalogSetup`

A provider function an app calls among its top-level providers for the library's components to work, such as the one that registers an icon set. `catalog.setup` of the [config](api/ng-prism-config.md#catalog) lists them, and the catalog repeats them in the order given.

```typescript
interface CatalogSetup {
    provider: string;
    from: string;
    args?: { name: string; from: string }[];
}
```

| Field      | Description                                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provider` | The function the app calls among its providers, such as `provideSguiIcons`                                                                                  |
| `from`     | The import path of the entry point that exports it. It is one of the `importPath`s in `entryPoints`                                                         |
| `args`     | The exports passed to it as arguments, in order, each `{ name, from }` with the entry point that exports it. Missing for a function that takes no arguments |

`provideSguiIcons(completeIconsSet)` is written as:

```json
{
    "provider": "provideSguiIcons",
    "from": "@softgarden/sg-ui-lib/components/atoms/icon",
    "args": [{ "name": "completeIconsSet", "from": "@softgarden/sg-ui-lib/icon-data" }]
}
```

The builder checks every `from` and every name against what the entry points export, and stops when one is missing, see [Build Warnings › Catalog](api/build-warnings.md#catalog).

## `CatalogToken`

A design token of the library: a CSS custom property or a top-level SCSS variable of a file that `catalog.tokens` of the [config](api/ng-prism-config.md#catalog) names. It lets an agent point to `tokens.$mpg-spacing-small` instead of a hard `16px`.

```typescript
type CatalogTokenKind = 'color' | 'size' | 'font' | 'shadow' | 'other';

interface CatalogToken {
    name: string;
    value: string;
    kind: CatalogTokenKind;
    usage: string;
    use?: string;
    selector?: string;
    description?: string;
    file: string;
}
```

| Field         | Description                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | `--brand` for a custom property, `$mpg-spacing-small` for an SCSS variable, as written in the file                                                                                                                                                                                      |
| `value`       | SCSS: the value Sass resolves, so `$large: $small * 2` is `32px`. CSS: as written, with its whitespace collapsed and without `!important`                                                                                                                                               |
| `kind`        | What the value is, see [below](#kinds-of-tokens)                                                                                                                                                                                                                                        |
| `usage`       | What to write to use the token: `var(--brand)`, or the variable behind the namespace of its file, `tokens.$mpg-spacing-small`                                                                                                                                                           |
| `use`         | SCSS only: the rule that loads the file under the namespace `usage` goes by, `@use '@softgarden/sg-ui-lib/assets/tokens';`. The path is the name of the library's package (`library.name`), the folder of the file and its name without a partial's `_` and its extension               |
| `selector`    | CSS only: where the custom property is set, such as `:root`, `.dark` or `@media (prefers-color-scheme: dark) :root`. A name that several rules set is one token per rule                                                                                                                |
| `description` | The comment right above the token, with no blank line between and no code before it on its line. SCSS: the `//` or `///` lines, or the block comment, above the variable. CSS: the block comment above the custom property, inside its rule; a comment above the rule is about the rule |
| `file`        | The file the token is in: a path inside the published package, relative to its root, with forward slashes                                                                                                                                                                               |

An SCSS file lists the variables it assigns itself at its top level, in the order it writes them: not those it only loads with `@use` or `@forward`, not those in a block, not those that start with `-` or `_`, and not one that is `null`. A variable that is assigned twice is one token. A file lists its tokens in the order of `catalog.tokens`.

### Kinds of tokens

`kind` follows from the name and the value, in this order:

| Kind     | When                                                                                                                                                                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`  | The value is a hex (`#fff`, `#ffff`, `#ffffff`, `#ffffffff`), a function `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` or `color()`, `transparent` or `currentColor`. A named color such as `red` is `other` |
| `shadow` | The name has `shadow` in it, or the value is made of lengths and colors, with `inset`, and has both: `0 2px 4px rgba(0, 0, 0, 0.2)`. `1px solid #ccc` is no shadow                                                                                   |
| `size`   | One to four lengths in `px`, `rem`, `em`, `%`, `vw`, `vh`, `vmin`, `vmax`, `ch`, `ex` or `pt`, or `0`: `16px`, `24px 24px 0 0`                                                                                                                       |
| `font`   | The name has `font-family` in it, or the value is a list with a quoted name or a generic family in it (`'Inter', sans-serif`), or a generic family alone                                                                                             |
| `other`  | Everything else, such as an easing, a duration or a map                                                                                                                                                                                              |

The `kind` is a hint for the reader, not a type: a value that is a `calc()` or a `var()` is `other`.

The builder needs `sass` to read an SCSS file, see [`catalog`](api/ng-prism-config.md#catalog) in the config.

## `CatalogLocalInfo`

`catalog.local.json`, next to the copy of the catalog in the build cache. The catalog in the package has none of it.

```typescript
interface CatalogLocalInfo {
    sourceRoot: string; // absolute path of the library's source root
    generatedAt: string; // ISO 8601 timestamp of the run that wrote the file
    project: string; // the Nx or Angular project of the target
    target: string; // the target, e.g. 'prism-catalog'
}
```

`@ng-prism/mcp` compares `generatedAt` with the files under `sourceRoot` to tell a stale catalog, see [In the same workspace](guide/agent-catalog.md#in-the-same-workspace).
