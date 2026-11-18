import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as entry from './index.js';

interface Manifest {
    engines?: { node?: string };
    bin?: Record<string, string>;
    exports?: Record<string, unknown>;
}

function readJson(path: string): Manifest {
    return JSON.parse(readFileSync(path, 'utf-8'));
}

describe('package.json of @ng-prism/mcp', () => {
    it('requires the Node versions that @angular/compiler requires, which check_template runs on', () => {
        const own = readJson(join(__dirname, '..', 'package.json'));
        const compiler = readJson(require.resolve('@angular/compiler/package.json'));

        expect(own.engines?.node).toBe(compiler.engines?.node);
    });

    it('exports the server factory and the discovery from the package entry', () => {
        const own = readJson(join(__dirname, '..', 'package.json'));

        expect(own.exports).toEqual({ '.': { types: './dist/index.d.ts', default: './dist/index.js' }, './package.json': './package.json' });
        expect(own.bin).toEqual({ 'ng-prism-mcp': './dist/bin.js' });
    });

    it('exports from that entry what @ng-prism/prototype builds on', () => {
        expect(Object.keys(entry).sort()).toEqual(['checkTemplateTool', 'createServer', 'findCatalogs', 'getTokens']);
        expect(typeof entry.createServer).toBe('function');
        expect(typeof entry.findCatalogs).toBe('function');
        expect(typeof entry.checkTemplateTool).toBe('function');
        expect(typeof entry.getTokens).toBe('function');
    });
});
