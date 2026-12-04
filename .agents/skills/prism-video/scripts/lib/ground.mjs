// The film's ground: one layer under every scene. Five clouds of light lie at different depths and drift slowly; whichever
// way the camera moves (a pan between two scenes, the push of an app beat, a hero scene's flight) they move against each
// other by their depth, the far ones hardly, the near ones almost with it. A scene reaches nothing outside its own file,
// so the build works out the camera's path for the whole film (`cameraPath`) and lays it into the layer as knots; the layer
// draws from the film time it is seeked to and from nothing else.
import { CAM } from './beats.mjs';
import { n2 } from './look.mjs';
import { PAN, ease, standsAt } from './space.mjs';
import { TL, composition } from './timeline.mjs';

/**
 * The approved clouds (the sketch's list G): place x, y in % of the stage, radius r in px, colour c (rgb), strength a, depth
 * k (how much of the camera's move a cloud takes: 0 is infinitely far, 1 moves with the scene), the drift's reach dx, dy in
 * px and its phase ph.
 */
export const GLOWS = [
    { x: 14, y: 46, r: 672, c: '0 207 234', a: 0.22, k: 0.22, dx: 70, dy: 30, ph: 0 },
    { x: 40, y: 60, r: 710, c: '36 75 255', a: 0.22, k: 0.4, dx: 90, dy: 40, ph: 2 },
    { x: 82, y: 40, r: 960, c: '162 12 240', a: 0.2, k: 0.12, dx: 60, dy: 25, ph: 4 },
    { x: 66, y: 82, r: 440, c: '7 139 250', a: 0.14, k: 0.6, dx: 110, dy: 30, ph: 1 },
    { x: 26, y: 16, r: 400, c: '107 31 247', a: 0.12, k: 0.7, dx: 100, dy: 35, ph: 3 }
];

// The three functions below run in the browser too (the layer's script carries their source): they use nothing but their
// arguments and Math.

/**
 * The transform of cloud `g` for a camera `cam` ({ x, y: the camera's centre less (960, 540), z: its zoom, pan: the pans
 * so far, in px }) at film time `t`: it moves by its depth against the camera, a quarter as much against the pans, drifts
 * slowly, and grows with the zoom by its depth.
 *
 * The cloud lives in a plane that the zoom S = 1 + (z - 1)·k scales around the stage's centre. In the plane it stands at
 * `home` plus its move, and its x wraps over 1920 + 2r: it leaves at one side and comes back at the other, so the film's
 * pans, which only add up, never carry it away for good. CSS maps a point p to O + T + S(p - O) for `translate(T)
 * scale(S)` around O, so T is S times the plane's own move: the cloud is shown at 960 + S(at - 960) with radius S·r. At
 * the seam (at = -r or 1920 + r) it is then wholly outside the stage for every S >= 1, whatever the zoom. Below 1 (a
 * zoom out) a sliver of 960·(1 - S) px shows at the seam; no film zooms out below its resting frame.
 */
export function glowTransform(g, cam, t) {
    const w = (2 * Math.PI * t) / 12 + g.ph;
    const home = g.x * 19.2;
    const period = 1920 + 2 * g.r;
    const zoom = Math.round((1 + (cam.z - 1) * g.k) * 1e4) / 1e4;
    const moved = home - cam.x * g.k - cam.pan * g.k * 0.25 + g.dx * Math.sin(w);
    const at = ((((moved + g.r) % period) + period) % period) - g.r;
    const px = (n) => Math.round(n * 100) / 100;
    return `translate(${px(zoom * (at - home))}px, ${px(zoom * (-cam.y * g.k + g.dy * Math.cos(1.3 * w)))}px) scale(${zoom})`;
}

/** The camera at time t from knots [t, x, y, z, pan][], by straight lines between them; before the first and after the last it holds. */
export function camFromKnots(knots, t) {
    const last = knots.length - 1;
    const time = Math.min(Math.max(t, knots[0][0]), knots[last][0]);
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (knots[mid][0] <= time) lo = mid;
        else hi = mid;
    }
    const a = knots[lo];
    const b = knots[hi];
    const p = b[0] > a[0] ? (time - a[0]) / (b[0] - a[0]) : 0;
    const at = (i) => a[i] + (b[i] - a[i]) * p;
    return { x: at(1), y: at(2), z: at(3), pan: at(4) };
}

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
const lerp = (a, b, p) => a + (b - a) * p;
const STILL_CAM = { cx: 960, cy: 540, z: 1 };

