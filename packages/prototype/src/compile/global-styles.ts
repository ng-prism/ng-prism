import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as sass from 'sass';
import { resolveStyleEntry } from '../app/angular-project.js';
import { type CssImport, cssImports, underConditions } from './css-imports.js';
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
 * A CSS `@import` (which Sass leaves as it is, for a `.css` file or a `url()`) is replaced by the stylesheet it names, as
 * the Angular CLI bundles it, so that the view, which loads nothing from an address, has it: see {@link inlineImports}.
 *
 * `loadedFiles` are the stylesheets it read: each of `files`, every partial that Sass loaded for them, every stylesheet
 * that an `@import` inlined, and the one in which a compile failed, so that a cache of the result can tell when one of
 * them changed.
 */
export async function compileGlobalStyles(files: string[], options: StyleOptions): Promise<{ css: string; warnings: string[]; loadedFiles: string[] }> {
    const parts: string[] = [];
    const warnings: string[] = [];
    const loadedFiles = new Set(files);
    const dropped: DroppedAssets = { images: 0, fonts: 0 };
    const context: InlineContext = { options, warnings, loadedFiles, dropped, importing: new Set() };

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

        parts.push(inlineStylesheet(css, file, context));
    }

    if (dropped.images + dropped.fonts > 0) warnings.push(droppedWarning(dropped));
    return { css: parts.join('\n'), warnings, loadedFiles: [...loadedFiles] };
}

/** What the inlining of the stylesheets shares: where it looks, and what it found and left out so far. */
interface InlineContext {
    options: StyleOptions;
    warnings: string[];
    loadedFiles: Set<string>;
    dropped: DroppedAssets;
    /** The stylesheets whose imports are being inlined, the one inlined last innermost: an import of one of them is a cycle. */
    importing: Set<string>;
}

/** The CSS of the stylesheet `file` with its images and fonts inline, then its `@import`s (see {@link inlineImports}). */
function inlineStylesheet(css: string, file: string, context: InlineContext): string {
    const inlined = inlineAssets(css, file, (url, from) => findAsset(url, from, context.options));

    context.dropped.images += inlined.dropped.images;
    context.dropped.fonts += inlined.dropped.fonts;
    context.importing.add(file);
    try {
        return inlineImports(inlined.css, file, context);
    } finally {
        context.importing.delete(file);
    }
}

/**
 * Replaces each `@import` of `css`, the CSS of the stylesheet `file`, by the stylesheet it names, inlined the same way
 * (its `url()`s found next to it, its own `@import`s replaced, its `@charset` dropped) and under the media query list,
 * `supports()` condition and `layer` of the import (see `underConditions`). The stylesheet is found as the Angular CLI
 * finds it (see {@link findImport}). An import of a remote address, or of one that is found nowhere or cannot be read,
 * is left out with a warning that names it; one of a stylesheet that is being inlined (a cycle) is left out, as the
 * browser does.
 */
function inlineImports(css: string, file: string, context: InlineContext): string {
    const imports = cssImports(css);
    let inlined = '';
    let after = 0;

    for (const rule of imports) {
        inlined += css.slice(after, rule.start) + importedCss(rule, file, context);
        after = rule.end;
    }
    return imports.length === 0 ? css : inlined + css.slice(after);
}

/** The CSS that `rule` of `file` imports, inlined, or `''` when it is left out. */
function importedCss(rule: CssImport, file: string, context: InlineContext): string {
    const { options, warnings, loadedFiles, importing } = context;
    const leftOut = (why: string): string => {
        warnings.push(`The @import of ${rule.url ?? rule.text} in ${shortPath(file, options.root)} is left out of the global styles of the prototypes: ${why}.`);
        return '';
    };

    if (rule.url === undefined) return leftOut('it names no stylesheet');
    if (REMOTE.test(rule.url)) return leftOut('the prototypes load nothing from an address. Add the stylesheet to the app and import it from there');

    const found = findImport(rule.url, file, options);

    if (found === undefined) {
        // When it is added later, the cache of the runtime has to see it.
        loadedFiles.add(resolve(dirname(file), withoutQuery(rule.url)));
        return leftOut('no such stylesheet is next to the file, in the include paths or in node_modules');
    }
    loadedFiles.add(found);
    if (importing.has(found)) return '';

    let css: string;

    try {
        css = readFileSync(found, 'utf-8');
    } catch (error) {
        return leftOut(`it cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    return underConditions(inlineStylesheet(withoutCharset(css), found, context), rule);
}

/** An address with a scheme (`https:`, `data:`), one without (`//host/…`) or one from the root of a server: no file of the app. */
const REMOTE = /^(?:[a-z][a-z\d+.-]*:|\/)/i;

/**
 * The stylesheet that an `@import` in `from` names, as the Angular CLI finds it: the file at that path next to `from`;
 * else, for a package (`@angular/material/prebuilt-themes/azure-blue.css`, with or without the `~` of older webpack
 * builds), its file in the nearest `node_modules`, or the one that the `exports` of the package map it to (see
 * `resolveStyleEntry`); else the file at that path in the include paths. `undefined` when there is none.
 */
function findImport(url: string, from: string, { includePaths }: StyleOptions): string | undefined {
    const path = withoutQuery(url.startsWith('~') ? url.slice(1) : url);

    return [resolveStyleEntry(path, dirname(from)), ...includePaths.map((dir) => resolve(dir, path))].find(isFile);
}

function withoutQuery(url: string): string {
    return url.replace(/[?#].*$/s, '');
}

/** CSS without the byte order mark and the `@charset` it starts with, which a stylesheet inlined into another may not have. */
function withoutCharset(css: string): string {
    return css.replace(/^\uFEFF?(?:@charset\s+(?:"[^"]*"|'[^']*')\s*;\s*)?/i, '');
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
