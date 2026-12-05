import { chmodSync, cpSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { openPage, type Page, rendered, runPrototype } from '../__test-utils__/page.js';
import { PARTIAL_DECLARATION } from '../__test-utils__/partial-declarations.js';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import { type ComponentSource, librarySources } from '../sources/component-source.js';
import { globalsPlugin, linkerPlugin } from './esbuild-plugins.js';
import { runtimeFileKey } from './runtime-file-key.js';
import { browserBuildOptions, buildRuntime, type Runtime, type RuntimeInput } from './runtime.js';

let fixture: FixtureWorkspace;
let input: RuntimeInput;
/** Temp folders besides the fixture, removed at the end. */
const temps: string[] = [];
/** How many prototype files the specs wrote. */
let prototypes = 0;

function tempDir(prefix: string): string {
    const dir = makeTempDir(prefix);

    temps.push(dir);
    return dir;
}

beforeAll(async () => {
    fixture = await createFixtureWorkspace();

    const toolchain = await loadToolchain(fixture.root);

    input = {
        project: readAngularProject(fixture.root),
        toolchain,
        sources: librarySources(fixture.root).sources,
        config: readPrototypeConfig(fixture.root, toolchain.ts),
        workDir: prepareWorkDir(fixture.root),
        prototypeVersion: '0.0.0-test'
    };
});

afterAll(() => {
    fixture.cleanup();
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** The input with a work folder of its own, so that a variant of the runtime does not take the place of the main one in the cache. */
function variant(change: Partial<RuntimeInput>): RuntimeInput {
    return { ...input, workDir: prepareWorkDir(tempDir('runtime-variant')), ...change };
}

/**
 * The source of a prototype module whose default export is the class `Prototype`, written as a partial declaration,
 * which the linker compiles, so that the test needs no compiler. `body` comes first: imports, and the class.
 */
function prototypeSource(body: string[], component: { selector: string; template: string; dependencies?: string }, rest: string[] = []): string {
    const version = input.toolchain.angularVersion;

    return [
        "import * as i0 from '@angular/core';",
        ...body,
        `Prototype.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: '12.0.0', version: '${version}', ngImport: i0, type: Prototype, deps: [], target: i0.ɵɵFactoryTarget.Component });`,
        `Prototype.ɵcmp = i0.ɵɵngDeclareComponent({ minVersion: '14.0.0', version: '${version}', type: Prototype, isStandalone: true,`,
        `    selector: ${JSON.stringify(component.selector)}, ngImport: i0, template: ${JSON.stringify(component.template)}, dependencies: ${component.dependencies ?? '[]'} });`,
        'export default Prototype;',
        ...rest,
        ''
    ].join('\n');
}

/** A prototype that shows the token `TITLE`, which its `providers` set to `title`, and the icon of fixture-lib. */
function titlePrototype(title: string): string {
    return prototypeSource(
        [
            "import { IconComponent } from 'fixture-lib/icons';",
            "export const TITLE = new i0.InjectionToken('TITLE');",
            'export class Prototype {',
            '    title = i0.inject(TITLE);',
            '    constructor() { i0.inject(i0.DestroyRef).onDestroy(() => { globalThis.destroyed = (globalThis.destroyed ?? 0) + 1; }); }',
            '}'
        ],
        {
            selector: 'proto-root',
            template: '<h1>{{ title }}</h1><lib-icon name="heart" />',
            dependencies: "[{ kind: 'component', type: IconComponent, selector: 'lib-icon', inputs: ['name'] }]"
        },
        [`export const providers = [{ provide: TITLE, useValue: ${JSON.stringify(title)} }];`]
    );
}

/** A prototype that takes a value from RxJS through `toSignal` of `@angular/core/rxjs-interop`, which the runtime does not hold. */
const SIGNAL_PROTOTYPE_BODY = [
    "import { toSignal } from '@angular/core/rxjs-interop';",
    "import { of } from 'rxjs';",
    'export class Prototype {',
    "    value = toSignal(of('from RxJS'), { requireSync: true });",
    '}'
];

/**
 * A prototype as the compiler hands it to the view: a bundle that takes every module and every file the runtime holds
 * from it, and bundles the rest. `inputs` are the files it bundled, absolute.
 */
async function bundlePrototype(runtime: Runtime, source: string): Promise<{ js: string; inputs: string[] }> {
    // In the work folder of the app, as the compiler writes a prototype, so that imports resolve through its node_modules.
    const dir = realpathSync(input.workDir.work);
    const file = join(dir, `prototype-${(prototypes += 1)}.mjs`);

    write(file, source);

    const standIns = new Set<string>();
    const result = await esbuild.build({
        entryPoints: [file],
        absWorkingDir: dir,
        ...browserBuildOptions(runtime.zone),
        bundle: true,
        format: 'iife',
        globalName: '__prismPrototype',
        write: false,
        metafile: true,
        logLevel: 'silent',
        plugins: [globalsPlugin(runtime, { standIns }), linkerPlugin(input.toolchain, new Map())]
    });

    // Without the made-up modules of the plugins, such as `ng-prism-runtime:modules:@angular/core`, and without the files
    // that a stand-in at their own path takes from the runtime.
    const inputs = Object.keys(result.metafile.inputs)
        .filter((path) => !/^[\w-]+:/.test(path))
        .map((path) => resolve(dir, path))
        .filter((path) => !standIns.has(path));

    return { js: result.outputFiles[0].text, inputs };
}

async function loadPrototype(page: Page, runtime: Runtime, source: string): Promise<Record<string, unknown>> {
    return runPrototype(page, (await bundlePrototype(runtime, source)).js);
}

describe('buildRuntime', () => {
    it('bundles one copy of Angular, linked, and exposes the library entry points', async () => {
        const runtime = await buildRuntime(input);

        expect(runtime.modules).toEqual(expect.arrayContaining(['@angular/core', '@angular/forms', 'fixture-lib', 'fixture-lib/icons']));
        expect(runtime.bundledPackages.filter((dir) => dir.endsWith('/@angular/core'))).toHaveLength(1);
        expect(runtime.js).not.toMatch(PARTIAL_DECLARATION);
    });

    it('exposes a package that a library imports, so that the app shares it', async () => {
        expect((await buildRuntime(input)).modules).toContain('fixture-shared');
    });

    it('replaces @ng-prism/core with decorators that do nothing', async () => {
        expect((await buildRuntime(input)).bundledPackages.some((dir) => dir.includes('@ng-prism/core'))).toBe(false);
    });

    it('exposes every file of node_modules it bundles by its key, the chunks of Angular included', async () => {
        const { files } = await buildRuntime(input);

        expect(files).toEqual(expect.arrayContaining(['@angular/core/fesm2022/core.mjs', 'fixture-lib/icons/index.js', 'fixture-shared/index.js']));
        expect(files.filter((key) => /^@angular\/core\/fesm2022\/_[^/]+-chunk\.mjs$/.test(key)).length).toBeGreaterThan(0);
        expect(files).toEqual([...files].sort());
    });

    it('holds a CommonJS package as its module.exports, and names it among commonjs', async () => {
        const dir = join(fixture.root, 'node_modules/cjs-counter');

        write(join(dir, 'package.json'), { name: 'cjs-counter', version: '1.0.0', main: 'index.js' });
        write(join(dir, 'index.js'), "module.exports = function counter() { return 'counted'; };\nmodule.exports.helper = require('./helper');\n");
        write(join(dir, 'helper.js'), "module.exports = 'helped';\n");
        try {
            const other: ComponentSource = { kind: 'library', name: 'other-lib', runtimeModules: ['cjs-counter'], setup: [], styles: [] };
            const runtime = await buildRuntime(variant({ sources: [...input.sources, other] }));
            const page = openPage(runtime);

            try {
                const counter = page.prism.modules['cjs-counter'] as (() => string) & { helper: string };

                expect(runtime.commonjs).toEqual(['cjs-counter', 'cjs-counter/helper.js', 'cjs-counter/index.js']);
                expect(counter()).toBe('counted');
                expect(counter.helper).toBe('helped');
                expect(page.prism.files['cjs-counter/helper.js']).toBe('helped');
            } finally {
                page.dom.window.close();
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('holds a JSON file as its value, so that a CommonJS file of a prototype that requires it gets the value', async () => {
        const dir = join(fixture.root, 'node_modules/cjs-list');

        write(join(dir, 'package.json'), { name: 'cjs-list', version: '1.0.0', main: 'index.js' });
        write(join(dir, 'index.js'), "module.exports = require('./list.json');\n");
        // Not in the runtime: the prototype bundles it, and it requires the JSON file that the runtime holds. Indexes
        // and `length` would also work on a namespace object that only copies the array's properties.
        write(join(dir, 'joined.js'), "var list = require('./list.json');\nmodule.exports = Array.isArray(list) ? list.join() : 'no array';\n");
        write(join(dir, 'list.json'), '["a", "b", "c"]\n');
        try {
            const other: ComponentSource = { kind: 'library', name: 'other-lib', runtimeModules: ['cjs-list'], setup: [], styles: [] };
            const runtime = await buildRuntime(variant({ sources: [...input.sources, other] }));
            const page = openPage(runtime);

            try {
                const prototype = await loadPrototype(page, runtime, "import joined from 'cjs-list/joined.js';\nexport { joined };\n");

                expect(runtime.files).toContain('cjs-list/list.json');
                expect(runtime.commonjs).toContain('cjs-list/list.json');
                expect(prototype['joined']).toBe('a,b,c');
            } finally {
                page.dom.window.close();
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('leaves out what the browser field of a package disables, a file of its own and a built-in', async () => {
        const dir = join(fixture.root, 'node_modules/browser-kinds');

        write(join(dir, 'package.json'), { name: 'browser-kinds', version: '1.0.0', main: 'index.js', browser: { './node.js': false, fs: false } });
        write(
            join(dir, 'index.js'),
            "var node = require('./node.js');\nvar fs = require('fs');\nmodule.exports = function kinds() { return [typeof node, typeof fs].join(); };\n"
        );
        // Code for Node only, which a browser build cannot bundle: crypto is a built-in, and not disabled.
        write(join(dir, 'node.js'), "module.exports = require('crypto').randomBytes;\n");
        try {
            const other: ComponentSource = { kind: 'library', name: 'other-lib', runtimeModules: ['browser-kinds'], setup: [], styles: [] };
            const runtime = await buildRuntime(variant({ sources: [...input.sources, other] }));
            const page = openPage(runtime);

            try {
                // esbuild names a disabled module `(disabled):<path>`: no file, so nothing a prototype could take.
                expect(runtime.files).toContain('browser-kinds/index.js');
                expect(runtime.files.filter((key) => key.startsWith('browser-kinds/'))).toEqual(['browser-kinds/index.js']);
                expect(runtime.files.filter((key) => key.includes('(disabled)'))).toEqual([]);
                expect((page.prism.modules['browser-kinds'] as () => string)()).toBe('object,object');
            } finally {
                page.dom.window.close();
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('shares no file of a package that is in it twice, and says so', async () => {
        const nested = join(fixture.root, 'node_modules/fixture-lib/node_modules/fixture-shared');

        // fixture-lib brings a copy of its own, and another library uses the one of the app.
        cpSync(join(fixture.root, 'node_modules/fixture-shared'), nested, { recursive: true });
        try {
            const other: ComponentSource = { kind: 'library', name: 'other-lib', runtimeModules: ['fixture-shared'], setup: [], styles: [] };
            const { files, warnings } = await buildRuntime(variant({ sources: [...input.sources, other] }));

            expect(files).not.toContain('fixture-shared/index.js');
            expect(files).toContain('fixture-lib/icons/index.js');
            expect(warnings).toEqual(expect.arrayContaining([expect.stringMatching(/fixture-shared is in the runtime of the prototypes twice/)]));
        } finally {
            rmSync(join(fixture.root, 'node_modules/fixture-lib/node_modules'), { recursive: true, force: true });
        }
    });

    it('leaves out an entry point that does not build, names the package it misses, and refuses it to a prototype by name', async () => {
        const dir = join(fixture.root, 'node_modules/fixture-optional');

        // A secondary entry point with an optional peer that the app does not install.
        write(join(dir, 'package.json'), {
            name: 'fixture-optional',
            version: '1.0.0',
            exports: { '.': './index.js', './charts': './charts.js' },
            type: 'module'
        });
        write(join(dir, 'index.js'), "export const plain = 'plain';\n");
        write(join(dir, 'charts.js'), "import { Chart } from 'fixture-chart-peer';\nexport const chart = () => new Chart();\n");
        try {
            const other: ComponentSource = {
                kind: 'library',
                name: 'fixture-optional',
                runtimeModules: ['fixture-optional', 'fixture-optional/charts'],
                setup: [],
                styles: []
            };
            const runtime = await buildRuntime(variant({ sources: [...input.sources, other] }));
            const page = openPage(runtime);

            try {
                expect(runtime.modules).toEqual(expect.arrayContaining(['fixture-lib', 'fixture-optional']));
                expect(runtime.modules).not.toContain('fixture-optional/charts');
                expect(runtime.warnings).toEqual(
                    expect.arrayContaining([
                        expect.stringMatching(
                            /^fixture-optional\/charts is left out of the runtime of the prototypes: it imports fixture-chart-peer, which is not installed/
                        )
                    ])
                );
                expect(runtime.dropped).toEqual([{ module: 'fixture-optional/charts', reason: 'it imports fixture-chart-peer, which is not installed' }]);
                expect(page.prism.modules['fixture-optional']).toMatchObject({ plain: 'plain' });
            } finally {
                page.dom.window.close();
            }

            await expect(bundlePrototype(runtime, "import { chart } from 'fixture-optional/charts';\nexport { chart };\n")).rejects.toThrow(
                /fixture-optional\/charts is left out of the runtime of the prototypes: it imports fixture-chart-peer/
            );
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('keeps a runtime that cannot be cached, and says so in a warning', async () => {
        const workDir = prepareWorkDir(tempDir('runtime-read-only'));

        // A cache folder the server may not write to.
        chmodSync(workDir.cache, 0o555);
        try {
            const runtime = await buildRuntime(variant({ workDir }));

            expect(runtime.fromCache).toBe(false);
            expect(runtime.modules).toContain('fixture-lib');
            expect(runtime.warnings).toEqual(
                expect.arrayContaining([expect.stringMatching(/^The runtime of the prototypes could not be cached in .*: the next start builds it again\.$/)])
            );
        } finally {
            chmodSync(workDir.cache, 0o755);
        }
    });

    it('reuses the cached runtime when nothing changed', async () => {
        await buildRuntime(input);

        expect((await buildRuntime(input)).fromCache).toBe(true);
    });

    it('builds anew when a partial of the global styles changes, though the stylesheet that loads it did not', async () => {
        const partial = join(fixture.root, 'src/styles/_theme.scss');
        const original = readFileSync(partial, 'utf-8');
        const own = variant({});

        await buildRuntime(own);
        expect((await buildRuntime(own)).fromCache).toBe(true);

        writeFileSync(partial, '$app-text: #2b2b2b;\n');
        // A time of its own, so that the change shows on a file system with coarse modification times as well.
        utimesSync(partial, new Date(2030, 0, 1), new Date(2030, 0, 1));
        try {
            const rebuilt = await buildRuntime(own);

            expect(rebuilt.fromCache).toBe(false);
            expect(rebuilt.css).toContain('#2b2b2b');
        } finally {
            writeFileSync(partial, original);
        }
    });

    it('takes the global styles of the libraries first, then those of the app', async () => {
        const { css, warnings } = await buildRuntime(input);

        expect(css).toContain('url(data:font/woff2;base64,');
        expect(css.indexOf('Fixture Icons')).toBeLessThan(css.indexOf('#1a1a1a'));
        expect(warnings).toEqual([expect.stringContaining('1 image')]);
    });

    it("takes the styles of ng-prism.prototype.ts in place of the app's", async () => {
        write(join(fixture.root, 'src/prototype.css'), '.prototype-only { color: red; }\n');

        const { css } = await buildRuntime(variant({ config: { ...input.config, styles: ['src/prototype.css'] } }));

        expect(css).toContain('.prototype-only');
        expect(css).toContain('Fixture Icons');
        expect(css).not.toContain('#1a1a1a');
    });

    it('takes a stylesheet of ng-prism.prototype.ts that names a package, as the styles of the build target may', async () => {
        write(join(fixture.root, 'node_modules/fixture-theme/package.json'), { name: 'fixture-theme', version: '1.0.0' });
        write(join(fixture.root, 'node_modules/fixture-theme/prebuilt/indigo.css'), '.fixture-theme-indigo { color: indigo; }\n');

        const { css, warnings } = await buildRuntime(variant({ config: { ...input.config, styles: ['fixture-theme/prebuilt/indigo.css'] } }));

        expect(css).toContain('.fixture-theme-indigo');
        expect(warnings.filter((warning) => warning.includes('fixture-theme'))).toEqual([]);
    });

    it("resolves the libraries from node_modules, never through the paths of the app's tsconfig", async () => {
        const tsconfig = join(fixture.root, 'tsconfig.json');
        const original = readFileSync(tsconfig, 'utf-8');

        // A file that exists: esbuild would take it for the package if it followed the paths.
        write(join(fixture.root, 'src/not-the-library.ts'), "export const ButtonComponent = 'not-the-library';\n");
        write(tsconfig, { compilerOptions: { baseUrl: '.', ignoreDeprecations: '6.0', paths: { 'fixture-lib': ['src/not-the-library.ts'] } } });

        try {
            const { js } = await buildRuntime(variant({}));

            expect(js).not.toContain('not-the-library');
            expect(js).toContain('lib-button');
        } finally {
            writeFileSync(tsconfig, original);
        }
    });
});

describe('the runtime in the page', () => {
    let runtime: Runtime;
    let page: Page;

    beforeAll(async () => {
        runtime = await buildRuntime(input);
    });

    beforeEach(() => {
        page = openPage(runtime);
    });

    afterEach(() => page.dom.window.close());

    it('leaves nothing of @angular/core to a prototype that the runtime holds, such as the chunks of rxjs-interop', async () => {
        const { js, inputs } = await bundlePrototype(runtime, prototypeSource(SIGNAL_PROTOTYPE_BODY, { selector: 'proto-signal', template: '<p>{{ value() }}</p>' }));
        const core = inputs.map((path) => runtimeFileKey(path)).filter((key) => key?.startsWith('@angular/core/'));

        // rxjs-interop.mjs itself is in no part of the runtime, so the prototype bundles it, and only it.
        expect(core).toEqual(['@angular/core/fesm2022/rxjs-interop.mjs']);
        expect(js).toMatch(/window\.__prism\.files\["@angular\/core\/fesm2022\/_[^"]+-chunk\.mjs"\]/);
    });

    it('runs a prototype whose toSignal shares the injection context with the runtime', async () => {
        const prototype = await loadPrototype(page, runtime, prototypeSource(SIGNAL_PROTOTYPE_BODY, { selector: 'proto-signal', template: '<p>{{ value() }}</p>' }));

        await page.prism.mount(prototype, undefined, page.host);
        await rendered(page);

        // A second copy of inject() and DestroyRef would fail with NG0203 here.
        expect(page.host.querySelector('p')?.textContent).toBe('from RxJS');
        expect(page.errors).toEqual([]);
    });

    it('bootstraps the default export with the setup of the libraries, then the providers of the config and of the prototype', async () => {
        const prototype = await loadPrototype(page, runtime, titlePrototype('From the prototype'));

        await page.prism.mount(prototype, { default: { providers: [{ provide: prototype['TITLE'], useValue: 'From the config' }] } }, page.host);
        await rendered(page);

        expect(page.host.children).toHaveLength(1);
        expect(page.host.firstElementChild?.tagName).toBe('PROTO-ROOT');
        expect(page.host.querySelector('h1')?.textContent).toBe('From the prototype');
        // lib-icon throws without provideFixtureIcons(FIXTURE_ICONS), the setup in the catalog of fixture-lib.
        expect(page.host.querySelector('lib-icon')?.textContent).toBe('♥');
        expect(page.prism.zone).toBe(false);
        expect(page.errors).toEqual([]);
    });

    it('takes the providers of the config when the prototype has none for the token', async () => {
        const prototype = await loadPrototype(page, runtime, titlePrototype('unused'));

        await page.prism.mount({ ...prototype, providers: [] }, { default: { providers: [{ provide: prototype['TITLE'], useValue: 'From the config' }] } }, page.host);
        await rendered(page);

        expect(page.host.querySelector('h1')?.textContent).toBe('From the config');
    });

    it('replaces the prototype it mounted before', async () => {
        await page.prism.mount(await loadPrototype(page, runtime, titlePrototype('First')), undefined, page.host);
        await page.prism.mount(await loadPrototype(page, runtime, titlePrototype('Second')), undefined, page.host);
        await rendered(page);

        expect(page.host.querySelectorAll('proto-root')).toHaveLength(1);
        expect(page.host.querySelector('h1')?.textContent).toBe('Second');
        expect((page.dom.window as unknown as { destroyed?: number }).destroyed).toBe(1);
    });

    it('says so when the prototype has no component as its default export', async () => {
        await expect(page.prism.mount({ providers: [] }, undefined, page.host)).rejects.toThrow('The prototype has no component as its default export');
    });
});

describe('the runtime with zone.js', () => {
    let runtime: Runtime;

    beforeAll(async () => {
        runtime = await buildRuntime(variant({ project: { ...input.project, polyfills: ['zone.js'] } }));
    });

    it('adds zone.js when the app has it in its polyfills', async () => {
        expect(runtime.zone).toBe(true);
        expect(runtime.bundledPackages.some((dir) => dir.endsWith('/zone.js'))).toBe(true);
        expect((await buildRuntime(input)).bundledPackages.some((dir) => dir.endsWith('/zone.js'))).toBe(false);
    });

    it('mounts the prototype with zone-based change detection', async () => {
        const page = openPage(runtime);

        try {
            await page.prism.mount(await loadPrototype(page, runtime, titlePrototype('With zone.js')), undefined, page.host);
            await rendered(page);

            expect('Zone' in page.dom.window).toBe(true);
            expect(page.prism.zone).toBe(true);
            expect(page.host.querySelector('h1')?.textContent).toBe('With zone.js');
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });

    it('has no native async/await, which zone.js cannot follow, while the zoneless runtime keeps it', async () => {
        expect(runtime.js).not.toMatch(/\bawait\b/);
        expect((await buildRuntime(input)).js).toMatch(/\bawait\b/);
    });

    it('keeps the prototype in the Angular zone: when it is created, after an await and in an event handler', async () => {
        const page = openPage(runtime);
        const source = prototypeSource(
            [
                'const inZone = (moment) => { globalThis.inZone = { ...globalThis.inZone, [moment]: i0.NgZone.isInAngularZone() }; };',
                'export class Prototype {',
                "    constructor() { inZone('created'); }",
                "    async ngOnInit() { await Promise.resolve(); inZone('afterAwait'); }",
                "    clicked() { inZone('clicked'); }",
                '}'
            ],
            { selector: 'proto-zone', template: '<button type="button" (click)="clicked()">Click</button>' }
        );

        try {
            await page.prism.mount(await loadPrototype(page, runtime, source), undefined, page.host);
            await rendered(page);
            page.host.querySelector('button')?.dispatchEvent(new page.dom.window.MouseEvent('click', { bubbles: true }));

            expect((page.dom.window as unknown as { inZone?: Record<string, boolean> }).inZone).toEqual({ created: true, afterAwait: true, clicked: true });
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });
});

describe('the runtime with a polyfills file and a polyfill package', () => {
    let runtime: Runtime;
    let polyfillsFile: string;

    beforeAll(async () => {
        polyfillsFile = join(fixture.root, 'src/polyfills.ts');
        // As `src/polyfills.ts` of an older app imports zone.js, and a package such as @angular/localize/init sets a global.
        write(
            polyfillsFile,
            "import 'zone.js';\n\n(globalThis as { polyfilled?: string[] }).polyfilled = [...((globalThis as { polyfilled?: string[] }).polyfilled ?? []), 'file'];\n"
        );
        write(join(fixture.root, 'node_modules/fixture-polyfill/package.json'), { name: 'fixture-polyfill', version: '1.0.0', main: 'init.js' });
        write(
            join(fixture.root, 'node_modules/fixture-polyfill/init.js'),
            "globalThis.$localize = (strings) => strings.join('');\nglobalThis.polyfilled = [...(globalThis.polyfilled ?? []), 'package'];\n"
        );
        runtime = await buildRuntime(variant({ project: { ...input.project, polyfills: ['fixture-polyfill', polyfillsFile] } }));
    });

    it('runs the polyfills first, in their order, and with zone.js among them runs with zone-based change detection', async () => {
        const page = openPage(runtime);

        try {
            const window = page.dom.window as unknown as { polyfilled?: string[]; $localize?: unknown };

            expect(window.polyfilled).toEqual(['package', 'file']);
            expect(typeof window.$localize).toBe('function');
            expect('Zone' in page.dom.window).toBe(true);
            expect(runtime.zone).toBe(true);
            expect(page.prism.zone).toBe(true);
        } finally {
            page.dom.window.close();
        }
    });

    it('is built anew when a polyfill file changes', async () => {
        const workDir = prepareWorkDir(tempDir('runtime-polyfills'));
        const polyfilled = variant({ workDir, project: { ...input.project, polyfills: [polyfillsFile] } });

        expect((await buildRuntime(polyfilled)).fromCache).toBe(false);
        expect((await buildRuntime(polyfilled)).fromCache).toBe(true);

        writeFileSync(polyfillsFile, `${readFileSync(polyfillsFile, 'utf-8')}// changed\n`);
        utimesSync(polyfillsFile, new Date(2031, 0, 1), new Date(2031, 0, 1));

        expect((await buildRuntime(polyfilled)).fromCache).toBe(false);
    });

    it('names the polyfill that does not build', async () => {
        await expect(buildRuntime(variant({ project: { ...input.project, polyfills: ['fixture-missing-polyfill'] } }))).rejects.toThrow(
            /polyfills of the app's build target do not build:[\s\S]*fixture-missing-polyfill/
        );
    });
});
