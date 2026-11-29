import type { Page } from 'playwright-core';
import * as z from 'zod/v4';
import { DESIGN_GUIDANCE } from '../instructions.js';
import { createPreviewBrowser, MissingBrowserError, type PreviewBrowser } from '../preview/preview-browser.js';
import { PREVIEW_MAX_HEIGHT, type PreviewImage, type PreviewInput, renderPreview, UnresponsiveStageError, watchStageErrors } from '../preview/render-preview.js';
import { SCREEN_HEIGHTS, STAGE_WIDTHS } from '../shared/stage-widths.js';
import { createCompileSteps, type PrototypeToolsInput } from './compile-steps.js';
import { failure, type McpServer, messageOf, type ToolResult } from './tool-result.js';

/**
 * How long a preview may take once the prototype compiled, in ms. A prototype that holds its stage after the mount keeps
 * the preview from measuring it and from taking its picture, which wait for the stage without a deadline of their own.
 */
export const PREVIEW_DEADLINE_MS = 30_000;

/** The narrowest and the widest width in px that a preview takes. */
const MIN_WIDTH = 320;
const MAX_WIDTH = 1920;

/** The screen height of a width in px. */
const PX_SCREEN_HEIGHT = 800;

/** What the model is to look for when the stage stopped responding, after the message that says it may run an endless loop. */
const LOOK_FOR_THE_LOOP = 'Look for one in an effect or a timer, for example, and call preview_prototype again once it is fixed.';

export interface PreviewToolInput extends PrototypeToolsInput {
    /** The browser the previews are rendered in; by default `createPreviewBrowser()`, which starts with the first preview. */
    browser?: PreviewBrowser;
    /** How long a preview may take once the prototype compiled, in ms; default {@link PREVIEW_DEADLINE_MS}. */
    deadlineMs?: number;
}

/** What `preview_prototype` answers when it took the picture: the text, then the picture. */
interface PictureResult {
    [key: string]: unknown;
    content: [{ type: 'text'; text: string }, { type: 'image'; data: string; mimeType: 'image/png' }];
}

/** The preview took longer than its deadline; `errors` holds what the stage logged until then. */
class PreviewDeadlineError extends Error {
    override readonly name = 'PreviewDeadlineError';
    readonly errors: string[];

    constructor(deadlineMs: number, errors: string[]) {
        super(
            `The preview did not finish within ${seconds(deadlineMs)} s, and the stage of the prototype stopped responding, so there is no picture: it may run an endless loop.`
        );
        this.errors = errors;
    }
}

/**
 * Registers `preview_prototype`, which shows the model a picture of a prototype before the designer sees it: it compiles
 * the prototype as `render_prototype` does and renders it headless in the stage of the view (see `renderPreview`), at a
 * width of the view or one in px. The result is a text and the picture, and nothing else: no view, no structured
 * content, which clients are reported to drop the picture for.
 *
 * Previews compile as `preview-1`, `preview-2`, …: they take no id of a prototype, count no version and leave no bundle
 * for the view. Without a browser, the tool says so and the model goes on without previews. The description carries the
 * {@link DESIGN_GUIDANCE} in full, which every client sends to the model.
 *
 * The browser starts with the first preview and is closed when the server closes.
 */
