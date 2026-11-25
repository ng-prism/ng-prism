# PrototypeConfig

> **Experimental until 23.0.0: it may change in a 22.x minor release.** This covers `PrototypeConfig`, `RedactRule` and the rules for reading `ng-prism.prototype.ts`.

The object that `ng-prism.prototype.ts` exports as its default (since 22.10.0): the optional configuration of an app for [`@ng-prism/prototype`](guide/prototypes.md), the server with which designers build prototypes from the app's components in Claude Desktop. This page is the reference for every field: its type, its default and its rules. [Prototypes](guide/prototypes.md) shows how a prototype is made and what the global setup of an app looks like in practice.

The file is optional. When it exists, it is in the root of the app, the folder of its `angular.json`:

```typescript
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, withDisabledInitialNavigation } from '@angular/router';
import type { PrototypeConfig } from '@ng-prism/prototype';

export default {
    providers: [provideRouter([], withDisabledInitialNavigation()), provideHttpClient()],
    styles: ['src/styles.scss'],
    scan: { exclude: ['src/app/legacy/**'] }
} satisfies PrototypeConfig;
```

`PrototypeConfig` and `RedactRule` are types, exported from `@ng-prism/prototype`. Import them with `import type`.

```typescript
interface PrototypeConfig {
    providers?: unknown[];
    styles?: string[];
    frame?: { url?: string; redact?: RedactRule[] };
    scan?: { exclude?: string[] };
}

type RedactRule = { pattern: string; flags?: string; replacement: string } | { selector: string; replacement: string };
```

An app without the file gets the defaults of each field below. A field the file does not set has its default too.

## Literal values

The server reads `styles`, `frame` and `scan` **without running the file**: it parses the TypeScript and takes the values from the syntax tree, so that it can scan the app and build the styles before any code of the app has run. `providers` is the one field that is real code: it is compiled together with every prototype.

So the file has to be written like this:

- **The default export is an object literal**, `export default { … }`. It may be followed by `satisfies PrototypeConfig` or `as PrototypeConfig`, or wrapped in parentheses. A call such as `defineConfig({ … })` or a variable (`export default config`) is an error.
- **`styles`, `frame` and `scan` hold literals only:** strings (a template literal without `${}` counts), numbers, `true`, `false`, `null`, and arrays and objects of those. A `const`, an imported value, a call, `undefined`, a spread, a shorthand property (`{ scan }`) and a template literal with `${}` in it are errors.
- **The top-level object has no spread and no computed key.** A key that is neither `providers`, `styles`, `frame` nor `scan` is ignored, whatever its value.

A value that breaks the rule is an error with the line and the code. The server answers every request for a prototype with it until it is fixed:

```
`styles` must be written as literal values: the server reads them without running ng-prism.prototype.ts (line 4: paths).
```

The shape of a value is checked as well: a field of the wrong type, a `frame.redact` rule with both a `pattern` and a `selector` or with neither, a `replacement` that is no string, and a `pattern` that is no regular expression are errors that name the field, such as `ng-prism.prototype.ts: frame.redact[0] needs a pattern or a selector, and not both.`

Once the file is fixed, the next request of the designer prepares the app again, without a restart.

## `providers`

**Type** `unknown[]` · **Default** `[]`

The global setup of the app for every prototype, such as the router, translations, a store or interceptors with fake data: `Provider` and `EnvironmentProviders` of the app's Angular, as in the `providers` of `bootstrapApplication`. The array is typed `unknown[]` only so that `@ng-prism/prototype` needs no Angular types of its own.

A prototype is its own Angular application, bootstrapped with these providers in this order:

1. The global error listeners, when the app's Angular has them.
2. Change detection as in the app: zone-based when the `polyfills` of its build target load `zone.js`, as a package or through a file such as `src/polyfills.ts`, otherwise zoneless.
3. The `setup` of every library's catalog, see [Agent Catalog](guide/agent-catalog.md#styles-and-setup-for-prototypes).
4. The `providers` of this file.
5. The `providers` the prototype exports itself, `export const providers = [...]`, which hold fakes for that one prototype.