// the `cam` keys of the beats that have a camera: an app beat's, a code card's window's
const keysOf = (spec) => (spec.kind === 'app' ? spec.cam : spec.kind === 'code' ? spec.win?.cam : undefined);

/**
 * The camera of a beat's `cam` keys at a time of the scene's own, as { cx, cy, z }: the tweens `camera()` in beats.mjs lays
 * (each key holds, then moves to the next one with power3.inOut; after the last, the drift runs on in a straight line), as
 * numbers. Poses are interpolated as the tweens do it, in x, y and scale, and turned into a centre and a zoom after.
 */
function keyCam(keys, own) {
    const segments = [];
    keys.forEach((b, i) => {
        if (!i) return;
        const a = keys[i - 1];
        const from = a.t + (a.hold || 0);
        segments.push({ at: n2(from), dur: n2(b.t - from), from: CAM(a), to: CAM(b), eased: true });
    });
    const last = keys[keys.length - 1];
    if (last.drift) {
        const from = last.t + (last.hold || 0);
        const span = own - from;
        const [dx, dy, dz] = last.drift;
        const to = { cx: last.cx + dx * span, cy: last.cy + dy * span, z: last.z * (1 + dz * span) };
        segments.push({ at: n2(from), dur: n2(span), from: CAM(last), to: CAM(to), eased: false });
    }
    const first = CAM(keys[0]);
    return (time) => {
        let v = first;
        for (const s of segments) {
            if (time < s.at) break;
            const p = s.dur > 0 ? clamp((time - s.at) / s.dur, 0, 1) : 1;
            const e = s.eased ? ease(p) : p;
            v = { x: lerp(s.from.x, s.to.x, e), y: lerp(s.from.y, s.to.y, e), scale: lerp(s.from.scale, s.to.scale, e) };
        }
        return { cx: (960 - v.x) / v.scale, cy: (540 - v.y) / v.scale, z: v.scale };
    };
}

// a pan is over when its time is up, less what floating point adds to a start plus PAN.dur
const EPS = 1e-9;

/**
 * The camera of the whole film as a function of film time: `cameraAt(t) → { x, y, z, pan }`, with x, y the camera's centre
 * less (960, 540), z its zoom and `pan` the pans' cumulative offset in px (PAN.gap for each one that has landed, and a
 * running pan's share by its ease), so a pan landing never makes the ground jump. Every scene's camera is its own time's
 * (counted from when it stands, as the beat's own tweens are): an app beat's and a code card's from their `cam` keys, a
 * hero scene's from `heroCams[id](t)` ({ cx, cy, z }), any other scene holds still at (960, 540, 1). While a pan runs, the
 * leaving scene's camera passes over to the arriving one's by the pan's ease.
 * placed: `layout`'s scenes; scenes: the film's scenes, in the same order.
 */
export function cameraPath(placed, scenes, heroCams = {}) {
    const shots = placed.map((p, i) => {
        const stands = standsAt(p.edges);
        const own = n2(p.dur - stands);
        const keys = keysOf(scenes[i]);
        const cam = heroCams[p.id] ?? (keys ? keyCam(keys, own) : () => STILL_CAM);
        return { start: p.start, in: p.edges.in === 'pan', at: (t) => cam(clamp(t - p.start - stands, 0, own)) };
    });
    const pans = shots.flatMap((s, i) => (s.in ? [{ i, at: s.start }] : []));
    const end = placed[placed.length - 1].start + placed[placed.length - 1].dur;
    return function cameraAt(t) {
        const time = clamp(t, 0, end);
        const landed = pans.filter((p) => time >= p.at + PAN.dur - EPS).length;
        const running = pans.find((p) => time >= p.at && time < p.at + PAN.dur - EPS);
        let cam;
        let pan = landed;
        if (running) {
            const e = ease((time - running.at) / PAN.dur);
            const from = shots[running.i - 1].at(time);
            const to = shots[running.i].at(time);
            cam = { cx: lerp(from.cx, to.cx, e), cy: lerp(from.cy, to.cy, e), z: lerp(from.z, to.z, e) };
            pan += e;
        } else cam = shots[shots.findLastIndex((s) => s.start <= time)].at(time);
        return { x: cam.cx - 960, y: cam.cy - 540, z: cam.z, pan: PAN.gap * pan };
    };
}

