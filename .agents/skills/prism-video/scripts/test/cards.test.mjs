import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gsap } from 'gsap';
import { FROM, HULLS, TITLE_CUES, TITLE_LOCKUP, end, title } from '../lib/cards.mjs';
import { n2 } from '../lib/look.mjs';

const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };
const t = (line) => title({ id: 'title', dur: 5.6, line, word });
const e = (command) => end({ id: 'end', dur: 5.5, command, word });
// the stage x at which a tween's `--sx` starts and ends, and when it starts
const shineOf = (html, id) => {
    const m = html.match(new RegExp(`tl\\.fromTo\\("#${id}-all", \\{"--sx":"(-?[\\d.]+)px"\\}, \\{"--sx":"(-?[\\d.]+)px","duration":([\\d.]+)[^}]*\\}, ([\\d.]+)\\);`));
    return m && { from: Number(m[1]), to: Number(m[2]), dur: Number(m[3]), at: Number(m[4]) };
};
// every `tl.fromTo` on one selector: { from, to, at }[]
const tweens = (html, sel) =>
    [...html.matchAll(/tl\.fromTo\("([^"]+)", (\{[^}]*\}), (\{[^}]*\}), ([\d.]+)\);/g)]
        .filter((m) => m[1] === sel)
        .map((m) => ({ from: JSON.parse(m[2]), to: JSON.parse(m[3]), at: Number(m[4]) }));
// a shard's flight (the tween that moves it) and its fade
const flight = (html, id, i) => tweens(html, `#${id}-s${i}`).find((w) => 'rotationX' in w.to);
const fade = (html, id, i) => tweens(html, `#${id}-s${i}`).find((w) => 'opacity' in w.to);
// id, the mark's height (one unit of the mockup's space) and the card
const CARDS = [
    ['title', 280, () => t('22.8').html],
    ['end', 190, () => e('ng add @ng-prism/core').html]
];

test('release line is mono', () => {
    const { html } = t('22.8');
    assert.match(html, /<p class="t-line-txt t-ver"[^>]*>.*22\.8.*<\/p>/);
    assert.match(html, /\.t-ver\{[^}]*font-family:'JBM Prism'[^}]*font-size:56px/);
    assert.doesNotMatch(t('Your components, in **full spectrum.**').html, /class="t-line-txt t-ver"/);
});

test('end types its command', () => {
    const { html } = e('ng update @ng-prism/core');
    assert.equal([...html.matchAll(/id="end-k\d+"/g)].length, 24);
});

test('the mark is three shards of the logo', () => {
    for (const [id, , card] of CARDS) {
        const html = card();
        // each one paints the PNG (a background: three imgs of one source would trip HyperFrames' duplicate-media lint)
        assert.match(html, /\.l-shard\{[^}]*background:url\('assets\/img\/symbol\.png'\) center\/100% 100% no-repeat/);
        assert.doesNotMatch(html, /<img /);
        const shards = [...html.matchAll(/<div class="l-shard"[^>]*>/g)].map((m) => m[0]);
        assert.equal(shards.length, 3);
        shards.forEach((tag, i) => {
            assert.match(tag, new RegExp(`id="${id}-s${i}"`));
            // the outline of the mockup's shard, in percent of the PNG
            const poly = tag.match(/clip-path:polygon\(([^)]*)\)/);
            assert.ok(poly, 'clipped to its outline');
            assert.deepEqual(
                poly[1].split(', ').map((p) => p.split(' ').map((v) => Number.parseFloat(v))),
                HULLS[i]
            );
        });
        // no shader, no canvas: the shards are the PNG itself
        assert.doesNotMatch(html, /<canvas|webgl|getContext/);
        // the film's ground is a layer of its own, under every scene
        assert.doesNotMatch(html, /class="ground"/);
    }
});

test("the shards are the mockup's: their outlines and the places they come from", () => {
    assert.deepEqual(HULLS, [
        [
            [19.42, 36.84],
            [48.92, 0.23],
            [42.81, 46.68],
            [0.18, 99.08]
        ],
        [
            [52.7, 0.23],
            [82.55, 36.61],
            [99.46, 99.54],
            [59.17, 45.08],
            [52.34, 1.14]
        ],
        [
            [22.48, 93.59],
            [51.08, 51.72],
            [77.88, 93.36]
        ]
    ]);
    assert.deepEqual(FROM, [
        { p: [-1.25, -0.55, -3.0], r: [0.32, -0.62, 0.3] },
        { p: [1.35, 0.7, -2.6], r: [-0.32, 0.6, -0.26] },
        { p: [0.1, -1.25, -2.2], r: [0.62, 0.14, -0.1] }
    ]);
});

