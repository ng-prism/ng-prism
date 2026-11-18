import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { PrototypeSetupError, readAngularProject } from './angular-project.js';

let root: string;

beforeEach(() => {
    root = makeTempDir('angular-project');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

function application(buildTarget: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { projectType: 'application', root: '', sourceRoot: 'src', ...(buildTarget && { architect: { build: buildTarget } }), ...extra };
}

function esbuildTarget(options: Record<string, unknown> = {}): Record<string, unknown> {
    return { builder: '@angular/build:application', options: { tsConfig: 'tsconfig.app.json', ...options } };
}

function angularJson(projects: Record<string, unknown>): void {
    write(join(root, 'angular.json'), { version: 1, projects });
}

describe('readAngularProject', () => {
    it('reads the build target of the only application', () => {
        angularJson({
            shop: application(
                esbuildTarget({
                    styles: ['src/styles.scss', { input: 'src/theme.scss', bundleName: 'theme' }, { input: 'src/lazy.css', inject: false }],
                    polyfills: ['zone.js'],
                    inlineStyleLanguage: 'scss',
                    stylePreprocessorOptions: { includePaths: ['src/styles'] }
                })
            ),
            'shop-lib': { projectType: 'library', root: 'projects/shop-lib', sourceRoot: 'projects/shop-lib/src' }
        });

        expect(readAngularProject(root)).toEqual({
            root,
            name: 'shop',
            sourceRoot: join(root, 'src'),
            tsConfig: join(root, 'tsconfig.app.json'),
            styles: [join(root, 'src/styles.scss'), join(root, 'src/theme.scss')],
            includePaths: [join(root, 'src/styles')],
            inlineStyleLanguage: 'scss',
            prototypeStyleLanguage: 'scss',
            polyfills: ['zone.js']
        });
    });

    it('falls back to css, no styles, no zone and the src folder of the project', () => {
        angularJson({ admin: application(esbuildTarget(), { root: 'projects/admin', sourceRoot: undefined }) });

        expect(readAngularProject(root)).toMatchObject({
            sourceRoot: join(root, 'projects/admin/src'),
            styles: [],
            includePaths: [],
            inlineStyleLanguage: 'css',
            polyfills: []
        });
    });

    describe('the style language of a prototype', () => {
        it('is the inlineStyleLanguage of the build target when it sets one, whatever the schematics say', () => {
            angularJson({
                shop: application(esbuildTarget({ inlineStyleLanguage: 'css' }), { schematics: { '@schematics/angular:component': { style: 'scss' } } })
            });

            expect(readAngularProject(root)).toMatchObject({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });
        });

        it("is the component schematic's scss when the build target sets no inlineStyleLanguage, while the app's inline styles stay css", () => {
            angularJson({ shop: application(esbuildTarget(), { schematics: { '@schematics/angular:component': { style: 'scss' } } }) });

            expect(readAngularProject(root)).toMatchObject({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'scss' });
        });

        it("takes the workspace's component schematic when the project has none, and the project's over the workspace's", () => {
            write(join(root, 'angular.json'), {
                version: 1,
                schematics: { '@schematics/angular:component': { style: 'sass' } },
                projects: { shop: application(esbuildTarget()) }
            });
            expect(readAngularProject(root).prototypeStyleLanguage).toBe('sass');

            write(join(root, 'angular.json'), {
                version: 1,
                schematics: { '@schematics/angular:component': { style: 'sass' } },
                projects: { shop: application(esbuildTarget(), { schematics: { '@schematics/angular:component': { style: 'scss' } } }) }
            });
            expect(readAngularProject(root).prototypeStyleLanguage).toBe('scss');
        });

        it('is css when nothing names a language, or the schematic names one that is no Sass', () => {
            angularJson({ shop: application(esbuildTarget()) });
            expect(readAngularProject(root).prototypeStyleLanguage).toBe('css');

            angularJson({ shop: application(esbuildTarget(), { schematics: { '@schematics/angular:component': { style: 'less' } } }) });
            expect(readAngularProject(root).prototypeStyleLanguage).toBe('css');
        });
    });

    it('resolves a stylesheet that names a package from the node_modules of the workspace, as the Angular CLI does', () => {
        write(join(root, 'node_modules/@acme/theme/package.json'), { name: '@acme/theme', version: '1.0.0', exports: { './indigo.css': './dist/indigo.css' } });
        write(join(root, 'node_modules/@acme/theme/dist/indigo.css'), '.indigo {}\n');
        write(join(root, 'node_modules/@angular/material/package.json'), {
            name: '@angular/material',
            version: '20.0.0',
            exports: { './prebuilt-themes/*': { style: './prebuilt-themes/*.css' } }
        });
        write(join(root, 'node_modules/@angular/material/prebuilt-themes/indigo-pink.css'), '.mat {}\n');
        angularJson({
            shop: application(
                esbuildTarget({ styles: ['@angular/material/prebuilt-themes/indigo-pink.css', '@acme/theme/indigo.css', 'src/missing.css', 'missing-package/theme.css'] })
            )
        });

        expect(readAngularProject(root).styles).toEqual([
            join(root, 'node_modules/@angular/material/prebuilt-themes/indigo-pink.css'),
            join(root, 'node_modules/@acme/theme/dist/indigo.css'),
            // Left as paths of the workspace: the runtime says that they are missing.
            join(root, 'src/missing.css'),
            join(root, 'missing-package/theme.css')
        ]);
    });

    it('reads polyfills written as one string', () => {
        angularJson({ shop: application(esbuildTarget({ polyfills: 'zone.js' })) });

        expect(readAngularProject(root).polyfills).toEqual(['zone.js']);
    });

    it('takes the polyfills as the Angular CLI does: a file of the workspace by its path, anything else as a package', () => {
        write(join(root, 'src/polyfills.ts'), "import 'zone.js';\n");
        angularJson({ shop: application(esbuildTarget({ polyfills: ['src/polyfills.ts', '@angular/localize/init', 'zone.js/testing', 'polyfills/gone.js'] })) });

        expect(readAngularProject(root).polyfills).toEqual([join(root, 'src/polyfills.ts'), '@angular/localize/init', 'zone.js/testing', 'polyfills/gone.js']);
    });

    it('takes the build target from targets, as Nx writes it, with an executor', () => {
        angularJson({
            shop: {
                projectType: 'application',
                root: '',
                sourceRoot: 'src',
                targets: { build: { executor: '@angular/build:application', options: { tsConfig: 'tsconfig.app.json' } } }
            }
        });

        expect(readAngularProject(root).name).toBe('shop');
    });

    it.each([
        '@angular/build:application',
        '@angular-devkit/build-angular:application',
        '@angular-devkit/build-angular:browser',
        '@angular-devkit/build-angular:browser-esbuild'
    ])('accepts the builder %s', (builder) => {
        angularJson({ shop: application({ builder, options: { tsConfig: 'tsconfig.app.json' } }) });

        expect(readAngularProject(root).name).toBe('shop');
    });

    it('names the builder it does not support', () => {
        angularJson({ shop: application({ builder: '@nx/angular:webpack-browser', options: { tsConfig: 'tsconfig.app.json' } }) });

        expect(() => readAngularProject(root)).toThrow(/@nx\/angular:webpack-browser.*@angular\/build:application/s);
    });

    it('says when the project has no build target or the target no tsConfig', () => {
        angularJson({ shop: application(undefined) });
        expect(() => readAngularProject(root)).toThrow(/shop has no build target/);

        angularJson({ shop: application({ builder: '@angular/build:application', options: {} }) });
        expect(() => readAngularProject(root)).toThrow(/no tsConfig/);
    });

    it('asks for --project when there are two applications', () => {
        angularJson({ shop: application(esbuildTarget()), admin: application(esbuildTarget()) });

        expect(() => readAngularProject(root)).toThrow(/--project.*admin.*shop/s);
    });

    it('takes the application that --project names, also when there are two', () => {
        angularJson({ shop: application(esbuildTarget()), admin: application(esbuildTarget(), { root: 'projects/admin', sourceRoot: 'projects/admin/src' }) });

        expect(readAngularProject(root, 'admin')).toMatchObject({ name: 'admin', sourceRoot: join(root, 'projects/admin/src') });
    });

    it('lists the projects when --project names none of them, or a library', () => {
        angularJson({ shop: application(esbuildTarget()), 'shop-lib': { projectType: 'library', root: 'projects/shop-lib' } });

        expect(() => readAngularProject(root, 'cart')).toThrow(/cart.*shop/s);
        expect(() => readAngularProject(root, 'shop-lib')).toThrow(/shop-lib is no application/);
    });

    it('says when angular.json holds no application', () => {
        angularJson({ 'shop-lib': { projectType: 'library', root: 'projects/shop-lib' } });

        expect(() => readAngularProject(root)).toThrow(/no application/);
    });

    it('says that there is no angular.json', () => {
        expect(() => readAngularProject(root)).toThrow(`ng-prism-prototype runs in an Angular CLI workspace, and ${root} has no angular.json`);
    });

    it('says that an Nx workspace is not supported yet', () => {
        write(join(root, 'nx.json'), {});
        write(join(root, 'apps/shop/project.json'), { name: 'shop' });

        expect(() => readAngularProject(root)).toThrow('Nx workspaces are not supported yet (planned after 22.10)');
    });

    it('reads an Angular CLI workspace that also has an nx.json', () => {
        write(join(root, 'nx.json'), {});
        angularJson({ shop: application(esbuildTarget()) });

        expect(readAngularProject(root).name).toBe('shop');
    });

    it('says that angular.json is not valid JSON', () => {
        write(join(root, 'angular.json'), '{ "projects": ');

        expect(() => readAngularProject(root)).toThrow(/angular\.json is not valid JSON/);
    });

    it('throws a PrototypeSetupError for everything it reports', () => {
        expect(() => readAngularProject(root)).toThrow(PrototypeSetupError);
    });
});
