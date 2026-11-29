import { EventEmitter } from 'node:events';
import { rmSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/client';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '@ng-prism/mcp';
import type { Page } from 'playwright-core';
import ts from 'typescript';
import { makeTempDir } from '../__test-utils__/tree.js';
import type { CompileResult } from '../compile/prototype-compiler.js';
import { DESIGN_GUIDANCE } from '../instructions.js';
import type { Prepared } from '../prepare.js';
import { MissingBrowserError, type PreviewBrowser } from '../preview/preview-browser.js';
import { type PreviewImage, renderPreview, UnresponsiveStageError } from '../preview/render-preview.js';
import { createSaidOnce } from './compile-steps.js';
import { PREVIEW_DEADLINE_MS, registerPreviewTool } from './preview-prototype.js';
import { registerPrototypeTools } from './render-prototype.js';

// The picture is the mock's: these specs need no browser. preview-prototype.chromium.spec.ts renders in a real one.
jest.mock('../preview/render-preview.js', () => ({ ...jest.requireActual('../preview/render-preview.js'), renderPreview: jest.fn() }));

const render = jest.mocked(renderPreview);

type ToolResult = Awaited<ReturnType<Client['callTool']>>;
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** What a chat that shows MCP Apps, as Claude Desktop does, announces when it connects. */
const MCP_APPS = { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } };

/** A PNG of 1 × 1 px. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** A prototype with a heading and a mock of an app component. */
const source = [
    "import { Component } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-jobs',",
    '    template: \'<h1>Jobs</h1><div data-prism-mock="JobCardComponent">Card</div>\'',
    '})',
    'export default class Prototype {}',
    ''
].join('\n');

/** A prototype with styles. */
const styledSource = [
    "import { Component } from '@angular/core';",
    '',
    '@Component({',
    "    selector: 'proto-jobs',",
    '    template: \'<h1 class="title">Jobs</h1>\',',
    "    styles: '.title { margin: 0; }'",
    '})',
    'export default class Prototype {}',
    ''
].join('\n');

/** A violation of the stage's policy, as Chrome logs it: a prototype that asked the network for something. */
const VIOLATION = "Refused to connect to 'https://api.example.com/jobs' because it violates the following Content Security Policy directive: \"connect-src 'none'\".";

/** A picture of the prototype, as `renderPreview` returns it, 1280 × 800 unless `image` says otherwise. */
function picture(image: Partial<PreviewImage> = {}): PreviewImage {
    return { png: PIXEL, width: 1280, height: 800, contentHeight: 800, cut: false, timedOut: false, errors: [], ...image };
}

/** What the fake app warns about its setup, and the language of a prototype's styles in it (the app's inline styles are CSS). */
interface FakeSetup {
    warnings?: string[];
    prototypeStyleLanguage?: 'css' | 'scss';
}

/**
 * The app as far as the tools use it, with a compiler that answers `compiled` (by default a bundle that names its id) and
 * keeps the ids it compiled.
 */
function fakeApp(compiled?: (id: string) => CompileResult, { warnings = [], prototypeStyleLanguage = 'css' }: FakeSetup = {}): { prepared: Prepared; ids: string[] } {
    const ids: string[] = [];
    const prepared = {
        project: { inlineStyleLanguage: 'css', prototypeStyleLanguage },
        toolchain: { ts },
        runtime: { js: 'window.__prism = {};', css: 'body { margin: 0; }' },
        warnings,
        compiler: {
            compile: async ({ id }: { id: string }): Promise<CompileResult> => {
                ids.push(id);
                return compiled?.(id) ?? { ok: true, js: `/* ${id} */`, layer: { version: 'layer-1', js: '', files: [] }, warnings: [], ms: 7, file: `${id}.ts` };
            }
        }
    } as unknown as Prepared;

    return { prepared, ids };
}

/** A preview browser that launches nothing: each preview gets a page of its own (an emitter), closed after it, as in the real one. */
function fakeBrowser(launchError?: Error): { browser: PreviewBrowser; pages: { page: Page; closed: boolean }[]; closed: Promise<void> } {
    const pages: { page: Page; closed: boolean }[] = [];
    let markClosed = (): void => undefined;
    const closed = new Promise<void>((resolve) => (markClosed = resolve));
    const browser: PreviewBrowser = {
        async withPage(use) {
            if (launchError !== undefined) throw launchError;

            const entry = { page: new EventEmitter() as unknown as Page, closed: false };

            pages.push(entry);
            try {
                return await use(entry.page);
            } finally {
                entry.closed = true;
            }
        },
        close: async () => markClosed()
    };

    return { browser, pages, closed };
}

