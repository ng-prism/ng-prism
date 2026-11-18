/**
 * The widths the view lays a prototype out at, in CSS px, and the widths a frame of the app is taken at, which are the
 * same: a frame is shown at the width of the view. The server and the view both import this file, so it imports nothing.
 */

/** The widths the toolbar of the view offers, by the name it gives them. */
export const STAGE_WIDTHS = { Desktop: 1280, Tablet: 768, Mobile: 375 } as const;

/** The widths a frame is lifted at, widest first: those of the view. */
export const FRAME_WIDTHS = [STAGE_WIDTHS.Desktop, STAGE_WIDTHS.Tablet, STAGE_WIDTHS.Mobile] as const;
