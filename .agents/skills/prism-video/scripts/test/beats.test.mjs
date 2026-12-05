import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, code, sceneCtx, stage, tourCode, typing } from '../lib/beats.mjs';
import { end } from '../lib/cards.mjs';
import { kinetic, slash, split } from '../lib/interstitials.mjs';
import { BASE, esc, n2 } from '../lib/look.mjs';
import { edges as waysOf } from '../lib/space.mjs';
import { phoneWindow, rulePx } from './fixtures/phone.mjs';

const ctx = { state: (ref, wid) => `<div class="ngv"><span id="${wid}-x">${ref}</span></div>` };
const hasSfx = (sfx, want) => sfx.some((s) => s[0] === want[0] && s[1] === want[1] && s[2] === want[2]);

test('app shows each state once', () => {
    const { html } = app({ id: 'a', dur: 6, wins: [['video/btn'], ['video/btn-ghost']], cap: 'One. **Two.**', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }] }, ctx);
    const wins = [...html.matchAll(/<div id="a-w(\d)" class="win"[^>]*>/g)];
    assert.equal(wins.length, 2);
    assert.doesNotMatch(wins[0][0], /opacity:0/);
    assert.match(wins[1][0], /opacity:0/);
    assert.ok(html.includes('video/btn-ghost'));
});

test('app applies a state transform', () => {
    const { html } = app({ id: 'a', dur: 6, wins: [['video/btn', (h) => h.replace('video/btn', 'changed')]], cap: 'x', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }] }, ctx);
    assert.ok(html.includes('changed'));
});

test('clicks bring a ring and a sound', () => {
    const { html, sfx } = app(
        {
            id: 'a',
            dur: 6,
            wins: [['video/btn']],
            cap: 'x',
            cam: [{ t: 0, cx: 960, cy: 540, z: 1 }],
            cur: [
                { t: 0, x: 100, y: 100 },
                { t: 1, x: 200, y: 200 }
            ],
            vis: [0.9, 1.2],
            clicks: [
                { t: 1.4, x: 200, y: 200 },
                { t: 3, x: 300, y: 300 }
            ]
        },
        ctx
    );
    assert.equal([...html.matchAll(/class="rip"/g)].length, 2);
    assert.ok(hasSfx(sfx, ['click', 1.38, 0.6]));
    assert.ok(hasSfx(sfx, ['click', 2.98, 0.6]));
});

// the tweens a scene lays on one element, in script order
const tweens = (html, sel) =>
    html
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith(`tl.fromTo("${sel}",`));
// a pan in ends on its last segment at rest
const LANDS = /"x":0,"z":0,"rotationY":0,"duration":0\.0875,"ease":"none"\}\]/;
const beat = (edges, more) => app({ id: 'a', dur: 6, wins: [['video/btn']], cap: 'x', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }], edges, ...more }, ctx);

test('pans in and out with the film', () => {
    const { html, sfx } = beat({ in: 'pan', out: 'pan' });
    const enter = tweens(html, '#a-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), /"x":-1800/);
    assert.doesNotMatch(html, /blur\(18px\)/);
    // the pan out starts 1.05 s before the end, with the one whoosh of the pan; the pan in adds none
    assert.ok(hasSfx(sfx, ['whoosh', 4.95, 0.4]));
    assert.equal(sfx.filter((s) => s[0].startsWith('whoosh')).length, 1);
    // the caption is gone 0.2 s before the pan out begins
    assert.match(html, /tl\.fromTo\("#a-cap", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 4\.75\);/);
    assert.match(html, /tl\.fromTo\("#a-scrim", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 4\.75\);/);
});

test('a handover or a cut lays no pan', () => {
    for (const edges of [{ in: 'handover', out: 'cut' }, { in: 'none', out: 'none' }, undefined]) {
        const { html, sfx } = beat(edges);
        assert.deepEqual(tweens(html, '#a-enter'), [], JSON.stringify(edges));
        assert.equal(sfx.filter((s) => s[0].startsWith('whoosh')).length, 0);
    }
});

test('a scan builds the styleguide from nothing, so a scene entered by a pan cannot scan', () => {
    const scan = (edges) => beat(edges, { scan: true });
    assert.throws(
        () => scan({ in: 'pan', out: 'none' }),
        /^Error: scene 'a': scan builds the styleguide from nothing; a scene entered by a pan already brings its window \(drop scan or enter it by cut\)$/
    );
    // cut in, handed over to, first or without edges it still scans
    for (const edges of [{ in: 'cut', out: 'pan' }, { in: 'handover', out: 'none' }, { in: 'none', out: 'pan' }, undefined])
        assert.match(scan(edges).html, /id="a-scan"/, JSON.stringify(edges));
});

test('a scan scene a film does not say how to enter is cut in, so it builds; an explicit pan is refused', () => {
    const second = (extra) => waysOf([{ kind: 'app' }, { kind: 'app', scan: true, ...extra }])[1];
    assert.equal(second().in, 'cut');
    assert.match(beat(second(), { scan: true }).html, /id="a-scan"/);
    assert.throws(() => beat(second({ from: 'pan' }), { scan: true }), /scene 'a': scan builds the styleguide from nothing; a scene entered by a pan/);
});

test('a pan in alone arrives from the right and leaves nothing behind', () => {
    const { html, sfx } = beat({ in: 'pan', out: 'cut' });
    const enter = tweens(html, '#a-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), LANDS);
    assert.equal(sfx.length, 0);
});

test('without a pan out the caption still goes 0.2 s before the end', () => {
    for (const out of ['handover', 'cut', 'none']) {
        const { html } = beat({ in: 'pan', out });
        for (const part of ['cap', 'scrim']) assert.match(html, new RegExp(`tl\\.fromTo\\("#a-${part}", \\{"opacity":1\\}, \\{"opacity":0,[^}]*\\}, 5\\.8\\);`), out);
    }
});

test('own time starts when a pan in has landed', () => {
    const { html } = beat({ in: 'pan', out: 'pan' });
    // the caption 0.3 s after the scene stands, the camera set then
    assert.match(html, /tl\.fromTo\("#a-cap \.w", .*, 1\.35\);/);
    assert.match(html, /tl\.fromTo\("#a-cam", .*"duration":0\.01\}, 1\.05\);/);
    // the pans belong to the scene as a whole: at its own start and 1.05 s before its end
    const enter = tweens(html, '#a-enter');
    assert.equal(enter.length, 2);
    assert.match(enter[0], /\}, 0\);$/);
    assert.match(enter[1], /\}, 4\.95\);$/);
    // entered any other way, nothing moves
    for (const way of ['none', 'cut', 'handover']) {
        const still = beat({ in: way, out: 'pan' }).html;
        assert.match(still, /tl\.fromTo\("#a-cap \.w", .*, 0\.3\);/, way);
        assert.match(still, /tl\.fromTo\("#a-cam", .*"duration":0\.01\}, 0\);/, way);
    }
});

