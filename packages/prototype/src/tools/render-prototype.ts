import { randomBytes } from 'node:crypto';
import { getUiCapability } from '@modelcontextprotocol/ext-apps/server';
import type { DiscoveredCatalog } from '@ng-prism/mcp';
import * as z from 'zod/v4';
import { PrototypeSetupError } from '../app/angular-project.js';
import type { CompileResult, CompilerMessage } from '../compile/prototype-compiler.js';
import { describeNode, frameArea } from '../frame/frame-area.js';
import { createFrameStore } from '../frame/frame-store.js';
import { collectHints } from '../hints/collect-hints.js';
import { findMocks } from '../hints/mocks.js';
import { readPrototypeParts } from '../hints/prototype-parts.js';
import { movedStyles } from '../instructions.js';
import { type Prepared, setupFailure } from '../prepare.js';
import type { Hint, PrototypeBundle, PrototypeView } from '../shared/view-protocol.js';
import { VIEW_URI } from '../view-html.js';
import { BundleStore } from './bundle-store.js';
import { failure, type McpServer, messageOf, type ToolResult } from './tool-result.js';

/** The title of a prototype that the model gave none. */
export const DEFAULT_TITLE = 'Prototype';

/** How many bundles the server keeps for views that ask for them, the last ones. */
export const KEPT_BUNDLES = 20;

/** How many warnings about the setup the first result lists at most. */
const MAX_SETUP_WARNINGS = 10;

/** Why `get_prototype_bundle` refuses a chat that shows no MCP Apps. */
const APPS_ONLY = 'The bundle of a prototype is only for its view, in a chat that displays MCP Apps.';

/** Why `get_prototype_bundle` refuses a prototype of another session, after "The prototype [id]". */
const EARLIER_RUN = 'belongs to an earlier run of the server, which keeps the bundles in memory only: render it again.';

export interface PrototypeToolsInput {
    /** The prepared app (see `preparing`), which every compile waits for; after a failed attempt, a call starts the next one. */
    ready: () => Promise<Prepared>;
    /** The catalogs that the hints compare a prototype with: the app's and those of the libraries, as the catalog tools see them. */
    catalogs: () => DiscoveredCatalog[];
}

/**
 * Registers `render_prototype`, the tool of the MCP App that compiles a prototype and shows it in the view, and
 * `get_prototype_bundle`, which only the view calls (`visibility: ['app']`) for the code of what it shows, and which
 * answers only a chat that shows MCP Apps. The code stays out of everything the model sees: a bundle with its app layer
 * can be megabytes.
 *
 * Within one run of the server, the prototypes are `p1`, `p2`, … and the versions count per title. The bundles of the
 * last {@link KEPT_BUNDLES} prototypes stay in memory.
 *
 * A prototype with a `frame` names the frame and its area in its view (see `frameArea`); the view gets the page with
 * `get_frame` (frame-tools.ts).
 */
