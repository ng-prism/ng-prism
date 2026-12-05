import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAN, STILL, edges, ease, panPose, room, standsAt, travel } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

test('a pan ends where it starts the next scene', () => {
    assert.equal(panPose(1, 'out').x, -PAN.gap);
    assert.equal(panPose(0, 'in').x, PAN.gap);
    assert.deepEqual(panPose(1, 'in'), { x: 0, z: 0, ry: 0 });
    assert.deepEqual(panPose(0, 'out'), { x: 0, z: 0, ry: 0 });
});

test('the pull is deepest halfway', () => {
    for (const dir of ['out', 'in']) {
        const { z, ry } = panPose(0.5, dir);
        near(z, -900);
        near(ry, -7);
    }
});

test('the ease is power3.inOut', () => {
    assert.equal(ease(0), 0);
    assert.equal(ease(0.5), 0.5);
    assert.equal(ease(1), 1);
    near(ease(0.25), 0.03125);
    near(ease(0.75), 0.96875);
});

test('edges default to a cut after the title and pans between beats', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app' }, { kind: 'app' }, { kind: 'end' }]);
    assert.deepEqual(
        e.map((x) => x.in),
        ['none', 'cut', 'pan', 'pan']
    );
    assert.deepEqual(
        e.map((x) => x.out),
        ['cut', 'pan', 'pan', 'none']
    );
});

test('a scan builds the styleguide from nothing, so its scene is cut in by default', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app' }, { kind: 'app', scan: true }, { kind: 'app' }, { kind: 'end' }]);
    assert.deepEqual(
        e.map((x) => x.in),
        ['none', 'cut', 'cut', 'pan', 'pan']
    );
    // what the scan scene is cut in from is cut out
    assert.deepEqual(
        e.map((x) => x.out),
        ['cut', 'cut', 'pan', 'pan', 'none']
    );
    // a scene can still say otherwise
    assert.equal(edges([{ kind: 'app' }, { kind: 'app', scan: true, from: 'pan' }])[1].in, 'pan');
    assert.equal(edges([{ kind: 'app' }, { kind: 'app', scan: true, from: 'handover' }])[1].in, 'handover');
});

test('a scene may come by handover', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app' }, { kind: 'app', from: 'handover' }, { kind: 'end' }]);
    assert.equal(e[2].in, 'handover');
    assert.equal(e[1].out, 'handover');
});

test('a scene may override the cut after the title', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app', from: 'pan' }]);
    assert.equal(e[1].in, 'pan');
    assert.equal(e[0].out, 'pan');
});

// a stand-in for a scene's timeline and its sounds: records what travel lays on a scene of 6 s
const lay = (ways, opts) => {
    const lines = [];
    const sfx = [];
    // a scene's timeline and sounds, whose own time starts later: travel must reach for the unshifted ones
    const tl = { abs: { ft: (sel, from, to, at) => lines.push({ sel, from, to, at }) } };
    travel(tl, { abs: { add: (...a) => sfx.push(a) } }, '#a-enter', 'a', 6, ways, opts);
    const rest = lines.filter((l) => l.sel !== '#a-enter');
    return { lines, sfx, rest, pans: lines.filter((l) => l.sel === '#a-enter') };
};
const pose = ({ x, z, rotationY }) => ({ x, z, rotationY });

test('a pan is twelve straight segments through panPose', () => {
    const { pans } = lay({ in: 'pan', out: 'none' });
    assert.equal(pans.length, 1);
    const [{ from, to, at }] = pans;
    assert.equal(at, 0);
    assert.deepEqual(from, { x: PAN.gap, z: 0, rotationY: 0 });
    assert.equal(to.keyframes.length, 12);
    to.keyframes.forEach((seg, k) => {
        const { x, z, ry } = panPose(ease((k + 1) / 12), 'in');
        assert.deepEqual(pose(seg), { x, z, rotationY: ry });
        assert.equal(seg.ease, 'none');
        near(seg.duration, PAN.dur / 12, 1e-4);
    });
    assert.equal(to.keyframes[11].x, 0);
    near(
        to.keyframes.reduce((sum, seg) => sum + seg.duration, 0),
        PAN.dur,
        1e-3
    );
});

