import { SchematicsException, type Tree } from '@angular-devkit/schematics';

export interface WorkspaceProject {
    sourceRoot?: string;
    root?: string;
    architect?: Record<string, unknown>;
    [key: string]: unknown;
}

export interface WorkspaceSchema {
    projects: Record<string, WorkspaceProject>;
    [key: string]: unknown;
}

export function readWorkspace(tree: Tree): WorkspaceSchema {
    const buffer = tree.read('angular.json');

    if (!buffer) {
        throw new SchematicsException(
            'Could not find angular.json. Run this from an Angular workspace root, or ' +
                'in an Nx workspace via `nx g @ng-prism/core:ng-add --project=<library>`. ' +
                'Nx supplies the workspace configuration the schematic reads.'
        );
    }
    return JSON.parse(buffer.toString('utf-8')) as WorkspaceSchema;
}

export function writeWorkspace(tree: Tree, workspace: WorkspaceSchema): void {
    tree.overwrite('angular.json', JSON.stringify(workspace, null, 2) + '\n');
}

export function getProject(workspace: WorkspaceSchema, name: string): WorkspaceProject {
    const project = workspace.projects[name];

    if (!project) {
        throw new SchematicsException(`Project "${name}" does not exist in angular.json`);
    }
    return project;
}

/** What the builders scan: the library's root folder. */
export function resolveEntryPoint(project: WorkspaceProject, name: string): string {
    return project.root ?? project.sourceRoot ?? `projects/${name}`;
}
