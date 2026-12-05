# Agent Catalog

> **Experimental until 23.0.0.** The catalog format, the options of the `catalog` builder, the config field [`catalog`](api/ng-prism-config.md#catalog) and the tools of `@ng-prism/mcp` may change in a 22.x minor release.

A coding agent that writes a template in an app guesses at the components of the libraries it uses: a selector it half remembers, a value an input does not take, a boolean bound as a bare attribute. ng-prism knows each of them from the scan the styleguide is built from. The catalog is that knowledge as a JSON file, which a library publishes with its package (since 22.10.0). `@ng-prism/mcp` is an MCP server that hands it to the agent in the app: it looks components up and checks templates against them.

It works with any agent that starts MCP servers over stdio, such as Claude Code, GitHub Copilot in VS Code, Cursor and Codex. Neither part uses AI: the catalog is generated from the code, and every answer of the server is read from the catalogs. Designers use the same catalogs in Claude Desktop, where the components of a library become [prototypes of screens](guide/prototypes.md) that show live in the chat.

The first half of this page is for the library: setting the catalog up and publishing it. The second half is for the app: setting up the server and what its tools do.

## What the catalog holds

One catalog per library, with every class that carries `@Showcase`:

- **Components and directives:** selector, `exportAs`, import path, whether they are standalone, status, the inputs with their type, union values, default, `required`, `model()` and transform, the outputs with the type of their event, also those they expose through host directives, the documented methods, the content slots, whether the class works with `formControlName` and `ngModel`, and the doc tags `@deprecated`, `@since` and `@experimental`. A [part](guide/parts.md) sits under its parent.
- **Usage examples:** one per variant, the markup the styleguide's code popover shows for it, with the classes it needs imported.
- **Services and pipes:** their API and `setup`, as their API page shows it.
- **Types:** the exported types that the inputs, outputs and methods reach.
- **Guides** that you write, and **rules** that follow from the data, see [Guides](#guides) and [Derived rules](#derived-rules).
- **Styles, setup and design tokens** of the library, when its config names them, see [Styles and setup for prototypes](#styles-and-setup-for-prototypes) and [Design tokens](#design-tokens).

It comes from the same scan as the styleguide, so the two cannot disagree. It leaves out what only the styleguide uses, such as states, backgrounds and plugin data, and every source path. The format is described in [Catalog Format](api/catalog-format.md).

## Set it up

The catalog is opt-in: a library gets one through a target with the builder `@ng-prism/core:catalog`, called `prism-catalog`. Without the target nothing changes.

### With ng add

`ng add @ng-prism/core` asks whether to publish a catalog, and answers no by default. `--catalog` answers yes, see [Installation](guide/installation.md#automatic-setup-with-ng-add).

### In an existing workspace

```bash
ng generate @ng-prism/core:catalog --project my-lib
npx nx g @ng-prism/core:catalog --project=my-lib   # the same in an Nx workspace
```

Both add the target to the library and an npm script of the same name, each only when it is not there yet:

```json
"prism-catalog": {
  "builder": "@ng-prism/core:catalog",
  "options": {
    "entryPoint": "projects/my-lib",
    "prismProject": "my-lib-prism",
    "libraryProject": "my-lib"
  }
}
```

```json
{
    "scripts": {
        "prism-catalog": "ng run my-lib:prism-catalog"
    }
}
```

A workspace has one such script, the first library's. For a second library, run `ng run <library>:prism-catalog` instead, which is what the schematic's log names in its publish order.

When the library already has a `prism-build` or `prism` target, the new target takes over the `libraryImportPath`, `libraryProject` and `configFile` that one of them sets, `prism-build` first.

The import path matters most: the catalog names it in every `importPath`, in the `entry-points` rule and in the import line of a `missing-import` fix, so it has to be the name apps import the package by. Without a `libraryImportPath`, the builder takes the `name` in the `package.json` at the library's root, the name the package is published under, and only without that file, or without a `name` in it, `libraryProject`, see [`libraryImportPath`](api/builders.md#libraryimportpath).

The target scans the library as `prism-build` does, without building the styleguide, see [Builders › catalog](api/builders.md#catalog) for what it does and every option.

## Publish it with the package

Write the catalog after the library's build and before you publish:

```bash
ng build my-lib && npm run prism-catalog && npm run strip-showcase
```

It has to come after the build, since ng-packagr empties the package folder when it builds. `ng-prism-strip` only rewrites `.js` and `.mjs` files, so it may run before or after the catalog, see [Publishing Libraries](guide/library-publishing.md).

In an Nx workspace, `dependsOn` puts the targets in that order. The schematic adds `prism-catalog` to the library's `project.json`; give it `"dependsOn": ["build"]`, and the [`strip-showcase` target](guide/library-publishing.md#nx-workspace) `"dependsOn": ["prism-catalog"]`:

```json
{
    "targets": {
        "prism-catalog": {
            "executor": "@ng-prism/core:catalog",
            "options": {
                "entryPoint": "libs/my-lib",
                "prismProject": "my-lib-prism",
                "libraryProject": "my-lib"
            },
            "dependsOn": ["build"]
        },
        "strip-showcase": {
            "command": "npx ng-prism-strip dist/libs/my-lib",
            "dependsOn": ["prism-catalog"]
        }
    }
}
```

`npx nx run my-lib:strip-showcase` then builds the library, writes the catalog and strips the package, in that order and in one run.

The builder writes into the folder `ng-prism/` of the package folder, the target's [`outputPath`](api/builders.md#outputpath) or, without one, the `dest` of the `ng-package.json` at the library's root:

```
dist/my-lib/
  package.json
  fesm2022/…
  ng-prism/
    catalog.json
    guides/
      conventions.md
```

The log names both copies it wrote, the one in the package and the one in the [build cache](#in-the-same-workspace):

```
ng-prism: Wrote catalog with 23 component(s), 1 service(s), 1 pipe(s) to /work/acme/dist/my-lib/ng-prism/catalog.json
ng-prism: Wrote catalog with 23 component(s), 1 service(s), 1 pipe(s) to /work/acme/ng-prism-cache/my-lib-prism/catalog.json
```

When the package folder does not exist yet, it writes only the copy in the cache and says so, see [Build Warnings › Catalog](api/build-warnings.md#catalog). npm publishes the package folder as it is; a `files` list in the library's `package.json` has to include `ng-prism`.

An app that lists the package in its `package.json` gets the catalog in `node_modules/my-lib/ng-prism/`, where the MCP server finds it. Nothing of it runs in the app.

## Guides

The components tell an agent what there is. What the code does not tell, such as which component fits which case, how they work together, the pitfalls and the styling, goes into Markdown guides that the catalog carries along. List them in the config:

```typescript
import { defineConfig } from '@ng-prism/core/config';

export default defineConfig({
    catalog: { guides: ['docs/agents/conventions.md', 'docs/agents/styling.md'] }
});
```

The builder copies each one into `ng-prism/guides/` and lists it in the catalog with an id and a title. Where the id and the title come from, how the paths resolve and what stops the builder are under [`catalog`](api/ng-prism-config.md#catalog). An agent reads a guide by its id with [`get_guide`](#tools).

Libraries that share one `ng-prism.config.ts` share its guides too. For separate guides, give each library a config of its own through the target's [`configFile`](api/builders.md#configfile).

## Derived rules

Besides the guides, the catalog holds usage rules that follow from its data. A rule appears only when the library has what it is about, and names up to five of the selectors, inputs or classes it applies to:

| Rule                 | Says                                                                                                                               |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `entry-points`       | Import each class from its `importPath`, not from the package itself. Only when the primary entry point exports no showcased class |
| `standalone-imports` | Standalone classes go into `imports`, never into `declarations`                                                                    |
| `bind-booleans`      | A boolean input without a transform is bound as `[x]="true"`: a bare attribute passes an empty string                              |
| `model-two-way`      | A `model()` input binds two-way, `[(x)]`, or its changes are read from `(xChange)`                                                 |
| `parts`              | A part is placed inside its parent element                                                                                         |
| `deprecated`         | Deprecated classes and inputs are not used in new code, and the catalog's `docTags.deprecated` may name the replacement            |
| `experimental`       | Experimental classes may change in a minor release                                                                                 |

`list_libraries` returns the texts of the rules of every library.

## Styles and setup for prototypes

Two more entries of `catalog` are for a tool that renders the library's components outside the library's own app, in a page of its own, such as a [prototype](guide/prototypes.md) of a new screen. The components alone do not make such a page look and work like the library's styleguide: the styleguide gets a font, a reset and top-level providers from the app around it. Both are optional, and a library that sets neither writes the catalog it always did, with the same `formatVersion`.

- **`styles`** lists the global stylesheets the components need at runtime, such as fonts and base rules. They are paths inside the published package, relative to its root, with forward slashes, so `assets/fonts-bundled.css` is `dist/my-lib/assets/fonts-bundled.css`.
- **`setup`** lists what an app has to provide at the top level for the components to work, as references to exports of the library: a provider function with the entry point that exports it, and the exports passed to it as arguments, in order. There is no free-form code in it.

For sg-ui-lib, whose icon component finds its icons through a provider the app registers, that reads:

```typescript
import { defineConfig } from '@ng-prism/core/config';

export default defineConfig({
    catalog: {
        styles: ['assets/fonts-bundled.css'],
        setup: [
            {
                provider: 'provideSguiIcons',
                from: '@softgarden/sg-ui-lib/components/atoms/icon',
                args: [{ name: 'completeIconsSet', from: '@softgarden/sg-ui-lib/icon-data' }]
            }
        ]
    }
});
```

`setup` means `provideSguiIcons(completeIconsSet)` in the app's providers. The builder checks it against what the entry points of the scan export: a `from` that is no entry point of the library, and a name that its entry point does not export, are errors that stop the run before it writes anything, since a wrong setup would break every prototype that follows it. It checks `styles` against the package folder: a path with a leading `/` or a `..` is an error as well, and a file that is not in the package folder (a library that is not built yet, or a path that is only in the source tree) is left out with a warning, because an app could not load it. Run the target after the library's build, as for the rest of the catalog. The messages are under [Build Warnings › Catalog](api/build-warnings.md#catalog), the shape in [Catalog Format](api/catalog-format.md#catalogsetup).

## Design tokens

A library that has design tokens can publish them in the catalog, so that an agent that styles something writes `tokens.$mpg-spacing-small` instead of a hard `16px`, and a tool that renders the library's components knows which values belong to the design. It is optional, like `styles` and `setup`, and a library without it writes the catalog it always did.

`tokens` lists the files that hold them, as paths inside the published package, relative to its root, with forward slashes:

- Every **custom property** of a `.css` file is a token, per rule that sets it: `--surface` under `:root` and under `@media (prefers-color-scheme: dark) :root` are two tokens. To use one, write `var(--surface)`. A block comment right above a custom property, inside its rule, becomes its description.
- Every **top-level variable** of a `.scss` file is a token: not the variables the file only loads with `@use`, not those in a block, not private ones with a leading `-` or `_`. Its value is what Sass makes of it, so `$large: $small * 2` is `32px`, and the comment right above it (`//` lines or a block comment) becomes its description. The catalog also holds the `@use` rule that loads the file, and the token is used behind its namespace.

For sg-ui-lib, which ships `assets/_tokens.scss` (it starts with `@use './colours' as *;` and sets `$mpg-spacing-small: 16px;` and the like) and has apps load it with `@use '@softgarden/sg-ui-lib/assets/tokens';`, that reads:

```typescript
import { defineConfig } from '@ng-prism/core/config';

export default defineConfig({
    catalog: {
        tokens: ['assets/_tokens.scss']
    }
});
```

The catalog then holds, for each variable of the file:

```json
{
    "name": "$mpg-spacing-small",
    "value": "16px",
    "kind": "size",
    "usage": "tokens.$mpg-spacing-small",
    "use": "@use '@softgarden/sg-ui-lib/assets/tokens';",
    "file": "assets/_tokens.scss"
}
```

`kind` says whether the value is a color, a size, a font or a shadow, and `other` for the rest, see [Catalog Format](api/catalog-format.md#kinds-of-tokens). An agent in an app reads the tokens with [`get_tokens`](#tools), and `search` finds them too.

The builder reads the files from the package folder, like `styles`, so run the target after the library's build: a path that is not there is left out with a warning, and one with a leading `/` or a `..` stops the run. Reading an SCSS file needs `sass` in the workspace, an optional peer dependency of `@ng-prism/core` that is only loaded for them: without it the builder stops and says to run `npm i -D sass`. A file that is neither CSS nor SCSS, or that Sass cannot compile, is left out with a warning. The messages are under [Build Warnings › Catalog](api/build-warnings.md#catalog), the shape in [Catalog Format](api/catalog-format.md#catalogtoken).

## In the same workspace

An app in the same workspace as the library imports it through a path mapping, not from `node_modules`. For it, the `prism-catalog` target writes a second copy of the catalog into the build cache, `ng-prism-cache/<prismProject>/`, or the target's [`cacheDir`](api/builders.md#cachedir), with the guides and a `catalog.local.json`. The MCP server finds it through the target in `angular.json` or in the library's `project.json`, and prefers it to a copy of the same library in `node_modules`.

`prism` and `prism-build` write no catalog, so run `prism-catalog` again after a change. The server tells the agent when a catalog is behind: a `.ts`, `.html`, `.css` or `.md` file under the library's root that is newer than the catalog marks it stale, and `list_libraries` gives the command that writes it anew, such as `ng run my-lib:prism-catalog`, or `npx nx run my-lib:prism-catalog` in an Nx workspace. The server never scans a library itself.

## Set up the MCP server

In the app, the agent's client starts `@ng-prism/mcp` and talks to it over stdio. It needs Node.js ^22.22.3, ^24.15.0 or >= 26, the range of the `@angular/compiler` it checks templates with, and nothing else of ng-prism: the app needs no `@ng-prism/core`.

The server looks for catalogs in the root of the app or workspace, which it finds from the folder it starts in, going up: the nearest folder with an `angular.json` or `nx.json`, else the nearest with a `package.json`, else the start folder itself. So a client may start it in any folder of the app, and in a library of an Nx workspace it finds the workspace, not the library's own `package.json`. `--root` names the folder instead and is taken as given, for an app it cannot find that way:

```bash
npx -y @ng-prism/mcp --root path/to/app
```

A root without `package.json`, `angular.json` and `nx.json` has no catalogs, and the server looks no further there. The first warning of `list_libraries` names the folder and says to start the client in the app, or to give the server `--root`.

The setups below start it with `npx`, which runs the version in the app's `node_modules` when there is one and fetches the package from npm otherwise. To keep the whole team on one version, add it to the app with `npm i -D @ng-prism/mcp`.

### Claude Code

The [ng-prism plugin](guide/ai-agents.md#install) starts the server: its `.mcp.json` runs `npx -y @ng-prism/mcp@<version>`, with the version of the plugin, which follows the ng-prism releases. There is nothing else to set up. It starts in every session, in projects without catalogs too: what that costs and how to turn the server off is under [AI Coding Agents › What it covers](guide/ai-agents.md#what-it-covers).

Claude Code starts the server in the folder you start `claude` in, which may be a subfolder of the app: the server goes up from there to the app or workspace, as above. For an app it cannot find that way, set the server up without the plugin and add `--root`.

Without the plugin, add the server to the project:

```bash
claude mcp add --scope project ng-prism -- npx -y @ng-prism/mcp
```

It goes into the `.mcp.json` at the project root, which you commit. Use one of the two ways, not both, or the agent gets every tool twice.

### GitHub Copilot in VS Code

`.mcp.json` at the root of the workspace:

```json
{
    "mcpServers": {
        "ng-prism": {
            "type": "stdio",
            "command": "npx",
            "args": ["-y", "@ng-prism/mcp"]
        }
    }
}
```

VS Code starts the server in the workspace folder, and the server finds the app from there, so it needs no `--root`. `.vscode/mcp.json`, which lists the same entry under `servers` instead of `mcpServers`, works as well; VS Code calls it the older form, see [VS Code's MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

### GitHub Copilot CLI

The Copilot CLI reads the servers of a `.mcp.json` or `.github/mcp.json` in the workspace and of `~/.copilot/mcp-config.json`, and starts them in the folder of the session. For one session only, `--additional-mcp-config` adds servers from JSON, inline or from a file named with `@`, such as `ng-prism-mcp.json` in the CLI's own form:

```json
{
    "mcpServers": {
        "ng-prism": {
            "type": "local",
            "command": "npx",
            "args": ["-y", "@ng-prism/mcp"],
            "tools": ["*"]
        }
    }
}
```

```bash
copilot --additional-mcp-config @ng-prism-mcp.json --allow-all-mcp-server-instructions
```

The Copilot CLI hands the instructions of a server to the agent only when that server is allowlisted, or with `--allow-all-mcp-server-instructions`. Without them, the agent gets the tools and their descriptions, which say what to call when, but not the libraries found and the order of the steps.

### Cursor

`.cursor/mcp.json` in the project:

```json
{
    "mcpServers": {
        "ng-prism": {
            "type": "stdio",
            "command": "npx",
            "args": ["-y", "@ng-prism/mcp", "--root", "${workspaceFolder}"]
        }
    }
}
```

Cursor sets `${workspaceFolder}` to the project's root, so the server looks there whichever folder Cursor starts it in.

### Codex

`~/.codex/config.toml`, or `.codex/config.toml` in a project that Codex trusts:

```toml
[mcp_servers.ng-prism]
command = "npx"
args = ["-y", "@ng-prism/mcp"]
startup_timeout_sec = 30
```

`codex mcp add ng-prism -- npx -y @ng-prism/mcp` adds the same entry without the timeout. Codex starts the server in the workspace of the session, so one entry in `~/.codex/config.toml` serves every project. The first start fetches the package, which can take longer than the 10 seconds Codex waits by default, hence `startup_timeout_sec`.

### Other clients

Any client that starts an MCP server over stdio works: the command is `npx`, the arguments `-y @ng-prism/mcp`, and the server starts in the app or a folder inside it, or gets the app's folder through `--root`.

## Where the server finds catalogs

- **npm:** `node_modules/<package>/ng-prism/catalog.json` for every entry of `dependencies` and `devDependencies` in the root `package.json`.
- **Workspace:** for every target with the builder, or executor, `@ng-prism/core:catalog` in `angular.json` or, in an Nx workspace (`nx.json` at the root), in a `project.json` up to six folders below the root: `<cacheDir>/<prismProject>/catalog.json`, with `ng-prism-cache` when the target sets no `cacheDir`. `node_modules`, `dist`, `tmp`, `coverage`, `ng-prism-cache` and every folder whose name starts with a dot, such as `.git`, `.nx` or `.claude`, are not searched for `project.json` files.

A library found both ways is taken from the workspace. Nothing about a catalog stops the server; it ends as a warning in `list_libraries`:

- A file that is no JSON, has no valid `formatVersion` or names no library is skipped.
- A catalog with a higher `formatVersion` than the server knows is read for the fields it knows, with a hint to update `@ng-prism/mcp`.
- A workspace target that has not written its catalog yet is named with the command that writes it.
- Two targets that write their catalog to the same folder, such as a copy of the workspace below the root, are named with their files; the catalog is read once, for the first.
- A library found both ways is named, with the copy that is ignored.

The server looks again on every tool call, so a catalog written or installed later is found without a restart.

## Tools

When a client connects, the server's instructions name the libraries it found, with their guides and a stale catalog's command, and ask the agent to look up what it uses before it writes a template, to write it the way the examples do, and to check it with `check_template`. When a library has design tokens, they also point the agent to `get_tokens` for its styles. Without catalogs, they are one passive line that names the folder it looked in and points to this page, and ask nothing of the agent: `list_libraries` says why there are none.

| Tool             | Takes                                                                                                                                                                                                                                                                                | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_libraries` | Nothing                                                                                                                                                                                                                                                                              | Each library with `name`, `version`, `source` (`npm` or `workspace`, and `app` for the app's own components when [`@ng-prism/prototype`](guide/prototypes.md) runs the server), the number of its components, services and pipes, its `guides` (`id`, `title`), the texts of its `rules`, and `stale` with the command when its catalog is stale. Then the `warnings` of the discovery                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `search`         | `query`; optionally `library`, and `limit` (1 to 50, default 20)                                                                                                                                                                                                                     | `{ hits, total }`: the entries in which every word of the query is found, ignoring case, in the class name, selector, pipe name, title, a tag, the category, a value of a union input or the description. A match on a name ranks first. Each hit has `library`, `kind`, `className`, `selector`, `title`, `importPath` and `match`, where it matched, such as `input icon: value check_m`. A word found in the values of a union names the input and every value of it that contains the word, the first 20 of them and then `(+N more)`, such as `input leftIcon: values add_user_m, single_user_s`. When design tokens match the same words in their name, value or description, `tokens` follows with at most 10 of them, each with `library`, `name`, `usage`, `value`, `kind` and `match` (`name`, `value` or `description`); it is missing when none matches |
| `get_component`  | `name`: a class name, a selector, one entry of a selector list, an attribute an entry requires without its brackets (`libInput` for `input[libInput], textarea[libInput]`), a pipe name or a title, ignoring case; optionally `library`, and `input` (by name or alias) with `match` | The entry from the catalog, with `library` and `kind` added, see [`CatalogComponent`](api/catalog-format.md#catalogcomponent). A union input with more than 30 values lists the first 30, with `valuesTotal` and `valuesNote`. With `input`, the answer is `{ entry, input, values, total }` instead: the values of that input that contain every word of `match`, ignoring case, or all of them without `match`, at most 500 (`total` counts all that match, and `note` says when `values` was cut). That is how an agent finds an icon name among hundreds of values. An input that is unknown or has no values is an error that names the inputs with values. `types` holds the types its type references link to, and those they link to in turn                                                                                                                |
| `get_guide`      | `library` and the `id` of one of its guides                                                                                                                                                                                                                                          | The guide as Markdown                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `get_tokens`     | Optionally `library`, `kind` (`color`, `size`, `font`, `shadow` or `other`), `query`, and `limit` (1 to 500, default 100)                                                                                                                                                            | `{ tokens, total }`: the design tokens of the libraries, in the order of their catalogs, that have the `kind` and contain every word of the `query`, ignoring case, in the name, the value or the description. Each token has what the catalog holds, see [`CatalogToken`](api/catalog-format.md#catalogtoken), and `library`. `usage` is what to write in a style and `use` the line an SCSS file needs. `total` counts all that match. A library without tokens has none, which is no error                                                                                                                                                                                                                                                                                                                                                                       |
| `check_template` | `template`, the HTML of a component; optionally `imports`, the names in the `imports` of its standalone component                                                                                                                                                                    | `{ findings }`, see [Checking templates](#checking-templates). Without catalogs, `findings` is empty and `note` says that nothing was checked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Every tool only reads. A call it cannot answer, such as an unknown name, library or guide id, returns a result marked as an error, with `error` and what to call it with instead: `candidates`, the closest entries to an unknown name, or the entries that share an ambiguous one; `libraries`, the ones found; or `guides`, the ids the library has.

## Checking templates

`check_template` parses the template with Angular's own compiler and matches its elements against the selectors of every catalog, the way Angular matches them. It reports an error only where the template and the catalogs prove one, a hint with its reason where something it cannot see may make the template right, and nothing where it cannot tell.

```json
{
    "template": "<lib-button variant=\"huge\" fullWidth label=\"Save\" />\n<sg-badge variant=\"success\" />",
    "imports": ["ButtonComponent"]
}
```

```json
{
    "findings": [
        {
            "rule": "unknown-value",
            "severity": "error",
            "line": 1,
            "column": 13,
            "message": "\"huge\" is no value of variant, an input of ButtonComponent. Allowed: \"filled\", \"outlined\", \"elevated\", \"text\", \"icon-only\"."
        },
        {
            "rule": "bare-boolean",
            "severity": "error",
            "line": 1,
            "column": 28,
            "message": "fullWidth of ButtonComponent is a boolean input without booleanAttribute: as a bare attribute it gets the string \"\", not true.",
            "fix": "[fullWidth]=\"true\""
        },
        {
            "rule": "missing-required",
            "severity": "error",
            "line": 2,
            "column": 1,
            "message": "<sg-badge> does not set text, a required input of BadgeComponent."
        },
        {
            "rule": "missing-import",
            "severity": "error",
            "line": 2,
            "column": 1,
            "message": "<sg-badge> uses BadgeComponent, which is not in the imports of the component.",
            "fix": "import { BadgeComponent } from 'my-lib';"
        }
    ]
}
```

A finding has `rule`, `severity`, `line` and `column` (both counted from 1), `message` and, where the correction is certain, `fix`. The findings are sorted by position. `error` is provable, `warning` marks API that works but should not be used, and `hint` needs the agent's judgement: its message says what may speak against it.

### What it reports

| Rule                  | Severity                                                                    | When                                                                                                                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unknown-value`       | Error                                                                       | A static attribute, or a string literal in a binding, sets a union input to a value it does not have. The message lists the allowed values                                                                                                                                                                   |
| `bare-boolean`        | Error                                                                       | A boolean input without a transform is set as a bare attribute, which passes an empty string. The fix is the binding                                                                                                                                                                                         |
| `missing-required`    | Error                                                                       | No attribute and no binding sets a required input. With `[formField]`, Angular sets `value`, `checked` and the state inputs of the field itself                                                                                                                                                              |
| `unknown-input`       | Error with resolvable `imports`, else a hint                                | A property or two-way binding that no class on the element has as an input and that is no DOM property of the element. The message names an alias the input has, or the Angular directive that declares it                                                                                                   |
| `missing-import`      | Error with resolvable `imports`, else a hint; nothing without `imports`     | A standalone library class the template uses is not in `imports`. The fix is the import line                                                                                                                                                                                                                 |
| `forms-binding`       | Error with resolvable `imports` that bring the forms directive, else a hint | `formControlName`, `[formControl]` or `ngModel` on a standalone library component that provides no value accessor and no `value` or `checked` model: Angular fails at runtime with "No value accessor". Nothing while resolvable `imports` bring no forms directive for the attribute, which leaves it inert |
| `deprecated`          | Warning                                                                     | A class that is deprecated by `@deprecated` or by its status, or an input with `@deprecated`, with the message of the tag                                                                                                                                                                                    |
| `experimental`        | Hint                                                                        | A class with `@experimental`                                                                                                                                                                                                                                                                                 |
| `part-outside-parent` | Hint                                                                        | A part inside an element that is neither its parent nor another part of the same parent. It may still find its parent by injection                                                                                                                                                                           |
| `parse-error`         | Hint                                                                        | Angular cannot parse the template. It is the only finding: the template is not checked                                                                                                                                                                                                                       |

### Pass the imports

`imports` are the names in the `imports` array of the standalone component that holds the template. They are resolvable when each name is a component, directive or pipe of a catalog, or a building block of `@angular/common`, `@angular/forms` (Signal Forms included) or `@angular/router`, such as `NgClass`, `ReactiveFormsModule`, `FormField` or `RouterLink`. Then nothing else can bring a directive into the template, which is what turns an unknown input, a missing import and a forms binding into errors. A library class that only static attributes match and the imports do not name is then left out of the check.

Any other name makes them unresolvable, such as an NgModule of another library, a component or pipe of the app, or an array constant: the findings that depend on the imports stay hints, and their message names it. Without `imports`, an unknown input and a forms binding are hints, and a missing import is not reported at all.

### When a finding stays a hint

- **The class is not proven.** An element proves its class when it is the component's custom element, such as `<lib-button>`, when a binding names the class's selector and nothing else declares that input, or when resolvable imports name the class. A class that only static attributes match may as well be plain HTML or a directive of the app, so its findings are hints that say so.
- **Several classes match.** When two libraries, or two components of one library, define the same element or attribute, the findings are hints until the imports name exactly one of them.
- **The scan could not read the class in full.** On a class that may have inputs the catalog does not list, such as inputs from the decorator's `inputs` metadata, an `@Input()` on a setter, a base class without source that declares some, or host directives the scan could not read in full (a spread, a constant, a class it cannot find), or whose API the scan could not read, an unknown input is a hint and a forms binding is not reported. Host directives the scan did read are no doubt: their inputs are among the class's own, so an unknown input on such a class is an error with resolvable `imports`, as on any other. A forms binding is still not reported on a class with host directives, since one of them may provide the value accessor.

### What it never reports

- An unknown static attribute, which may be an HTML attribute, and an unknown `(event)`, which may be a DOM event.
- A value that only exists at runtime: an interpolation, or any expression but a string literal.
- The value of an input with a transform: the transform decides what the input takes.
- A part without an element around it in the template: it may be rendered inside its parent elsewhere.
- A part inside an explicit `<ng-template>`, however deep: the template is rendered elsewhere, often in the parent itself, as the panel of a menu, a dialog or a popover is. The template of a `*` directive such as `*ngIf` does not count: it stays where it is written.
- `[class]`, `[style]` and the DOM properties of an element.
- A missing import or a forms binding on a class that is not standalone.
- Elements and classes of no catalog.

### Known limits

- **A value accessor token behind an alias.** The scan recognises `NG_VALUE_ACCESSOR` by its name. A component that provides it under another name, such as `{ provide: MY_ACCESSOR, … }` with `MY_ACCESSOR = NG_VALUE_ACCESSOR`, looks like one without a value accessor, and `formControlName` or `ngModel` on it can get a false `forms-binding` error.
- **A recursive component.** A component that uses its own selector in its template needs no import of itself, but the check asks for one: the component's own template gets a false `missing-import`. Only a library author checking that template meets this.
- **Names are strings.** An import resolves by its name alone. A class of the app named like a class of a catalog or a building block of Angular, such as `Field`, is taken for that.
- **Standalone templates only.** `imports` belongs to a standalone component. For the template of a component declared in an NgModule, pass no `imports`: `imports: []` reports every library class it uses as missing.
- **Inputs of a base class without source.** The catalog has no inputs that a class inherits from a base class that only exists as a `.d.ts`, see [Inputs from a base class without source](api/build-warnings.md#inputs-from-a-base-class-without-source). A missing required one or a wrong value of one goes unreported, and an unknown input on such a class is only a hint.
- **Hoisted dependencies.** The server looks for the catalogs of dependencies in the `node_modules` of the root only, so in a monorepo of npm or yarn workspaces whose app has an `angular.json` of its own, a library hoisted to a `node_modules` further up is not found.
- **Guides and config outside the library.** A changed guide outside the library's root, or a change to `ng-prism.config.ts` such as a new entry in `catalog.guides`, does not mark a workspace catalog stale, so run `prism-catalog` again after one.
