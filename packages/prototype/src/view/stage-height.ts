import { MAX_STAGE_HEIGHT, MIN_STAGE_HEIGHT } from './stage-messages.js';

/** How long after holding back a height that looked like content following the stage the stage measures again. */
const RECHECK_MS = 250;

/** What the runner tells the observer after the start. */
export interface StageHeight {
    /** The stage has been given another screen height (another width, fullscreen): the content is judged again once the iframe has it. */
    setScreen(height: number): void;
}

/**
 * Reports the height the stage asks for, from {@link MIN_STAGE_HEIGHT} to {@link MAX_STAGE_HEIGHT}, for the view to
 * give the stage's iframe. Runs in the stage, from the mount on; the first report comes at once, before the view shows
 * the stage, so that it shows at that height.
 *
 * `content` is the element the prototype is mounted into (`data-prism-stage`): a block (`display: flow-root`, so that
 * the margins of what is in it stay in it) with `height: 100%`, as high as the body where the body has a height
 * (`html, body { height: 100% }`, which also lets a `height: 100%` chain of the app through) and as its content
 * elsewhere. Its height is the signal:
 *
 * - The stage starts at the screen height of its width (`screen`), and there the content is judged. When `content` is
 *   exactly as high as the stage (`height: 100vh`, `calc(100vh - 64px)` under a header, a `height: 100%` chain) or has
 *   no height at all (nothing in the flow, such as a dialog over a fixed backdrop), it takes its height from the screen,
 *   and the stage keeps the screen height for as long as that holds.
 * - Other content gets its own height: the bottom of `content` and what the body and the root have below it, as the
 *   document would need to show it whole, independent of `min-height: 100vh` on the body.
 * - {@link StageHeight.setScreen} judges the content again at a new screen height.
 *
 * It measures, once per frame, when the root, the body or `content` change their size, when the DOM in the body
 * changes, and when the stage is resized. Content that grew by exactly as much as the stage was just resized, with no
 * node or text changed, may be content that follows the stage (`min-height: 100vh` with a padding: higher than the stage
 * by the same amount at any height, which would grow it without end). That height is held back, and measured again
 * after {@link RECHECK_MS}: real growth that only looked like that (a stream of rows, a linear transition) is reported
 * then. Content that follows the stage again keeps the height it has; from then on, the stage follows only what the
 * content changes on its own (beyond following a resize), until the content is no higher than the stage.
 */
export function observeHeight(content: HTMLElement, screen: number, report: (height: number) => void): StageHeight {
    const root = document.documentElement;
    const body = document.body;
    let screenHeight = screen;
    /** Until the stage has the screen height, after the start or a new one: then the content is judged against it. */
    let judging = true;
    /** The content takes its height from the screen: the stage keeps the screen height. */
    let fromScreen = false;
    let reported = -1;
    let previous = { viewport: Number.NaN, height: Number.NaN };
    /** Nodes or text changed since the last measure. */
    let changed = false;
    /** How often in a row the content followed a resize of the stage, and nothing else. */
    let followed = 0;
    /** It did so twice, the second time after a fresh look: it takes its height from the stage, beyond what it has of its own. */
    let followsStage = false;
    let recheck: ReturnType<typeof setTimeout> | undefined;
    let queued = false;

    const send = (height: number, always = false): void => {
        const bounded = Math.min(Math.max(Math.ceil(height), MIN_STAGE_HEIGHT), MAX_STAGE_HEIGHT);

        if (bounded === reported && !always) return;
        reported = bounded;
        report(bounded);
    };
    const measure = (): void => {
        queued = false;

        const viewport = window.innerHeight;
        const box = content.getBoundingClientRect();
        const none = box.height < 0.5;
        const asHighAsStage = Math.abs(box.height - viewport) < 1;
        const resizedBy = viewport - previous.viewport;
        const grewBy = box.height - previous.height;
        const changedItself = changed;

        previous = { viewport, height: box.height };
        changed = false;

        if (judging) {
            if (Math.abs(viewport - screenHeight) > 1) return;
            judging = false;
            followed = 0;
            followsStage = false;
            fromScreen = none || asHighAsStage;
            send(fromScreen ? screenHeight : ownHeight(box), true);
            return;
        }
        if (fromScreen) {
            if (none || asHighAsStage) {
                send(screenHeight);
                return;
            }
            fromScreen = false;
        }

        const resized = Math.abs(resizedBy) >= 1;

        if (followsStage) {
            // Only what the content changed on its own counts, beyond following the stage's resize.
            if (box.height > viewport) {
                const own = grewBy - (resized ? resizedBy : 0);

                if (Math.abs(own) >= 0.5) send(reported + own);
                return;
            }
            followsStage = false;
            followed = 0;
        }

        const grew = Math.abs(grewBy) >= 0.5;

        if (resized && Math.abs(grewBy - resizedBy) < 0.5 && !changedItself) {
            followed += 1;
            followsStage = followed >= 2;
            if (followed === 1) {
                clearTimeout(recheck);
                recheck = setTimeout(schedule, RECHECK_MS);
            }
            return;
        }
        if (resized || grew) followed = 0;
        send(none ? screenHeight : ownHeight(box));
    };
    const schedule = (): void => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(measure);
    };
    const sizes = new ResizeObserver(schedule);

    for (const target of [root, body, content]) sizes.observe(target);
    new MutationObserver((mutations) => {
        if (mutations.some(({ type }) => type !== 'attributes')) changed = true;
        schedule();
    }).observe(body, { childList: true, subtree: true, characterData: true, attributes: true });
    window.addEventListener('resize', schedule);
    measure();

    return {
        setScreen(height) {
            screenHeight = height;
            judging = true;
            schedule();
        }
    };
}

/** Where the document has to end to show `content` whole: its bottom, and the padding, border and margin of the body and the root below it. */
function ownHeight(box: DOMRect): number {
    const below = (element: Element, margin: boolean): number => {
        const style = getComputedStyle(element);

        return parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth) + (margin ? parseFloat(style.marginBottom) : 0);
    };

    return box.bottom + window.scrollY + below(document.body, true) + below(document.documentElement, false);
}
