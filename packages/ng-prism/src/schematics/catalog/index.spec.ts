import { callRule, type SchematicContext, Tree } from '@angular-devkit/schematics';
import { firstValueFrom } from 'rxjs';
import { ngAdd } from '../ng-add/index.js';
import { catalog } from './index.js';

function createTree(projects: Record<string, unknown> = {}): Tree {
    const tree = Tree.empty();

    tree.create('angular.json', JSON.stringify({ version: 1, projects }, null, 2));
    tree.create('tsconfig.json', '{}');
    tree.create('package.json', JSON.stringify({ name: 'my-workspace', scripts: {} }, null, 2));
    return tree;
}

function libProject() {
    return {
        'my-lib': {
            projectType: 'library',
            root: 'projects/my-lib',
            sourceRoot: 'projects/my-lib/src',
            architect: {
                build: {
                    builder: '@angular-devkit/build-angular:ng-packagr',
                    options: { project: 'projects/my-lib/ng-package.json' }
                }
            }
        }
    };
}

function readJson(tree: Tree, path: string): Record<string, unknown> {
    return JSON.parse(tree.read(path)!.toString('utf-8'));
}

function createContext() {
    const logs: string[] = [];
    const noop = (): void => {
        /* noop */
    };
    const context = {
        engine: {},
        schematic: {},
        description: {},
        strategy: 0,
        logger: { info: (message: string) => logs.push(message), debug: noop, warn: noop, error: noop, fatal: noop },
        addTask: noop,
        interactive: false
    } as unknown as SchematicContext;

    return { context, logs };
}

async function run(project: string, tree: Tree, context: SchematicContext = createContext().context): Promise<Tree> {
    return firstValueFrom(callRule(catalog({ project }), tree, context));
}

function catalogTarget(tree: Tree): Record<string, unknown> | undefined {
    const workspace = readJson(tree, '/angular.json') as { projects: Record<string, { architect: Record<string, Record<string, unknown>> }> };

    return workspace.projects['my-lib'].architect['prism-catalog'];
}