test("the mark stands in the mockup's space: its camera, and each shard turns about its middle", () => {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    for (const [id, , card] of CARDS) {
        const html = card();
        // 1080 / (2 tan 9 deg), the mockup's camera, around the middle of the stage
        assert.match(html, /\.l-3d\{[^}]*inset:0[^}]*perspective:3409px/);
        assert.match(html, /\.l-mark\{[^}]*transform-style:preserve-3d/);
        assert.match(html, new RegExp(`<div class="l-3d"><div class="l-mark" id="${id}-mark">`));
        HULLS.forEach((hull, i) => {
            const origin = html.match(new RegExp(`id="${id}-s${i}"[^>]*transform-origin:([\\d.]+)% ([\\d.]+)%`));
            assert.ok(origin, 'the shard turns about its middle');
            assert.ok(Math.abs(Number(origin[1]) - mean(hull.map((p) => p[0]))) < 0.01);
            assert.ok(Math.abs(Number(origin[2]) - mean(hull.map((p) => p[1]))) < 0.01);
        });
    }
});

// The mockup's curves, verbatim (logo-3d-v2.html), and GSAP's own, which count the power one lower: p4Out is power3.out
const p3Out = (x) => 1 - Math.pow(1 - x, 3);
const p4Out = (x) => 1 - Math.pow(1 - x, 4);
const sameCurve = (ease, mockup) => [0.05, 0.176, 0.5, 0.9].every((x) => Math.abs(gsap.parseEase(ease)(x) - mockup(x)) < 1e-9);
const rad = (deg) => (deg * Math.PI) / 180;
const mul = (A, B) => A.map((row, i) => B[0].map((_, j) => row.reduce((s, _, k) => s + A[i][k] * B[k][j], 0)));
const rx = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]]; // prettier-ignore
const ry = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]]; // prettier-ignore
const rz = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]]; // prettier-ignore
const flipY = [[1, 0, 0], [0, -1, 0], [0, 0, 1]]; // prettier-ignore
// The mockup's turn (three.js: Euler XYZ, y up) in the page's axes (y down) is its conjugate by a flip of y. GSAP turns
// in another order: rotate (z), then rotateY, then rotateX.
const mockupTurn = ([a, b, c]) => mul(flipY, mul(mul(rx(a), mul(ry(b), rz(c))), flipY));
const gsapTurn = ({ rotationX, rotationY, rotationZ }) => mul(rz(rad(rotationZ)), mul(ry(rad(rotationY)), rx(rad(rotationX))));

test('every shard lands on the logo', () => {
    for (const [id, , card] of CARDS) {
        const html = card();
        for (const i of [0, 1, 2]) {
            const w = flight(html, id, i);
            assert.ok(w, `shard ${i} flies`);
            assert.deepEqual(
                { x: w.to.x, y: w.to.y, z: w.to.z, rotationX: w.to.rotationX, rotationY: w.to.rotationY, rotationZ: w.to.rotationZ },
                { x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0 }
            );
            assert.ok(sameCurve(w.to.ease, p4Out), `${w.to.ease} is the mockup's p4Out`);
            assert.equal(fade(html, id, i).to.opacity, 1, 'and is fully there');
        }
    }
});

test("every shard comes from where the mockup has it, in the page's own axes", () => {
    for (const [id, unit, card] of CARDS) {
        const html = card();
        FROM.forEach((f, i) => {
            const { from } = flight(html, id, i);
            // one unit is the mark's height; the page's y points down, the mockup's up
            assert.ok(Math.abs(from.x - f.p[0] * unit) < 0.01, `x of shard ${i}`);
            assert.ok(Math.abs(from.y + f.p[1] * unit) < 0.01, `y of shard ${i}`);
            assert.ok(Math.abs(from.z - f.p[2] * unit) < 0.01, `z of shard ${i}`);
            // the same orientation as the mockup's, though GSAP turns in another order than three.js
            const want = mockupTurn(f.r);
            const got = gsapTurn(from);
            for (const r of [0, 1, 2]) for (const c of [0, 1, 2]) assert.ok(Math.abs(want[r][c] - got[r][c]) < 1e-3, `turn of shard ${i} [${r}][${c}]`);
            assert.equal(fade(html, id, i).from.opacity, 0);
        });
    }
});

test("the title's shards fly in one after another while the mark turns in with them", () => {
    const { html } = t('22.8');
    for (const i of [0, 1, 2]) {
        const w = flight(html, 'title', i);
        assert.equal(w.at, n2(0.1 + i * 0.12));
        assert.equal(w.to.duration, 1.7);
        const f = fade(html, 'title', i);
        assert.deepEqual([f.at, f.to.duration, f.to.ease], [n2(0.1 + i * 0.12), 0.35, 'none']);
    }
    // 0.2 rad about the mark's middle, out to 0 over 2 s
    const [turn] = tweens(html, '#title-mark');
    assert.ok(Math.abs(rad(turn.from.rotationY) - 0.2) < 1e-3);
    assert.deepEqual([turn.to.rotationY, turn.to.duration, turn.at], [0, 2, 0]);
    assert.ok(sameCurve(turn.to.ease, p3Out), `${turn.to.ease} is the mockup's p3Out`);
    // the name, the shine, the hairline and the line
    assert.equal(tweens(html, '#title-word .l-ch')[0].at, 1.05);
    assert.equal(shineOf(html, 'title').at, 2.35);
    assert.equal(tweens(html, '#title-rule')[0].at, 2.9);
    assert.equal(tweens(html, '#title-line .w')[0].at, 3.05);
});

