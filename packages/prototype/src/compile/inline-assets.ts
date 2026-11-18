import { readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';

/**
 * The largest image and font, in bytes, that the global styles of the prototypes carry inline. The view loads nothing
 * from the app, so an asset that is not inline is not there; a larger one would make every view that much heavier.
 */
export const ASSET_LIMITS = { image: 256 * 1024, font: 512 * 1024 };

type AssetKind = keyof typeof ASSET_LIMITS;

/** What `inlineAssets` left out, by kind. */
export interface DroppedAssets {
    images: number;
    fonts: number;
}

const COUNTED: Record<AssetKind, keyof DroppedAssets> = { image: 'images', font: 'fonts' };

/** The files this inlines, by extension, with their media type. */
const MEDIA_TYPES: Record<string, { kind: AssetKind; type: string }> = {
    '.png': { kind: 'image', type: 'image/png' },
    '.jpg': { kind: 'image', type: 'image/jpeg' },
    '.jpeg': { kind: 'image', type: 'image/jpeg' },
    '.gif': { kind: 'image', type: 'image/gif' },
    '.webp': { kind: 'image', type: 'image/webp' },
    '.avif': { kind: 'image', type: 'image/avif' },
    '.svg': { kind: 'image', type: 'image/svg+xml' },
    '.ico': { kind: 'image', type: 'image/x-icon' },
    '.woff2': { kind: 'font', type: 'font/woff2' },
    '.woff': { kind: 'font', type: 'font/woff' },
    '.ttf': { kind: 'font', type: 'font/ttf' },
    '.otf': { kind: 'font', type: 'font/otf' },
    '.eot': { kind: 'font', type: 'application/vnd.ms-fontobject' }
};

/** The kind and media type of an image or font this inlines, by the extension of its path; `undefined` for any other file. */
export function assetMediaType(path: string): { kind: AssetKind; type: string } | undefined {
    return MEDIA_TYPES[extname(path).toLowerCase()];
}

/** `url(…)` with the address in double quotes, single quotes or none. */
const URL_FUNCTION = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/g;

/** An address with a scheme (`https:`, `data:`), one from the root of a server or a fragment: nothing in the app's files. */
const NOT_A_FILE = /^(?:[a-z][a-z\d+.-]*:|\/|#)/i;

/**
 * Replaces each `url()` of a local image or font in `css` with a `data:` URL. `resolve` finds the file of an address
 * (without its query and fragment), given `from`, the stylesheet the CSS was compiled from. A file larger than its
 * {@link ASSET_LIMITS} is left out: its `url()` becomes `none`, which drops the declaration's image or font, and it is
 * counted. Remote and `data:` addresses, fragments, paths from the server root, other kinds of files and files that
 * `resolve` does not find stay as they are.
 */
export function inlineAssets(css: string, from: string, resolve: (url: string, from: string) => string | undefined): { css: string; dropped: DroppedAssets } {
    const dropped: DroppedAssets = { images: 0, fonts: 0 };

    const inlined = css.replace(URL_FUNCTION, (call, double?: string, single?: string, bare?: string) => {
        const url = double ?? single ?? bare ?? '';

        if (NOT_A_FILE.test(url)) return call;

        const path = url.replace(/[?#].*$/s, '');
        const media = assetMediaType(path);
        const file = media === undefined ? undefined : resolve(path, from);
        const size = file === undefined ? undefined : sizeOf(file);

        if (media === undefined || file === undefined || size === undefined) return call;
        if (size > ASSET_LIMITS[media.kind]) {
            dropped[COUNTED[media.kind]] += 1;
            return 'none';
        }
        return `url(data:${media.type};base64,${readFileSync(file).toString('base64')})`;
    });

    return { css: inlined, dropped };
}

function sizeOf(file: string): number | undefined {
    try {
        return statSync(file).size;
    } catch {
        return undefined;
    }
}
