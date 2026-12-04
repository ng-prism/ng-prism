import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { after, test } from 'node:test';
import * as THREE from 'three';
import { PATTERNS } from '../lib/hero/index.mjs';
import { heroComposition, heroSource } from '../lib/hero/runtime.mjs';
import { states } from '../lib/hero/states.mjs';
import { SPECTRUM, SYMBOL } from '../lib/look.mjs';
import { PAN } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);
const pure = (name) => states.pure.find((fn) => fn.name === name);
const C = states.consts;

// ---------- the material: PNGs of the sizes a lift writes (only the header is read, so the rest of the file is zeros)

const dir = mkdtempSync(join(tmpdir(), 'hero-states-'));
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
// The draft's cells are 504 x 144 (the Overview page's cells of the Button, as the lift captured them): five variants of four states.
// `skew` has one cell a row off, `tall` has cells that are square, `text` has one that is no picture.
for (let r = 0; r < 5; r++)
    for (let c = 0; c < 4; c++) {
        writeFileSync(join(dir, `overview-${r}${c}.png`), png(504, 144));
        writeFileSync(join(dir, `skew-${r}${c}.png`), r === 1 && c === 2 ? png(504, 145) : png(504, 144));
        writeFileSync(join(dir, `tall-${r}${c}.png`), png(504, 504));
        writeFileSync(join(dir, `text-${r}${c}.png`), r === 3 && c === 1 ? 'this is not a picture, but long enough to be read' : png(504, 144));
    }
const ctx = {
    shot: (ref) => {
        const name = ref.split('/')[1];
        return { ref, url: `assets/hero/states/${name}.png`, file: join(dir, `${name}.png`) };
    }
};

// The approved draft's states (idea-states.js): the Button's five variants, each with its four states, 8.6 s.
const VARIANTS = ['Filled', 'Outlined', 'Elevated', 'Text', 'Icon Only'];
const STATES = ['Default', 'Hover', 'Pressed', 'Focus visible'];
const HEADERS = [
    { name: 'Default', sub: 'no state' },
    { name: 'Hover', sub: 'hover → .btn' },
    { name: 'Pressed', sub: 'hover + active → .btn' },
    { name: 'Focus visible', sub: 'focus-visible → .btn' }
];
const SPEC = {
    id: 'states',
    kind: 'states',
    dur: 8.6,
    variants: VARIANTS,
    states: STATES,
    cells: 'video/overview',
    headers: HEADERS,
    cap: 'Every variant, every state. **Automatically.**'
};
const PAN_IN = { in: 'pan', out: 'none' };
const data = states.data(SPEC, ctx);
const refuse = (spec, re) => assert.throws(() => states.data({ ...SPEC, ...spec }, ctx), re);
// a smaller overview: the first `r` variants, the first `c` states
const small = (r, c, extra = {}) => ({ ...SPEC, variants: VARIANTS.slice(0, r), states: STATES.slice(0, c), headers: HEADERS.slice(0, c), ...extra });
const SETTLED = C.SETTLE.at + C.SETTLE.dur;

// ---------- registry, material, refusals

test('states is registered under its name and asks for the shot of every cell, variant by state', () => {
    assert.equal(PATTERNS.states, states);
    assert.equal(states.name, 'states');
    const every = VARIANTS.flatMap((_, r) => STATES.map((__, c) => `video/overview-${r}${c}`));
    assert.equal(every.length, 20);
    assert.deepEqual(states.shots(SPEC), every);
    assert.deepEqual(states.shots(small(2, 3)), [
        'video/overview-00',
        'video/overview-01',
        'video/overview-02',
        'video/overview-10',
        'video/overview-11',
        'video/overview-12'
    ]);
    assert.throws(() => states.shots({ ...SPEC, cells: 'overview' }), /scene 'states': .*cells.*'build\/prefix'/);
    assert.throws(() => states.shots({ ...SPEC, cells: undefined }), /scene 'states': .*cells/);
    assert.throws(() => states.shots({ ...SPEC, variants: undefined }), /scene 'states': .*variants/);
    assert.throws(() => states.shots({ ...SPEC, states: undefined }), /scene 'states': .*states/);
    assert.throws(() => states.shots({ ...SPEC, variants: [] }), /scene 'states': a states scene needs at least one variant/);
});

test('every cell is a shot: the data asks for each one, and holds its url under the scene', () => {
    const asked = [];
    const made = states.data(SPEC, { shot: (ref) => (asked.push(ref), ctx.shot(ref)) });
    assert.deepEqual(asked.filter((ref) => ref.startsWith('video/overview-')).sort(), states.shots(SPEC).sort());
    assert.equal(made.cells.length, 20);
    assert.equal(made.cells[0], 'assets/hero/states/overview-00.png');
    // variant by state, row by row
    assert.equal(made.cells[4 * 4 + 3], 'assets/hero/states/overview-43.png');
    assert.equal(made.cells[1 * 4 + 2], 'assets/hero/states/overview-12.png');
});

test('the scene’s data holds the variants, the headers, the cells, the mark, the matrix and when it is complete', () => {
    assert.equal(data.rows, 5);
    assert.equal(data.cols, 4);
    assert.deepEqual(data.variants, VARIANTS);
    assert.deepEqual(data.headers, HEADERS);
    assert.equal(data.symbol, SYMBOL);
    // the cells are as large as their pictures say: 504 x 144, which the matrix draws 330 px wide
    assert.deepEqual(data.size, { w: 504, h: 144 });
    assert.equal(data.aspect, 3.5);
    assert.deepEqual(data.grid, { cw: 330, ch: 330 / 3.5, mx: 373, my: 214 });
    near(data.done, 6.04);
    assert.equal(data.panned, false);
    assert.equal(states.data({ ...SPEC, dur: 10, edges: PAN_IN }, ctx).panned, true);
    // it is plain JSON, which the page carries
    assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
});

test('the cells must be one size, which names the scene, the shot and both sizes', () => {
    refuse({ cells: 'video/skew' }, /scene 'states': .*'video\/skew-12'.*504 x 145.*'video\/skew-00'.*504 x 144/);
    // a file that is no PNG, and one that is not there, are said with the scene and the shot
    refuse({ cells: 'video/text' }, /scene 'states': .*'video\/text-31'.*not a PNG/);
    refuse({ cells: 'video/gone' }, /scene 'states': .*'video\/gone-00'.*(ENOENT|no such file)/);
    // cells that are too tall for the matrix to hold five rows above the caption are refused with the size
    refuse({ cells: 'video/tall' }, /scene 'states': .*504 x 504.*too tall/);
});

