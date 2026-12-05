import { rmSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/client';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '@ng-prism/mcp';
import { makeTempDir } from '../__test-utils__/tree.js';
import { registerPrototypeTools } from './render-prototype.js';

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

/** What a chat that shows MCP Apps, as Claude Desktop does, announces when it connects. */
const MCP_APPS = { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } };

let root: string;

beforeEach(() => {
    root = makeTempDir('render-prototype');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

/** A server with the prototype tools only, whose app is never prepared, and a client with `capabilities`. */
async function serve(capabilities: object): Promise<Client> {
    const server = createServer({ root, version: '0.0.0-test', name: 'ng-prism-prototype' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    registerPrototypeTools(server, { ready: () => Promise.reject(new Error('The app is not prepared in this spec.')), catalogs: () => [] });
    await server.connect(serverTransport);

    const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities });

    await client.connect(clientTransport);
    return client;
}

function textOf(result: ToolResult): string {
    return (result.content as { type: string; text: string }[]).map(({ text }) => text).join('\n');
}

describe('get_prototype_bundle', () => {
    it('answers only a chat that shows MCP Apps, where the model does not see the tool', async () => {
        // A chat without MCP Apps may list an app-only tool to the model like any other: its bundles are megabytes.
        const plain = await serve({});
        const refused = await plain.callTool({ name: 'get_prototype_bundle', arguments: { id: 'p1', session: 'any' } });

        expect(refused.isError).toBe(true);
        expect(textOf(refused)).toBe('The bundle of a prototype is only for its view, in a chat that displays MCP Apps.');
        await plain.close();

        const apps = await serve(MCP_APPS);
        const answered = await apps.callTool({ name: 'get_prototype_bundle', arguments: { id: 'p1', session: 'any' } });

        // Past the check: a session of another run.
        expect(textOf(answered)).toContain('belongs to an earlier run of the server');
        await apps.close();
    });
});

describe('render_prototype', () => {
    it('tells the model that every call shows a new version, and to check it with preview_prototype first', async () => {
        const client = await serve(MCP_APPS);
        const tool = (await client.listTools()).tools.find(({ name }) => name === 'render_prototype');

        expect(tool?.description).toMatch(/Every call shows the designer a new version.*preview_prototype/);
        await client.close();
    });
});
