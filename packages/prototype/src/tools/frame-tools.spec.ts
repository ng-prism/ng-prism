import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '@ng-prism/mcp';
import type { BrowserContext } from 'playwright-core';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { makeTempDir } from '../__test-utils__/tree.js';
import { prepareWorkDir, type WorkDir } from '../app/work-dir.js';
import { createFrameStore } from '../frame/frame-store.js';
import type { LiftedFrame } from '../frame/lift.js';
import { createPrototypeServer } from '../server.js';
import { FRAME_WIDTHS } from '../shared/stage-widths.js';
import type { FrameContent, FrameView } from '../shared/view-protocol.js';
import { VIEW_URI } from '../view-html.js';
import { registerFrameTools } from './frame-tools.js';

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

/** What a chat that shows MCP Apps, as Claude Desktop does, announces when it connects. */
const MCP_APPS = { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } };

/**
 * A client connected to `server`, the way Claude Desktop is, only without a process in between. It announces the MCP
 * Apps extension unless `capabilities` leave it out.
 */
async function connect(server: { connect(transport: InMemoryTransport): Promise<void> }, capabilities: object = MCP_APPS): Promise<Client> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);

    const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities });

    await client.connect(clientTransport);
    return client;
}

/** The text of the one content a tool answers with. */
function textOf(result: ToolResult): string {
    const content = result.content as { type: string; text: string }[];

    expect(content).toHaveLength(1);
    return content[0].text;
}

/**
 * A frame as the lift stores it, of a page that shows the candidate Max Mustermann, taken at `url`: a navigation and
 * `main`, in which a router-outlet is followed by `routed` (`n42`, 1040 × 1000) with a heading and a paragraph.
 */
function candidateFrame(url: string, routed = 'app-candidate-page'): LiftedFrame {
    const html =
        '<div class="ngp-frame" data-ngp-id="n1"><nav data-ngp-id="n2"><a href="/candidates/12345">Max Mustermann</a></nav>' +
        `<main data-ngp-id="n10"><router-outlet data-ngp-id="n11"></router-outlet><${routed} class="page" data-ngp-id="n42">` +
        '<h1 data-ngp-id="n43">Max Mustermann</h1><p data-ngp-id="n44">max.mustermann@example.com, cand_8f3K2xQ</p>' +
        `</${routed}></main></div>`;
    const css = '.ngp-frame{margin:0}';

    return {
        url,
        takenAt: '2026-11-18T10:00:00.000Z',
        widths: FRAME_WIDTHS.map((width) => ({ width, html, css, bytes: Buffer.byteLength(html) + Buffer.byteLength(css) })),
        structure: {
            root: {
                id: 'n1',
                tag: 'body',
                size: { width: 1280, height: 1000 },
                children: [
                    { id: 'n2', tag: 'nav', landmark: 'navigation', size: { width: 240, height: 1000 } },
                    {
                        id: 'n10',
                        tag: 'main',
                        landmark: 'main',
                        size: { width: 1040, height: 1000 },
                        children: [
                            { id: 'n11', tag: 'router-outlet', outlet: true, size: { width: 0, height: 0 } },
                            {
                                id: 'n42',
                                tag: routed,
                                classes: ['page'],
                                size: { width: 1040, height: 1000 },
                                children: [
                                    { id: 'n43', tag: 'h1', heading: 1, size: { width: 1000, height: 40 } },
                                    { id: 'n44', tag: 'p', size: { width: 1000, height: 24 } }
                                ]
                            }
                        ]
                    }
                ]
            }
        },
        dropped: { images: 0, fonts: 0 }
    };
}

/** The addresses the frames are taken at: an id with a query, a slug of a name, an opaque id and an encoded name. */
const ADDRESSES = [
    'https://staging.example.com/candidates/12345?name=Max',
    'https://staging.example.com/candidates/max-mustermann',
    'https://staging.example.com/candidates/cand_8f3K2xQ',
    'https://staging.example.com/people/Max%20Mustermann'
];

