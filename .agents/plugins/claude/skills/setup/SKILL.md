---
name: setup
description: Use when setting up or configuring ng-prism (@ng-prism/core) in an Angular CLI or Nx workspace - ng add, ng-prism.config.ts, the prism and prism-build targets and their options, adding an official plugin (jsdoc, box-model, figma, perf, coverage, visual-regression), theming the styleguide, publishing a library without its @Showcase decorators, publishing a catalog of the library for AI coding agents (the prism-catalog target, catalog.guides, the @ng-prism/mcp server that reads it in apps), the prototype chat for designers (@ng-prism/prototype, ng-prism.prototype.ts), or upgrading ng-prism. Not for writing showcases (skill showcase) or plugins (skill write-plugin), and not for developing ng-prism itself.
---

# Setting up and configuring ng-prism

ng-prism adds a styleguide app to an Angular library. Its builder scans the library's `@Showcase` decorators and serves
or builds the app around them.

## The installed version decides

Read `version` in `node_modules/@ng-prism/core/package.json`. Where this skill and the installed package disagree, the
package is right:

- `NgPrismConfig`, the authoritative field list (only some fields carry JSDoc, the guides cover the rest):
  `node_modules/@ng-prism/core/dist/plugin/plugin.types.d.ts`.
- A field this skill names that those typings don't have is newer than the installed version: don't use it, suggest an
  update at most.
- Guides: `https://ng-prism.github.io/ng-prism/`, served as raw Markdown you can fetch directly, e.g.
  `https://ng-prism.github.io/ng-prism/guide/installation.md`. The pages for this skill are listed at the end.

## Install

Angular CLI, from the workspace root:

```bash
ng add @ng-prism/core --project <lib>
```

Nx: `npm i -D @ng-prism/core`, then `npx nx g @ng-prism/core:ng-add --project=<lib>`. Plain `ng add` needs an
`angular.json` and stops with this hint otherwise. If Nx reports `Cannot find target 'prism'` right afterwards, run
`npx nx reset`. Further options: `--port` (default 4400), `--zoneless`, `--catalog` (since 22.10; `ng add` asks, default
no; see Agent catalog).

What it adds, without overwriting existing files or path mappings:

- an app `<lib>-prism` next to the library (Nx: under `apps/` or `workspaceLayout.appsDir`) with `src/main.ts`,
  `src/index.html` and `tsconfig.app.json`
- on the library: the targets `prism` (`@ng-prism/core:serve`, port 4400) and `prism-build` (`@ng-prism/core:build`,
  output `dist/<lib>-prism`), both with `entryPoint` set to the library directory
- `ng-prism.config.ts` at the workspace root
- path mappings in `tsconfig.base.json` (or `tsconfig.json`): `ng-prism.config`, `prism-manifest/*` and `<lib>` for the
  library's barrel
- `ng-prism-cache/` in `.gitignore`: the generated manifest lives there, is rebuilt on every run and never edited
- the script `strip-showcase` and the devDependencies `highlight.js` and `ngx-highlightjs`
- with `--catalog`: the target `prism-catalog` on the library and the root script of the same name (see Agent catalog)

**Up to 22.5.0, check `entryPoint` right after `ng add`.** There a library without secondary entry points (no
`ng-package.json` without `dest` below its root) needs `entryPoint` to name its barrel file, the `lib.entryFile` of its
`ng-package.json` (e.g. `projects/<lib>/src/public-api.ts`), on both targets. With the directory, those versions find
no component and don't warn: the log says `Generated manifest with 0 component(s)`. Later versions read the barrel
from the directory's `ng-package.json`.

Run it with `ng run <lib>:prism` (dev server, rescans on change) or `ng run <lib>:prism-build` (static build); in Nx
with `npx nx run <lib>:prism`. Target options: `entryPoint` (library directory or its barrel, required), `prismProject`
(required), `libraryProject`, `libraryImportPath`, `configFile` (default `ng-prism.config.ts`, must be inside the
workspace), `cacheDir`, `port` (serve) and `outputPath` (build). Unknown options fail validation.

## ng-prism.config.ts

