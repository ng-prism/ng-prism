import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { component, discovered, emptyCatalog, installCatalog, makeRoot, testLibCatalog, tokensCatalog, unionInput, write } from './__test-utils__/catalogs.js';
import type { DiscoveredCatalog } from './discovery/find-catalogs.js';
import { createServer, type ServerOptions } from './server.js';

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
async function connect(options: Partial<ServerOptions> = {}): Promise<Client> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await createServer({ root, version: '1.2.3', ...options }).connect(serverTransport);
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
    it('offers the six tools, every one of them read-only', async () => {
        const { tools } = await (await connect()).listTools();

        expect(tools.map(({ name }) => name).sort()).toEqual(['check_template', 'get_component', 'get_guide', 'get_tokens', 'list_libraries', 'search']);
        expect(tools.every(({ description }) => description)).toBe(true);
        expect(tools.every(({ annotations }) => annotations?.readOnlyHint === true)).toBe(true);
    });

    it('says in the description of get_tokens what usage and use are for', async () => {
        const { tools } = await (await connect()).listTools();
        const description = tools.find(({ name }) => name === 'get_tokens')?.description ?? '';

        expect(description).toContain('List the design tokens of the libraries');
        expect(description).toContain('Use them in styles instead of hard values: `usage` is what to write, `use` the line an SCSS file needs.');
    });

    it('says in the description of check_template that imports are the names from the component and what the severities mean', async () => {
        const { tools } = await (await connect()).listTools();
        const description = tools.find(({ name }) => name === 'check_template')?.description ?? '';

        expect(description).toMatch(/imports/);
        expect(description).toMatch(/standalone/);
        expect(description).toContain('without `imports`, the check reports no missing imports at all, and an unknown input or a forms binding only as a hint');
        expect(description).toMatch(/`error`.*provable/s);
        expect(description).toMatch(/`hint`/);
    });

    it('describes the inputs of the tools', async () => {
        const { tools } = await (await connect()).listTools();
        const inputs = (name: string) => Object.keys((tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {}) as object);

        expect(inputs('list_libraries')).toEqual([]);
        expect(inputs('search')).toEqual(['query', 'library', 'limit']);
        expect(inputs('get_component')).toEqual(['name', 'library', 'input', 'match']);
        expect(inputs('get_guide')).toEqual(['library', 'id']);
        expect(inputs('get_tokens')).toEqual(['library', 'kind', 'query', 'limit']);
        expect(inputs('check_template')).toEqual(['template', 'imports']);
    });

    it('names the libraries it found in its instructions', async () => {
        installCatalog(root, testLibCatalog());

        const instructions = (await connect()).getInstructions() ?? '';

        expect(instructions).toContain('test-lib');
        expect(instructions).toContain('0.0.1');
        expect(instructions).toContain('npm');
    });

    it('says in its instructions that there are no catalogs, and where to read how a library gets one', async () => {
        const instructions = (await connect()).getInstructions() ?? '';

        expect(instructions).toContain('no catalogs of Angular libraries were found');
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

    it('returns the types an entry reaches with get_component', async () => {
        installCatalog(root, testLibCatalog());

        const service = await call('get_component', { name: 'NotificationService' });
        const button = await call('get_component', { name: 'lib-button' });

        expect(service.types.map((type: { id: string }) => type.id)).toEqual(expect.arrayContaining(['NotificationOptions@test-lib', 'NotificationRef@test-lib']));
        expect(button.types.map((type: { id: string }) => type.id)).toEqual(['ButtonVariantType@test-lib']);
    });

    it('describes the types of get_component in its description', async () => {
        const { tools } = await (await connect()).listTools();
        const description = tools.find(({ name }) => name === 'get_component')?.description ?? '';

        expect(description).toMatch(/`types`/);
        expect(description).toMatch(/`\[\]`/);
    });

    it('cuts a union of 40 values to 30 and says how many there are', async () => {
        const values = Array.from({ length: 40 }, (_, i) => `icon_${i}`);

        installCatalog(root, emptyCatalog('icons', { components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('icon', values)] })] }));

        const { inputs } = await call('get_component', { name: 'IconComponent' });

        expect(inputs[0].values).toHaveLength(30);
        expect(inputs[0].valuesTotal).toBe(40);
        expect(inputs[0].valuesNote).toMatch(/get_component.*input.*match/);
        expect((await call('search', { query: 'icon_39' })).hits[0].match).toBe('input icon: value icon_39');
    });

    it('lists the values of one input that match with get_component, past the cut of a large union', async () => {
        const values = Array.from({ length: 40 }, (_, i) => `icon_${i}`);

        installCatalog(root, emptyCatalog('icons', { components: [component('IconComponent', 'ic-icon', { inputs: [unionInput('icon', values)] })] }));

        expect(await call('get_component', { name: 'IconComponent', input: 'icon', match: '3' })).toEqual({
            entry: 'IconComponent',
            input: 'icon',
            values: ['icon_3', 'icon_13', 'icon_23', 'icon_30', 'icon_31', 'icon_32', 'icon_33', 'icon_34', 'icon_35', 'icon_36', 'icon_37', 'icon_38', 'icon_39'],
            total: 13
        });
        expect((await callRaw('get_component', { name: 'IconComponent', input: 'nope' })).isError).toBe(true);
    });

    it('describes input and match in the description of get_component, and the values of a hit in that of search', async () => {
        const { tools } = await (await connect()).listTools();
        const descriptionOf = (name: string) => tools.find((tool) => tool.name === name)?.description ?? '';

        expect(descriptionOf('get_component')).toMatch(/`input`.*`match`/);
        expect(descriptionOf('search')).toMatch(/every value of it/);
        expect(descriptionOf('search')).not.toMatch(/\+3 more/);
        expect(descriptionOf('search')).toMatch(/the first 20 of them, then `\(\+N more\)`/);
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

    describe('errors', () => {
        function twinCatalogs(): void {
            installCatalog(root, emptyCatalog('lib-a', { components: [component('ButtonComponent', 'a-button')] }));
            installCatalog(root, emptyCatalog('lib-b', { components: [component('ButtonComponent', 'b-button')] }));
        }

        it('flags an unknown component, library and guide with isError, and still answers with a message and what to ask next', async () => {
            installCatalog(root, testLibCatalog());

            const unknownComponent = await callRaw('get_component', { name: 'zzzzzz' });
            const unknownLibrary = await callRaw('get_component', { name: 'lib-button', library: 'nope' });
            const unknownGuide = await callRaw('get_guide', { library: 'test-lib', id: 'nope' });

            for (const result of [unknownComponent, unknownLibrary, unknownGuide]) {
                expect(result.isError).toBe(true);
                expect(JSON.parse(textOf(result))).toEqual(expect.objectContaining({ error: expect.any(String) }));
            }
            expect(JSON.parse(textOf(unknownLibrary)).libraries).toEqual(['test-lib']);
            expect(JSON.parse(textOf(unknownGuide)).guides).toEqual([{ id: 'conventions', title: 'Conventions of test-lib' }]);
        });

        it('flags an ambiguous name with isError and lists the candidates', async () => {
            twinCatalogs();

            const result = await callRaw('get_component', { name: 'ButtonComponent' });

            expect(result.isError).toBe(true);
            expect(JSON.parse(textOf(result)).candidates.map((candidate: { library: string }) => candidate.library)).toEqual(['lib-a', 'lib-b']);
        });

        it('flags a rejected guide, an id the catalog does not list and a file outside its folder, with isError', async () => {
            const catalog = testLibCatalog();

            catalog.guides = [{ id: 'escape', title: 'Escape', file: '../../package.json' }];
            installCatalog(root, catalog);

            expect((await callRaw('get_guide', { library: 'test-lib', id: '../../package' })).isError).toBe(true);

            const escape = await callRaw('get_guide', { library: 'test-lib', id: 'escape' });

            expect(escape.isError).toBe(true);
            expect(JSON.parse(textOf(escape)).error).toContain('outside');
        });

        it('flags a search that cannot be made with isError', async () => {
            installCatalog(root, testLibCatalog());

            expect((await callRaw('search', { query: 'tooltip', library: 'nope' })).isError).toBe(true);
            expect((await callRaw('search', { query: '   ' })).isError).toBe(true);
        });

        it('flags a lookup without any catalog with isError', async () => {
            expect((await callRaw('get_component', { name: 'lib-button' })).isError).toBe(true);
        });

        it('does not flag an answer that is not an error', async () => {
            installCatalog(root, testLibCatalog(), { 'guides/conventions.md': '# Conventions\n' });

            const results = [
                await callRaw('list_libraries'),
                await callRaw('search', { query: 'tooltip' }),
                await callRaw('search', { query: 'zzzzzz' }),
                await callRaw('get_component', { name: 'lib-button' }),
                await callRaw('get_guide', { library: 'test-lib', id: 'conventions' }),
                await callRaw('check_template', { template: '<lib-button variant="nope" />' })
            ];

            for (const result of results) expect(result.isError).toBeUndefined();
        });

        it('does not flag a check without catalogs, which answers with a note', async () => {
            const result = await callRaw('check_template', { template: '<lib-button />' });

            expect(result.isError).toBeUndefined();
            expect(JSON.parse(textOf(result)).note).toContain('No catalogs');
        });
    });

    it('refuses a guide id the catalog does not list', async () => {
        installCatalog(root, testLibCatalog());

        const answer = await call('get_guide', { library: 'test-lib', id: '../../package' });

        expect(answer.error).toContain('no guide with the id');
    });

    it('warns in list_libraries, and not in its instructions, when the root is no app or workspace', async () => {
        const instructions = (await connect()).getInstructions() ?? '';
        const { warnings } = await call('list_libraries');

        expect(warnings).toEqual([expect.stringContaining(`${root} has no package.json, angular.json or nx.json`)]);
        expect(instructions).not.toContain(warnings[0]);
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
        expect(instructions).toContain('no catalogs of Angular libraries were found');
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

    describe('get_tokens', () => {
        it('lists the tokens of the libraries with how to write them', async () => {
            installCatalog(root, tokensCatalog());

            const { tokens, total } = await call('get_tokens', { kind: 'size', query: 'space 16px' });

            expect(total).toBe(2);
            expect(tokens).toEqual([
                expect.objectContaining({ library: 'fixture-lib', name: '$fx-space-small', usage: 'tokens.$fx-space-small', use: "@use 'fixture-lib/assets/tokens';" }),
                expect.objectContaining({ library: 'fixture-lib', name: '$fx-space-gap' })
            ]);
        });

        it('answers a library without tokens with none, and is no error', async () => {
            installCatalog(root, testLibCatalog());

            const result = await callRaw('get_tokens');

            expect(result.isError).toBeUndefined();
            expect(JSON.parse(textOf(result))).toEqual({ tokens: [], total: 0 });
        });

        it('flags an unknown library with isError, and lists the ones there are', async () => {
            installCatalog(root, tokensCatalog());

            const result = await callRaw('get_tokens', { library: 'nope' });

            expect(result.isError).toBe(true);
            expect(JSON.parse(textOf(result)).libraries).toEqual(['fixture-lib']);
        });

        it('refuses a kind the catalog format does not have, and a limit out of range', async () => {
            installCatalog(root, tokensCatalog());

            expect((await callRaw('get_tokens', { kind: 'spacing' })).isError).toBe(true);
            expect((await callRaw('get_tokens', { limit: 501 })).isError).toBe(true);
            expect((await callRaw('get_tokens', { limit: 500 })).isError).toBeUndefined();
        });

        it('adds the tokens that match to the answer of search', async () => {
            installCatalog(root, tokensCatalog());

            expect(await call('search', { query: 'brand' })).toEqual({
                hits: [],
                total: 0,
                tokens: [{ library: 'fixture-lib', name: '$fx-color-brand', usage: 'tokens.$fx-color-brand', value: '#0055ff', kind: 'color', match: 'name' }]
            });
        });
    });

    describe('instructions about get_tokens', () => {
        it('names get_tokens when a library has tokens', async () => {
            installCatalog(root, testLibCatalog());
            installCatalog(root, tokensCatalog());

            expect((await connect()).getInstructions()).toContain('`get_tokens`');
        });

        it('leaves get_tokens out when no library has tokens', async () => {
            installCatalog(root, testLibCatalog());

            expect((await connect()).getInstructions()).not.toContain('get_tokens');
        });
    });

    describe('options', () => {
        const appCatalog = (): DiscoveredCatalog =>
            discovered(emptyCatalog('my-app', { components: [component('FooterComponent', 'app-footer')] }), { source: 'app', dir: '/my-app/.ng-prism' });

        it('reports the name it is given, and ng-prism without one', async () => {
            expect((await connect()).getServerVersion()).toMatchObject({ name: 'ng-prism', version: '1.2.3' });
            await client?.close();
            expect((await connect({ name: 'ng-prism-prototype' })).getServerVersion()).toMatchObject({ name: 'ng-prism-prototype', version: '1.2.3' });
        });

        it('puts extra catalogs before the found ones, in every tool', async () => {
            installCatalog(root, testLibCatalog());

            await connect({ extraCatalogs: () => [appCatalog()] });

            const { libraries } = await call('list_libraries');

            expect(libraries.map(({ name, source }: { name: string; source: string }) => [name, source])).toEqual([
                ['my-app', 'app'],
                ['test-lib', 'npm']
            ]);
            expect((await call('search', { query: 'app-footer' })).hits).toEqual([expect.objectContaining({ library: 'my-app', className: 'FooterComponent' })]);
            expect(await call('get_component', { name: 'app-footer' })).toMatchObject({ library: 'my-app', className: 'FooterComponent' });
            expect(await call('get_tokens')).toEqual({ tokens: [], total: 0 });
            expect((await call('check_template', { template: '<app-footer />', imports: [] })).findings).toEqual([expect.objectContaining({ rule: 'missing-import' })]);
        });

        it('lists the extra catalogs in the instructions, before the found ones', async () => {
            installCatalog(root, testLibCatalog());

            const instructions = (await connect({ extraCatalogs: () => [appCatalog()] })).getInstructions() ?? '';

            expect(instructions).toContain('- my-app 1.0.0 (app)');
            expect(instructions.indexOf('- my-app')).toBeLessThan(instructions.indexOf('- test-lib'));
        });

        it('answers for the extra catalogs when it finds none of its own', async () => {
            const instructions = (await connect({ extraCatalogs: () => [appCatalog()] })).getInstructions() ?? '';

            expect(instructions).toContain('- my-app 1.0.0 (app)');
            expect(instructions).not.toContain('no catalogs of Angular libraries were found');
        });

        it('asks for the extra catalogs on every tool call, so that one that changes is seen', async () => {
            let extra: DiscoveredCatalog[] = [];

            await connect({ extraCatalogs: () => extra });
            expect((await call('list_libraries')).libraries).toEqual([]);

            extra = [appCatalog()];
            expect((await call('list_libraries')).libraries).toEqual([expect.objectContaining({ name: 'my-app', source: 'app' })]);
        });

        it('appends the instructions it is given to the generated ones', async () => {
            installCatalog(root, testLibCatalog());

            const own = 'This server also renders prototypes.\nCall `prototype` for that.';
            const instructions = (await connect({ instructions: own })).getInstructions() ?? '';

            expect(instructions.endsWith(own)).toBe(true);
            expect(instructions).toContain('- test-lib 0.0.1 (npm)');
            expect(instructions.indexOf('test-lib')).toBeLessThan(instructions.indexOf(own));
        });

        it('appends them to the line that says there are no catalogs, too', async () => {
            const instructions = (await connect({ instructions: 'Own text.' })).getInstructions() ?? '';

            expect(instructions).toContain('no catalogs of Angular libraries were found');
            expect(instructions.endsWith('Own text.')).toBe(true);
        });

        it('does not touch the instructions without any', async () => {
            expect((await connect()).getInstructions()?.endsWith('Own text.')).toBe(false);
        });

        it('does not assume a class name is unique among the catalogs', async () => {
            installCatalog(root, emptyCatalog('lib-a', { components: [component('FooterComponent', 'a-footer')] }));

            await connect({
                extraCatalogs: () => [
                    discovered(emptyCatalog('my-app', { components: [component('FooterComponent', 'app-footer'), component('FooterComponent', 'app-footer-small')] }), {
                        source: 'app'
                    })
                ]
            });

            const { total } = await call('search', { query: 'FooterComponent' });

            expect(total).toBe(3);
        });
    });
});
