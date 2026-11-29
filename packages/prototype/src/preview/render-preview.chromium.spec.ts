import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { testFont } from '../__test-utils__/font.js';
import { nonWhitePixels, pngSize } from '../__test-utils__/png.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import { createPrototypeCompiler, type PrototypeCompiler } from '../compile/prototype-compiler.js';
import { buildRuntime, type Runtime } from '../compile/runtime.js';
import { SCREEN_HEIGHTS, STAGE_WIDTHS } from '../shared/stage-widths.js';
import { librarySources } from '../sources/component-source.js';
import { createPreviewBrowser, launchPreviewChrome, type PreviewBrowser } from './preview-browser.js';
import { PREVIEW_MAX_HEIGHT, PREVIEW_MOUNT_TIMEOUT_MS, type PreviewImage, renderPreview, UnresponsiveStageError } from './render-preview.js';

/** What a prototype is made of here: its template, its styles, and code its constructor runs. */
interface PrototypeParts {
    styles?: string[];
    /** Whether the styles are global styles of the stage (`ViewEncapsulation.None`), as an app's are. */
    global?: boolean;
    /** What the constructor runs, as source. */
    onCreate?: string;
}

/** A prototype file: one standalone component as the default export, with a library button if the template has one. */
function prototype(template: string, { styles = [], global = false, onCreate }: PrototypeParts = {}): string {
    const button = template.includes('<lib-button');

    return [
        `import { Component${global ? ', ViewEncapsulation' : ''} } from '@angular/core';`,
        ...(button ? ["import { ButtonComponent } from 'fixture-lib';"] : []),
        '',
        '@Component({',
        "    selector: 'proto-preview',",
        ...(button ? ['    imports: [ButtonComponent],'] : []),
        ...(global ? ['    encapsulation: ViewEncapsulation.None,'] : []),
        `    styles: ${JSON.stringify(styles)},`,
        `    template: ${JSON.stringify(template)}`,
        '})',
        'export default class Prototype {',
        ...(onCreate === undefined ? [] : [`    constructor() { ${onCreate} }`]),
        '}',
        ''
    ].join('\n');
}

/**
 * A runtime whose mount never returns, and a bundle for it: the mount holds the main thread of the stage, as a prototype
 * caught in an endless loop does (an effect that sets a signal it reads, say).
 */
const LOOPING = { runtime: { js: 'window.__prism = { mount: () => { for (;;) {} } };', css: '' }, layerJs: '', js: 'window.__prismPrototype = { prototype: {} };' };

/** Whether Google Chrome is installed where Playwright looks for the channel `chrome`, which the default launch tries first. */
function chromeInstalled(): boolean {
    const roots = [process.env['LOCALAPPDATA'], process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)']].filter((root) => root !== undefined);
    const paths =
        process.platform === 'darwin'
            ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
            : process.platform === 'win32'
              ? roots.map((root) => join(root, 'Google/Chrome/Application/chrome.exe'))
              : ['/opt/google/chrome/chrome'];

    return paths.some((path) => existsSync(path));
}

