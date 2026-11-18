import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { openPage, type Page, rendered, runPrototype, runScript } from '../__test-utils__/page.js';
import { write } from '../__test-utils__/tree.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import { librarySources } from '../sources/component-source.js';
import { type CompileResult, createPrototypeCompiler, type PrototypeCompiler, type PrototypeCompilerInput } from './prototype-compiler.js';
import { buildRuntime, type Runtime } from './runtime.js';

let fixture: FixtureWorkspace;
let input: PrototypeCompilerInput;
let runtime: Runtime;
/** A compiler of its own for each test, so that each starts with an empty layer. */
let compiler: PrototypeCompiler;
/** Each compile writes a file of its own, so that the compilers of the tests do not share one. */
let ids = 0;

beforeAll(async () => {
    fixture = await createFixtureWorkspace();

    const toolchain = await loadToolchain(fixture.root);
    const project = readAngularProject(fixture.root);
    const config = readPrototypeConfig(fixture.root, toolchain.ts);
    const workDir = prepareWorkDir(fixture.root);

    runtime = await buildRuntime({ project, toolchain, sources: librarySources(fixture.root).sources, config, workDir, prototypeVersion: '0.0.0-test' });
    input = { project, toolchain, config, workDir, runtime, appCatalog: () => undefined };
});

beforeEach(() => {
    compiler = createPrototypeCompiler(input);
});

afterAll(() => fixture.cleanup());

type Compiled = Extract<CompileResult, { ok: true }>;

async function compile(source: string): Promise<Compiled> {
    const result = await compiler.compile({ id: `layer${(ids += 1)}`, source });

    if (!result.ok) throw new Error(`The prototype does not compile:\n${result.errors.map(({ line, message }) => `- line ${line}: ${message}`).join('\n')}`);
    return result;
}

/** A prototype that shows `text` and the badge that SharedModule exports (which uses fixture-shared and fixture-js). */
function badgePrototype(text: string): string {
    return [
        "import { Component } from '@angular/core';",
        "import { SharedModule } from '@shared/shared.module';",
        '',
        `@Component({ selector: 'proto-badge', imports: [SharedModule], template: '<p class="text">${text}</p><app-badge />' })`,
        'export default class Prototype {}',
        ''
    ].join('\n');
}

/** A prototype with TagComponent, a standalone app component that the badge prototype does not reach. */
const TAG_PROTOTYPE = [
    "import { Component } from '@angular/core';",
    "import { TagComponent } from '../../../src/app/tag.component';",
    '',
    "@Component({ selector: 'proto-tag', imports: [TagComponent], template: '<app-tag>Tag</app-tag>' })",
    'export default class Prototype {}',
    ''
].join('\n');

/** A prototype that shows APP_TITLE, which ng-prism.prototype.ts provides, next to the badge. */
const TITLE_PROTOTYPE = [
    "import { Component, inject } from '@angular/core';",
    "import { SharedModule } from '@shared/shared.module';",
    "import { APP_TITLE } from '../../../src/app/tokens';",
    '',
    "@Component({ selector: 'proto-title', imports: [SharedModule], template: '<h1>{{ title }}</h1><app-badge />' })",
    'export default class Prototype {',
    '    protected readonly title = inject(APP_TITLE);',
    '}',
    ''
].join('\n');

/** A page with the runtime, then the layer, then the bundle of the prototype loaded, as the view loads them. */
function pageWith(result: Compiled): { page: Page; exports: Record<string, unknown> } {
    const page = openPage(runtime);

    runScript(page.dom, result.layer.js);
    return { page, exports: runPrototype(page, result.js) };
}

/** The `window.__prism.app` that a layer sets. */
function appOf(page: Page): { version: string; files: Record<string, Record<string, unknown>> } {
    return page.prism.app as { version: string; files: Record<string, Record<string, unknown>> };
}

function occurrences(text: string, part: string): number {
    return text.split(part).length - 1;
}