test('the sounds of a scene entered by a pan move with its own time, the whoosh does not', () => {
    const clicks = { clicks: [{ t: 1.4, x: 200, y: 200 }] };
    const { sfx } = beat({ in: 'pan', out: 'pan' }, clicks);
    assert.ok(hasSfx(sfx, ['click', 2.43, 0.6]));
    assert.ok(hasSfx(sfx, ['whoosh', 4.95, 0.4]));
    assert.ok(hasSfx(beat({ in: 'cut', out: 'pan' }, clicks).sfx, ['click', 1.38, 0.6]));
});

test('a camera drift ends with the scene, not a pan in later', () => {
    const drift = { cam: [{ t: 0, cx: 960, cy: 540, z: 1, drift: [10, 0, 0] }] };
    // the drift starts when the scene stands and runs for what is left of it
    assert.match(beat({ in: 'pan', out: 'none' }, drift).html, /"duration":4\.95,"ease":"none","immediateRender":false\}, 1\.05\);/);
    assert.match(beat({ in: 'none', out: 'none' }, drift).html, /"duration":6,"ease":"none","immediateRender":false\}, 0\);/);
});

// ---------- the camera's tilt
// Chrome sets text on whole device pixels while the matrix only scales and moves, so a camera that moves a fraction of a pixel a
// frame makes the text hop a pixel every few frames: that reads as flicker (the tour's services beat, 57 to 58.5 s). A hair of
// rotation makes it place the glyphs between the pixels; the camera has it while it moves and is level where it rests, crisp.
const tilts = (html) => [...scriptOf(html).matchAll(/tl\.set\("#a-cam", \{"rotation":([\d.-]+)\}, ([\d.]+)\);/g)].map((m) => [Number(m[2]), Number(m[1])]);
const CAMERA = [
    { t: 0, cx: 960, cy: 540, z: 1, hold: 0.6 },
    { t: 1.9, cx: 700, cy: 400, z: 1.9, hold: 0.95 },
    { t: 4, cx: 960, cy: 400, z: 1.4 }
];

test('the camera is tilted by a hair while it moves and level while it rests', () => {
    const at = tilts(beat({ in: 'none', out: 'none' }, { cam: CAMERA }).html);
    // tilted from the first push (after its 0.6 s hold) to where it lands, level through the second hold, tilted again for the pull back
    assert.deepEqual(
        at.map(([t]) => t),
        [0.6, 1.9, 2.85, 4]
    );
    assert.deepEqual(
        at.map(([, deg]) => deg !== 0),
        [true, false, true, false]
    );
    // a hair: far below what the eye sees (0.01 degrees moves a corner of the stage by 0.3 px), still more than Chrome's threshold
    for (const [, deg] of at.filter(([, d]) => d !== 0)) assert.ok(deg > 0 && deg <= 0.01, `${deg} degrees`);
});

