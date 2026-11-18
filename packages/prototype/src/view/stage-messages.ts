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

/**
 * The lowest the stage gets, in CSS px, and its height until the prototype is mounted. Content without a height in the
 * flow (`position: fixed`) or with one that follows the stage's (`height: 100vh`, `50vh`) would otherwise shrink the
 * stage to nothing; the stage cannot tell such content from small content, so it holds for all.
 */
export const MIN_STAGE_HEIGHT = 150;

/** View → stage: the runtime's global styles, and the scripts to run as classic scripts in this order before the mount. */
export interface StageLoad {
    type: 'prism-stage-load';
    css: string;
    scripts: StageScript[];
}

export interface StageScript {
    /** What the script is, for an error message: "the runtime", "the app layer", "the prototype". */
    name: string;
    js: string;
}

/** Stage → view. */
export type StageReport =
    /** The stage listens: the view may post {@link StageLoad}. */
    | { type: 'prism-stage'; kind: 'ready' }
    /** The prototype is mounted. */
    | { type: 'prism-stage'; kind: 'mounted' }
    /** A script failed, or the mount: what keeps the prototype from showing. */
    | { type: 'prism-stage'; kind: 'failed'; message: string }
    /** The height of the stage's content in CSS px, at the stage's width. */
    | { type: 'prism-stage'; kind: 'height'; height: number };

export function isStageReport(data: unknown): data is StageReport {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage';
}

export function isStageLoad(data: unknown): data is StageLoad {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-load';
}
