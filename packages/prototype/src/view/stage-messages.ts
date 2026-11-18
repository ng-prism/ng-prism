/**
 * What the view and its stage, the iframe the prototype runs in, post each other. The stage has an origin of its own
 * (an opaque one: it is sandboxed), so the view cannot reach into its document: it hands over the code to run, and the
 * stage reports back.
 */

/** The highest screen the stage gets, in CSS px: it bounds the screen height in fullscreen, where the host gives it. */
export const MAX_STAGE_HEIGHT = 10_000;

/** The lowest the view shows the stage, in CSS px: a prototype smaller than that sits at its top. */
export const MIN_STAGE_HEIGHT = 150;

/**
 * The attribute of the element the prototype is mounted into (`<div data-prism-stage>`), a block as high as its content
 * (`display: flow-root`, so that the margins of the content stay in it). Its height tells how much of the stage the view
 * shows (see `observeHeight`).
 */
export const STAGE_ROOT_ATTRIBUTE = 'data-prism-stage';

/**
 * The screen the stage is laid out at: its height in CSS px (the iframe has it, at the chosen width), and the number of
 * the switch that gave it (`seq`). The view counts each new stage and each switch of the width or of fullscreen, and
 * takes only heights measured at the screen it gave last.
 */
export interface StageScreenSize {
    height: number;
    seq: number;
}

/** View → stage: the runtime's global styles, and the scripts to run as classic scripts in this order before the mount. */
export interface StageLoad {
    type: 'prism-stage-load';
    css: string;
    scripts: StageScript[];
    /** The screen the stage starts at: the iframe has its height when the stage loads. */
    screen: StageScreenSize;
}

export interface StageScript {
    /** What the script is, for an error message: "the runtime", "the app layer", "the prototype". */
    name: string;
    js: string;
}

/** View → stage: the stage has been given a new screen (another width, fullscreen), whose height the iframe has now. */
export interface StageScreen {
    type: 'prism-stage-screen';
    screen: StageScreenSize;
}

/** Stage → view. */
export type StageReport =
    /** The stage listens: the view may post {@link StageLoad}. */
    | { type: 'prism-stage'; kind: 'ready' }
    /** The prototype is mounted, and the stage has reported its first height. */
    | { type: 'prism-stage'; kind: 'mounted' }
    /** A script failed, or the mount: what keeps the prototype from showing. */
    | { type: 'prism-stage'; kind: 'failed'; message: string }
    /** How high the view is to show the stage, in CSS px, measured at the screen with the number `seq`. */
    | { type: 'prism-stage'; kind: 'height'; height: number; seq: number };

export function isStageReport(data: unknown): data is StageReport {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage';
}

export function isStageLoad(data: unknown): data is StageLoad {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-load' && isScreenSize((data as { screen?: unknown }).screen);
}

export function isStageScreen(data: unknown): data is StageScreen {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-screen' && isScreenSize((data as { screen?: unknown }).screen);
}

function isScreenSize(value: unknown): value is StageScreenSize {
    const screen = value as Partial<StageScreenSize> | undefined;

    return typeof screen === 'object' && screen !== null && Number.isFinite(screen.height) && Number.isInteger(screen.seq);
}
