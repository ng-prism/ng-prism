import { FRAME_ID_ATTRIBUTE } from '../shared/frame-structure.js';
import { createFramePicker } from './frame-picker.js';
import type { FramePage, StageFrameLoad, StageFrameUpdate } from './stage-messages.js';

/** The frame in the stage. */
export interface StageFrame {
    /** The element the prototype is mounted into: in the area of the page, or alone in the stage's root while the frame is hidden. */
    readonly host: HTMLElement;
    update(update: StageFrameUpdate): void;
}

/**
 * The stage's own `html` and `body` without margin and padding when it shows a frame: the page's root element,
 * `div.ngp-frame`, carries the classes, attributes and styles of the page's `html` and `body` (its CSS names it as
 * them), so the stage's, which the app's global styles may give a padding, would add theirs a second time.
 */
const FRAME_BASE = 'html, body { margin: 0 !important; padding: 0 !important; }';

/**
 * Shows the page of a frame in `root`, the stage's root (in the body), as it was lifted: its root element as it is,
 * its CSS in a style of its own after the runtime's. It runs no code of the page: the lift left none in it, and the
 * HTML is parsed in a template, which runs nothing.
 *
 * - **Picking** (`load.pick`): the designer picks an area of the page (frame-picker.ts), whose clicks it reports with
 *   `picked`; `update({ area })` outlines another one, and `update({ scale })` keeps the outlines' size on the screen.
 *   Nothing is mounted.
 * - **A prototype in the frame:** the element of the area is emptied and `host` goes into it, for the prototype to be
 *   mounted there. `update({ visible: false })` takes the page away and leaves `host` alone in `root`, and `true` puts
 *   it back into the area. Neither destroys the prototype, which keeps its state.
 *
 * `update({ page })` replaces the page with that of another width, and `host` moves into the new area as it is. A width
 * whose page has no element of the area (one that only a wider page has) shows the prototype alone.
 */
export function showFrame(root: HTMLElement, load: StageFrameLoad, picked: (area: string) => void): StageFrame {
    const base = document.createElement('style');
    const style = document.createElement('style');
    const host = document.createElement('div');
    const picker = load.pick === undefined ? undefined : createFramePicker({ root, ids: load.pick, scale: load.scale, picked });
    let page = parse(load.page);
    let area = load.area;
    let visible = load.visible;

    base.textContent = FRAME_BASE;
    style.textContent = load.page.css;
    document.head.append(style, base);
    host.style.display = 'flow-root';
    place();

    /** The element of the area in the page, the page's root element included. */
    function areaElement(): Element | undefined {
        const selector = `[${FRAME_ID_ATTRIBUTE}="${CSS.escape(area)}"]`;

        return (page.matches(selector) ? page : page.querySelector(selector)) ?? undefined;
    }

    /** Puts the page, the prototype's host and the outline where they belong now. */
    function place(): void {
        const element = areaElement();

        if (picker !== undefined) {
            if (page.parentNode !== root) root.replaceChildren(page);
            picker.select(element);
        } else if (visible && element !== undefined) {
            if (host.parentNode !== element) element.replaceChildren(host);
            if (page.parentNode !== root) root.replaceChildren(page);
        } else if (host.parentNode !== root) {
            root.replaceChildren(host);
        }
    }

    return {
        host,
        update(next) {
            if (next.page !== undefined) {
                style.textContent = next.page.css;
                page = parse(next.page);
            }
            if (next.visible !== undefined) visible = next.visible;
            if (next.area !== undefined) area = next.area;
            if (next.scale !== undefined) picker?.setScale(next.scale);
            place();
        }
    };
}

/** The root element of a page, parsed in a template: nothing in it loads or runs before it is in the document. */
function parse({ html }: FramePage): Element {
    const template = document.createElement('template');

    template.innerHTML = html;
    return template.content.firstElementChild ?? document.createElement('div');
}
