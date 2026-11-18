import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createFixtureWorkspace, type FixtureWorkspace } from '../__test-utils__/fixture-workspace.js';
import { write } from '../__test-utils__/tree.js';
import { readAngularProject } from '../app/angular-project.js';
import { readPrototypeConfig } from '../app/prototype-config.js';
import { loadToolchain } from '../app/toolchain.js';
import { prepareWorkDir } from '../app/work-dir.js';
import { librarySources } from '../sources/component-source.js';
import { type CompileResult, createPrototypeCompiler, type PrototypeCompilerInput } from './prototype-compiler.js';
import { createRebuildingCompiler } from './rebuilding-compiler.js';
import { buildRuntime } from './runtime.js';

let fixture: FixtureWorkspace;
let input: PrototypeCompilerInput;
let ids = 0;

beforeAll(async () => {
    fixture = await createFixtureWorkspace();

    const toolchain = await loadToolchain(fixture.root);
    const project = readAngularProject(fixture.root);
    const config = readPrototypeConfig(fixture.root, toolchain.ts);
    const workDir = prepareWorkDir(fixture.root);
    const runtime = await buildRuntime({ project, toolchain, sources: librarySources(fixture.root).sources, config, workDir, prototypeVersion: '0.0.0-test' });

    input = { project, toolchain, config, workDir, runtime, appCatalog: () => undefined };
}, 120_000);

afterAll(() => fixture.cleanup());

/** A prototype that shows TagComponent, imported by `specifier`. */
function tagPrototype(specifier: string): string {
    return [
        "import { Component } from '@angular/core';",
        `import { TagComponent } from '${specifier}';`,
        '',
        "@Component({ selector: 'proto-tag', imports: [TagComponent], template: '<app-tag>Tag</app-tag>' })",
        'export default class Prototype {}',
        ''
    ].join('\n');
}

const PLAIN = tagPrototype('../../../src/app/tag.component');

function compile(compiler: { compile(request: { id: string; source: string }): Promise<CompileResult> }, source: string): Promise<CompileResult> {
    return compiler.compile({ id: `rebuild${(ids += 1)}`, source });
}

/** Runs `test` with `file` as it is, and puts the file back afterwards. */
async function keeping(file: string, test: () => Promise<void>): Promise<void> {
    const original = readFileSync(file, 'utf-8');

    try {
        await test();
    } finally {
        writeFileSync(file, original);
    }
}

describe('createRebuildingCompiler', () => {
    it('starts anew when a declaration file the tsconfig lists is gone, where the compiler from before fails on it', async () => {
        const declarations = join(fixture.root, 'src/extra.d.ts');

        write(declarations, 'declare const EXTRA_GLOBAL: string;\n');

        const plain = createPrototypeCompiler(input);
        const rebuilding = createRebuildingCompiler(input);

        expect(await compile(plain, PLAIN)).toMatchObject({ ok: true });
        expect(await compile(rebuilding, PLAIN)).toMatchObject({ ok: true });

        rmSync(declarations);

        // The compiler took the declaration files of the tsconfig once, when it was created.
        expect(await compile(plain, PLAIN)).toMatchObject({ ok: false, errors: [expect.objectContaining({ code: 'TS6053' })] });
        expect(await compile(rebuilding, PLAIN)).toMatchObject({ ok: true });
    });

    it('starts anew when the tsconfig of the build target changes', async () => {
        const file = join(fixture.root, 'tsconfig.app.json');

        await keeping(file, async () => {
            const rebuilding = createRebuildingCompiler(input);
            const aliased = tagPrototype('@tags/tag.component');

            expect(await compile(rebuilding, aliased)).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.objectContaining({ code: 'TS2307' })]) });

            const config = JSON.parse(readFileSync(file, 'utf-8'));

            config.compilerOptions.paths['@tags/*'] = ['src/app/*'];
            writeFileSync(file, JSON.stringify(config, null, 4));

            expect(await compile(rebuilding, aliased)).toMatchObject({ ok: true });
        });
    });

    it('starts anew when a tsconfig that the one of the build target extends changes', async () => {
        const file = join(fixture.root, 'tsconfig.json');

        await keeping(file, async () => {
            const rebuilding = createRebuildingCompiler(input);
            // A template error that the fixture's angularCompilerOptions make an error: switched off, it is no finding.
            const banana = [
                "import { Component } from '@angular/core';",
                '',
                "@Component({ selector: 'proto-banana', template: '<input ([value])=\"text\" />' })",
                "export default class Prototype { text = ''; }",
                ''
            ].join('\n');

            expect(await compile(rebuilding, banana)).toMatchObject({ ok: false });

            writeFileSync(file, readFileSync(file, 'utf-8').replace('"invalidBananaInBox": "error"', '"invalidBananaInBox": "suppress"'));

            expect(await compile(rebuilding, banana)).toMatchObject({ ok: true });
        });
    });

    it('keeps the compiler while nothing it read changed', async () => {
        let created = 0;
        const rebuilding = createRebuildingCompiler(input, (compilerInput) => {
            created += 1;
            return createPrototypeCompiler(compilerInput);
        });

        await compile(rebuilding, PLAIN);
        await compile(rebuilding, PLAIN);

        expect(created).toBe(1);
    });
});
