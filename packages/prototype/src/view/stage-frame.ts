import { FRAME_ID_ATTRIBUTE } from '../shared/frame-structure.js';
import { createFramePicker } from './frame-picker.js';
import type { FramePage, StageFrameLoad, StageFrameUpdate } from './stage-messages.js';

/** The frame in the stage. */
export interface StageFrame {
    /** The element the prototype is mounted into: in the area of the page, or alone in the stage's root while the frame is hidden. */
    readonly host: HTMLElement;
    update(update: StageFrameUpdate): void;
}

/** What the frame in the stage tells the runner. */
export interface StageFrameEvents {
    /** The designer clicked an area of the page they pick from: the id of its node in the structure. */
    picked(area: string): void;
    /**
     * Whether the page of the stage's width has the area the prototype goes into, shown: without it, the prototype shows
     * alone. Told for a prototype in the frame at the start, and whenever it changes.
     */
    areaFound(found: boolean): void;
}

/**
 * The stage's own `html` and `body` without margin and padding when it shows a frame: the page's root element,
 * `div.ngp-frame`, carries the classes, attributes and styles of the page's `html` and `body` (its CSS names it as
 * them), so the stage's, which the app's global styles may give a padding, would add theirs a second time.
 */
const FRAME_BASE = 'html, body { margin: 0 !important; padding: 0 !important; }';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

/** The HTML elements that show no HTML children: replaced elements, form fields, media and the like. */
const CHILDLESS = new Set([
    'img',
    'picture',
    'input',
    'textarea',
    'select',
    'option',
    'optgroup',
    'audio',
    'video',
    'canvas',
    'iframe',
    'object',
    'embed',
    'meter',
    'progress',
    'br',
    'hr',
    'wbr',
    'area',
    'source',
    'track',
    'col',
    'colgroup'
]);

/** What a stand-in takes over of an element's place in the layout around it, as computed; its size comes from its box. */
const PLACE = [
    'display',
    'position',
    'top',
    'right',
    'bottom',
    'left',
    'z-index',
    'float',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'vertical-align',
    'align-self',
    'justify-self',
    'order',
    'grid-row-start',
    'grid-row-end',
    'grid-column-start',
    'grid-column-end'
];

/**
 * Shows the page of a frame in `root`, the stage's root (in the body), as it was lifted: its root element as it is,
 * its CSS in a style of its own after the runtime's. It runs no code of the page: the lift left none in it, and the
 * HTML is parsed in a template, which runs nothing.
 *
 * - **Picking** (`load.pick`): the designer picks an area of the page (frame-picker.ts), whose clicks it reports with
 *   `events.picked`; `update({ area })` outlines another one, and `update({ scale })` keeps the outlines' size on the
 *   screen. Nothing is mounted.
 * - **A prototype in the frame:** the element of the area is emptied and `host` goes into it, for the prototype to be
 *   mounted there. Its background images, gradients too, go with its content, which covered them (a list may draw its
 *   loading skeleton so, under its items); the rest of its box stays. `host` fills the content box of the area,
 *   whatever its layout: a block, a flex container in a row or a column, inline or not, a grid (across all its columns
 *   and rows). An element that shows no HTML children (an image, a field, an `svg`) is replaced by a stand-in `div`
 *   with its id and classes, and with its box and its place in the layout once it has loaded, so that the page around
 *   it stays as it was. `update({ visible: false })` takes the page away and leaves `host` alone in `root`, and `true`
 *   puts it back into the area. Neither destroys the prototype, which keeps its state.
 *
 * `update({ page })` replaces the page with that of another width, and `host` moves into the new area as it is. A width
 * whose page has no element of the area, or does not show it (`display: none` there), shows the prototype alone, and
 * says so (`events.areaFound`).
 */
