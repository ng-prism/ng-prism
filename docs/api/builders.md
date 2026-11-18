# Builders

`@ng-prism/core` ships three Angular builders: `serve` for the dev server, `build` for a production build, and `catalog`, which writes the [catalog](guide/agent-catalog.md) of a library for coding agents. `serve` and `build` scan the library, run the plugins' build hooks and write the manifest, then hand over to the styleguide app's own targets; `catalog` scans the library and writes a JSON file, without the styleguide. `ng add @ng-prism/core` sets them up as the targets `prism`, `prism-build` and, when you ask for it, `prism-catalog` of the library, see [Installation](guide/installation.md). How the pipeline works inside is under [Build Pipeline](architecture/pipeline.md).

Run the library's targets, not the styleguide app's own `serve` and `build`: those skip the scan, so the app builds against the last manifest, or fails without one.

```bash
ng run my-lib:prism            # dev server on :4400
ng run my-lib:prism-build      # production build
ng run my-lib:prism-catalog    # the catalog for coding agents
npx nx run my-lib:prism        # the same in an Nx workspace
```

## serve

`@ng-prism/core:serve`, the `prism` target:

```json
"prism": {
  "builder": "@ng-prism/core:serve",
  "options": {
    "entryPoint": "projects/my-lib",
    "prismProject": "my-lib-prism",
    "libraryProject": "my-lib",
    "port": 4400
  }
}
```

