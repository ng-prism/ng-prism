import { rmSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import { PrototypeSetupError } from './angular-project.js';
import { readPrototypeConfig } from './prototype-config.js';

let dir: string;

beforeEach(() => {
    dir = makeTempDir('config');
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

function config(source: string): void {
    write(join(dir, 'ng-prism.prototype.ts'), source);
}

describe('readPrototypeConfig', () => {
    it('reads styles, frame and scan statically and only notes that there are providers', () => {
        config(`
            import type { PrototypeConfig } from '@ng-prism/prototype';
            import { provideShop } from './src/app/shop.providers';

            export default {
                providers: [provideShop(), ...extraProviders()],
                styles: ['src/styles.scss'],
                frame: { url: 'https://staging.example.com', redact: [{ pattern: 'Max \\\\w+', replacement: 'Name' }] },
                scan: { exclude: ['src/app/legacy/**'] }
            } satisfies PrototypeConfig;
        `);

        expect(readPrototypeConfig(dir, ts)).toEqual({
            file: join(dir, 'ng-prism.prototype.ts'),
            hasProviders: true,
            styles: ['src/styles.scss'],
            frame: { url: 'https://staging.example.com', redact: [{ pattern: 'Max \\w+', replacement: 'Name' }] },
            scan: { exclude: ['src/app/legacy/**'] }
        });
    });

    it('gives the defaults when there is no file', () => {
        expect(readPrototypeConfig(dir, ts)).toEqual({ hasProviders: false, frame: { redact: [] }, scan: { exclude: [] } });
    });

    it('gives the defaults for an empty config, with the file', () => {
        config('export default {};');

        expect(readPrototypeConfig(dir, ts)).toEqual({ file: join(dir, 'ng-prism.prototype.ts'), hasProviders: false, frame: { redact: [] }, scan: { exclude: [] } });
    });

    it.each([
        ['satisfies', 'export default { styles: ["a.css"] } satisfies PrototypeConfig;'],
        ['as', 'export default { styles: ["a.css"] } as PrototypeConfig;'],
        ['parentheses', 'export default ({ styles: ["a.css"] });'],
        ['as const', 'export default { styles: ["a.css"] as const } as const;'],
        ['quoted keys and template literals', 'export default { "styles": [`a.css`] };']
    ])('reads the object when it is wrapped in %s', (_name, source) => {
        config(source);

        expect(readPrototypeConfig(dir, ts).styles).toEqual(['a.css']);
    });

    it('reads a redact rule with flags and one with a selector', () => {
        config(`export default { frame: { redact: [{ pattern: 'ada', flags: 'gi', replacement: 'Name' }, { selector: '.avatar', replacement: '' }] } };`);

        expect(readPrototypeConfig(dir, ts).frame).toEqual({
            redact: [
                { pattern: 'ada', flags: 'gi', replacement: 'Name' },
                { selector: '.avatar', replacement: '' }
            ]
        });
    });

    it('lets providers be any code, as a property, a shorthand or a method', () => {
        for (const providers of ['providers: provideAll()', 'providers', 'providers() { return []; }']) {
            config(`const providers = []; export default { ${providers} };`);

            expect(readPrototypeConfig(dir, ts).hasProviders).toBe(true);
        }
    });

    it('rejects a frame that is not a literal', () => {
        config(`import { frame } from './frame'; export default { frame: frame() };`);

        expect(() => readPrototypeConfig(dir, ts)).toThrow('must be written as literal values');
        expect(() => readPrototypeConfig(dir, ts)).toThrow(PrototypeSetupError);
        expect(() => readPrototypeConfig(dir, ts)).toThrow(/frame.*frame\(\)/s);
    });

    it.each([
        ['styles from a variable', 'const styles = ["a.css"]; export default { styles };', 'styles'],
        ['a template literal with a substitution', 'export default { styles: [`${base}/a.css`] };', 'styles'],
        ['a spread inside scan', 'export default { scan: { ...shared } };', 'scan'],
        ['a call inside redact', 'export default { frame: { redact: [rule()] } };', 'frame'],
        ['a spread at the top', 'export default { ...shared, styles: [] };', 'config']
    ])('rejects %s', (_name, source, key) => {
        config(source);

        expect(() => readPrototypeConfig(dir, ts)).toThrow(new RegExp(`${key}.*must be written as literal values`, 's'));
    });

    it('names the line of what is not a literal', () => {
        config(`export default {\n    styles: ['a.css'],\n    scan: {\n        exclude: [pattern()]\n    }\n};`);

        expect(() => readPrototypeConfig(dir, ts)).toThrow(/line 4/);
    });

    it('rejects a regular expression that does not compile', () => {
        config(`export default { frame: { redact: [{ pattern: '(', replacement: 'x' }] } };`);

        expect(() => readPrototypeConfig(dir, ts)).toThrow(/frame\.redact\[0\].*not a valid regular expression/s);
    });

    it.each([
        ['styles that are no array', 'export default { styles: "a.css" };', /styles must be an array of strings/],
        ['a url that is no string', 'export default { frame: { url: 3 } };', /frame\.url must be a string/],
        ['a rule without pattern and selector', 'export default { frame: { redact: [{ replacement: "x" }] } };', /frame\.redact\[0\] needs a pattern or a selector/],
        ['a rule without replacement', 'export default { frame: { redact: [{ selector: ".a" }] } };', /frame\.redact\[0\].*replacement/],
        ['scan.exclude that holds a number', 'export default { scan: { exclude: [1] } };', /scan\.exclude must be an array of strings/]
    ])('rejects %s', (_name, source, message) => {
        config(source);

        expect(() => readPrototypeConfig(dir, ts)).toThrow(message);
    });

    it('asks for an object literal as the default export', () => {
        config('const config = {}; export default config;');
        expect(() => readPrototypeConfig(dir, ts)).toThrow(/export default \{/);

        config('export const config = {};');
        expect(() => readPrototypeConfig(dir, ts)).toThrow(/export default \{/);
    });
});
