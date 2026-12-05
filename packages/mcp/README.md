# @ng-prism/mcp

MCP server for AI coding agents that work in an Angular app. It tells the agent which components, directives, services and pipes the app's libraries offer, with their inputs, outputs, usage examples and rules, read from the catalogs those libraries publish with [@ng-prism/core](https://github.com/ng-prism/ng-prism), and it checks the agent's templates against them. It runs on stdio and uses no AI itself: everything it answers is read from the catalogs.

> **Experimental until 23.0.0.** The catalog format and the tools may change in a 22.x minor release.

## Start

Any MCP client that starts a server over stdio can run it, from the app or any folder inside it:

```bash
npx -y @ng-prism/mcp              # looks for catalogs in the app or workspace around the current directory
npx -y @ng-prism/mcp --root <dir> # or in <dir>, as given
```

Without `--root`, it goes up from the current directory to the nearest folder with an `angular.json` or `nx.json`, else to the nearest with a `package.json`, else it stays where it is. A root with none of these files is no app, and `list_libraries` says so.

It needs Node.js ^22.22.3, ^24.15.0 or >= 26, and no `@ng-prism/core` in the app. The ng-prism plugin for Claude Code starts it on its own. The setup for Claude Code, GitHub Copilot in VS Code, the Copilot CLI, Cursor and Codex is in [Agent Catalog › Set up the MCP server](https://ng-prism.github.io/ng-prism/#/guide/agent-catalog?id=set-up-the-mcp-server).

## Tools

| Tool             | What it does                                                                                                                                                                                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_libraries` | The libraries found, with their guides, usage rules and whether a catalog is stale                                                                                                                                                                                                           |
| `search`         | Finds components, directives, services and pipes by name, selector, tag, description or the value of an input, and the design tokens that match the same words                                                                                                                               |
| `get_component`  | The catalog entry of one class, by class name, selector, an attribute of its selector or title: import path, inputs, outputs, content slots, parts, examples and the types it reaches. With `input` and `match`, the values of one input that contain the words, such as the name of an icon |
| `get_guide`      | A guide of a library, as Markdown                                                                                                                                                                                                                                                            |
| `get_tokens`     | The design tokens of the libraries, filtered by library, kind or a query: name, value, kind, what to write (`usage`) and the line an SCSS file needs (`use`)                                                                                                                                 |
| `check_template` | Checks an Angular template: errors where they are provable, hints with a reason where they are not                                                                                                                                                                                           |

What each tool takes and returns, and what `check_template` reports, is in [Agent Catalog › Tools](https://ng-prism.github.io/ng-prism/#/guide/agent-catalog?id=tools).

## From another package

`createServer` is the server of the bin, without a transport, for a package that runs it with tools of its own. It is experimental like the rest:

```ts
import { createServer } from '@ng-prism/mcp';

const server = createServer({
    root: appFolder,
    version: '1.0.0',
    name: 'my-server', // the name the server reports, default 'ng-prism'
    extraCatalogs: () => [{ catalog, source: 'app', dir }], // before the found ones in every tool, asked for on every call
    instructions: 'What the extra tools are for.' // appended to the generated instructions
});
```

The package entry also exports `findCatalogs`, `checkTemplateTool` and `getTokens`, the code behind the tools of the same name.

## Where it finds catalogs

- **npm:** `node_modules/<package>/ng-prism/catalog.json` of every dependency and devDependency in the app's `package.json`.
- **Workspace:** the catalog that a target with the builder `@ng-prism/core:catalog` writes for a library of the same workspace, to `ng-prism-cache/<prismProject>/catalog.json` (or the target's `cacheDir`). The server finds the targets in `angular.json` and, in an Nx workspace, in `project.json` files. If the library's sources changed since, the catalog is marked stale together with the command that writes it anew.

A library found in both places is taken from the workspace. A catalog that cannot be used (not JSON, no `formatVersion`) is skipped, and one written with a newer format than this version reads is read for the fields it knows; each case ends as a warning to the agent, never as a crash. How a library publishes its catalog is in [Agent Catalog](https://ng-prism.github.io/ng-prism/#/guide/agent-catalog).

## License

MIT
