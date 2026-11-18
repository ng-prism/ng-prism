import type { createServer } from '@ng-prism/mcp';
import type { BrowserContext } from 'playwright-core';
import * as z from 'zod/v4';
import { createFrameBrowser, type FrameBrowser } from '../frame/browser.js';
import { createFrameStore, type FrameStore } from '../frame/frame-store.js';
import { maskUrl } from '../frame/mask-url.js';
import { findArea, suggestArea } from '../frame/suggest-area.js';
import { type Prepared, setupFailure } from '../prepare.js';
import type { FrameNode, FrameStructure } from '../shared/frame-structure.js';
import type { FrameContent, FrameView } from '../shared/view-protocol.js';
import { VIEW_URI } from '../view-html.js';

type McpServer = ReturnType<typeof createServer>;

/** A frame as the store reads it, with its HTML: never for the model as it is. */
type StoredFrame = NonNullable<ReturnType<FrameStore['read']>>;

/** What the frame tools need of the prepared app. */
type PreparedApp = Pick<Prepared, 'config' | 'workDir'>;

export interface FrameToolsInput {
    /**
     * The prepared app (see `preparing`): its config, for `frame`, and its work folder, which holds the frames and the
     * profile of the browser. After a failed attempt, a call starts the next one.
     */
    ready: () => Promise<PreparedApp>;
    /** Opens Chrome with the profile; the default is `launchChrome` (see `createFrameBrowser`). */
    launch?: (profileDir: string) => Promise<BrowserContext>;
}

