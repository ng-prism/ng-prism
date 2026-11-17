import type { DiscoveredCatalog, FoundCatalogs } from './discovery/find-catalogs.js';

/** The page of the documentation that says how a library gets a catalog. */
const CATALOG_GUIDE_URL = 'https://ng-prism.github.io/ng-prism/#/guide/agent-catalog';

const INTRO =
    'ng-prism catalog server: it answers from the catalogs that Angular libraries publish about their components, directives, services and pipes, and runs no AI of its own.';

/**
 * The instructions the server hands to the agent when it connects: which libraries it found and how to use the tools,
 * or, when it found none, how a library gets a catalog. Built once, from the discovery at the start.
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
        '   A finding with severity `error` is provable from the template and the catalog: fix it. A `hint` needs your judgement: its message says what may speak against it, so weigh that before you change the code. A `warning` marks a deprecated class or input.'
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

function withoutCatalogs({ warnings, rootWarning }: FoundCatalogs, root: string): string[] {
    return [
        INTRO,
        '',
        `No ng-prism catalogs were found in ${root}, so the tools have nothing to answer from yet.`,
        ...(rootWarning === undefined ? [] : [rootWarning]),
        ...warningLine(warnings),
        '',
        'A catalog is a JSON file in which a library describes its components, directives, services and pipes. This server reads:',
        "- `node_modules/<package>/ng-prism/catalog.json`, for every dependency and devDependency in the app's package.json. A library ships it when it is built with a catalog target, a target with the builder `@ng-prism/core:catalog`.",
        '- `ng-prism-cache/<prismProject>/catalog.json`, for a library of this workspace that has such a target.',
        '',
        `To get one, the library needs that target: \`ng generate @ng-prism/core:catalog --project <library>\` adds it as \`prism-catalog\`, and \`ng run <library>:prism-catalog\` writes the catalog (after the library's build, for the copy that ships with the package). Ask the user to set it up; ${CATALOG_GUIDE_URL} says how.`,
        'The server looks for catalogs on every call, so a catalog written later is found without a restart.'
    ];
}

function warningLine(warnings: string[]): string[] {
    return warnings.length === 0
        ? []
        : [`${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'} about catalogs that were skipped or not read in full: see \`list_libraries\`.`];
}