test('a spec that cannot be drawn is refused with the scene named', () => {
    refuse({ variants: undefined }, /scene 'states': .*variants/);
    refuse({ variants: [] }, /scene 'states': a states scene needs at least one variant/);
    refuse({ variants: [...VARIANTS, 'Sixth'] }, /scene 'states': .*at most 5 variants.*one colour of the brand's spectrum.*6/);
    refuse({ variants: ['Filled', ''] }, /scene 'states': variant 1 needs a name/);
    refuse({ variants: ['Filled', 7] }, /scene 'states': variant 1 needs a name/);
    refuse({ states: undefined }, /scene 'states': .*states/);
    refuse({ states: [] }, /scene 'states': a states scene needs at least one state/);
    refuse({ states: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], headers: [...HEADERS, ...HEADERS] }, /scene 'states': .*at most 6 states.*7/);
    refuse({ states: [...STATES.slice(0, 3), ''] }, /scene 'states': state 3 needs a name/);
    refuse({ headers: undefined }, /scene 'states': .*headers/);
    refuse({ headers: HEADERS.slice(0, 3) }, /scene 'states': headers has 3 entries for 4 states/);
    refuse({ headers: [...HEADERS, HEADERS[0]] }, /scene 'states': headers has 5 entries for 4 states/);
    refuse({ headers: [{ name: '', sub: 'x' }, ...HEADERS.slice(1)] }, /scene 'states': header 0 needs a name/);
    refuse({ headers: [HEADERS[0], { name: 'Hover', sub: 4 }, ...HEADERS.slice(2)] }, /scene 'states': header 1 \('Hover'\): sub must be a string/);
    refuse({ cells: 'video/overview/x' }, /scene 'states': .*cells.*'build\/prefix'/);
    refuse({ dur: Number.NaN }, /scene 'states': dur must be a number of seconds above 0/);
    refuse({ dur: 0 }, /scene 'states': dur must be a number of seconds above 0/);
    // a header may leave its sub out: the column has the name alone
    assert.deepEqual(states.data({ ...SPEC, headers: [{ name: 'Default' }, ...HEADERS.slice(1)] }, ctx).headers[0], { name: 'Default', sub: '' });
});

test('the matrix has to be complete before the scene ends: a pan in and a pan out take their share of dur', () => {
    near(data.done, 6.04);
    refuse({ dur: 6.0 }, /scene 'states': the matrix has unfolded 6\.04 s after the scene stands, but it has 6 s of its own: lengthen dur/);
    assert.doesNotThrow(() => states.data({ ...SPEC, dur: 6.04 }, ctx));
    refuse({ dur: 6.04 + PAN.dur - 0.01, edges: PAN_IN }, /scene 'states': .*6\.04 s.*of its own/);
    assert.doesNotThrow(() => states.data({ ...SPEC, dur: 6.04 + PAN.dur, edges: PAN_IN }, ctx));
    refuse({ dur: 6.04 + PAN.dur - 0.01, edges: { in: 'cut', out: 'pan' } }, /scene 'states': .*6\.04 s.*of its own/);
    assert.doesNotThrow(() => states.data({ ...SPEC, dur: 6.04 + PAN.dur, edges: { in: 'cut', out: 'pan' } }, ctx));
    refuse({ dur: 6.04 + 2 * PAN.dur - 0.01, edges: { in: 'pan', out: 'pan' } }, /scene 'states': .*of its own/);
    // a smaller overview is complete sooner: it has fewer states to unfold and fewer rows to follow
    assert.ok(states.data(small(3, 2), ctx).done < data.done);
    assert.ok(pure('doneAt')(5, 1, C) < data.done);
});

// ---------- the matrix

test('the matrix is the draft’s for five variants of four states, and fits any smaller overview', () => {
    const grid = pure('grid');
    const cellX = pure('cellX');
    const cellY = pure('cellY');
    // the draft: cells 330 wide, 18 and 16 apart, the matrix at (373, 214), a label column of 200 px ahead of it
    assert.deepEqual(grid(5, 4, 3.5, C), { cw: 330, ch: 330 / 3.5, mx: 373, my: 214 });
    near(cellX(data, 0, C), 373 + 165);
    near(cellX(data, 3, C), 373 + 3 * 348 + 165);
    near(cellY(data, 0, C), 214 + 330 / 3.5 / 2);
    near(cellY(data, 4, C), 214 + 4 * (330 / 3.5 + 16) + 330 / 3.5 / 2);
    for (let rows = 1; rows <= 5; rows++)
        for (let cols = 1; cols <= 6; cols++) {
            const d = { rows, cols, grid: grid(rows, cols, 3.5, C) };
            const { cw, ch, mx, my } = d.grid;
            const label = `${rows} x ${cols}`;
            // the cells are never wider than the draft's, are one picture's shape, and keep their gaps
            assert.ok(cw <= 330 + 1e-9 && cw > 100, label);
            near(ch, cw / 3.5);
            for (let c = 1; c < cols; c++) near(cellX(d, c, C) - cellX(d, c - 1, C), cw + 18);
            for (let r = 1; r < rows; r++) near(cellY(d, r, C) - cellY(d, r - 1, C), ch + 16);
            // the label column and the matrix lie on the stage, side by side with the same room right and left of them
            const left = mx - 200;
            const right = mx + cols * cw + (cols - 1) * 18;
            assert.ok(left >= 0 && right <= 1920, `${label}: ${left} to ${right}`);
            near(left, 1920 - right, 1e-6);
            // from the headers' top to the bottom of the last row the matrix stays above the caption's band (the scrim starts at 756)
            assert.ok(my - 62 >= 0 && cellY(d, rows - 1, C) + ch / 2 <= 756, label);
            // fewer rows stand in the middle of the band a full matrix has
            near(my + (rows * ch + (rows - 1) * 16) / 2, 214 + (5 * ch + 4 * 16) / 2, 1e-6);
        }
});

// ---------- the fan, the settling

test('the stack comes apart into a fan: cyan on top and violet at the bottom, evenly spread about the prism’s line', () => {
    const card = pure('cardAt');
    const fan = pure('fanPose');
    // at the start every variant's default card lies on the others, where the prism's light will come out
    for (let r = 0; r < 5; r++) {
        const s = card(0.3, r, 0, data, C);
        near(s.x, C.START.x);
        near(s.y, C.START.y);
        near(s.s, C.START.s);
    }
    // the fan: rays from the prism to the cards, 14 degrees apart, the first variant on top
    for (let rows = 1; rows <= 5; rows++) {
        const d = states.data(small(rows, 4), ctx);
        const poses = Array.from({ length: rows }, (_, r) => fan(r, d, C));
        poses.forEach((p, r) => {
            const a = Math.atan2(p.y - C.FAN.y, p.x - C.FAN.x);
            near(a, ((r - (rows - 1) / 2) * 14 * Math.PI) / 180, 1e-9);
            near(Math.hypot(p.x - C.FAN.x, p.y - C.FAN.y), 640, 1e-9);
        });
        poses.slice(1).forEach((p, k) => assert.ok(p.y > poses[k].y, `${rows}: row ${k + 1} lies below row ${k}`));
        near(
            poses.reduce((sum, p) => sum + (p.y - C.FAN.y), 0),
            0,
            1e-9
        );
    }
    // the draft's fan: -28 to 28 degrees; the top card nearest to the camera, the bottom one furthest
    near(fan(0, data, C).y, 474 + 640 * Math.sin((-28 * Math.PI) / 180));
    near(fan(4, data, C).y, 474 + 640 * Math.sin((28 * Math.PI) / 180));
    assert.equal(fan(0, data, C).z, 68);
    assert.equal(fan(4, data, C).z, -68);
    // by the time the split has run its course (and before the matrix forms) the default cards stand in the fan
    for (let r = 0; r < 5; r++) {
        const s = card(3.3, r, 0, data, C);
        const p = fan(r, data, C);
        for (const k of ['x', 'y', 'z', 's', 'rx', 'ry', 'rz']) near(s[k], p[k], 1e-9);
    }
});

