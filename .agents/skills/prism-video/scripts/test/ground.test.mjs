import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { app } from '../lib/beats.mjs';
import { GLOWS, camFromKnots, cameraPath, glowTransform, groundComposition, sampleKnots } from '../lib/ground.mjs';
import { layout } from '../lib/mix.mjs';
import { PAN, ease } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

// "translate(Xpx, Ypx) scale(S)" as numbers
const parse = (css) => {
    const m = css.match(/^translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)$/);
    assert.ok(m, css);
    return { x: Number(m[1]), y: Number(m[2]), s: Number(m[3]) };
};
const REST = { x: 0, y: 0, z: 1, pan: 0 };
// The stretch of the stage's x a cloud really covers, [left, right]: CSS maps a point p to O + T + S(p - O) for translate(T)
// scale(S) around the stage's centre O, so the cloud's centre shows at 960 + T + S(home - 960) and its radius at S·r.
const shown = (g, cam, t) => {
    const { x, s } = parse(glowTransform(g, cam, t));
    const c = 960 + x + s * (g.x * 19.2 - 960);
    return [c - s * g.r, c + s * g.r];
};
const centre = (g, cam, t) => {
    const [left, right] = shown(g, cam, t);
    return (left + right) / 2;
};
// a sliver of a px is rounding of the transform, not a cloud in view
const SLIVER = 0.05;

const KEY = { t: 0, cx: 960, cy: 540, z: 1 };
// title, cut, a, pan, b, pan, end: pans at 10.55 and 15.5, each 1.05 s
const FILM = [
    { id: 'title', kind: 'title', dur: 5.6 },
    { id: 'a', kind: 'app', dur: 6, cam: [KEY] },
    { id: 'b', kind: 'app', dur: 6, cam: [KEY] },
    { id: 'end', kind: 'end', dur: 5.5 }
];
const place = (scenes) => layout(scenes, { logo: 3.42 });
const pathOf = (scenes, heroCams) => {
    const { total, scenes: placed } = place(scenes);
    return { total, placed, at: cameraPath(placed, scenes, heroCams) };
};

test('the glows are the five clouds of the approved background', () => {
    assert.equal(GLOWS.length, 5);
    assert.deepEqual(
        GLOWS.map((g) => g.k),
        [0.22, 0.4, 0.12, 0.6, 0.7]
    );
    assert.deepEqual(
        GLOWS.map((g) => g.r),
        [672, 710, 960, 440, 400]
    );
    for (const g of GLOWS) for (const key of ['x', 'y', 'r', 'c', 'a', 'k', 'dx', 'dy', 'ph']) assert.ok(g[key] !== undefined, `${key} of ${JSON.stringify(g)}`);
});

test('a pan shifts the glows by their depth', () => {
    const g = GLOWS.find((x) => x.k === 0.4);
    const before = parse(glowTransform(g, REST, 3)).x;
    const mid = parse(glowTransform(g, { ...REST, pan: 900 }, 3)).x;
    // halfway through a pan: -900 · 0.4 · 0.25
    near(mid - before, -90, 0.011);
    // the camera's own move takes the whole depth, the pan only a quarter of it
    near(parse(glowTransform(g, { ...REST, x: 100 }, 3)).x - before, -40, 0.011);
    near(parse(glowTransform(g, { ...REST, y: 50 }, 3)).y - parse(glowTransform(g, REST, 3)).y, -20, 0.011);
});

test('the zoom takes the camera move along: the move is made in the plane that is scaled', () => {
    const g = GLOWS.find((x) => x.k === 0.4);
    // z 2 at depth 0.4 scales by 1.4, and the cloud's own move of -100·0.4 shows 1.4 times as long (and the same in y)
    const at = (cam) => parse(glowTransform({ ...g, dx: 0, dy: 0 }, { ...REST, z: 2, ...cam }, 0));
    near(at({ x: 100 }).x - at({}).x, -56, 0.011);
    near(at({ y: 50 }).y - at({}).y, -28, 0.011);
    near(at({ pan: 900 }).x - at({}).x, -126, 0.011);
});

test('a camera push scales the near glows more', () => {
    const scale = (k) => parse(glowTransform({ ...GLOWS[0], k }, { ...REST, z: 1.5 }, 0)).s;
    assert.equal(scale(0.6), 1.3);
    assert.equal(scale(0.12), 1.06);
    assert.equal(parse(glowTransform(GLOWS[0], REST, 0)).s, 1);
});

