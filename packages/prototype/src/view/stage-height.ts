import { MAX_STAGE_HEIGHT, MIN_STAGE_HEIGHT } from './stage-messages.js';

/**
 * Calls `report` with the height of the stage's content whenever it changes, for the view to give the stage's iframe,
 * from {@link MIN_STAGE_HEIGHT} to {@link MAX_STAGE_HEIGHT}. Runs in the stage, from the mount on: until then the
 * stage keeps its first height, so that a measure of the empty body cannot shrink it.
 *
 * `content` is the element the prototype is mounted into, a block (`display: flow-root`, so that the margins of what is
 * in it stay in it): it grows with the prototype also where `html` and `body` keep the stage's height (`html, body {
 * height: 100% }`, as Angular Material sets an app up), and also without a change to the DOM (a transition, an image
 * that loads), where an inline host element of a component would not change its box. The height is that of `<html>`
 * laid out as `max-content`, so that it does not follow the iframe's own height through `height: 100%`. It is measured
 * again, once per frame, when the root, the body or `content` change their size, when the DOM in the body changes, and
 * when the stage itself is resized, so that each measure compares the content with the stage's present height.
 *
 * Content that follows the stage's height (`body { min-height: 100vh }` with a margin or a padding) is higher than the
 * stage by the same amount at any height; following it would grow the stage without end. Once the stage has taken the
 * height reported last and the content is higher by the same amount as at the measure before, that height is not
 * reported: the stage scrolls by that amount, as a browser window would.
 */
export function observeHeight(content: HTMLElement, report: (height: number) => void): void {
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

        const height = Math.min(Math.max(measured, MIN_STAGE_HEIGHT), MAX_STAGE_HEIGHT);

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

    for (const target of [root, body, content]) sizes.observe(target);
    new MutationObserver(schedule).observe(body, { childList: true, subtree: true, characterData: true, attributes: true });
    window.addEventListener('resize', schedule);
    schedule();
}