interface ToolResult {
    [key: string]: unknown;
    content: [{ type: 'text'; text: string }];
    structuredContent?: Record<string, unknown>;
    isError?: true;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const SAVES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** What the designer does in the browser, after open_frame_browser said where it is. */
const TAKE_A_PAGE = 'set it up and click "Take this page" at the top of the window, then to tell you. Then call list_frames.';

const NAME = z.string().describe('The name of the frame, as list_frames gives it.');
const AREA = z.string().describe('The id of a node of the frame\'s structure (get_frame_structure), such as "n42".');

/**
 * Registers the tools of the frames: pages of the running app that the designer takes in a Chrome of the server
 * (`open_frame_browser`), and that a prototype is shown in, in place of an area (`render_prototype` with `frame`).
 *
 * Nothing the model sees holds data of a page: the frames are named after the component of their route, the model gets
 * their structure (tags, roles, landmarks, classes and sizes) and the ids of areas, and no address. The page itself goes
 * to the view only, through `get_frame` (`visibility: ['app']`), and the view saves the area the designer picks with
 * `save_frame_area`.
 *
 * Chrome starts with the first `open_frame_browser`, not before, and is closed when the server closes, so that no window
 * outlives it.
 */
export function registerFrameTools(server: McpServer, { ready, launch }: FrameToolsInput): void {
    let browser: FrameBrowser | undefined;
    let closed = false;

    /**
     * Answers with `respond` once the app is prepared, or with what keeps it from being prepared. A frame that cannot be
     * read (a file of it deleted by hand, say) is an error result as well, not an exception.
     */
    async function withApp(tool: string, respond: (app: PreparedApp, store: FrameStore) => ToolResult | Promise<ToolResult>): Promise<ToolResult> {
        let app: PreparedApp;

        try {
            app = await ready();
        } catch (error) {
            return failure(`${setupFailure(error)}\nOnce this is fixed, call ${tool} again: the next call prepares the app again, without a restart.`);
        }
        try {
            return await respond(app, createFrameStore(app.workDir.frames));
        } catch (error) {
            return failure(`${tool} failed: ${messageOf(error)}`);
        }
    }

    /** Answers with `respond` for the frame `name`, or names the frames there are. */
    async function withFrame(tool: string, name: string, respond: (frame: StoredFrame, store: FrameStore) => ToolResult): Promise<ToolResult> {
        return withApp(tool, (_app, store) => {
            const frame = store.read(name);

            return frame === undefined ? failure(unknownFrame(store, name)) : respond(frame, store);
        });
    }

    /** Saves `area` as the area of `frame`, and answers with `done` of its node. */
    function saveArea(store: FrameStore, frame: StoredFrame, area: string, done: (node: FrameNode) => string): ToolResult {
        const node = findArea(frame.structure, area);

        if (node === undefined) {
            return failure(
                `The frame ${frame.name} has no area "${area}": pass the id of a node from get_frame_structure, such as its suggested area, "${suggestArea(frame.structure)}".`
            );
        }
        try {
            store.saveArea(frame.name, area);
        } catch (error) {
            return failure(`The area of ${frame.name} could not be saved: ${messageOf(error)}`);
        }
        return answer(done(node));
    }

    server.registerTool(
        'open_frame_browser',
        {
            title: 'Open frame browser',
            description:
                'Open Chrome for the designer to take a frame: a page of the running app that a prototype can be shown in, in place of an area of it. ' +
                'Without `url` it opens `frame.url` of ng-prism.prototype.ts. It answers as soon as the page starts to load. The designer then logs in (the login is kept for the next time), ' +
                'opens the page, sets it up (menus open, filters set) and clicks "Take this page" at the top of the window: call list_frames once they say so. You never see the page itself.',
            inputSchema: z.object({
                url: z.string().optional().describe('The page to open, such as the staging system of the app. Default: `frame.url` of ng-prism.prototype.ts.')
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
        },
        ({ url }) =>
            withApp('open_frame_browser', async (app, store) => {
                if (closed) return failure('The server is closing.');

                const target = url?.trim() || app.config.frame.url;

                if (browser === undefined) {
                    browser = createFrameBrowser({ workDir: app.workDir, config: app.config, launch });
                    browser.onTake((frame) => {
                        store.save(frame);
                    });
                }
                try {
                    await browser.open(target);
                } catch (error) {
                    return failure(`Chrome could not be opened: ${messageOf(error)}`);
                }
                return answer(
                    target === undefined
                        ? `Chrome is open, without a page: ng-prism.prototype.ts sets no frame.url, and no url was given. Ask the designer to go to the app, log in, open the page, ${TAKE_A_PAGE}`
                        : `Chrome is open at ${maskUrl(target)}. Ask the designer to log in, open the page, ${TAKE_A_PAGE}`
                );
            })
    );

    server.registerTool(
        'list_frames',
        {
            title: 'List frames',
            description:
                "List the frames the designer took, the latest first: the name (after the component of the page's route), when it was taken, and the area a prototype replaces if one was chosen (its id, tag and size). " +
                '`browser` says whether the Chrome of open_frame_browser is closed, open, or busy taking a page.',
            inputSchema: z.object({}),
            annotations: READ_ONLY
        },
        () => withApp('list_frames', (_app, store) => json({ frames: store.list(), browser: browser?.status() ?? 'closed' }))
    );

    server.registerTool(
        'show_frame',
        {
            title: 'Show frame',
            description:
                'Show a frame in the chat, the page as the designer took it, with the area a prototype replaces outlined: the suggested one is the content of the route. ' +
                'The designer can pick another area there, or tell you which one: then find it with get_frame_structure and save it with select_frame_area.',
            inputSchema: z.object({ name: NAME }),
            annotations: READ_ONLY,
            _meta: { ui: { resourceUri: VIEW_URI }, 'ui/resourceUri': VIEW_URI }
        },
        ({ name }) =>
            withFrame('show_frame', name, (frame) => {
                const suggested = suggestArea(frame.structure);
                const view: FrameView = { mode: 'frame', name: frame.name, suggested };
                const chosen = frame.area === undefined || frame.area === suggested ? '' : ` The area chosen before is ${describeArea(frame.structure, frame.area)}.`;

                return {
                    content: [
                        {
                            type: 'text',
                            text: `Showing ${frame.name}; the suggested area is ${describeArea(frame.structure, suggested)}. The designer can pick another area in the chat, or tell you which one.${chosen}`
                        }
                    ],
                    structuredContent: { ...view }
                };
            })
    );

    server.registerTool(
        'get_frame_structure',
        {
            title: 'Get frame structure',
            description:
                "Get the structure of a frame: a tree of the page's elements that can be seen, each with its id, its tag (a component's selector, such as `app-candidate-card`, which search and get_component find), " +
                'role, landmark, heading level, up to five classes and its size at 1280 px; never the text, images or attribute values of the page. ' +
                '`suggested` is the id of the area the server suggests, `area` the one chosen, if any. Find the area the designer means here and save it with select_frame_area.',
            inputSchema: z.object({ name: NAME }),
            annotations: READ_ONLY
        },
        ({ name }) =>
            withFrame('get_frame_structure', name, (frame) =>
                json({ structure: frame.structure, suggested: suggestArea(frame.structure), ...(frame.area !== undefined && { area: frame.area }) })
            )
    );

    server.registerTool(
        'select_frame_area',
        {
            title: 'Select frame area',
            description:
                'Choose the area of a frame that a prototype replaces: the id of a node from get_frame_structure, such as the list the designer means. ' +
                'render_prototype with this frame then puts the prototype there, and show_frame shows the designer the choice.',
            inputSchema: z.object({ name: NAME, area: AREA }),
            annotations: SAVES
        },
        ({ name, area }) =>
            withFrame('select_frame_area', name, (frame, store) =>
                saveArea(
                    store,
                    frame,
                    area,
                    (node) =>
                        `The area of ${frame.name} is now ${describeNode(node)}: render_prototype with frame "${frame.name}" puts the prototype there, and show_frame shows the designer the choice.`
                )
            )
    );

    server.registerTool(
        'get_frame',
        {
            title: 'Get frame',
            description: 'For the view of the prototypes only: the page of a frame at each width, its structure and its area.',
            inputSchema: z.object({ name: NAME }),
            annotations: READ_ONLY,
            _meta: { ui: { resourceUri: VIEW_URI, visibility: ['app'] } }
        },
        ({ name }) =>
            withFrame('get_frame', name, (frame) => {
                const suggested = suggestArea(frame.structure);
                const content: FrameContent = {
                    name: frame.name,
                    url: frame.url,
                    widths: frame.widths.map(({ width, html, css }) => ({ width, html, css })),
                    structure: frame.structure,
                    area: frame.area ?? suggested,
                    suggested
                };
                const bytes = frame.widths.reduce((sum, width) => sum + width.bytes, 0);

                return {
                    content: [{ type: 'text', text: `The frame ${frame.name} at ${content.widths.length} widths (${Math.ceil(bytes / 1024)} KiB).` }],
                    structuredContent: { ...content }
                };
            })
    );

    server.registerTool(
        'save_frame_area',
        {
            title: 'Save frame area',
            description: 'For the view of the prototypes only: saves the area of a frame that the designer picked in the chat.',
            inputSchema: z.object({ name: NAME, area: AREA }),
            annotations: SAVES,
            _meta: { ui: { resourceUri: VIEW_URI, visibility: ['app'] } }
        },
        ({ name, area }) =>
            withFrame('save_frame_area', name, (frame, store) => saveArea(store, frame, area, (node) => `Saved ${describeNode(node)} as the area of ${frame.name}.`))
    );

    // Chrome would outlive a server that ended: its window stays open, and its process keeps the server's alive.
    const previous = server.server.onclose;

    server.server.onclose = () => {
        previous?.();
        closed = true;
        void browser?.close().catch(() => undefined);
    };
}

/**
 * The frame `name` and the area of it that a prototype replaces: the one chosen for it, else the suggested one. A
 * string when there is no such frame, or it cannot be read: the text for the model, with the frames there are.
 */
export function frameArea(store: FrameStore, name: string): { name: string; area: string; node: FrameNode } | string {
    let frame: StoredFrame | undefined;

    try {
        frame = store.read(name);
    } catch (error) {
        return `The frame ${name} could not be read: ${messageOf(error)}`;
    }
    if (frame === undefined) return unknownFrame(store, name);

    const area = frame.area ?? suggestArea(frame.structure);
    const node = findArea(frame.structure, area);

    // The store saves only an area of the structure; a frame.json edited by hand may hold another.
    return node === undefined ? `The frame ${frame.name} has no area "${area}": choose one with select_frame_area.` : { name: frame.name, area, node };
}

/** `app-candidate-page (1040×1000)`: what the model may know of a node, its tag and size. */
export function describeNode({ tag, size }: FrameNode): string {
    return `${tag} (${size.width}×${size.height})`;
}

/** {@link describeNode} of the node `id` of `structure`, which is one of its nodes. */
function describeArea(structure: FrameStructure, id: string): string {
    const node = findArea(structure, id);

    return node === undefined ? id : describeNode(node);
}

/** Why there is no frame `name`, with the names of those there are. */
function unknownFrame(store: FrameStore, name: string): string {
    const names = store.list().map((frame) => `"${frame.name}"`);

    return names.length === 0
        ? `There is no frame named "${name}", and no frame yet: call open_frame_browser, and the designer takes one.`
        : `There is no frame named "${name}". The frames: ${names.join(', ')}.`;
}

function answer(text: string): ToolResult {
    return { content: [{ type: 'text', text }] };
}

function json(value: object): ToolResult {
    return answer(JSON.stringify(value));
}

function failure(text: string): ToolResult {
    return { content: [{ type: 'text', text }], isError: true };
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
