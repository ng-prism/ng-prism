import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir, write } from '../__test-utils__/tree.js';
import type { AngularProject } from '../app/angular-project.js';
import { createResourceHost } from './resource-host.js';

let root: string;
let prototypeFile: string;
let appFile: string;

beforeEach(() => {
    root = makeTempDir('resource-host');
    prototypeFile = join(root, '.ng-prism/prototype/work/p1.ts');
    appFile = join(root, 'src/app/card.component.ts');
    write(join(root, 'node_modules/fixture-lib/styles/_tokens.scss'), '$fx-space-gap: 16px;\n');
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

type Languages = Pick<AngularProject, 'inlineStyleLanguage' | 'prototypeStyleLanguage'>;

/** The resource host of an app with these languages, whose prototype is `prototypeFile`, and the problems it reports. */
function hostOf(languages: Languages): {
    transform(data: string, containingFile: string): Promise<string | null>;
    problems: { file: string; message: string; line?: number }[];
} {
    const problems: { file: string; message: string; line?: number }[] = [];
    const host = createResourceHost(
        { root, includePaths: [], ...languages },
        (file) => file === prototypeFile,
        (file, message, line) => problems.push({ file, message, ...(line !== undefined && { line }) })
    );

    return {
        problems,
        transform: async (data, containingFile) => (await host.transformResource(data, { type: 'style', resourceFile: null, containingFile }))?.content ?? null
    };
}

const SCSS_STYLES = "@use 'fixture-lib/styles/tokens'; .note { margin-block: tokens.$fx-space-gap; }";

describe('createResourceHost', () => {
    it("compiles the prototype's inline styles in the prototype language, and the app's in the app's inline style language", async () => {
        // An app whose developers write .scss files and set no inlineStyleLanguage.
        const { transform, problems } = hostOf({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'scss' });

        expect(await transform(SCSS_STYLES, prototypeFile)).toContain('margin-block: 16px');
        // The app's own inline styles are plain CSS, as the Angular CLI builds them: left as they are.
        expect(await transform(SCSS_STYLES, appFile)).toBeNull();
        expect(problems).toEqual([]);
    });

    it('compiles the inline styles of both in SCSS when the app sets inlineStyleLanguage scss', async () => {
        const { transform } = hostOf({ inlineStyleLanguage: 'scss', prototypeStyleLanguage: 'scss' });

        expect(await transform(SCSS_STYLES, prototypeFile)).toContain('margin-block: 16px');
        expect(await transform(SCSS_STYLES, appFile)).toContain('margin-block: 16px');
    });

    it('leaves plain CSS of a prototype in a CSS app as it is', async () => {
        const { transform, problems } = hostOf({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });
        const css = "a[href$='.pdf'] { content: '$5'; color: var(--brand, #05f); } @import url('x.css'); @import 'print.css' print;";

        expect(await transform(css, prototypeFile)).toBeNull();
        expect(problems).toEqual([]);
    });

    it('reports SCSS in the CSS styles of a prototype, each line with its line in the file, as plain CSS of this app', async () => {
        const { transform, problems } = hostOf({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });
        const styles = ["@use 'fixture-lib/styles/tokens';", '.note {', '    margin-block: tokens.$fx-space-gap;', '    /* $not-this */ color: red;', '}'].join('\n');

        write(
            prototypeFile,
            ['import { Component } from "@angular/core";', '', '@Component({', `    styles: \`${styles}\``, '})', 'export default class P {}', ''].join('\n')
        );

        expect(await transform(styles, prototypeFile)).toBe('');
        expect(problems).toEqual([
            { file: prototypeFile, line: 4, message: expect.stringMatching(/^The styles of this app are plain CSS, and `@use` is SCSS:.*var\(--/) },
            { file: prototypeFile, line: 6, message: expect.stringContaining('`tokens.$fx-space-gap` is SCSS') }
        ]);
    });

    it('names the line of the styles when the file does not hold them as written', async () => {
        const { transform, problems } = hostOf({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });

        write(prototypeFile, "@Component({ styles: 'p {\\n  gap: $gap; }' })\n");

        expect(await transform('p {\n  gap: $gap; }', prototypeFile)).toBe('');
        expect(problems).toEqual([{ file: prototypeFile, message: expect.stringContaining('`$gap` is SCSS (line 2 of the styles)') }]);
    });

    it('takes an SCSS @import, a mixin and an interpolation for SCSS too, in the prototype only', async () => {
        const { transform, problems } = hostOf({ inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });
        const styles = "@import 'tokens';\n@include focus-ring;\n.a-#{b} {}";

        expect(await transform(styles, appFile)).toBeNull();
        await transform(styles, prototypeFile);

        expect(problems.map(({ message }) => /`([^`]+)` is SCSS/.exec(message)?.[1])).toEqual(["@import 'tokens'", '@include', '#{']);
    });
});