/** What the page shows or its address holds: none of it may reach the model. */
const PAGE_DATA = ['Max', 'Mustermann', 'max-mustermann', '12345', 'cand_8f3K2xQ'];

const buttonPrototype = [
    "import { Component } from '@angular/core';",
    "import { ButtonComponent } from 'fixture-lib';",
    '',
    '@Component({',
    "    selector: 'proto-button',",
    '    imports: [ButtonComponent],',
    '    template: \'<lib-button variant="secondary">Save</lib-button>\'',
    '})',
    'export default class Prototype {}',
    ''
].join('\n');

describe('the frame tools', () => {
    let fixture: FixtureWorkspace;
    let client: Client;
    /** The names the frames of `ADDRESSES` got, in that order. */
    let names: string[];
    let store: ReturnType<typeof createFrameStore>;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();
        store = createFrameStore(prepareWorkDir(fixture.root).frames);
        names = ADDRESSES.map((url) => store.save(candidateFrame(url, url.includes('/people/') ? 'app-person-page' : 'app-candidate-page')));
        client = await connect(await createPrototypeServer({ root: fixture.root, version: '0.0.0-test' }));
    }, 120_000);

    afterAll(async () => {
        await client?.close();
        fixture?.cleanup();
    });

    async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
        return client.callTool({ name, arguments: args });
    }

    it('names the frames after the component of their route', () => {
        expect(names).toEqual(['Candidate Page', 'Candidate Page 2', 'Candidate Page 3', 'Person Page']);
    });

    it('never puts text of the page into what the model sees', async () => {
        const seen: ToolResult[] = [await call('list_frames', {})];

        for (const name of names) {
            seen.push(
                await call('get_frame_structure', { name }),
                await call('show_frame', { name }),
                await call('select_frame_area', { name, area: 'n42' }),
                await call('render_prototype', { source: buttonPrototype, frame: name })
            );
        }
        seen.push(
            await call('list_frames', {}),
            await call('show_frame', { name: 'Nothing' }),
            await call('get_frame_structure', { name: 'Nothing' }),
            await call('select_frame_area', { name: names[1], area: 'n99' }),
            await call('render_prototype', { source: buttonPrototype, frame: 'Nothing' })
        );

        const text = JSON.stringify(seen);

        expect(seen.filter(({ isError }) => isError === true)).toHaveLength(4);
        for (const data of PAGE_DATA) expect(text).not.toContain(data);
        // The view gets the page itself: the frames do hold what the model must not see.
        expect(JSON.stringify((await call('get_frame', { name: names[1] })).structuredContent)).toContain('Max Mustermann');
    });

    it('gives the frame html to the view only', async () => {
        const { tools } = await client.listTools();
        const tool = (name: string) => tools.find((candidate) => candidate.name === name);

        expect(tool('get_frame')?._meta).toMatchObject({ ui: { visibility: ['app'] } });
        expect(tool('save_frame_area')?._meta).toMatchObject({ ui: { visibility: ['app'] } });
        expect(tool('show_frame')?._meta).toEqual({ ui: { resourceUri: VIEW_URI }, 'ui/resourceUri': VIEW_URI });
        for (const name of ['open_frame_browser', 'list_frames', 'get_frame_structure', 'select_frame_area']) {
            expect(tool(name)).toBeDefined();
            expect(tool(name)?._meta).toBeUndefined();
        }

        const result = await call('get_frame', { name: names[1] });
        const frame = result.structuredContent as unknown as FrameContent;

        expect(result.isError).toBeFalsy();
        expect(frame).toMatchObject({ name: names[1], url: 'https://staging.example.com/candidates/max-mustermann', suggested: 'n42' });
        expect(frame.widths.map(({ width }) => width)).toEqual([1280, 768, 375]);
        expect(frame.widths[0]).toEqual({ width: 1280, html: expect.stringContaining('<h1 data-ngp-id="n43">Max Mustermann</h1>'), css: '.ngp-frame{margin:0}' });
        expect(frame.structure.root.id).toBe('n1');
        expect(textOf(result)).not.toMatch(/Max|Mustermann|max-mustermann/);
    });

    it('lists the frames by name, with their area and without their address', async () => {
        const { frames, browser } = JSON.parse(textOf(await call('list_frames', {})));

        expect(browser).toBe('closed');
        // The tests further down add frames of their own.
        expect(frames.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(names));
        for (const frame of frames) expect(Object.keys(frame).filter((key) => !['name', 'takenAt', 'area'].includes(key))).toEqual([]);
    });

    it('shows a frame in the chat with the area it suggests', async () => {
        const name = store.save(candidateFrame('https://staging.example.com/candidates'));
        const result = await call('show_frame', { name });
        const view: FrameView = { mode: 'frame', name, suggested: 'n42' };

        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toEqual(view);
        expect(textOf(result)).toBe(
            `Showing ${name}; the suggested area is app-candidate-page (1040×1000). The designer can pick another area in the chat, or tell you which one.`
        );
    });

    it('gives the model the structure of a frame and the area it suggests', async () => {
        const result = await call('get_frame_structure', { name: names[0] });
        const { structure, suggested } = JSON.parse(textOf(result));

        expect(result.isError).toBeFalsy();
        expect(suggested).toBe('n42');
        expect(structure.root.children.map(({ tag }: { tag: string }) => tag)).toEqual(['nav', 'main']);
    });

    it('saves the area the model picks, and refuses an id that is no node of the structure', async () => {
        const name = store.save(candidateFrame('https://staging.example.com/jobs'));
        const picked = await call('select_frame_area', { name, area: 'n10' });
        const refused = await call('select_frame_area', { name, area: 'n99' });
        const unknown = await call('select_frame_area', { name: 'Nothing', area: 'n10' });

        expect(picked.isError).toBeFalsy();
        expect(textOf(picked)).toContain('main (1040×1000)');
        expect(store.read(name)?.area).toBe('n10');
        expect(refused.isError).toBe(true);
        expect(textOf(refused)).toContain('n99');
        expect(textOf(refused)).toContain('get_frame_structure');
        expect(unknown.isError).toBe(true);
        expect(textOf(unknown)).toContain(name);
    });

    it('saves the area the designer picks in the view', async () => {
        const name = store.save(candidateFrame('https://staging.example.com/settings'));
        const saved = await call('save_frame_area', { name, area: 'n2' });
        const refused = await call('save_frame_area', { name, area: 'n99' });

        expect(saved.isError).toBeFalsy();
        expect(store.read(name)?.area).toBe('n2');
        expect((await call('get_frame', { name })).structuredContent).toMatchObject({ area: 'n2', suggested: 'n42' });
        expect(refused.isError).toBe(true);
    });

    it('renders a prototype into the saved area, else into the suggested one', async () => {
        const name = store.save(candidateFrame('https://staging.example.com/reports'));
        const suggested = await call('render_prototype', { title: 'In a frame', source: buttonPrototype, frame: name });

        expect(suggested.isError).toBeFalsy();
        expect(suggested.structuredContent).toMatchObject({ mode: 'prototype', frame: { name, area: 'n42' } });

        await call('select_frame_area', { name, area: 'n10' });

        const saved = await call('render_prototype', { title: 'In a frame', source: buttonPrototype, frame: name });

        expect(saved.structuredContent).toMatchObject({ frame: { name, area: 'n10' }, version: 2 });
        expect(textOf(saved)).toContain(`main (1040×1000) of the frame ${name}`);
    });

    it('names the frames there are when render_prototype gets one that is not', async () => {
        const result = await call('render_prototype', { source: buttonPrototype, frame: 'Nothing' });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('There is no frame named "Nothing"');
        for (const name of names) expect(textOf(result)).toContain(name);
        expect(result.structuredContent).toBeUndefined();
    });

    it('answers with an error, not an exception, for a frame whose files are gone', async () => {
        const name = store.save(candidateFrame('https://staging.example.com/broken', 'app-broken-page'));

        rmSync(join(fixture.root, '.ng-prism/prototype/frames/broken-page/768.html'));
        for (const result of [await call('show_frame', { name }), await call('render_prototype', { source: buttonPrototype, frame: name })]) {
            expect(result.isError).toBe(true);
            expect(textOf(result)).toContain('768.html');
        }
    });
});

