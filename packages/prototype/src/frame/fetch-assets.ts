import type { APIRequestContext } from 'playwright-core';
import { ASSET_LIMITS, assetMediaType, type DroppedAssets } from '../compile/inline-assets.js';
import type { PageAsset } from './lift-page.js';

/** The most one width of a frame may weigh, HTML and CSS together, in bytes: above it, images and fonts are left out. */
export const FRAME_BUDGET = 6 * 1024 * 1024;

/** What stands in for an image that is left out: a grey box that takes the size of the image's element. */
export const DROPPED_IMAGE =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' preserveAspectRatio='none'%3E%3Crect width='16' height='16' fill='%23d5dae1'/%3E%3C/svg%3E";

/** A width of the page as the lift took it, with its images and fonts as tokens (`__ngp_asset_<index>__`). */
export interface LiftedWidth {
    width: number;
    html: string;
    css: string;
    assets: PageAsset[];
}

/** A width of a frame as it is stored: the HTML and CSS with every image and font in them, and their size in bytes. */
export interface FrameWidth {
    width: number;
    html: string;
    css: string;
    bytes: number;
}

/** An image or font as the server fetched it. */
export interface FetchedAsset {
    body: Buffer;
    /** The `content-type` header. */
    contentType?: string;
}

/** Fetches an asset of the page, or `undefined` when it cannot be had. */
export type FetchAsset = (url: string) => Promise<FetchedAsset | undefined>;

/** Media types a font may be served with, besides `font/*`. */
const FONT_TYPES = [
    'application/font-woff',
    'application/font-woff2',
    'application/x-font-woff',
    'application/x-font-ttf',
    'application/x-font-otf',
    'application/vnd.ms-fontobject'
];

/** Media types that say nothing of what the file is: the extension of its path tells. */
const UNTYPED = ['', 'application/octet-stream', 'binary/octet-stream'];

/** How many assets are fetched at once. */
const PARALLEL = 6;

const TOKEN = /__ngp_asset_(\d+)__/g;
const CSS_URL_TOKEN = /url\(\s*(["']?)__ngp_asset_(\d+)__\1\s*\)/g;
/** A token in a `url()` of a `style` attribute, whose quotes the HTML holds as `&quot;`. */
const HTML_URL_TOKEN = /url\((?:&quot;|["'])?__ngp_asset_(\d+)__(?:&quot;|["'])?\)/g;

/**
 * Puts the images and fonts of the lifted widths into them as `data:` URLs, each fetched once with `fetchAsset`:
 * one larger than its {@link ASSET_LIMITS}, one that cannot be fetched or is no image or font (the login page a
 * server sends in its place, say) is left out. A width that weighs more than `budget` then loses its images and
 * fonts alike, the heaviest first, until it fits. A `url()` of an asset that is left out becomes `none` (a font face
 * without it is not used, and its text shows in the next font of its `font-family`), an image's `src` a grey box.
 *
 * `dropped` counts the images and fonts left out, each once, whatever the widths.
 */
export async function inlineFrameAssets(lifted: LiftedWidth[], fetchAsset: FetchAsset, budget = FRAME_BUDGET): Promise<{ widths: FrameWidth[]; dropped: DroppedAssets }> {
    const kinds = new Map<string, PageAsset['kind']>();

    for (const { assets } of lifted) for (const { url, kind } of assets) if (!kinds.has(url)) kinds.set(url, kind);

    const data = new Map<string, string>();
    const leftOut = { image: new Set<string>(), font: new Set<string>() };
    const queue = [...kinds];

    await Promise.all(
        Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
            for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
                const [url, kind] = next;
                const asset = await fetchAsset(url);
                const type = asset === undefined ? undefined : mediaTypeOf(asset, url);

                if (asset === undefined || type === undefined || asset.body.length > ASSET_LIMITS[kind]) leftOut[kind].add(url);
                else data.set(url, `data:${type};base64,${asset.body.toString('base64')}`);
            }
        })
    );

    const widths = lifted.map((width) => {
        const included = (index: number): string | undefined => data.get(width.assets[index]?.url ?? '');
        const excluded = new Set<number>();
        let result = substitute(width, (index) => (excluded.has(index) ? undefined : included(index)));

        if (result.bytes > budget) {
            // The heaviest images and fonts first: their data URL, as often as the width holds it.
            const heaviest = width.assets
                .map((asset, index) => ({ asset, index, weight: (included(index)?.length ?? 0) * occurrences(width, index) }))
                .filter(({ weight }) => weight > 0)
                .sort((a, b) => b.weight - a.weight);
            let bytes = result.bytes;

            for (const { asset, index, weight } of heaviest) {
                if (bytes <= budget) break;
                excluded.add(index);
                leftOut[asset.kind].add(asset.url);
                bytes -= weight;
            }
            result = substitute(width, (index) => (excluded.has(index) ? undefined : included(index)));
        }
        return { width: width.width, ...result };
    });

    return { widths, dropped: { images: leftOut.image.size, fonts: leftOut.font.size } };
}

/** Fetches the assets of a page with the browser context's cookies, as the page itself would. */
export function fetchWithContext(request: APIRequestContext): FetchAsset {
    return async (url) => {
        try {
            const response = await request.get(url, { timeout: 15_000, maxRedirects: 5 });

            try {
                return response.ok() ? { body: await response.body(), contentType: response.headers()['content-type'] } : undefined;
            } finally {
                await response.dispose();
            }
        } catch {
            return undefined;
        }
    };
}

/** The HTML and CSS with each token replaced by `data(index)`, or by what stands in for an asset that is left out. */
function substitute(width: LiftedWidth, data: (index: number) => string | undefined): { html: string; css: string; bytes: number } {
    const css = width.css.replace(CSS_URL_TOKEN, (_call, _quote, index: string) => {
        const url = data(Number(index));

        return url === undefined ? 'none' : `url("${url}")`;
    });
    const html = width.html
        .replace(HTML_URL_TOKEN, (_call, index: string) => {
            const url = data(Number(index));

            return url === undefined ? 'none' : `url(&quot;${url}&quot;)`;
        })
        .replace(TOKEN, (_token, index: string) => data(Number(index)) ?? DROPPED_IMAGE);

    return { html, css, bytes: Buffer.byteLength(html) + Buffer.byteLength(css) };
}

function occurrences(width: LiftedWidth, index: number): number {
    const token = `__ngp_asset_${index}__`;

    return width.html.split(token).length - 1 + width.css.split(token).length - 1;
}

/** The media type of a fetched asset: its `content-type` if that is an image or font, else its path's, if it has none. */
function mediaTypeOf(asset: FetchedAsset, url: string): string | undefined {
    const header = (asset.contentType ?? '').split(';')[0].trim().toLowerCase();

    if (header.startsWith('image/') || header.startsWith('font/') || FONT_TYPES.includes(header)) return header;
    if (!UNTYPED.includes(header)) return undefined;
    return assetMediaType(new URL(url).pathname)?.type;
}
