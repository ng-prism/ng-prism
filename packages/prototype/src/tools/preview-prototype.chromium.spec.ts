import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer, findCatalogs } from '@ng-prism/mcp';
import { chromium } from 'playwright';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { nonWhitePixels, pngSize } from '../__test-utils__/png.js';
import { prepare, preparing } from '../prepare.js';
import { createPreviewBrowser, type PreviewBrowser } from '../preview/preview-browser.js';
import { registerPreviewTool } from './preview-prototype.js';

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

/** A prototype file: one standalone component with a library button as the default export, its constructor running `onCreate`. */
function prototype(onCreate = ''): string {
    return [
        "import { Component } from '@angular/core';",
        "import { ButtonComponent } from 'fixture-lib';",
        '',
        '@Component({',
        "    selector: 'proto-button',",
        '    imports: [ButtonComponent],',
        '    template: \'<lib-button variant="secondary">Save</lib-button>\'',
        '})',
        'export default class Prototype {',
        `    constructor() { ${onCreate} }`,
        '}',
        ''
    ].join('\n');
}

describe('preview_prototype in Chromium', () => {
    let fixture: FixtureWorkspace;
    let client: Client;
    let browser: PreviewBrowser;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();

        const root = fixture.root;
        const preparation = preparing(() => prepare(root, undefined, '0.0.0-test'));
        const server = createServer({ root, version: '0.0.0-test', name: 'ng-prism-prototype' });
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

        // Playwright's Chromium, as everywhere in these specs; the default launch tries the installed Chrome first.
        browser = createPreviewBrowser({ launch: () => chromium.launch() });
        registerPreviewTool(server, { ready: () => preparation.ready(), catalogs: () => findCatalogs(root).catalogs, browser });
        await server.connect(serverTransport);
        client = new Client({ name: 'test', version: '1.0.0' });
        await client.connect(clientTransport);
    }, 180_000);

    afterAll(async () => {
        // First, and awaited: the server's close only starts closing the browser, and a second close returns at once.
        await browser?.close();
        await client?.close();
        fixture?.cleanup();
    });

    async function preview(args: Record<string, unknown>): Promise<{ text: string; png: Buffer }> {
        const result = await client.callTool({ name: 'preview_prototype', arguments: args });
        const [text, image] = result.content as Content[];

        expect(result.isError).toBeFalsy();
        expect(text.type).toBe('text');
        expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' });
        return { text: (text as { text: string }).text, png: Buffer.from((image as { data: string }).data, 'base64') };
    }

    it('previews a fixture prototype at Mobile', async () => {
        const { text, png } = await preview({ source: prototype(), width: 'Mobile' });

        expect(text.split('\n')[0]).toMatch(/^Preview at Mobile \(375×812 px\), not shown to the designer \(compiled in \d+ ms\)\.$/);
        expect(pngSize(png)).toEqual({ width: 375, height: 812 });
        expect(nonWhitePixels(png)).toBeGreaterThan(0);
    });

    it('names the request the stage refused among its errors', async () => {
        const { text } = await preview({ source: prototype("fetch('https://api.example.com/jobs').catch(() => undefined);") });
        const lines = text.split('\n');
        const errors = lines.slice(lines.indexOf('Errors in the stage:') + 1);

        expect(lines[0]).toMatch(/^Preview at Desktop \(1280×800 px\)/);
        expect(lines).toContain('Errors in the stage:');
        // As Chrome says it, which the tool keeps: that the prototype asked the network for something.
        expect(errors.some((line) => line.startsWith('- ') && line.includes('https://api.example.com/jobs') && line.includes('Content Security Policy'))).toBe(true);
    });
});