test('a drift keeps the tilt on to the end of the scene, and moves joined to a move stay tilted', () => {
    const drift = [...CAMERA.slice(0, 2), { ...CAMERA[2], drift: [3, 0, 0.005] }];
    const at = tilts(beat({ in: 'none', out: 'none' }, { cam: drift }).html);
    // the pull back runs into the drift without a level frame between them, and nothing turns the tilt off after it
    assert.deepEqual(
        at.map(([t, deg]) => [t, deg !== 0]),
        [
            [0.6, true],
            [1.9, false],
            [2.85, true]
        ]
    );
    // a camera that only drifts is tilted from the start
    assert.deepEqual(
        tilts(beat({ in: 'none', out: 'none' }, { cam: [{ t: 0, cx: 960, cy: 540, z: 1, drift: [0, 0, 0.003] }] }).html).map(([t, deg]) => [t, deg !== 0]),
        [[0, true]]
    );
});

test('a camera at rest is never tilted, and the tilt is counted from when a scene entered by a pan stands', () => {
    assert.deepEqual(tilts(beat({ in: 'none', out: 'none' }).html), []);
    assert.deepEqual(
        tilts(beat({ in: 'pan', out: 'none' }, { cam: CAMERA }).html).map(([t]) => t),
        [1.65, 2.95, 3.9, 5.05]
    );
});

// ---------- the camera's tweens
// HyperFrames' lint (`overlapping_gsap_tweens`) reads two tweens that move the same properties of one element at the same time
// as a mistake, and a tween that overlaps the baseline is one: the phone beat's drift started at 0, the baseline's 0.01 s ran on
// into it. However the keys are laid out, the tweens on the camera follow one another.
const AT = (hold) => ({ cx: 960, cy: 540, z: 1, ...(hold === undefined ? {} : { hold }) });
const LAYOUTS = {
    'a drift on the only key, no hold (the phone beat)': [{ t: 0, cx: 960, cy: 596, z: 1, drift: [0, 0, 0.003] }],
    'a drift on the only key after a hold': [{ t: 0, cx: 960, cy: 596, z: 1, hold: 0.5, drift: [0, 0, 0.003] }],
    'a move that starts with the scene': [
        { t: 0, ...AT() },
        { t: 1.5, cx: 700, cy: 400, z: 1.5 }
    ],
    'a hold that rounds to nothing': [
        { t: 0, ...AT(0.004) },
        { t: 1.5, cx: 700, cy: 400, z: 1.5, drift: [1, 0, 0.004] }
    ],
    'moves back to back and a drift, with and without holds': [
        { t: 0, ...AT(0.4) },
        { t: 1.5, cx: 700, cy: 400, z: 1.5 },
        { t: 3, cx: 800, cy: 400, z: 1.8, hold: 0.7 },
        { t: 4.5, cx: 900, cy: 420, z: 1.4, drift: [3, 0, 0.005] }
    ],
    'an instant jump': [
        { t: 0, ...AT(1) },
        { t: 1, cx: 700, cy: 400, z: 1.5 }
    ],
    'keys not on the 0.01 s grid': [
        { t: 0, ...AT(0.333) },
        { t: 1.717, cx: 700, cy: 400, z: 1.5, hold: 0.123 },
        { t: 2.9, cx: 800, cy: 400, z: 1.2, drift: [1, 1, 0.002] }
    ],
    'a camera at rest': [{ t: 0, ...AT() }]
};
// the windows [from, to] of the tweens a scene lays on one element, in script order (a tween without a duration is a point)
const windowsOf = (html, sel) =>
    tweens(html, sel).map((l) => {
        const at = Number(/, ([\d.]+)\);$/.exec(l)[1]);
        return [at, n2(at + Number(/"duration":([\d.]+)/.exec(l)?.[1] ?? 0))];
    });

for (const [name, cam] of Object.entries(LAYOUTS)) {
    for (const edges of [
        { in: 'none', out: 'none' },
        { in: 'pan', out: 'pan' }
    ]) {
        test(`the camera's tweens follow one another: ${name}, ${edges.in === 'pan' ? 'entered by a pan' : 'cut in'}`, () => {
            const { html } = beat(edges, { cam });
            const all = windowsOf(html, '#a-cam');
            for (let i = 1; i < all.length; i++)
                assert.ok(all[i][0] >= all[i - 1][1], `tween ${i} starts at ${all[i][0]}, before the one ahead of it ends (${all[i - 1][1]})`);
            // the first pose is laid at once, by one tween, at the scene's own start
            const baseline = tweens(html, '#a-cam').filter((l) => !l.includes('"immediateRender":false'));
            assert.equal(baseline.length, 1);
            assert.match(baseline[0], new RegExp(`, ${edges.in === 'pan' ? '1\\.05' : '0'}\\);$`));
            // the tilt is on exactly while the camera moves: the tweens of a move or a drift, the baseline and instant jumps not counted
            const from = edges.in === 'pan' ? 1.05 : 0;
            const moves = all.slice(1).filter(([a, b]) => b > a);
            const joined = moves.reduce(
                (spans, [a, b]) => (spans.length && spans[spans.length - 1][1] >= a ? [...spans.slice(0, -1), [spans[spans.length - 1][0], b]] : [...spans, [a, b]]),
                []
            );
            const events = tilts(html);
            const tilted = [];
            for (const [t, deg] of events) {
                if (deg !== 0) tilted.push([t, 6]);
                else tilted[tilted.length - 1][1] = t;
            }
            assert.deepEqual(tilted, joined, `the tilt follows the moves (the scene's own time starts at ${from})`);
        });
    }
}