```ts
import { provideHttpClient } from '@angular/common/http';
import { defineConfig } from '@ng-prism/core/config';
import { jsDocPlugin } from '@ng-prism/plugin-jsdoc';

export default defineConfig({
    plugins: [jsDocPlugin()],
    appProviders: [provideHttpClient()],
    theme: { '--prism-primary': '#0f766e' },
    strictShowcase: true
});
```

The file is loaded twice: the builder imports it in Node, and the styleguide app imports it in the browser through
`main.ts`. Whatever it imports must load on both sides. In Node, only this file is transpiled and its imports resolve
the Node way, without tsconfig `paths`.

- `plugins`: official or your own (skill write-plugin).
- `appProviders`: providers for the whole styleguide app, where `@Showcase({ providers })` moved to.
- `pages`: custom pages declared in the config.
- `theme`, `darkTheme`, `lightTheme`: CSS custom property overrides (see Theming).
- `title`, `subtitle`, `logo: { light, dark }`, `buildInfo: { version, gitHash }`: the header. Since 22.7 the header is
  navy in both themes, so `logo.dark` is shown whenever it is set; a `title` is plain text, not in the brand gradient.
- `urlState` (default `true`) keeps the selection in the URL; `persistState` (default `true`) keeps state in
  sessionStorage across reloads.
- `a11y`: report path, `thresholds` (grade the header pill, navigation markers and gauges) and `gate` (since 22.7:
  the limits the build fails on; left out it is `thresholds`, `false` never fails, e.g. when CI gates on its own; the
  dev server only warns) for the accessibility audit (`api/ng-prism-config.md`).
- `colorScheme` (since 22.8): for a library whose theme hangs on a class or an attribute rather than on
  `prefers-color-scheme`, e.g. `colorScheme: { dark: { class: 'dark' }, light: { attributes: { 'data-mode': 'light' } } }`.
  While the tools menu's Simulate group emulates the color scheme Light or Dark, the shown component's host and the CDK
  overlay container get that class and those attributes, so `.dark .btn` and `:host-context(.dark)` follow. A theme
  keyed on `:root`, `html` or `body` can't be switched this way (it would switch the styleguide too). The attribute
  names `class`, `style` and `data-prism-sim` are left out with a console warning; avoid `data-theme`, which the
  styleguide still sets on `<html>` until 23.0. A library that themes through `prefers-color-scheme` needs nothing.
- `showcaseDefaults: { bg }` (since 22.8): the canvas background of every variant that declares no `bg`, e.g.
  `showcaseDefaults: { bg: 'light' }` for a library whose components are all designed against a light surface. Without
  it that is `dots` in the Playground and `transparent` in the Overview, in capture mode and in
  `window.__PRISM_MANIFEST__`. Only a fallback: a declared `bg`, a pick in the tools menu and a simulated color scheme
  beat it, and the pill doesn't call it recommended.
