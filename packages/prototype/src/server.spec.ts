import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createFixtureWorkspace, type FixtureWorkspace } from './__test-utils__/fixture-workspace.js';
import { makeTempDir, write } from './__test-utils__/tree.js';
import { createPrototypeServer } from './server.js';
import type { PrototypeBundle, PrototypeView } from './shared/view-protocol.js';
import { VIEW_MIME, VIEW_URI } from './view-html.js';

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

/** A client connected to a prototype server for `root`, the way Claude Desktop is, only without a process in between. */
async function connect(root: string): Promise<Client> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await (await createPrototypeServer({ root, version: '0.0.0-test' })).connect(serverTransport);

    // As Claude Desktop does: a chat that shows MCP Apps says so, and the app-only tools answer it.
    const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } } });

    await client.connect(clientTransport);
    return client;
}

/** The text of the one content a tool answers with. */
function textOf(result: ToolResult): string {
    const content = result.content as { type: string; text: string }[];

    expect(content).toHaveLength(1);
    return content[0].text;
}

/** A prototype file: one standalone component as the default export, the lines given as they are. */
function prototype(...lines: string[]): string {
    return [...lines, ''].join('\n');
}

const buttonPrototype = prototype(
    "import { Component } from '@angular/core';",
    "import { ButtonComponent } from 'fixture-lib';",
    '',
    '@Component({',
    "    selector: 'proto-button',",
    '    imports: [ButtonComponent],',
    '    template: \'<lib-button variant="secondary">Save</lib-button>\'',
    '})',
    'export default class Prototype {}'
);

/** Two components of the app with the same class name, in different files, as real apps have them. */
function addFooters(root: string): void {
    for (const [folder, selector] of [
        ['shell', 'app-shell-footer'],
        ['jobs', 'app-jobs-footer']
    ]) {
        write(
            join(root, `src/app/${folder}/footer.component.ts`),
            `import { Component } from '@angular/core';\n\n@Component({ selector: '${selector}', template: '<footer>${folder}</footer>' })\nexport class FooterComponent {}\n`
        );
    }

    const main = join(root, 'src/main.ts');

    writeFileSync(
        main,
        readFileSync(main, 'utf-8')
            .replace(
                "import { TagComponent } from './app/tag.component';",
                [
                    "import { TagComponent } from './app/tag.component';",
                    "import { FooterComponent as ShellFooter } from './app/shell/footer.component';",
                    "import { FooterComponent as JobsFooter } from './app/jobs/footer.component';"
                ].join('\n')
            )
            .replace('imports: [SharedModule, TagComponent, LooseComponent]', 'imports: [SharedModule, TagComponent, LooseComponent, ShellFooter, JobsFooter]')
    );
}

