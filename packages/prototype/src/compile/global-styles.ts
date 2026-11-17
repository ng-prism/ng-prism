import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as sass from 'sass';
import { ASSET_LIMITS, type DroppedAssets, inlineAssets } from './inline-assets.js';

/** Where the stylesheets of the app find what they load. */
export interface StyleOptions {
    /** The app root, whose `node_modules` is searched. */
    root: string;
    /** `stylePreprocessorOptions.includePaths` of the build target, absolute. */
    includePaths: string[];
}

/**
 * The Sass options that resolve loads as the Angular CLI does for the app: relative to the file, then the include paths
 * and `node_modules`, `pkg:` URLs through the app's packages, and the `~` of older webpack builds stripped. Sass's own
 * warnings (deprecations in libraries) are not passed on: nobody who sees the prototype can act on them.
 */
export function sassOptions({ root, includePaths }: StyleOptions): sass.Options<'async'> {
    const nodeModules = join(root, 'node_modules');

    return {
        loadPaths: [...includePaths, nodeModules],
        importers: [new sass.NodePackageImporter(root), tildeImporter(nodeModules)],
        logger: sass.Logger.silent
    };
}

/**
 * Compiles the global stylesheets of the prototypes, in order, into one CSS: SCSS and Sass through Sass, plain CSS as
 * it is written, and images and fonts inline (see {@link inlineAssets}). A `url()` is looked up next to its stylesheet,
 * then in the include paths, then in `node_modules`. A stylesheet that is missing or does not compile is left out with
 * a warning, and so is every asset above {@link ASSET_LIMITS}, counted in one warning.
 *
 * `loadedFiles` are the stylesheets it read: each of `files`, every partial that Sass loaded for them, and the one in
 * which a compile failed, so that a cache of the result can tell when one of them changed.
 */
export async function compileGlobalStyles(files: string[], options: StyleOptions): Promise<{ css: string; warnings: string[]; loadedFiles: string[] }> {
    const parts: string[] = [];
    const warnings: string[] = [];
    const loadedFiles = new Set(files);
    const dropped: DroppedAssets = { images: 0, fonts: 0 };

    for (const file of files) {
        let css: string;

        try {
            if (extname(file) === '.css') {
                css = readFileSync(file, 'utf-8');
            } else {
                const result = await sass.compileAsync(file, sassOptions(options));

                css = result.css;
                for (const url of result.loadedUrls) if (url.protocol === 'file:') loadedFiles.add(fileURLToPath(url));
            }
        } catch (error) {
            const where = error instanceof sass.Exception ? error.span.url : undefined;

            if (where?.protocol === 'file:') loadedFiles.add(fileURLToPath(where));
            warnings.push(`${shortPath(file, options.root)} is left out of the global styles of the prototypes: it ${failure(error)}.`);
            continue;
        }

        const inlined = inlineAssets(css, file, (url, from) => findAsset(url, from, options));

        parts.push(inlined.css);
        dropped.images += inlined.dropped.images;
        dropped.fonts += inlined.dropped.fonts;
    }

    if (dropped.images + dropped.fonts > 0) warnings.push(droppedWarning(dropped));
    return { css: parts.join('\n'), warnings, loadedFiles: [...loadedFiles] };
}

/** The file of a `url()` in `from`: next to it, then in the include paths, then in `node_modules`. */
function findAsset(url: string, from: string, { root, includePaths }: StyleOptions): string | undefined {
    const path = url.startsWith('~') ? url.slice(1) : url;

    return [dirname(from), ...includePaths, join(root, 'node_modules')].map((dir) => resolve(dir, path)).find(isFile);
}

/** Loads `~package/file` from `node_modules`, as webpack builds of the Angular CLI did. */
function tildeImporter(nodeModules: string): sass.FileImporter<'async'> {
    return {
        findFileUrl: (url) => (url.startsWith('~') ? pathToFileURL(join(nodeModules, url.slice(1))) : null)
    };
}

function droppedWarning({ images, fonts }: DroppedAssets): string {
    const counted = [plural(images, 'image'), plural(fonts, 'font')].filter((part) => part !== '');
    const one = images + fonts === 1;

    return (
        `${counted.join(' and ')} of the global styles ${one ? 'is' : 'are'} left out of the prototypes, as ${one ? 'it is' : 'they are'} larger than the view takes inline` +
        ` (${ASSET_LIMITS.image / 1024} KiB for an image, ${ASSET_LIMITS.font / 1024} KiB for a font).`
    );
}

function plural(count: number, noun: string): string {
    return count === 0 ? '' : `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Why a stylesheet is left out: Sass's message without the excerpt of the file it prints below it, or why it cannot be read. */
function failure(error: unknown): string {
    if (error instanceof sass.Exception) return `does not compile: ${error.sassMessage} (line ${error.span.start.line + 1})`;
    return `cannot be read: ${error instanceof Error ? error.message : String(error)}`;
}

/** The path relative to the app root when it is inside it. */
function shortPath(file: string, root: string): string {
    const path = relative(root, file);

    return path.startsWith('..') || isAbsolute(path) ? file : path;
}

function isFile(path: string): boolean {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}