test('the pan out starts PAN.dur before the end and sets nothing before it', () => {
    const { pans, sfx } = lay({ in: 'none', out: 'pan' });
    assert.equal(pans.length, 1);
    const [{ from, to, at }] = pans;
    assert.equal(at, 4.95);
    assert.deepEqual(from, { x: 0, z: 0, rotationY: 0 });
    assert.equal(to.immediateRender, false);
    assert.equal(to.keyframes[11].x, -PAN.gap);
    assert.equal(to.keyframes[11].z, 0);
    // one pan, one sound: the whoosh sits on the scene that leaves
    assert.deepEqual(sfx, [['whoosh', 4.95, 0.4]]);
});

test('a scene with a pan in and a pan out lays both, and the whoosh only for the pan out', () => {
    const { pans, sfx } = lay({ in: 'pan', out: 'pan' });
    assert.deepEqual(
        pans.map((p) => p.at),
        [0, 4.95]
    );
    assert.equal(pans[0].to.immediateRender, undefined);
    assert.equal(sfx.length, 1);
});

test('only a pan lays a tween or a sound', () => {
    for (const ways of [{ in: 'handover', out: 'cut' }, { in: 'cut', out: 'handover' }, { in: 'none', out: 'none' }, undefined]) {
        const { pans, sfx } = lay(ways);
        assert.deepEqual(pans, [], JSON.stringify(ways));
        assert.deepEqual(sfx, []);
    }
});

test('the caption and its scrim go 0.2 s before the scene is carried away or ends', () => {
    const fades = (ways, opts) => {
        const { rest } = lay(ways, opts);
        return ['#a-cap', '#a-scrim'].map((sel) => rest.filter((l) => l.sel === sel).map((l) => l.at));
    };
    // before the pan out begins
    assert.deepEqual(fades({ in: 'pan', out: 'pan' }), [[4.75], [4.75]]);
    // with no pan out, 0.2 s before the end, as the whips did
    for (const out of ['cut', 'handover', 'none']) assert.deepEqual(fades({ in: 'pan', out }), [[5.8], [5.8]], out);
    assert.deepEqual(fades(undefined), [[5.8], [5.8]]);
    // a scene without a caption element gets none
    assert.deepEqual(lay({ in: 'pan', out: 'pan' }, { caption: false }).rest, []);
    assert.deepEqual(lay({ in: 'none', out: 'cut' }, { caption: false }).rest, []);
});

test('a scene stands when its pan in has landed', () => {
    assert.equal(standsAt({ in: 'pan', out: 'pan' }), PAN.dur);
    for (const way of ['handover', 'cut', 'none']) assert.equal(standsAt({ in: way, out: 'pan' }), 0, way);
    assert.equal(standsAt(undefined), 0);
});

test('the room a scene has is what lies between its pan in having landed and its pan out starting', () => {
    // no pans: all of it
    assert.equal(room(STILL, 9), 9);
    assert.equal(room(undefined, 9), 9);
    for (const way of ['handover', 'cut']) assert.equal(room({ in: way, out: way }, 9), 9, way);
    // a pan in takes the first seconds, a pan out the last ones, both take both
    near(room({ in: 'pan', out: 'none' }, 9), 9 - PAN.dur);
    near(room({ in: 'cut', out: 'pan' }, 9), 9 - PAN.dur);
    near(room({ in: 'pan', out: 'pan' }, 9), 9 - 2 * PAN.dur);
    // a scene shorter than its pans has no room, which a negative number says
    assert.ok(room({ in: 'pan', out: 'pan' }, 2) < 0);
});