describe('createPrototypeServer', () => {
    let fixture: FixtureWorkspace;
    let client: Client;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();
        addFooters(fixture.root);
        client = await connect(fixture.root);
    }, 120_000);

    afterAll(async () => {
        await client?.close();
        fixture?.cleanup();
    });

    async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
        return client.callTool({ name, arguments: args });
    }

    /** The JSON a catalog tool answers with. */
    async function answer(name: string, args: Record<string, unknown> = {}): Promise<any> {
        return JSON.parse(textOf(await call(name, args)));
    }

    /** Waits until the catalog tools list the app, which is scanned after the start. */
    async function appListed(): Promise<void> {
        for (let tries = 0; tries < 600; tries++) {
            const { libraries } = await answer('list_libraries');

            if (libraries.some(({ source }: { source: string }) => source === 'app')) return;
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('The app catalog did not arrive.');
    }

    it('answers before the app is prepared: the app is scanned beside the event loop', async () => {
        const { tools } = await client.listTools();
        const { libraries } = await answer('list_libraries');

        expect(tools.length).toBeGreaterThan(0);
        // The scan has only just started, in a worker: the server answered without waiting for it.
        expect(libraries.map(({ name, source }: { name: string; source: string }) => `${name} (${source})`)).toEqual(['fixture-lib (npm)']);
    });

    it('lists the catalog tools, render_prototype for the view and get_prototype_bundle for the view only', async () => {
        const { tools } = await client.listTools();
        const names = tools.map(({ name }) => name);
        const tool = (name: string) => tools.find((candidate) => candidate.name === name) ?? { _meta: undefined, inputSchema: { properties: {} } };

        expect(tool('render_prototype')._meta).toEqual({ ui: { resourceUri: 'ui://ng-prism/prototype.html' }, 'ui/resourceUri': 'ui://ng-prism/prototype.html' });
        expect(tool('get_prototype_bundle')._meta).toMatchObject({ ui: { visibility: ['app'] } });
        expect(names).toEqual(expect.arrayContaining(['list_libraries', 'search', 'get_component', 'get_guide', 'check_template', 'get_tokens']));
        expect(names).toEqual(
            expect.arrayContaining(['open_frame_browser', 'list_frames', 'show_frame', 'get_frame_structure', 'select_frame_area', 'get_frame', 'save_frame_area'])
        );
        expect(Object.keys(tool('render_prototype').inputSchema.properties ?? {})).toEqual(['title', 'source', 'frame']);
        // The preview answers the model only, with a picture: it has no view.
        expect(names).toContain('preview_prototype');
        expect(tool('preview_prototype')._meta).toBeUndefined();
        expect(tool('get_prototype_bundle').inputSchema).toMatchObject({ required: ['id', 'session'] });
    });

    it('describes the app as a source in its instructions, apart from what the catalog tools found at the start', () => {
        const instructions = client.getInstructions() ?? '';

        expect(instructions).toContain('fixture-app');
        expect(instructions).toMatch(/source `app`/);
        expect(instructions).toContain('importPath');
        expect(instructions).toContain('ngModules');
        expect(instructions).toContain('private');
        expect(instructions).toContain('data-prism-mock="<ClassName>"');
        expect(instructions).toContain('export const providers');
        expect(instructions).toContain('render_prototype');
        expect(instructions).toContain('get_tokens');
    });

    it('explains frames in its instructions: how the designer takes one, and that the model never sees the page', () => {
        const instructions = client.getInstructions() ?? '';

        for (const tool of ['open_frame_browser', 'list_frames', 'show_frame', 'get_frame_structure', 'select_frame_area']) expect(instructions).toContain(tool);
        expect(instructions).toContain('Take this page');
        expect(instructions).toMatch(/`frame`/);
        expect(instructions).toMatch(/never see/);
    });

    it('serves the view as an MCP app with the runtime inside', async () => {
        const { contents } = await client.readResource({ uri: VIEW_URI });

        expect(contents).toHaveLength(1);
        expect(contents[0]).toMatchObject({ uri: VIEW_URI, mimeType: VIEW_MIME, _meta: { ui: { prefersBorder: true } } });
        expect((contents[0] as { text: string }).text).toContain('id="prism-runtime"');
        expect((contents[0] as { text: string }).text).toContain('window.__prism');
    });

    it('renders, counts versions per title and hands the bundle to the view only', async () => {
        const first = await call('render_prototype', { title: 'Sign up', source: buttonPrototype });
        const view = first.structuredContent as unknown as PrototypeView;

        expect(first.isError).toBeFalsy();
        expect(view).toMatchObject({ mode: 'prototype', id: 'p1', title: 'Sign up', version: 1, source: buttonPrototype, hints: [], mocks: [] });
        expect(textOf(first)).toMatch(/^Rendered "Sign up" v1 in the chat \(compiled in \d+ ms\)\./);
        expect(JSON.stringify(first)).not.toContain('__prismPrototype');

        const second = await call('render_prototype', { title: 'Sign up', source: buttonPrototype });
        const other = await call('render_prototype', { source: buttonPrototype });

        expect(second.structuredContent).toMatchObject({ id: 'p2', version: 2 });
        expect(other.structuredContent).toMatchObject({ id: 'p3', title: 'Prototype', version: 1 });

        const bundle = await call('get_prototype_bundle', { id: 'p1', session: view.session });
        const { js, layer } = bundle.structuredContent as unknown as PrototypeBundle;

        expect(bundle.isError).toBeFalsy();
        expect(js).toContain('__prismPrototype');
        expect(layer.version).toBe(view.layer);
        expect(typeof layer.js).toBe('string');
        // What the view gets is no answer for the model: the text says what it is, without the code.
        expect(textOf(bundle)).not.toContain('__prismPrototype');
    });

    it('hands a bundle only to a view of this run of the server, which names it by its session', async () => {
        const { id, session } = (await call('render_prototype', { title: 'Session', source: buttonPrototype })).structuredContent as unknown as PrototypeView;
        const matching = await call('get_prototype_bundle', { id, session });
        // Ids start at p1 in every run: a view of an earlier run, re-rendered after a restart, must not get this one.
        const earlier = await call('get_prototype_bundle', { id, session: 'an-earlier-run' });
        const without = await call('get_prototype_bundle', { id });
        const unknown = await call('get_prototype_bundle', { id: 'p999', session });

        expect(matching.isError).toBeFalsy();
        expect((matching.structuredContent as unknown as PrototypeBundle).id).toBe(id);
        for (const refused of [earlier, without]) {
            expect(refused.isError).toBe(true);
            expect(textOf(refused)).toContain('belongs to an earlier run of the server');
            expect(textOf(refused)).toContain('render it again');
            expect(refused.structuredContent).toBeUndefined();
        }
        expect(unknown.isError).toBe(true);
        expect(textOf(unknown)).toContain('p999');
    });

    it('returns compile errors as an error result with lines', async () => {
        const result = await call('render_prototype', { title: 'Broken', source: buttonPrototype.replace('variant="secondary"', 'variant="danger"') });

        expect(result.isError).toBe(true);
        expect(textOf(result)).toMatch(/^The prototype does not compile \(\d+ ms\):\n- line 7: /);
        expect(textOf(result)).toContain('"danger"');
        expect(result.structuredContent).toBeUndefined();
    });

    it('lists hints and mocks', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            '',
            '@Component({',
            "    selector: 'proto-card',",
            '    template: \'<div data-prism-mock="ApplicationCardComponent" class="card">Card</div>\',',
            "    styles: ['.card { padding: 16px; }']",
            '})',
            'export default class Prototype {}'
        );
        const result = await call('render_prototype', { title: 'Card', source });
        const view = result.structuredContent as unknown as PrototypeView;

        expect(result.isError).toBeFalsy();
        expect(view.mocks).toEqual(['ApplicationCardComponent']);
        expect(view.hints).toEqual([expect.objectContaining({ kind: 'token', line: 6, message: expect.stringContaining('$fx-space-') })]);
        expect(textOf(result)).toContain('\nHints:\n- line 6: ');
        expect(textOf(result)).toContain('\nMocks: ApplicationCardComponent.');
    });

    it('says when the template was not checked, because the file does not write it out', async () => {
        const source = prototype(
            "import { Component } from '@angular/core';",
            '',
            "const TEMPLATE = '<p>Hello</p>';",
            '',
            "@Component({ selector: 'proto-hello', template: TEMPLATE })",
            'export default class Prototype {}'
        );
        const result = await call('render_prototype', { title: 'Hello', source });

        expect(result.isError).toBeFalsy();
        expect(textOf(result)).toContain('The template was not checked');
    });

    it('shows the app as a source next to the libraries', async () => {
        await appListed();

        const { libraries } = await answer('list_libraries');
        const badge = await answer('get_component', { name: 'BadgeComponent' });

        expect(libraries).toEqual(
            expect.arrayContaining([expect.objectContaining({ name: 'fixture-app', source: 'app' }), expect.objectContaining({ name: 'fixture-lib', source: 'npm' })])
        );
        expect(badge).toMatchObject({ library: 'fixture-app', ngModules: [expect.objectContaining({ className: 'SharedModule' })] });
    });

    it('answers a class name that two app components have with both, each with its import path', async () => {
        await appListed();

        const result = await call('get_component', { name: 'FooterComponent' });
        const { error, candidates } = JSON.parse(textOf(result));

        expect(result.isError).toBe(true);
        expect(error).toContain('selector');
        expect(candidates).toEqual([
            expect.objectContaining({
                library: 'fixture-app',
                className: 'FooterComponent',
                selector: 'app-jobs-footer',
                importPath: expect.stringContaining('app/jobs/footer.component')
            }),
            expect.objectContaining({
                library: 'fixture-app',
                className: 'FooterComponent',
                selector: 'app-shell-footer',
                importPath: expect.stringContaining('app/shell/footer.component')
            })
        ]);
        expect(await answer('get_component', { name: 'app-shell-footer' })).toMatchObject({ className: 'FooterComponent', file: 'src/app/shell/footer.component.ts' });
    });

    it('keeps counting the prototypes when the compiler starts anew after a change of the tsconfig', async () => {
        const file = join(fixture.root, 'tsconfig.app.json');
        const original = readFileSync(file, 'utf-8');

        try {
            const config = JSON.parse(original);

            config.compilerOptions.paths['@tags/*'] = ['src/app/*'];
            writeFileSync(file, JSON.stringify(config, null, 4));

            const source = buttonPrototype.replace(
                "import { ButtonComponent } from 'fixture-lib';",
                "import { ButtonComponent } from 'fixture-lib';\nimport '@tags/tag.component';"
            );
            const result = await call('render_prototype', { title: 'Sign up', source });

            expect(result.isError).toBeFalsy();
            expect(result.structuredContent).toMatchObject({ title: 'Sign up', version: 3 });
        } finally {
            writeFileSync(file, original);
        }
    });
});