test('the fan settles into the overview grid: the end positions are the matrix’s cells', () => {
    const card = pure('cardAt');
    const cellX = pure('cellX');
    const cellY = pure('cellY');
    for (const d of [data, states.data(small(3, 2), ctx), states.data(small(1, 4), ctx), states.data(small(5, 1), ctx)]) {
        const at = d.done + 0.5;
        for (let r = 0; r < d.rows; r++)
            for (let c = 0; c < d.cols; c++) {
                const s = card(at, r, c, d, C);
                const label = `${d.rows} x ${d.cols}: cell ${r}${c}`;
                near(s.x, cellX(d, c, C), 1e-9);
                near(s.y, cellY(d, r, C), 1e-9);
                near(s.s, 1);
                for (const k of ['rx', 'ry', 'rz']) near(s[k], 0, 1e-12);
                // the default card is on the plane that fills the frame; a state's card lies a little behind it
                if (c === 0) near(s.z, 0);
                else assert.ok(s.z < 0 && s.z > -12, `${label}: z ${s.z}`);
                assert.equal(s.face, 1, label);
            }
    }
    // the draft's matrix, in the stage's own pixels: the Filled variant's default card at (538, 261), Icon Only's focus card at (1585, 686)
    near(card(9, 0, 0, data, C).x, 538);
    near(card(9, 0, 0, data, C).y, 214 + 330 / 3.5 / 2);
    near(card(9, 4, 3, data, C).x, 373 + 3 * 348 + 165);
});

test('the cards go home one way only: row after row, never past their cell, and the states come out from behind their variant', () => {
    const card = pure('cardAt');
    const cellX = pure('cellX');
    const cellY = pure('cellY');
    for (let r = 0; r < 5; r++) {
        let last = Infinity;
        for (let t = SETTLED - 1.8; t <= SETTLED + 0.3; t += 0.01) {
            const s = card(t, r, 0, data, C);
            const away = Math.hypot(s.x - cellX(data, 0, C), s.y - cellY(data, r, C));
            assert.ok(away <= last + 1e-9, `row ${r} comes closer at ${t}`);
            last = away;
        }
        near(last, 0, 1e-6);
    }
    // the first row starts to go home first
    assert.ok(card(C.HOME.at + 0.2, 0, 0, data, C).x < card(C.HOME.at + 0.2, 4, 0, data, C).x);
    const unfold = pure('unfoldAt');
    // a state comes out of the card of its variant, at the draft's times: the third column of the first row at 4.55 + 3 * 0.13
    near(unfold(0, 1, C), 4.68);
    near(unfold(0, 3, C), 4.94);
    near(unfold(2, 1, C), 4.78);
    for (let r = 0; r < 5; r++)
        for (let c = 1; c < 4; c++) {
            const from = unfold(r, c, C);
            const before = card(from - 1e-6, r, c, data, C);
            // nothing of it before its time, then it lies behind its variant's default card and slides out to its own cell
            assert.equal(before.face, 0);
            assert.equal(before.op, 0);
            const begin = card(from, r, c, data, C);
            assert.equal(begin.face, 1);
            assert.equal(begin.op, 1);
            near(begin.x, cellX(data, 0, C));
            let last = begin.x;
            for (let t = from; t <= from + C.UNFOLD.dur + 0.1; t += 0.01) {
                const x = card(t, r, c, data, C).x;
                assert.ok(x >= last - 1e-9 && x <= cellX(data, c, C) + 1e-9, `state ${r}${c} slides right at ${t}`);
                last = x;
            }
            near(last, cellX(data, c, C));
            // later states, and later variants, come out later
            if (c > 1) assert.ok(from > unfold(r, c - 1, C));
            if (r > 0) assert.ok(from > unfold(r - 1, c, C));
        }
    // the default card of each variant is there from the start; its states are not
    assert.ok(card(0.5, 0, 0, data, C).face > 0);
    assert.equal(card(0.5, 0, 1, data, C).face, 0);
});

test('each variant’s backlight is its colour of the spectrum, and the five add up to white on the stack', () => {
    const card = pure('cardAt');
    // on the stack every default card is lit at 0.78 and the first card is the face; the others show as they leave
    for (let r = 0; r < 5; r++) near(card(1.0, r, 0, data, C).glow, 0.78);
    assert.equal(card(1.0, 0, 0, data, C).face, 1);
    for (let r = 1; r < 5; r++) assert.equal(card(1.0, r, 0, data, C).face, 0);
    // in the fan the light is at full, in the grid it is a quiet tint
    near(card(3.3, 2, 0, data, C).glow, 1, 1e-9);
    near(card(9, 2, 0, data, C).glow, 0.34, 1e-9);
    near(card(9, 2, 2, data, C).glow, 0.24, 1e-9);
    near(card(3.3, 2, 0, data, C).edge, 0.95, 1e-9);
    near(card(9, 2, 0, data, C).edge, 0.28, 1e-9);
    near(card(9, 2, 2, data, C).edge, 0.2, 1e-9);
});

test('the white on the stack is as strong as the first card is there, and goes as the stack splits', () => {
    const white = pure('whiteAt');
    near(white(C.SPLIT.at - 0.3, data, C), C.WHITE.opacity);
    near(white(C.SPLIT.at, data, C), C.WHITE.opacity);
    let last = Infinity;
    for (let t = C.SPLIT.at; t <= C.SPLIT.at + C.WHITE.fade + 0.2; t += 0.01) {
        assert.ok(white(t, data, C) <= last + 1e-12, `it only goes, at ${t}`);
        last = white(t, data, C);
    }
    assert.equal(white(C.SPLIT.at + C.WHITE.fade, data, C), 0);
    for (const t of [2.5, 4, 8.6]) assert.equal(white(t, data, C), 0, `at ${t}`);
});

// ---------- the camera of the ground

test('the camera is the states’ own: one of pure, at rest at the start and from the moment the matrix has formed, and restrained', () => {
    assert.equal(states.camera, pure('camera'));
    const rest = { cx: 960, cy: 540, z: 1 };
    // the scene is entered from a rest (a title, a pan) and hands over to a beat whose camera starts at rest
    assert.deepEqual(states.camera(0, data, C), rest);
    for (const t of [SETTLED, SETTLED + 0.01, 5.5, data.done, 8.6, 30]) assert.deepEqual(states.camera(t, data, C), rest, `at ${t}`);
    assert.ok(SETTLED <= data.done);
    let moved = false;
    for (let t = 0; t <= 12; t += 0.05) {
        const cam = states.camera(t, data, C);
        assert.ok(cam.z >= 1 && Number.isFinite(cam.cx) && Number.isFinite(cam.cy), `at ${t}`);
        // a little lean and push, not a move: the picture does the travelling
        assert.ok(Math.abs(cam.cx - 960) <= 60 && Math.abs(cam.cy - 540) <= 40 && cam.z <= 1.08, `restrained at ${t}`);
        if (cam.cx !== 960) moved = true;
    }
    assert.ok(moved, 'it follows the picture’s camera');
    // it leans while the fan is open (slowly, from the start) and is back by the time the matrix is square
    assert.ok(states.camera(C.SETTLE.at, data, C).cx > 960);
    assert.ok(states.camera(1.5, data, C).cx > 960 && states.camera(1.5, data, C).cx < states.camera(C.SETTLE.at, data, C).cx);
    assert.ok(states.camera(C.SETTLE.at + C.SETTLE.dur / 2, data, C).cx < states.camera(C.SETTLE.at, data, C).cx);
});

// ---------- the way in, the sound, the film

