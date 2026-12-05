import type { DiscoveredCatalog } from '@ng-prism/mcp';
import { PrototypeSetupError } from '../app/angular-project.js';
import type { AppLayer, CompileResult, CompilerMessage } from '../compile/prototype-compiler.js';
import { collectHints } from '../hints/collect-hints.js';
import { findMocks } from '../hints/mocks.js';
import { readPrototypeParts } from '../hints/prototype-parts.js';
import { movedStyles } from '../instructions.js';
import { type Prepared, setupFailure } from '../prepare.js';
import type { Hint } from '../shared/view-protocol.js';
import { failure, messageOf, type ToolResult } from './tool-result.js';

/** How many warnings about the setup the first result lists at most. */
const MAX_SETUP_WARNINGS = 10;

export interface PrototypeToolsInput {
    /** The prepared app (see `preparing`), which every compile waits for; after a failed attempt, a call starts the next one. */
    ready: () => Promise<Prepared>;
    /** The catalogs that the hints compare a prototype with: the app's and those of the libraries, as the catalog tools see them. */
    catalogs: () => DiscoveredCatalog[];
    /** What the results say once, shared by the tools that are given the same (see `createSaidOnce`); by default one of the tool's own. */
    saidOnce?: SaidOnce;
}

/**
 * What the results of the prototype tools say once: the warnings about the setup and where the styles go. Tools given
 * the same one say these once between them, so that `render_prototype` does not repeat what a preview before it said.
 */
export interface SaidOnce {
    /** The warnings about the setup, for the first result of a compile only: the model need not read them twice. */
    setupWarnings(prepared: Prepared): string[];
    /**
     * Where the styles go when the code moves into the app, for the first prototype with styles: said when the prototype
     * writes them in SCSS or Sass while the inline styles of the app's components are plain CSS (see
     * `AngularProject.prototypeStyleLanguage`).
     */
    movedStylesNote(prepared: Prepared, styles: string[]): string[];
}

/** A prototype that compiled, and what the model reads about it. */
export interface CompiledPrototype {
    /** The bundle. */
    js: string;
    /** The app layer the bundle was built against. */
    layer: AppLayer;
    /** How long the compile took. */
    ms: number;
    hints: Hint[];
    /** The classes the template's mocks name (`data-prism-mock`). */
    mocks: string[];
    /**
     * The lines a result says after its own: the hints, that the template was not checked (when the file does not write it
     * out), the mocks, and what is said once, where the styles go and the warnings about the setup. Those count as said
     * once the lines are taken, so a tool takes them for the result it answers with only.
     */
    notes(): string[];
}

/** The outcome of a step: what it gives, or the error result for the model. */
export type Step<T> = ({ ok: true } & T) | { ok: false; failure: ToolResult };

/** The steps of a tool that compiles a prototype (see `createCompileSteps`). */
export interface CompileSteps {
    /** The prepared app, or what keeps it from being prepared, and that `tool` is to be called again once that is fixed. */
    prepared(tool: string): Promise<Step<{ prepared: Prepared }>>;
    /** Compiles `source` under `id`, and reads its hints and mocks; the compile errors are the failure. */
    compile(prepared: Prepared, request: { id: string; source: string }): Promise<Step<{ prototype: CompiledPrototype }>>;
}

/** A {@link SaidOnce} that has said nothing yet. */
export function createSaidOnce(): SaidOnce {
    let setupWarnings: string[] | undefined;
    let movedStylesSaid = false;

    return {
        setupWarnings(prepared) {
            if (setupWarnings !== undefined) return [];
            setupWarnings = prepared.warnings;
            return setupWarnings;
        },
        movedStylesNote({ project }, styles) {
            const { inlineStyleLanguage, prototypeStyleLanguage } = project;

            if (movedStylesSaid || styles.length === 0 || prototypeStyleLanguage === inlineStyleLanguage) return [];
            if (prototypeStyleLanguage !== 'scss' && prototypeStyleLanguage !== 'sass') return [];
            movedStylesSaid = true;
            return [
                `The styles are ${prototypeStyleLanguage === 'scss' ? 'SCSS' : 'Sass'}, like this app's component stylesheets. ${movedStyles(prototypeStyleLanguage)}`
            ];
        }
    };
}

/**
 * What `render_prototype` and `preview_prototype` share: waiting for the prepared app, the compile with its errors, and
 * the hints and mocks of a prototype that compiled. The warnings about the setup and where the styles go are said once
 * in the results of the tools that share `saidOnce` (server.ts gives both the same), else once in those of each.
 */
export function createCompileSteps({ ready, catalogs, saidOnce = createSaidOnce() }: PrototypeToolsInput): CompileSteps {
    return {
        async prepared(tool) {
            try {
                return { ok: true, prepared: await ready() };
            } catch (error) {
                return {
                    ok: false,
                    failure: failure(`${setupFailure(error)}\nOnce this is fixed, call ${tool} again: the next call prepares the app again, without a restart.`)
                };
            }
        },
        async compile(prepared, { id, source }) {
            let result: CompileResult;

            try {
                result = await prepared.compiler.compile({ id, source });
            } catch (error) {
                return { ok: false, failure: failure(error instanceof PrototypeSetupError ? error.message : `The prototype could not be compiled: ${messageOf(error)}`) };
            }

            if (!result.ok) {
                const lines = [`The prototype does not compile (${result.ms} ms):`, ...result.errors.map(messageLine), ...warningLines(saidOnce.setupWarnings(prepared))];

                return { ok: false, failure: failure(lines.join('\n')) };
            }

            const parts = readPrototypeParts(source, prepared.toolchain.ts);
            const hints = collectHints({ parts, catalogs: catalogs(), compilerWarnings: result.warnings, styleLanguage: prepared.project.prototypeStyleLanguage });
            const mocks = parts.template === undefined ? [] : findMocks(parts.template);

            return {
                ok: true,
                prototype: {
                    js: result.js,
                    layer: result.layer,
                    ms: result.ms,
                    hints,
                    mocks,
                    notes: () => [
                        ...(hints.length > 0 ? ['Hints:', ...hints.map(hintLine)] : []),
                        ...(parts.template === undefined
                            ? [
                                  'The template was not checked against the catalogs and its mocks are not listed: the file does not write it out as one string (it is a templateUrl, a constant or put together).'
                              ]
                            : []),
                        ...(mocks.length > 0 ? [`Mocks: ${mocks.join(', ')}.`] : []),
                        ...saidOnce.movedStylesNote(prepared, parts.styles),
                        ...warningLines(saidOnce.setupWarnings(prepared))
                    ]
                }
            };
        }
    };
}

function messageLine({ message, line }: CompilerMessage): string {
    return `- ${line === undefined ? '' : `line ${line}: `}${message}`;
}

function hintLine({ message, line }: Hint): string {
    return `- ${line === undefined ? '' : `line ${line}: `}${message}`;
}

function warningLines(warnings: string[]): string[] {
    if (warnings.length === 0) return [];

    const more = warnings.length - MAX_SETUP_WARNINGS;

    return [
        'Warnings about the setup of the app (said once):',
        ...warnings.slice(0, MAX_SETUP_WARNINGS).map((warning) => `- ${warning}`),
        ...(more > 0 ? [`- and ${more} more.`] : [])
    ];
}