describe('createPrototypeServer when the app cannot be prepared yet', () => {
    let fixture: FixtureWorkspace;
    let client: Client;
    let config: string;
    let original: string;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();
        config = join(fixture.root, 'ng-prism.prototype.ts');
        original = readFileSync(config, 'utf-8');
        // `styles` has to be a literal: the server reads it without running the file.
        writeFileSync(config, original.replace('export default {', "const STYLES = ['src/styles.scss'];\n\nexport default {\n    styles: STYLES,"));
        client = await connect(fixture.root);
    }, 120_000);

    afterAll(async () => {
        await client?.close();
        fixture?.cleanup();
    });

    async function render(): Promise<ToolResult> {
        return client.callTool({ name: 'render_prototype', arguments: { title: 'Sign up', source: buttonPrototype } });
    }

    async function page(): Promise<string> {
        return ((await client.readResource({ uri: VIEW_URI })).contents[0] as { text: string }).text;
    }

    it('prepares the app again with the next call, once the developer fixed what the failure names', async () => {
        const failed = await render();

        expect(failed.isError).toBe(true);
        expect(textOf(failed)).toContain('`styles` must be written as literal values');
        expect(textOf(failed)).toContain('the next call prepares the app again');
        expect(await page()).toContain('`styles` must be written as literal values');

        writeFileSync(config, original);

        const fixed = await render();

        expect(fixed.isError).toBeFalsy();
        expect(fixed.structuredContent).toMatchObject({ mode: 'prototype', id: 'p1', version: 1 });
        expect(await page()).toContain('id="prism-runtime"');
    });
});