- `strictShowcase` (default `false`): a dropped `@Showcase` value fails the build instead of warning.
- `catalog: { guides, styles, setup, tokens }` (since 22.10, experimental): Markdown guides for the library's catalog,
  see Agent catalog; `styles`, global stylesheets as paths inside the published package
  (`['assets/fonts-bundled.css']`, a missing file is left out with a warning); `setup`, what an app provides at the top
  level, as references to exports of the library (`{ provider, from, args?: { name, from }[] }`, `from` an entry point;
  a name it doesn't export fails the target); `tokens`, the files with the library's design tokens, as paths inside the
  published package (`['assets/_tokens.scss']`, see Agent catalog). The styleguide ignores it.

`ui`, `appComponent`, `themeStylesheet` and `headless` are in the typings, but nothing has ever read them; they are
deprecated (removed in 23.0.0) and the build prints a notice while one is set. Don't use them, and suggest removing
them where a config has them.

## Official plugins

Each one installs with `ng add @ng-prism/plugin-<name>`, which adds the import and the call to `ng-prism.config.ts`
and skips a plugin that is already there. In Nx: `npm i -D @ng-prism/plugin-<name>`, then
`npx nx g @ng-prism/plugin-<name>:ng-add`. Import from the package name; the Angular build picks the browser half
itself. Keep the core and every plugin on the same version: plugins require `@ng-prism/core` `^<their version>-0`.

| Package                              | Call                                                                  | Adds                                                                                     |
| ------------------------------------ | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `@ng-prism/plugin-jsdoc`             | `jsDocPlugin()`                                                       | an API tab for every component, directive, service and pipe, from the code and its JSDoc |
| `@ng-prism/plugin-box-model`         | `boxModelPlugin()`                                                    | a Box Model panel with a canvas overlay                                                  |
| `@ng-prism/plugin-figma`             | `figmaPlugin({ designDiff?, accessToken? })`                          | a Figma embed; with `designDiff: true` a Design Diff panel                               |
| `@ng-prism/plugin-perf`              | `perfPlugin({ bundle?: { maxTreeDepth? } })`                          | a Performance panel                                                                      |
| `@ng-prism/plugin-coverage`          | `coveragePlugin({ coveragePath?, thresholds? })`                      | coverage panel, header badge, sidebar marker                                             |
| `@ng-prism/plugin-visual-regression` | `visualRegressionPlugin({ reportPath?, assetBaseUrl?, thresholds? })` | VRT report panel, header badge, sidebar marker                                           |

- **JSDoc, services and pipes:** a class with `@Showcase` and `@Injectable` or `@Service` is a service, one with
  `@Showcase` and `@Pipe` a pipe, and `jsDocPlugin()` draws the page of both (skill showcase, since 22.7.0).
  **Services and pipes need the plugin.** Without it, or without any other plugin whose view panel has
  `appliesTo: ['service']` (`['pipe']` for pipes, decided apart), the build leaves all services (pipes) out of the
  manifest and the sidebar and logs once, through the normal log and not as a warning:
  `ng-prism: <n> service(s) with @Showcase found, but no plugin shows services; add jsDocPlugin() from @ng-prism/plugin-jsdoc 22.7.0 or newer to ng-prism.config.ts to list them.`
  and, for pipes:
  `ng-prism: <n> pipe(s) with @Showcase found, but no plugin shows pipes; add jsDocPlugin() from @ng-prism/plugin-jsdoc 22.7.0 or newer to ng-prism.config.ts to list them.`
  When a user asks why a service or pipe is missing, look for that line first, then add the plugin
  (`ng add @ng-prism/plugin-jsdoc`). If `jsDocPlugin()` is already there, update `@ng-prism/plugin-jsdoc` to 22.7.0 or
  newer: an older one has no page for them. `strictShowcase` doesn't fail over either hint.
- **Figma:** the embed shows when the component sets `meta: { figma: '<Figma URL with node-id>' }` as a string on
  `@Showcase` itself. The Design Diff panel appears once a variant sets `meta.figma`: a URL with `node-id`, or
  `{ url, nodeId }`; a variant without its own value falls back to the component's `meta.figma`. It calls the Figma
  API from the browser, so `accessToken` becomes part of the styleguide app: never deploy a styleguide built with a
  personal token where others can open it. `process.env` doesn't work in the config, which also runs in the browser:
  keep the token in a gitignored `figma-token.local.ts` next to it, import it with the `.ts` extension and set
  `"rewriteRelativeImportExtensions": true` in the styleguide app's `tsconfig.app.json` (as for a plugin inside the
  repo, skill write-plugin).