test('entered by a pan, the first card is there from the first frame, lit white from behind; otherwise it fades in as the draft has it', () => {
    const opacity = pure('opacityAt');
    const card = pure('cardAt');
    const white = pure('whiteAt');
    const panned = states.data({ ...SPEC, dur: 10, edges: PAN_IN }, ctx);
    for (const t of [0, 0.02, 0.2, 1, 5]) assert.equal(opacity(t, panned, C), 1, `a pan brings it in, at ${t}`);
    // the Button's card is whole, the five backlights are on (and add up to white), and the white halo is behind them
    const first = card(0, 0, 0, panned, C);
    assert.equal(first.face, 1);
    assert.equal(first.op, 1);
    near(first.glow, 0.78);
    near(first.edge, 0.35);
    for (let r = 1; r < 5; r++) near(card(0, r, 0, panned, C).glow, 0.78);
    near(white(0, panned, C), 0.55);
    // the other variants' cards lie behind it until they split off: a pan does not bring them in earlier
    for (let r = 1; r < 5; r++) assert.equal(card(0, r, 0, panned, C).face, 0);
    for (const edges of [undefined, { in: 'none', out: 'none' }, { in: 'cut', out: 'pan' }, { in: 'handover', out: 'none' }]) {
        const plain = states.data({ ...SPEC, dur: 10, edges }, ctx);
        // the draft: from nothing, from 0.05 s, in 0.4 s
        assert.equal(opacity(0, plain, C), 0, JSON.stringify(edges));
        assert.equal(opacity(0.05, plain, C), 0);
        near(opacity(0.25, plain, C), 0.5);
        assert.equal(opacity(0.45, plain, C), 1);
        assert.equal(opacity(5, plain, C), 1);
        assert.equal(card(0, 0, 0, plain, C).face, 0);
        assert.equal(card(0, 0, 0, plain, C).glow, 0);
        near(white(0, plain, C), 0);
        near(card(0.25, 0, 0, plain, C).face, 0.5);
    }
});

test('the states scene sounds one soft whoosh-short as the fan splits', () => {
    const sounds = states.sfx(SPEC, C);
    assert.equal(sounds.length, 1);
    assert.deepEqual(sounds, [{ name: 'whoosh-short', at: C.SOUND.at, volume: C.SOUND.volume }]);
    // soft, and in step with the rays coming out: as the beam sets off
    assert.ok(C.SOUND.volume <= 0.2);
    near(C.SOUND.at, C.BEAM.at, 0.2);
    // it is the scene's own time: a pan in puts it after the pan, like every other sound of the scene
    const at = (edges) => heroComposition(states, { ...SPEC, dur: 11, edges }, ctx).sfx.filter((s) => s[0] === 'whoosh-short');
    assert.deepEqual(at({ in: 'cut', out: 'none' }), [['whoosh-short', C.SOUND.at, C.SOUND.volume]]);
    near(at({ in: 'pan', out: 'none' })[0][1], C.SOUND.at + PAN.dur);
    // the pans' own whoosh is the runtime's (a different file)
    assert.equal(at({ in: 'cut', out: 'pan' }).length, 1);
});

test('a states scene is a hero scene: its source, its camera for the ground, and no ground of its own', () => {
    const { html, camera } = heroComposition(states, { ...SPEC, edges: { in: 'cut', out: 'handover' } }, ctx);
    for (const fn of states.pure) assert.ok(html.includes(String(fn)), fn.name);
    assert.ok(html.includes(String(states.scene)));
    assert.doesNotMatch(html, /Math\.random\(/);
    assert.doesNotMatch(html, /requestAnimationFrame/);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.doesNotMatch(html, /class="ground"/);
    // the build hands the ground the scene's camera at the scene's own time
    assert.deepEqual(camera(0), { cx: 960, cy: 540, z: 1 });
    assert.deepEqual(camera(2), states.camera(2, data, C));
    assert.ok(camera(2).cx > 960);
    assert.deepEqual(camera(SPEC.dur), { cx: 960, cy: 540, z: 1 });
    // the pictures and the mark are named as assets of the project
    assert.ok(html.includes('assets/hero/states/overview-00.png') && html.includes('assets/hero/states/overview-43.png'));
    assert.ok(html.includes(`"symbol":"${SYMBOL}"`));
    // a pattern that writes itself into the page needs every helper it names to be listed
    const listed = new Set(states.pure.map((fn) => fn.name));
    for (const fn of states.pure)
        for (const used of String(fn).match(
            /\b(?:clamp01|seg|lerp|p3InOut|expoOut|grid|cellX|cellY|fanPose|unfoldAt|splitAt|homeAt|settleAt|opacityAt|cardAt|viewAt|camera|leanOf|fontOf|fitFont|fxSize|doneAt)\b(?=\()/g
        ) ?? [])
            assert.ok(listed.has(used), `${fn.name} calls ${used}`);
});

// ---------- the page: the pattern's source alone, with the page's three.js replaced by a recording one

// a 2D context that records what is drawn; gradients hand back an object that records its stops; text measures 0.55 em a letter
function recorder({ filter = true } = {}) {
    const calls = [];
    let font = '';
    const g = new Proxy(
        {},
        {
            // a Chromium canvas has `filter`
            has: (_, name) => (name === 'filter' ? filter : true),
            get: (_, name) => {
                if (name === 'measureText') return (text) => ({ width: text.length * 0.55 * Number(/(\d+)px/.exec(font)?.[1] ?? 10) });
                if (name === 'createLinearGradient' || name === 'createRadialGradient')
                    return (...args) => {
                        calls.push([name, ...args]);
                        return { addColorStop: (...stop) => calls.push(['stop', ...stop]) };
                    };
                return (...args) => calls.push([name, ...args]);
            },
            set: (_, name, value) => {
                if (name === 'font') font = value;
                calls.push(['set', name, value]);
                return true;
            }
        }
    );
    // every fillText with the font, the fill, the alignment and the shadow it is drawn with (save and restore keep the state)
    const texts = () => {
        let state = {};
        const saved = [];
        const out = [];
        for (const [name, ...args] of calls) {
            if (name === 'set') state[args[0]] = args[1];
            else if (name === 'save') saved.push({ ...state });
            else if (name === 'restore') state = saved.pop();
            else if (name === 'fillText') out.push({ text: args[0], x: args[1], y: args[2], font: state.font, fill: state.fillStyle, align: state.textAlign });
        }
        return out;
    };
    return { g, calls, texts };
}

// A page for `states.scene`, run from the pattern's source in a context of its own. three.js is the real one but for the renderer
// (no GPU here) and the image loader (no files); `document` makes the canvases the textures are painted on, each with a recording
// 2D context of its own.
async function stand(sceneData, { fonts = [{}], filter = true } = {}) {
    const renders = [];
    const loaded = [];
    const options = [];
    const compiled = [];
    const made = [];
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
        clear() {
            renders.push('clear');
        }
        render(scene, camera) {
            renders.push({ scene, camera });
        }
    }
    class Images {
        async loadAsync(url) {
            loaded.push(url);
            return url.endsWith('symbol.png') ? { width: 556, height: 437, url } : { width: 504, height: 144, url };
        }
    }
    const document = {
        createElement: () => {
            const painter = recorder({ filter });
            const canvas = { width: 0, height: 0, getContext: () => painter.g };
            made.push({ canvas, painter });
            return canvas;
        },
        fonts: { load: async (spec) => (loaded.push(`font ${spec}`), fonts) }
    };
    const context = createContext({ document, THREE: { ...THREE, WebGLRenderer: Renderer, ImageLoader: Images } });
    runInContext(heroSource(states), context);
    const canvas = { style: {} };
    const built = await runInContext('SCENE', context)(context.THREE, canvas, sceneData, runInContext('CONSTS', context));
    // the two renders of the last frame: the cards, rays and mark in perspective and, over them, the labels in the stage's pixels
    const frame = () => {
        const [stage, hud] = renders.filter((r) => r !== 'clear').slice(-2);
        for (const r of [stage, hud]) {
            r.scene.updateMatrixWorld(true);
            r.camera.updateMatrixWorld(true);
        }
        return { stage, hud };
    };
    const named = (name) => frame().stage.scene.children.find((m) => m.name === name);
    const labelled = (name) => frame().hud.scene.children.find((m) => m.name === name);
    return { scene: built, renders, loaded, options, canvas, made, compiled, frame, named, labelled, card: (r, c) => named(`card-${r}-${c}`) };
}

// where a point of the stage's picture (px, y down, on the plane z = 0) lands on the screen, through the scene's view
const screenOf = (view, v) => {
    const p = v.clone().project(view);
    return [((p.x + 1) / 2) * 1920, ((1 - p.y) / 2) * 1080];
};

test('the scene builds from the pattern source alone, on a transparent canvas, from the film’s cells, mark and fonts', async () => {
    const page = await stand(data);
    // every cell, the mark, and the fonts the labels are painted in
    for (const url of [...data.cells, SYMBOL]) assert.ok(page.loaded.includes(url), url);
    for (const f of ["font 650 24px 'Inter Prism'", "font 600 20px 'Inter Prism'", "font 650 20px 'Inter Prism'", "font 400 15px 'JBM Prism'"])
        assert.ok(page.loaded.includes(f), f);
    // it draws on the page's transparent canvas: the film's ground is the only ground
    assert.equal(page.options[0].alpha, true);
    assert.deepEqual(page.options[1].size, [1920, 1080, false]);
    assert.deepEqual(page.options[2].clear, [0x000000, 0]);
    page.scene.draw(2);
    const { stage, hud } = page.frame();
    assert.equal(stage.scene.background, null);
    assert.equal(hud.scene.background, null);
    // twenty cards (a glow, the picture and a rim each), a ray for every variant, the white halo and the mark
    assert.equal(stage.scene.children.filter((o) => o.isGroup).length, 20);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) assert.equal(page.card(r, c)?.children.length, 3, `card ${r}${c}`);
    assert.equal(stage.scene.children.filter((o) => /^wedge-/.test(o.name)).length, 5);
    assert.ok(page.named('white') && page.named('mark'));
    // the labels stand over the picture: the fan's, the rows' and the columns', in the stage's own pixels
    assert.equal(hud.camera.isOrthographicCamera, true);
    assert.equal(hud.camera.right - hud.camera.left, 1920);
    assert.equal(hud.camera.top - hud.camera.bottom, 1080);
    assert.equal(hud.scene.children.length, 5 + 5 + 4);
    // one frame, one clear: the picture, then the labels over it
    assert.deepEqual(
        page.renders.slice(-3).map((r) => (r === 'clear' ? r : r.camera.isOrthographicCamera ? 'hud' : 'stage')),
        ['clear', 'stage', 'hud']
    );
    // the view is the draft's: 30 degrees, and one world unit is one stage pixel on the plane that fills the frame
    assert.equal(stage.camera.fov, 30);
    near(C.D, 540 / Math.tan((15 * Math.PI) / 180), 1e-9);
    page.scene.draw(data.done);
    near(page.frame().stage.camera.position.z, C.D);
});