describe('the frame browser and the page of a frame, on a server of their own', () => {
    let root: string;
    let workDir: WorkDir;

    beforeEach(() => {
        root = makeTempDir('frame-tools');
        workDir = prepareWorkDir(root);
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    /**
     * A Chrome with one blank page, as far as the frame browser uses it, that says when it was closed. Its page does not
     * load anything when `gotoError` is given: `goto` rejects with it.
     */
    function fakeChrome(gotoError?: Error): { launch: jest.Mock<Promise<BrowserContext>, [string]>; visited: string[]; closed: Promise<void> } {
        const visited: string[] = [];
        let current = 'about:blank';
        let markClosed = (): void => undefined;
        const closed = new Promise<void>((resolve) => (markClosed = resolve));
        const page = {
            url: () => current,
            mainFrame: () => ({}),
            evaluate: async () => undefined,
            bringToFront: async () => undefined,
            goto: async (url: string) => {
                visited.push(url);
                if (gotoError !== undefined) throw gotoError;
                current = url;
            }
        };
        const context = {
            on: () => context,
            exposeBinding: async () => undefined,
            addInitScript: async () => undefined,
            pages: () => [page],
            newPage: async () => page,
            close: async () => markClosed()
        };

        return { launch: jest.fn(async () => context as unknown as BrowserContext), visited, closed };
    }

    async function serve(launch: (profileDir: string) => Promise<BrowserContext>, url?: string, capabilities?: object): Promise<Client> {
        const server = createServer({ root, version: '0.0.0-test', name: 'ng-prism-prototype' });

        registerFrameTools(server, {
            ready: async () => ({ workDir, config: { hasProviders: false, frame: { url, redact: [] }, scan: { exclude: [] } } }),
            launch
        });
        return connect(server, capabilities);
    }

    it('starts no Chrome before open_frame_browser, and then opens the page of the config', async () => {
        const chrome = fakeChrome();
        const client = await serve(chrome.launch, 'https://staging.example.com/candidates/12345/profile?tab=cv');
        const before = JSON.parse(textOf(await client.callTool({ name: 'list_frames', arguments: {} })));

        expect(before).toEqual({ frames: [], browser: 'closed' });
        expect(chrome.launch).not.toHaveBeenCalled();

        const opened = await client.callTool({ name: 'open_frame_browser', arguments: {} });

        expect(opened.isError).toBeFalsy();
        expect(textOf(opened)).toBe(
            'Chrome is open at https://staging.example.com/candidates/:id/profile. Ask the designer to log in, open the page, set it up and click "Take this page" at the top of the window, then to tell you. Then call list_frames.'
        );
        expect(chrome.launch).toHaveBeenCalledWith(workDir.browser);
        expect(chrome.visited).toEqual(['https://staging.example.com/candidates/12345/profile?tab=cv']);
        expect(JSON.parse(textOf(await client.callTool({ name: 'list_frames', arguments: {} })))).toEqual({ frames: [], browser: 'open' });
        await client.close();
    });

    it('opens the page it is given, and names it masked', async () => {
        const chrome = fakeChrome();
        const client = await serve(chrome.launch);
        const opened = await client.callTool({ name: 'open_frame_browser', arguments: { url: 'https://app.example.com/jobs/4711?q=Max' } });

        expect(textOf(opened)).toMatch(/^Chrome is open at https:\/\/app\.example\.com\/jobs\/:id\. Ask the designer/);
        expect(chrome.visited).toEqual(['https://app.example.com/jobs/4711?q=Max']);
        await client.close();
    });

    it('says so when there is no page to open', async () => {
        const chrome = fakeChrome();
        const client = await serve(chrome.launch);
        const opened = await client.callTool({ name: 'open_frame_browser', arguments: {} });

        expect(opened.isError).toBeFalsy();
        expect(textOf(opened)).toMatch(/^Chrome is open, without a page: .*frame\.url.* Ask the designer to go to the app, log in, open the page/);
        expect(chrome.visited).toEqual([]);
        await client.close();
    });

    it('says what to install when there is no browser', async () => {
        const client = await serve(async () => {
            throw new Error('Install Google Chrome, or run npx playwright-core install chromium');
        }, 'https://staging.example.com');
        const opened = await client.callTool({ name: 'open_frame_browser', arguments: {} });

        expect(opened.isError).toBe(true);
        expect(textOf(opened)).toBe('Chrome could not be opened: Install Google Chrome, or run npx playwright-core install chromium');
        await client.close();
    });

    it('says that Chrome is open when the page does not load, without the address it was to load', async () => {
        const address = 'https://staging.example.com/candidates/12345?name=Max';
        // As Playwright says it: the address twice, and the call log in the colours of a terminal.
        const refused = new Error(
            `page.goto: net::ERR_CONNECTION_REFUSED at ${address}\nCall log:\n\u001b[2m  - navigating to "${address}", waiting until "commit"\u001b[22m\n`
        );
        const client = await serve(fakeChrome(refused).launch, address);
        const opened = await client.callTool({ name: 'open_frame_browser', arguments: {} });
        const text = textOf(opened);

        expect(opened.isError).toBeFalsy();
        expect(text).toBe(
            'Chrome is open, but https://staging.example.com/candidates/:id did not load (net::ERR_CONNECTION_REFUSED). Ask the designer to go to the app, log in, open the page, set it up and click "Take this page" at the top of the window, then to tell you. Then call list_frames.'
        );
        for (const data of ['12345', 'Max', '\u001b', 'could not be opened']) expect(text).not.toContain(data);
        await client.close();

        const other = await serve(fakeChrome(new Error(`page.goto: Timeout 30000ms exceeded.\nCall log:\n  - navigating to "${address}"`)).launch);
        const timedOut = textOf(await other.callTool({ name: 'open_frame_browser', arguments: { url: address } }));

        expect(timedOut).toMatch(/^Chrome is open, but https:\/\/staging\.example\.com\/candidates\/:id did not load\. Ask the designer to go to the app/);
        await other.close();
    });

    it('names a network error with digits in its code whole', async () => {
        const address = 'https://staging.example.com/candidates';
        const client = await serve(fakeChrome(new Error(`page.goto: net::ERR_HTTP2_PROTOCOL_ERROR at ${address}`)).launch, address);
        const opened = await client.callTool({ name: 'open_frame_browser', arguments: {} });

        expect(textOf(opened)).toMatch(/^Chrome is open, but https:\/\/staging\.example\.com\/candidates did not load \(net::ERR_HTTP2_PROTOCOL_ERROR\)\. /);
        await client.close();
    });

    it('closes Chrome when the server closes', async () => {
        const chrome = fakeChrome();
        const client = await serve(chrome.launch, 'https://staging.example.com');

        await client.callTool({ name: 'open_frame_browser', arguments: {} });
        await client.close();
        await expect(chrome.closed).resolves.toBeUndefined();
    });

    it('gives the page of a frame only to a chat that shows MCP Apps, where the model does not see get_frame', async () => {
        const name = createFrameStore(workDir.frames).save(candidateFrame('https://staging.example.com/candidates/max-mustermann'));
        // A chat without MCP Apps may show an app-only tool to the model like any other.
        const plain = await serve(fakeChrome().launch, undefined, {});
        const refused = await plain.callTool({ name: 'get_frame', arguments: { name } });

        expect(refused.isError).toBe(true);
        expect(textOf(refused)).toBe('The frame can only be shown in a chat that displays MCP Apps.');
        expect(JSON.stringify(refused)).not.toMatch(/Max|Mustermann|max-mustermann/);
        await plain.close();

        const apps = await serve(fakeChrome().launch);
        const shown = await apps.callTool({ name: 'get_frame', arguments: { name } });

        expect(shown.isError).toBeFalsy();
        expect(JSON.stringify(shown.structuredContent)).toContain('Max Mustermann');
        await apps.close();
    });
});
