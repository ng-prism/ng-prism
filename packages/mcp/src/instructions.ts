import type { DiscoveredCatalog, FoundCatalogs } from './discovery/find-catalogs.js';

/** The page of the documentation that says how a library gets a catalog. */
const CATALOG_GUIDE_URL = 'https://ng-prism.github.io/ng-prism/#/guide/agent-catalog';

const INTRO =
    'ng-prism catalog server: it answers from the catalogs that Angular libraries publish about their components, directives, services and pipes, and runs no AI of its own.';

/**
 * The instructions the server hands to the agent when it connects: which libraries it found and how to use the tools,
 * or, when it found none, one line that says so. Built once, from the discovery at the start.
 */
export function buildInstructions(found: FoundCatalogs, root: string): string {
    return (found.catalogs.length === 0 ? withoutCatalogs(found, root) : withCatalogs(found)).join('\n');
}

function withCatalogs({ catalogs, warnings }: FoundCatalogs): string[] {
    return [
        INTRO,
        '',
        'Libraries found (`list_libraries` also lists the usage rules of each):',
        ...catalogs.map(libraryLine),
        ...warningLine(warnings),
        '',
        'Before you write a template that uses them:',
        '1. Look up what you use. `search` finds components, directives, services and pipes by name, selector, description, tag or the value of an input. `get_component` returns the inputs, outputs, content slots, parts and usage examples with their imports. `get_guide` reads a guide of a library.',
        '2. Write the template the way the examples do, and import the classes the examples import.',
        '3. Call `check_template` with the template and `imports`: the names from the `imports` array of the standalone component that holds it. `imports` only applies to the template of a standalone component; without `imports`, the check reports no missing imports at all, and an unknown input or a forms binding only as a hint.',
        '   A finding with severity `error` is provable from the template and the catalog: fix it. A `hint` needs your judgement: its message says what may speak against it, so weigh that before you change the code. A `warning` marks a deprecated class or input.',
        ...tokensLine(catalogs)
    ];
}

/** Said only when a library has design tokens: an agent whose libraries have none has no use for `get_tokens`. */
function tokensLine(catalogs: DiscoveredCatalog[]): string[] {
    if (!catalogs.some(({ catalog }) => (catalog.tokens ?? []).length > 0)) return [];

    return [
        '',
        'Some libraries have design tokens. When you write styles, look them up with `get_tokens` (`search` finds them too) and write the `usage` of a token instead of a hard value. A custom property (`var(--…)`) works in any stylesheet; an SCSS token only in styles compiled as SCSS (a `.scss` file), which need the `use` line it gives.'
    ];
}

function libraryLine({ catalog, source, stale }: DiscoveredCatalog): string {
    const guides = (catalog.guides ?? []).map(({ id }) => id);
    const details = [
        ...(guides.length > 0 ? [`guides: ${guides.join(', ')}`] : []),
        ...(stale !== undefined ? [`stale: the library changed since its catalog was written, run \`${stale.command}\` to write it anew`] : [])
    ];

    return `- ${catalog.library.name}${catalog.library.version === undefined ? '' : ` ${catalog.library.version}`} (${source})${details.map((detail) => `, ${detail}`).join('')}`;
}

/**
 * One passive line: the Claude Code plugin starts the server in every project, most of which use no library with a
 * catalog, so the instructions ask nothing of the agent there. Why the root has none is for `list_libraries` to say.
 */
function withoutCatalogs({ warnings }: FoundCatalogs, root: string): string[] {
    const warned =
        warnings.length === 0
            ? ''
            : ` \`list_libraries\` has ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'} about catalogs that were skipped or not written yet.`;

    return [
        `ng-prism catalog server: no catalogs of Angular libraries were found under ${root}. If the user asks about the components of an Angular library, ${CATALOG_GUIDE_URL} says how a library publishes one.${warned}`
    ];
}

function warningLine(warnings: string[]): string[] {
    return warnings.length === 0
        ? []
        : [`${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'} about catalogs that were skipped or not read in full: see \`list_libraries\`.`];
}
