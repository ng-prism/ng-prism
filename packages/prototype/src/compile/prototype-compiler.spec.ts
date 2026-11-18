import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppCatalog } from '@ng-prism/core/app-scan';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { openPage, rendered, runPrototype } from '../__test-utils__/page.js';
import { PARTIAL_DECLARATION } from '../__test-utils__/partial-declarations.js';
import { write } from '../__test-utils__/tree.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import { librarySources } from '../sources/component-source.js';
import type { CompilerMessage } from './diagnostics.js';
import { type CompileResult, createPrototypeCompiler, type PrototypeCompiler, type PrototypeCompilerInput } from './prototype-compiler.js';
import { buildRuntime, type Runtime } from './runtime.js';

let fixture: FixtureWorkspace;
let input: PrototypeCompilerInput;
let runtime: Runtime;
let compiler: PrototypeCompiler;

beforeAll(async () => {
    fixture = await createFixtureWorkspace();

    const toolchain = await loadToolchain(fixture.root);
    const project = readAngularProject(fixture.root);
    const config = readPrototypeConfig(fixture.root, toolchain.ts);
    const workDir = prepareWorkDir(fixture.root);
    // Through import(), as the ES module it is (see native-import.ts).
    const { scanApp } = await import('@ng-prism/core/app-scan');
    // The app's catalog as the server scans it, which the compiler asks when an app component cannot be used.
    const appCatalog: AppCatalog = scanApp({
        appRoot: fixture.root,
        tsconfig: project.tsConfig,
        name: project.name,
        importFrom: workDir.work,
        readApi: false,
        generatorVersion: '0.0.0-test'
    }).catalog;

    runtime = await buildRuntime({ project, toolchain, sources: librarySources(fixture.root).sources, config, workDir, prototypeVersion: '0.0.0-test' });
    input = { project, toolchain, config, workDir, runtime, appCatalog: () => appCatalog };
    compiler = createPrototypeCompiler(input);
});

afterAll(() => fixture.cleanup());

/** The bundle of a result that has to be one. */
function js(result: CompileResult): string {
    if (!result.ok) throw new Error(`The prototype does not compile:\n${result.errors.map(({ line, message }) => `- line ${line}: ${message}`).join('\n')}`);
    return result.js;
}

/** The errors of a result that has to fail. */
function errors(result: CompileResult): CompilerMessage[] {
    if (result.ok) throw new Error('The prototype compiles, though it should not.');
    return result.errors;
}

/** A prototype file: one standalone component as the default export, the lines given as they are. */
function prototype(...lines: string[]): string {
    return [...lines, ''].join('\n');
}

/**
 * A compiler for the app built with another tsconfig: `config/tsconfig.<name>.json`, below the app root, which extends
 * tsconfig.app.json by `config`.
 */
function compilerWithTsconfig(name: string, config: { compilerOptions?: object; angularCompilerOptions?: object }): PrototypeCompiler {
    const tsConfig = join(fixture.root, `config/tsconfig.${name}.json`);

    write(tsConfig, { extends: '../tsconfig.app.json', ...config });
    return createPrototypeCompiler({ ...input, project: { ...input.project, tsConfig } });
}

const buttonPrototype = prototype(
    "import { Component } from '@angular/core';",
    "import { ButtonComponent } from 'fixture-lib';",
    '',
    '@Component({',
    "    selector: 'proto-button',",
    '    imports: [ButtonComponent],',
    '    template: \'<lib-button variant="secondary">Save</lib-button>\'',
    '})',
    'export default class Prototype {}'
);

/** `variant` of lib-button takes 'primary' or 'secondary': line 7 binds another value. */
function variantPrototype(variant: string): string {
    return buttonPrototype.replace('variant="secondary"', `variant="${variant}"`);
}