// Where a knot may be left out: what a straight line between its neighbours misses by (x and y in px, zoom, pan in px)
const TOLERANCE = [0.05, 0.05, 0.0005, 0.1];

/**
 * The camera path sampled 60 times a second, as [t, x, y, z, pan][] rounded for the page, with every sample left out that a
 * straight line between the knots around it reproduces: a camera at rest costs two knots, a pan or a push about sixty.
 */
export function sampleKnots(path, total) {
    const n = Math.max(1, Math.ceil(total * 60 - 1e-9));
    const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;
    const all = Array.from({ length: n + 1 }, (_, i) => {
        const t = Math.min(total, i / 60);
        const c = path(t);
        return [round(t, 4), round(c.x, 2), round(c.y, 2), round(c.z, 4), round(c.pan, 2)];
    });
    const knots = [all[0]];
    let from = 0;
    for (let to = 2; to < all.length; to++) {
        const [t0, ...a] = all[from];
        const [t1, ...b] = all[to];
        const straight = all.slice(from + 1, to).every(([t, ...v]) => v.every((x, c) => Math.abs(a[c] + (b[c] - a[c]) * ((t - t0) / (t1 - t0)) - x) <= TOLERANCE[c]));
        if (!straight) {
            knots.push(all[to - 1]);
            from = to - 1;
        }
    }
    knots.push(all[all.length - 1]);
    return knots;
}

// The layer's page: five clouds, each a box of its own size (so no cloud is cut off at a box's edge, wherever it travels)
// that the script moves from the film time. `id` is the box's element id (the sketches lay one ground under each card).
export const cloud = (g, id) => {
    const left = g.x * 19.2 - g.r;
    const top = g.y * 10.8 - g.r;
    // the zoom and the move happen around the stage's centre, as on the sketch's full-stage layers
    return `    <div class="glow" id="${id}" style="left:${n2(left)}px;top:${n2(top)}px;width:${2 * g.r}px;height:${2 * g.r}px;transform-origin:${n2(960 - left)}px ${n2(540 - top)}px;background:radial-gradient(closest-side,rgb(${g.c} / ${n2(g.a * 100)}%),transparent)"></div>`;
};

/**
 * The ground's composition for the whole film: `path` is `cameraPath`'s `cameraAt`, `total` the film's length. The layer
 * draws on every `hf-seek` from the film time of the event: no clock, nothing random, the same time the same picture.
 */
export function groundComposition({ total, path }) {
    const knots = sampleKnots(path, total);
    const style = `#root{background:#080d19}
.glow{position:absolute}`;
    const body = GLOWS.map((g, i) => cloud(g, `ground-g${i}`)).join('\n');
    const script = new TL().raw(
        [
            `const GLOWS = ${JSON.stringify(GLOWS)};`,
            `const KNOTS = ${JSON.stringify(knots)};`,
            `const glowTransform = ${glowTransform};`,
            `const camFromKnots = ${camFromKnots};`,
            `const clouds = GLOWS.map((_, i) => document.getElementById('ground-g' + i));`,
            `const draw = (time) => {`,
            `  const t = Math.min(Math.max(time, 0), ${total});`,
            `  const cam = camFromKnots(KNOTS, t);`,
            `  GLOWS.forEach((g, i) => { clouds[i].style.transform = glowTransform(g, cam, t); });`,
            `};`,
            `window.addEventListener("hf-seek", (e) => draw(e.detail.time));`,
            `draw(0);`
        ].join('\n    ')
    );
    return { html: composition({ id: 'ground', dur: total, style, body, tl: script }) };
}