export function registerPreviewTool(server: McpServer, { browser = createPreviewBrowser(), deadlineMs = PREVIEW_DEADLINE_MS, ...input }: PreviewToolInput): void {
    const steps = createCompileSteps(input);
    let count = 0;

    server.registerTool(
        'preview_prototype',
        {
            title: 'Preview prototype',
            description:
                'Look at a prototype before the designer does: it is compiled as render_prototype compiles it and rendered headless, in the same stage as the view, and you get a picture of it that only you see. ' +
                'Nothing is shown in the chat and no version is counted. ' +
                '`source` is the same file as for render_prototype. The picture is as wide as `width` and ' +
                `as high as its screen, or as the prototype up to ${PREVIEW_MAX_HEIGHT} px. ` +
                'The result names errors in the stage (console errors, exceptions, requests the stage refused), and the hints and mocks as render_prototype does. ' +
                "Previews need Google Chrome or Playwright's Chromium.\n\n" +
                DESIGN_GUIDANCE,
            inputSchema: z.strictObject({
                source: z.string().describe('The TypeScript file of the prototype, as for render_prototype: a standalone component as its default export.'),
                width: z
                    .union([z.enum(['Desktop', 'Tablet', 'Mobile']), z.number().int().min(MIN_WIDTH).max(MAX_WIDTH)])
                    .optional()
                    .describe(
                        `The width to preview at: Desktop (${STAGE_WIDTHS.Desktop} px, the default), Tablet (${STAGE_WIDTHS.Tablet} px), Mobile (${STAGE_WIDTHS.Mobile} px), or a width in px from ${MIN_WIDTH} to ${MAX_WIDTH}.`
                    )
            }),
            annotations: { readOnlyHint: true, openWorldHint: false }
        },
        async ({ source, width = 'Desktop' }): Promise<ToolResult | PictureResult> => {
            const ready = await steps.prepared('preview_prototype');

            if (!ready.ok) return ready.failure;

            const compiled = await steps.compile(ready.prepared, { id: `preview-${(count += 1)}`, source });

            if (!compiled.ok) return compiled.failure;

            const { prototype } = compiled;
            const stage =
                typeof width === 'number'
                    ? { name: `${width} px`, width, screenHeight: PX_SCREEN_HEIGHT }
                    : { name: width, width: STAGE_WIDTHS[width], screenHeight: SCREEN_HEIGHTS[width] };
            const preview: PreviewInput = {
                runtime: ready.prepared.runtime,
                layerJs: prototype.layer.js,
                js: prototype.js,
                width: stage.width,
                screenHeight: stage.screenHeight
            };
            let image: PreviewImage;

            try {
                image = await browser.withPage((page) => renderBeforeDeadline(page, preview, deadlineMs));
            } catch (error) {
                return previewFailure(error);
            }

            const text = [
                `Preview at ${stage.name} (${image.width}×${image.height} px), not shown to the designer (compiled in ${prototype.ms} ms).`,
                ...heightLines(image),
                ...errorLines(image.errors),
                ...(image.timedOut ? [`The prototype may run an endless loop. ${LOOK_FOR_THE_LOOP}`] : []),
                ...prototype.notes()
            ];

            return {
                content: [
                    { type: 'text', text: text.join('\n') },
                    { type: 'image', data: image.png.toString('base64'), mimeType: 'image/png' }
                ]
            };
        }
    );

    // The browser would outlive a server that ended, and its process keep the server's alive.
    const previous = server.server.onclose;

    server.server.onclose = () => {
        previous?.();
        void browser.close().catch(() => undefined);
    };
}

/**
 * `renderPreview`, ended at `deadlineMs`: then this rejects with what the stage logged until then, and `withPage` closes
 * the page, which ends the calls that still wait for the stage.
 */
async function renderBeforeDeadline(page: Page, input: PreviewInput, deadlineMs: number): Promise<PreviewImage> {
    const logged = watchStageErrors(page);
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        return await Promise.race([
            renderPreview(page, input),
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new PreviewDeadlineError(deadlineMs, logged.lines())), deadlineMs);
            })
        ]);
    } finally {
        clearTimeout(timer);
        logged.stop();
    }
}

/**
 * What a preview that took no picture answers. No browser is no error: the model goes on without previews. A stage that
 * stopped responding is, with what to look for.
 */
function previewFailure(error: unknown): ToolResult {
    if (error instanceof MissingBrowserError) {
        return { content: [{ type: 'text', text: `No browser for previews: ${error.message}. Go on without previews and show the prototype with render_prototype.` }] };
    }
    if (error instanceof UnresponsiveStageError || error instanceof PreviewDeadlineError) {
        return failure([`${error.message} ${LOOK_FOR_THE_LOOP}`, ...errorLines(error.errors)].join('\n'));
    }
    return failure(`The preview could not be rendered: ${messageOf(error)}`);
}

/**
 * What the picture leaves out of the prototype. Content that grows with the stage (`100vh`) takes the screen height, so
 * its picture is not cut, and still shows less than the prototype: it says so, or the model takes the screen for all of it.
 */
function heightLines({ cut, height, contentHeight }: PreviewImage): string[] {
    if (cut) return [`The picture is cut at ${height} px of ${contentHeight} px.`];
    if (contentHeight > height) {
        return [
            `The picture stops at the screen (${height} px): the prototype takes its height from the viewport (\`100vh\`), and its content is ${contentHeight} px high at this screen.`
        ];
    }
    return [];
}

/** The errors in the stage, as the model reads them: as they are, a violation of the stage's policy too. */
function errorLines(errors: string[]): string[] {
    return errors.length === 0 ? [] : ['Errors in the stage:', ...errors.map((error) => `- ${error}`)];
}

function seconds(ms: number): string {
    return String(Math.round(ms / 100) / 10);
}
