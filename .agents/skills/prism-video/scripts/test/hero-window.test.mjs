import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE } from '../lib/look.mjs';
import { scan } from '../lib/hero/scan.mjs';
import { BOX, CSS_SHADOW, H, LANDED, PLAIN_VERT, W, clamp01, lerp, p2InOut, p3InOut, seg } from '../lib/hero/window.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

test('the window the patterns land on is the app beat’s `.win`: its size, its shadow and its ring', () => {
    const win = /\.win\{[^}]*\}/.exec(BASE)[0];
    assert.match(win, new RegExp(`top:90px;left:240px;width:${W}px;height:${H}px`));
    assert.match(win, /border-radius:12px/);
    // `0 40px 120px rgb(0 0 0 / 55%)`: 40 px lower, a blur of 120 px (sigma 60), 55 % black
    assert.match(win, /box-shadow:0 40px 120px rgb\(0 0 0 \/ 55%\)/);
    assert.match(CSS_SHADOW, /p\.y \+= 40\.0/);
    assert.match(CSS_SHADOW, /\(p\.x \+ h\.x\) \/ 60\.0/);
    assert.match(CSS_SHADOW, /return 0\.55 \*/);
    assert.match(CSS_SHADOW, new RegExp(`windowHalf = vec2\\(${W / 2}\\.0, ${H / 2}\\.0\\)`));
    // `0 0 0 1px rgb(241 245 249 / 10%)`: a 1 px ring of the text colour at 10 %, which lies under the shadow
    assert.match(win, /0 0 0 1px rgb\(241 245 249 \/ 10%\)/);
    assert.match(LANDED, /\* 0\.1 \* land/);
    assert.match(LANDED, /windowWhite \* \(1\.0 - cssShadow\(p, h\) \* land\)/);
    const [r, g, b] = /windowWhite = vec3\(([\d.]+), ([\d.]+), ([\d.]+)\)/.exec(LANDED).slice(1).map(Number);
    for (const [got, want] of [
        [r, 241],
        [g, 245],
        [b, 249]
    ])
        near(got * 255, want, 0.5);
});

test('the shader chunks are plain GLSL text that a pattern puts into its shaders', () => {
    for (const chunk of [BOX, CSS_SHADOW, LANDED, PLAIN_VERT]) assert.equal(typeof chunk, 'string');
    assert.match(BOX, /^float box\(vec2 p, vec2 b, float r\)/);
    assert.match(LANDED, /vec4 landedEdge\(vec3 col, float d, vec2 p, vec2 h, float land\)/);
    // scan takes its landed look from the chunks, not from a copy of them
    for (const chunk of [BOX, CSS_SHADOW, LANDED]) assert.ok(scan.consts.FRAG.includes(chunk), 'the card’s shader');
    for (const chunk of [BOX, CSS_SHADOW]) assert.ok(scan.consts.SHADOW_FRAG.includes(chunk), 'the shadow’s shader');
    assert.equal(scan.consts.PLAIN_VERT, PLAIN_VERT);
    assert.equal(scan.consts.W, W);
    assert.equal(scan.consts.H, H);
});

test('the shared helpers are the patterns’ timings: spans, mixes and the two eases', () => {
    assert.equal(clamp01(-1), 0);
    assert.equal(clamp01(0.25), 0.25);
    assert.equal(clamp01(7), 1);
    assert.equal(seg(1, 2, 4), 0);
    near(seg(3, 2, 4), 0.25);
    assert.equal(seg(9, 2, 4), 1);
    assert.equal(lerp(10, 20, 0), 10);
    assert.equal(lerp(10, 20, 0.25), 12.5);
    assert.equal(lerp(10, 20, 1), 20);
    for (const ease of [p2InOut, p3InOut]) {
        assert.equal(ease(0), 0);
        assert.equal(ease(0.5), 0.5);
        assert.equal(ease(1), 1);
        let last = 0;
        for (let x = 0; x <= 1; x += 0.01) {
            assert.ok(ease(x) >= last, `monotone at ${x}`);
            last = ease(x);
        }
    }
    // the cubic holds longer at both ends than the quadratic
    assert.ok(p3InOut(0.2) < p2InOut(0.2));
    assert.ok(p3InOut(0.8) > p2InOut(0.8));
});

test('the helpers a pattern lists in `pure` carry their names into the page', () => {
    for (const fn of [clamp01, seg, lerp, p2InOut, p3InOut]) assert.match(String(fn), new RegExp(`^function ${fn.name}\\(`));
    for (const name of ['clamp01', 'seg', 'lerp', 'p2InOut', 'p3InOut'])
        assert.ok(
            scan.pure.some((fn) => fn.name === name),
            `scan lists ${name}`
        );
});