- **Coverage** reads `coverage/coverage-summary.json` (Istanbul's `json-summary` reporter) at build time.
- **Visual regression** reads `vrt-report.json`, written by your own screenshot runner (`guide/visual-regression.md`).

## Theming

Theme values are CSS custom properties, set inline on `<html>`. The order: built-in tokens, the built-in dark or light
theme, `darkTheme` / `lightTheme`, then `theme`, which wins in both modes. Dark is the default; the user's choice is
stored in localStorage (`ng-prism-theme`) and set on `<html>` as `data-prism-theme="dark|light"` (since 22.8; the old
`data-theme` is deprecated, removed in 23.0): key styles of a component page or a plugin panel on `data-prism-theme`.
The main tokens: `--prism-primary` (text and indicators; overriding it alone also recolours the fills
`--prism-primary-fill`, `-fill-hover` and `--prism-toggle-on`), `--prism-on-primary`
(text on a fill; set it with a light primary of your own), `--prism-accent`, `--prism-bg`, `--prism-bg-surface`,
`--prism-bg-elevated`, `--prism-text`, `--prism-text-muted`, `--prism-border`, `--prism-success`, `--prism-warn`,
`--prism-danger`, `--prism-font-sans`, `--prism-font-mono`. The header is a navy brand band in both modes and renders
with the dark set, `darkTheme` included; a custom `title` replaces the wordmark and is shown in neutral text.
`--prism-brand-motion` (default `24s`) is the cycle of the header's slow brand light (glow swell, then a light along
the top edge); `'none'` in `theme` holds it still, and `prefers-reduced-motion` always does.
The canvas grounds `light`, `dark` and `transparent` do not follow the theme: `--prism-void-light` and
`--prism-void-dark` are fixed (`transparent` draws its checkerboard from the light one), and `--prism-void-light-text`
and `--prism-void-dark-text` are the text a component inherits on them.
`--prism-void-{light,dark}-{measure,overlay-bg,overlay-fg,overlay-muted,overlay-border,overlay-primary}` colour the
measurement and the overlays (tool rail, pills, rulers) on a ground. The defaults suit a near-black dark ground; a
mid-tone `--prism-void-dark` must at least change `--prism-void-dark-measure`, which fails on it. Floors and a worked
example: `guide/theming.md#base-tokens-theme-independent`.
Deprecated since 22.7 (removed in 23.0): `--prism-primary-from`, `--prism-primary-to`, `--prism-spectrum` and
`--prism-mark-nominal|attention|critical` (aliases of success, warn and danger; an override still carries over, with a
console warning). Don't suggest them in new config.

## Publishing the library

`@Showcase` does nothing at runtime, but the built library still imports `@ng-prism/core`, which its consumers don't
have. Strip the decorators after the build:

```bash
ng build <lib> && npm run strip-showcase    # runs ng-prism-strip dist/<lib>
```

In Nx, a target with `"command": "npx ng-prism-strip dist/<path>"` and `"dependsOn": ["build"]`. It rewrites `.js` and
`.mjs` files in place and can run twice. `@ng-prism/core` then stays a devDependency of the library. In code:
`createShowcaseStripTransformer()` or `stripShowcaseDecorators(source)` from `@ng-prism/core/transformer`. A library
that publishes a catalog runs `prism-catalog` between the build and the strip (see Agent catalog).

## Agent catalog

Since 22.10, experimental until 23.0.0: the format, the builder's options, `catalog` in the config and the tools of the
server may change in a 22.x minor release. The catalog is opt-in; without its target nothing changes.

A library can publish a catalog for AI coding agents in the apps that use it: a JSON file with every class that has
`@Showcase` (selector, import path, inputs with type, union values, default, `required` and transform, outputs, content
slots, forms support, parts, one usage example per variant with its imports, services and pipes with their API), plus
Markdown guides you write and usage rules derived from the code. In the app, the MCP server `@ng-prism/mcp` reads it,
and any agent (Claude Code, Copilot, Cursor, Codex) looks components up and checks its templates against it.

Set it up on a library, without overwriting what is there:

```bash
ng generate @ng-prism/core:catalog --project <lib>   # Nx: npx nx g @ng-prism/core:catalog --project=<lib>
```

It adds the target `prism-catalog` (`@ng-prism/core:catalog`, with `entryPoint`, `prismProject: <lib>-prism` and
`libraryProject`) and the root script `prism-catalog` (`ng run <lib>:prism-catalog`), and leaves the formatting of
`package.json` as it is. It copies `libraryImportPath`, `libraryProject` and `configFile` from the library's
`prism-build` or `prism` target where one sets them. `ng add @ng-prism/core --catalog` adds the same in a new setup, but
writes `package.json` anew, as it does for its other changes; no `ng update` migration adds it. The target takes the
options of `prism-build`, except that `prismProject` only names the folder of the copy in the cache, and `outputPath` is
the library's package folder (default: the `dest` of the `ng-package.json` at the library's root). It scans without
building the styleguide, always reads the component APIs, services and pipes, runs no plugin hooks, leaves the manifest
alone and has no watch mode.