/** The status of the face of `family` in the stage, the one frame of the page below its own. */
function faceStatus(page: Page, family: string): Promise<string | undefined> {
    return page.frames()[1].evaluate((name) => {
        let status: string | undefined;

        document.fonts.forEach((face) => {
            if (face.family.replace(/"/g, '') === name) status = face.status;
        });
        return status;
    }, family);
}

describe('renderPreview', () => {
    let fixture: FixtureWorkspace;
    let runtime: Runtime;
    let compiler: PrototypeCompiler;
    let previews: PreviewBrowser;
    let compiles = 0;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();

        const toolchain = await loadToolchain(fixture.root);
        const project = readAngularProject(fixture.root);
        const config = readPrototypeConfig(fixture.root, toolchain.ts);
        const workDir = prepareWorkDir(fixture.root);

        runtime = await buildRuntime({ project, toolchain, sources: librarySources(fixture.root).sources, config, workDir, prototypeVersion: '0.0.0-test' });
        compiler = createPrototypeCompiler({ project, toolchain, config, workDir, runtime, appCatalog: () => undefined });
        previews = createPreviewBrowser({ launch: () => chromium.launch() });
    }, 180_000);

    afterAll(async () => {
        await previews?.close();
        fixture?.cleanup();
    });

    /** The bundle of a prototype and the app layer to load before it, as the view gets them. */
    async function compiled(template: string, parts: PrototypeParts = {}): Promise<{ js: string; layerJs: string }> {
        const result = await compiler.compile({ id: `preview-${++compiles}`, source: prototype(template, parts) });

        if (!result.ok) throw new Error(`The prototype does not compile: ${result.errors.map((error) => error.message).join('\n')}`);
        return { js: result.js, layerJs: result.layer.js };
    }

    /** The picture of a prototype at Desktop, in Playwright's Chromium or in `browser`. */
    async function preview(template: string, parts: PrototypeParts = {}, browser: PreviewBrowser = previews): Promise<PreviewImage> {
        const bundle = await compiled(template, parts);

        return browser.withPage((page) => renderPreview(page, { runtime, ...bundle, width: STAGE_WIDTHS.Desktop, screenHeight: SCREEN_HEIGHTS.Desktop }));
    }

    it('waits 15 s for the mount and cuts the picture at 2400 px', () => {
        expect(PREVIEW_MOUNT_TIMEOUT_MS).toBe(15_000);
        expect(PREVIEW_MAX_HEIGHT).toBe(2400);
    });

    it('renders a prototype in the stage and returns its picture at the width', async () => {
        const image = await preview('<lib-button>Save</lib-button>');

        expect(image).toMatchObject({ width: 1280, height: 800, contentHeight: 800, cut: false, timedOut: false, errors: [] });
        expect(pngSize(image.png)).toEqual({ width: 1280, height: 800 });
        expect(nonWhitePixels(image.png)).toBeGreaterThan(0);
    });

    it('grows to a taller prototype and cuts it at PREVIEW_MAX_HEIGHT', async () => {
        // Without the padding of the fixture's global styles: the document is as high as the block.
        const block = (px: number): Promise<PreviewImage> => preview(`<div style="height: ${px}px">Tall</div>`, { styles: ['body { padding: 0; }'], global: true });
        const taller = await block(1200);
        const tallest = await block(3000);

        expect(taller).toMatchObject({ width: 1280, height: 1200, contentHeight: 1200, cut: false, errors: [] });
        expect(pngSize(taller.png)).toEqual({ width: 1280, height: 1200 });
        expect(tallest).toMatchObject({ width: 1280, height: 2400, contentHeight: 3000, cut: true, errors: [] });
        expect(pngSize(tallest.png)).toEqual({ width: 1280, height: 2400 });
    });

    it('keeps a 100vh layout at the screen height', async () => {
        const image = await preview('<p>Page</p>', { styles: [':host { display: block; min-height: 100vh; }'] });

        expect(image).toMatchObject({ width: 1280, height: 800, cut: false, errors: [] });
        expect(pngSize(image.png)).toEqual({ width: 1280, height: 800 });
    });

    it('reports an error thrown at runtime and a prototype that never mounts', async () => {
        const broken = await preview('<p>Never shown</p>', { onCreate: "throw new Error('The prototype broke on purpose.');" });

        expect(broken.errors[0]).toMatch(/^The prototype could not be mounted: .*The prototype broke on purpose\.$/);
        expect(pngSize(broken.png)).toEqual({ width: 1280, height: 800 });

        // A runtime whose mount never settles: the stage says nothing after `ready`.
        const silent = await previews.withPage((page) =>
            renderPreview(page, {
                runtime: { js: 'window.__prism = { mount: () => new Promise(() => {}) };', css: '' },
                layerJs: '',
                js: 'window.__prismPrototype = { prototype: {} };',
                width: 1280,
                screenHeight: 800,
                mountTimeoutMs: 1000
            })
        );

        expect(silent).toMatchObject({ width: 1280, height: 800, cut: false, timedOut: true, errors: ['The prototype did not mount within 1 s.'] });
        expect(pngSize(silent.png)).toEqual({ width: 1280, height: 800 });
    });

    it('ends a preview whose stage stops responding before the mount, and the browser serves the next preview', async () => {
        const started = Date.now();
        const looping = previews.withPage((page) => renderPreview(page, { ...LOOPING, width: 1280, screenHeight: 800, mountTimeoutMs: 1000 }));

        // Playwright's Chromium runs the stage in the renderer of the page: nothing of the page answers any more.
        await expect(looping).rejects.toBeInstanceOf(UnresponsiveStageError);
        await expect(looping).rejects.toThrow(
            'The prototype did not mount within 1 s, and its stage stopped responding, so there is no picture: it may run an endless loop.'
        );
        expect(Date.now() - started).toBeLessThan(15_000);
        expect((await preview('<lib-button>Save</lib-button>')).errors).toEqual([]);
    }, 30_000);

    it('keeps each console error of the stage once, cut to 200 characters, and at most 10 of them', async () => {
        const image = await preview('<p>Noisy</p>', {
            onCreate: "console.error('y'.repeat(300)); for (let i = 0; i < 12; i++) console.error('Problem ' + i); console.error('Problem 0');"
        });

        expect(image.errors).toHaveLength(10);
        expect(image.errors[0]).toHaveLength(200);
        expect(image.errors[0]).toMatch(/^y+…$/);
        expect(image.errors.slice(1)).toEqual(['Problem 0', 'Problem 1', 'Problem 2', 'Problem 3', 'Problem 4', 'Problem 5', 'Problem 6', 'Problem 7', 'Problem 8']);
    });

    it('loads the data: fonts of the global styles', async () => {
        const font = `data:font/woff2;base64,${testFont('Preview Sans', 'woff2').toString('base64')}`;
        const withFont = {
            ...runtime,
            css: `${runtime.css}\n@font-face { font-family: 'Preview Sans'; src: url(${font}) format('woff2'); }\nbody { font-family: 'Preview Sans', sans-serif; }`
        };
        const bundle = await compiled('<p>Text in the font</p>');

        await previews.withPage(async (page) => {
            const image = await renderPreview(page, { runtime: withFont, ...bundle, width: 1280, screenHeight: 800 });

            expect(image.errors).toEqual([]);
            expect(await faceStatus(page, 'Preview Sans')).toBe('loaded');
        });
    });

    // The default launch takes the installed Chrome first, which isolates the sandboxed stage in a process of its own.
    // Skipped on a machine without Chrome.
    const withChrome = chromeInstalled() ? describe : describe.skip;

    withChrome('in the installed Chrome', () => {
        let chrome: PreviewBrowser;

        beforeAll(() => {
            chrome = createPreviewBrowser({ launch: () => launchPreviewChrome(chromium) });
        });

        afterAll(async () => {
            await chrome?.close();
        });

        it('renders a prototype in the stage and returns its picture', async () => {
            const image = await preview('<lib-button>Save</lib-button>', {}, chrome);

            expect(image).toMatchObject({ width: 1280, height: 800, contentHeight: 800, cut: false, timedOut: false, errors: [] });
            expect(pngSize(image.png)).toEqual({ width: 1280, height: 800 });
            expect(nonWhitePixels(image.png)).toBeGreaterThan(0);
        });

        it('takes the picture of a stage that stops responding before the mount, as its process is its own', async () => {
            const image = await chrome.withPage((page) => renderPreview(page, { ...LOOPING, width: 1280, screenHeight: 800, mountTimeoutMs: 1000 }));

            expect(image).toMatchObject({ width: 1280, height: 800, cut: false, timedOut: true, errors: ['The prototype did not mount within 1 s.'] });
            expect(pngSize(image.png)).toEqual({ width: 1280, height: 800 });
        }, 30_000);
    });
});