test('the scene says which font the page lacks', async () => {
    await assert.rejects(stand(data, { fonts: [] }), /'Inter Prism'.*look\.mjs FONTS/);
});

test('the scene says when the page’s canvas cannot blur, which the halos and rims need', async () => {
    await assert.rejects(stand(data, { filter: false }), /canvas has no `filter`/);
});

test('every shader and texture is prepared when the scene is built, and the labels are painted once, then not again', async () => {
    const page = await stand(data);
    assert.ok(
        page.compiled.some((c) => c.scene && c.scene.isScene && !c.camera.isOrthographicCamera),
        'the picture is compiled'
    );
    assert.ok(
        page.compiled.some((c) => c.scene && c.camera.isOrthographicCamera),
        'the labels are compiled'
    );
    const textures = [];
    for (const t of [0, 1, 2]) {
        page.scene.draw(t);
        const { stage, hud } = page.frame();
        for (const o of [...stage.scene.children, ...hud.scene.children]) for (const m of o.isGroup ? o.children : [o]) if (m.material.map) textures.push(m.material.map);
    }
    for (const tx of new Set(textures))
        assert.ok(
            page.compiled.some((c) => c.texture === tx),
            'a texture is on the GPU before the first frame'
        );
    // painting is a thing of the build: a draw never touches a 2D canvas again
    const calls = () => page.made.reduce((n, m) => n + m.painter.calls.length, 0);
    const before = calls();
    for (const t of [0.5, 2, 3.5, 5, 8]) page.scene.draw(t);
    assert.equal(calls(), before);
    for (const tx of new Set(textures)) assert.equal(tx.version, 1, 'a texture is uploaded once');
});

test('draw hands the cards, the light and the view what the pure functions say, at any time', async () => {
    const page = await stand(data);
    const card = pure('cardAt');
    for (const t of [0, 0.3, 1.0, 1.7, 2.6, 3.4, 4.0, 4.7, 5.2, 6.0, 8.6]) {
        page.scene.draw(t);
        page.frame();
        for (let r = 0; r < 5; r++)
            for (let c = 0; c < 4; c++) {
                const s = card(t, r, c, data, C);
                const g = page.card(r, c);
                const [glow, face, rim] = g.children;
                const label = `card ${r}${c} at ${t}`;
                assert.deepEqual(g.position.toArray(), [s.x - 960, 540 - s.y, s.z], label);
                assert.deepEqual([g.rotation.x, g.rotation.y, g.rotation.z], [s.rx, s.ry, s.rz], label);
                assert.deepEqual(g.scale.toArray(), [s.s, s.s, s.s], label);
                assert.equal(glow.material.opacity, s.glow, label);
                assert.equal(face.material.opacity, s.face, label);
                assert.equal(rim.material.opacity, s.edge, label);
                assert.equal(g.visible, s.op > 0.001, label);
            }
        // each variant's light is its colour of the brand's spectrum, on the glow and on the rim
        for (let r = 0; r < 5; r++)
            for (const m of [page.card(r, 2).children[0], page.card(r, 2).children[2]])
                assert.equal(m.material.color.getHexString(), SPECTRUM[r].slice(1), `variant ${r}`);
        assert.equal(page.named('white').material.opacity, pure('whiteAt')(t, data, C));
    }
});

test('the cards stand where the matrix has its cells, on the stage’s own pixels, when the fan has settled', async () => {
    const page = await stand(data);
    page.scene.draw(data.done + 0.5);
    const { stage } = page.frame();
    // the view is square on the plane: a point of it lands on the screen at the same pixel it has on the stage
    for (const [x, y] of [
        [0, 0],
        [538, 261],
        [1585, 686]
    ])
        for (const [i, v] of screenOf(stage.camera, new THREE.Vector3(x - 960, 540 - y, 0)).entries()) near(v, [x, y][i], 1e-6);
    // every default card is on the plane at its cell
    for (let r = 0; r < 5; r++) {
        const g = page.card(r, 0);
        const [sx, sy] = screenOf(stage.camera, new THREE.Vector3().setFromMatrixPosition(g.matrixWorld));
        near(sx, 373 + 165, 1e-6);
        near(sy, 214 + r * (330 / 3.5 + 16) + 330 / 3.5 / 2, 1e-6);
    }
    near(page.card(2, 3).position.x, 373 + 3 * 348 + 165 - 960);
});

