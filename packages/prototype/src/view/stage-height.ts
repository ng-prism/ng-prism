import { MIN_STAGE_HEIGHT, type StageScreenSize } from './stage-messages.js';

/** What the runner tells the observer after the start. */
export interface StageHeight {
    /** The view has given the stage another screen (another width, fullscreen): the next report is measured for it, and comes even at the same height. */
    setScreen(screen: StageScreenSize): void;
}

/**
 * Reports how high the view is to show the stage, with the number of the screen it was measured at (`seq`). Runs in the
 * stage, from the mount on; the first report comes at once, before the view shows the stage, so that it shows at that
 * height.
 *
 * The stage's iframe keeps the height of the screen (`screen.height`: the screen of the chosen width, in fullscreen what
 * the host has), so the prototype is laid out as in a browser window of that size: `100vh` is the screen's height, and
 * nothing the view does with a report changes the layout it was measured from. The view shows the top of the stage, as
 * high as the content takes, from {@link MIN_STAGE_HEIGHT} to the screen height:
 *
 * - The content's extent is where the document has to end to show `content` whole: its bottom (`content` is the
 *   element the prototype is mounted into, `display: flow-root`, so it holds the margins and floats of what is in it,
 *   and nothing out of the flow) or, lower, the end of what overflows it (its `scrollHeight`), and the padding, border
 *   and margin of the body and the root below it. A box positioned absolutely with no positioned ancestor overflows
 *   the root instead and is left out.
 * - Content that takes the screen gets the screen height: content with no extent (nothing in the flow, such as a dialog
 *   over a fixed backdrop or a shell of fixed boxes), content that reaches the screen's bottom (`100vh`,
 *   `min-height: 100vh`, `calc(100vh - 64px)` under a header), and content with a fixed box (a bottom bar, an overlay)
 *   that the view would cut below the extent. Taller content scrolls inside the stage, as on that screen.
 *
 * The height is a function of the DOM and the screen alone. It measures, once per frame, whenever that may have changed:
 * when `content` changes its size, when the DOM changes, when the stage is resized (another width or screen), and when a
 * transition or an animation ends; it reports only a height that differs from the last report, or one for a new screen.
 */
export function observeHeight(content: HTMLElement, screen: StageScreenSize, report: (height: number, seq: number) => void): StageHeight {
    let current = screen;
    let reported: StageScreenSize | undefined;
    let queued = false;
    /** The elements of `position: fixed`, looked up again after a change that may have changed them. */
    let fixed: Element[] = [];
    let fixedStale = true;

    const measure = (): void => {
        queued = false;
        if (fixedStale) {
            fixed = fixedElements();
            fixedStale = false;
        }

        const height = shownHeight(content, fixed, current.height);

        if (reported?.height === height && reported.seq === current.seq) return;
        reported = { height, seq: current.seq };
        report(height, current.seq);
    };
    const schedule = (): void => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(measure);
    };
    const restyled = (): void => {
        fixedStale = true;
        schedule();
    };

    new ResizeObserver(schedule).observe(content);
    new MutationObserver((records) => {
        // A changed text moves no box out of the flow; a node or an attribute (a class, a style) may.
        if (records.some(({ type }) => type !== 'characterData')) fixedStale = true;
        schedule();
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
    window.addEventListener('resize', restyled);
    // What no observer sees: a transform that moves a fixed box onto the screen.
    document.addEventListener('transitionend', schedule);
    document.addEventListener('animationend', schedule);
    measure();

    return {
        setScreen(next) {
            current = next;
            restyled();
        }
    };
}

/** How high the view is to show the stage at a screen `screen` px high (see {@link observeHeight}). */
function shownHeight(content: HTMLElement, fixed: readonly Element[], screen: number): number {
    const box = content.getBoundingClientRect();

    // Nothing in the flow.
    if (box.height < 0.5) return screen;

    const below = (element: Element): number => {
        const style = getComputedStyle(element);

        return parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth) + parseFloat(style.marginBottom);
    };
    // To the end of what overflows the content's box too (a dropdown positioned absolutely under its trigger, the content of
    // a card of a fixed height, an element moved down by a transform), where the document would scroll to.
    const bottom = box.top + Math.max(box.height, content.scrollHeight);
    const extent = Math.ceil(bottom + window.scrollY + below(document.body) + below(document.documentElement));
    const height = Math.min(Math.max(extent, MIN_STAGE_HEIGHT), screen);

    return fixed.some((element) => reach(element) > height + 0.5) ? screen : height;
}

/** The elements of `position: fixed` in the body: boxes laid out against the screen, which the content's extent leaves out. */
function fixedElements(): Element[] {
    const found: Element[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);

    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (getComputedStyle(node as Element).position === 'fixed') found.push(node as Element);
    }
    return found;
}

/**
 * How far down the screen `element` shows, in px from its top, or 0 when it shows nothing on it. A box that lets pointer
 * events through or is hidden, with elements in it (the container of an overlay, which covers the screen and is empty
 * but for a tooltip or a snackbar), counts by those.
 */
function reach(element: Element): number {
    const style = getComputedStyle(element);

    if (style.display === 'none') return 0;
    if ((style.pointerEvents === 'none' || style.visibility === 'hidden') && element.childElementCount > 0) {
        return Math.max(0, ...Array.from(element.children, reach));
    }
    if (style.visibility === 'hidden') return 0;

    const box = element.getBoundingClientRect();
    const onScreen = box.width > 0 && box.height > 0 && box.right > 0 && box.left < window.innerWidth && box.bottom > 0 && box.top < window.innerHeight;

    return onScreen ? box.bottom : 0;
}
