import { readFileSync, statSync } from 'node:fs';
import { extname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as sass from 'sass';
import type { AngularProject } from '../app/angular-project.js';
import { sassOptions } from './global-styles.js';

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
 * `.scss` and `.sass` files, and the inline `styles` when the app's `inlineStyleLanguage` is `scss` or `sass`, with the
 * Sass options of the global styles (see `sassOptions`). Everything else stays as it is.
 *
 * With `readResource`, Angular reads the resources ahead of the analysis, which it needs to transform them at all.
 * `getModifiedResourceFiles` names those that changed since they were read, so that the next compile analyses their
 * components again although the components' own files did not change.
 *
 * A stylesheet that does not compile becomes empty, and `report` gets the component's file and why, so that the compile
 * can tell the author.
 */
export function createResourceHost(
    project: Pick<AngularProject, 'root' | 'includePaths' | 'inlineStyleLanguage'>,
    report: (containingFile: string, message: string) => void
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
            const syntax = type === 'style' ? syntaxOf(resourceFile === null ? project.inlineStyleLanguage : extname(resourceFile).slice(1)) : undefined;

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