test('one ray per variant: there is one ray of light for every variant, from the logo to its card, in its colour, while the fan is open', async () => {
    for (const rows of [1, 2, 3, 5]) {
        const d = states.data(small(rows, 4), ctx);
        const page = await stand(d);
        page.scene.draw(2.2);
        const { stage } = page.frame();
        const rays = stage.scene.children.filter((o) => /^wedge-/.test(o.name));
        assert.equal(rays.length, rows, `${rows} variants, ${rows} rays`);
        rays.forEach((ray, r) => {
            assert.equal(ray.name, `wedge-${r}`);
            assert.equal(ray.visible, true);
            assert.equal(ray.material.color.getHexString(), SPECTRUM[r].slice(1));
            // soft, as the draft's: additive, a faint wedge
            assert.equal(ray.material.blending, THREE.AdditiveBlending);
            assert.equal(ray.material.opacity, pure('beamAt')(2.2, C) * 0.55);
            const p = ray.geometry.attributes.position;
            const at = (i) => new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
            // it leaves the logo (the fan's origin, 400 px left of the stage's middle and 66 above it) ...
            const origin = at(0).add(at(3)).multiplyScalar(0.5);
            near(origin.x, 560 - 960, 1e-4);
            near(origin.y, 540 - 474, 1e-4);
            // ... and ends at the middle of its card's left edge
            const edge = new THREE.Vector3(-d.grid.cw / 2, 0, 0).applyMatrix4(page.card(r, 0).matrixWorld);
            const end = at(1).add(at(2)).multiplyScalar(0.5);
            // (the geometry's positions are 32-bit floats)
            near(end.x, edge.x, 1e-4);
            near(end.y, edge.y, 1e-4);
            // it widens towards the card
            assert.ok(at(1).distanceTo(at(2)) > at(0).distanceTo(at(3)) * 4);
        });
    }
    // the light is there while the fan is open: it comes up as the stack splits and is gone as the cards go home
    const beam = pure('beamAt');
    assert.equal(beam(0, C), 0);
    assert.equal(beam(C.BEAM.at, C), 0);
    assert.equal(beam(1.6, C), 1);
    assert.equal(beam(3.0, C), 1);
    assert.equal(beam(3.7, C), 0);
    assert.equal(beam(9, C), 0);
    const page = await stand(data);
    for (const [t, shown] of [
        [0.5, false],
        [1.5, true],
        [3.0, true],
        [4.0, false],
        [8.6, false]
    ]) {
        page.scene.draw(t);
        page.frame();
        for (let r = 0; r < 5; r++) assert.equal(page.named(`wedge-${r}`).visible, shown, `ray ${r} at ${t}`);
    }
});

test('the mark stands where the light comes out of: it comes up in the fan, and goes as the cards go home', async () => {
    const page = await stand(data);
    const mark = pure('markAt');
    assert.equal(mark(0, C), 0);
    assert.equal(mark(2.0, C), 0);
    near(mark(2.225, C), 0.5, 1e-9);
    assert.equal(mark(2.6, C), 1);
    assert.equal(mark(3.0, C), 1);
    assert.equal(mark(3.6, C), 0);
    assert.equal(mark(9, C), 0);
    page.scene.draw(2.6);
    const m = page.named('mark');
    assert.equal(m.visible, true);
    assert.equal(m.material.opacity, 1);
    assert.equal(m.material.map.image.url, SYMBOL);
    // the film's own mark, in its own shape: 556 x 437 at the draft's height of 74
    near(m.geometry.parameters.height, 74);
    near(m.geometry.parameters.width, (74 * 556) / 437, 1e-9);
    // left of the prism's point by 30 px, in front of the cards
    near(m.position.x, 560 - 960 - 30);
    near(m.position.y, 540 - 474);
    page.scene.draw(0.5);
    assert.equal(page.named('mark').visible, false);
    page.scene.draw(5);
    assert.equal(page.named('mark').visible, false);
});

// ---------- the labels

test('the fan’s labels follow their cards while the fan is open, in the variant’s colour', async () => {
    const page = await stand(data);
    page.scene.draw(2.8);
    const { stage } = page.frame();
    for (let r = 0; r < 5; r++) {
        const label = page.labelled(`fan-label-${r}`);
        assert.equal(label.visible, true);
        assert.equal(label.material.opacity, pure('fanLabelAt')(2.8, C));
        // its dot 30 px right of the card's right edge (the room round the dot, for its glow, is left of that), on the card's middle
        const [px, py] = screenOf(stage.camera, new THREE.Vector3(data.grid.cw / 2 + 30, 0, 0).applyMatrix4(page.card(r, 0).matrixWorld));
        near(label.position.x + 960 - label.geometry.parameters.width / 2 + C.LABELS.dot.pad, px, 1e-6);
        near(540 - label.position.y, py - 2, 1e-6);
    }
    // they come in with the fan and are gone when the cards go home
    const fan = pure('fanLabelAt');
    assert.equal(fan(0, C), 0);
    assert.equal(fan(2.35, C), 0);
    assert.equal(fan(3.0, C), 1);
    assert.equal(fan(3.6, C), 0);
    page.scene.draw(1);
    for (let r = 0; r < 5; r++) assert.equal(page.labelled(`fan-label-${r}`).visible, false);
    page.scene.draw(5);
    for (let r = 0; r < 5; r++) assert.equal(page.labelled(`fan-label-${r}`).visible, false);
});

test('the matrix’s labels: each row’s variant left of its cells, each state’s header over its column, after the states have come out', async () => {
    const page = await stand(data);
    page.scene.draw(data.done + 0.5);
    for (let r = 0; r < 5; r++) {
        const label = page.labelled(`row-label-${r}`);
        assert.equal(label.visible, true);
        assert.equal(label.material.opacity, 1);
        // right-aligned 26 px left of the matrix, on the row's middle
        near(label.position.x + 960 + label.geometry.parameters.width / 2, 373 - 26, 0.5);
        near(540 - label.position.y, pure('cellY')(data, r, C), 1.5);
    }
    for (let c = 0; c < 4; c++) {
        const head = page.labelled(`head-${c}`);
        assert.equal(head.visible, true);
        assert.equal(head.material.opacity, 1);
        // left-aligned with its column, 62 px above the matrix
        near(head.position.x + 960 - head.geometry.parameters.width / 2, pure('cellX')(data, c, C) - 165, 0.5);
        near(540 - head.position.y - head.geometry.parameters.height / 2, 214 - 62, 0.5);
    }
    // the draft's times: the rows at 4.6 s (a step of 0.04 s each), the headers at 4.8 s (0.1 s each), 0.45 s to come in
    const row = pure('rowLabelAt');
    const head = pure('headAt');
    assert.equal(row(4.6, 0, C), 0);
    assert.equal(row(5.05, 0, C), 1);
    assert.equal(row(4.6 + 0.04, 1, C), 0);
    assert.equal(head(4.8, 0, C), 0);
    assert.equal(head(5.25, 0, C), 1);
    assert.ok(head(5.0, 3, C) < head(5.0, 0, C));
    page.scene.draw(1);
    for (let c = 0; c < 4; c++) assert.equal(page.labelled(`head-${c}`).visible, false);
    for (let r = 0; r < 5; r++) assert.equal(page.labelled(`row-label-${r}`).visible, false);
});

