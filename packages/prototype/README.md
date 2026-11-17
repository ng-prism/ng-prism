# @ng-prism/prototype

MCP server for designers who work in Claude Desktop. They describe a screen in the chat, and the server compiles it with the Angular compiler of the app it is started in, with the app's own components and the components of its libraries, and shows the result live in the chat. It runs on stdio and uses no AI itself.

> **Experimental until 23.0.0.** The tools, the view and the config file may change in a 22.x minor release.

## Start

Claude Desktop starts the server from the checkout of the Angular app:

```bash
npx -y @ng-prism/prototype              # the app or workspace around the current directory
npx -y @ng-prism/prototype --root <dir> # or the one in <dir>, as given
```

It needs Node.js ^22.22.3, ^24.15.0 or >= 26, and the app's own `node_modules`: the server takes TypeScript, `@angular/compiler-cli` and its linker from there, and compiles with them, so a prototype is built by the same Angular as the app. It does not ship an Angular of its own and it needs no `@ng-prism/core` in the app.

## What it needs from the app

- An **Angular CLI workspace** (`angular.json`) with **Angular 20 or later**, whose application builds with `@angular/build:application` or one of the `@angular-devkit/build-angular` builders `application`, `browser` and `browser-esbuild`. Nx workspaces are not supported yet. With several applications, `--project <name>` picks one.
- Libraries that publish a catalog with `@ng-prism/core` (`node_modules/<library>/ng-prism/catalog.json`) provide their components, tokens, styles and setup. A library of the workspace itself, read from its sources, is not supported yet.
- Optionally, `ng-prism.prototype.ts` in the app's root with `providers`, `styles`, `frame` and `scan`:

```ts
import type { PrototypeConfig } from '@ng-prism/prototype';

export default {
    providers: [provideRouter([])],
    styles: ['src/styles.scss'],
    frame: { url: 'https://staging.example.com', redact: [{ pattern: 'Max \\w+', replacement: 'Name' }] },
    scan: { exclude: ['src/app/legacy/**'] }
} satisfies PrototypeConfig;
```

The server reads `styles`, `frame` and `scan` without running the file, so they have to be literal values; `providers` is compiled with the prototype and may be any code.

Everything the server writes goes to `.ng-prism/prototype/` in the app, together with a `.gitignore` that keeps the whole `.ng-prism/` folder out of the repository.

How to set it up in Claude Desktop, what a designer does in the chat and what the config file takes is in [Prototypes](https://ng-prism.github.io/ng-prism/#/guide/prototypes).

## License

MIT
