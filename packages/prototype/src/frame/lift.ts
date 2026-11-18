import type { APIRequestContext, Page, Request } from 'playwright-core';
import type { DroppedAssets } from '../compile/inline-assets.js';
import type { RedactRule } from '../shared/prototype-config.types.js';
import { FRAME_WIDTHS } from '../shared/stage-widths.js';
import { fetchWithContext, type FrameWidth, inlineFrameAssets } from './fetch-assets.js';
import { GUIDE_BAR, hideGuide } from './guide-bar.js';
import { forgetIds, FRAME_ID_ATTRIBUTE, type LiftedPage, liftPageScript, listForeignSheets } from './lift-page.js';
import { maskUrl } from './mask-url.js';
import { redactText } from './redact.js';
import { scopeCss } from './scope-css.js';
import type { FrameStructure } from './structure.js';

export { FRAME_WIDTHS };

/** The height of the window at each width, as the view's Desktop has it. */
export const FRAME_HEIGHT = 800;

/** A page of the app as the designer took it: static, redacted, at the view's widths. Only the view sees its HTML. */
export interface LiftedFrame {
    /** The page's address, masked (`maskUrl`) and redacted: no query, no hash, no id. */
    url: string;
    /** When it was taken, as an ISO string. */
    takenAt: string;
    /** The page at each of {@link FRAME_WIDTHS}, widest first. */
    widths: FrameWidth[];
    /** What the model may see of the page, at 1280 px. */
    structure: FrameStructure;
    /** The images and fonts left out, too large or not to be had. */
    dropped: DroppedAssets;
}

/** How long the page has to be without open requests after a change of the width before it is lifted, and how long at most to wait for that. */
const QUIET_MS = 250;
const SETTLE_LIMIT_MS = 2500;

/**
 * Lifts the page the designer set up, at each of the view's widths (the window is set to each in turn and back to 1280
 * at the end): its DOM without scripts, the CSS it uses scoped under `.ngp-frame`, images and fonts inline, redacted
 * with `redact` in the browser before anything leaves it (see lift-page.ts). Stylesheets of other origins and the
 * assets are fetched through the browser context, with its cookies. The live page is left as it was.
 */
export async function liftFrame(page: Page, redact: readonly RedactRule[]): Promise<LiftedFrame> {
    const request = page.context().request;
    const network = trackRequests(page);
    const takenAt = new Date().toISOString();
    const url = redactText(maskUrl(page.url()), redact);

    try {
        await page.evaluate(hideGuide, GUIDE_BAR.control);

        const foreignSheets = await fetchStylesheets(request, await page.evaluate(listForeignSheets));
        const lifted: (LiftedPage & { width: number })[] = [];

        for (const width of FRAME_WIDTHS) {
            await page.setViewportSize({ width, height: FRAME_HEIGHT });
            await network.settled();

            const script = liftPageScript({ first: lifted.length === 0, redact: [...redact], foreignSheets, guideId: GUIDE_BAR.id, idAttribute: FRAME_ID_ATTRIBUTE });
            const taken = (await page.evaluate(script)) as LiftedPage;

            lifted.push({ ...taken, width, css: scopeCss(taken.css, '.ngp-frame') });
        }

        const structure = lifted[0].structure;

        if (structure === undefined) throw new Error('The page gave no structure.');

        const { widths, dropped } = await inlineFrameAssets(lifted, fetchWithContext(request));

        return { url, takenAt, widths, structure, dropped };
    } finally {
        network.dispose();
        await page.setViewportSize({ width: FRAME_WIDTHS[0], height: FRAME_HEIGHT }).catch(() => undefined);
        await page.evaluate(forgetIds, FRAME_ID_ATTRIBUTE).catch(() => undefined);
    }
}

/** The text of each stylesheet by its URL, fetched with the browser context's cookies; one that fails is left out. */
async function fetchStylesheets(request: APIRequestContext, hrefs: string[]): Promise<Record<string, string>> {
    const sheets: Record<string, string> = {};

    await Promise.all(
        hrefs.map(async (href) => {
            try {
                const response = await request.get(href, { timeout: 15_000, maxRedirects: 5 });

                if (response.ok()) sheets[href] = await response.text();
                await response.dispose();
            } catch {
                // Not to be had: its rules are missing from the frame.
            }
        })
    );
    return sheets;
}

/** Counts the page's open requests, so that a lift can wait until what a new width loads is there. */
function trackRequests(page: Page): { settled(): Promise<void>; dispose(): void } {
    const open = new Set<Request>();
    const started = (request: Request): void => void open.add(request);
    const ended = (request: Request): void => void open.delete(request);

    page.on('request', started);
    page.on('requestfinished', ended);
    page.on('requestfailed', ended);
    return {
        async settled() {
            const start = Date.now();
            let quietSince = Date.now();

            while (Date.now() - start < SETTLE_LIMIT_MS) {
                await new Promise((resolve) => setTimeout(resolve, 50));
                if (open.size > 0) quietSince = Date.now();
                else if (Date.now() - quietSince >= QUIET_MS) return;
            }
        },
        dispose() {
            page.off('request', started);
            page.off('requestfinished', ended);
            page.off('requestfailed', ended);
        }
    };
}