describe('createPrototypeCompiler', () => {
    it('compiles a prototype with a library component into a bundle that reads Angular from the runtime', async () => {
        const result = await compiler.compile({ id: 'p1', source: buttonPrototype });

        expect(result).toMatchObject({ ok: true, warnings: [], file: join(fixture.root, '.ng-prism/prototype/work/p1.ts') });
        expect(js(result)).toContain('window.__prism.modules["@angular/core"]');
        expect(js(result)).toContain('window.__prism.modules["fixture-lib"]');
        // Compiled ahead of time: no partial declaration left for a linker, and no compiler in the page to need one.
        expect(js(result)).not.toMatch(PARTIAL_DECLARATION);
    });

    it('reports a wrong union value with the line in the prototype', async () => {
        expect(await compiler.compile({ id: 'p2', source: variantPrototype('danger') })).toMatchObject({
            ok: false,
            errors: [expect.objectContaining({ line: 7, code: 'TS2322', message: expect.stringContaining('"danger"') })]
        });
    });

    it('bundles app components through the paths alias, the NgModule and a paths entry to a plain JS file', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { SharedModule } from '@shared/shared.module';",
            '',
            "@Component({ selector: 'proto-badge', imports: [SharedModule], template: '<app-badge />' })",
            'export default class Prototype {}'
        );
        const bundle = js(await compiler.compile({ id: 'p3', source }));

        expect(bundle).toContain('"app-badge"');
        // FIXTURE_JS of node_modules/fixture-js/dist/fixture.min.js, which only the `paths` of tsconfig.app.json, the
        // build target's tsconfig, lead to: tsconfig.json, which esbuild would find by itself, does not.
        expect(bundle).toMatch(/=\s*"fixture-js"/);
    });

    it('ignores template errors in app files that the app builds without strictTemplates', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { LooseComponent } from '../../../src/app/loose.component';",
            '',
            "@Component({ selector: 'proto-loose', imports: [LooseComponent], template: '<app-loose />' })",
            'export default class Prototype {}'
        );

        expect(await compiler.compile({ id: 'p4', source })).toMatchObject({ ok: true, warnings: [] });
    });

    describe('with the global declarations of the app, which only the include of its tsconfig brings in', () => {
        /** A prototype that binds `binding` to the `tone` of ToneComponent, typed by the global FixtureTone, on line 7. */
        function tonePrototype(binding: string, body = ''): string {
            return prototype(
                "import { Component } from '@angular/core';",
                "import { ToneComponent } from '../../../src/app/tone.component';",
                '',
                '@Component({',
                "    selector: 'proto-tone',",
                '    imports: [ToneComponent],',
                `    template: '<app-tone ${binding} />'`,
                '})',
                `export default class Prototype {${body}}`
            );
        }

        it('checks an input of an app component that a global type of the app types', async () => {
            expect(errors(await compiler.compile({ id: 'p18', source: tonePrototype('tone="noisy"') }))).toEqual([
                expect.objectContaining({ line: 7, code: 'TS2322', message: expect.stringContaining('"noisy"') })
            ]);
        });

        it('compiles a prototype that uses a global type of the app', async () => {
            const source = tonePrototype('[tone]="tone"', " protected tone: FixtureTone = 'loud'; ");

            expect(await compiler.compile({ id: 'p19', source })).toMatchObject({ ok: true, warnings: [] });
        });
    });

    it('maps a package that a library and the app both import to the runtime', async () => {
        const source = prototype(
            "import { Component, inject } from '@angular/core';",
            "import { FIXTURE_SHARED } from 'fixture-shared';",
            '',
            "@Component({ selector: 'proto-shared', template: '{{ shared }}' })",
            'export default class Prototype {',
            '    protected readonly shared = inject(FIXTURE_SHARED);',
            '}'
        );
        const bundle = js(await compiler.compile({ id: 'p5', source }));

        expect(bundle).toContain('window.__prism.modules["fixture-shared"]');
        expect(bundle).not.toContain('"FIXTURE_SHARED"');
    });

    it('explains a private app component with its module and the mock to build', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { SharedModule } from '@shared/shared.module';",
            '',
            "@Component({ selector: 'proto-secret', imports: [SharedModule], template: '<app-secret />' })",
            'export default class Prototype {}'
        );
        const [error] = errors(await compiler.compile({ id: 'p6', source }));

        expect(error).toMatchObject({ code: 'NG8001', line: 4 });
        expect(error.message).toContain(
            'SecretComponent is declared in SharedModule (src/app/shared/shared.module.ts) and no module exports it, so a prototype cannot import it:' +
                ' rebuild it as a mock whose root element has data-prism-mock="SecretComponent".'
        );
    });

    it('compiles SCSS of a prototype component and of the app components it uses with the library tokens', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { TagComponent } from '../../../src/app/tag.component';",
            '',
            '@Component({',
            "    selector: 'proto-scss',",
            '    imports: [TagComponent],',
            '    template: \'<app-tag>New</app-tag><p class="note">Note</p>\',',
            "    styles: `@use 'fixture-lib/styles/tokens'; .note { margin-block: tokens.$fx-space-gap; }`",
            '})',
            'export default class Prototype {}'
        );
        const bundle = js(await compiler.compile({ id: 'p7', source }));

        // The inline styles of the prototype, in the app's inlineStyleLanguage, and the styleUrl of TagComponent.
        expect(bundle).toContain('margin-block: 16px');
        expect(bundle).toContain('color: #0055ff');
        expect(bundle).not.toContain('tokens.$');
    });

    it('explains an app component of an NgModule in imports with the module to import instead', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { BadgeComponent } from '@shared/shared.module';",
            '',
            "@Component({ selector: 'proto-badge-direct', imports: [BadgeComponent], template: '<app-badge />' })",
            'export default class Prototype {}'
        );
        const found = errors(await compiler.compile({ id: 'p32', source }));

        expect(found).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: 'NG2011',
                    message: expect.stringContaining(
                        "BadgeComponent is declared in an NgModule: import SharedModule from '@shared/shared.module' instead, and remove BadgeComponent from imports."
                    )
                })
            ])
        );
    });

    it("compiles a prototype's styles in SCSS and the app's inline styles as CSS in an app that writes .scss files and sets no inlineStyleLanguage", async () => {
        // The shape of an app whose component schematic writes .scss files: its inline styles are plain CSS.
        const scssFiles = createPrototypeCompiler({ ...input, project: { ...input.project, inlineStyleLanguage: 'css', prototypeStyleLanguage: 'scss' } });

        write(
            join(fixture.root, 'src/app/plain.component.ts'),
            "import { Component } from '@angular/core';\n\n@Component({ selector: 'app-plain', template: '<i class=\"plain\"></i>', styles: '.plain { gap: $app-gap; }' })\nexport class PlainComponent {}\n"
        );

        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { PlainComponent } from '../../../src/app/plain.component';",
            '',
            '@Component({',
            "    selector: 'proto-scss-files',",
            '    imports: [PlainComponent],',
            '    template: \'<app-plain /><p class="note">Note</p>\',',
            "    styles: `@use 'fixture-lib/styles/tokens'; .note { margin-block: tokens.$fx-space-gap; }`",
            '})',
            'export default class Prototype {}'
        );
        const bundle = js(await scssFiles.compile({ id: 'p30', source }));

        expect(bundle).toContain('margin-block: 16px');
        // Not compiled as SCSS, which would fail on the undefined variable: the app builds it as CSS.
        expect(bundle).toContain('$app-gap');
    });

    it('reports SCSS in the styles of a prototype in a CSS app as an error with its line, and compiles plain CSS', async () => {
        const css = createPrototypeCompiler({ ...input, project: { ...input.project, inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' } });
        const withScss = prototype(
            "import { Component } from '@angular/core';",
            '',
            '@Component({',
            "    selector: 'proto-css',",
            '    template: \'<p class="note">Note</p>\',',
            '    styles: `',
            "        @use 'fixture-lib/styles/tokens';",
            '        .note { margin-block: tokens.$fx-space-gap; }',
            '    `',
            '})',
            'export default class Prototype {}'
        );

        expect(errors(await css.compile({ id: 'p31', source: withScss }))).toEqual([
            { line: 7, message: expect.stringContaining('The styles of this app are plain CSS, and `@use` is SCSS') },
            { line: 8, message: expect.stringContaining('`tokens.$fx-space-gap` is SCSS') }
        ]);

        const plain = withScss.replace("        @use 'fixture-lib/styles/tokens';\n", '').replace('tokens.$fx-space-gap', '16px /* tokens.$fx-space-gap */');

        expect(js(await css.compile({ id: 'p31', source: plain }))).toContain('margin-block: 16px');
    });

    it('reports styles of the prototype that do not compile as an error', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            '',
            "@Component({ selector: 'proto-broken-styles', template: '<p>Text</p>', styles: 'p { color: $nowhere; }' })",
            'export default class Prototype {}'
        );

        expect(errors(await compiler.compile({ id: 'p14', source }))).toEqual([
            { message: 'The styles of the component do not compile (line 1 of the styles), so they are left out: Undefined variable.' }
        ]);
    });

    it('takes a stylesheet of an app component anew when it changed since the last compile', async () => {
        const stylesheet = join(fixture.root, 'src/app/tag.component.scss');
        const original = readFileSync(stylesheet, 'utf-8');
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { TagComponent } from '../../../src/app/tag.component';",
            '',
            "@Component({ selector: 'proto-tag', imports: [TagComponent], template: '<app-tag>Tag</app-tag>' })",
            'export default class Prototype {}'
        );

        expect(js(await compiler.compile({ id: 'p15', source }))).toContain('color: #0055ff');
        writeFileSync(stylesheet, original.replace('tokens.$fx-color-brand', '#00aa55'));
        try {
            // TagComponent's own file did not change: only the stylesheet tells the compiler to analyse it again.
            expect(js(await compiler.compile({ id: 'p15', source }))).toContain('color: #00aa55');
        } finally {
            writeFileSync(stylesheet, original);
        }
    });

    it('resolves the imports of app files as TypeScript does, with the tsconfig of a build target below the app root', async () => {
        // rootDirs merges src/ and generated/, so src/app/label.component.ts imports ./generated-label from generated/app/,
        // which only TypeScript knows to find there.
        write(join(fixture.root, 'generated/app/generated-label.ts'), "export const LABEL = 'generated label';\n");
        write(
            join(fixture.root, 'src/app/label.component.ts'),
            [
                "import { Component } from '@angular/core';",
                "import { LABEL } from './generated-label';",
                '',
                "@Component({ selector: 'app-label', template: '{{ label }}' })",
                'export class LabelComponent {',
                '    protected readonly label = LABEL;',
                '}',
                ''
            ].join('\n')
        );

        // A prototype outside the tsconfig's folder, which TypeScript 6 would take for the root of the sources.
        const below = compilerWithTsconfig('rootdirs', { compilerOptions: { rootDirs: ['../src', '../generated'] } });
        const source = prototype(
            "import { Component } from '@angular/core';",
            "import { LabelComponent } from '../../../src/app/label.component';",
            '',
            "@Component({ selector: 'proto-label', imports: [LabelComponent], template: '<app-label />' })",
            'export default class Prototype {}'
        );

        expect(js(await below.compile({ id: 'p16', source }))).toContain('"generated label"');
    });
    it('keeps an extended diagnostic the app raises to error as an error', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            '',
            "@Component({ selector: 'proto-banana', template: '<span ([title])=\"title\"></span>' })",
            'export default class Prototype {',
            "    protected title = 'Banana';",
            '}'
        );

        expect(errors(await compiler.compile({ id: 'p8', source }))).toEqual([expect.objectContaining({ code: 'NG8101', line: 3 })]);
    });

    it('reports the other extended diagnostics as warnings', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            '',
            "@Component({ selector: 'proto-nullish', template: '{{ title ?? \"Untitled\" }}' })",
            'export default class Prototype {',
            "    protected title = 'Title';",
            '}'
        );

        expect(await compiler.compile({ id: 'p9', source })).toMatchObject({ ok: true, warnings: [expect.objectContaining({ code: 'NG8102', line: 3 })] });
    });

    it('returns the fixed code after a failed compile', async () => {
        expect(js(await compiler.compile({ id: 'p10', source: variantPrototype('primary') }))).toContain('"primary"');
        expect(await compiler.compile({ id: 'p10', source: variantPrototype('danger') })).toMatchObject({ ok: false });

        const fixed = js(await compiler.compile({ id: 'p10', source: variantPrototype('secondary') }));

        expect(fixed).toContain('"secondary"');
        expect(fixed).not.toContain('"primary"');
    });

    it('reports an error in ng-prism.prototype.ts by the file, without a line of the prototype', async () => {
        const file = join(fixture.root, 'ng-prism.prototype.ts');
        const original = readFileSync(file, 'utf-8');

        writeFileSync(file, original.replace("useValue: 'Fixture'", 'useValue: NO_SUCH_VALUE'));
        try {
            const [error] = errors(await compiler.compile({ id: 'p11', source: buttonPrototype }));

            expect(error.line).toBeUndefined();
            expect(error.message).toMatch(/^ng-prism\.prototype\.ts, line 5: Cannot find name 'NO_SUCH_VALUE'/);
        } finally {
            writeFileSync(file, original);
        }
        expect(await compiler.compile({ id: 'p11', source: buttonPrototype })).toMatchObject({ ok: true });
    });

    it('bundles the prototype and the config, which the runtime mounts with the providers of the config', async () => {
        const source = prototype(
            "import { Component, inject } from '@angular/core';",
            "import { SharedModule } from '@shared/shared.module';",
            "import { ButtonComponent } from 'fixture-lib';",
            "import { APP_TITLE } from '../../../src/app/tokens';",
            '',
            '@Component({',
            "    selector: 'proto-page',",
            '    imports: [SharedModule, ButtonComponent],',
            "    template: '<h1>{{ title }}</h1><app-badge /><lib-button>Save</lib-button>'",
            '})',
            'export default class Prototype {',
            '    protected readonly title = inject(APP_TITLE);',
            '}'
        );
        const bundle = js(await compiler.compile({ id: 'p12', source }));
        const page = openPage(runtime);

        try {
            const exports = runPrototype(page, bundle);

            await page.prism.mount(exports['prototype'] as Record<string, unknown>, exports['config'] as Record<string, unknown>, page.host);
            await rendered(page);

            // APP_TITLE of the prototype and of ng-prism.prototype.ts are one token: the app file is in the bundle once.
            expect(page.host.querySelector('h1')?.textContent).toBe('Fixture');
            expect(page.host.querySelector('.badge')?.textContent).toBe('shared fixture-js');
            expect(page.host.querySelector('lib-button button')?.textContent).toBe('Save');
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });

    it('compiles one prototype at a time, in the order asked', async () => {
        const results = await Promise.all(['primary', 'danger', 'secondary'].map((variant) => compiler.compile({ id: 'p13', source: variantPrototype(variant) })));

        expect(results.map(({ ok }) => ok)).toEqual([true, false, true]);
        // Each bundle has the code of its own compile, though the three share a file and the code emitted for it.
        expect(js(results[0])).toContain('"primary"');
        expect(js(results[0])).not.toContain('"secondary"');
        expect(js(results[2])).toContain('"secondary"');
    });
});
