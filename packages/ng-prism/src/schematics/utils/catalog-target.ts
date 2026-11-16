import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import { getProject, readWorkspace, resolveEntryPoint, writeWorkspace } from './workspace.js';

const TARGET_NAME = 'prism-catalog';

/** The order a library publishes in: the catalog goes into the built package, and `ng-prism-strip` runs last. */
export function publishOrder(project: string): string {
    return `Publish order: ng build ${project} && npm run ${TARGET_NAME} && npm run strip-showcase`;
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
            libraryProject: projectName
        }
    };
    writeWorkspace(tree, workspace);
}

function addScript(tree: Tree, projectName: string): void {
    const buffer = tree.read('package.json');

    if (!buffer) return;

    const pkg = JSON.parse(buffer.toString('utf-8')) as { scripts?: Record<string, string>; [key: string]: unknown };

    pkg.scripts ??= {};

    if (pkg.scripts[TARGET_NAME]) return;

    pkg.scripts[TARGET_NAME] = `ng run ${projectName}:${TARGET_NAME}`;
    tree.overwrite('package.json', JSON.stringify(pkg, null, 2) + '\n');
}

/**
 * Adds the `prism-catalog` target to the library project and the `prism-catalog` script to the root `package.json`,
 * each only when it is not there yet.
 */
export function addCatalogTarget(project: string): Rule {
    return (tree: Tree, _context: SchematicContext) => {
        addTarget(tree, project);
        addScript(tree, project);

        return tree;
    };
}