**Import path.** Every `importPath` in the catalog, the `entry-points` rule and the import line of a `missing-import`
fix use `libraryImportPath`, so it has to be the name apps import the package by. Without it, the catalog builder takes
the `name` in the `package.json` at the library's root, then `libraryProject`. Check the `importPath`s of the first
catalog you write.

**Publish order.** ng-packagr empties the package folder when it builds, so the catalog comes after the build:

```bash
ng build <lib> && npm run prism-catalog && npm run strip-showcase
```

The script is the first library's: for a second library, use `ng run <lib>:prism-catalog` in its place.

In Nx, chain the targets in the library's `project.json` instead: `prism-catalog` gets `"dependsOn": ["build"]` and
`strip-showcase` `"dependsOn": ["prism-catalog"]`, so `npx nx run <lib>:strip-showcase` runs all three in order.

It writes `dist/<lib>/ng-prism/catalog.json` and `guides/`, and a copy with `catalog.local.json` to
`ng-prism-cache/<prismProject>/`, where the MCP server finds it for apps in the same workspace. The log has one line per
copy, `ng-prism: Wrote catalog with <n> component(s) … to <path>`. When the package folder does not exist yet, it writes
only the cache copy and logs `ng-prism: <folder> does not exist, so the catalog went to the cache only. …`. A `files`
list in the library's `package.json` has to include `ng-prism`. `prism` and `prism-build` write no catalog: run
`prism-catalog` again after a change (the MCP server marks a stale workspace catalog and names that command).

**Guides.** What the components alone don't tell an agent (which component fits which case, how they combine, pitfalls,
styling) goes into Markdown files listed in the config:

```ts
export default defineConfig({
    catalog: { guides: ['docs/agents/conventions.md'] }
});
```

Paths are relative to the config file's directory and must end in `.md`. A guide's id is its file name without `.md`
(two must not share one), its title its first `#` heading; it is copied to `ng-prism/guides/<id>.md`. A guide that is
not Markdown, can't be read or shares its file name stops the target before it writes anything. Libraries that share a
config share its guides; give each its own config through `configFile` for separate ones.

**Design tokens.** A library with design tokens lists the files that hold them, as paths inside the published package
like `styles`, so run the target after the build:

```ts
export default defineConfig({
    catalog: { tokens: ['assets/_tokens.scss', 'assets/theme.css'] }
});
```

Every custom property of a `.css` file is a token, per rule that sets it (`selector` says where, with the `@media`
condition in front), used as `var(--x)`. Every top-level variable of a `.scss` file is one, with the value Sass
resolves and the `@use` rule that loads the file in `use`, used as `<namespace>.$name`; variables the file only loads,
ones in blocks and private ones (`$-x`, `$_x`) are no tokens. A comment right above a token, with no blank line between
(a block comment inside the rule for CSS, `//` lines or a block comment for SCSS), is its `description`. Each has a
`kind` (`color`, `size`, `font`, `shadow`, `other`). An agent in an app reads them with the MCP server's `get_tokens`, and
its `search` finds them. An SCSS file needs `sass` in the workspace (`npm i -D sass`, an
optional peer of `@ng-prism/core`): without it the target stops and says so. A path that is not in the package folder, a
file that is not `.css` or `.scss`, and one that Sass cannot compile are left out with a warning.

`strictShowcase` fails `prism-catalog` too, and counts the diagnostics of services and pipes there even when no plugin
shows them, since the catalog always reads them.