test('the glows drift with the film time', () => {
    const g = GLOWS[1];
    assert.notEqual(glowTransform(g, REST, 0), glowTransform(g, REST, 2));
    // a pure function: the same time draws the same
    assert.equal(glowTransform(g, REST, 7.25), glowTransform(g, REST, 7.25));
});

test('a glow that leaves one side comes back on the other, off screen', () => {
    for (const g of GLOWS) {
        const still = { ...g, dx: 0, dy: 0 };
        const period = 1920 + 2 * g.r;
        // far past the left edge: wherever the pan has taken it, it stands between -r and 1920 + r
        for (let pan = 0; pan <= 40 * PAN.gap; pan += 137) {
            const c = centre(still, { ...REST, pan }, 0);
            assert.ok(c >= -g.r - 0.01 && c < 1920 + g.r + 0.01, `${g.k}: ${c} at pan ${pan}`);
        }
        // the pan that takes its centre 0.01 px past -r (its right edge just left of the stage) ...
        const pushed = (over) => (g.r + over + g.x * 19.2) / (g.k * 0.25);
        const c = centre(still, { ...REST, pan: pushed(0.01) }, 0);
        // ... brings it back with its left edge just right of the stage
        assert.ok(c - g.r >= 1920 - 0.05, `${g.k} re-enters at ${c - g.r}`);
        assert.ok(c - g.r <= 1920 + 0.05, `${g.k} re-enters at ${c - g.r}`);
        // and three whole periods further, the same
        near(centre(still, { ...REST, pan: pushed(0.01 + 3 * period) }, 0), c, 0.02);
        // a glow far past (a long film) is somewhere in view or off screen, never lost
        const far = centre(still, { ...REST, pan: pushed(700) }, 0);
        assert.ok(far >= -g.r && far < 1920 + g.r, `${g.k} far past: ${far}`);
    }
});

// The cloud's place in the plane that the zoom scales moves with the camera: -cam.x·k -cam.pan·k/4. These are the cameras
// that put it `over` px past the left seam (-r) or past the right seam (1920 + r), z being the camera's zoom.
const pastLeft = (g, z, over) => ({ ...REST, z, pan: (g.r + over + g.x * 19.2) / (g.k * 0.25) });
const pastRight = (g, z, over) => ({ ...REST, z, x: (g.x * 19.2 - 1920 - g.r - over) / g.k });

test('a cloud is out of sight on both sides of its wrap, at every zoom', () => {
    for (const z of [1, 1.5, 2, 2.5]) {
        for (const g of GLOWS) {
            const still = { ...g, dx: 0, dy: 0 };
            const what = `k ${g.k} at z ${z}`;
            // leaving to the left: just before the seam its right edge is off the stage's left edge, just after it the
            // cloud is back with its left edge off the stage's right edge
            const [, leaves] = shown(still, pastLeft(g, z, -0.01), 0);
            const [returns] = shown(still, pastLeft(g, z, 0.01), 0);
            assert.ok(leaves <= SLIVER, `${what} leaves with its right edge at ${leaves}`);
            assert.ok(returns >= 1920 - SLIVER, `${what} returns with its left edge at ${returns}`);
            // and the other way round, pushed to the right
            const [, enters] = shown(still, pastRight(g, z, 0.01), 0);
            const [goes] = shown(still, pastRight(g, z, -0.01), 0);
            assert.ok(enters <= SLIVER, `${what} comes back at the left with its right edge at ${enters}`);
            assert.ok(goes >= 1920 - SLIVER, `${what} leaves to the right with its left edge at ${goes}`);
        }
    }
});

test('a glow in view does not jump, at any zoom', () => {
    for (const z of [1, 1.5, 2, 2.5]) {
        for (const g of GLOWS) {
            const still = { ...g, dx: 0, dy: 0 };
            let last = shown(still, { ...REST, z }, 0);
            // the camera pans on for 12 pans: between two samples a cloud moves a few px, and only a wrap, from off the
            // stage's left edge to off its right edge, a whole stretch of the plane. The samples are 10 px of pan apart,
            // so the last one before a seam may stand a few px (at most 10 · 1/4 · k · S) inside it.
            const step = 5;
            for (let pan = 10; pan <= 12 * PAN.gap; pan += 10) {
                const now = shown(still, { ...REST, z, pan }, 0);
                if (Math.abs(now[0] - last[0]) > 100) {
                    assert.ok(last[1] <= step && now[0] >= 1920 - step, `k ${g.k} at z ${z}: [${last}] to [${now}] at pan ${pan}`);
                }
                last = now;
            }
        }
    }
});