export function createStageFrame(root: HTMLElement, load: StageFrameLoad, events: StageFrameEvents): StageFrame {
    const base = document.createElement('style');
    const style = document.createElement('style');
    const host = document.createElement('div');
    const picker = load.pick === undefined ? undefined : createFramePicker({ root, ids: load.pick, scale: load.scale, picked: events.picked });
    let page = parse(load.page);
    let area = load.area;
    let visible = load.visible;
    /** The stand-in of an area that shows no children, in the page shown, and the element it stands in for. */
    let standIn: { div: HTMLElement; original: Element } | undefined;
    let found: boolean | undefined;

    base.textContent = FRAME_BASE;
    style.textContent = load.page.css;
    document.head.append(style, base);
    host.style.display = 'flow-root';
    // As wide as the area's content box whatever the area's layout, as a block is in a block: an item of a flex container
    // would be as wide as its content, an item of a grid one cell. Not wider either when its content is (`min-width`).
    host.style.boxSizing = 'border-box';
    host.style.width = '100%';
    host.style.minWidth = '0';
    host.style.gridArea = '1 / 1 / -1 / -1';
    place();

    /** The element of the area in the page, the page's root element included. */
    function areaElement(): Element | undefined {
        const selector = `[${FRAME_ID_ATTRIBUTE}="${CSS.escape(area)}"]`;

        return (page.matches(selector) ? page : page.querySelector(selector)) ?? undefined;
    }

    /** Puts the page, the prototype's host and the outline where they belong now. */
    function place(): void {
        if (picker !== undefined) {
            if (page.parentNode !== root) root.replaceChildren(page);
            picker.select(areaElement());
            return;
        }

        const container = visible ? containerInPage() : undefined;

        if (container === undefined) {
            restore();
            if (host.parentNode !== root || root.childNodes.length > 1) root.replaceChildren(host);
        } else if (host.parentNode !== container) {
            container.replaceChildren(host);
            container.style.setProperty('background-image', 'none', 'important');
        }
        // While the page is hidden, it is not laid out: whether it has the area is all there is to know.
        tell(visible ? container !== undefined : areaElement() !== undefined);
    }

    /**
     * Puts the page into the root and gives the element the prototype goes into: the area, or its stand-in;
     * `undefined` when the page does not show the area.
     */
    function containerInPage(): HTMLElement | undefined {
        if (page.parentNode !== root) root.replaceChildren(page);

        const element = standIn?.div ?? areaElement();

        if (element === undefined || element.getClientRects().length === 0) return undefined;
        if (element.namespaceURI === HTML_NAMESPACE && !CHILDLESS.has(element.localName)) return element as HTMLElement;
        standIn = { div: standInFor(element), original: element };
        return standIn.div;
    }

    /** Puts the element a stand-in stood for back into the page, which then is as it was lifted. */
    function restore(): void {
        if (standIn === undefined) return;
        if (standIn.original.parentNode === null) standIn.div.replaceWith(standIn.original);
        else standIn.div.remove();
        standIn = undefined;
    }

    function tell(next: boolean): void {
        if (next === found) return;
        found = next;
        events.areaFound(next);
    }

    return {
        host,
        update(next) {
            if (next.page !== undefined) {
                style.textContent = next.page.css;
                // The old page goes with its stand-in, once `place` has taken the host out of it.
                page = parse(next.page);
                standIn = undefined;
            }
            if (next.visible !== undefined) visible = next.visible;
            if (next.area !== undefined) area = next.area;
            if (next.scale !== undefined) picker?.setScale(next.scale);
            place();
        }
    };
}

/**
 * A `div` in place of `element`, an area that shows no children, with its id and classes. It goes in right after
 * `element` and holds the prototype at once; once the images of `element` have loaded (an image is as large as its
 * picture, which it has only then), it takes over the box of `element` and its place in the layout, and `element`
 * leaves the page.
 */
function standInFor(element: Element): HTMLElement {
    const div = document.createElement('div');
    const className = element.getAttribute('class');
    const images = [element, ...Array.from(element.querySelectorAll('img'))].filter((image) => image instanceof HTMLImageElement && !image.complete);

    div.setAttribute(FRAME_ID_ATTRIBUTE, element.getAttribute(FRAME_ID_ATTRIBUTE) ?? '');
    if (className !== null) div.setAttribute('class', className);
    element.after(div);
    void Promise.all(images.map((image) => (image as HTMLImageElement).decode().catch(() => undefined))).then(() => {
        // Restored, or gone with its page, in the meantime.
        if (!div.isConnected || element.parentNode !== div.parentNode) return;

        const computed = getComputedStyle(element);
        const box = element.getBoundingClientRect();

        for (const name of PLACE) div.style.setProperty(name, computed.getPropertyValue(name));
        // An image is an inline box with a size; a div needs inline-block for that.
        if (computed.display === 'inline') div.style.display = 'inline-block';
        div.style.boxSizing = 'border-box';
        div.style.flex = 'none';
        div.style.width = `${box.width}px`;
        div.style.height = `${box.height}px`;
        element.remove();
    });
    return div;
}

/** The root element of a page, parsed in a template: nothing in it loads or runs before it is in the document. */
function parse({ html }: FramePage): Element {
    const template = document.createElement('template');

    template.innerHTML = html;
    return template.content.firstElementChild ?? document.createElement('div');
}
