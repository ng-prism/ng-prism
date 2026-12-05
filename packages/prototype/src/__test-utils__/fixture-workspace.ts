import { cpSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Diagnostic } from 'typescript';
import { loadToolchain, type Toolchain } from '../app/toolchain.js';
import { assertNativeImport } from './native-import.js';
import { makeTempDir, write } from './tree.js';

/** An Angular CLI app in a temp folder, with the fixture libraries installed in its `node_modules`. */
export interface FixtureWorkspace {
    /** The folder of the app's `angular.json`. */
    root: string;
    /** Removes the folder. */
    cleanup(): void;
}

const FIXTURE = resolve(__dirname, '../__fixtures__/workspace');
const REPO_MODULES = resolve(__dirname, '../../../../node_modules');

/** What the app takes from the repository's `node_modules`, linked, so that one Angular is found from everywhere. */
const LINKED = ['@angular', 'rxjs', 'tslib', 'typescript', 'zone.js'];

/**
 * The SCSS of the fixture, written into the workspace here and not committed as files: the repository's settings keep
 * `.scss` files out of `packages/`, whose stylesheets are plain CSS. Paths are relative to the app root.
 */
const SCSS: Record<string, string> = {
    'src/styles.scss': [
        "@use 'theme';",
        "@use 'fixture-lib/styles/tokens';",
        '',
        'body {',
        '    margin: 0;',
        '    padding: tokens.$fx-space-gap;',
        '    color: theme.$app-text;',
        '}',
        ''
    ].join('\n'),
    // Found through `stylePreprocessorOptions.includePaths` of angular.json.
    'src/styles/_theme.scss': '$app-text: #1a1a1a;\n',
    'src/app/tag.component.scss': [
        "@use 'fixture-lib/styles/tokens';",
        '',
        '.tag {',
        '    padding: tokens.$fx-space-small;',
        '    color: tokens.$fx-color-brand;',
        '}',
        ''
    ].join('\n'),
    'node_modules/fixture-lib/styles/_tokens.scss': '$fx-space-small: 16px;\n$fx-space-gap: 16px;\n$fx-color-brand: #0055ff;\n'
};

/** Over `ASSET_LIMITS.image`, so that the runtime leaves it out of the global styles. */
const HERO_SIZE = 300 * 1024;

/**
 * Builds the fixture workspace in a new temp folder: the app (`__fixtures__/workspace/app`), `fixture-lib` compiled
 * partially with the repository's Angular compiler (as a library is published) into `node_modules/fixture-lib`,
 * `fixture-shared` and `fixture-js`, and links to Angular, RxJS, tslib, TypeScript and zone.js of the repository.
 * `@ng-prism/core` is not installed, as in an app that uses a library built without ng-prism-strip.
 *
 * Takes a few seconds (the compiler): create it once per spec file, in `beforeAll`, and call `cleanup()` in `afterAll`.
 */
export async function createFixtureWorkspace(): Promise<FixtureWorkspace> {
    assertNativeImport();

    const root = makeTempDir('workspace');
    const modules = join(root, 'node_modules');

    try {
        cpSync(join(FIXTURE, 'app'), root, { recursive: true });
        mkdirSync(modules, { recursive: true });
        for (const name of LINKED) symlinkSync(join(REPO_MODULES, name), join(modules, name), 'dir');
        cpSync(join(FIXTURE, 'fixture-shared'), join(modules, 'fixture-shared'), { recursive: true });
        cpSync(join(FIXTURE, 'fixture-js/package.json'), join(modules, 'fixture-js/package.json'));
        for (const file of ['fixture.min.js', 'fixture.min.d.ts']) cpSync(join(FIXTURE, 'fixture-js', file), join(modules, 'fixture-js/dist', file));
        await buildFixtureLib(root);
        for (const [path, content] of Object.entries(SCSS)) write(join(root, path), content);
    } catch (error) {
        rmSync(root, { recursive: true, force: true });
        throw error;
    }
    return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** Compiles `fixture-lib` as a library is published (`compilationMode: 'partial'`) and adds its package files. */
async function buildFixtureLib(root: string): Promise<void> {
    const { ts, ngc } = await loadToolchain(root);
    // Inside the app, so that the sources resolve Angular and fixture-shared through its node_modules.
    const sources = join(root, '.fixture-lib');
    const out = join(root, 'node_modules/fixture-lib');

    cpSync(join(FIXTURE, 'fixture-lib/src'), sources, { recursive: true });

    const options: ConstructorParameters<Toolchain['ngc']['NgtscProgram']>[1] = {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ES2022,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        types: [],
        strict: true,
        skipLibCheck: true,
        experimentalDecorators: true,
        importHelpers: true,
        declaration: true,
        rootDir: sources,
        outDir: out,
        compilationMode: 'partial'
    };
    const program = new ngc.NgtscProgram(tsFiles(sources), options, ts.createCompilerHost(options));

    await program.compiler.analyzeAsync();

    const diagnostics: readonly Diagnostic[] = [
        ...program.getTsOptionDiagnostics(),
        ...program.getTsSyntacticDiagnostics(),
        ...program.getTsSemanticDiagnostics(),
        ...program.getNgStructuralDiagnostics(),
        ...program.getNgSemanticDiagnostics(),
        ...program.emit().diagnostics
    ];
    const errors = diagnostics.filter(({ category }) => category === ts.DiagnosticCategory.Error);

    if (errors.length > 0) {
        throw new Error(
            `fixture-lib does not compile:\n${ts.formatDiagnostics(errors, { getCanonicalFileName: (name) => name, getCurrentDirectory: () => root, getNewLine: () => '\n' })}`
        );
    }

    rmSync(sources, { recursive: true, force: true });
    cpSync(join(FIXTURE, 'fixture-lib/package.json'), join(out, 'package.json'));
    cpSync(join(FIXTURE, 'fixture-lib/styles'), join(out, 'styles'), { recursive: true });
    cpSync(join(FIXTURE, 'fixture-lib/ng-prism'), join(out, 'ng-prism'), { recursive: true });
    // No binaries in the repository: a font far below ASSET_LIMITS.font, and an image above ASSET_LIMITS.image.
    writeFileSync(join(out, 'styles/fixture-icons.woff2'), Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60)]));
    writeFileSync(join(out, 'styles/hero.png'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(HERO_SIZE)]));
}

function tsFiles(dir: string): string[] {
    return readdirSync(dir, { recursive: true, encoding: 'utf-8' })
        .filter((file) => file.endsWith('.ts'))
        .map((file) => join(dir, file));
}