test('keys that cannot be laid out without overlap are refused', () => {
    // a key that comes before the one ahead of it has left
    assert.throws(
        () =>
            beat(
                { in: 'none', out: 'none' },
                {
                    cam: [
                        { t: 0, ...AT(2) },
                        { t: 1, cx: 700, cy: 400, z: 1.5 }
                    ]
                }
            ),
        /scene 'a': .*key 1/
    );
    // a drift after the scene's own time has run out
    assert.throws(() => beat({ in: 'none', out: 'none' }, { cam: [{ t: 0, ...AT(7), drift: [0, 0, 0.004] }] }), /scene 'a': .*drift/);
});

test('a hold below 0 is refused: the move would start before its key, over the move that reaches it', () => {
    const cam = (...keys) => ({ cam: keys });
    const to = { t: 2, cx: 700, cy: 400, z: 1.5 };
    const edges = { in: 'none', out: 'none' };
    // on the first key the move would start before 0; on a later one it would start inside the move before it (that one ends at 2 s)
    assert.throws(() => beat(edges, cam({ t: 0, ...AT(-0.5) }, to)), /scene 'a': camera key 0: hold must be seconds, 0 or more \(got -0\.5\)/);
    assert.throws(
        () => beat(edges, cam({ t: 0, ...AT(0) }, { ...to, hold: -1 }, { t: 4, cx: 960, cy: 540, z: 1 })),
        /scene 'a': camera key 1: hold must be seconds, 0 or more \(got -1\)/
    );
    // the last key's drift starts after its hold: before its t with a negative one
    assert.throws(() => beat(edges, cam({ t: 1, ...AT(-0.2), drift: [0, 0, 0.004] })), /scene 'a': camera key 0: hold must be seconds, 0 or more/);
    // what is not a number of seconds is no hold either
    for (const hold of [Number.NaN, '1', null]) assert.throws(() => beat(edges, cam({ t: 0, ...AT(hold) }, to)), /camera key 0: hold must be seconds/, String(hold));
    // 0, and no hold, are fine
    assert.doesNotThrow(() => beat(edges, cam({ t: 0, ...AT(0) }, to)));
    assert.doesNotThrow(() => beat(edges, cam({ t: 0, ...AT(undefined) }, to)));
});

// ---------- a beat on a phone
const onPhone = (more) => beat({ in: 'none', out: 'none' }, { wins: [['phone/ph-btn']], device: 'phone', ...more });
// a scene's timeline script, which is what the camera, the cursor and the pans are made of
const scriptOf = (html) => /const tl = gsap\.timeline[^\n]*\n([\s\S]*?)window\.__timelines/.exec(html)[1];

