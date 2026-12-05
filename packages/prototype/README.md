# @ng-prism/prototype

MCP server for designers who work in Claude Desktop. They describe a screen in the chat, and the server compiles it with the Angular compiler of the app it is started in, with the app's own components and the components of its libraries, and shows the result live in the chat. It runs on stdio and uses no AI itself.

> **Experimental until 23.0.0.** The tools, the view and the config file may change in a 22.x minor release.

## Start

Add the package to the app as a dev dependency, `npm i -D @ng-prism/prototype`, and put the server into the config of Claude Desktop (`claude_desktop_config.json`, under **Settings**, **Developer**, **Edit Config**), with absolute paths. Claude Desktop does not know the Node of nvm, fnm or Volta, so `command` is what `which node` prints:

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

Quit Claude Desktop and open it again, then ask for a button: the view with `ng-prism` in its bar appears in the chat.

```
ng-prism-prototype [--root <dir>] [--project <name>]
```

- `--root <dir>` is the Angular CLI workspace of the app. Without it, the nearest folder from the current one upwards with an `angular.json`, else the current folder.
- `--project <name>` is the application of `angular.json` to prototype in. Without it, the only one.
- `--help` prints the usage.

It needs Node.js ^22.22.3, ^24.15.0 or >= 26, and the app's own `node_modules`: the server takes TypeScript, `@angular/compiler-cli` and its linker from there, and compiles with them, so a prototype is built by the same Angular as the app. It does not ship an Angular of its own and it needs no `@ng-prism/core` in the app.

## What it needs from the app

- An **Angular CLI workspace** (`angular.json`) with **Angular 20 or later**, whose application builds with `@angular/build:application` or one of the `@angular-devkit/build-angular` builders `application`, `browser` and `browser-esbuild`. Nx workspaces are not supported yet. With several applications, `--project <name>` picks one.
- Libraries that publish a catalog with `@ng-prism/core` (`node_modules/<library>/ng-prism/catalog.json`) provide their components, tokens, styles and setup. A library of the workspace itself, read from its sources, is not supported yet.
- Optionally, `ng-prism.prototype.ts` in the app's root with `providers`, `styles`, `scan` and `frame`, the page of the app that the designer takes as a frame for a prototype and what is redacted in it:

```ts
import { provideRouter, withDisabledInitialNavigation } from '@angular/router';
import type { PrototypeConfig } from '@ng-prism/prototype';

export default {
    providers: [provideRouter([], withDisabledInitialNavigation())],
    styles: ['src/styles.scss'],
    scan: { exclude: ['src/app/legacy/**'] }
} satisfies PrototypeConfig;
```

The server reads `styles`, `frame` and `scan` without running the file, so they have to be literal values; `providers` is compiled with the prototype and may be any code. Every field is in [PrototypeConfig](https://ng-prism.github.io/ng-prism/#/api/prototype-config).

For frames, the server opens a visible Chrome window: the installed Google Chrome, else Playwright's Chromium, which `npx playwright-core install chromium` in the app downloads. The model never sees a frame's page, only its structure (tags, roles, landmarks, heading levels, classes and sizes). For previews, which show the model a picture of a prototype alone before the designer sees it, the server starts the same browser headless and without a profile; without either browser, the model goes on without previews.

Everything the server writes goes to `.ng-prism/prototype/` in the app, together with a `.gitignore` that keeps the whole `.ng-prism/` folder out of the repository. The server answers at once and prepares the app in the background, and a failed preparation is tried again by the next request, so fixing the app's files needs no restart.

How to set it up in Claude Desktop, what a designer does in the chat and what the config file takes is in [Prototypes](https://ng-prism.github.io/ng-prism/#/guide/prototypes).

## License

MIT
