import { randomBytes } from 'node:crypto';
import { getUiCapability } from '@modelcontextprotocol/ext-apps/server';
import * as z from 'zod/v4';
import { describeNode, frameArea } from '../frame/frame-area.js';
import { createFrameStore } from '../frame/frame-store.js';
import type { PrototypeBundle, PrototypeView } from '../shared/view-protocol.js';
import { VIEW_URI } from '../view-html.js';
import { BundleStore } from './bundle-store.js';
import { createCompileSteps, type PrototypeToolsInput } from './compile-steps.js';
import { failure, type McpServer, type ToolResult } from './tool-result.js';

/** The title of a prototype that the model gave none. */
export const DEFAULT_TITLE = 'Prototype';

/** How many bundles the server keeps for views that ask for them, the last ones. */
export const KEPT_BUNDLES = 20;

/** Why `get_prototype_bundle` refuses a chat that shows no MCP Apps. */
const APPS_ONLY = 'The bundle of a prototype is only for its view, in a chat that displays MCP Apps.';

/** Why `get_prototype_bundle` refuses a prototype of another session, after "The prototype [id]". */
const EARLIER_RUN = 'belongs to an earlier run of the server, which keeps the bundles in memory only: render it again.';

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
export function registerPrototypeTools(server: McpServer, input: PrototypeToolsInput): void {
    const session = randomBytes(4).toString('hex');
    const versions = new Map<string, number>();
    const bundles = new BundleStore(KEPT_BUNDLES);
    const steps = createCompileSteps(input);
    let count = 0;

    server.registerTool(
        'render_prototype',
        {
            title: 'Render prototype',
            description:
                'Render a prototype of a screen live in the chat, compiled with the Angular compiler of the app and built from the real components of its libraries and of the app. ' +
                'Every call shows the designer a new version: check a version with preview_prototype first (see its description). ' +
                '`source` is one TypeScript file: a standalone component exported as default (`export default class …`), with `template` and `styles` written inline. ' +
                'Import a library component from the import path its catalog gives, an app component by its `importPath` as it is (one with `ngModules` through the first module listed); ' +
                'rebuild a `private` app component as a mock whose root element has `data-prism-mock="<ClassName>"`. Keep state local (signals, a form, setTimeout for a request), and put mocks of services for this prototype into `export const providers = [...]` in the same file. ' +
                "The file is compiled with the app's compiler options plus strictTemplates. When it does not compile, the result lists the errors with their lines: fix them and call again. " +
                'When it renders, the result lists hints (design tokens a hard value equals, findings of the template check, compiler warnings) and the mocks, as preview_prototype does. The designer sees the prototype and its code in the chat. ' +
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
            const ready = await steps.prepared('render_prototype');

            if (!ready.ok) return ready.failure;

            const { prepared } = ready;
            // Before the compile, which takes its time: a frame that is not there fails at once.
            const frame = frameName === undefined ? undefined : frameArea(createFrameStore(prepared.workDir.frames), frameName);

            if (frame?.ok === false) return failure(frame.error);

            const id = `p${(count += 1)}`;
            const compiled = await steps.compile(prepared, { id, source });

            if (!compiled.ok) return compiled.failure;

            const { prototype } = compiled;
            const name = title?.trim() || DEFAULT_TITLE;
            const version = (versions.get(name) ?? 0) + 1;
            const view: PrototypeView = {
                mode: 'prototype',
                id,
                session,
                title: name,
                version,
                source,
                hints: prototype.hints,
                mocks: prototype.mocks,
                layer: prototype.layer.version,
                ...(frame !== undefined && { frame: { name: frame.name, area: frame.area } })
            };

            versions.set(name, version);
            bundles.add(id, { js: prototype.js, layer: prototype.layer });

            const text = [
                `Rendered "${name}" v${version} in the chat (compiled in ${prototype.ms} ms).`,
                ...(frame === undefined ? [] : [`Shown in place of ${describeNode(frame.node)} of the frame ${frame.name}.`]),
                ...prototype.notes()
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

function kib(text: string): number {
    return Math.ceil(Buffer.byteLength(text) / 1024);
}