test('a phone beat frames its window', () => {
    const { html } = onPhone();
    // the frame holds the window; the window is the lifted page at its size and stands nowhere near the desktop window's place
    assert.match(html, /<div class="dev" id="a-dev"/);
    assert.ok(html.indexOf('id="a-dev"') < html.indexOf('id="a-w0"'), 'the window is inside the frame');
    assert.match(html, /<div id="a-w0" class="win" /);
    const win = rulePx(html, '.win');
    assert.deepEqual([win.width, win.height], [390, 844]);
    assert.doesNotMatch(html, /top:90px;left:240px/);
    assert.doesNotMatch(html, /width:1440px/);
    // the lifted CSS still finds its fonts and logo on the window, and its transitions stay stopped
    assert.match(html, /\.win\{--sans:'Inter Prism';--mono:'JBM Prism';--ngp-logo:url\('assets\/img\/symbol\.png'\);/);
    assert.match(html, /\.win \*,\.win \*::before,\.win \*::after\{transition:none!important;animation:none!important\}/);
    // a device carries the 22.7 phone's look: the island, the time, the battery
    for (const part of ['dev-island', 'dev-time', 'dev-batt']) assert.match(html, new RegExp(`class="${part}"`));
});

test('a phone stands in the middle of the stage', () => {
    const at = phoneWindow(onPhone().html);
    // 22.7's body: 418 px wide with a 14 px bezel; the status bar's 48 px sit above the lifted page, which stays whole
    assert.deepEqual([at.frame.width, at.frame.height], [418, 920]);
    assert.deepEqual([at.frame.left + at.frame.width / 2, at.frame.top + at.frame.height / 2], [960, 540]);
    assert.deepEqual(at, { x: 765, y: 142, w: 390, h: 844, frame: at.frame });
});

test('a desktop beat keeps its window and the arrow, a phone beat has neither', () => {
    const desktop = beat({ in: 'none', out: 'none' }, { cur: [{ t: 0, x: 1, y: 2 }] }).html;
    assert.ok(desktop.includes(BASE));
    assert.match(BASE, /\.win\{[^}]*top:90px;left:240px;width:1440px;height:900px/);
    assert.doesNotMatch(desktop, /class="dev"|dev-island|cur-t/);
    assert.match(desktop, /<svg viewBox="0 0 24 24">/);
    const phone = onPhone({ cur: [{ t: 0, x: 1, y: 2 }] }).html;
    assert.ok(!phone.includes(BASE));
    assert.doesNotMatch(phone, /<svg viewBox="0 0 24 24">/);
});

test('a finger taps where a pointer would click on a phone', () => {
    const { html } = onPhone({ cur: [{ t: 0, x: 1, y: 2 }] });
    // 22.7's touch point: a 58 px disc of the text colour, centred on where it touches, in the cursor's place
    assert.match(html, /<div class="cur-p" id="a-curp"><div class="cur-t"><\/div><\/div>/);
    const touch = rulePx(html, '.cur-t');
    assert.deepEqual([touch.left, touch.top, touch.width, touch.height], [-29, -29, 58, 58]);
});

test('everything a beat does works the same on a phone, in stage px', () => {
    const more = {
        cam: [
            { t: 0, cx: 960, cy: 540, z: 1 },
            { t: 2, cx: 900, cy: 500, z: 1.6, drift: [4, 0, 0] }
        ],
        cur: [
            { t: 0, x: 800, y: 300 },
            { t: 1, x: 900, y: 400 }
        ],
        clicks: [{ t: 1.4, x: 900, y: 400 }],
        his: [{ name: 'tog', box: { x: 780, y: 380, w: 60, h: 40 }, at: 1.2 }],
        fades: [{ win: 1, at: 2 }],
        wins: [['phone/a'], ['phone/b']],
        light: [1, 2]
    };
    for (const edges of [{ in: 'pan', out: 'pan' }, { in: 'cut', out: 'none' }, undefined]) {
        const desktop = beat(edges, more);
        const phone = beat(edges, { ...more, device: 'phone' });
        assert.equal(scriptOf(phone.html), scriptOf(desktop.html), JSON.stringify(edges));
        assert.deepEqual(phone.sfx, desktop.sfx);
    }
    // the frame is closed again before the highlight, the ripples and the cursor, which stand in the camera's space beside it
    const { html } = beat(undefined, { ...more, device: 'phone' });
    const frame = html.slice(html.indexOf('<div class="dev"'), html.indexOf('<div class="hi"'));
    assert.equal(frame.match(/<div\b/g).length, frame.match(/<\/div>/g).length);
    assert.ok(html.indexOf('id="a-w1"') < html.indexOf('<div class="hi"') && html.indexOf('<div class="hi"') < html.indexOf('id="a-rip0"'));
});

test('a click on a phone lands inside the phone window', () => {
    const at = phoneWindow(onPhone().html);
    const aim = { x: at.x + at.w / 2, y: at.y + 120 };
    const { html } = onPhone({ cur: [{ t: 0, ...aim }], clicks: [{ t: 1.4, ...aim }] });
    const [, x, y] = /tl\.set\("#a-rip0", \{"x":(-?[\d.]+),"y":(-?[\d.]+)\}, 0\);/.exec(html).map(Number);
    assert.ok(x > at.x && x < at.x + at.w && y > at.y && y < at.y + at.h, `(${x}, ${y}) is not in the window`);
    assert.deepEqual([x, y], [aim.x, aim.y]);
});

test('a phone is the only device, and its window has no scan', () => {
    assert.throws(() => onPhone({ device: 'tablet' }), /^Error: scene 'a': unknown device 'tablet' \(phone\)$/);
    assert.throws(() => onPhone({ scan: true }), /^Error: scene 'a': scan builds the desktop window from nothing; a phone has none \(drop scan\)$/);
});

test('stage counts a scene from when it stands', () => {
    const { tl, s, own } = stage({ in: 'pan', out: 'pan' }, 6);
    assert.equal(own, 4.95);
    tl.ft('#a', { x: 1 }, { x: 2 }, 0.3);
    tl.abs.ft('#b', { x: 1 }, { x: 2 }, 0.3);
    s.add('click', 0.3, 0.6);
    s.abs.add('whoosh', 0.3, 0.4);
    assert.match(tl.toString(), /"#a", .*, 1\.35\);\n\s*tl\.fromTo\("#b", .*, 0\.3\);$/);
    assert.deepEqual(s.list, [
        ['click', 1.35, 0.6],
        ['whoosh', 0.3, 0.4]
    ]);
    assert.equal(stage({ in: 'none', out: 'pan' }, 6).own, 6);
});

test('interstitials travel too', () => {
    const { html } = kinetic({ id: 's3', dur: 3, text: 'Fast. **Really fast.**', edges: { in: 'pan', out: 'none' } });
    assert.match(html, /"x":1800/);
    assert.match(html, /"y":7/);
    assert.doesNotMatch(html, /blur\(18px\)/);
});