**In apps.** The ng-prism Claude Code plugin starts `@ng-prism/mcp` itself. For Copilot (VS Code and CLI), Cursor,
Codex and the other clients, the setup per tool is in `guide/agent-catalog.md#set-up-the-mcp-server`; the server needs
Node.js ^22.22.3, ^24.15.0 or >= 26 and no `@ng-prism/core` in the app. It finds the app from the folder it starts in,
going up to the nearest `angular.json` or `nx.json`, else the nearest `package.json`, so a client started in a subfolder
works; `--root <dir>` sets the folder as given. When `list_libraries` warns that the root has no `package.json`,
`angular.json` or `nx.json`, the client was started outside the app: start it in the app, or pass `--root`.

## Prototypes for designers

Since 22.10, experimental until 23.0.0. `@ng-prism/prototype` is a second MCP server, for designers who work in Claude
Desktop: they describe a screen, and it is shown live in the chat, compiled with the app's own Angular compiler and
built from the components of the app and of its libraries, with the `styles`, `setup` and `tokens` of their catalogs.
It runs in the checkout of an Angular CLI workspace (an `angular.json`, no Nx yet) with Angular 20 or later and uses
libraries from npm that publish a catalog. The app needs `npm i -D @ng-prism/prototype` and no `@ng-prism/core`.

Claude Desktop starts it from `claude_desktop_config.json` (Settings, Developer, Edit Config), with absolute paths:
Claude Desktop does not know the Node of nvm, fnm or Volta, so `command` is what `which node` prints.

```json
{
    "mcpServers": {
        "ng-prism-prototype": {
            "command": "/Users/anna/.nvm/versions/node/v22.22.3/bin/node",
            "args": ["/Users/anna/work/acme-app/node_modules/@ng-prism/prototype/dist/bin.js", "--root", "/Users/anna/work/acme-app"]
        }
    }
}
```

`--root` is the folder of the `angular.json`; `--project <name>` picks the application when it has several. Node.js
^22.22.3, ^24.15.0 or >= 26. After a restart of Claude Desktop, asking for a button shows the view with `ng-prism` in
its bar.

Claude looks at each version in a preview before the designer does (`preview_prototype`), in the same browser as the
frames, headless: Google Chrome, else Playwright's Chromium. Without one the server goes on, and the designer gets
versions that Claude never looked at, so install one (`npx playwright-core install chromium` in the app). Designers
choose Opus in the model menu of the chat for prototypes: the guidance and the previews were tested with it.

**`ng-prism.prototype.ts`** in the app's root is optional. It holds what a prototype needs at the top level, as the
app has it, and fakes what needs a network, since a prototype has none:

```ts
import { provideRouter } from '@angular/router';
import type { PrototypeConfig } from '@ng-prism/prototype';

export default {
    providers: [provideRouter([])],
    styles: ['src/styles.scss'],
    scan: { exclude: ['src/app/legacy/**'] }
} satisfies PrototypeConfig;
```

- `providers`: real code, compiled with every prototype, after the `setup` of the libraries' catalogs. A mistake in the
  file fails every prototype.
- `styles`: global stylesheets relative to the app root; default the `styles` of the build target. `styles: []` loads
  none of the app's own.
- `scan: { exclude }`: globs relative to the app root for the app's own components the scan leaves out.
- `frame: { url, redact }`: the page of the running app that the server opens in Chrome for the designer to take as a
  frame (a page a prototype is shown in), and `redact` rules (`{ pattern, flags?, replacement }` or
  `{ selector, replacement }`) applied to its text when it is taken. A pattern sees each text node on its own, so a
  name split across elements (`Max <b>Mustermann</b>`) needs a selector rule. Without Google Chrome, the window is
  Playwright's Chromium: `npx playwright-core install chromium` in the app.

The server reads `styles`, `frame` and `scan` without running the file, so they must be literals: the default export is
an object literal (`satisfies PrototypeConfig` is fine, `defineConfig(...)` or a variable is not), and those three hold
no constant, import, call, spread, shorthand property or `${}` template. A mistake shows in the chat; the next request
prepares the app again, without a restart.

A prototype writes its inline `styles` in the build target's `inlineStyleLanguage` when angular.json sets one, else in
SCSS or Sass when the component schematic (`@schematics/angular:component` `style`) writes such files, else in plain
CSS, where SCSS fails its compile and an SCSS token is written as its value with the token in a comment.

