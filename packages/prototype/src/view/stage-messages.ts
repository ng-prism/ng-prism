/**
 * What the view and its stage, the iframe the prototype runs in, post each other. The stage has an origin of its own
 * (an opaque one: it is sandboxed), so the view cannot reach into its document: it hands over the code to run and the
 * page of a frame to show, and the stage reports back.
 */
import type { FrameContent } from '../shared/view-protocol.js';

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

/**
 * View → stage: the runtime's global styles, and the scripts to run as classic scripts in this order before the mount.
 * With `frame`, the stage shows a page of the app and the prototype in its area; a frame to pick an area of comes
 * without styles and scripts.
 */
export interface StageLoad {
    type: 'prism-stage-load';
    css: string;
    scripts: StageScript[];
    /** The screen the stage starts at: the iframe has its height when the stage loads. */
    screen: StageScreenSize;
    /** The factor the view scales the stage down by at the start (see {@link StageScale}). */
    scale: number;
    frame?: StageFrameLoad;
}

/**
 * View → stage: the factor the view scales the stage down by to fit it (1 when it fits), whenever it changes. The stage
 * has it as `--prism-scale` on its root element, by which what it draws over a prototype (the label of a mock) divides
 * its sizes, so that they keep their size on the screen.
 */
export interface StageScale {
    type: 'prism-stage-scale';
    scale: number;
}

/** The custom property of the stage's root element that holds the factor of {@link StageScale}. */
export const STAGE_SCALE_PROPERTY = '--prism-scale';

/** A page of a frame at one width: its root element `div.ngp-frame` as HTML, and its CSS, scoped under `.ngp-frame`. */
export type FramePage = FrameContent['widths'][number];

/** The frame the stage shows, and what it shows of it. */
export interface StageFrameLoad {
    /** The page of the width the stage has. */
    page: FramePage;
    /** The id of the area (`data-ngp-id`): the element the prototype replaces, or the area chosen while picking. */
    area: string;
    /** Whether the page shows around the prototype (the Frame switch); without it, the prototype alone. */
    visible: boolean;
    /**
     * The ids of the nodes of the frame's structure, while the designer picks an area (`show_frame`): the pointer and a
     * click resolve to the nearest of them, and no prototype is mounted. Not set for a prototype in the frame.
     */
    pick?: string[];
    /**
     * The factor the view scales the stage down by to fit it (1 when it fits): the outlines of the picking divide their
     * lines and labels by it, so that they keep their size on the screen.
     */
    scale: number;
}

/** View → stage, for a stage with a frame: the page of another width, the Frame switch, another area picked, or another scale. */
export interface StageFrameUpdate {
    type: 'prism-stage-frame';
    page?: FramePage;
    visible?: boolean;
    area?: string;
    scale?: number;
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
    | { type: 'prism-stage'; kind: 'height'; height: number; seq: number }
    /** The designer clicked an area of the frame they pick from: the id of its node in the structure. */
    | { type: 'prism-stage'; kind: 'picked'; area: string }
    /** Whether the page of the stage's width shows the area of the frame the prototype is in: without it, the prototype shows alone. */
    | { type: 'prism-stage'; kind: 'area'; found: boolean };

export function isStageReport(data: unknown): data is StageReport {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage';
}

export function isStageLoad(data: unknown): data is StageLoad {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-load' && isScreenSize((data as { screen?: unknown }).screen);
}

export function isStageFrameUpdate(data: unknown): data is StageFrameUpdate {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-frame';
}

export function isStageScale(data: unknown): data is StageScale {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-scale' && isScale((data as { scale?: unknown }).scale);
}

/** A factor of the view's scale: a number above 0, at most 1. */
export function isScale(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1;
}

export function isStageScreen(data: unknown): data is StageScreen {
    return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'prism-stage-screen' && isScreenSize((data as { screen?: unknown }).screen);
}

function isScreenSize(value: unknown): value is StageScreenSize {
    const screen = value as Partial<StageScreenSize> | undefined;

    return typeof screen === 'object' && screen !== null && Number.isFinite(screen.height) && Number.isInteger(screen.seq);
}