test('interstitials and the end card start their own animation when a pan in has landed', () => {
    const edges = { in: 'pan', out: 'none' };
    // kinetic: the first word 0.25 s after it stands, the impact at the landing of the last
    const k = kinetic({ id: 's3', dur: 3, text: 'Fast. **Really fast.**', edges });
    assert.match(k.html, /"stagger":0\.14,"ease":"expo\.out"\}, 1\.3\);/);
    assert.ok(hasSfx(k.sfx, ['impact-bass-1', 1.74, 0.55]));
    assert.match(kinetic({ id: 's3', dur: 3, text: 'Fast. **Really fast.**' }).html, /"stagger":0\.14,"ease":"expo\.out"\}, 0\.25\);/);
    // slash: the chip drops 0.05 s after it stands
    const a = slash({ id: 's1', dur: 3, chip: 'button.stories.ts', head: 'No **story files.**', edges });
    assert.match(a.html, /tl\.fromTo\("#s1-all \.i-chip", .*, 1\.1\);/);
    assert.ok(hasSfx(a.sfx, ['impact-bass-1', 2.09, 0.55]));
    // split: the caption at 0.62 s, and without a pan out it goes 0.2 s before the end
    const b = split({ id: 's2', dur: 3, outs: [['Primary', 'background:#2563eb']], cap: 'One. **Every state.**', edges });
    assert.match(b.html, /tl\.fromTo\("#s2-cap \.w", .*, 1\.67\);/);
    assert.match(b.html, /tl\.fromTo\("#s2-cap", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 2\.8\);/);
    // the end card: the first shard flies in 0.05 s after it stands, with its whoosh, the next ones 0.08 s apart
    const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };
    const e = end({ id: 'e', dur: 5.5, command: 'ng add x', word, edges });
    assert.match(e.html, /tl\.fromTo\("#e-s0", .*, 1\.1\);/);
    assert.match(e.html, /tl\.fromTo\("#e-s2", .*, 1\.26\);/);
    assert.ok(hasSfx(e.sfx, ['whoosh', 1.1, 0.3]));
});

test('code types its line at 34 cps', () => {
    const src = ['@Showcase({', "    title: 'Field',", 'template: \'<input uiInput placeholder="x" />\'', '})'];
    const line = "    inputs: { label: 'E-Mail' } },";
    const { html } = code(
        {
            id: 'c',
            dur: 7,
            file: 'field.component.ts',
            src: [...src, line],
            typedLine: 4,
            t0: 1.4,
            cap: 'Compose. **Compiled.**',
            win: { states: ['video/compose-before', 'video/compose-after'], after: 3.45 },
            veil: true
        },
        ctx
    );
    assert.equal(line.trimStart().length, 30);
    const typed = 'abcdefghijklmnopqrstuvwxyz01234567';
    const { html: h34 } = code({ id: 'd', dur: 7, file: 'f.ts', src: [typed], typedLine: 0, t0: 1, cap: 'x', veil: false }, ctx);
    assert.match(h34, /"duration":1,"ease":"steps\(34\)"/);
    // highlight spans never nest, so a line's text ends at the first </span></span>
    const lines = [...html.matchAll(/id="c-i\d+">(.*?)<\/span><\/span>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
    assert.deepEqual(
        lines,
        [...src, line].map((l) => esc(l))
    );
    assert.match(html, /class="k-veil"/);
    assert.match(html, /id="c-w1" class="win"[^>]*opacity:0/);
});

test('code keeps its glow off a light window', () => {
    const card = (veil) => code({ id: 'c', dur: 7, file: 'f.ts', src: ['x'], typedLine: 0, t0: 1, cap: 'x', veil }, ctx).html;
    assert.match(card(true), /class="k-glow"/);
    assert.doesNotMatch(card(false), /class="k-glow"/);
    assert.doesNotMatch(card(false), /#c-glow/);
});

test('tourCode types its block', () => {
    const { html, sfx } = tourCode(
        { id: 't', dur: 10, file: 'button.component.ts', src: ['@Showcase({', "    title: 'Button'", '})'], typed: 3, t0: 1.4, seconds: 2, cap: 'Annotate **it.**' },
        ctx
    );
    assert.match(html, /window\.__timelines\["t"\]/);
    assert.ok(sfx.some((s) => s[0] === 'typing'));
});

const tour = (edges) =>
    tourCode({
        id: 't',
        dur: 10,
        file: 'button.component.ts',
        src: ['@Showcase({', "    title: 'Button'", '})'],
        typed: 3,
        t0: 1.4,
        seconds: 2,
        cap: 'Annotate **it.**',
        edges
    });

test('typing schedules a block key by key, each line without its indentation', () => {
    const t = typing(['@Showcase({', "    title: 'Button'", '})', 'class A {}'], 3, 1.4, 2);
    assert.deepEqual(t.typed, ['@Showcase({', "title: 'Button'", '})']);
    // 11 + 15 + 2 characters and the two line breaks, which are keys too
    assert.equal(t.N, 30);
    assert.deepEqual(t.starts, [0, 12, 28]);
    assert.equal(t.cps, 15);
    assert.equal(t.tAt(0), 1.4);
    assert.equal(t.tAt(15), 2.4);
    assert.equal(t.end, 1.4 + 2);
    // its sound: a chunk every 1.5 s of the typing, the last one as long as what is left
    assert.equal(t.sounds.length, 2);
    assert.deepEqual(t.sounds[0], { name: 'typing', at: 1.4, volume: 0.32, dur: 1.5 });
    assert.equal(t.sounds[1].at, 1.4 + 1.5);
    assert.ok(Math.abs(t.sounds[1].dur - 0.5) < 1e-9);
});

test('tourCode opens each line when typing() says its first key lands', () => {
    const src = ['@Showcase({', "    title: 'Button'", '})'];
    const sched = typing(src, 3, 1.4, 2);
    const { html } = tour(undefined);
    sched.typed.forEach((l, i) => {
        const [tween] = tweens(html, `#t-i${i}`);
        assert.match(tween, new RegExp(`"duration":${n2(l.length / sched.cps)},"ease":"steps\\(${l.length}\\)"\\}, ${n2(sched.tAt(sched.starts[i]))}\\);$`), `line ${i}`);
    });
});

test('tourCode keeps its flash and its own exit without pans', () => {
    for (const edges of [undefined, { in: 'cut', out: 'cut' }, { in: 'none', out: 'none' }]) {
        const { html, sfx } = tour(edges);
        assert.match(html, /id="t-in"/, JSON.stringify(edges));
        assert.match(html, /blur\(12px\)/);
        assert.deepEqual(tweens(html, '#t-enter'), []);
        assert.ok(hasSfx(sfx, ['whoosh', 9.6, 0.4]));
    }
});

test('tourCode travels instead of its flash and its exit when it has pans', () => {
    const { html, sfx } = tour({ in: 'pan', out: 'pan' });
    assert.doesNotMatch(html, /id="t-in"/);
    assert.doesNotMatch(html, /blur\(12px\)/);
    const enter = tweens(html, '#t-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), /"x":-1800/);
    assert.ok(hasSfx(sfx, ['whoosh', 8.95, 0.4]));
    assert.equal(sfx.filter((s) => s[0] === 'whoosh').length, 1);
    // card and glow sit in the wrapper that travels
    assert.match(html, /id="t-enter"[^>]*>\s*<div class="t-glow"/);
});

test('tourCode counts its own time from when it stands, and its end from the end', () => {
    const { html, sfx } = tour({ in: 'pan', out: 'cut' });
    // the card comes in 0.12 s after the scene stands, and drifts for what is left of it
    assert.match(html, /tl\.fromTo\("#t-card", .*"ease":"expo\.out"\}, 1\.17\);/);
    assert.match(html, /"duration":6\.45,"ease":"none","immediateRender":false\}, 2\.15\);/);
    // its exit and the sound at the end stay where the end of the scene is
    assert.match(html, /blur\(12px\)[^\n]*\}, 9\.55\);/);
    assert.ok(hasSfx(sfx, ['whoosh', 9.6, 0.4]));
    // typing starts 1.4 s after it stands
    assert.ok(hasSfx(sfx, ['typing', 2.45, 0.32]));
    assert.ok(hasSfx(tour({ in: 'cut', out: 'cut' }).sfx, ['typing', 1.4, 0.32]));
});

