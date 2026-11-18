import { MAX_STAGE_HEIGHT } from './stage-messages.js';

/**
 * Calls `report` with the height of the stage's content whenever it changes, for the view to give the stage's iframe,
 * from 0 to {@link MAX_STAGE_HEIGHT}. Runs in the stage.
 *
 * The height is that of `<html>` laid out as `max-content`, so that it does not follow the iframe's own height through
 * `height: 100%`. It is measured again, once per frame, when the root, the body or an element in the body changes its
 * size, and when the DOM in the body changes: with `html, body { height: 100% }` (as Angular Material sets an app up),
 * the root and the body stay as high as the stage while what is in them grows.
 *
 * Content that follows the stage's height (`body { min-height: 100vh }` with a margin or a padding) is higher than the
 * stage by the same amount at any height; following it would grow the stage without end. Once the stage has taken the
 * height reported last and the content is higher by the same amount as before, that height is not reported: the stage
 * scrolls by that amount, as a browser window would.
 */
export function observeHeight(report: (height: number) => void): void {
    const root = document.documentElement;
    const body = document.body;
    let reported = -1;
    /** By how much the content was higher than the stage at the last measure. */
    let overflow = Number.NaN;
    let queued = false;

    const measure = (): void => {
        const inline = root.style.height;

        queued = false;
        root.style.height = 'max-content';

        const measured = Math.ceil(root.getBoundingClientRect().height);

        root.style.height = inline;

        const viewport = window.innerHeight;
        const over = measured - viewport;
        const followsStage = viewport === reported && over > 0 && over === overflow;

        overflow = over;
        if (followsStage) return;

        const height = Math.min(Math.max(measured, 0), MAX_STAGE_HEIGHT);

        if (height !== reported) {
            reported = height;
            report(height);
        }
    };
    const schedule = (): void => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(measure);
    };
    const sizes = new ResizeObserver(schedule);
    const observeSizes = (): void => {
        sizes.disconnect();
        sizes.observe(root);
        sizes.observe(body);
        for (const element of body.children) sizes.observe(element);
    };

    new MutationObserver((mutations) => {
        if (mutations.some(({ type, target }) => type === 'childList' && target === body)) observeSizes();
        schedule();
    }).observe(body, { childList: true, subtree: true, characterData: true, attributes: true });
    observeSizes();
}
