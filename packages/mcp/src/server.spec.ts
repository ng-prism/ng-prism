import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { component, emptyCatalog, installCatalog, makeRoot, testLibCatalog, unionInput, write } from './__test-utils__/catalogs.js';
import { createServer } from './server.js';

let root: string;
let client: Client | undefined;

beforeEach(() => {
    root = makeRoot();
});

afterEach(async () => {
    await client?.close();
    client = undefined;
    rmSync(root, { recursive: true, force: true });
});

/** A client connected to a server for `root`, the way an agent is, only without a process in between. */
async function connect(): Promise<Client> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await createServer({ root, version: '1.2.3' }).connect(serverTransport);
    client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientTransport);
    return client;
}

async function callRaw(name: string, args: Record<string, unknown> = {}) {
    return (client ?? (await connect())).callTool({ name, arguments: args });
}

/** The text of the one content a tool answers with. */
function textOf(result: Awaited<ReturnType<typeof callRaw>>): string {
    const content = result.content as { type: string; text: string }[];

    expect(content).toHaveLength(1);
    expect(content[0].type).toBe('text');
    return content[0].text;
}

/** The JSON of the one text content a tool answers with. */
async function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
    return JSON.parse(textOf(await callRaw(name, args)));
}

describe('createServer', () => {
    it('offers the five tools', async () => {
        const { tools } = await (await connect()).listTools();

        expect(tools.map(({ name }) => name).sort()).toEqual(['check_template', 'get_component', 'get_guide', 'list_libraries', 'search']);
        expect(tools.every(({ description }) => description)).toBe(true);
    });

    it('says in the description of check_template that imports are the names from the component and what the severities mean', async () => {
        const { tools } = await (await connect()).listTools();
        const description = tools.find(({ name }) => name === 'check_template')?.description ?? '';

        expect(description).toMatch(/imports/);
        expect(description).toMatch(/standalone/);
        expect(description).toMatch(/`error`.*provable/s);
        expect(description).toMatch(/`hint`/);
    });

    it('describes the inputs of the tools', async () => {
        const { tools } = await (await connect()).listTools();
        const inputs = (name: string) => Object.keys((tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {}) as object);

        expect(inputs('list_libraries')).toEqual([]);
        expect(inputs('search')).toEqual(['query', 'library', 'limit']);
        expect(inputs('get_component')).toEqual(['name', 'library']);
        expect(inputs('get_guide')).toEqual(['library', 'id']);
        expect(inputs('check_template')).toEqual(['template', 'imports']);
    });

    it('names the libraries it found in its instructions', async () => {
        installCatalog(root, testLibCatalog());

        const instructions = (await connect()).getInstructions() ?? '';

        expect(instructions).toContain('test-lib');
        expect(instructions).toContain('0.0.1');
        expect(instructions).toContain('npm');
    });

    it('tells how to get a catalog when there is none', async () => {
        const instructions = (await connect()).getInstructions() ?? '';

        expect(instructions).toContain('No ng-prism catalogs');
        expect(instructions).toContain('@ng-prism/core:catalog');
        expect(instructions).toContain('https://ng-prism.github.io/ng-prism/#/guide/agent-catalog');
    });

    it('finds a directive with search', async () => {
        installCatalog(root, testLibCatalog());

        const { hits } = await call('search', { query: 'tooltip' });

        expect(hits).toEqual(
            expect.arrayContaining([expect.objectContaining({ library: 'test-lib', kind: 'directive', className: 'TooltipDirective', importPath: 'test-lib' })])
        );
    });

    it('returns the inputs and the examples of a component with get_component', async () => {
        installCatalog(root, testLibCatalog());

        const button = await call('get_component', { name: 'lib-button' });

        expect(button.className).toBe('ButtonComponent');
        expect(button.inputs.map((input: { name: string }) => input.name)).toContain('variant');
        expect(button.examples.length).toBeGreaterThan(0);
    });

    it('cuts a union of 40 values to 30 and says how many there are', async () => {
        const values = Array.from({ length: 40 }, (_, i) => `icon_${i}`);

        installCatalog(root, emptyCatalog('icons', { components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('icon', values)] })] }));

        const { inputs } = await call('get_component', { name: 'IconComponent' });

        expect(inputs[0].values).toHaveLength(30);
        expect(inputs[0].valuesTotal).toBe(40);
        expect(inputs[0].valuesNote).toContain('search');
        expect((await call('search', { query: 'icon_39' })).hits[0].match).toBe('input icon: value icon_39');
    });

    it('reads a guide from next to the catalog', async () => {
        installCatalog(root, testLibCatalog(), { 'guides/conventions.md': '# Conventions\n\nUse the tokens.\n' });

        expect(textOf(await callRaw('get_guide', { library: 'test-lib', id: 'conventions' }))).toBe('# Conventions\n\nUse the tokens.\n');
    });

    it('checks a template against the catalogs', async () => {
        installCatalog(root, testLibCatalog());

        const { findings } = await call('check_template', { template: '<lib-button variant="nope" />' });

        expect(findings).toEqual([expect.objectContaining({ rule: 'unknown-value', severity: 'error' })]);
    });

    it('takes the imports of the component for check_template', async () => {
        installCatalog(root, testLibCatalog());

        const { findings } = await call('check_template', { template: '<lib-button label="Save" />', imports: [] });

        expect(findings).toEqual([expect.objectContaining({ rule: 'missing-import', severity: 'error' })]);
    });

    it('answers an unknown component, library and guide with a message, not a failure', async () => {
        installCatalog(root, testLibCatalog());

        const results = [
            await callRaw('get_component', { name: 'zzzzzz' }),
            await callRaw('get_component', { name: 'lib-button', library: 'nope' }),
            await callRaw('get_guide', { library: 'test-lib', id: 'nope' })
        ];

        for (const result of results) {
            expect(result.isError).toBeFalsy();
            expect(JSON.parse(textOf(result))).toEqual(expect.objectContaining({ error: expect.any(String) }));
        }
    });

    it('refuses a guide id the catalog does not list', async () => {
        installCatalog(root, testLibCatalog());

        const answer = await call('get_guide', { library: 'test-lib', id: '../../package' });

        expect(answer.error).toContain('no guide with the id');
    });

    it('sees a catalog that appears after the start, and lists it', async () => {
        const first = await call('list_libraries');

        expect(first.libraries).toEqual([]);

        installCatalog(root, testLibCatalog());

        const second = await call('list_libraries');

        expect(second.libraries).toEqual([expect.objectContaining({ name: 'test-lib', version: '0.0.1', source: 'npm', components: 23, services: 1, pipes: 1 })]);
        expect((await call('search', { query: 'tooltip' })).hits.length).toBeGreaterThan(0);
    });

    it('keeps the instructions from the start', async () => {
        const instructions = (await connect()).getInstructions();

        installCatalog(root, testLibCatalog());
        expect(instructions).toContain('No ng-prism catalogs');
        expect(instructions).not.toContain('test-lib');
    });

    it('passes the warnings of discovery on in list_libraries', async () => {
        installCatalog(root, testLibCatalog());
        installCatalog(root, emptyCatalog('plain'));
        installCatalog(root, emptyCatalog('broken'));
        write(join(root, 'node_modules', 'broken', 'ng-prism', 'catalog.json'), '{ not json');

        const { libraries, warnings } = await call('list_libraries');

        expect(libraries.map((library: { name: string }) => library.name).sort()).toEqual(['plain', 'test-lib']);
        expect(warnings).toEqual([expect.stringContaining('not valid JSON')]);
    });

    it('does not fail on a hand-edited catalog', async () => {
        const catalog = emptyCatalog('bare') as unknown as Record<string, unknown>;

        delete catalog['components'];
        delete catalog['services'];
        delete catalog['pipes'];
        delete catalog['guides'];
        installCatalog(root, catalog as never);

        expect((await call('list_libraries')).libraries).toEqual([expect.objectContaining({ name: 'bare', components: 0 })]);
        expect((await call('search', { query: 'x' })).hits).toEqual([]);
        expect((await call('check_template', { template: '<div></div>' })).findings).toEqual([]);
    });
});
