import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { type DiscoveredCatalog, findCatalogs, type FoundCatalogs } from './discovery/find-catalogs.js';
import { buildInstructions } from './instructions.js';
import { checkTemplateTool } from './tools/check-template.js';
import { isToolError } from './tools/entries.js';
import { getComponent, MAX_MATCHED_VALUES, MAX_UNION_VALUES } from './tools/get-component.js';
import { getGuide } from './tools/get-guide.js';
import { DEFAULT_TOKEN_LIMIT, getTokens, MAX_TOKEN_LIMIT } from './tools/get-tokens.js';
import { listLibraries } from './tools/list-libraries.js';
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT, MAX_VALUE_MATCHES, search } from './tools/search.js';

export interface ServerOptions {
    /** The folder of the app or workspace to look for catalogs in. */
    root: string;
    /** The version the server reports, that of `@ng-prism/mcp`. */
    version: string;
    /** The name the server reports. Default `'ng-prism'`. */
    name?: string;
    /**
     * Catalogs that do not come from discovery, such as that of the app's own components (`source: 'app'`). Every tool
     * puts them before the catalogs found in `root` and asks for them on every call, so that a catalog that changes or
     * arrives later is seen. The instructions are built once, when the server is created, from what this gives then.
     */
    extraCatalogs?: () => DiscoveredCatalog[];
    /** Text appended to the generated instructions, after a blank line, for what a server with more tools tells the agent. */
    instructions?: string;
}

/** Every tool only reads: catalogs and guide files, never anything else. */
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

/**
 * A tool's answer: one text content, with compact JSON, or with the Markdown of a guide. An answer that is an error
 * (`{ error, ... }`, with what the agent needs to ask again) is flagged with `isError`, and is still a result, not an
 * exception.
 */
function text(answer: string | object): { content: [{ type: 'text'; text: string }]; isError?: true } {
    return { content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }], ...(isToolError(answer) && { isError: true as const }) };
}

/**
 * The MCP server, not yet attached to a transport. The catalogs are looked up on every tool call, so one that appears
 * after the start is seen; the instructions name the libraries of the discovery at the start. A package that runs the
 * server with tools of its own passes `extraCatalogs` and `instructions`, and registers its tools on the result.
 *
 * @experimental Experimental until 23.0.0: the tools and their answers may change in a 22.x minor release.
 */