test('a film without a camera holds still, and the pans add up', () => {
    const { at } = pathOf(FILM);
    assert.deepEqual(at(0), REST);
    assert.deepEqual(at(3), REST);
    // a to b at 10.55, b to the end card at 15.5
    assert.equal(at(10.55).pan, 0);
    near(at(10.55 + PAN.dur / 2).pan, PAN.gap / 2);
    assert.equal(at(10.55 + PAN.dur).pan, PAN.gap);
    assert.equal(at(13).pan, PAN.gap);
    near(at(15.5 + PAN.dur / 4).pan, PAN.gap + PAN.gap * ease(0.25));
    assert.equal(at(21).pan, 2 * PAN.gap);
});

test('the pan is continuous where one lands and the next starts', () => {
    const { at, total } = pathOf(FILM);
    let last = at(0).pan;
    for (let t = 0; t <= total; t += 0.01) {
        const pan = at(t).pan;
        assert.ok(pan >= last - 1e-9, `${t} runs back`);
        assert.ok(pan - last < 70, `${t} jumps by ${pan - last}`);
        last = pan;
    }
});

test('outside the film the camera stays at its edge', () => {
    const { at, total } = pathOf(FILM);
    assert.deepEqual(at(-3), at(0));
    assert.deepEqual(at(total + 4), at(total));
});

// the camera of an app beat as its own timeline lays it: the cam tweens, replayed at a time of the timeline
function replay(html, id, time) {
    const tweens = html
        .split('\n')
        .map((l) => l.trim().match(new RegExp(`^tl\\.fromTo\\("#${id}-cam", (\\{[^}]*\\}), (\\{[^}]*\\}), ([\\d.]+)\\);$`)))
        .filter(Boolean)
        .map((m) => ({ from: JSON.parse(m[1]), to: JSON.parse(m[2]), at: Number(m[3]) }));
    let v = tweens[0].from;
    for (const tw of tweens) {
        if (time < tw.at) break;
        const d = tw.to.duration;
        if (time >= tw.at + d) v = { x: tw.to.x, y: tw.to.y, scale: tw.to.scale };
        else {
            const p = tw.to.ease === 'power3.inOut' ? ease((time - tw.at) / d) : (time - tw.at) / d;
            v = { x: tw.from.x + (tw.to.x - tw.from.x) * p, y: tw.from.y + (tw.to.y - tw.from.y) * p, scale: tw.from.scale + (tw.to.scale - tw.from.scale) * p };
        }
    }
    return { x: (960 - v.x) / v.scale - 960, y: (540 - v.y) / v.scale - 540, z: v.scale };
}

test('an app beat moves the ground as it moves its own camera', () => {
    const cam = [
        { t: 0, cx: 960, cy: 540, z: 1, hold: 0.8 },
        { t: 2.4, cx: 1240, cy: 400, z: 1.6, hold: 0.5 },
        { t: 4, cx: 1300, cy: 420, z: 2, drift: [-2, 0, 0.01] }
    ];
    const scenes = [
        { id: 'a', kind: 'app', dur: 9, cam },
        { id: 'b', kind: 'app', dur: 9, cam },
        { id: 'c', kind: 'app', dur: 9, cam: [KEY] }
    ];
    const { placed, at } = pathOf(scenes);
    const ctx = { state: () => '<div></div>' };
    // a: left by a pan (the second one is entered by one too, and its time starts when it stands)
    for (const i of [0, 1]) {
        const { html } = app({ ...scenes[i], wins: [['video/x']], cap: 'x', edges: placed[i].edges }, ctx);
        const from = placed[i].start;
        // from the start of a pan in (a camera at rest) to the start of the pan out
        for (let time = 0; time < placed[i].dur - PAN.dur - 0.05; time += 0.07) {
            if (placed[i].edges.in === 'pan' && time < PAN.dur) continue;
            const want = replay(html, scenes[i].id, time);
            const got = at(from + time);
            near(got.x, want.x, 0.02);
            near(got.y, want.y, 0.02);
            near(got.z, want.z, 1e-4);
        }
    }
});

