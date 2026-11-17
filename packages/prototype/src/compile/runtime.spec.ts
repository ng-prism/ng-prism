import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { PARTIAL_DECLARATION } from '../__test-utils__/partial-declarations.js';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import type { PrismRuntimeGlobal } from '../shared/runtime-contract.js';
import { librarySources } from '../sources/component-source.js';
import { globalsPlugin, linkerPlugin } from './esbuild-plugins.js';
import { buildRuntime, type Runtime, type RuntimeInput } from './runtime.js';

let fixture: FixtureWorkspace;
let input: RuntimeInput;
/** Temp folders besides the fixture, removed at the end. */
const temps: string[] = [];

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

/** A page in jsdom with the runtime loaded, as the view loads it. */
interface Page {
    dom: JSDOM;
    prism: PrismRuntimeGlobal;
    host: HTMLElement;
    /** What the page logged as an error; the rest of its console (Angular's dev mode notice) is dropped. */
    errors: string[];
}

function openPage(runtime: Runtime): Page {
    const virtualConsole = new VirtualConsole();
    const errors: string[] = [];

    virtualConsole.on('error', (...args: unknown[]) => errors.push(args.map(String).join(' ')));
    virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message));

    const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });

    dom.window.eval(runtime.js);
    return {
        dom,
        prism: (dom.window as unknown as { __prism: PrismRuntimeGlobal }).__prism,
        host: dom.window.document.querySelector('main') as unknown as HTMLElement,
        errors
    };
}

/**
 * A prototype as the compiler hands it to the view: a bundle that reads Angular and the libraries from the runtime.
 * Written here as a partial declaration, which the linker compiles, so that the test needs no compiler. Its component
 * shows the token `TITLE`, which its `providers` set to `title`, and the icon of fixture-lib.
 */
async function loadPrototype(page: Page, runtime: Runtime, title: string): Promise<Record<string, unknown>> {
    const dir = tempDir('runtime-prototype');
    const version = input.toolchain.angularVersion;

    write(
        join(dir, 'prototype.mjs'),
        [
            "import * as i0 from '@angular/core';",
            "import { IconComponent } from 'fixture-lib/icons';",
            "export const TITLE = new i0.InjectionToken('TITLE');",
            'export class Prototype {',
            '    title = i0.inject(TITLE);',
            '    constructor() { i0.inject(i0.DestroyRef).onDestroy(() => { globalThis.destroyed = (globalThis.destroyed ?? 0) + 1; }); }',
            '}',
            `Prototype.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: '12.0.0', version: '${version}', ngImport: i0, type: Prototype, deps: [], target: i0.ɵɵFactoryTarget.Component });`,
            `Prototype.ɵcmp = i0.ɵɵngDeclareComponent({ minVersion: '14.0.0', version: '${version}', type: Prototype, isStandalone: true, selector: 'proto-root', ngImport: i0,`,
            '    template: \'<h1>{{ title }}</h1><lib-icon name="heart" />\',',
            "    dependencies: [{ kind: 'component', type: IconComponent, selector: 'lib-icon', inputs: ['name'] }] });",
            'export default Prototype;',
            `export const providers = [{ provide: TITLE, useValue: ${JSON.stringify(title)} }];`,
            ''
        ].join('\n')
    );

    const result = await esbuild.build({
        entryPoints: [join(dir, 'prototype.mjs')],
        bundle: true,
        format: 'iife',
        globalName: '__prismPrototype',
        write: false,
        logLevel: 'silent',
        plugins: [globalsPlugin(new Set(runtime.modules)), linkerPlugin(input.toolchain, new Map())]
    });

    page.dom.window.eval(result.outputFiles[0].text);
    return (page.dom.window as unknown as { __prismPrototype: Record<string, unknown> }).__prismPrototype;
}

/** Lets the change detection render. */
function rendered(page: Page): Promise<void> {
    return new Promise((resolve) => page.dom.window.setTimeout(resolve, 20));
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

    it('reuses the cached runtime when nothing changed', async () => {
        await buildRuntime(input);

        expect((await buildRuntime(input)).fromCache).toBe(true);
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

    it('bootstraps the default export with the setup of the libraries, then the providers of the config and of the prototype', async () => {
        const prototype = await loadPrototype(page, runtime, 'From the prototype');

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
        const prototype = await loadPrototype(page, runtime, 'unused');

        await page.prism.mount({ ...prototype, providers: [] }, { default: { providers: [{ provide: prototype['TITLE'], useValue: 'From the config' }] } }, page.host);
        await rendered(page);

        expect(page.host.querySelector('h1')?.textContent).toBe('From the config');
    });

    it('replaces the prototype it mounted before', async () => {
        await page.prism.mount(await loadPrototype(page, runtime, 'First'), undefined, page.host);
        await page.prism.mount(await loadPrototype(page, runtime, 'Second'), undefined, page.host);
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
        runtime = await buildRuntime(variant({ project: { ...input.project, zone: true } }));
    });

    it('adds zone.js when the app has it in its polyfills', async () => {
        expect(runtime.zone).toBe(true);
        expect(runtime.bundledPackages.some((dir) => dir.endsWith('/zone.js'))).toBe(true);
        expect((await buildRuntime(input)).bundledPackages.some((dir) => dir.endsWith('/zone.js'))).toBe(false);
    });

    it('mounts the prototype with zone-based change detection', async () => {
        const page = openPage(runtime);

        try {
            await page.prism.mount(await loadPrototype(page, runtime, 'With zone.js'), undefined, page.host);
            await rendered(page);

            expect('Zone' in page.dom.window).toBe(true);
            expect(page.prism.zone).toBe(true);
            expect(page.host.querySelector('h1')?.textContent).toBe('With zone.js');
            expect(page.errors).toEqual([]);
        } finally {
            page.dom.window.close();
        }
    });
});
