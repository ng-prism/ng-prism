import { basename, relative } from 'node:path';
import type { AppCatalog, AppCatalogComponent, AppCatalogPipe } from '@ng-prism/core/app-scan';
import type { Diagnostic } from 'typescript';

type TypeScript = typeof import('typescript');

/** An error or a warning of the compiler, as the model reads it. */
export interface CompilerMessage {
    message: string;
    /** The line in the prototype's file, from 1. Not set for a message about another file or none. */
    line?: number;
    /** `TS2322` for TypeScript, `NG8001` for Angular. */
    code?: string;
}

/** Where the messages of a compile come from. */
export interface MessageContext {
    ts: TypeScript;
    /** The prototype's file, absolute. */
    prototypeFile: string;
    /** `ng-prism.prototype.ts`, absolute, when the app has one. */
    configFile?: string;
    /** The app's catalog, which explains an app component that a prototype cannot use; not there while it is scanned. */
    catalog: AppCatalog | undefined;
}

/** Angular reports its codes as negative numbers: `-99` before the number of `NG8001`. */
const ANGULAR_CODE = /^-99(\d+)$/;

/** Angular's message for an element that no component or schema of the template knows (NG8001). */
const UNKNOWN_ELEMENT = /^'([^']+)' is not a known element/;

/** Angular's message for a class of `imports` that is not standalone (NG2011). */
const NOT_STANDALONE = /^The (?:component|directive|pipe) '([^']+)' appears in 'imports', but is not standalone/;

/**
 * The errors and warnings of `diagnostics` that the prototype's author can act on: those of the prototype's file, of
 * `ng-prism.prototype.ts` and those that belong to no file, such as an option of the tsconfig. Any other file of the app
 * is left out: the app builds it with its own options, so what a check with `strictTemplates` finds there is no
 * fault of the prototype's. Suggestions and messages are left out too.
 *
 * A message of the prototype carries its line; one of `ng-prism.prototype.ts` names the file and the line in its text,
 * so that the line is not taken for one of the prototype. An unknown element that is a component of the app, and a
 * class of the app in `imports` that is not standalone, get what to do about it (see {@link explainUnknownElement} and
 * {@link explainNotStandalone}).
 */
export function compilerMessages(diagnostics: readonly Diagnostic[], context: MessageContext): { errors: CompilerMessage[]; warnings: CompilerMessage[] } {
    const { ts } = context;
    const errors: CompilerMessage[] = [];
    const warnings: CompilerMessage[] = [];

    for (const diagnostic of diagnostics) {
        const into = diagnostic.category === ts.DiagnosticCategory.Error ? errors : diagnostic.category === ts.DiagnosticCategory.Warning ? warnings : undefined;
        const message = into === undefined ? undefined : toMessage(diagnostic, context);

        if (message !== undefined) into?.push(message);
    }
    return { errors, warnings };
}

/**
 * A stylesheet of a component that does not compile (see `createResourceHost`): the component's file, and why; `line`
 * is the line in that file when it is known.
 */
export interface StyleProblem {
    file: string;
    message: string;
    line?: number;
}

/**
 * The stylesheets that did not compile: an error for a component of the prototype or of `ng-prism.prototype.ts`, and,
 * since the app builds its own stylesheets with its own setup, a warning for one of another file of the app, which
 * names that file (relative to `root`): the component shows without its styles.
 */
export function styleMessages(
    problems: readonly StyleProblem[],
    { prototypeFile, configFile }: Pick<MessageContext, 'prototypeFile' | 'configFile'>,
    root: string
): { errors: CompilerMessage[]; warnings: CompilerMessage[] } {
    const own = (file: string): boolean => samePath(file, prototypeFile) || (configFile !== undefined && samePath(file, configFile));

    return {
        // A line counts in the prototype only: one of ng-prism.prototype.ts would be taken for one of the prototype.
        errors: problems
            .filter(({ file }) => own(file))
            .map(({ file, message, line }) => ({ message, ...(line !== undefined && samePath(file, prototypeFile) && { line }) })),
        warnings: problems.filter(({ file }) => !own(file)).map(({ file, message }) => ({ message: `${relative(root, file)}: ${message}` }))
    };
}