export function registerPrototypeTools(server: McpServer, { ready, catalogs }: PrototypeToolsInput): void {
    const session = randomBytes(4).toString('hex');
    const versions = new Map<string, number>();
    const bundles = new BundleStore(KEPT_BUNDLES);
    let count = 0;
    let setupWarnings: string[] | undefined;
    let movedStylesSaid = false;

    /** The warnings about the setup, for the first result of a compile only: the model need not read them twice. */
    function warningsOnce(prepared: Prepared): string[] {
        if (setupWarnings !== undefined) return [];
        setupWarnings = prepared.warnings;
        return setupWarnings;
    }

    /**
     * Where the styles go when the code moves into the app, for the first prototype with styles: said when the prototype
     * writes them in SCSS or Sass while the inline styles of the app's components are plain CSS (see
     * `AngularProject.prototypeStyleLanguage`).
     */
    function movedStylesOnce({ project }: Prepared, styles: string[]): string[] {
        const { inlineStyleLanguage, prototypeStyleLanguage } = project;

        if (movedStylesSaid || styles.length === 0 || prototypeStyleLanguage === inlineStyleLanguage) return [];
        if (prototypeStyleLanguage !== 'scss' && prototypeStyleLanguage !== 'sass') return [];
        movedStylesSaid = true;
        return [`The styles are ${prototypeStyleLanguage === 'scss' ? 'SCSS' : 'Sass'}, like this app's component stylesheets. ${movedStyles(prototypeStyleLanguage)}`];
    }

    server.registerTool(
        'render_prototype',
        {
            title: 'Render prototype',
            description:
                'Render a prototype of a screen live in the chat, compiled with the Angular compiler of the app and built from the real components of its libraries and of the app. ' +
                '`source` is one TypeScript file: a standalone component exported as default (`export default class …`), with `template` and `styles` written inline. ' +
                'Import a library component from the import path its catalog gives, an app component by its `importPath` as it is (one with `ngModules` through the first module listed); ' +
                'rebuild a `private` app component as a mock whose root element has `data-prism-mock="<ClassName>"`. Keep state local (signals, a form, setTimeout for a request), and put mocks of services for this prototype into `export const providers = [...]` in the same file. ' +
                "The file is compiled with the app's compiler options plus strictTemplates. When it does not compile, the result lists the errors with their lines: fix them and call again. " +
                'When it renders, the result lists hints (design tokens a hard value equals, findings of the template check, compiler warnings) and the mocks: apply what fits. The designer sees the prototype and its code in the chat. ' +
                'Give a new version of the same screen the same title. With `frame`, the prototype is shown inside a page of the app that the designer took (see open_frame_browser and list_frames).',
            inputSchema: z.object({
                title: z.string().optional().describe(`A short name of the screen, shown above it. Versions count per title. Default "${DEFAULT_TITLE}".`),
                source: z.string().describe('The TypeScript file of the prototype: a standalone component as its default export.'),
                frame: z
                    .string()
                    .optional()
                    .describe(
                        'The name of a frame, as list_frames gives it: the prototype is shown in that page, in place of the area chosen for it (select_frame_area), else the suggested one.'
                    )
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
            _meta: { ui: { resourceUri: VIEW_URI }, 'ui/resourceUri': VIEW_URI }
        },
        async ({ title, source, frame: frameName }): Promise<ToolResult> => {
            let prepared: Prepared;

            try {
                prepared = await ready();
            } catch (error) {
                return failure(`${setupFailure(error)}\nOnce this is fixed, call render_prototype again: the next call prepares the app again, without a restart.`);
            }

            // Before the compile, which takes its time: a frame that is not there fails at once.
            const frame = frameName === undefined ? undefined : frameArea(createFrameStore(prepared.workDir.frames), frameName);

            if (frame?.ok === false) return failure(frame.error);

            const id = `p${(count += 1)}`;
            let result: CompileResult;

            try {
                result = await prepared.compiler.compile({ id, source });
            } catch (error) {
                return failure(error instanceof PrototypeSetupError ? error.message : `The prototype could not be compiled: ${messageOf(error)}`);
            }

            if (!result.ok) {
                return failure(
                    [`The prototype does not compile (${result.ms} ms):`, ...result.errors.map(messageLine), ...warningLines(warningsOnce(prepared))].join('\n')
                );
            }

            const name = title?.trim() || DEFAULT_TITLE;
            const parts = readPrototypeParts(source, prepared.toolchain.ts);
            const version = (versions.get(name) ?? 0) + 1;
            const view: PrototypeView = {
                mode: 'prototype',
                id,
                session,
                title: name,
                version,
                source,
                hints: collectHints({ parts, catalogs: catalogs(), compilerWarnings: result.warnings, styleLanguage: prepared.project.prototypeStyleLanguage }),
                mocks: parts.template === undefined ? [] : findMocks(parts.template),
                layer: result.layer.version,
                ...(frame !== undefined && { frame: { name: frame.name, area: frame.area } })
            };

            versions.set(name, version);
            bundles.add(id, { js: result.js, layer: result.layer });

            const text = [
                `Rendered "${name}" v${version} in the chat (compiled in ${result.ms} ms).`,
                ...(frame === undefined ? [] : [`Shown in place of ${describeNode(frame.node)} of the frame ${frame.name}.`]),
                ...(view.hints.length > 0 ? ['Hints:', ...view.hints.map(hintLine)] : []),
                ...(parts.template === undefined
                    ? [
                          'The template was not checked against the catalogs and its mocks are not listed: the file does not write it out as one string (it is a templateUrl, a constant or put together).'
                      ]
                    : []),
                ...(view.mocks.length > 0 ? [`Mocks: ${view.mocks.join(', ')}.`] : []),
                ...movedStylesOnce(prepared, parts.styles),
                ...warningLines(warningsOnce(prepared))
            ];

            return { content: [{ type: 'text', text: text.join('\n') }], structuredContent: { ...view } };
        }
    );

    server.registerTool(
        'get_prototype_bundle',
        {
            title: 'Get prototype bundle',
            description: 'For the view of the prototypes only: the compiled bundle of a prototype that render_prototype rendered, and the app layer it needs.',
            inputSchema: z.object({
                id: z.string().describe('The id of the prototype, from the structured content of render_prototype.'),
                // Required: ids start at p1 in every run, and a view without the session (one of an earlier run, shown
                // again after a restart) would get another prototype. Missing, it is refused with the same answer.
                session: z
                    .string({ error: `The prototype ${EARLIER_RUN}` })
                    .describe('The session of the prototype, from the same structured content: a prototype of an earlier run of the server is refused.')
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
            _meta: { ui: { resourceUri: VIEW_URI, visibility: ['app'] } }
        },
        ({ id, session: asked }): ToolResult => {
            // `visibility: ['app']` keeps the tool from the model only in a chat that shows MCP Apps, which says so when
            // it connects (as get_frame checks it): elsewhere the model could ask for megabytes of code.
            if (getUiCapability(server.server.getClientCapabilities()) === undefined) return failure(APPS_ONLY);
            if (asked !== session) return failure(`The prototype ${id} ${EARLIER_RUN}`);

            const bundle = bundles.get(id);

            if (bundle === undefined) {
                return failure(`There is no bundle of ${id}: the server keeps those of the last ${KEPT_BUNDLES} prototypes of this run. Render it again.`);
            }

            const answer: PrototypeBundle = { id, js: bundle.js, layer: { version: bundle.layer.version, js: bundle.layer.js } };

            return {
                content: [{ type: 'text', text: `The bundle of ${id} (${kib(bundle.js)} KiB) and the app layer ${bundle.layer.version} (${kib(bundle.layer.js)} KiB).` }],
                structuredContent: { ...answer }
            };
        }
    );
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

function kib(text: string): number {
    return Math.ceil(Buffer.byteLength(text) / 1024);
}