describe('createPrototypeServer in an app that writes .scss files and sets no inlineStyleLanguage', () => {
    let fixture: FixtureWorkspace;
    let client: Client;

    beforeAll(async () => {
        fixture = await createFixtureWorkspace();

        const file = join(fixture.root, 'angular.json');
        const angularJson = JSON.parse(readFileSync(file, 'utf-8'));
        const project = angularJson.projects['fixture-app'];

        delete project.architect.build.options.inlineStyleLanguage;
        project.schematics = { '@schematics/angular:component': { style: 'scss' } };
        writeFileSync(file, JSON.stringify(angularJson, null, 2));
        client = await connect(fixture.root);
    }, 120_000);

    afterAll(async () => {
        await client?.close();
        fixture?.cleanup();
    });

    const styled = prototype(
        "import { Component } from '@angular/core';",
        '',
        '@Component({',
        "    selector: 'proto-note',",
        '    template: \'<p class="note">Note</p>\',',
        "    styles: `@use 'fixture-lib/styles/tokens'; .note { margin-block: tokens.$fx-space-gap; }`",
        '})',
        'export default class Prototype {}'
    );

    it("asks for SCSS like the app's stylesheets in its instructions, and says where the styles go", () => {
        const instructions = client.getInstructions() ?? '';

        expect(instructions).toContain("Write `styles` in SCSS, like this app's component stylesheets");
        expect(instructions).toContain("the styles go into the component's `.scss` file (`styleUrl`), because the inline styles of this app are plain CSS");
    });

    it('renders SCSS styles, and says once where they go when the code moves into the app', async () => {
        const first = await client.callTool({ name: 'render_prototype', arguments: { title: 'Note', source: styled } });
        const second = await client.callTool({ name: 'render_prototype', arguments: { title: 'Note', source: styled } });

        expect(first.isError).toBeFalsy();
        expect(textOf(first)).toContain(
            "The styles are SCSS, like this app's component stylesheets. When the code moves into the app, the styles go into the component's `.scss` file"
        );
        expect(second.isError).toBeFalsy();
        expect(textOf(second)).not.toContain('`.scss` file');
    });
});

describe('createPrototypeServer in a folder that is no Angular CLI workspace', () => {
    let root: string;
    let client: Client;

    beforeAll(async () => {
        root = makeTempDir('nx');
        write(join(root, 'nx.json'), {});
        write(join(root, 'package.json'), { name: 'nx-workspace', version: '0.0.0' });
        client = await connect(root);
    });

    afterAll(async () => {
        await client?.close();
        rmSync(root, { recursive: true, force: true });
    });

    it('keeps the catalog tools working and says why there are no prototypes', async () => {
        const render = await client.callTool({ name: 'render_prototype', arguments: { source: buttonPrototype } });
        const libraries = await client.callTool({ name: 'list_libraries', arguments: {} });
        const { contents } = await client.readResource({ uri: VIEW_URI });

        expect(render.isError).toBe(true);
        expect(textOf(render)).toContain('Nx workspaces are not supported yet');
        expect(libraries.isError).toBeFalsy();
        expect(JSON.parse(textOf(libraries))).toMatchObject({ libraries: [] });
        expect((contents[0] as { text: string }).text).toContain('Nx workspaces are not supported yet');
    });
});