test("the sound is timed to the picture's cues: the first shard and the name", () => {
    const { html } = t('22.8');
    assert.equal(TITLE_CUES.shards, flight(html, 'title', 0).at);
    assert.equal(TITLE_CUES.name, tweens(html, '#title-word .l-ch')[0].at);
});

test("the end card's shards come in quickly, its shine and command half a second earlier than before", () => {
    const { html } = e('ng add @ng-prism/core');
    for (const i of [0, 1, 2]) {
        const w = flight(html, 'end', i);
        assert.equal(w.at, n2(0.05 + i * 0.08));
        assert.equal(w.to.duration, 0.6);
    }
    assert.equal(shineOf(html, 'end').at, 0.35);
    assert.equal(tweens(html, '#end-cmd')[0].at, 0.85);
});

test('one shine runs from the mark to the end of the name', () => {
    for (const [html, id] of [
        [t('22.8').html, 'title'],
        [e('ng add @ng-prism/core').html, 'end']
    ]) {
        const left = Number(html.match(new RegExp(`#${id}-mark\\{left:([\\d.]+)px`))[1]);
        const wx = Number(html.match(new RegExp(`#${id}-word,#${id}-sheen\\{left:([\\d.]+)px`))[1]);
        const s = shineOf(html, id);
        assert.ok(s, 'a tween of --sx on the scene');
        assert.ok(s.from < left, 'it starts left of the mark');
        assert.ok(s.to > wx + word.w, 'it ends right of the name');
        // both layers put the band at the same stage x
        assert.match(html, new RegExp(`#${id}-glint\\{[^}]*background-position:calc\\(var\\(--sx\\) - [\\d.]+px\\) 0`));
        assert.match(html, new RegExp(`#${id}-sheen\\{[^}]*background-position:calc\\(var\\(--sx\\) - [\\d.]+px\\) 0`));
    }
});

test('the shine stays inside the letters', () => {
    // a `background:` shorthand on the sheen would reset background-clip:text and paint a box over the name
    for (const [html, id] of [
        [t('22.8').html, 'title'],
        [e('ng add @ng-prism/core').html, 'end']
    ]) {
        assert.doesNotMatch(html, new RegExp(`#${id}-sheen\\{background:`));
        assert.match(html, /\.l-sheen\{[^}]*background-clip:text/);
    }
});

test('the lockup holds everything at rest', () => {
    for (const line of ['22.8', 'Your components, in **full spectrum.**']) {
        const { html } = t(line);
        const count = (re) => [...html.matchAll(re)].length;
        const ends = {};
        for (const i of [0, 1, 2]) {
            const w = flight(html, 'title', i);
            ends[`shard ${i}`] = w.at + w.to.duration;
        }
        const [turn] = tweens(html, '#title-mark');
        ends.turn = turn.at + turn.to.duration;
        // letters and words come one after another: the last starts (n - 1) staggers after the first
        const staggered = (sel, n) => {
            const [w] = tweens(html, sel);
            return w.at + w.to.duration + w.to.stagger * (n - 1);
        };
        ends.name = staggered('#title-word .l-ch', count(/<span class="l-ch"/g));
        ends.line = staggered('#title-line .w', count(/<span class="w/g));
        const [rule] = tweens(html, '#title-rule');
        ends.rule = rule.at + rule.to.duration;
        const s = shineOf(html, 'title');
        ends.shine = s.at + s.dur;
        for (const [what, at] of Object.entries(ends)) assert.ok(TITLE_LOCKUP >= at, `at ${TITLE_LOCKUP} s the ${what} still moves, until ${at} s`);
        const [exit] = tweens(html, '#title-all').filter((w) => 'scale' in w.to);
        assert.ok(TITLE_LOCKUP < exit.at, `at ${TITLE_LOCKUP} s the flight into the mark (${exit.at} s) has not begun`);
    }
    // the last thing to settle is the shine, at 3.7 s, and the frame waits a breath after it
    assert.equal(TITLE_LOCKUP, 3.9);
    // nothing creeps: the only scale on the scene is the exit at its end
    const scales = [...t('22.8').html.matchAll(/tl\.fromTo\("#title-all", \{"scale":[^;]*, ([\d.]+)\);/g)].map((m) => Number(m[1]));
    assert.deepEqual(scales, [4.85]);
});

test('the sheen may cover the name', () => {
    for (const { html } of [t('22.8'), e('ng add @ng-prism/core')]) {
        assert.match(html, /<p class="l-word" id="(title|end)-word" data-layout-allow-occlusion>/);
        assert.match(html, /<p class="l-word l-sheen" id="(title|end)-sheen" data-layout-allow-occlusion>/);
    }
});
