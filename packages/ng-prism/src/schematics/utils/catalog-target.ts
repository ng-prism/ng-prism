import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import { applyEdits as applyJsoncEdits, modify as modifyJsonc, parse as parseJsonc } from 'jsonc-parser';
import { getProject, readWorkspace, resolveEntryPoint, type WorkspaceProject, writeWorkspace } from './workspace.js';

const TARGET_NAME = 'prism-catalog';

/** The targets `ng add` sets up for the library, in the order their options count for the catalog. */
const PRISM_TARGETS = ['prism-build', 'prism'];

/** The options the catalog target shares with the prism targets: how the library is imported and configured. */
const SHARED_OPTIONS = ['libraryImportPath', 'libraryProject', 'configFile'];

/** The `ng run` command of the library's catalog target, which is also what the workspace script runs. */
function runTarget(project: string): string {
    return `ng run ${project}:${TARGET_NAME}`;
}

/**
 * The command that writes the library's catalog: the workspace script, unless it runs another target. The script is
 * added once per workspace, so for a second library it runs the first one's, and the library's own takes `ng run`.
 */
export function catalogCommand(tree: Tree, project: string): string {
    const buffer = tree.read('package.json');
    const pkg = buffer ? (parseJsonc(buffer.toString('utf-8')) as { scripts?: Record<string, unknown> } | null) : undefined;
    const script = pkg?.scripts?.[TARGET_NAME];

    return script === undefined || script === runTarget(project) ? `npm run ${TARGET_NAME}` : runTarget(project);
}

/** The order a library publishes in: the catalog goes into the built package, and `ng-prism-strip` runs last. */
export function publishOrder(tree: Tree, project: string): string {
    return `Publish order: ng build ${project} && ${catalogCommand(tree, project)} && npm run strip-showcase`;
}

/** The shared options that the library's prism targets set, each from the first target that sets it. */
function sharedOptions(project: WorkspaceProject): Record<string, unknown> {
    const targets = PRISM_TARGETS.map((name) => (project.architect?.[name] as { options?: Record<string, unknown> } | undefined)?.options ?? {});
    const options: Record<string, unknown> = {};

    for (const key of SHARED_OPTIONS) {
        const value = targets.find((target) => target[key] !== undefined)?.[key];

        if (value !== undefined) options[key] = value;
    }
    return options;
}

function addTarget(tree: Tree, projectName: string): void {
    const workspace = readWorkspace(tree);
    const project = getProject(workspace, projectName);

    project.architect ??= {};

    if (project.architect[TARGET_NAME]) return;

    project.architect[TARGET_NAME] = {
        builder: '@ng-prism/core:catalog',
        options: {
            entryPoint: resolveEntryPoint(project, projectName),
            prismProject: `${projectName}-prism`,
            libraryProject: projectName,
            ...sharedOptions(project)
        }
    };
    writeWorkspace(tree, workspace);
}

/**
 * Adds the script as an edit of the text, in the indentation the file has, so that the rest of the file, its blank
 * lines included, stays as it is.
 */
function addScript(tree: Tree, projectName: string): void {
    const buffer = tree.read('package.json');

    if (!buffer) return;

    const text = buffer.toString('utf-8');
    const pkg = parseJsonc(text) as { scripts?: Record<string, string> };

    if (pkg.scripts?.[TARGET_NAME]) return;

    const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '  ';
    const edits = modifyJsonc(text, ['scripts', TARGET_NAME], runTarget(projectName), {
        formattingOptions: { insertSpaces: indent.startsWith(' '), tabSize: indent.length }
    });

    tree.overwrite('package.json', applyJsoncEdits(text, edits));
}

/**
 * Adds the `prism-catalog` target to the library project and the `prism-catalog` script to the root `package.json`,
 * each only when it is not there yet. The target takes `libraryImportPath`, `libraryProject` and `configFile` over from
 * the library's `prism-build` or `prism` target, where one of them sets it.
 */
export function addCatalogTarget(project: string): Rule {
    return (tree: Tree, _context: SchematicContext) => {
        addTarget(tree, project);
        addScript(tree, project);

        return tree;
    };
}