let root: string;
let clients: Client[];

beforeEach(() => {
    root = makeTempDir('preview-prototype');
    clients = [];
    render.mockReset();
    render.mockImplementation(async (_page, { width, screenHeight }) => picture({ width, height: screenHeight, contentHeight: screenHeight }));
});

afterEach(async () => {
    for (const client of clients) await client.close();
    rmSync(root, { recursive: true, force: true });
});

interface ServeOptions {
    app?: { prepared: Prepared };
    ready?: () => Promise<Prepared>;
    browser?: PreviewBrowser;
    deadlineMs?: number;
    /** Whether the two tools share what they said once, as in server.ts (the default), or each keeps its own. */
    shareSaidOnce?: boolean;
}

/** A server with the prototype tools and the preview, on `app`, and a client of a chat that shows MCP Apps. */
async function serve({
    app = fakeApp(),
    ready = async () => app.prepared,
    browser = fakeBrowser().browser,
    deadlineMs,
    shareSaidOnce = true
}: ServeOptions = {}): Promise<Client> {
    const server = createServer({ root, version: '0.0.0-test', name: 'ng-prism-prototype' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const tools = { ready, catalogs: () => [], ...(shareSaidOnce && { saidOnce: createSaidOnce() }) };

    registerPrototypeTools(server, tools);
    registerPreviewTool(server, { ...tools, browser, ...(deadlineMs !== undefined && { deadlineMs }) });
    await server.connect(serverTransport);

    const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: MCP_APPS });

    await client.connect(clientTransport);
    clients.push(client);
    return client;
}

function contentOf(result: ToolResult): Content[] {
    return result.content as Content[];
}

/** The text of a result that has no picture. */
function textOf(result: ToolResult): string {
    const content = contentOf(result);

    expect(content).toHaveLength(1);
    return (content[0] as { text: string }).text;
}

/** The text of a result with a picture. */
function textBesidePicture(result: ToolResult): string {
    const content = contentOf(result);

    expect(content.map(({ type }) => type)).toEqual(['text', 'image']);
    return (content[0] as { text: string }).text;
}

