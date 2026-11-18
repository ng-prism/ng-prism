import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

interface Manifest {
    version?: string;
    types?: string;
    engines?: { node?: string };
    bin?: Record<string, string>;
    exports?: Record<string, unknown>;
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    devDependencies?: Record<string, string>;
    overrides?: Record<string, unknown>;
}

function readJson(path: string): Manifest {
    return JSON.parse(readFileSync(path, 'utf-8'));
}

const own = readJson(join(__dirname, '..', 'package.json'));

describe('package.json of @ng-prism/prototype', () => {
    it('declares the core as an optional peer, because the app scan is bundled in, and mcp as a dependency', () => {
        expect(own.peerDependencies?.['@ng-prism/core']).toBeDefined();
        expect(own.peerDependenciesMeta?.['@ng-prism/core']).toEqual({ optional: true });
        expect(own.dependencies?.['@ng-prism/mcp']).toBeDefined();
        expect(own.dependencies?.['@ng-prism/core']).toBeUndefined();
    });

    it('takes the compiler, Angular and TypeScript from the app as peers', () => {
        expect(Object.keys(own.peerDependencies ?? {})).toEqual(expect.arrayContaining(['@angular/compiler-cli', '@angular/core', 'typescript']));
        expect(own.peerDependencies?.['@angular/core']).toBe('>=20.0.0');
        expect(own.peerDependencies?.['@angular/compiler-cli']).toBe('>=20.0.0');
    });

    it("declares @angular/compiler, which the bundled scan of the app's components imports, as a peer like the core does", () => {
        const core = readJson(join(__dirname, '..', '..', 'ng-prism', 'package.json'));

        expect(own.peerDependencies?.['@angular/compiler']).toBe('>=20.0.0');
        expect(core.peerDependencies?.['@angular/compiler']).toBe(own.peerDependencies?.['@angular/compiler']);
    });

    it('names its types at the top level too, for an app whose tsconfig resolves modules the node10 way', () => {
        expect(own.types).toBe('./dist/index.d.ts');
    });

    it('lists what the view imports under dependencies, where the declared-deps check looks', () => {
        expect(own.dependencies?.['@modelcontextprotocol/ext-apps']).toBeDefined();
        expect(own.devDependencies?.['@modelcontextprotocol/ext-apps']).toBeUndefined();
    });

    it('starts the server with ng-prism-prototype and exports the config types from its entry', () => {
        expect(own.bin).toEqual({ 'ng-prism-prototype': './dist/bin.js' });
        expect(own.exports).toEqual({ '.': { types: './dist/index.d.ts', default: './dist/index.js' }, './package.json': './package.json' });
    });

    it('requires the same Node versions as @ng-prism/mcp', () => {
        const mcp = readJson(join(__dirname, '..', '..', 'mcp', 'package.json'));

        expect(own.engines?.node).toBe(mcp.engines?.node);
    });
});

describe('the Babel of @angular/compiler-cli', () => {
    // The root overrides pin @babel/core to a patched 7.x for everything else, and the linker of compiler-cli 22 refuses
    // Babel 7: the nested override hands it the version it declares. If Angular moves on, this fails and says which.
    it('is the one that compiler-cli declares, although the root overrides @babel/core for everything else', () => {
        const compilerCli = require.resolve('@angular/compiler-cli/package.json');
        const declared = readJson(compilerCli).dependencies?.['@babel/core'];
        const overrides = readJson(join(__dirname, '..', '..', '..', 'package.json')).overrides ?? {};
        const nested = overrides['@angular/compiler-cli'] as Record<string, string> | undefined;
        const installed = readJson(require.resolve('@babel/core/package.json', { paths: [dirname(compilerCli)] })).version;

        expect(nested?.['@babel/core']).toBe(declared);
        expect(installed).toBe(declared);
    });
});