export function createServer({ root, version, name: serverName = 'ng-prism', extraCatalogs, instructions }: ServerOptions): McpServer {
    /** What discovery finds in `root`, behind the catalogs of `extraCatalogs`. */
    const found = (): FoundCatalogs => {
        const discovered = findCatalogs(root);

        return extraCatalogs === undefined ? discovered : { ...discovered, catalogs: [...extraCatalogs(), ...discovered.catalogs] };
    };
    const generated = buildInstructions(found(), root);
    const server = new McpServer({ name: serverName, version }, { instructions: instructions === undefined ? generated : `${generated}\n\n${instructions}` });

    server.registerTool(
        'list_libraries',
        {
            description:
                'List the libraries whose ng-prism catalogs were found: name, version, source (npm, workspace or app), how many components, services and pipes each has, its guides and usage rules. Also returns warnings about catalogs that were skipped or are not read in full. A library whose catalog is marked stale has changed since the catalog was written: run the command it gives.',
            inputSchema: z.object({}),
            annotations: READ_ONLY
        },
        () => text(listLibraries(found()))
    );

    server.registerTool(
        'search',
        {
            description: `Search the components, directives, services and pipes of the libraries by title, class name, selector, description, tag, category and by the values of union inputs (searching \`check_m\` finds the input of an icon component that takes it). Every word of the query has to match somewhere. Each hit says where it matched; for a word found in union values it names the input and every value of it that contains the word, the first ${MAX_VALUE_MATCHES} of them, then \`(+N more)\` (\`input leftIcon: values add_user_m, single_user_s\`). get_component returns the whole entry. Design tokens whose name, value or description match come back in \`tokens\`, at most 10: get_tokens lists them all.`,
            inputSchema: z.object({
                query: z.string().describe('Words to look for, ignoring case: a name, a selector, a tag, the value of an input.'),
                library: z.string().optional().describe('Search only this library, by the name list_libraries gives.'),
                limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).optional().describe(`How many hits to return, at most. Default ${DEFAULT_SEARCH_LIMIT}.`)
            }),
            annotations: READ_ONLY
        },
        ({ query, library, limit }) => text(search(found().catalogs, { query, library, limit }))
    );

    server.registerTool(
        'get_component',
        {
            description: `Get the catalog entry of a component, directive, service or pipe: import path, inputs with their types and values, outputs, content slots, parts, usage examples with the classes they import, status. Name it by class (\`ButtonComponent\`), selector (\`lib-button\`), an attribute its selector requires (\`libInput\` for \`input[libInput]\`) or title, ignoring case; pass \`library\` when several libraries have the same name. A union input with more than ${MAX_UNION_VALUES} values lists the first ${MAX_UNION_VALUES} and gives \`valuesTotal\`. To find a value among them (the name of an icon, say), call get_component again with \`input\` (its name or alias) and \`match\` (words a value contains, each of them, ignoring case): the answer is then \`{ entry, input, values, total }\`, every value of that input that matches, at most ${MAX_MATCHED_VALUES}, or all its values without \`match\`. \`types\` holds the exported types the entry reaches through the \`links\` of its type references (an input, an output's payload, the parameters and results of methods), those types' own links followed in turn; it is \`[]\` when the entry reaches none.`,
            inputSchema: z.object({
                name: z.string().describe('The class name, a selector or the title.'),
                library: z.string().optional().describe('The library, by the name list_libraries gives. Needed only when the name is ambiguous.'),
                input: z
                    .string()
                    .optional()
                    .describe(
                        'An input that has values, by name or alias. The answer is then not the entry but the values of this input: all of them, or those that match.'
                    ),
                match: z.string().optional().describe('Words a value has to contain, each of them, ignoring case: `star`, `user add`. Only together with input.')
            }),
            annotations: READ_ONLY
        },
        ({ name, library, input, match }) => text(getComponent(found().catalogs, { name, library, input, match }))
    );

    server.registerTool(
        'get_guide',
        {
            description: 'Read a guide of a library as Markdown. list_libraries names the guides of each library by id.',
            inputSchema: z.object({
                library: z.string().describe('The library, by the name list_libraries gives.'),
                id: z.string().describe('The id of one of the guides of that library.')
            }),
            annotations: READ_ONLY
        },
        ({ library, id }) => text(getGuide(found().catalogs, { library, id }))
    );

    server.registerTool(
        'get_tokens',
        {
            description:
                'List the design tokens of the libraries found (colors, sizes, fonts, shadows, and others): name, value, kind, description and the file each is in. Use them in styles instead of hard values: `usage` is what to write, `use` the line an SCSS file needs. A token is a CSS custom property or an SCSS variable, and a custom property that several rules set (a dark theme) is one token per rule, with its `selector`. Filter by `library`, by `kind` and by a `query` over name, value and description (every word has to match somewhere, ignoring case). `total` counts all tokens that match, which may be more than the `limit` that is returned. A library that publishes no tokens has none.',
            inputSchema: z.object({
                library: z.string().optional().describe('Only the tokens of this library, by the name list_libraries gives.'),
                kind: z
                    .enum(['color', 'size', 'font', 'shadow', 'other'])
                    .optional()
                    .describe('Only the tokens of this kind. `other` is what the others do not fit: an easing, a map.'),
                query: z.string().optional().describe('Words to look for in the name, the value and the description: `space`, `#0055ff`, `primary`.'),
                limit: z.number().int().min(1).max(MAX_TOKEN_LIMIT).optional().describe(`How many tokens to return, at most. Default ${DEFAULT_TOKEN_LIMIT}.`)
            }),
            annotations: READ_ONLY
        },
        ({ library, kind, query, limit }) => text(getTokens(found().catalogs, { library, kind, query, limit }))
    );

    server.registerTool(
        'check_template',
        {
            description:
                'Check an Angular template against the catalogs of all libraries found: values a union input does not have, a bare attribute on a boolean input, missing required inputs, inputs the class does not have, missing imports, forms bindings, deprecated and experimental use. Pass `imports`: the names from the `imports` array of the standalone component that holds the template. `imports` only applies to the template of a standalone component; without `imports`, the check reports no missing imports at all, and an unknown input or a forms binding only as a hint. A finding with severity `error` is provable from the template and the catalog; a `hint` needs your judgement, so read its message for what may speak against it; a `warning` marks a deprecated class or input.',
            inputSchema: z.object({
                template: z.string().describe('The template, as the HTML of the component.'),
                imports: z.array(z.string()).optional().describe("The names in the `imports` of the template's standalone component, e.g. `ButtonComponent`.")
            }),
            annotations: READ_ONLY
        },
        ({ template, imports }) => text(checkTemplateTool(found().catalogs, { template, imports }))
    );

    return server;
}
