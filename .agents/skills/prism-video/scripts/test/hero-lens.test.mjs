import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { after, test } from 'node:test';
import * as THREE from 'three';
import { cameraPath } from '../lib/ground.mjs';
import { PATTERNS } from '../lib/hero/index.mjs';
import { lens, lensBox } from '../lib/hero/lens.mjs';
import { heroComposition, heroSource } from '../lib/hero/runtime.mjs';
import { CSS_SHADOW, LANDED, BOX } from '../lib/hero/window.mjs';
import { PAN, STILL, ease } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);
const pure = (name) => lens.pure.find((fn) => fn.name === name);
const C = lens.consts;

// ---------- the material: PNGs of the sizes a lift writes (only the header is read, so the rest of the file is zeros)

const dir = mkdtempSync(join(tmpdir(), 'hero-lens-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const png = (w, h) => {
    const b = Buffer.alloc(40);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
    b.writeUInt32BE(13, 8);
    b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
};
// the draft's pictures are 2880 x 1800: the 1440 x 900 window at the lift's scale 2
const FILES = {
    'lens-base': [2880, 1800],
    'lens-deut': [2880, 1800],
    'lens-forced': [2880, 1800],
    'lens-mono': [2880, 1800],
    'lens-small': [1440, 900],
    'lens-off': [2880, 1799]
};
for (const [name, [w, h]] of Object.entries(FILES)) writeFileSync(join(dir, `${name}.png`), png(w, h));
writeFileSync(join(dir, 'lens-square.png'), png(1000, 1000));
writeFileSync(join(dir, 'lens-text.png'), 'this is not a picture, but long enough to be read');
const ctx = {
    shot: (ref) => {
        const name = ref.split('/')[1];
        return { ref, url: `assets/hero/lens/${name}.png`, file: join(dir, `${name}.png`) };
    }
};

// The approved draft's lens (idea-lens.js): the window, then the slab with Deuteranopia, switching to Forced colors; 9 s. Its
// camera is two keys of an app beat: the whole window for 0.5 s, then one push onto the cards (the draft's 960, 540 to
// 1061, 438 at 1 to 1.55).
const DEUT = { shot: 'video/lens-deut', label: 'Deuteranopia' };
const FORCED = { shot: 'video/lens-forced', label: 'Forced colors' };
const MONO = { shot: 'video/lens-mono', label: 'Achromatopsia' };
const CAM = [
    { t: 0, cx: 960, cy: 540, z: 1, hold: 0.5 },
    { t: 2.5, cx: 1061, cy: 438, z: 1.55 }
];
const SPEC = { id: 'lens', kind: 'lens', dur: 9, base: 'video/lens-base', sims: [DEUT, FORCED], cam: CAM, cap: 'As others see it. **Side by side.**' };
const PAN_IN = { in: 'pan', out: 'none' };
const HANDOVER_IN = { in: 'handover', out: 'none' };
const data = lens.data(SPEC, ctx);
const refuse = (spec, re) => assert.throws(() => lens.data({ ...SPEC, ...spec }, ctx), re);

// ---------- registry, material, refusals

test('lens is registered under its name and asks for the shot of the base and of every simulation', () => {
    assert.equal(PATTERNS.lens, lens);
    assert.equal(lens.name, 'lens');
    assert.deepEqual(lens.shots(SPEC), ['video/lens-base', 'video/lens-deut', 'video/lens-forced']);
    assert.deepEqual(lens.shots({ ...SPEC, sims: [DEUT] }), ['video/lens-base', 'video/lens-deut']);
    assert.throws(() => lens.shots({ ...SPEC, base: 'lens-base' }), /scene 'lens': .*base.*'build\/name'/);
    assert.throws(() => lens.shots({ ...SPEC, base: undefined }), /scene 'lens': .*base/);
    assert.throws(() => lens.shots({ ...SPEC, sims: undefined }), /scene 'lens': .*sims/);
    assert.throws(() => lens.shots({ ...SPEC, sims: [] }), /scene 'lens': a lens needs at least one simulation/);
    assert.throws(() => lens.shots({ ...SPEC, sims: [{ ...DEUT, shot: 'deut' }] }), /scene 'lens': simulation 0 .*'build\/name'/);
    assert.throws(() => lens.shots({ ...SPEC, sims: [DEUT, { ...FORCED, shot: undefined }] }), /scene 'lens': simulation 1 \('Forced colors'\).*'build\/name'/);
});

test('the scene’s data holds the pictures’ urls, the labels, the camera’s keys and when the lens switches and leaves', () => {
    assert.equal(data.base, 'assets/hero/lens/lens-base.png');
    assert.deepEqual(data.sims, [
        { url: 'assets/hero/lens/lens-deut.png', label: 'Deuteranopia' },
        { url: 'assets/hero/lens/lens-forced.png', label: 'Forced colors' }
    ]);
    assert.deepEqual(data.keys, CAM);
    assert.equal(data.own, 9);
    assert.deepEqual(data.switches, [4.5]);
    near(data.leave, 7.5);
    assert.equal(data.seen, false);
    assert.equal(lens.data({ ...SPEC, dur: 10, edges: PAN_IN }, ctx).seen, true);
    assert.equal(lens.data({ ...SPEC, dur: 10, edges: HANDOVER_IN }, ctx).seen, true);
    // a pan in takes PAN.dur of the scene before its own time starts
    near(lens.data({ ...SPEC, dur: 10, edges: PAN_IN }, ctx).own, 10 - PAN.dur);
    // it is plain JSON, which the page carries
    assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
});

test('base and simulations must align', () => {
    // one page captured with and without the simulation: the same size, or the lens would show a picture that is not the base's
    refuse({ sims: [DEUT, { shot: 'video/lens-small', label: 'Small' }] }, /scene 'lens': .*'video\/lens-small'.*1440 x 900.*'video\/lens-base'.*2880 x 1800/);
    refuse({ sims: [{ shot: 'video/lens-off', label: 'Off by a row' }] }, /scene 'lens': .*'video\/lens-off'.*2880 x 1799.*'video\/lens-base'.*2880 x 1800/);
    refuse({ base: 'video/lens-small' }, /scene 'lens': .*'video\/lens-deut'.*2880 x 1800.*'video\/lens-small'.*1440 x 900/);
    assert.doesNotThrow(() => lens.data({ ...SPEC, sims: [DEUT, FORCED, MONO], dur: 12 }, ctx));
    // the pictures are the app window: 1440 x 900 at any scale, or they would be stretched over it
    refuse({ base: 'video/lens-square', sims: [{ shot: 'video/lens-square', label: 'Square' }] }, /scene 'lens': .*'video\/lens-square'.*1000 x 1000.*1440:900/);
    // a file that is no PNG, and one that is not there, are said with the scene and the shot
    refuse({ sims: [{ shot: 'video/lens-text', label: 'Text' }] }, /scene 'lens': .*'video\/lens-text'.*not a PNG/);
    refuse({ sims: [{ shot: 'video/lens-gone', label: 'Gone' }] }, /scene 'lens': .*'video\/lens-gone'.*(ENOENT|no such file)/);
});

test('a spec that cannot be drawn is refused with the scene named', () => {
    refuse({ sims: undefined }, /scene 'lens': .*sims/);
    refuse({ sims: [] }, /scene 'lens': a lens needs at least one simulation/);
    refuse({ sims: [DEUT, FORCED, MONO, DEUT, FORCED] }, /scene 'lens': a lens shows at most 4 simulations.*5/);
    refuse({ sims: [{ ...DEUT, label: '' }] }, /scene 'lens': simulation 0 needs a label/);
    refuse({ sims: [DEUT, { ...FORCED, label: 7 }] }, /scene 'lens': simulation 1 .*label/);
    refuse({ sims: [{ ...DEUT, label: 'A label that is far too long for the pill' }] }, /scene 'lens': simulation 0 \('A label that.*24 characters/);
    refuse({ base: undefined }, /scene 'lens': .*base/);
    // the camera: keys like an app beat's
    refuse({ cam: undefined }, /scene 'lens': a lens needs cam/);
    refuse({ cam: [] }, /scene 'lens': a lens needs cam/);
    refuse({ cam: [{ t: 0, cx: 960, cy: 540 }] }, /scene 'lens': cam key 0 .*cx, cy and z/);
    refuse({ cam: [{ t: 0, cx: 960, cy: 540, z: 0.9 }] }, /scene 'lens': cam key 0: z.*1.*0\.9/);
    refuse(
        {
            cam: [
                { t: 0, cx: 960, cy: 540, z: 1, hold: 1 },
                { t: 1, cx: 1000, cy: 540, z: 1 }
            ]
        },
        /scene 'lens': cam key 1: t is 1.*hold/
    );
    refuse(
        {
            cam: [
                { t: 2, cx: 960, cy: 540, z: 1 },
                { t: 1, cx: 1000, cy: 540, z: 1 }
            ]
        },
        /scene 'lens': cam key 1: t is 1/
    );
    refuse({ cam: [{ t: 0, cx: 960, cy: 540, z: 1, drift: [1, 0] }] }, /scene 'lens': cam key 0: drift/);
    // a drift that pulls the zoom below 1 ends in a frame where the ground's seam shows
    refuse({ cam: [{ t: 0, cx: 960, cy: 540, z: 1, drift: [0, 0, -0.01] }] }, /scene 'lens': .*zoom.*below 1/);
});

test('the lens has to be gone before the scene ends: a pan in and a pan out take their share of dur', () => {
    const gone = data.leave + C.LEAVE.dur;
    near(gone, 8.6);
    refuse({ dur: 8.5 }, /scene 'lens': the lens has left 8\.6 s after the scene stands, but it has 8\.5 s of its own: lengthen dur/);
    assert.doesNotThrow(() => lens.data({ ...SPEC, dur: gone }, ctx));
    refuse({ dur: gone + PAN.dur - 0.01, edges: PAN_IN }, /scene 'lens': .*8\.6 s.*of its own/);
    assert.doesNotThrow(() => lens.data({ ...SPEC, dur: gone + PAN.dur, edges: PAN_IN }, ctx));
    refuse({ dur: gone + PAN.dur - 0.01, edges: { in: 'cut', out: 'pan' } }, /scene 'lens': .*8\.6 s.*of its own/);
    assert.doesNotThrow(() => lens.data({ ...SPEC, dur: gone + PAN.dur, edges: { in: 'cut', out: 'pan' } }, ctx));
    refuse({ dur: gone + 2 * PAN.dur - 0.01, edges: { in: 'pan', out: 'pan' } }, /scene 'lens': .*of its own/);
    assert.doesNotThrow(() => lens.data({ ...SPEC, dur: gone + 2 * PAN.dur, edges: { in: 'pan', out: 'pan' } }, ctx));
    // a lens that shows more simulations stays longer
    refuse({ sims: [DEUT, FORCED, MONO] }, /scene 'lens': .*10\.6 s.*9 s of its own/);
    assert.doesNotThrow(() => lens.data({ ...SPEC, sims: [DEUT, FORCED, MONO], dur: 10.6 }, ctx));
});

// ---------- the simulations switch

test('the lens switches simulation once per entry', () => {
    const simAt = pure('simAt');
    // two simulations: one switch, at the draft's 4.5 s, and not a frame before
    assert.equal(simAt(0, data), 0);
    assert.equal(simAt(4.5 - 1e-9, data), 0);
    assert.equal(simAt(4.5, data), 1);
    assert.equal(simAt(30, data), 1);
    // however many it shows, it goes from one to the next exactly once each, at the times `data` gives, in order, never back
    for (const sims of [[DEUT], [DEUT, FORCED], [DEUT, FORCED, MONO], [DEUT, FORCED, MONO, DEUT]]) {
        const many = lens.data({ ...SPEC, sims, dur: 14 }, ctx);
        assert.equal(many.switches.length, sims.length - 1);
        assert.deepEqual(many.switches, pure('switchTimes')(sims.length, C));
        let last = simAt(0, many);
        const jumps = [];
        for (let i = 0; i <= 14 * 200; i++) {
            const t = i / 200;
            const now = simAt(t, many);
            if (now !== last) {
                assert.equal(now, last + 1, `one step at ${t}`);
                jumps.push(t);
            }
            last = now;
        }
        assert.equal(last, sims.length - 1);
        assert.deepEqual(jumps, many.switches);
        // the wipes do not run into each other, and the lens leaves after the last one is over
        many.switches.forEach((s, i) => assert.ok(i === 0 || s - many.switches[i - 1] >= C.SWITCH.dur));
        near(many.leave, (many.switches.at(-1) ?? C.SWITCH.at) + C.SWITCH.dur + C.SWITCH.hold);
    }
});

test('the wipe runs across the slab and ends on the next simulation: the picture never jumps', () => {
    const wipeAt = pure('wipeAt');
    const many = lens.data({ ...SPEC, sims: [DEUT, FORCED, MONO], dur: 11 }, ctx);
    const [s0, s1] = many.switches;
    // before the first: the first simulation, the line off the slab (the draft's -2)
    assert.deepEqual(wipeAt(0, many, C), { from: 0, to: 0, line: -2 });
    assert.deepEqual(wipeAt(s0 - 1e-9, many, C), { from: 0, to: 0, line: -2 });
    // it begins with the line just left of the slab and the next simulation behind it, to its left
    const begin = wipeAt(s0, many, C);
    assert.deepEqual([begin.from, begin.to], [0, 1]);
    near(begin.line, -1.08);
    // it runs left to right, never back, and ends right of the slab
    let last = -Infinity;
    for (let t = s0; t < s0 + C.SWITCH.dur; t += 0.01) {
        const w = wipeAt(t, many, C);
        assert.deepEqual([w.from, w.to], [0, 1]);
        assert.ok(w.line >= last, `monotone at ${t}`);
        last = w.line;
    }
    near(last, 1.08, 0.01);
    // when it is over every pixel of the slab is the next simulation's, and stays: the same picture, the line parked off the slab
    assert.deepEqual(wipeAt(s0 + C.SWITCH.dur, many, C), { from: 1, to: 1, line: -2 });
    assert.deepEqual(wipeAt(s1 - 1e-9, many, C), { from: 1, to: 1, line: -2 });
    assert.deepEqual([wipeAt(s1, many, C).from, wipeAt(s1, many, C).to], [1, 2]);
    assert.deepEqual(wipeAt(30, many, C), { from: 2, to: 2, line: -2 });
    // one simulation: nothing to switch to, the same picture throughout
    const one = lens.data({ ...SPEC, sims: [DEUT] }, ctx);
    for (const t of [0, 3, 4.5, 5, 8]) assert.deepEqual(wipeAt(t, one, C), { from: 0, to: 0, line: -2 });
});

test('the pill’s label swaps while the line crosses, and follows the switches', () => {
    const labelAt = pure('labelAt');
    // the draft: from 0.25 s into the wipe (4.75 s), 0.35 s long
    assert.equal(labelAt(0, data, C), 0);
    assert.equal(labelAt(4.75, data, C), 0);
    near(labelAt(4.75 + 0.175, data, C), 0.5);
    assert.equal(labelAt(5.2, data, C), 1);
    assert.equal(labelAt(30, data, C), 1);
    // the swap lies inside the wipe
    assert.ok(C.SWITCH.dur > C.LABEL.after + C.LABEL.dur);
    const many = lens.data({ ...SPEC, sims: [DEUT, FORCED, MONO], dur: 11 }, ctx);
    assert.equal(labelAt(30, many, C), 2);
    assert.equal(labelAt(many.switches[0] + 1.2, many, C), 1);
});

// ---------- the slab

test('the slab slides in from beyond the left edge, rests on the cards and leaves beyond the right edge', () => {
    const slab = pure('slab');
    const on = pure('slabOn');
    // the draft's path: -330 to 1150 in 0.8..3.0 s, on to 1300 by the time it leaves, then out to 2550 in 1.1 s
    near(slab(0.8, data, C).x, -330);
    near(slab(3.0, data, C).x, 1150);
    near(slab(data.leave, data, C).x, 1300);
    near(slab(data.leave + C.LEAVE.dur, data, C).x, 2550);
    // it moves one way only
    let last = -Infinity;
    for (let t = 0; t <= 9; t += 0.01) {
        const x = slab(t, data, C).x;
        assert.ok(x >= last - 1e-9, `to the right at ${t}`);
        last = x;
        assert.equal(slab(t, data, C).y, 318);
    }
    // it is there from 0.8 s, not before
    assert.equal(on(0.8, C), 0);
    assert.equal(on(1.06, C), 1);
    assert.equal(on(0, C), 0);
    // its speed leans the light: at rest at both ends of its way in and out the lean is the draft's 0.12 then 0
    assert.equal(slab(3.0, data, C).v, 0.12);
    assert.equal(slab(5, data, C).v, 0.12);
    near(slab(8.6, data, C).v, 1);
    assert.equal(slab(0.8, data, C).v, 0);
    // a lens with more simulations rests longer: the way in and the way out are the same
    const many = lens.data({ ...SPEC, sims: [DEUT, FORCED, MONO], dur: 11 }, ctx);
    near(slab(3.0, many, C).x, 1150);
    near(slab(many.leave, many, C).x, 1300);
    near(slab(many.leave + C.LEAVE.dur, many, C).x, 2550);
});

test('the lens stays inside the canvas', () => {
    const inside = (box, what) => {
        assert.ok(box.left >= 0 && box.right <= 1920 && box.top >= 0 && box.bottom <= 1080, `${what}: ${JSON.stringify(box)}`);
    };
    // from the moment it has slid in until it leaves, the whole slab is in the picture, through the camera's keys
    for (let t = 3.0; t <= data.leave; t += 0.05) {
        inside(lensBox(t, data, C), `at ${t}`);
        // and so is the pill under it: its top left corner, and its bottom edge
        const pill = pure('pillPlace')(t, data, C);
        assert.ok(pill.x >= 0 && pill.y >= 0 && pill.y + C.PILL.h * pill.k <= 1080, `the pill at ${t}: ${JSON.stringify(pill)}`);
    }
    // it comes in from beyond the left edge and goes out beyond the right one, so it never pops in or out
    assert.ok(lensBox(0.8, data, C).right < 0);
    assert.ok(lensBox(data.leave + C.LEAVE.dur, data, C).left > 1920);
    // the slab is on the cards, which the camera pushes onto: right of the window's middle (960) at rest, its top below the window's top
    assert.ok(lensBox(5, data, C).left > 400);
    // a camera that puts the resting slab out of the picture is refused, with the time
    refuse({ cam: [{ t: 0, cx: 1400, cy: 540, z: 1.6 }] }, /scene 'lens': .*leaves the canvas.*at 3 s/);
    refuse(
        {
            cam: [
                { t: 0, cx: 960, cy: 540, z: 1, hold: 4 },
                { t: 5, cx: 1500, cy: 300, z: 1.9 }
            ]
        },
        /scene 'lens': .*leaves the canvas/
    );
});

// ---------- the camera of the ground

// the key arithmetic is the app beat's: a lens between two app beats moves the ground as they do
const KEYED = [
    [CAM, 9],
    [
        [
            { t: 0, cx: 960, cy: 540, z: 1, hold: 0.8 },
            { t: 2.4, cx: 1240, cy: 400, z: 1.6, hold: 0.5 },
            { t: 4, cx: 1300, cy: 420, z: 1.9, drift: [-2, 0, 0.01] }
        ],
        9
    ],
    [[{ t: 0, cx: 1013.337, cy: 477.7211, z: 1.2345678 }], 9],
    [[{ t: 0.5, cx: 960, cy: 540, z: 1, drift: [3, -2, 0.02] }], 9],
    [CAM, 9.6]
];

test('the camera is the app beat’s key arithmetic: pinned equal to the ground’s own, entered by a cut or a pan', () => {
    for (const [keys, dur] of KEYED) {
        for (const edges of [STILL, PAN_IN, { in: 'cut', out: 'pan' }]) {
            // the geometry is not under test: keys that put the slab out of the picture would be refused, so the pattern is asked for its camera with the data of the draft
            const d = { ...data, keys, own: Math.round((dur - (edges.in === 'pan' ? PAN.dur : 0)) * 100) / 100 };
            const at = cameraPath([{ id: 'lens', start: 0, dur, edges }], [{ id: 'lens', kind: 'app', cam: keys }]);
            const stands = edges.in === 'pan' ? PAN.dur : 0;
            for (let tau = 0; tau <= d.own + 1e-9; tau += 0.0371) {
                const ground = at(stands + tau);
                const mine = lens.camera(tau, d, C);
                near(mine.cx, ground.x + 960, 1e-9);
                near(mine.cy, ground.y + 540, 1e-9);
                near(mine.z, ground.z, 1e-12);
            }
        }
    }
    // held before it and after it, as the runtime clamps the scene's own time
    near(lens.camera(0, data, C).cx, 960);
    near(lens.camera(30, data, C).cx, 1061);
    near(lens.camera(30, data, C).z, 1.55);
    // the key arithmetic is the page's own source: one of pure, which is what the scene frames the picture by
    assert.equal(lens.camera, pure('camera'));
    // its ease is GSAP's power3.inOut, the one an app beat's camera is tweened with
    for (let p = 0; p <= 1; p += 0.01) assert.equal(pure('camEase')(p), ease(p), `at ${p}`);
    // it moves: the push lies between 0.5 s and 2.5 s, and the zoom never goes below 1
    let z = 1;
    for (let t = 0; t <= 9; t += 0.05) z = Math.min(z, lens.camera(t, data, C).z);
    assert.ok(z >= 1);
    assert.deepEqual(lens.camera(0.5, data, C), { cx: 960, cy: 540, z: 1 });
    assert.ok(lens.camera(1.5, data, C).z > 1.2 && lens.camera(1.5, data, C).z < 1.4);
});

// ---------- the way in, the sound, the film

test('entered by a pan or a handover, the window and its first picture are there from the first frame; otherwise it fades in', async () => {
    const opacity = pure('opacityAt');
    // a handover is an invisible cut from an app beat on the same window: the lens starts in the window, so it is there at τ = 0 too
    const seen = [PAN_IN, HANDOVER_IN, { in: 'handover', out: 'pan' }].map((edges) => lens.data({ ...SPEC, dur: 10, edges }, ctx));
    for (const here of seen) for (const t of [0, 0.02, 0.15, 1, 5]) assert.equal(opacity(t, here, C), 1, `${JSON.stringify(here.seen)} at ${t}`);
    for (const edges of [undefined, { in: 'none', out: 'none' }, { in: 'cut', out: 'pan' }]) {
        const plain = lens.data({ ...SPEC, dur: 10, edges }, ctx);
        // the draft: from nothing, in 0.3 s
        assert.equal(opacity(0, plain, C), 0, JSON.stringify(edges));
        near(opacity(0.15, plain, C), 0.5);
        assert.equal(opacity(0.3, plain, C), 1);
        assert.equal(opacity(5, plain, C), 1);
    }
    // the scene carries it in the shader's fade, which also takes the pill
    const cut = await stand(data);
    cut.scene.draw(0);
    assert.equal(cut.uniforms().uFade.value, 0);
    cut.scene.draw(0.15);
    near(cut.uniforms().uFade.value, 0.5);
    for (const edges of [PAN_IN, HANDOVER_IN]) {
        const entered = await stand(lens.data({ ...SPEC, dur: 10, edges }, ctx));
        entered.scene.draw(0);
        assert.equal(entered.uniforms().uFade.value, 1, edges.in);
    }
});

test('a lens sounds one soft whoosh-short for each switch', () => {
    assert.deepEqual(lens.sfx(SPEC, C), [{ name: 'whoosh-short', at: 4.6, volume: 0.18 }]);
    assert.deepEqual(lens.sfx({ ...SPEC, sims: [DEUT] }, C), []);
    assert.deepEqual(
        lens.sfx({ ...SPEC, sims: [DEUT, FORCED, MONO] }, C).map((s) => s.at),
        [4.6, 6.6]
    );
    // it is the scene's own time: a pan in puts it after the pan, like every other sound of the scene
    const at = (edges) => heroComposition(lens, { ...SPEC, dur: 11, edges }, ctx).sfx.filter((s) => s[0] === 'whoosh-short');
    assert.deepEqual(at({ in: 'cut', out: 'none' }), [['whoosh-short', 4.6, 0.18]]);
    near(at({ in: 'pan', out: 'none' })[0][1], 4.6 + PAN.dur);
    // the pans' own whoosh is the runtime's (a different file)
    assert.equal(at({ in: 'cut', out: 'pan' }).length, 1);
});

test('a lens scene is a hero scene: its source, its camera for the ground, and no ground of its own', () => {
    const { html, camera } = heroComposition(lens, { ...SPEC, edges: { in: 'cut', out: 'handover' } }, ctx);
    for (const fn of lens.pure) assert.ok(html.includes(String(fn)), fn.name);
    assert.ok(html.includes(String(lens.scene)));
    assert.doesNotMatch(html, /Math\.random\(/);
    assert.doesNotMatch(html, /requestAnimationFrame/);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.doesNotMatch(html, /class="ground"/);
    // the build hands the ground the scene's camera at the scene's own time: the camera the picture is framed by
    assert.deepEqual(camera(0.5), { cx: 960, cy: 540, z: 1 });
    assert.deepEqual(camera(1.5), lens.camera(1.5, data, C));
    assert.ok(camera(1.5).cx > 960);
    assert.deepEqual(camera(30), lens.camera(30, data, C));
    // a pattern that writes itself into the page needs every helper it names to be listed
    const listed = new Set(lens.pure.map((fn) => fn.name));
    for (const fn of lens.pure)
        for (const used of String(fn).match(
            /\b(?:clamp01|seg|lerp|p2InOut|p3Out|p2In|camEase|cents|camera|slab|simAt|wipeAt|fontOf|tracked|pillPlace|pillLayout)\b(?=\()/g
        ) ?? [])
            assert.ok(listed.has(used), `${fn.name} calls ${used}`);
});

// ---------- the page: the pattern's source alone, with the page's three.js replaced by a recording one

// a 2D context that records what is drawn; text measures 0.55 em a letter; `filter` is there like in Chromium
function recorder({ filter = true } = {}) {
    const calls = [];
    let font = '';
    const g = new Proxy(
        {},
        {
            has: (_, name) => (name === 'filter' ? filter : true),
            get: (_, name) => {
                if (name === 'measureText') return (text) => ({ width: text.length * 0.55 * Number(/(\d+)px/.exec(font)?.[1] ?? 10) });
                return (...args) => calls.push([name, ...args]);
            },
            set: (_, name, value) => {
                if (name === 'font') font = value;
                calls.push(['set', name, value]);
                return true;
            }
        }
    );
    // every fillText with the font, the fill, the alpha and the filter it is drawn with (save and restore keep the state)
    const texts = () => {
        let state = {};
        const saved = [];
        const out = [];
        for (const [name, ...args] of calls) {
            if (name === 'set') state[args[0]] = args[1];
            else if (name === 'save') saved.push({ ...state });
            else if (name === 'restore') state = saved.pop();
            else if (name === 'fillText')
                out.push({ text: args[0], x: args[1], y: args[2], font: state.font, fill: state.fillStyle, alpha: state.globalAlpha ?? 1, filter: state.filter });
        }
        return out;
    };
    return { g, calls, texts };
}

// A page for `lens.scene`, run from the pattern's source in a context of its own. three.js is the real one but for the renderer
// (no GPU here) and the texture loader (no files); `document` makes the pill's canvas, whose 2D context records.
async function stand(sceneData, { fonts = [{}], filter = true } = {}) {
    const renders = [];
    const loaded = [];
    const options = [];
    const textures = [];
    const compiled = [];
    const painter = recorder({ filter });
    class Renderer {
        constructor(o) {
            options.push(o);
            this.capabilities = { getMaxAnisotropy: () => 4 };
        }
        setSize(...size) {
            options.push({ size });
        }
        setPixelRatio() {}
        setClearColor(color, alpha) {
            options.push({ clear: [color, alpha] });
        }
        compile(scene, camera) {
            compiled.push({ scene, camera });
        }
        initTexture(texture) {
            compiled.push({ texture });
        }
        render(scene, camera) {
            renders.push({ scene, camera });
        }
    }
    class Loader {
        async loadAsync(url) {
            loaded.push(url);
            const texture = new THREE.Texture();
            texture.name = url;
            textures.push(texture);
            return texture;
        }
    }
    const made = [];
    const document = {
        createElement: () => {
            const canvas = { width: 0, height: 0, getContext: () => painter.g };
            made.push(canvas);
            return canvas;
        },
        fonts: { load: async (spec) => (loaded.push(`font ${spec}`), fonts) }
    };
    class Path2D {
        constructor(d) {
            this.d = d;
        }
    }
    const context = createContext({ document, Path2D, THREE: { ...THREE, WebGLRenderer: Renderer, TextureLoader: Loader } });
    runInContext(heroSource(lens), context);
    const canvas = { style: {} };
    const built = await runInContext('SCENE', context)(context.THREE, canvas, sceneData, runInContext('CONSTS', context));
    const mesh = () => renders.at(-1).scene.children[0];
    return { scene: built, renders, loaded, options, canvas, painter, made, textures, compiled, mesh, uniforms: () => mesh().material.uniforms };
}

test('the scene builds from the pattern source alone, on a transparent canvas, from the film’s pictures and fonts', async () => {
    const page = await stand(data);
    // the base and both simulations, and the two fonts the pill is painted in
    for (const url of [data.base, ...data.sims.map((s) => s.url)]) assert.ok(page.loaded.includes(url), url);
    assert.ok(page.loaded.includes("font 700 12px 'Inter Prism'") && page.loaded.includes("font 500 17px 'JBM Prism'"));
    // it draws on the page's transparent canvas: the film's ground is the only ground
    assert.equal(page.options[0].alpha, true);
    assert.deepEqual(page.options[1].size, [1920, 1080, false]);
    assert.deepEqual(page.options[2].clear, [0x000000, 0]);
    // the pictures are drawn as they are (no colour conversion), as the app beat's window has the same pixels
    for (const tx of page.textures) assert.equal(tx.colorSpace, THREE.NoColorSpace, tx.name);
    page.scene.draw(2);
    // one plane over the whole canvas, one draw, and nothing in it but the lens' shader
    assert.equal(page.renders.length, 1);
    assert.equal(page.renders[0].scene.children.length, 1);
    assert.equal(page.mesh().material.isShaderMaterial, true);
    // every shader is compiled and every texture is on the GPU before the first frame
    assert.ok(page.compiled.some((c) => c.scene));
    for (const tx of [...page.textures, page.uniforms().uPill.value])
        assert.ok(
            page.compiled.some((c) => c.texture === tx),
            tx.name ?? 'the pill'
        );
});

test('the scene says which font the page lacks', async () => {
    await assert.rejects(stand(data, { fonts: [] }), /'Inter Prism'.*look\.mjs FONTS/);
});

test('draw hands the shader what the pure functions say, at any time', async () => {
    const page = await stand(data);
    const wipeAt = pure('wipeAt');
    const slab = pure('slab');
    const place = pure('pillPlace');
    for (const t of [0, 0.4, 0.9, 1.7, 2.6, 3.4, 4.6, 4.9, 5.2, 6.8, 7.6, 8.2, 9]) {
        page.scene.draw(t);
        const u = page.uniforms();
        const cam = lens.camera(t, data, C);
        const L = slab(t, data, C);
        const w = wipeAt(t, data, C);
        assert.deepEqual(u.uCam.value.toArray(), [cam.cx, cam.cy, cam.z], `camera at ${t}`);
        assert.deepEqual(u.uLens.value.toArray(), [L.x, L.y, L.hw, L.hh], `slab at ${t}`);
        assert.equal(u.uSk.value, L.sk);
        assert.equal(u.uR.value, L.r);
        near(u.uTilt.value, L.v * 0.35);
        near(u.uSheen.value, -(L.x - 900) * 0.45 + 40);
        assert.equal(u.uWipe.value, w.line);
        // the textures it shows through: the base always, the simulations by the wipe
        assert.equal(u.uBase.value.name, data.base);
        assert.equal(u.uA.value.name, data.sims[w.from].url, `A at ${t}`);
        assert.equal(u.uB.value.name, data.sims[w.to].url, `B at ${t}`);
        const p = place(t, data, C);
        assert.deepEqual(u.uPillAt.value.toArray(), [p.x, p.y]);
        assert.equal(u.uPillK.value, p.k);
        assert.equal(u.uPillOn.value, pure('pillOn')(t, data, C));
    }
    // the slab is there from 0.8 s; the draft's resolution and window are the stage's
    page.scene.draw(0.5);
    assert.equal(page.uniforms().uOn.value, 0);
    page.scene.draw(2);
    assert.equal(page.uniforms().uOn.value, 1);
    assert.deepEqual(page.uniforms().uRes.value.toArray(), [1920, 1080]);
});

test('the shader draws the window and the slab with the shared look of the window, over nothing', () => {
    assert.ok(C.FRAG.includes(BOX) && C.FRAG.includes(CSS_SHADOW) && C.FRAG.includes(LANDED), 'the shared chunks');
    // the chunks only define them: the window's own pixels are made by calls in main
    const main = C.FRAG.slice(C.FRAG.indexOf('void main'));
    assert.ok(main.includes('landedEdge('), 'the window is the landed one');
    assert.ok(main.includes('cssShadow('), 'with the app window’s shadow');
    // no ground of its own: the glows and the fill of the draft are gone, and the canvas starts clear
    assert.doesNotMatch(C.FRAG, /radial|glow|uBack/i);
    // the pictures are sampled top row first (a texture is bottom row first)
    assert.match(C.FRAG, /1\.0? - uv\.y|1\. - uv\.y/);
});

test('draw is a pure function of the time: any order of seeks gives the same picture', async () => {
    const page = await stand(data);
    const state = () => {
        const mesh = page.mesh();
        return JSON.stringify({
            mesh: [mesh.visible, mesh.position.toArray(), mesh.material.transparent, mesh.material.version, mesh.material.blending],
            uniforms: Object.entries(mesh.material.uniforms).map(([name, u]) => [
                name,
                u.value?.toArray?.() ?? u.value?.name ?? (typeof u.value === 'number' ? u.value : '')
            ]),
            // what the pill's texture was last painted with (its version only counts the repaints, which depend on the order)
            paint: JSON.stringify(page.painter.calls.slice(page.painter.calls.findLastIndex(([name]) => name === 'clearRect')))
        });
    };
    const at = (t) => (page.scene.draw(t), state());
    const first = [1.2, 3.3, 4.7, 5.0, 6.6, 8.2].map(at);
    // the same times again, backwards and with others between them
    const again = [8.2, 0.2, 6.6, 5.0, 4, 4.7, 3.3, 8, 1.2].map(at);
    assert.equal(again[8], first[0]);
    assert.equal(again[0], first[5]);
    assert.equal(again[2], first[4]);
    assert.equal(again[3], first[3]);
    assert.equal(again[5], first[2]);
    assert.equal(again[6], first[1]);
    assert.notEqual(first[0], first[1]);
});

// A material that is compiled opaque has its program fixed until `needsUpdate` (three.js programs.opaque): what fades has to be
// transparent from its creation, and `draw` must never flip a flag that needs a recompile, or the frame would depend on which
// frame came first. The stub renderer cannot see the GPU, so the flags and the version are what is pinned.
test('draw never flips a flag that needs a recompile, whatever frame came first', async () => {
    const page = await stand(data);
    page.scene.draw(0);
    const material = page.mesh().material;
    assert.equal(material.transparent, true);
    const start = [material.transparent, material.version, material.blending, material.depthTest, material.depthWrite, material.side];
    for (const t of [5, 8.6, 9, 0.3, 4.6, 3, 7.6, 2]) {
        page.scene.draw(t);
        assert.deepEqual([material.transparent, material.version, material.blending, material.depthTest, material.depthWrite, material.side], start, `at ${t}`);
    }
});

test('the pill is painted again only while its label swaps', async () => {
    const page = await stand(data);
    const version = (t) => (page.scene.draw(t), page.uniforms().uPill.value.version);
    const v0 = version(0);
    for (const t of [1, 2.5, 4.74, 0.3, 4.75]) assert.equal(version(t), v0, `at ${t}`);
    // while the label swaps (4.75 to 5.1 s) it is painted for the label's own position, once for each
    const v1 = version(4.9);
    assert.ok(v1 > v0);
    assert.equal(version(4.9), v1);
    assert.ok(version(5.0) > v1);
    // when the swap is over it is the last position, and it stays
    const v2 = version(5.2);
    assert.equal(version(6), v2);
    assert.equal(version(8), v2);
    // sought back to before the swap it is painted for the first label again (the texture is a function of time, not of what was before)
    const lastLabel = (t) => {
        page.scene.draw(t);
        return page.painter
            .texts()
            .filter((x) => data.sims.some((s) => s.label === x.text))
            .at(-1).text;
    };
    assert.equal(lastLabel(6), 'Forced colors');
    assert.equal(lastLabel(2), 'Deuteranopia');
});

// ---------- the pill

test('the pill hangs below the slab’s bottom left corner and scales with the camera', () => {
    const place = pure('pillPlace');
    const slab = pure('slab');
    for (const t of [1.0, 2.0, 3.5, 6.0, 7.4]) {
        const p = place(t, data, C);
        const cam = lens.camera(t, data, C);
        const L = slab(t, data, C);
        // the draft's: 4 px in from the bottom left corner (the slab leans: its bottom edge starts sk left of it), 14 px below it
        near(p.x, (L.x - L.hw - L.sk + 4 - cam.cx) * cam.z + 960);
        near(p.y, (L.y + L.hh + 14 - cam.cy) * cam.z + 540);
        near(p.k, cam.z * 0.82);
    }
    // it comes up from 2.3 s and goes just before the slab does
    const on = pure('pillOn');
    assert.equal(on(2.3, data, C), 0);
    assert.equal(on(2.7, data, C), 1);
    assert.equal(on(5, data, C), 1);
    assert.equal(on(data.leave - 0.05, data, C), 1);
    assert.equal(on(data.leave + 0.3, data, C), 0);
    assert.equal(on(0, data, C), 0);
});

test('the pill’s painting: the ring, the eye, the key and the labels in the film’s fonts, swapping with a blur', () => {
    const paint = pure('paintPill');
    const layout = pure('pillLayout');
    const r = recorder();
    const icon = { d: C.EYE };
    const L = layout(r.g, data, C);
    // the pill is as wide as its longest label asks: the icon, the key and the widest label, with the draft's padding and gaps
    const keyW = [...C.PILL.key].reduce((w) => w + 0.55 * 12 + 12 * 0.12, 0);
    const widest = Math.max(...data.sims.map((s) => s.label.length)) * 0.55 * 17;
    assert.equal(L.w, Math.ceil(13 + 18 + 9 + keyW + 9 + widest + 16));
    near(L.kx, 40);
    near(L.vx, 40 + keyW + 9);
    // at rest on the first label: the key, in the key's font and colour, and that label only
    paint(r.g, data, C, L, 0, icon, true);
    const texts = r.texts();
    const key = texts.filter((x) => C.PILL.key.includes(x.text));
    assert.equal(key.map((x) => x.text).join(''), 'SIMULATE');
    for (const x of key) {
        assert.match(x.font, /^700 12px 'Inter Prism'/);
        assert.equal(x.fill, C.COLORS.key);
    }
    const labels = texts.filter((x) => data.sims.some((s) => s.label === x.text));
    assert.deepEqual(
        labels.map((x) => x.text),
        ['Deuteranopia']
    );
    assert.match(labels[0].font, /^500 17px 'JBM Prism'/);
    assert.equal(labels[0].fill, C.COLORS.value);
    assert.equal(labels[0].alpha, 1);
    assert.equal(labels[0].x, L.vx);
    // the eye, the ring and the pill's shadow
    assert.ok(
        r.calls.some(([n, v]) => n === 'stroke' && v === icon),
        'the eye'
    );
    assert.ok(
        r.calls.some(([n]) => n === 'arc'),
        'its pupil'
    );
    assert.ok(r.calls.some(([n, k, v]) => n === 'set' && k === 'shadowColor' && v === C.COLORS.shadow));
    assert.ok(r.calls.some(([n, k, v]) => n === 'set' && k === 'strokeStyle' && v === C.COLORS.ring));
    // half way through the swap both labels show, each at its weight, and the one that is going is blurred as much as the other is clear
    const swap = recorder();
    paint(swap.g, data, C, L, 0.25, icon, true);
    const both = swap.texts().filter((x) => data.sims.some((s) => s.label === x.text));
    assert.deepEqual(
        both.map((x) => [x.text, x.alpha]),
        [
            ['Deuteranopia', 0.75],
            ['Forced colors', 0.25]
        ]
    );
    // the draft's 6 px of blur at 2x the pill's own size: the labels' blur is (1 - weight) of it
    assert.deepEqual(
        both.map((x) => x.filter),
        [`blur(${6 * 0.25 * C.S}px)`, `blur(${6 * 0.75 * C.S}px)`]
    );
    // a browser without a canvas filter swaps by the opacity alone
    const plain = recorder({ filter: false });
    paint(plain.g, data, C, L, 0.25, icon, false);
    assert.deepEqual(
        plain
            .texts()
            .filter((x) => data.sims.some((s) => s.label === x.text))
            .map((x) => x.filter),
        [undefined, undefined]
    );
    // the whole texture is cleared first: a repaint never leaves the picture before it
    assert.equal(
        r.calls
            .find(([n]) => n === 'clearRect')
            ?.slice(1)
            .join(),
        `0,0,${(L.w + 2 * C.PILL.pad) * C.S},${(C.PILL.h + 2 * C.PILL.pad) * C.S}`
    );
});

test('the pill’s texture is sized to its widest label and mapped to the stage by the pill’s own place', async () => {
    const page = await stand(data);
    page.scene.draw(0);
    const u = page.uniforms();
    const [x, y, w, h] = u.uPillRect.value.toArray();
    const surface = page.made.find((c) => c.width > 0 && c.height > 0);
    assert.deepEqual([x, y], [-C.PILL.pad, -C.PILL.pad]);
    assert.equal(surface.width, w * C.S);
    assert.equal(surface.height, h * C.S);
    assert.equal(h, C.PILL.h + 2 * C.PILL.pad);
});