test('a scene entered by a pan starts its camera when it stands', () => {
    const scenes = [
        { id: 'a', kind: 'app', dur: 6, cam: [KEY] },
        {
            id: 'b',
            kind: 'app',
            dur: 8,
            cam: [
                { t: 0, cx: 960, cy: 540, z: 1, hold: 1 },
                { t: 2, cx: 1160, cy: 540, z: 1 }
            ]
        }
    ];
    const { placed, at } = pathOf(scenes);
    const stands = placed[1].start + PAN.dur;
    assert.equal(at(stands).x, 0);
    assert.equal(at(stands + 1).x, 0);
    near(at(stands + 1.5).x, 100, 1e-6);
    near(at(stands + 2).x, 200, 1e-6);
    near(at(stands + 5).x, 200, 1e-6);
});

test('a code card takes the camera of its window', () => {
    const scenes = [
        { id: 'a', kind: 'code', dur: 6, win: { states: ['video/a', 'video/b'], cam: [{ t: 0, cx: 1160, cy: 640, z: 1.5 }] } },
        { id: 'b', kind: 'code', dur: 6 }
    ];
    const { at } = pathOf(scenes);
    assert.deepEqual(at(2), { x: 200, y: 100, z: 1.5, pan: 0 });
    // a code card without a window has no camera
    assert.deepEqual(at(7 + 2.5), { ...REST, pan: PAN.gap });
});

test('a hero scene gives its own camera, asked in its own time', () => {
    const scenes = [
        { id: 'a', kind: 'app', dur: 6, cam: [KEY] },
        { id: 'h', kind: 'hero', dur: 6 },
        { id: 'end', kind: 'end', dur: 5.5 }
    ];
    const asked = [];
    const heroCams = {
        h: (t) => {
            asked.push(t);
            return { cx: 960 + 10 * t, cy: 540 - 5 * t, z: 1 + t / 10 };
        }
    };
    const { placed, at } = pathOf(scenes, heroCams);
    const stands = placed[1].start + PAN.dur;
    near(at(stands + 2).x, 20);
    near(at(stands + 2).y, -10);
    near(at(stands + 2).z, 1.2);
    near(at(stands + 3).x, 30);
    // while the pan brings it in it is asked at its start, never before, and after it ends never past its end
    asked.length = 0;
    at(placed[1].start + 0.2);
    at(placed[1].start + placed[1].dur + 0.5);
    assert.ok(asked.length > 0);
    for (const t of asked) assert.ok(t >= 0 && t <= placed[1].dur - PAN.dur + 1e-9, `asked at ${t}`);
});

test('a pan carries the camera from the leaving scene over to the arriving one', () => {
    const scenes = [
        { id: 'a', kind: 'app', dur: 6, cam: [{ t: 0, cx: 1200, cy: 540, z: 1.5 }] },
        { id: 'b', kind: 'app', dur: 6, cam: [KEY] }
    ];
    const { placed, at } = pathOf(scenes);
    const start = placed[1].start;
    assert.deepEqual({ ...at(start - 0.001), pan: 0 }, { x: 240, y: 0, z: 1.5, pan: 0 });
    const half = at(start + PAN.dur / 2);
    near(half.x, 120);
    near(half.z, 1.25);
    near(at(start + PAN.dur).x, 0);
    near(at(start + PAN.dur).z, 1);
});

// a long film's ground: eight beats with a moving camera each
const LONG = [
    { id: 'title', kind: 'title', dur: 5.6 },
    ...Array.from({ length: 8 }, (_, i) => ({
        id: `b${i}`,
        kind: 'app',
        dur: 9,
        cam: [
            { t: 0, cx: 960, cy: 540, z: 1, hold: 0.5 },
            { t: 2, cx: 1250, cy: 400, z: 1.7, hold: 1 },
            { t: 5, cx: 900, cy: 600, z: 2, drift: [-4, 1, 0.01] }
        ]
    })),
    { id: 'end', kind: 'end', dur: 5.5 }
];

