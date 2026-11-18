import { readFileSync, statSync } from 'node:fs';
import { extname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as sass from 'sass';
import type { AngularProject } from '../app/angular-project.js';
import { sassOptions } from './global-styles.js';
import { scssInCss } from './plain-css.js';

/** What the Angular compiler tells about a stylesheet it hands to `transformResource` (`ResourceHostContext`). */
export interface StyleResource {
    type: 'style';
    /** The stylesheet of a `styleUrl`, absolute; `null` for the `styles` of a component. */
    resourceFile: string | null;
    /** The file of the component, absolute. */
    containingFile: string;
}

/** The part of the compiler host that loads the templates and stylesheets of components (Angular's `ResourceHost`). */
export interface ResourceHost {
    readResource(fileName: string): string;
    getModifiedResourceFiles(): Set<string> | undefined;
    transformResource(data: string, context: StyleResource): Promise<{ content: string } | null>;
}

/**
 * Loads the templates and stylesheets of components, and compiles the stylesheets as the Angular CLI does for the app:
 * `.scss` and `.sass` files, and the inline `styles` when their language is `scss` or `sass`, with the Sass options of
 * the global styles (see `sassOptions`). Everything else stays as it is. The language of the inline styles is the app's
 * `inlineStyleLanguage`, and for a prototype (a file for which `isPrototype` is true) `prototypeStyleLanguage`.
 *
 * With `readResource`, Angular reads the resources ahead of the analysis, which it needs to transform them at all.
 * `getModifiedResourceFiles` names those that changed since they were read, so that the next compile analyses their
 * components again although the components' own files did not change.
 *
 * A stylesheet that does not compile becomes empty, and `report` gets the component's file and why, so that the compile
 * can tell the author. So do the plain CSS styles of a prototype that hold SCSS (see `scssInCss`), which the browser
 * would drop without a word, one report per line, with the line in the prototype's file when it holds the styles as
 * written.
 */
export function createResourceHost(
    project: Pick<AngularProject, 'root' | 'includePaths' | 'inlineStyleLanguage' | 'prototypeStyleLanguage'>,
    isPrototype: (containingFile: string) => boolean,
    report: (containingFile: string, message: string, line?: number) => void
): ResourceHost {
    const options = sassOptions(project);
    /** Each resource read, with its version when it was read. */
    const read = new Map<string, string | undefined>();

    return {
        readResource(fileName) {
            read.set(fileName, fileVersion(fileName));
            return readFileSync(fileName, 'utf-8');
        },
        getModifiedResourceFiles() {
            const modified = new Set([...read].filter(([fileName, version]) => fileVersion(fileName) !== version).map(([fileName]) => fileName));

            return modified.size > 0 ? modified : undefined;
        },
        async transformResource(data, { type, resourceFile, containingFile }) {
            if (type !== 'style') return null;

            const prototype = resourceFile === null && isPrototype(containingFile);
            const language = resourceFile !== null ? extname(resourceFile).slice(1) : prototype ? project.prototypeStyleLanguage : project.inlineStyleLanguage;
            const syntax = syntaxOf(language);

            // Less is not compiled for a prototype (see styleLanguageLine), so its styles are plain CSS too.
            if (prototype && (language === 'css' || language === 'less')) {
                const scss = scssInCss(data);
                const lines = linesInFile(containingFile, data);

                for (const { text, line } of scss) {
                    const where = lines === undefined ? ` (line ${line} of the styles)` : '';

                    report(containingFile, plainCssMessage(text, where), lines === undefined ? undefined : lines + line - 1);
                }
                return scss.length > 0 ? { content: '' } : null;
            }
            if (syntax === undefined) return null;

            const file = resourceFile ?? containingFile;

            try {
                return { content: (await sass.compileStringAsync(data, { ...options, syntax, url: pathToFileURL(file) })).css };
            } catch (error) {
                report(containingFile, failure(error, resourceFile === null ? undefined : relative(project.root, resourceFile), file, project.root));
                return { content: '' };
            }
        }
    };
}

/** The modification time and size of a file, which change with its content; `undefined` when there is none. */
export function fileVersion(file: string): string | undefined {
    const stats = statSync(file, { throwIfNoEntry: false });

    return stats === undefined ? undefined : `${stats.mtimeMs}:${stats.size}`;
}

/**
 * What to do about SCSS in the plain CSS styles of a prototype. A designer's prototype in such an app takes a token's
 * value: it is the code that moves into the app, whose inline styles are CSS.
 */
function plainCssMessage(scss: string, where: string): string {
    return (
        `The styles of this app are plain CSS, and \`${scss}\` is SCSS${where}: the browser would drop it. ` +
        'Write CSS: a token whose usage is var(--…), or the value of an SCSS token with the token in a comment (`16px /* tokens.$spacing */`).'
    );
}

/**
 * The line of the file at which `styles` begin, from 1, when the file holds them as they are (a template literal or a
 * string without escapes); `undefined` when it does not or cannot be read.
 */
function linesInFile(file: string, styles: string): number | undefined {
    let source: string;

    try {
        source = readFileSync(file, 'utf-8');
    } catch {
        return undefined;
    }

    const at = source.indexOf(styles);

    return at === -1 ? undefined : source.slice(0, at).split('\n').length;
}

function syntaxOf(language: string): 'scss' | 'indented' | undefined {
    return language === 'scss' ? 'scss' : language === 'sass' ? 'indented' : undefined;
}

/**
 * Why a stylesheet is left out: where it failed, the line of the stylesheet (of the inline styles, counted from their
 * start) or the partial it loaded and its line, and Sass's message without the excerpt it prints below it.
 */
function failure(error: unknown, stylesheet: string | undefined, file: string, root: string): string {
    let where = '';

    if (error instanceof sass.Exception) {
        const { url, start } = error.span;
        const partial = url?.protocol === 'file:' && fileURLToPath(url) !== file ? relative(root, fileURLToPath(url)) : undefined;

        where = ` (${partial === undefined ? '' : `${partial}, `}line ${start.line + 1}${partial === undefined && stylesheet === undefined ? ' of the styles' : ''})`;
    }

    const reason = error instanceof sass.Exception ? error.sassMessage : error instanceof Error ? error.message : String(error);

    return stylesheet === undefined
        ? `The styles of the component do not compile${where}, so they are left out: ${reason}`
        : `${stylesheet} does not compile${where}, so it is left out: ${reason}`;
}