test('tourCode drops the flash after a handover, and its exit only for a pan out', () => {
    assert.doesNotMatch(tour({ in: 'handover', out: 'cut' }).html, /id="t-in"/);
    assert.match(tour({ in: 'pan', out: 'cut' }).html, /blur\(12px\)/);
});

test('interstitials register their timeline', () => {
    for (const { html } of [
        slash({ id: 's1', dur: 1.9, chip: 'button.stories.ts', head: 'No **story files.**' }),
        split({
            id: 's2',
            dur: 2.7,
            outs: [
                ['Primary', 'background:#2563eb;color:#fff'],
                ['Ghost', 'background:#0e1524']
            ],
            cap: 'One. **Every state.**'
        }),
        kinetic({ id: 's3', dur: 2, text: 'Fast. **Really fast.**' })
    ]) {
        const id = html.match(/data-composition-id="([^"]+)"/)[1];
        assert.ok(html.includes(`window.__timelines["${id}"] = tl`), id);
    }
});

test('sceneCtx finds measured marks and names a missing one', () => {
    const c = sceneCtx({ btn: { b: { x: 10, y: 20, w: 30, h: 40 } } });
    assert.deepEqual(c.box('btn.b'), { x: 10, y: 20, w: 30, h: 40 });
    assert.deepEqual(c.mid(c.box('btn.b'), 5), { x: 30, y: 40 });
    assert.throws(() => c.box('btn.nope'), /btn\.nope/);
    assert.deepEqual(sceneCtx(null).box('btn.nope'), { x: 0, y: 0, w: 0, h: 0 });
});

test('a code card can hide what its line adds in the state before', () => {
    const { html } = code(
        {
            id: 'c',
            dur: 7,
            file: 'f.ts',
            src: ['a'],
            typedLine: 0,
            t0: 1,
            cap: 'x',
            win: { states: [['video/compose', (h) => h.replace('<span', '<span style="opacity:0"')], 'video/compose'], after: 3 }
        },
        ctx
    );
    assert.match(html, /id="c-w0" class="win"[^>]*><div class="ngv"><span style="opacity:0" id="c-w0-x">/);
    assert.match(html, /id="c-w1" class="win"[^>]*><div class="ngv"><span id="c-w1-x">/);
});