describe('the app layer of the prototypes', () => {
    it('reuses the app layer for a follow-up compile that reaches no new file', async () => {
        const first = await compile(badgePrototype('First'));
        const second = await compile(badgePrototype('Second'));

        expect(first.layer.files).toEqual(
            expect.arrayContaining(['ng-prism.prototype.ts', 'src/app/tokens.ts', 'src/app/shared/shared.module.ts', 'fixture-js/dist/fixture.min.js'])
        );
        // Not built again: the same layer.
        expect(second.layer).toBe(first.layer);
        expect(second.layer.version).toBe(first.layer.version);
        // The prototype's own code, and the app's code from the layer: not SharedModule with its components (the secret
        // one included), nor the file of fixture-js.
        expect(second.js).toContain('Second');
        expect(second.js).toMatch(/window\.__prism\.app\b[^;]*\.files\["src\/app\/shared\/shared\.module\.ts"\]/);
        expect(second.js).not.toContain('ɵɵdefineNgModule');
        expect(second.js).not.toContain('secret');
        expect(second.js).not.toContain('fixture-js');
        expect(second.layer.js).toContain('secret');
        expect(second.js.length).toBeLessThan(first.layer.js.length);
    });

    it('extends the layer when a prototype reaches an app file it lacks', async () => {
        const badge = await compile(badgePrototype('Badge'));
        const tag = await compile(TAG_PROTOTYPE);

        expect(badge.layer.files).not.toContain('src/app/tag.component.ts');
        expect(tag.layer.version).not.toBe(badge.layer.version);
        expect(tag.layer.files).toEqual(expect.arrayContaining([...badge.layer.files, 'src/app/tag.component.ts']));
        // The styles of TagComponent, compiled from its stylesheet, are in the layer only.
        expect(tag.js).not.toContain('#0055ff');
        expect(tag.layer.js).toContain('#0055ff');

        // The badge again: the layer that has both serves it as it is.
        expect((await compile(badgePrototype('Badge again'))).layer.version).toBe(tag.layer.version);
    });

    it('rebuilds the layer when the emitted code of one of its files changes', async () => {
        const module = join(fixture.root, 'src/app/shared/shared.module.ts');
        const original = readFileSync(module, 'utf-8');
        const before = await compile(badgePrototype('Before'));

        writeFileSync(module, original.replace('<span class="badge">', '<span class="badge changed">'));
        try {
            const after = await compile(badgePrototype('After'));

            expect(after.layer.version).not.toBe(before.layer.version);
            expect(after.layer.files).toEqual(before.layer.files);
            expect(after.layer.js).toContain('badge changed');
            expect(before.layer.js).not.toContain('badge changed');
        } finally {
            writeFileSync(module, original);
        }
    });

    it('starts a new layer when the one it has no longer builds, as when a file it holds imports one removed since', async () => {
        const gone = join(fixture.root, 'src/app/gone.ts');
        const user = join(fixture.root, 'src/app/uses-gone.component.ts');

        write(gone, "export const GONE = 'gone';\n");
        write(
            user,
            [
                "import { Component } from '@angular/core';",
                "import { GONE } from './gone';",
                '',
                "@Component({ selector: 'app-uses-gone', template: '{{ gone }}' })",
                'export class UsesGoneComponent {',
                '    protected readonly gone = GONE;',
                '}',
                ''
            ].join('\n')
        );
        try {
            const first = await compile(
                [
                    "import { Component } from '@angular/core';",
                    "import { UsesGoneComponent } from '../../../src/app/uses-gone.component';",
                    '',
                    "@Component({ selector: 'proto-gone', imports: [UsesGoneComponent], template: '<app-uses-gone />' })",
                    'export default class Prototype {}',
                    ''
                ].join('\n')
            );

            expect(first.layer.files).toContain('src/app/gone.ts');
            rmSync(gone);

            // The badge does not reach the component, so nothing compiles it again: the layer still has its code, which
            // imports the removed file.
            const badge = await compile(badgePrototype('After the removal'));

            expect(badge.layer.files).toEqual(expect.arrayContaining(['src/app/shared/shared.module.ts']));
            expect(badge.layer.files).not.toContain('src/app/gone.ts');
            expect(badge.layer.files).not.toContain('src/app/uses-gone.component.ts');
        } finally {
            rmSync(gone, { force: true });
            rmSync(user, { force: true });
        }
    });

    it('keeps the class names of app and Angular code readable in the bundles', async () => {
        const result = await compile(badgePrototype('Names'));
        const { page, exports } = pageWith(result);

        try {
            // Without keepNames, the minifier renames each class, and Angular's errors name `t` rather than the class.
            expect(appOf(page).files['src/app/shared/shared.module.ts']['BadgeComponent']).toHaveProperty('name', 'BadgeComponent');
            expect((exports['prototype'] as { default: { name: string } }).default.name).toBe('Prototype');
            expect((page.prism.modules['@angular/common'] as { DatePipe: { name: string } }).DatePipe.name).toBe('DatePipe');
        } finally {
            page.dom.window.close();
        }
    });

    it('runs a file of the layer only when the prototype in the page takes it', async () => {
        // An app component whose module counts how often it ran, as app code that reads localStorage runs when loaded.
        write(
            join(fixture.root, 'src/app/loud.component.ts'),
            [
                "import { Component } from '@angular/core';",
                '',
                'const scope = globalThis as { loudRuns?: number };',
                'scope.loudRuns = (scope.loudRuns ?? 0) + 1;',
                '',
                "@Component({ selector: 'app-loud', template: 'Loud' })",
                'export class LoudComponent {}',
                ''
            ].join('\n')
        );

        const loud = await compile(
            [
                "import { Component } from '@angular/core';",
                "import { LoudComponent } from '../../../src/app/loud.component';",
                '',
                "@Component({ selector: 'proto-loud', imports: [LoudComponent], template: '<app-loud />' })",
                'export default class Prototype {}',
                ''
            ].join('\n')
        );
        const badge = await compile(badgePrototype('Quiet'));

        expect(badge.layer.files).toContain('src/app/loud.component.ts');

        for (const [result, runs] of [
            [badge, undefined],
            [loud, 1]
        ] as const) {
            const { page, exports } = pageWith(result);

            try {
                await page.prism.mount(exports['prototype'] as Record<string, unknown>, exports['config'] as Record<string, unknown>, page.host);
                await rendered(page);

                expect((page.dom.window as unknown as { loudRuns?: number }).loudRuns).toBe(runs);
                expect(page.errors).toEqual([]);
            } finally {
                page.dom.window.close();
            }
        }
    });

    it('leaves what the runtime holds to the runtime, though a file of the layer imports it', async () => {
        const result = await compile(
            [
                "import { Component } from '@angular/core';",
                "import { toSignal } from '@angular/core/rxjs-interop';",
                "import { of } from 'rxjs';",
                '',
                "@Component({ selector: 'proto-signal', template: '<p>{{ value() }}</p>' })",
                'export default class Prototype {',
                "    protected readonly value = toSignal(of('from RxJS'), { requireSync: true });",
                '}',
                ''
            ].join('\n')
        );
        const { page, exports } = pageWith(result);

        try {
            // rxjs-interop.mjs is no part of the runtime, the chunks of @angular/core it imports are.
            expect(result.layer.files.filter((key) => key.startsWith('@angular/core/'))).toEqual(['@angular/core/fesm2022/rxjs-interop.mjs']);

            await page.prism.mount(exports['prototype'] as Record<string, unknown>, exports['config'] as Record<string, unknown>, page.host);
            await rendered(page);

            // A second copy of inject() and DestroyRef would fail with NG0203 here.
            expect(page.host.querySelector('p')?.textContent).toBe('from RxJS');
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });

    it('builds a layer from an app file whose package has a browser field that disables a file and a built-in', async () => {
        const dir = join(fixture.root, 'node_modules/fixture-browser');

        write(join(dir, 'package.json'), {
            name: 'fixture-browser',
            version: '1.0.0',
            main: 'index.js',
            types: 'index.d.ts',
            browser: { './node.js': false, fs: false }
        });
        write(
            join(dir, 'index.js'),
            "var node = require('./node.js');\nvar fs = require('fs');\nmodule.exports = function kinds() { return [typeof node, typeof fs].join(); };\n"
        );
        // Code for Node only, which a browser build cannot bundle: crypto is a built-in, and not disabled.
        write(join(dir, 'node.js'), "module.exports = require('crypto').randomBytes;\n");
        write(join(dir, 'index.d.ts'), 'declare function kinds(): string;\nexport = kinds;\n');
        write(
            join(fixture.root, 'src/app/kinds.component.ts'),
            [
                "import { Component } from '@angular/core';",
                "import kinds from 'fixture-browser';",
                '',
                "@Component({ selector: 'app-kinds', template: '<p class=\"kinds\">{{ kinds }}</p>' })",
                'export class KindsComponent {',
                '    protected readonly kinds = kinds();',
                '}',
                ''
            ].join('\n')
        );

        const result = await compile(
            [
                "import { Component } from '@angular/core';",
                "import { KindsComponent } from '../../../src/app/kinds.component';",
                '',
                "@Component({ selector: 'proto-kinds', imports: [KindsComponent], template: '<app-kinds />' })",
                'export default class Prototype {}',
                ''
            ].join('\n')
        );
        const { page, exports } = pageWith(result);

        try {
            expect(result.layer.files).toEqual(expect.arrayContaining(['src/app/kinds.component.ts', 'fixture-browser/index.js']));
            expect(result.layer.files.filter((key) => key.includes('(disabled)') || key.endsWith('node.js'))).toEqual([]);

            await page.prism.mount(exports['prototype'] as Record<string, unknown>, exports['config'] as Record<string, unknown>, page.host);
            await rendered(page);

            expect(page.host.querySelector('.kinds')?.textContent).toBe('object,object');
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });

    it('hands a prototype a CommonJS package of the layer as its module.exports', async () => {
        write(join(fixture.root, 'node_modules/fixture-cjs/package.json'), { name: 'fixture-cjs', version: '1.0.0', main: 'index.js', types: 'index.d.ts' });
        write(join(fixture.root, 'node_modules/fixture-cjs/index.js'), "module.exports = function legacy() { return 'from CommonJS'; };\n");
        write(join(fixture.root, 'node_modules/fixture-cjs/index.d.ts'), 'declare function legacy(): string;\nexport = legacy;\n');

        const result = await compile(
            [
                "import { Component } from '@angular/core';",
                "import legacy from 'fixture-cjs';",
                '',
                "@Component({ selector: 'proto-cjs', template: '<p>{{ text }}</p>' })",
                'export default class Prototype {',
                '    protected readonly text = legacy();',
                '}',
                ''
            ].join('\n')
        );
        const { page, exports } = pageWith(result);

        try {
            expect(result.layer.files).toContain('fixture-cjs/index.js');
            expect(result.js).not.toContain('from CommonJS');

            await page.prism.mount(exports['prototype'] as Record<string, unknown>, exports['config'] as Record<string, unknown>, page.host);
            await rendered(page);

            expect(page.host.querySelector('p')?.textContent).toBe('from CommonJS');
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });

    it('mounts runtime, layer and prototype together', async () => {
        const result = await compile(TITLE_PROTOTYPE);
        const { page, exports } = pageWith(result);

        try {
            expect(appOf(page).version).toBe(result.layer.version);

            await page.prism.mount(exports['prototype'] as Record<string, unknown>, exports['config'] as Record<string, unknown>, page.host);
            await rendered(page);

            // APP_TITLE of the prototype and of ng-prism.prototype.ts are one token, from the one tokens.ts in the layer.
            expect(page.host.querySelector('h1')?.textContent).toBe('Fixture');
            expect(page.host.querySelector('.badge')?.textContent).toBe('shared fixture-js');
            expect(page.errors).toEqual([]);
            // The token is created once, in the layer (`new InjectionToken("APP_TITLE")`); the prototype only reads it.
            expect(occurrences(result.layer.js, '"APP_TITLE"')).toBe(1);
            expect(result.js).not.toContain('"APP_TITLE"');
        } finally {
            page.dom.window.close();
        }
    });

    it('hands a prototype that takes nothing from the app the empty layer', async () => {
        // Without ng-prism.prototype.ts, which every prototype of an app that has one takes from the layer.
        compiler = createPrototypeCompiler({ ...input, config: { ...input.config, file: undefined, hasProviders: false } });

        const tag = await compile(TAG_PROTOTYPE);
        const lone = await compile(
            [
                "import { Component } from '@angular/core';",
                '',
                "@Component({ selector: 'proto-lone', template: '<p>Alone</p>' })",
                'export default class Prototype {}',
                ''
            ].join('\n')
        );

        expect(tag.layer.files).toEqual(['src/app/tag.component.ts']);
        // Built against the layer of the tag, but it takes none of its files: the view need not load it.
        expect(lone.layer.files).toEqual([]);
        expect(lone.layer.js.length).toBeLessThan(200);
        expect(lone.layer.version).not.toBe(tag.layer.version);
    });
});
