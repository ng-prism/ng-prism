# @ng-prism/mcp

MCP server for AI coding agents that work in an Angular app. It tells the agent which components, directives, services and pipes the app's libraries offer, with their inputs, outputs, usage examples and rules, read from the catalogs those libraries publish with [@ng-prism/core](https://github.com/ng-prism/ng-prism). It runs on stdio and uses no AI itself: everything it answers is read from the catalogs.

> **Experimental until 23.0.0.** The catalog format and the tools may change in a 22.x minor release.

## Where it finds catalogs

- **npm:** `node_modules/<package>/ng-prism/catalog.json` of every dependency and devDependency in the app's `package.json`.
- **Workspace:** the catalog that a target with the builder `@ng-prism/core:catalog` writes for a library of the same workspace, to `ng-prism-cache/<prismProject>/catalog.json` (or the target's `cacheDir`). The server finds the targets in `angular.json` and in `project.json` files. If the library's sources changed since, the catalog is marked stale together with the command that writes it anew.

A library found in both places is taken from the workspace. A catalog that cannot be used (not JSON, no `formatVersion`) is skipped, and one written with a newer format than this version reads is read for the fields it knows; each case ends as a warning to the agent, never as a crash.

## License

MIT
