import { FRAME_ID_ATTRIBUTE } from '../shared/frame-structure.js';
import { areaName } from './area-names.js';
import css from './frame-picker.css';

/** The height of a label on the screen, in px: one above an area at the top of the page goes inside it. */
const LABEL_HEIGHT = 18;

/** The picking of an area in the stage, over the page of a frame. */
export interface FramePicker {
    /** Outlines `element` as the area chosen; `undefined` when the page of this width has no element of that area. */
    select(element: Element | undefined): void;
    /** The factor the view scales the stage down by: lines and labels are divided by it. */
    setScale(scale: number): void;
}

export interface FramePickerInput {
    /** The element the page of the frame is in (the stage's root): when its size changes, the outlines follow. */
    root: Element;
    /** The ids of the nodes of the frame's structure, the only areas there are. */
    ids: readonly string[];
    /** The factor the view scales the stage down by, at the start. */
    scale: number;
    /** Called with the id of the area the designer clicks. */
    picked(area: string): void;
}

/**
 * Lets the designer pick an area of a frame in the stage (`show_frame`): it outlines the area chosen in solid blue and
 * the one under the pointer in dashed orange, each labelled with its name (`areaName`), and reports the area clicked.
 * Which area is chosen is the view's to say (`select`): a click only reports.
 *
 * An area is a node of the frame's structure; the pointer and a click resolve to the nearest element that is one, the
 * element under the pointer or an ancestor of it, since the structure leaves out small elements and draws chains of
 * wrappers together. A click does nothing else on the page: no link is followed and no field is focused.
 *
 * The outlines are in a shadow root of an element after the stage's root, positioned absolutely: the page's CSS does
 * not reach them, their changes are no changes of the page for the height of the stage (its observer does not see into
 * a shadow root), and they add nothing to the height. They follow scrolling, a resized window and changes of the size
 * of the page, and keep their size on the screen however far the view scales the stage down.
 */
export function createFramePicker({ root, ids, scale: initialScale, picked }: FramePickerInput): FramePicker {
    const nodes = new Set(ids);
    const layer = document.createElement('div');
    const shadow = layer.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    const selectedBox = outline('selected');
    const hoverBox = outline('hover');
    let scale = initialScale;
    let selected: Element | undefined;
    let hovered: Element | undefined;
    let queued = false;

    layer.setAttribute('data-prism-pick', '');
    layer.style.cssText = 'position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: visible; pointer-events: none; z-index: 2147483647';
    layer.style.setProperty('--scale', String(scale));
    style.textContent = css;
    shadow.append(style, selectedBox.box, hoverBox.box);
    document.body.append(layer);

    /** The nearest element from `target` up that is an area. */
    function areaAt(target: EventTarget | null): Element | undefined {
        for (let element = target instanceof Element ? target : null; element !== null; element = element.parentElement) {
            const id = element.getAttribute(FRAME_ID_ATTRIBUTE);

            if (id !== null && nodes.has(id)) return element;
        }
        return undefined;
    }

    function draw(): void {
        queued = false;
        selectedBox.show(selected);
        hoverBox.show(hovered);
    }

    function schedule(): void {
        if (queued) return;
        queued = true;
        requestAnimationFrame(draw);
    }

    /** One outline with its label, drawn over the box of an element relative to the layer. */
    function outline(kind: 'selected' | 'hover'): { box: HTMLElement; show(element: Element | undefined): void } {
        const box = document.createElement('div');
        const label = document.createElement('span');

        box.className = 'outline';
        box.dataset['outline'] = kind;
        box.hidden = true;
        label.className = 'label';
        box.append(label);

        return {
            box,
            show(element) {
                const rect = element?.isConnected === true ? element.getBoundingClientRect() : undefined;

                if (element === undefined || rect === undefined || (rect.width === 0 && rect.height === 0)) {
                    box.hidden = true;
                    return;
                }

                const origin = layer.getBoundingClientRect();
                const top = rect.top - origin.top;

                box.hidden = false;
                box.dataset['area'] = element.getAttribute(FRAME_ID_ATTRIBUTE) ?? '';
                box.dataset['place'] = top * scale < LABEL_HEIGHT ? 'inside' : 'above';
                box.style.cssText = `left: ${rect.left - origin.left}px; top: ${top}px; width: ${rect.width}px; height: ${rect.height}px`;
                label.textContent = areaName(element);
            }
        };
    }

    document.addEventListener(
        'pointerover',
        (event) => {
            const area = areaAt(event.target);

            if (area === hovered) return;
            hovered = area;
            schedule();
        },
        true
    );
    document.addEventListener(
        'pointerout',
        (event) => {
            // Out of the document altogether.
            if (event.relatedTarget !== null) return;
            hovered = undefined;
            schedule();
        },
        true
    );
    // No text selection and no focus on a press; the click picks.
    document.addEventListener('mousedown', (event) => event.preventDefault(), true);
    document.addEventListener(
        'click',
        (event) => {
            const area = areaAt(event.target);

            event.preventDefault();
            event.stopPropagation();
            if (area !== undefined) picked(area.getAttribute(FRAME_ID_ATTRIBUTE) ?? '');
        },
        true
    );
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    new ResizeObserver(schedule).observe(root);

    return {
        select(element) {
            selected = element;
            schedule();
        },
        setScale(next) {
            scale = next;
            layer.style.setProperty('--scale', String(scale));
            schedule();
        }
    };
}