function toMessage(diagnostic: Diagnostic, { ts, prototypeFile, configFile, catalog }: MessageContext): CompilerMessage | undefined {
    const code = codeOf(diagnostic.code);
    const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    const explanation = code === 'NG8001' ? explainUnknownElement(text, catalog) : code === 'NG2011' ? explainNotStandalone(text, catalog) : undefined;
    const message = explanation === undefined ? text : `${text}\n${explanation}`;
    const { file, start } = diagnostic;

    if (file === undefined) return { message, code };

    const line = start === undefined ? undefined : file.getLineAndCharacterOfPosition(start).line + 1;

    if (samePath(file.fileName, prototypeFile)) return { message, ...(line !== undefined && { line }), code };
    if (configFile !== undefined && samePath(file.fileName, configFile)) {
        return { message: `${basename(configFile)}${line === undefined ? '' : `, line ${line}`}: ${message}`, code };
    }
    return undefined;
}

/** `TS2322`, or `NG8001` for the negative codes of Angular. */
function codeOf(code: number): string {
    const angular = ANGULAR_CODE.exec(String(code));

    return angular === null ? `TS${code}` : `NG${angular[1]}`;
}

/**
 * What to do about an element that the compiler does not know (`message` is Angular's NG8001), when a component of the
 * app has it as its selector: a component that its NgModule declares and no module exports cannot be imported by a
 * prototype and has to be rebuilt as a mock; one that a module exports is imported through the first module the catalog
 * names, a standalone one by its own import path. `undefined` for any other message, an element that is no component of
 * the app, and while there is no catalog.
 */
export function explainUnknownElement(message: string, catalog: AppCatalog | undefined): string | undefined {
    const tag = UNKNOWN_ELEMENT.exec(message)?.[1];

    if (tag === undefined || catalog === undefined) return undefined;

    const explanations = catalog.components.filter((component) => selectsElement(component.selector, tag)).map(explain);

    return explanations.length === 0 ? undefined : explanations.join('\n');
}

function explain({ className, importPath, ngModules, private: hidden }: AppCatalogComponent): string {
    if (hidden !== undefined) return privateClass(className, hidden);

    const module = ngModules?.[0];

    return module === undefined ? `Import ${className} from '${importPath}'.` : `Import ${module.className} from '${module.importPath}'.`;
}

/**
 * What to do about a class of the prototype's `imports` that is not standalone (`message` is Angular's NG2011), when it
 * is a component, directive or pipe of the app: import the first module the catalog names in its place, or, when no
 * module exports it, rebuild it as a mock. `undefined` for any other message, a class that is no class of the app, and
 * while there is no catalog.
 */
export function explainNotStandalone(message: string, catalog: AppCatalog | undefined): string | undefined {
    const className = NOT_STANDALONE.exec(message)?.[1];

    if (className === undefined || catalog === undefined) return undefined;

    const classes: (AppCatalogComponent | AppCatalogPipe)[] = [...catalog.components, ...(catalog.pipes ?? [])];
    const explanations = classes
        .filter((entry) => entry.className === className)
        .map(({ ngModules, private: hidden }) => {
            if (hidden !== undefined) return privateClass(className, hidden);

            const module = ngModules?.[0];

            return module === undefined
                ? undefined
                : `${className} is declared in an NgModule: import ${module.className} from '${module.importPath}' instead, and remove ${className} from imports.`;
        })
        .filter((explanation): explanation is string => explanation !== undefined);

    return explanations.length === 0 ? undefined : [...new Set(explanations)].join('\n');
}

function privateClass(className: string, hidden: NonNullable<AppCatalogComponent['private']>): string {
    return (
        `${className} is declared in ${hidden.declaredIn} (${hidden.file}) and no module exports it, so a prototype cannot import it:` +
        ` rebuild it as a mock whose root element has data-prism-mock="${className}".`
    );
}

/** Whether one of the selectors of a component, such as `app-card, [appCard]` or `app-card:not(.flat)`, names the element `tag`. */
function selectsElement(selector: string, tag: string): boolean {
    return selector.split(',').some((part) => /^\s*([a-zA-Z][\w-]*)/.exec(part)?.[1].toLowerCase() === tag.toLowerCase());
}

function samePath(a: string, b: string): boolean {
    return a.replace(/\\/g, '/') === b.replace(/\\/g, '/');
}