describe('catalog schematic', () => {
    it('should add the prism-catalog target to the library project', async () => {
        const result = await run('my-lib', createTree(libProject()));

        expect(catalogTarget(result)).toEqual({
            builder: '@ng-prism/core:catalog',
            options: { entryPoint: 'projects/my-lib', prismProject: 'my-lib-prism', libraryProject: 'my-lib' }
        });
    });

    it('should take libraryImportPath, libraryProject and configFile over from the prism targets, prism-build first', async () => {
        const projects = libProject() as Record<string, { architect: Record<string, unknown> }>;

        projects['my-lib'].architect['prism-build'] = {
            builder: '@ng-prism/core:build',
            options: {
                entryPoint: 'projects/my-lib',
                prismProject: 'my-lib-prism',
                libraryProject: 'lib-project',
                libraryImportPath: '@acme/my-lib',
                outputPath: 'dist/my-lib-prism'
            }
        };
        projects['my-lib'].architect['prism'] = {
            builder: '@ng-prism/core:serve',
            options: { entryPoint: 'projects/my-lib', prismProject: 'my-lib-prism', libraryImportPath: 'ignored', configFile: 'config/ng-prism.config.ts', port: 4400 }
        };

        const result = await run('my-lib', createTree(projects));

        expect(catalogTarget(result)?.['options']).toEqual({
            entryPoint: 'projects/my-lib',
            prismProject: 'my-lib-prism',
            libraryProject: 'lib-project',
            libraryImportPath: '@acme/my-lib',
            configFile: 'config/ng-prism.config.ts'
        });
    });

    it('should not invent a libraryImportPath or configFile the prism targets do not set', async () => {
        const tree = createTree(libProject());

        await firstValueFrom(callRule(ngAdd({ project: 'my-lib' }), tree, createContext().context));

        const result = await run('my-lib', tree);

        expect(catalogTarget(result)?.['options']).toEqual({ entryPoint: 'projects/my-lib', prismProject: 'my-lib-prism', libraryProject: 'my-lib' });
    });

    it('should add the prism-catalog script to package.json', async () => {
        const result = await run('my-lib', createTree(libProject()));

        expect((readJson(result, '/package.json') as { scripts: Record<string, string> }).scripts['prism-catalog']).toBe('ng run my-lib:prism-catalog');
    });

    it('should leave the other targets of the project alone', async () => {
        const result = await run('my-lib', createTree(libProject()));
        const workspace = readJson(result, '/angular.json') as { projects: Record<string, { architect: Record<string, unknown> }> };

        expect(Object.keys(workspace.projects['my-lib'].architect).sort()).toEqual(['build', 'prism-catalog']);
    });

    it('should set up a workspace in which ng add already ran', async () => {
        const tree = createTree(libProject());

        await firstValueFrom(callRule(ngAdd({ project: 'my-lib' }), tree, createContext().context));
        expect(catalogTarget(tree)).toBeUndefined();

        const result = await run('my-lib', tree);
        const workspace = readJson(result, '/angular.json') as { projects: Record<string, { architect: Record<string, Record<string, unknown>> }> };

        expect(catalogTarget(result)?.['builder']).toBe('@ng-prism/core:catalog');
        expect(workspace.projects['my-lib'].architect['prism-build']['builder']).toBe('@ng-prism/core:build');
        expect((readJson(result, '/package.json') as { scripts: Record<string, string> }).scripts['strip-showcase']).toBe('ng-prism-strip dist/my-lib');
    });

    it('should change nothing on the second run', async () => {
        const tree = createTree(libProject());

        await run('my-lib', tree);
        const before = tree.read('/angular.json')!.toString('utf-8');
        const packageBefore = tree.read('/package.json')!.toString('utf-8');

        const result = await run('my-lib', tree);

        expect(result.read('/angular.json')!.toString('utf-8')).toBe(before);
        expect(result.read('/package.json')!.toString('utf-8')).toBe(packageBefore);
    });

    it('should keep an existing target and script as they are', async () => {
        const tree = createTree(libProject());
        const workspace = readJson(tree, '/angular.json') as { projects: Record<string, { architect: Record<string, unknown> }> };

        workspace.projects['my-lib'].architect['prism-catalog'] = { builder: '@ng-prism/core:catalog', options: { entryPoint: 'custom', prismProject: 'custom-prism' } };
        tree.overwrite('angular.json', JSON.stringify(workspace, null, 2));
        tree.overwrite('package.json', JSON.stringify({ name: 'my-workspace', scripts: { 'prism-catalog': 'custom-command' } }, null, 2));

        const result = await run('my-lib', tree);

        expect((catalogTarget(result)?.['options'] as Record<string, unknown>)['entryPoint']).toBe('custom');
        expect((readJson(result, '/package.json') as { scripts: Record<string, string> }).scripts['prism-catalog']).toBe('custom-command');
    });

    it('should add the script when the target exists but the script does not', async () => {
        const tree = createTree(libProject());
        const workspace = readJson(tree, '/angular.json') as { projects: Record<string, { architect: Record<string, unknown> }> };

        workspace.projects['my-lib'].architect['prism-catalog'] = { builder: '@ng-prism/core:catalog', options: { entryPoint: 'custom', prismProject: 'custom-prism' } };
        tree.overwrite('angular.json', JSON.stringify(workspace, null, 2));

        const result = await run('my-lib', tree);

        expect((readJson(result, '/package.json') as { scripts: Record<string, string> }).scripts['prism-catalog']).toBe('ng run my-lib:prism-catalog');
    });

    it('should keep the indentation and the blank lines of package.json', async () => {
        const tree = createTree(libProject());
        const packageJson = [
            '{',
            '    "name": "my-workspace",',
            '    "scripts": {',
            '        "build": "ng build",',
            '        "test": "ng test",',
            '',
            '        "lint": "ng lint"',
            '    },',
            '',
            '    "private": true',
            '}',
            ''
        ];

        tree.overwrite('package.json', packageJson.join('\n'));

        const result = await run('my-lib', tree);

        expect(result.read('/package.json')!.toString('utf-8')).toBe(
            [...packageJson.slice(0, 6), '        "lint": "ng lint",', '        "prism-catalog": "ng run my-lib:prism-catalog"', ...packageJson.slice(7)].join('\n')
        );
    });

    it('should add the scripts to a tab-indented package.json without them', async () => {
        const tree = createTree(libProject());

        tree.overwrite('package.json', '{\n\t"name": "my-workspace"\n}\n');

        const result = await run('my-lib', tree);

        expect(result.read('/package.json')!.toString('utf-8')).toBe(
            '{\n\t"name": "my-workspace",\n\t"scripts": {\n\t\t"prism-catalog": "ng run my-lib:prism-catalog"\n\t}\n}\n'
        );
    });

    it('should add the target without a package.json', async () => {
        const tree = createTree(libProject());

        tree.delete('package.json');

        const result = await run('my-lib', tree);

        expect(catalogTarget(result)?.['builder']).toBe('@ng-prism/core:catalog');
        expect(result.exists('/package.json')).toBe(false);
    });

    it('should log the publish order', async () => {
        const { context, logs } = createContext();

        await run('my-lib', createTree(libProject()), context);

        expect(logs).toContain('Publish order: ng build my-lib && npm run prism-catalog && npm run strip-showcase');
    });

    it('should log ng run in the publish order of a library whose catalog the workspace script does not write', async () => {
        const { context, logs } = createContext();
        const tree = createTree(libProject());

        tree.overwrite('package.json', JSON.stringify({ name: 'my-workspace', scripts: { 'prism-catalog': 'ng run other-lib:prism-catalog' } }, null, 2));
        await run('my-lib', tree, context);

        expect(logs).toContain('Publish order: ng build my-lib && ng run my-lib:prism-catalog && npm run strip-showcase');
    });

    it('should throw if the project does not exist in angular.json', async () => {
        await expect(run('nonexistent', createTree(libProject()))).rejects.toThrow('Project "nonexistent" does not exist in angular.json');
    });

    it('should throw without an angular.json', async () => {
        const tree = Tree.empty();

        await expect(run('my-lib', tree)).rejects.toThrow('Could not find angular.json');
    });
});
