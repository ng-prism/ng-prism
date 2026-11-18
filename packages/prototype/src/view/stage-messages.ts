/**
 * What the view and its stage, the iframe the prototype runs in, post each other. The stage has an origin of its own
 * (an opaque one: it is sandboxed), so the view cannot reach into its document: it hands over the code to run, and the
 * stage reports back.
 */

/**
 * The highest the stage gets, in CSS px: content beyond it scrolls inside the stage. It bounds the height that the
 * stage reports, which code in the stage can fake as well.
 */
export const MAX_STAGE_HEIGHT = 10_000;

/** The lowest the stage gets, in CSS px: a prototype smaller than that sits at its top. */
export const MIN_STAGE_HEIGHT = 150;

/**
 * The attribute of the element the prototype is mounted into (`<div data-prism-stage>`), a block as high as the body
 * where that has a height (`html, body { height: 100% }`) and as its content elsewhere. Its height tells the stage how
 * high to be (see `observeHeight`).
 */
export const STAGE_ROOT_ATTRIBUTE = 'data-prism-stage';

/** View → stage: the runtime's global styles, and the scripts to run as classic scripts in this order before the mount. */
export interface StageLoad {
    type: 'prism-stage-load';
    css: string;
    scripts: StageScript[];
    /** The screen height of the width the stage starts at, in CSS px: the iframe has it when the stage loads. */
    screen: number;
}

export interface StageScript {
    /** What the script is, for an error message: "the runtime", "the app layer", "the prototype". */
    name: string;
    js: string;
}

/** View → stage: the stage has been given a new screen height (another width, fullscreen), which the iframe has now. */
export interface StageScreen {
    type: 'prism-stage-screen';
    height: number;
}

/** Stage → view. */
export type StageReport =
    /** The stage listens: the view may post {@link StageLoad}. */
    | { type: 'prism-stage'; kind: 'ready' }
    /** The prototype is mounted, and the stage has reported its first height. */
    | { type: 'prism-stage'; kind: 'mounted' }
    /** A script failed, or the mount: what keeps the prototype from showing. */
    | { type: 'prism-stage'; kind: 'failed'; message: string }
    /** The height the stage asks for, in CSS px, at the stage's width. */
    | { type: 'prism-stage'; kind: 'height'; height: number };

export function isStageReport(data: unknown): data is StageReport {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage';
}

export function isStageLoad(data: unknown): data is StageLoad {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-load';
}

export function isStageScreen(data: unknown): data is StageScreen {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-screen';
}
