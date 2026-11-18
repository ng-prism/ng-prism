/**
 * The package entry of `@ng-prism/mcp`: the server, so that another package can run it with more tools, the discovery of
 * the catalogs an app can use, the template check behind `check_template` and the lookup behind `get_tokens`. Starting the server from the command
 * line goes through the `ng-prism-mcp` bin, not through this file.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */
export { createServer } from './server.js';
export type { ServerOptions } from './server.js';
export { findCatalogs } from './discovery/find-catalogs.js';
export type { DiscoveredCatalog, FoundCatalogs } from './discovery/find-catalogs.js';
export { checkTemplateTool } from './tools/check-template.js';
export type { CheckTemplateResult } from './tools/check-template.js';
export { getTokens } from './tools/get-tokens.js';
export type { TokenHit, TokensResult } from './tools/get-tokens.js';