The file is compiled with each prototype, so it may import the app's own code. A mistake in it fails every prototype, and the message names the file and the line. A call that needs a network does not work in a prototype, see [Prototypes: Limits](guide/prototypes.md#limits): give the app's HTTP calls an interceptor with fake data, and a store its starting state. The guide has a [file with the four usual cases](guide/prototypes.md#global-setup-of-the-app): a router without routes, ngx-translate with one language, an NgRx store and an HTTP interceptor.

## `styles`

**Type** `string[]` · **Default** the `styles` of the build target of the application in `angular.json`

The global stylesheets of the prototypes: paths relative to the app root, with forward slashes, or, as in `angular.json`, a file of a package such as `@angular/material/prebuilt-themes/azure-blue.css`, found in the `node_modules` of the app, or through the `exports` of the package, when no file has that path below the app root. Setting it **replaces** the build target's list, and `styles: []` loads none of the app's own. A stylesheet that the build target loads with `inject: false` is no part of the default, since the page does not load it either.

Stylesheets are loaded after those of the libraries (the `styles` of each catalog), in the order given:

- A `.css` file is taken as it is.
- Any other file is compiled with Sass, with the `stylePreprocessorOptions.includePaths` of the build target, the `node_modules` of the app and the `pkg:` URLs of its packages: a `.sass` file as indented Sass, every other extension as SCSS. So `.css`, `.scss` and `.sass` are what is supported. A Less or Stylus file is not recognised as such: Sass reads it as SCSS, leaves it out with a warning when it does not compile, and compiles it as it stands when its syntax happens to be valid SCSS.
- A CSS `@import`, in a `.css` file or left by Sass for a `.css` file or a `url()`, is inlined as the Angular CLI does it: found next to the stylesheet, else as a file of a package (with or without `~`, through the `exports` of the package too), else in the include paths, and kept under its media query, `supports()` and `layer`. One of a remote address, or one found nowhere, is left out with a warning that names it.
- Images and fonts a stylesheet refers to with `url()` are inlined as `data:` URLs, up to 256 KiB per image and 512 KiB per font, each found next to the stylesheet that refers to it, an imported one included. A larger one is left out, and one warning counts them.
- A stylesheet that is missing or does not compile is left out with a warning, and the others are still used.

The warnings appear once, in the first result of the first prototype.

```typescript
export default {
    // Only the theme of the design system, instead of the `styles` of the build target.
    styles: ['node_modules/@acme/ui/assets/theme.css']
} satisfies PrototypeConfig;
```

## `frame`

**Type** `{ url?: string; redact?: RedactRule[] }` · **Default** `{ redact: [] }`

The frame is a page of the running app that a prototype is shown in, in place of an area of it. The designer takes it in a Chrome window that the server opens (the tool `open_frame_browser`), the installed Google Chrome or else Playwright's Chromium (`npx playwright-core install chromium`). The shape:

- **`url`** is the page that window opens, the staging system for instance. A string. Without it, the designer goes to the app by hand.
- **`redact`** is a list of replacements for the text of the page, applied in the browser when the page is taken, before it is stored and before the designer sees it in the chat: each is a [`RedactRule`](#redactrule).

How a designer takes a frame, picks its area and renders a prototype into it, and what a frame leaves out, is in [Prototypes › Frames](guide/prototypes.md#frames), with examples of redaction in [Set up frames](guide/prototypes.md#set-up-frames).

### `RedactRule`

One of two forms:

- `{ pattern, flags?, replacement }`: `pattern` is the source of a regular expression, with `flags` as in `new RegExp(pattern, flags)`; every match is replaced (the `g` flag is added). A `pattern` that is no valid regular expression is an error. Write a backslash twice, since it is a string: `'Max \\w+'`. It is applied to each text node of the page on its own, to the attributes `alt`, `title`, `placeholder`, `value`, `aria-label`, `aria-description` and `aria-valuetext`, and to the page's address. A text split across elements (`Max <b>Mustermann</b>`) is no match: use a `selector` rule. Other attributes stay as they are, the `href` of a link (a `mailto:` address, say) and `data-*` attributes included: they stay in the frame on the designer's machine and in the chat, and never reach the model.
- `{ selector, replacement }`: `selector` is a CSS selector, a non-empty string, whose elements get the replacement as their whole content, as text. Their attributes stay as they are. A `selector` that the browser cannot parse would redact nothing, so the page is not taken at all: the guide bar names the rule, and no frame is stored.

A rule has a `pattern` or a `selector`, and not both. `replacement` is a string, and an empty one removes the text.

```typescript
export default {
    frame: {
        url: 'https://staging.example.com',
        redact: [
            { pattern: 'Max \\w+', replacement: 'Name' },
            { selector: '[data-test="email"]', replacement: 'name@example.com' }
        ]
    }
} satisfies PrototypeConfig;
```

## `scan`

**Type** `{ exclude?: string[] }` · **Default** `{ exclude: [] }`

What the scan of the app's own components leaves out. The scan reads every component, directive and pipe in the program of the build target's `tsconfig` and gives each the import path a prototype needs, see [Scanner › App scan](architecture/scanner.md#app-scan).

- **`exclude`** lists globs relative to the app root, with forward slashes, such as `src/app/legacy/**`. They are matched with [picomatch](https://github.com/micromatch/picomatch), dotfiles included. A file that matches is left out entirely: its classes are not listed, and its NgModules do not count.

Use it for code that no prototype should use, such as a legacy area or a folder of generated files. A change to `exclude` makes the server scan the app again at the next start.

```typescript
export default {
    scan: { exclude: ['src/app/legacy/**', 'src/**/*.generated.ts'] }
} satisfies PrototypeConfig;
```

## Command line

The server is started with the `ng-prism-prototype` command, which is the `dist/bin.js` of the package:

```
ng-prism-prototype [--root <dir>] [--project <name>]
```

| Option             | Default                                                                                      | Description                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `--root <dir>`     | The nearest folder from the current one upwards with an `angular.json`, else the current one | The Angular CLI workspace of the app. A folder that does not exist ends the command. |
| `--project <name>` | The only application of `angular.json`                                                       | The application to prototype in. Needed when the workspace has more than one.        |
| `--help`           |                                                                                              | Prints the usage.                                                                    |

Both options also take the form `--root=<dir>`. Anything else ends the command with the usage. How Claude Desktop starts it is under [Prototypes: Add the server to Claude Desktop](guide/prototypes.md#add-the-server-to-claude-desktop).

**Guide:** [Prototypes](guide/prototypes.md)