const card = (extra) => code({ id: 'c', dur: 8, file: 'f.ts', t0: 1.4, cap: 'x', typedLine: 0, ...extra }, ctx);

test('a code card fades its window when the line is typed', () => {
    const typed = 'x'.repeat(34);
    const { html } = card({ src: [typed], win: { states: ['video/a', 'video/a'] } });
    // typed from 1.4 s for 1 s, the window follows 0.1 s later
    assert.match(html, /tl\.fromTo\("#c-w1", \{"opacity":0\}, \{"opacity":1,[^}]*\}, 2\.5\);/);
});

test('a code card hides what its line adds in the window before', () => {
    const { html } = card({ src: ['a'], win: { states: ['video/a', 'video/a'], hide: ['[data-v=field]'] } });
    assert.match(html, /#c-w0 \[data-v=field\]\{opacity:0!important\}/);
    assert.doesNotMatch(html, /#c-w1 \[data-v=field\]/);
});

test('the fade on the right only comes with a line too long for the card', () => {
    assert.doesNotMatch(card({ src: ['short line'] }).html, /class="k-fade"/);
    assert.match(card({ src: ['x'.repeat(80)] }).html, /class="k-fade"/);
});

test('a code card travels', () => {
    const { html, sfx } = card({ src: ['a'], edges: { in: 'pan', out: 'pan' } });
    const enter = tweens(html, '#c-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), /"x":-1800/);
    assert.ok(hasSfx(sfx, ['whoosh', 6.95, 0.4]));
    assert.doesNotMatch(html, /blur\(18px\)/);
});

test('slash and split travel and keep their own animation', () => {
    const edges = { in: 'pan', out: 'pan' };
    const a = slash({ id: 's1', dur: 3, chip: 'button.stories.ts', head: 'No **story files.**', edges });
    const b = split({ id: 's2', dur: 3, outs: [['Primary', 'background:#2563eb']], cap: 'One. **Every state.**', edges });
    for (const [id, { html, sfx }] of [
        ['s1', a],
        ['s2', b]
    ]) {
        // the thud's jolts sit on the same element
        const all = tweens(html, `#${id}-all`).filter((l) => l.includes('rotationY'));
        assert.match(all[0], /"x":1800/, id);
        assert.match(all.at(-1), /"x":-1800/, id);
        assert.ok(hasSfx(sfx, ['whoosh', 1.95, 0.4]), id);
        assert.doesNotMatch(html, /blur\(18px\)/, id);
    }
    // the chip's cut and the slash stay
    assert.match(a.html, /"scaleX":1/);
    // split's caption is faded once, by the pan: it does not fade it a second time itself
    assert.equal(b.html.split('\n').filter((l) => l.includes('"#s2-cap", {"opacity":1}')).length, 1);
});

test('split fades its caption itself when no pan carries it away', () => {
    const { html } = split({ id: 's2', dur: 3, outs: [['Primary', 'background:#2563eb']], cap: 'One. **Every state.**', edges: { in: 'cut', out: 'cut' } });
    assert.match(html, /tl\.fromTo\("#s2-cap", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 2\.8\);/);
    assert.deepEqual(tweens(html, '#s2-all'), []);
});

test('the end card travels in', () => {
    const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };
    const spec = { id: 'e', dur: 5.5, command: 'ng add x', word };
    const { html } = end({ ...spec, edges: { in: 'pan', out: 'none' } });
    // the shine tweens the same element
    const all = tweens(html, '#e-all').filter((l) => l.includes('rotationY'));
    assert.match(all[0], /"x":1800/);
    assert.match(all.at(-1), LANDS);
    assert.match(html, /<div class="persp"><div class="fill l-all" id="e-all"/);
    assert.deepEqual(
        tweens(end(spec).html, '#e-all').filter((l) => l.includes('rotationY')),
        []
    );
});

test('no beat or interstitial paints its own ground: the film has one layer for it', () => {
    const edges = { in: 'pan', out: 'pan' };
    const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };
    const made = {
        app: beat(edges).html,
        code: card({ src: ['a'], edges, win: { states: ['video/a', 'video/b'] } }).html,
        tourCode: tour(edges).html,
        slash: slash({ id: 's1', dur: 3, chip: 'button.stories.ts', head: 'No **story files.**', edges }).html,
        split: split({ id: 's2', dur: 3, outs: [['Primary', 'background:#2563eb']], cap: 'One. **Every state.**', edges }).html,
        kinetic: kinetic({ id: 's3', dur: 3, text: 'Fast. **Really fast.**', edges }).html,
        end: end({ id: 'e', dur: 5.5, command: 'ng add x', word, edges }).html
    };
    for (const [kind, html] of Object.entries(made)) assert.doesNotMatch(html, /class="ground"|\.ground\{/, kind);
});
