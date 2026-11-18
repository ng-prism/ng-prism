/**
 * The widths the view lays a prototype out at, in CSS px, and the widths a frame of the app is taken at, which are the
 * same: a frame is shown at the width of the view, and at the height it was taken at. The server and the view both
 * import this file, so it imports nothing.
 */

/** The widths the toolbar of the view offers, by the name it gives them. */
export const STAGE_WIDTHS = { Desktop: 1280, Tablet: 768, Mobile: 375 } as const;

/** The widths a frame is lifted at, widest first: those of the view. */
export const FRAME_WIDTHS = [STAGE_WIDTHS.Desktop, STAGE_WIDTHS.Tablet, STAGE_WIDTHS.Mobile] as const;

/**
 * The height of the window a frame is lifted in, at each width, as the view's Desktop has it; the view lays a frame out
 * at this height at every width, so that what the page made of the window's height (`100vh`, a fixed bar) matches.
 */
export const FRAME_HEIGHT = 800;
