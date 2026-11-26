import { ASSET_LIMITS } from '../compile/inline-assets.js';
import { DROPPED_IMAGE, type FetchAsset, type FetchedAsset, inlineFrameAssets, type LiftedWidth } from './fetch-assets.js';

/** Answers from `assets` by URL, and counts the calls. */
function fetcher(assets: Record<string, FetchedAsset>): { fetchAsset: FetchAsset; calls: string[] } {
    const calls: string[] = [];

    return {
        calls,
        fetchAsset: async (url) => {
            calls.push(url);
            return assets[url];
        }
    };
}

const png = (size: number): FetchedAsset => ({ body: Buffer.alloc(size, 1), contentType: 'image/png' });

describe('inlineFrameAssets', () => {
    it('puts images and fonts in as data URLs, in the html, its style attributes and the css', async () => {
        const width: LiftedWidth = {
            width: 1280,
            html: '<img src="__ngp_asset_0__"><div style="background: url(&quot;__ngp_asset_0__&quot;);"></div>',
            css: '@font-face { src: url("__ngp_asset_1__") format("woff2"); }',
            assets: [
                { url: 'https://app.example.com/logo.png', kind: 'image' },
                { url: 'https://app.example.com/font.woff2', kind: 'font' }
            ]
        };
        const { fetchAsset } = fetcher({
            'https://app.example.com/logo.png': png(3),
            'https://app.example.com/font.woff2': { body: Buffer.from('wOF2'), contentType: 'font/woff2' }
        });

        const { widths, dropped } = await inlineFrameAssets([width], fetchAsset);
        const image = `data:image/png;base64,${Buffer.alloc(3, 1).toString('base64')}`;

        expect(widths[0].html).toBe(`<img src="${image}"><div style="background: url(&quot;${image}&quot;);"></div>`);
        expect(widths[0].css).toBe(`@font-face { src: url("data:font/woff2;base64,${Buffer.from('wOF2').toString('base64')}") format("woff2"); }`);
        expect(widths[0].bytes).toBe(Buffer.byteLength(widths[0].html) + Buffer.byteLength(widths[0].css));
        expect(dropped).toEqual({ images: 0, fonts: 0 });
    });

    it('fetches an asset once for all widths, and counts one left out once', async () => {
        const asset = { url: 'https://app.example.com/hero.png', kind: 'image' as const };
        const lifted = [1280, 768, 375].map((width) => ({ width, html: '<img src="__ngp_asset_0__">', css: '', assets: [asset] }));
        const { fetchAsset, calls } = fetcher({ [asset.url]: png(ASSET_LIMITS.image + 1) });

        const { widths, dropped } = await inlineFrameAssets(lifted, fetchAsset);

        expect(calls).toEqual([asset.url]);
        expect(widths.map(({ html }) => html)).toEqual(Array(3).fill(`<img src="${DROPPED_IMAGE}">`));
        expect(dropped).toEqual({ images: 1, fonts: 0 });
    });

    it('leaves out what is no image or font, such as the login page a server sends instead, and what fails', async () => {
        const width: LiftedWidth = {
            width: 1280,
            html: '',
            css: '.a { background: url("__ngp_asset_0__"); } .b { background: url(\'__ngp_asset_1__\'); } .c { background: url(__ngp_asset_2__); }',
            assets: [
                { url: 'https://app.example.com/a.png', kind: 'image' },
                { url: 'https://app.example.com/b.png', kind: 'image' },
                { url: 'https://app.example.com/c.png', kind: 'image' }
            ]
        };
        const { fetchAsset } = fetcher({
            'https://app.example.com/a.png': { body: Buffer.from('<html>Log in</html>'), contentType: 'text/html; charset=utf-8' },
            'https://app.example.com/c.png': { body: Buffer.alloc(2, 1), contentType: 'application/octet-stream' }
        });

        const { widths, dropped } = await inlineFrameAssets([width], fetchAsset);

        expect(widths[0].css).toBe(
            `.a { background: none; } .b { background: none; } .c { background: url("data:image/png;base64,${Buffer.alloc(2, 1).toString('base64')}"); }`
        );
        expect(dropped).toEqual({ images: 2, fonts: 0 });
    });

    /** A width with a small image, an avatar twice and a font of `fontSize` bytes, and a narrow one with the small image. */
    function heavyWidths(fontSize: number): { lifted: LiftedWidth[]; fetchAsset: FetchAsset } {
        const lifted: LiftedWidth[] = [
            {
                width: 1280,
                html: '<img src="__ngp_asset_0__"><img src="__ngp_asset_1__"><img src="__ngp_asset_1__">',
                css: '@font-face { src: url("__ngp_asset_2__") format("woff2"); }',
                assets: [
                    { url: 'https://app.example.com/small.png', kind: 'image' },
                    { url: 'https://app.example.com/avatar.png', kind: 'image' },
                    { url: 'https://app.example.com/font.woff2', kind: 'font' }
                ]
            },
            { width: 375, html: '<img src="__ngp_asset_0__">', css: '', assets: [{ url: 'https://app.example.com/small.png', kind: 'image' }] }
        ];
        const { fetchAsset } = fetcher({
            'https://app.example.com/small.png': png(300),
            'https://app.example.com/avatar.png': png(400),
            'https://app.example.com/font.woff2': { body: Buffer.alloc(fontSize, 1), contentType: 'font/woff2' }
        });

        return { lifted, fetchAsset };
    }

    it('takes the heaviest asset out of a width over the budget until it fits: an image that the width holds twice weighs twice', async () => {
        const { lifted, fetchAsset } = heavyWidths(600);

        const { widths, dropped } = await inlineFrameAssets(lifted, fetchAsset, 2000);

        // The avatar, twice in the html, weighs more than the font: without it the width fits.
        expect(widths[0].html).toMatch(/^<img src="data:image\/png;base64,[^"]+"><img src="data:image\/svg\+xml,[^"]+"><img src="data:image\/svg\+xml,[^"]+">$/);
        expect(widths[0].css).toContain('data:font/woff2;base64,');
        expect(widths[0].bytes).toBeLessThanOrEqual(2000);
        expect(widths[1].html).toMatch(/^<img src="data:image\/png;base64,/);
        expect(dropped).toEqual({ images: 1, fonts: 0 });
    });

    it('takes a font out of a width over the budget as it takes an image, when it is the heaviest', async () => {
        const { lifted, fetchAsset } = heavyWidths(1500);

        const { widths, dropped } = await inlineFrameAssets(lifted, fetchAsset, 2000);

        // The font weighs more than the avatar twice: without it the width fits, with every image.
        expect(widths[0].css).toBe('@font-face { src: none format("woff2"); }');
        expect(widths[0].html).toMatch(/^(<img src="data:image\/png;base64,[^"]+">){3}$/);
        expect(widths[0].bytes).toBeLessThanOrEqual(2000);
        expect(dropped).toEqual({ images: 0, fonts: 1 });
    });
});
