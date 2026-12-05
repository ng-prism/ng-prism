import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir } from '../__test-utils__/tree.js';
import { ASSET_LIMITS, inlineAssets } from './inline-assets.js';

let dir: string;

beforeEach(() => {
    dir = makeTempDir('inline-assets');
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

/** Writes a file of `size` bytes into the temp folder and returns its path. */
function file(name: string, size: number): string {
    const path = join(dir, name);

    writeFileSync(path, Buffer.alloc(size, 1));
    return path;
}

/** Resolves the urls that `files` maps, from the file the stylesheet came from. */
function resolver(files: Record<string, string>): (url: string, from: string) => string | undefined {
    return (url, from) => (from === join(dir, 'styles.css') ? files[url] : undefined);
}

describe('inlineAssets', () => {
    const from = (): string => join(dir, 'styles.css');

    it('inlines a font and an image up to their limits as data URLs', () => {
        const font = file('icons.woff2', ASSET_LIMITS.font);
        const image = file('dot.svg', 10);
        const css = `@font-face { src: url("./icons.woff2") format("woff2"); } .dot { background: url('dot.svg'); }`;

        const result = inlineAssets(css, from(), resolver({ './icons.woff2': font, 'dot.svg': image }));

        expect(result.css).toContain(`url(data:font/woff2;base64,${Buffer.alloc(ASSET_LIMITS.font, 1).toString('base64')}) format("woff2")`);
        expect(result.css).toContain(`url(data:image/svg+xml;base64,${Buffer.alloc(10, 1).toString('base64')})`);
        expect(result.dropped).toEqual({ images: 0, fonts: 0 });
    });

    it('leaves out an image or a font above its limit and counts it', () => {
        const image = file('hero.png', ASSET_LIMITS.image + 1);
        const font = file('big.ttf', ASSET_LIMITS.font + 1);
        const css = '.hero { background-image: url(hero.png); } @font-face { src: url(big.ttf); }';

        const result = inlineAssets(css, from(), resolver({ 'hero.png': image, 'big.ttf': font }));

        expect(result.css).toBe('.hero { background-image: none; } @font-face { src: none; }');
        expect(result.dropped).toEqual({ images: 1, fonts: 1 });
    });

    it('looks the file up without the query and the fragment of the url', () => {
        const font = file('icons.woff', 4);

        expect(inlineAssets('a { src: url("icons.woff?v=3#iefix"); }', from(), resolver({ 'icons.woff': font })).css).toContain('url(data:font/woff;base64,');
    });

    it('leaves urls alone that are no local files of a known kind or that are not found', () => {
        const css = [
            'a { background: url(data:image/png;base64,AAAA); }',
            'b { background: url(https://example.com/x.png); }',
            'c { background: url(//example.com/x.png); }',
            'd { filter: url(#blur); }',
            'e { background: url(/assets/x.png); }',
            'f { cursor: url(pointer.cur), auto; }',
            'g { background: url(missing.png); }'
        ].join(' ');
        const asked: string[] = [];

        const result = inlineAssets(css, from(), (url) => {
            asked.push(url);
            return undefined;
        });

        expect(result.css).toBe(css);
        expect(asked).toEqual(['missing.png']);
        expect(result.dropped).toEqual({ images: 0, fonts: 0 });
    });
});