test('the labels are painted in the film’s fonts: the variant with its colour’s dot, the row, the header with its second line', async () => {
    const page = await stand(data);
    // every label's canvas is painted at 2x, once, with the text it names
    const painted = (text) => page.made.flatMap((m) => m.painter.texts()).filter((x) => x.text === text);
    const fan = painted('Outlined');
    assert.equal(fan.length, 2, 'the fan label, and the row label');
    const [fanLabel, rowLabel] = fan;
    assert.match(fanLabel.font, /^650 24px 'Inter Prism'/);
    assert.equal(fanLabel.fill, '#f1f5f9');
    assert.match(rowLabel.font, /^600 20px 'Inter Prism'/);
    assert.equal(rowLabel.fill, '#e2e8f0');
    assert.equal(rowLabel.align, 'right');
    const head = painted('Pressed')[0];
    assert.match(head.font, /^650 20px 'Inter Prism'/);
    assert.equal(head.fill, '#f1f5f9');
    const sub = painted('hover + active → .btn')[0];
    assert.match(sub.font, /^400 15px 'JBM Prism'/);
    assert.equal(sub.fill, '#8a98b3');
    assert.ok(sub.y > head.y, 'the second line is under the name');
    // the fan label's dot is the variant's colour, with a glow of it
    const dot = page.made.find((m) => m.painter.texts().some((x) => x.text === 'Elevated' && /^650 24px/.test(x.font))).painter.calls;
    assert.ok(dot.some(([n, k, v]) => n === 'set' && k === 'shadowColor' && v === SPECTRUM[2]));
    assert.ok(dot.some(([n, k, v]) => n === 'set' && k === 'fillStyle' && v === SPECTRUM[2]));
    assert.ok(dot.some(([n]) => n === 'arc'));
});

test('a label is boxed by its text, and a name too long for its room shrinks', () => {
    const box = pure('labelBox');
    const paint = pure('paintLabel');
    const fit = pure('fitFont');
    const r = recorder();
    // the fan's label: the dot with the room its glow needs left of it, above it and below it, a gap and the name, on whole pixels
    // (even, so it sits on the pixel grid)
    const fan = box(r.g, { kind: 'fan', text: 'Outlined' }, C);
    assert.equal(fan.w % 2, 0);
    assert.equal(fan.h, 36 + 2 * 18);
    assert.ok(fan.w >= 18 + 22 + 8 * 0.55 * 24);
    assert.ok(box(r.g, { kind: 'fan', text: 'Outlined with an icon' }, C).w > fan.w);
    // a row's label is as wide as the column left of the matrix, a header as wide as its cell
    assert.deepEqual(box(r.g, { kind: 'row', text: 'Text', room: 174 }, C), { w: 174, h: 28 });
    assert.deepEqual(box(r.g, { kind: 'head', text: 'Hover', sub: 'hover → .btn', room: 330 }, C), { w: 330, h: 48 });
    // a name that is wider than its room is painted smaller, never over the matrix
    assert.equal(fit(r.g, C.FONTS.row, 'Text', 174), "600 20px 'Inter Prism'");
    const long = 'A variant with a very long name';
    const small = fit(r.g, C.FONTS.row, long, 174);
    assert.match(small, /^600 (\d+)px 'Inter Prism'$/);
    assert.ok(Number(/(\d+)px/.exec(small)[1]) < 20);
    assert.ok(long.length * 0.55 * Number(/(\d+)px/.exec(small)[1]) <= 174);
    // the whole texture is cleared first, at its own size
    const p = recorder();
    paint(p.g, { kind: 'row', text: long, room: 174 }, { w: 174, h: 28 }, C);
    assert.equal(
        p.calls
            .find(([n]) => n === 'clearRect')
            ?.slice(1)
            .join(),
        `0,0,${174 * C.S},${28 * C.S}`
    );
    assert.match(p.texts()[0].font, /^600 (\d+)px/);
    assert.ok(Number(/(\d+)px/.exec(p.texts()[0].font)[1]) < 20);
});

test('the fan label’s dot has room for its glow on every side of its texture, and the dot stays where it was', () => {
    const box = pure('labelBox');
    const paint = pure('paintLabel');
    const { dot } = C.LABELS;
    for (const text of ['Text', 'Icon Only', 'Outlined with an icon']) {
        const spec = { kind: 'fan', text, color: SPECTRUM[1] };
        const b = box(recorder().g, spec, C);
        const p = recorder();
        paint(p.g, spec, b, C);
        const [, cx, cy, radius] = p.calls.find(([n]) => n === 'arc');
        const blur = p.calls.find(([n, k]) => n === 'set' && k === 'shadowBlur')[2] / C.S;
        // a canvas cuts a shadow at its edge, and a blur of `blur` px has faded out at 1.5 times that: all of the glow is in the texture
        const reach = radius + 1.5 * blur;
        assert.ok(cx - reach >= 0 && cy - reach >= 0 && cy + reach <= b.h, `${text}: the glow reaches ${reach} px round (${cx}, ${cy}) in ${b.w} x ${b.h}`);
        assert.ok(b.w - cx - reach > 0, 'and the name is right of it');
        // the dot is where it always was relative to the card's edge (the pad is the label's own); the name follows it by the gap
        near(cx, dot.pad + dot.r);
        near(cy, dot.pad + C.LABELS.fan.dotY);
        const name = p.texts().find((x) => x.text === text);
        near(name.x, cx + dot.r + dot.gap);
        near(name.y, dot.pad + C.LABELS.fan.baseline);
        // the dot's glow is the draft's 12 px box-shadow: the canvas's shadow is in canvas px, whatever the transform
        assert.equal(p.calls.find(([n, k]) => n === 'set' && k === 'shadowBlur')[2], 12 * C.S);
    }
    // and no other label paints a shadow or a blur that a texture's edge could cut
    for (const spec of [
        { kind: 'row', text: 'Icon Only', room: 174 },
        { kind: 'head', text: 'Hover', sub: 'hover → .btn', room: 330 }
    ]) {
        const p = recorder();
        paint(p.g, spec, box(p.g, spec, C), C);
        assert.ok(!p.calls.some(([n, k]) => n === 'set' && (k === 'shadowBlur' || k === 'filter')), spec.kind);
    }
});

test('the effect textures: the halo’s soft light, the rim of the card, the ray’s wedge, and the cell cut to the matrix’s corners', () => {
    const paint = pure('paintFx');
    const size = pure('fxSize');
    const cell = pure('paintCell');
    // the halo and the wedge are the draft's: 512 x 256 and 256 x 64; the rim has the shape of the cells and 24 px of room round it
    assert.deepEqual(size('halo', data, C), [512, 256]);
    assert.deepEqual(size('wedge', data, C), [256, 64]);
    assert.deepEqual(size('rim', data, C), [1056, 336]);
    assert.deepEqual(size('rim', { ...data, aspect: 2 }, C), [1056, 552]);
    const halo = recorder();
    paint(halo.g, 'halo', data, C);
    assert.ok(halo.calls.some(([n, k, v]) => n === 'set' && k === 'filter' && v === 'blur(44px)'));
    assert.equal(halo.calls.filter(([n]) => n === 'roundRect').length, 2);
    // the blur's tail is 3/255 at the texture's top and bottom edge, a hard line on the plane: the outer 8 % of each axis fades out
    // (the blurs are off for that, or the mask would be blurred too), and the compositing is put back
    const after = halo.calls.slice(halo.calls.findLastIndex(([n]) => n === 'fill') + 1);
    const setAfter = (k) => after.filter(([n, key]) => n === 'set' && key === k).map(([, , v]) => v);
    assert.deepEqual(setAfter('filter'), ['none']);
    assert.deepEqual(setAfter('globalAlpha'), [1]);
    assert.deepEqual(setAfter('globalCompositeOperation'), ['destination-in', 'source-over']);
    assert.deepEqual(
        after.filter(([n]) => n === 'createLinearGradient').map(([, ...a]) => a),
        [
            [0, 0, 512, 0],
            [0, 0, 0, 256]
        ]
    );
    assert.deepEqual(
        after.filter(([n]) => n === 'stop').map(([, ...a]) => a),
        [0, 1].flatMap(() => [
            [0, 'rgb(0 0 0 / 0)'],
            [0.08, 'rgb(0 0 0 / 1)'],
            [0.92, 'rgb(0 0 0 / 1)'],
            [1, 'rgb(0 0 0 / 0)']
        ])
    );
    assert.equal(after.filter(([n]) => n === 'fillRect').length, 2);
    const rim = recorder();
    paint(rim.g, 'rim', data, C);
    assert.deepEqual(rim.calls.find(([n]) => n === 'roundRect').slice(1), [24, 24, 1008, 288, 26]);
    assert.ok(rim.calls.some(([n, k, v]) => n === 'set' && k === 'lineWidth' && v === 5));
    const wedge = recorder();
    paint(wedge.g, 'wedge', data, C);
    const stops = wedge.calls.filter(([n]) => n === 'stop');
    assert.ok(stops.length >= 6);
    assert.ok(
        wedge.calls.some(([n, k, v]) => n === 'set' && k === 'globalCompositeOperation' && v === 'destination-in'),
        'the wedge fades out across'
    );
    assert.throws(() => paint(recorder().g, 'glitter', data, C), /no effect texture 'glitter'/);
    // a cell is cut to rounded corners (14 px at the draft's 504 px) and drawn as it is
    const c = recorder();
    const image = { width: 504, height: 144 };
    cell(c.g, image, data, C);
    assert.deepEqual(c.calls.find(([n]) => n === 'roundRect').slice(1), [0, 0, 504, 144, 14]);
    assert.ok(c.calls.some(([n]) => n === 'clip'));
    assert.deepEqual(c.calls.find(([n]) => n === 'drawImage').slice(1), [image, 0, 0]);
});

