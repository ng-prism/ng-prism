// What the tests read off a page with a phone in it, from its CSS alone (no browser): the beat's composition and the page that
// measure.mjs measures a state in carry the same rules.
import assert from 'node:assert/strict';

// the first rule of `sel` in the page's CSS, as its px values: '.win' -> { top: 48, width: 390, ... }
export const rulePx = (html, sel) => {
    const body = new RegExp(`${sel.replaceAll('.', '\\.')}\\{([^}]*)\\}`).exec(html)?.[1];
    assert.ok(body, `no rule ${sel}`);
    return Object.fromEntries([...body.matchAll(/(?:^|;)\s*([a-z-]+):(-?[\d.]+)(?:px)?(?=;|$)/g)].map(([, name, n]) => [name, Number(n)]));
};

// where the phone's window stands on the stage: the frame's corner, the screen inside it, the window inside that
export const phoneWindow = (html) => {
    const dev = rulePx(html, '.dev');
    const screen = rulePx(html, '.dev-screen');
    const win = rulePx(html, '.win');
    return { x: dev.left + screen.left + win.left, y: dev.top + screen.top + win.top, w: win.width, h: win.height, frame: dev };
};