test('the knots move the clouds as the path does, to a pixel and a half', () => {
    const small = [
        {
            id: 'a',
            kind: 'app',
            dur: 8,
            cam: [
                { t: 0, cx: 960, cy: 540, z: 1, hold: 0.5 },
                { t: 2, cx: 1300, cy: 300, z: 2, drift: [-3, 1, 0.01] }
            ]
        },
        {
            id: 'b',
            kind: 'app',
            dur: 8,
            cam: [
                { t: 0, cx: 960, cy: 540, z: 1.2, hold: 1 },
                { t: 2.5, cx: 700, cy: 500, z: 1.8 }
            ]
        },
        { id: 'end', kind: 'end', dur: 5.5 }
    ];
    // a long film too: there the pans have taken the clouds far from their places, and the zoom magnifies that
    for (const scenes of [small, LONG]) {
        const { total, at } = pathOf(scenes);
        const knots = sampleKnots(at, total);
        for (let t = 0; t <= total; t += 1 / 61) {
            const want = at(t);
            const got = camFromKnots(knots, t);
            near(got.z, want.z, 0.003);
            // sixty samples a second miss a steep stretch by a px or so, most of it the zoom's miss times the way a cloud
            // has travelled from its place
            for (const g of GLOWS) {
                const a = parse(glowTransform(g, want, t));
                const b = parse(glowTransform(g, got, t));
                // a cloud that the exact path has just wrapped and the knots not yet (or the other way round) is off
                // screen at both places: the wrap's whole stretch of the plane, zoomed, apart
                const seam = Math.abs(Math.abs(b.x - a.x) - a.s * (1920 + 2 * g.r)) < 3;
                if (!seam) near(b.x, a.x, 1.5);
                near(b.y, a.y, 1.5);
                near(b.s, a.s, 0.002);
            }
        }
        // a camera at rest costs no samples: only its moves do
        assert.ok(knots.length < (total * 60) / 2, `${knots.length} knots`);
        assert.deepEqual(camFromKnots(knots, -2), camFromKnots(knots, 0));
        assert.deepEqual(camFromKnots(knots, total + 2), camFromKnots(knots, total));
    }
    assert.equal(sampleKnots(() => REST, 10).length, 2);
});

test('the ground is one composition, as long as the film', () => {
    const { total, at } = pathOf(LONG);
    const { html } = groundComposition({ total, path: at });
    assert.match(html, /data-composition-id="ground"[^>]*data-duration="[\d.]+"/);
    assert.equal(Number(html.match(/data-composition-id="ground"[^>]*data-duration="([\d.]+)"/)[1]), total);
    assert.equal([...html.matchAll(/class="glow"/g)].length, 5);
    assert.match(html, /#root\{[^}]*background:#080d19/);
    assert.ok(Buffer.byteLength(html) < 200 * 1024, `${Buffer.byteLength(html)} bytes`);
    // a pure function of the time it is given: no clock, no chance, nothing from outside
    assert.doesNotMatch(html, /Math\.random|requestAnimationFrame|setTimeout|setInterval|Date\.now|performance\.now/);
    assert.match(html, /addEventListener\(\s*["']hf-seek["']/);
    assert.doesNotMatch(html, /class="ground"/);
});

test('the ground draws from the film time it is seeked to', () => {
    const { total, at } = pathOf(LONG);
    const { html } = groundComposition({ total, path: at });
    const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
    const els = {};
    const listeners = {};
    runInNewContext(script, {
        gsap: { timeline: () => ({}) },
        window: { addEventListener: (type, fn) => (listeners[type] = fn) },
        document: { getElementById: (id) => (els[id] ??= { style: {} }) }
    });
    // drawn once at load, then on every seek
    assert.equal(Object.keys(els).length, 5);
    for (const time of [0, 7.3, 15.62, 33, 51.4, total, total + 3]) {
        listeners['hf-seek']({ detail: { time, waitUntil() {} } });
        // past the end it draws the last frame
        const t = Math.min(time, total);
        GLOWS.forEach((g, i) => {
            const got = parse(els[`ground-g${i}`].style.transform);
            const want = parse(glowTransform(g, at(t), t));
            // the same glow, to what the knots lose; a wrap would differ by a whole period
            near(got.x, want.x, 1);
            near(got.y, want.y, 1);
            near(got.s, want.s, 0.002);
        });
    }
});
