import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function readJson(path: string): { engines?: { node?: string } } {
    return JSON.parse(readFileSync(path, 'utf-8'));
}

describe('package.json of @ng-prism/mcp', () => {
    it('requires the Node versions that @angular/compiler requires, which check_template runs on', () => {
        const own = readJson(join(__dirname, '..', 'package.json'));
        const compiler = readJson(require.resolve('@angular/compiler/package.json'));

        expect(own.engines?.node).toBe(compiler.engines?.node);
    });
});
