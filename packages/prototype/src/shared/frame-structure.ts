/**
 * The structure of a lifted page: what the model may know of a frame (`get_frame_structure`), and what the view moves
 * along to pick an area (`get_frame`). The lift describes it in the browser (frame/structure.ts). The server and the
 * view both import this file, so it imports nothing.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */

/**
 * The attribute that names each element of a frame in its HTML (`n1` for `body`, then in document order), whose value
 * is the `id` of the element's node in the structure.
 */
export const FRAME_ID_ATTRIBUTE = 'data-ngp-id';

/** A landmark of the page, from an element's role or its tag (`<nav>` is `navigation`). */
export type FrameLandmark = 'banner' | 'navigation' | 'main' | 'complementary' | 'contentinfo' | 'search' | 'form' | 'region';

/**
 * An element of a lifted page, as the model sees it: what it is and how large, never what it says. Of its attributes
 * only `class` and `role`; no text, no image, no other attribute value.
 */
export interface FrameNode {
    /** The element's `data-ngp-id` in the frame's HTML (`n42`): what an area of the frame is named by. */
    id: string;
    /** The element's tag, a component's selector for a component (`app-candidate-card`). */
    tag: string;
    /** An explicit ARIA role, one of the roles ARIA knows. */
    role?: string;
    landmark?: FrameLandmark;
    heading?: 1 | 2 | 3 | 4 | 5 | 6;
    /** At most five of its classes, without Angular's own (`ng-star-inserted`, `ng-valid`, …). */
    classes?: string[];
    /** Its size at the width of 1280 px, in CSS px. */
    size: { width: number; height: number };
    /** A `<router-outlet>`: the element after it is the content of the route. */
    outlet?: true;
    children?: FrameNode[];
}

/** The elements of a lifted page that can be seen, at 1280 px: `body` at the root. */
export interface FrameStructure {
    root: FrameNode;
    /** Set when nodes were left out to stay within the limit, the deepest first. */
    truncated?: true;
}

/**
 * `app-candidate-page (1040×1000)`: what the model may know of a node, its tag and size. The tool results name an area
 * this way, and so does the view when it tells the model the area the designer chose.
 */
export function describeNode({ tag, size }: FrameNode): string {
    return `${tag} (${size.width}×${size.height})`;
}