// ---------- draw is a pure function of the time

test('draw is a pure function of the time: any order of seeks gives the same picture', async () => {
    const page = await stand(data);
    const state = () => {
        const { stage, hud } = page.frame();
        const meshes = [...stage.scene.children.flatMap((o) => (o.isGroup ? [o, ...o.children] : [o])), ...hud.scene.children];
        return JSON.stringify({
            view: [stage.camera.position.toArray(), stage.camera.quaternion.toArray()],
            objects: meshes.map((m) => [
                m.name,
                m.visible,
                m.position.toArray(),
                m.rotation.toArray().slice(0, 3),
                m.scale.toArray(),
                m.material?.opacity,
                m.material?.transparent,
                m.material?.version,
                m.geometry?.attributes?.position?.array.length === 12 ? Array.from(m.geometry.attributes.position.array) : null
            ])
        });
    };
    const at = (t) => (page.scene.draw(t), state());
    const first = [1.2, 2.3, 3.7, 4.8, 5.4, 8.6].map(at);
    // the same times again, backwards and with others between them
    const again = [8.6, 0.2, 5.4, 4.8, 1, 3.7, 2.3, 7, 1.2].map(at);
    assert.equal(again[8], first[0]);
    assert.equal(again[0], first[5]);
    assert.equal(again[2], first[4]);
    assert.equal(again[3], first[3]);
    assert.equal(again[5], first[2]);
    assert.equal(again[6], first[1]);
    assert.notEqual(first[0], first[1]);
    assert.notEqual(first[2], first[3]);
});

// A material that is compiled opaque has its program fixed until `needsUpdate` (three.js programs.opaque): what fades has to be
// transparent from its creation, and `draw` must never flip a flag that needs a recompile, or the frame would depend on which
// frame came first. The stub renderer cannot see the GPU, so the flags and the version are what is pinned.
test('what fades is transparent from the start, and `draw` never flips a flag that needs a recompile', async () => {
    const page = await stand(data);
    const materials = () => {
        const { stage, hud } = page.frame();
        return [...new Set([...stage.scene.children.flatMap((o) => (o.isGroup ? o.children : [o])), ...hud.scene.children].map((m) => m.material))];
    };
    const flags = (m) => [m.transparent, m.version, m.blending, m.depthTest, m.depthWrite, m.side];
    // a film is rendered from the first frame on, and a seek can come from anywhere
    page.scene.draw(8.6);
    const start = new Map(materials().map((m) => [m, flags(m)]));
    assert.ok(materials().length > 20);
    for (const m of materials()) assert.equal(m.transparent, true);
    for (const t of [0, 5, 2.4, 6.7, 0.3, 4.1, 3, 8, 1.1]) {
        page.scene.draw(t);
        for (const m of materials()) assert.deepEqual(flags(m), start.get(m), `at ${t}`);
    }
});

test('the scene draws no ground of its own, however the film enters it', async () => {
    // the draft's glows, its fill and its fade out at the loop's end are not here: nothing is a ground, and the canvas starts clear
    assert.doesNotMatch(Object.keys(C).join(' '), /GLOWS?\b|GROUND|BACK/i);
    assert.doesNotMatch(String(states.scene), /radial|\.background|\.fillRect|setClearColor\((?!0x000000, 0\))/);
    for (const d of [data, states.data({ ...SPEC, dur: 10, edges: PAN_IN }, ctx)]) {
        const page = await stand(d);
        for (const t of [0, 4, 8.6]) {
            page.scene.draw(t);
            const { stage, hud } = page.frame();
            assert.equal(stage.scene.background, null);
            assert.equal(hud.scene.background, null);
            assert.equal(page.canvas.style.opacity, undefined, 'the canvas keeps its own opacity: the fade is the cards’');
        }
    }
    // and entered by a pan it is complete from the first frame, in the scene as in the pure functions
    const pan = await stand(states.data({ ...SPEC, dur: 10, edges: PAN_IN }, ctx));
    pan.scene.draw(0);
    pan.frame();
    assert.equal(pan.card(0, 0).children[1].material.opacity, 1);
    assert.equal(pan.named('white').material.opacity, 0.55);
    const cut = await stand(data);
    cut.scene.draw(0);
    cut.frame();
    assert.equal(cut.card(0, 0).children[1].material.opacity, 0);
});

test('the view is the draft’s camera, placed by the camera the ground gets', async () => {
    const page = await stand(data);
    const viewAt = pure('viewAt');
    const leanOf = pure('leanOf');
    for (const t of [0, 1, 2.6, 3.35, 3.9, 4.4, 5, 8]) {
        page.scene.draw(t);
        const view = page.frame().stage.camera;
        const pose = viewAt(t, C);
        const lean = leanOf(states.camera(t, data, C), pose.dist, C);
        const aim = new THREE.PerspectiveCamera();
        aim.position.set(...pose.pos);
        aim.lookAt(...pose.look);
        aim.updateMatrixWorld();
        const want = new THREE.Vector3(...lean).applyQuaternion(aim.quaternion).add(new THREE.Vector3(...pose.pos));
        for (const axis of ['x', 'y', 'z']) near(view.position[axis], want[axis], 1e-9);
    }
    // the draft's: off to the right and a little below, farther away, looking just right of the middle; square to the matrix once it has formed
    const start = viewAt(0, C);
    near(start.pos[0], 90, 1e-9);
    near(start.pos[1], -30, 1e-9);
    near(start.pos[2], C.D + 160, 1e-9);
    near(start.look[0], 40, 1e-9);
    const rest = viewAt(SETTLED, C);
    for (const v of [...rest.pos.slice(0, 2), ...rest.look]) near(v, 0, 1e-12);
    near(rest.pos[2], C.D);
    for (const t of [SETTLED + 0.1, 6, 8.6, 20]) assert.deepEqual(viewAt(t, C).pos, rest.pos);
    // at rest the lean is nothing, and the picture is exactly the draft's flat matrix
    assert.deepEqual(leanOf(states.camera(0, data, C), C.D, C).map(Math.abs), [0, 0, 0]);
    assert.ok(Math.hypot(...leanOf(states.camera(3, data, C), C.D, C)) > 1);
});