When a designer's Claude does not know a library's components, that library publishes no catalog or is not in the
app's `dependencies` or `devDependencies`. Components of the workspace's own libraries read from their sources are left
out. The designer's setup, frames, the limits of the stage and what stays local are in `guide/prototypes.md`.

## Upgrading

- ng-prism's major version follows Angular's. A breaking change within one Angular major ships as a minor release,
  with a deprecation first and the removal in the next major where it can be deprecated. One that cannot, such as a
  union type that gains a member, ships in the minor release itself and is listed in `guide/upgrade-notes-22.md`. 22.x
  supports Angular 20 to 22.
- 22.7.0 is such a release. A class with `@Showcase` and `@Injectable`, `@Service` or `@Pipe` but no component-only
  field leaves `components`, `__PRISM_MANIFEST__` and `onComponentScanned`; it is listed as a service or a pipe with
  `jsDocPlugin()` 22.7.0 or newer. Code that narrows a `NavigationItem` by `kind` needs a `'service'` and a `'pipe'`
  branch. 22.7.0 also brings a new palette and look: `--prism-primary` is the text role and fills read
  `--prism-primary-fill`, the `--prism-mark-*`, `--prism-spectrum` and `--prism-primary-from/-to` tokens are deprecated
  (the build names any override of them), and `PanelBadge.variant` gives way to `kind`. See
  `guide/upgrade-notes-22.md#upgrading-to-2270`.
- 22.8.0 changes nothing in a config. A component on `light`, `dark` or `transparent` now inherits the text colour of
  its ground (`--prism-void-light-text`, `--prism-void-dark-text`) in both themes, so an icon in `currentColor` changes
  with it: record the baselines of the affected variants again, those without a `bg` included (a capture resolves them
  to `transparent`). A colour workaround on `.demo-wrap` or `.cell__mount` in a global stylesheet no longer takes
  effect: delete it, or move its colour to those two tokens. A `@Showcase` that declares `bg: 'checker'` has to
  change: the value is removed and the build drops it with a warning. `ng update @ng-prism/core` rewrites it to
  `'transparent'` (a checkerboard that is light in both themes and see-through in a capture) on the class and its
  inline variants, and a visual regression baseline taken on `checker` needs recording again. `data-theme` on `<html>`
  is deprecated: replace it with `data-prism-theme` in the styleguide app's own styles and scripts (an attribute can't
  warn, so search for it). The tools menu's first group is called Background now and its button
  `Background, state, zoom, width and simulate`, which matters only to end-to-end tests that find them by name. See
  `guide/upgrade-notes-22.md#upgrading-to-2280`.
- 22.10.0 changes nothing in a config: the catalog (`prism-catalog`), the MCP server `@ng-prism/mcp` and the prototype
  chat `@ng-prism/prototype` are opt-in and experimental until 23.0.0. A library that sets `catalog.tokens` with an
  `.scss` file needs `sass` (an optional peer of the core). See `guide/upgrade-notes-22.md#upgrading-to-22100`.
- Update the core and all plugins in one call: `ng update @ng-prism/core @ng-prism/plugin-jsdoc …`.
- The migrations to v22 (manifest moved to `ng-prism-cache/`, `.ng-prism/` renamed) read `angular.json` only; in an Nx
  workspace apply them by hand following `guide/migration-v22.md`. They need Angular CLI 22 and a Node version it
  supports.

## Guides

- `guide/installation.md`, `guide/configuration.md`, `api/ng-prism-config.md`, `api/builders.md`
- `plugins/overview.md` and one page per plugin (`plugins/jsdoc.md`, `plugins/figma.md`, …)
- `guide/theming.md`, `guide/styleguide-ui.md#simulate` (what `colorScheme` serves), `guide/library-publishing.md`,
  `guide/upgrade-notes-22.md`, `guide/migration-v22.md`
- `guide/agent-catalog.md` (catalog, guides, MCP server setup and tools), `api/catalog-format.md`
- `guide/prototypes.md` (the prototype chat for designers), `api/prototype-config.md` (`ng-prism.prototype.ts`)