describe('preview_prototype', () => {
    it('answers with a text and a picture only, no structured content, and no view', async () => {
        const client = await serve();
        const result = await client.callTool({ name: 'preview_prototype', arguments: { source } });
        const tool = (await client.listTools()).tools.find(({ name }) => name === 'preview_prototype');

        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toBeUndefined();
        expect(contentOf(result).map(({ type }) => type)).toEqual(['text', 'image']);
        expect(contentOf(result)[1]).toEqual({ type: 'image', data: PIXEL.toString('base64'), mimeType: 'image/png' });
        expect(tool?._meta?.['ui']).toBeUndefined();
        expect(tool?.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
        expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(['source', 'width']);
    });

    it('puts the design guidance into its description, which every client sends, unlike the instructions', async () => {
        const client = await serve();
        const tool = (await client.listTools()).tools.find(({ name }) => name === 'preview_prototype');

        expect(tool?.description).toContain(DESIGN_GUIDANCE);
    });

    it('says at what size the model sees it, that the designer does not, and what the stage and the hints found', async () => {
        const app = fakeApp(() => ({
            ok: true,
            js: '/* bundle */',
            layer: { version: 'layer-1', js: '', files: [] },
            warnings: [{ message: 'The ?. operator is not needed here.', line: 5, code: 'NG8107' }],
            ms: 7,
            file: 'preview.ts'
        }));
        const client = await serve({ app });

        // Kept as they are, a violation of the stage's policy too: it tells that the prototype asked the network for something.
        render.mockResolvedValue(picture({ errors: ['The prototype could not be mounted: NG0201: No provider for JobsService.', VIOLATION] }));

        const preview = textBesidePicture(await client.callTool({ name: 'preview_prototype', arguments: { source } }));
        const rendered = await client.callTool({ name: 'render_prototype', arguments: { source } });
        const findings = [
            'Hints:',
            // The template check, without catalogs here, and the compiler's warning.
            '- hint: No catalogs were found, so nothing was checked. See the instructions of this server for how a library gets one.',
            '- line 5: warning NG8107: The ?. operator is not needed here.',
            'Mocks: JobCardComponent.'
        ].join('\n');

        expect(preview).toBe(
            [
                'Preview at Desktop (1280×800 px), not shown to the designer (compiled in 7 ms).',
                'Errors in the stage:',
                '- The prototype could not be mounted: NG0201: No provider for JobsService.',
                `- ${VIOLATION}`,
                findings
            ].join('\n')
        );
        // The hints and the mocks as render_prototype lists them.
        expect(textOf(rendered)).toContain(`\n${findings}`);
    });

    it('says when the picture is cut, and how high the prototype is', async () => {
        const client = await serve();

        render.mockResolvedValue(picture({ height: 2400, contentHeight: 3000, cut: true }));

        const text = textBesidePicture(await client.callTool({ name: 'preview_prototype', arguments: { source } }));

        expect(text.split('\n').slice(0, 2)).toEqual([
            'Preview at Desktop (1280×2400 px), not shown to the designer (compiled in 7 ms).',
            'The picture is cut at 2400 px of 3000 px.'
        ]);
    });

    it('says when the picture stops at the screen although the content is higher, because the prototype takes its height from the viewport', async () => {
        const client = await serve();

        // Content that grows with the stage (`min-height: 100vh`) takes the screen height: the picture is not cut, and shows less than the prototype.
        render.mockResolvedValue(picture({ height: 800, contentHeight: 1000, cut: false }));

        const text = textBesidePicture(await client.callTool({ name: 'preview_prototype', arguments: { source } }));

        expect(text.split('\n').slice(0, 2)).toEqual([
            'Preview at Desktop (1280×800 px), not shown to the designer (compiled in 7 ms).',
            'The picture stops at the screen (800 px): the prototype takes its height from the viewport (`100vh`), and its content is 1000 px high at this screen.'
        ]);

        // A picture as high as the content shows all of it, and says nothing: the hints follow the first line.
        render.mockResolvedValue(picture({ height: 1500, contentHeight: 1500, cut: false }));

        expect(textBesidePicture(await client.callTool({ name: 'preview_prototype', arguments: { source } })).split('\n')[1]).toBe('Hints:');
    });

    it('says that a prototype that did not mount in time may run an endless loop, and what to look for, beside its picture', async () => {
        const client = await serve();

        // In the installed Chrome the stage runs in a process of its own: a prototype that loops before the mount still gets its picture.
        render.mockResolvedValue(picture({ timedOut: true, errors: ['The prototype did not mount within 15 s.'] }));

        expect(textBesidePicture(await client.callTool({ name: 'preview_prototype', arguments: { source } }))).toBe(
            [
                'Preview at Desktop (1280×800 px), not shown to the designer (compiled in 7 ms).',
                'Errors in the stage:',
                '- The prototype did not mount within 15 s.',
                'The prototype may run an endless loop. Look for one in an effect or a timer, for example, and call preview_prototype again once it is fixed.',
                'Hints:',
                '- hint: No catalogs were found, so nothing was checked. See the instructions of this server for how a library gets one.',
                'Mocks: JobCardComponent.'
            ].join('\n')
        );
    });

    it('renders at the width it is given, at the screen height of that width, with the runtime and the bundle', async () => {
        const app = fakeApp();
        const fake = fakeBrowser();
        const client = await serve({ app, browser: fake.browser });
        const texts: string[] = [];

        for (const width of [undefined, 'Tablet', 'Mobile', 1000]) {
            const result = await client.callTool({ name: 'preview_prototype', arguments: { source, ...(width !== undefined && { width }) } });

            texts.push(textBesidePicture(result).split('\n')[0]);
        }

        expect(render.mock.calls.map(([, { width, screenHeight }]) => [width, screenHeight])).toEqual([
            [1280, 800],
            [768, 1024],
            [375, 812],
            [1000, 800]
        ]);
        expect(render).toHaveBeenNthCalledWith(1, fake.pages[0].page, {
            runtime: app.prepared.runtime,
            layerJs: '',
            js: '/* preview-1 */',
            width: 1280,
            screenHeight: 800
        });
        expect(texts).toEqual([
            'Preview at Desktop (1280×800 px), not shown to the designer (compiled in 7 ms).',
            'Preview at Tablet (768×1024 px), not shown to the designer (compiled in 7 ms).',
            'Preview at Mobile (375×812 px), not shown to the designer (compiled in 7 ms).',
            'Preview at 1000 px (1000×800 px), not shown to the designer (compiled in 7 ms).'
        ]);
        // Every preview in a page of its own, closed after it.
        expect(fake.pages.map(({ closed }) => closed)).toEqual([true, true, true, true]);
    });

    it('takes a width in px from 320 to 1920 only', async () => {
        const client = await serve();

        for (const width of [320, 1920]) expect((await client.callTool({ name: 'preview_prototype', arguments: { source, width } })).isError).toBeFalsy();
        for (const width of [319, 1921, 1000.5, 'Phone']) expect((await client.callTool({ name: 'preview_prototype', arguments: { source, width } })).isError).toBe(true);
        expect(render).toHaveBeenCalledTimes(2);
    });

    it('rejects a frame', async () => {
        const client = await serve();

        expect((await client.callTool({ name: 'preview_prototype', arguments: { source, frame: 'dashboard' } })).isError).toBe(true);
        expect(render).not.toHaveBeenCalled();
    });

    it('counts no version, takes no p-id and keeps no bundle', async () => {
        const app = fakeApp();
        const client = await serve({ app });

        await client.callTool({ name: 'preview_prototype', arguments: { source } });

        const rendered = await client.callTool({ name: 'render_prototype', arguments: { source, title: 'Jobs' } });
        const { session } = rendered.structuredContent as { session: string };

        await client.callTool({ name: 'preview_prototype', arguments: { source } });

        const bundle = await client.callTool({ name: 'get_prototype_bundle', arguments: { id: 'preview-1', session } });

        expect(rendered.structuredContent).toMatchObject({ id: 'p1', version: 1 });
        expect(app.ids).toEqual(['preview-1', 'p1', 'preview-2']);
        expect(bundle.isError).toBe(true);
        expect(textOf(bundle)).toContain('There is no bundle of preview-1');
    });

    it('lists compile errors like render_prototype, without a picture', async () => {
        const client = await serve({
            app: fakeApp(() => ({
                ok: false,
                errors: [{ message: "Type '\"danger\"' is not assignable to type 'Variant'.", line: 7, code: 'TS2322' }],
                ms: 4,
                file: 'x.ts'
            }))
        });
        const preview = await client.callTool({ name: 'preview_prototype', arguments: { source } });
        const rendered = await client.callTool({ name: 'render_prototype', arguments: { source } });

        expect(preview.isError).toBe(true);
        expect(textOf(preview)).toBe("The prototype does not compile (4 ms):\n- line 7: Type '\"danger\"' is not assignable to type 'Variant'.");
        expect(textOf(preview)).toBe(textOf(rendered));
        expect(render).not.toHaveBeenCalled();
    });

    it('says what keeps the app from being prepared, and to call it again once that is fixed', async () => {
        const client = await serve({ ready: () => Promise.reject(new Error('angular.json is broken.')) });
        const result = await client.callTool({ name: 'preview_prototype', arguments: { source } });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toBe(
            'The server could not prepare the app for prototypes: angular.json is broken.\nOnce this is fixed, call preview_prototype again: the next call prepares the app again, without a restart.'
        );
    });

    it('says in one sentence that there is no browser, and render_prototype still works', async () => {
        const client = await serve({ browser: fakeBrowser(new MissingBrowserError()).browser });
        const preview = await client.callTool({ name: 'preview_prototype', arguments: { source } });
        const rendered = await client.callTool({ name: 'render_prototype', arguments: { source } });

        expect(preview.isError).toBeFalsy();
        expect(textOf(preview)).toBe(
            'No browser for previews: Install Google Chrome, or run npx playwright-core install chromium. Go on without previews and show the prototype with render_prototype.'
        );
        expect(rendered.isError).toBeFalsy();
        expect(rendered.structuredContent).toMatchObject({ id: 'p1', version: 1 });
    });

    it('says that the stage stopped responding before the mount, and what to look for, without a picture', async () => {
        const client = await serve();

        render.mockRejectedValue(new UnresponsiveStageError('15', ['TypeError: jobs is undefined']));

        const result = await client.callTool({ name: 'preview_prototype', arguments: { source } });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toBe(
            [
                'The prototype did not mount within 15 s, and its stage stopped responding, so there is no picture: it may run an endless loop. ' +
                    'Look for one in an effect or a timer, for example, and call preview_prototype again once it is fixed.',
                'Errors in the stage:',
                '- TypeError: jobs is undefined'
            ].join('\n')
        );
    });

    it('ends a preview that is not done by the deadline, closes its page, and lists what the stage logged until then', async () => {
        const fake = fakeBrowser();
        const client = await serve({ browser: fake.browser, deadlineMs: 100 });

        // A prototype that holds the stage after the mount: the measuring never returns.
        render.mockImplementation((page) => {
            (page as unknown as EventEmitter).emit('console', {
                type: () => 'error',
                text: () => 'ERROR RuntimeError: NG0103: Infinite change detection while refreshing application views.'
            });
            return new Promise<never>(() => undefined);
        });

        const result = await client.callTool({ name: 'preview_prototype', arguments: { source } });

        expect(PREVIEW_DEADLINE_MS).toBe(30_000);
        expect(result.isError).toBe(true);
        expect(textOf(result)).toBe(
            [
                'The preview did not finish within 0.1 s, and the stage of the prototype stopped responding, so there is no picture: it may run an endless loop. ' +
                    'Look for one in an effect or a timer, for example, and call preview_prototype again once it is fixed.',
                'Errors in the stage:',
                '- ERROR RuntimeError: NG0103: Infinite change detection while refreshing application views.'
            ].join('\n')
        );
        expect(fake.pages.map(({ closed }) => closed)).toEqual([true]);
    });

    it('says why a preview failed otherwise, without a picture', async () => {
        const client = await serve();

        render.mockRejectedValue(new Error('page.goto: Target page, context or browser has been closed'));

        const result = await client.callTool({ name: 'preview_prototype', arguments: { source } });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toBe('The preview could not be rendered: page.goto: Target page, context or browser has been closed');
    });

    it('closes the browser when the server closes', async () => {
        const fake = fakeBrowser();
        const client = await serve({ browser: fake.browser });

        await client.callTool({ name: 'preview_prototype', arguments: { source } });
        await client.close();
        await expect(fake.closed).resolves.toBeUndefined();
    });
});

describe('preview_prototype and render_prototype', () => {
    const warnings = ['The entry point fixture-lib/charts is left out of the prototypes: it imports chart.js, which the app does not install.'];
    const said = {
        warnings: `Warnings about the setup of the app (said once):\n- ${warnings[0]}`,
        movedStylesNote: "The styles are SCSS, like this app's component stylesheets."
    };
    const app = (): { prepared: Prepared } => fakeApp(undefined, { warnings, prototypeStyleLanguage: 'scss' });

    async function previewThenRender(client: Client): Promise<{ preview: ToolResult; rendered: string }> {
        const preview = await client.callTool({ name: 'preview_prototype', arguments: { source: styledSource } });

        return { preview, rendered: textOf(await client.callTool({ name: 'render_prototype', arguments: { source: styledSource } })) };
    }

    it('do not say again in a render what a preview before it said once: the setup warnings and where the styles go', async () => {
        const { preview, rendered } = await previewThenRender(await serve({ app: app() }));

        expect(textBesidePicture(preview)).toContain(said.warnings);
        expect(textBesidePicture(preview)).toContain(said.movedStylesNote);
        expect(rendered).not.toContain('Warnings about the setup');
        expect(rendered).not.toContain(said.movedStylesNote);
    });

    it('leave what is said once to the render when a preview ends without a picture', async () => {
        const missing = await previewThenRender(await serve({ app: app(), browser: fakeBrowser(new MissingBrowserError()).browser }));

        render.mockRejectedValueOnce(new UnresponsiveStageError('15', []));

        const stuck = await previewThenRender(await serve({ app: app() }));

        for (const { preview, rendered } of [missing, stuck]) {
            expect(textOf(preview)).not.toContain('Warnings about the setup');
            expect(rendered).toContain(said.warnings);
            expect(rendered).toContain(said.movedStylesNote);
        }
    });

    it('each say it once when they do not share what they said, as render_prototype does on its own', async () => {
        const { preview, rendered } = await previewThenRender(await serve({ app: app(), shareSaidOnce: false }));

        expect(textBesidePicture(preview)).toContain(said.warnings);
        expect(rendered).toContain(said.warnings);
        expect(rendered).toContain(said.movedStylesNote);
    });
});