1. Loads the config, scans the library and writes the manifest. An error here stops the builder before the dev server starts, see [Build Warnings](api/build-warnings.md#how-messages-look).
2. Starts watching the library, and rescans after a change, see [Watching and reloading](#watching-and-reloading).
3. Runs the `serve` target of [`prismProject`](#prismproject) with [`port`](#port).

It stops when the dev server stops. A report that breaks [`a11y.gate`](api/ng-prism-config.md#a11y) only prints a warning here, so that a stale local report cannot keep the dev server from starting.

In an Nx workspace the target lives in the library's `project.json` under `targets`, with `executor` instead of `builder`.

## build

`@ng-prism/core:build`, the `prism-build` target:

```json
"prism-build": {
  "builder": "@ng-prism/core:build",
  "options": {
    "entryPoint": "projects/my-lib",
    "prismProject": "my-lib-prism",
    "libraryProject": "my-lib",
    "outputPath": "dist/my-lib-prism"
  }
}
```

It loads the config, scans the library and writes the manifest once, then runs the `build` target of [`prismProject`](#prismproject) in its default configuration, with [`outputPath`](#outputpath) when it is set, and ends with that build's result. It fails when [`strictShowcase`](api/ng-prism-config.md#strictshowcase) is on and the scan dropped a value, when the a11y report breaks [`a11y.gate`](api/ng-prism-config.md#a11y), and when a plugin's build hook throws.

## catalog

`@ng-prism/core:catalog`, the `prism-catalog` target (since 22.10.0). **Experimental** until 23.0.0, its options included: they may change in a 22.x minor release.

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

The [`catalog` schematic](guide/agent-catalog.md#in-an-existing-workspace) writes the target with these options and takes `libraryImportPath`, `libraryProject` and `configFile` over from the library's `prism-build` or `prism` target, where one of them sets it.

The builder loads the config and scans the library as `build` does, then writes the library's [catalog](guide/agent-catalog.md) instead of building the styleguide:

- It reads the API of every component and directive, and every service and pipe, whatever the plugins in the config use. The messages about services and pipes therefore appear in its run, see [Services and pipes](api/build-warnings.md#services-and-pipes).
- It runs no plugin hooks and does not write the manifest, so a running `prism` does not rebuild.
- It writes `catalog.json` and the guides of [`catalog.guides`](api/ng-prism-config.md#catalog) into `ng-prism/` of the library's package folder: [`outputPath`](#outputpath), else the `dest` of the `ng-package.json` at the library's root. Only when that folder exists, so run it after the library's build, which empties the folder, see [Publish it with the package](guide/agent-catalog.md#publish-it-with-the-package).
- It checks [`catalog.styles`](api/ng-prism-config.md#catalog) against the package folder and [`catalog.setup`](api/ng-prism-config.md#catalog) against what the library's entry points export, and writes both into `catalog.json`, see [Styles and setup for prototypes](guide/agent-catalog.md#styles-and-setup-for-prototypes).
- It reads the design tokens from the files of [`catalog.tokens`](api/ng-prism-config.md#catalog) in the package folder, CSS custom properties and top-level SCSS variables, and writes them into `catalog.json`, see [Design tokens](guide/agent-catalog.md#design-tokens). An SCSS file needs `sass` in the workspace.
- It always writes the same files, and `catalog.local.json`, into `<cacheDir>/<prismProject>/`, where `@ng-prism/mcp` finds the catalog in the workspace.
- In both places it first deletes the `guides/` it wrote before, so a guide the config no longer lists is not published.

It fails, and writes nothing, when [`strictShowcase`](api/ng-prism-config.md#strictshowcase) is on and the scan dropped a value, when `entryPoint` resolves to no entry file, when a guide cannot be used, when a `catalog.styles` or `catalog.tokens` path leaves the package, when `catalog.tokens` lists an SCSS file and `sass` is not installed, and when `catalog.setup` names an entry point or an export that the library does not have. It has no watch mode: run it again after a change. Its messages are under [Build Warnings › Catalog](api/build-warnings.md#catalog), the format of the file under [Catalog Format](api/catalog-format.md).

## Options

The three builders take the same options, except `port` (`serve` only) and `outputPath` (`build` and `catalog`, each with its own meaning). Paths are relative to the workspace root.

### `entryPoint`

**Type** `string` · **Required** · `serve`, `build` and `catalog`

The library to scan: its directory or its barrel file, such as `projects/my-lib` or `projects/my-lib/src/public-api.ts`. `ng add` writes the library's root directory.

The scan reads the secondary entry points first, then the primary one:

- **Secondary entry points:** every `ng-package.json` without `dest` at or below the library root. Each names its entry file as `lib.entryFile`, `public-api.ts` when the field is missing, and its import path is [`libraryImportPath`](#libraryimportpath) plus its directory, such as `my-lib/atoms`.
- **Primary entry point:** a file `entryPoint` is the primary entry file itself. A directory names it as `lib.entryFile` in its `ng-package.json`, ng-packagr's default `src/public_api.ts` when the field is missing.
- **Library root:** a directory `entryPoint` is the root. A file is first resolved upward to the nearest `ng-package.json`, whose directory is the root. Without one above it, the file is the only entry point.

A component the primary entry point re-exports from a secondary one keeps the secondary's import path. When nothing resolves to an entry file, the build warns, see [No entry file](api/build-warnings.md#no-entry-file). What the scan reads in these files is under [What the Scanner Reads](guide/scanner-reads.md).

### `prismProject`

**Type** `string` · **Required** · `serve`, `build` and `catalog`

The Angular project of the styleguide app, `<library>-prism` after `ng add`. The builders run its `serve` or `build` target, the manifest goes to `<cacheDir>/<prismProject>/prism-manifest.ts`, and `main.ts` imports it as `prism-manifest/<prismProject>`. For `catalog` it only names the folder of the catalog's copy, `<cacheDir>/<prismProject>/`.

### `libraryProject`

**Type** `string` · **Default** none · `serve`, `build` and `catalog`

The Angular project of the library. Only used as the fallback for [`libraryImportPath`](#libraryimportpath).

### `libraryImportPath`

**Type** `string` · **Default** `libraryProject`, then `prismProject`; for `catalog` first the `name` in the library's `package.json` · `serve`, `build` and `catalog`

The module specifier the manifest imports the library's components from, such as `@acme/ui`. A secondary entry point adds its directory to it. The styleguide app has to resolve it, through a path mapping in `tsconfig.json` (which `ng add` adds for the library) or an installed package.

In the catalog it is the `importPath` of the primary entry point, the name apps import the package by. Without the option, `catalog` takes the `name` in the `package.json` at the library's root, then `libraryProject`, then `prismProject`. When the library's root has no `package.json`, the import path is also the library's `name`. It only labels the entry points: the scan reads the entry files themselves, whatever the import path.

### `configFile`

**Type** `string` · **Default** `'ng-prism.config.ts'` · `serve`, `build` and `catalog`

The config file the builder loads, see [NgPrismConfig](api/ng-prism-config.md). It has to be inside the workspace, otherwise the build stops with an error. When the file does not exist, the build runs with an empty config. The styleguide app imports the config separately, through the `ng-prism.config` path mapping in `tsconfig.json`, so a config somewhere else needs that mapping changed too. The paths in [`catalog.guides`](api/ng-prism-config.md#catalog) are relative to its directory.

### `cacheDir`

**Type** `string` · **Default** `<workspaceRoot>/ng-prism-cache` · `serve`, `build` and `catalog`

Where the manifest goes: `<cacheDir>/<prismProject>/prism-manifest.ts`. A relative path resolves against the workspace root. The `prism-manifest/*` path mapping in `tsconfig.json` has to point there too, see [Build Pipeline](architecture/pipeline.md#manifest-output-location). Useful for CI sandboxes. `catalog` writes the catalog's copy for the workspace to `<cacheDir>/<prismProject>/catalog.json`, and `@ng-prism/mcp` reads the option from the target to find it there.

### `port`

**Type** `number` · **Default** `4400` · `serve` only

The port of the dev server. It is passed to the styleguide app's `serve` target and wins over the port set there.

### `outputPath`

**Type** `string` · `build` and `catalog`, each with its own meaning

- **`build`**: where the production build goes. It replaces the app target's `outputPath` with `{ "base": <outputPath>, "browser": "" }`. Default: the `outputPath` of the styleguide app's `build` target. `ng add` writes `dist/<prismProject>`.
- **`catalog`**: the library's package folder, such as `dist/my-lib`. The catalog goes to `<outputPath>/ng-prism/catalog.json`, next to its guides, and only when the folder exists. Default: the `dest` of the `ng-package.json` at the library's root. Without either, the catalog goes to the cache only.

## The styleguide app target

`ng add` adds the styleguide app as a project of its own, with standard Angular targets that `serve` and `build` run:

```json
"my-lib-prism": {
  "projectType": "application",
  "root": "projects/my-lib-prism",
  "sourceRoot": "projects/my-lib-prism/src",
  "architect": {
    "build": {
      "builder": "@angular-devkit/build-angular:application",
      "options": {
        "outputPath": { "base": "dist/my-lib-prism", "browser": "" },
        "index": "projects/my-lib-prism/src/index.html",
        "browser": "projects/my-lib-prism/src/main.ts",
        "tsConfig": "projects/my-lib-prism/tsconfig.app.json",
        "styles": ["node_modules/highlight.js/styles/base16/solarized-dark.min.css"],
        "polyfills": ["zone.js"],
        "allowedCommonJsDependencies": ["highlight.js", "axe-core"],
        "preserveSymlinks": true
      },
      "configurations": {
        "production": {
          "outputHashing": "all"
        },
        "development": {
          "outputHashing": "none",
          "optimization": false,
          "sourceMap": true
        }
      },
      "defaultConfiguration": "production"
    },
    "serve": {
      "builder": "@angular-devkit/build-angular:dev-server",
      "options": {
        "buildTarget": "my-lib-prism:build:development",
        "port": 4400,
        "hmr": true,
        "liveReload": true
      }
    }
  }
}
```

- **Builder package:** `@angular/build` when it is a direct dependency of the workspace, as in Nx and newer Angular workspaces, otherwise `@angular-devkit/build-angular`. Both have the same `:application` and `:dev-server` builders.
- **`outputHashing`** is only in the `production` configuration. Hashed file names are for cache-busting in production and do not work with HMR; the dev server says `Hot Module Replacement (HMR) is disabled because the 'outputHashing' option is set to 'all'.` when hashing is on.
- **`development`** turns hashing and optimization off and source maps on, and the `serve` target builds with it.
- **`polyfills`** is `[]` for a workspace set up with `--zoneless`, see [Installation](guide/installation.md#zoneless-mode-optional-recommended).
- **`main.ts`** passes the manifest and the config to `providePrism()`. Its `import.meta.hot` hook for the manifest only runs where a dev server delivers a module update, which Angular 22's does not do for the manifest, see [Watching and reloading](#watching-and-reloading).

## Watching and reloading

`serve` watches three places and rescans when something in them changes:

| Watched                                                                                                 | What triggers a rescan                         |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| The [`entryPoint`](#entrypoint) directory, or the directory of the entry file, with everything below it | A `.ts` file that is added, changed or removed |
| The [config file](#configfile), when it exists as `serve` starts                                        | A change                                       |
| The [a11y report](api/ng-prism-config.md#a11y) that `a11y.reportPath` names                             | A new or changed report                        |

`node_modules` and `.git` are left out. The report's path is read again after every rescan, so a new `reportPath` takes effect, and a report in a directory that does not exist yet is watched from the next rescan on. Changes within 50 ms make one rescan, and a change during a rescan makes one more afterwards.

| Edit                                                     | ng-prism                                        | Angular dev server                |
| -------------------------------------------------------- | ----------------------------------------------- | --------------------------------- |
| A `.ts` file of the library (a component, a `@Showcase`) | Rescan; the manifest is written when it changed | Rebuild                           |
| A stylesheet, an `.html` template, an `.svg`             | Nothing                                         | Rebuild                           |
| `ng-prism.config.ts`                                     | Rescan                                          | Rebuild                           |
| The a11y report                                          | Rescan                                          | Rebuild when the manifest changed |

A rescan writes the manifest only when its content changed. The dev server then rebuilds the app and, with `liveReload` on, reloads the page, and ng-prism restores the component, variant, view and control values, see [Links & State](guide/url-state.md). Any other change reloads the page or updates it in place, as the dev server decides.

The `main.ts` that `ng add` writes also has an `import.meta.hot` hook that would swap a new manifest into the running app with [`enablePrismHmr()`](api/services.md#enableprismhmr), without a reload. It only runs where the dev server delivers a module update for the manifest. Angular 22's dev server sends a module update only when nothing but stylesheets changed, and a full reload otherwise, so under `ng run my-lib:prism` the page reloads.

Keep `liveReload: true` on the styleguide app's `serve` target, as `ng add` writes it, so the dev server reloads the page by itself after a rebuild, the new manifest included. With `liveReload: false` nothing reloads and you reload by hand, which only helps when you want to look at something between two edits.

A rescan that fails, such as one stopped by [`strictShowcase`](api/ng-prism-config.md#strictshowcase), logs the error, and the previous manifest stays in place, see [A re-scan failed](api/build-warnings.md#a-re-scan-failed). A problem in a variant's template is no such failure: the variant loses its composition with a warning, and the rest of the manifest is updated. An error that only Angular finds in the generated manifest shows in the dev server's overlay, see [An Angular error in the generated manifest](api/build-warnings.md#an-angular-error-in-the-generated-manifest).

Two edits do not trigger a rescan:

- A secondary entry point outside the watched directory, when `entryPoint` is a file in `src/` and the secondary entry points sit next to `src/`.
- A base class in another library behind a path mapping. It is read on every rescan, but editing it does not start one, see [What the Scanner Reads](guide/scanner-reads.md#watch-mode-across-libraries).

The next change inside the watched directory, or a restart, picks them up.

## Related

- [Installation](guide/installation.md): `ng add`, Nx and a manual setup.
- [NgPrismConfig](api/ng-prism-config.md): the config file the builders load.
- [Build Warnings](api/build-warnings.md): every message the builders print.
- [Build Pipeline](architecture/pipeline.md): what the builders do inside, the manifest's location and the path mappings.
