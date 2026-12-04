import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { test } from 'node:test';
import * as THREE from 'three';
import { PATTERNS } from '../lib/hero/index.mjs';
import { library } from '../lib/hero/library.mjs';
import { heroComposition, heroSource } from '../lib/hero/runtime.mjs';
import { CSS_SHADOW, LANDED, PLAIN_VERT } from '../lib/hero/window.mjs';
import { PAN } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);
const pure = (name) => library.pure.find((fn) => fn.name === name);
const C = library.consts;

// The approved draft's library (idea-library.js): test-lib's 25 showcases in the atlas' order, the Button (12) in the middle.
const NAMES = [
    'Form Field',
    'Slider',
    'Textarea',
    'Toggle',
    'Avatar',
    'Badge',
    'Chip',
    'List',
    'Alert',
    'Progress Bar',
    'Spinner',
    'Date Field',
    'Button',
    'Radio',
    'Radio Group',
    'Card',
    'Divider',
    'Tabs',
    'Snackbar',
    'Tooltip',
    'Input',
    'Copy to Clipboard',
    'Tooltip Directive',
    'Notification Service',
    'Time Ago'
];
// the a11y score each page shows (null: none), and what its tile says instead
const SCORE = [100, 75, 100, 65, 100, 100, 100, 100, null, 80, 100, 90, 90, 100, 100, null, 100, 90, 100, 90, 100, 100, 90, null, null];
const STATUS = { Alert: 'Stable', Card: 'Stable', 'Notification Service': 'Beta', 'Time Ago': 'Pipe' };
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const tileOf = (name, i) => ({
    name,
    shot: `video/tile-${slug(name)}`,
    badge: SCORE[i] == null ? STATUS[name] : `A11y ${SCORE[i]}`,
    tone: SCORE[i] == null ? 'none' : SCORE[i] >= 95 ? 'good' : SCORE[i] >= 80 ? 'warn' : 'bad'
});
const TILES = NAMES.map(tileOf);
const DIVE = NAMES.indexOf('Button');
// where the playground shows the Button's picture in the window; a film measures it from its lift
const BUTTON_CROP = { x: 732, y: 272, w: 256, h: 160 };
const SPEC = {
    id: 'library',
    kind: 'library',
    dur: 9.6,
    tiles: TILES,
    dive: DIVE,
    window: 'video/button',
    crop: BUTTON_CROP,
    cap: 'Your whole library. **Found and rendered.**'
};
const ctx = { shot: (ref) => ({ url: `assets/hero/library/${ref.split('/')[1]}.png` }) };
const data = library.data(SPEC, ctx);
const PAN_IN = { in: 'pan', out: 'none' };
const END = C.OPEN.at + C.OPEN.dur;
const DIVE_END = C.DIVE.at + C.DIVE.dur;

// ---------- registry and material

test('library is registered under its name and asks for the shot of every tile and of its window', () => {
    assert.equal(PATTERNS.library, library);
    assert.equal(library.name, 'library');
    assert.deepEqual(library.shots(SPEC), [...TILES.map((t) => t.shot), 'video/button']);
    const asked = [];
    const made = library.data(SPEC, { shot: (ref) => (asked.push(ref), { url: `assets/hero/library/${ref.split('/')[1]}.png` }) });
    assert.deepEqual([...asked].sort(), [...TILES.map((t) => t.shot), 'video/button'].sort());
    assert.equal(made.window, 'assets/hero/library/button.png');
    assert.deepEqual(
        made.tiles.map((t) => t.url),
        TILES.map((t) => `assets/hero/library/tile-${slug(t.name)}.png`)
    );
    assert.throws(() => library.shots({ ...SPEC, window: undefined }), /scene 'library': .*window/);
    assert.throws(() => library.shots({ ...SPEC, tiles: undefined }), /scene 'library': .*tiles/);
    assert.throws(() => library.shots({ ...SPEC, tiles: [{ ...TILES[0], shot: 'no-folder' }] }), /scene 'library': tile 0 .*'build\/name'/);
});

test('the scene’s data holds the grid, the scan’s span, the dive’s end and the tiles as they are labelled', () => {
    assert.equal(data.cols, 5);
    assert.equal(data.rows, 5);
    assert.equal(data.fit, 1);
    // the line runs from before the first row to behind the last: the draft's -4.1 to 4.1 for five rows
    near(data.z0, -4.1);
    near(data.z1, 4.1);
    assert.equal(data.dive, 12);
    assert.deepEqual(data.hero, { x: 0, z: 0 });
    assert.deepEqual(data.tiles[8], { name: 'Alert', badge: 'Stable', tone: 'none', url: 'assets/hero/library/tile-alert.png' });
    assert.deepEqual(data.tiles[1], { name: 'Slider', badge: 'A11y 75', tone: 'bad', url: 'assets/hero/library/tile-slider.png' });
    // the Button's thumbnail is the window's region (732, 272, 256 x 160), where the playground shows it: the spec's crop
    assert.deepEqual(data.crop, BUTTON_CROP);
    assert.equal(data.panned, false);
    // the camera ends straight above the thumbnail: x and z come from where the crop lies in the window, y is the height
    assert.equal(data.end.length, 3);
    assert.ok(data.end[1] > 10);
    assert.equal(library.data({ ...SPEC, edges: PAN_IN }, ctx).panned, true);
});

test('a spec that cannot be drawn is refused with the scene named', () => {
    const refuse = (spec, re) => assert.throws(() => library.data({ ...SPEC, ...spec }, ctx), re);
    refuse({ tiles: undefined }, /scene 'library': .*tiles/);
    refuse({ tiles: [] }, /scene 'library': a library needs at least one tile/);
    refuse({ tiles: Array.from({ length: 37 }, (_, i) => ({ ...TILES[0], name: `T${i}` })) }, /scene 'library': .*at most 36 tiles.*37/);
    refuse({ tiles: [{ ...TILES[0], name: '' }, ...TILES.slice(1)] }, /scene 'library': tile 0 needs a name/);
    refuse(
        { tiles: [...TILES.slice(0, 3), { ...TILES[3], tone: 'cyan' }, ...TILES.slice(4)] },
        /scene 'library': tile 3 \('Toggle'\).*tone.*'cyan'.*good, warn, bad or none/
    );
    refuse({ tiles: [{ ...TILES[0], badge: 7 }, ...TILES.slice(1)] }, /scene 'library': tile 0 .*badge/);
    refuse({ tiles: [{ ...TILES[0], shot: undefined }, ...TILES.slice(1)] }, /scene 'library': tile 0 .*'build\/name'/);
    // the dive goes into one of the tiles
    refuse({ dive: 25 }, /scene 'library': dive is 25.*0 to 24.*25 tiles/);
    refuse({ dive: -1 }, /scene 'library': dive is -1/);
    refuse({ dive: 1.5 }, /scene 'library': dive is 1\.5/);
    refuse({ dive: undefined }, /scene 'library': dive is undefined/);
    refuse({ window: 'button' }, /scene 'library': .*window/);
    // the window has to land before the scene ends: 6.45 + 0.95 s after the scene stands
    refuse({ dur: 7 }, /scene 'library': .*window lands 7\.4 s after the scene stands.*7 s of its own.*lengthen dur/);
    assert.doesNotThrow(() => library.data({ ...SPEC, dur: END }, ctx));
    // a pan in takes the first PAN.dur of the scene's time, and a pan out the last
    assert.throws(() => library.data({ ...SPEC, dur: END + PAN.dur - 0.01, edges: PAN_IN }, ctx), /lands 7\.4 s.*of its own/);
    assert.doesNotThrow(() => library.data({ ...SPEC, dur: END + PAN.dur, edges: PAN_IN }, ctx));
    assert.throws(() => library.data({ ...SPEC, dur: END + PAN.dur - 0.01, edges: { in: 'cut', out: 'pan' } }, ctx), /lands 7\.4 s.*of its own/);
    assert.doesNotThrow(() => library.data({ ...SPEC, dur: END + PAN.dur, edges: { in: 'cut', out: 'pan' } }, ctx));
    assert.throws(() => library.data({ ...SPEC, dur: END + 2 * PAN.dur - 0.01, edges: { in: 'pan', out: 'pan' } }, ctx), /of its own/);
    assert.doesNotThrow(() => library.data({ ...SPEC, dur: END + 2 * PAN.dur, edges: { in: 'pan', out: 'pan' } }, ctx));
    // where the dive tile's picture lies in the window is the film's to say (the lift's measurement, not something the pattern can
    // know): it has to, naming the tile it is for, and it has to lie inside the window and be as wide as a picture is high
    refuse({ crop: undefined }, /scene 'library': a library needs crop.*dive tile \('Button'\).*1440 x 900 window/);
    refuse({ dive: 7, crop: undefined }, /scene 'library': a library needs crop.*dive tile \('List'\)/);
    assert.deepEqual(library.data({ ...SPEC, crop: { x: 100, y: 100, w: 320, h: 200 } }, ctx).crop, { x: 100, y: 100, w: 320, h: 200 });
    refuse({ crop: { x: 1300, y: 272, w: 256, h: 160 } }, /scene 'library': crop .*inside the 1440 x 900 window/);
    refuse({ crop: { x: 732, y: 272, w: 256, h: 256 } }, /scene 'library': crop .*456:285/);
    refuse({ crop: { x: 732 } }, /scene 'library': crop/);
});

// ---------- the grid

test('the grid holds every tile', () => {
    const layout = pure('layout');
    const gridOf = pure('gridOf');
    for (const n of [1, 2, 3, 7, 10, 12, 24, 25, 36]) {
        const slots = layout(n, C);
        assert.equal(slots.length, n, `${n} tiles have ${n} places`);
        const { cols, rows } = gridOf(n);
        // as near to square as the count allows: every tile in a cell, no cell twice, no row empty
        assert.equal(cols, Math.ceil(Math.sqrt(n)));
        assert.ok(cols * rows >= n && cols * (rows - 1) < n, `${n}: ${cols} x ${rows}`);
        assert.equal(new Set(slots.map((s) => `${s.c},${s.r}`)).size, n);
        // no two tiles overlap: their TW x TD boxes are apart on x or on z
        for (let i = 0; i < n; i++)
            for (let j = i + 1; j < n; j++) {
                const apart = Math.abs(slots[i].x - slots[j].x) >= C.TW || Math.abs(slots[i].z - slots[j].z) >= C.TD;
                assert.ok(apart, `tiles ${i} and ${j} of ${n} overlap`);
            }
        // the grid is centred on the origin, row by row (a short last row stands in the middle)
        near(Math.min(...slots.map((s) => s.z)), -Math.max(...slots.map((s) => s.z)));
        for (let r = 0; r < rows; r++) {
            const row = slots.filter((s) => s.r === r);
            near(Math.min(...row.map((s) => s.x)), -Math.max(...row.map((s) => s.x)));
        }
        // in reading order: left to right, then the next row further south
        slots.slice(1).forEach((s, k) => assert.ok(s.r > slots[k].r || (s.r === slots[k].r && s.x > slots[k].x)));
    }
    // five by five is the draft's: x = (c - 2) * 1.88, z = (r - 2) * 1.48
    layout(25, C).forEach((s, i) => {
        near(s.x, ((i % 5) - 2) * 1.88);
        near(s.z, (Math.floor(i / 5) - 2) * 1.48);
    });
    assert.deepEqual(gridOf(25), { cols: 5, rows: 5 });
    assert.deepEqual(gridOf(12), { cols: 4, rows: 3 });
    // the Button, tile 12, is the middle one
    assert.deepEqual(data.hero, { x: 0, z: 0 });
});

// ---------- the scan, the rise

test('the scan line runs once across the grid, back to front', () => {
    const lineZ = pure('lineZ');
    const lineOn = pure('lineOn');
    assert.equal(lineZ(0, data, C), data.z0);
    assert.equal(lineZ(C.SCAN.at, data, C), data.z0);
    near(lineZ(C.SCAN.at + C.SCAN.dur, data, C), data.z1);
    assert.equal(lineZ(30, data, C), data.z1);
    let last = -Infinity;
    for (let t = 0; t <= 6; t += 0.02) {
        const z = lineZ(t, data, C);
        assert.ok(z >= last, `monotone at ${t}`);
        last = z;
    }
    // it is lit while it runs and gone before the dive
    assert.equal(lineOn(0, C), 0);
    assert.equal(lineOn(1.5, C), 1);
    assert.equal(lineOn(C.DIVE.at, C), 0);
});

test('a tile rises only after the scan line passed it', () => {
    const layout = pure('layout');
    const hitAt = pure('hitAt');
    const lineZ = pure('lineZ');
    const tileAt = pure('tileAt');
    const slots = layout(25, C);
    let lastRowHit = -Infinity;
    for (let r = 0; r < 5; r++) {
        const row = slots.filter((s) => s.r === r);
        const hit = hitAt(row[0].z, data, C);
        for (const s of row) near(hitAt(s.z, data, C), hit);
        // a row is hit later than the row before it
        assert.ok(hit > lastRowHit, `row ${r} is hit after row ${r - 1}`);
        lastRowHit = hit;
        // the line stands on the tile's centre at the moment it is hit
        near(lineZ(hit, data, C), row[0].z, 1e-6);
        for (const [i, s] of slots.entries()) {
            if (s.r !== r || i === DIVE) continue;
            const flat = (t) => tileAt(s.z, false, t, data, C);
            // before the line reaches it the tile lies flat and shows nothing; at the line it starts to rise and to light
            for (const t of [0, hit / 2, hit - 0.2, hit - 1e-6, hit]) {
                const state = flat(t);
                assert.equal(state.rise, 0, `tile ${i} at ${t}`);
                assert.equal(state.lit, 0);
                near(state.h, 0.025);
            }
            assert.ok(flat(hit + 0.05).rise > 0);
            assert.ok(flat(hit + 0.05).lit > 0);
            assert.ok(flat(hit + 0.05).h > 0.025);
            // it flashes as the line passes and settles; risen and lit once the line has gone on
            assert.equal(flat(hit).flash, 1);
            assert.ok(flat(hit + 1).flash < 0.01);
            near(flat(hit + 0.7).rise, 1, 0.01);
            near(flat(hit + 0.7).h, 0.16, 0.002);
            assert.equal(flat(hit + 1).lit, 1);
        }
    }
    // the whole scan is over before the dive begins
    assert.ok(lastRowHit + 0.6 < C.DIVE.at);
    // the Button rises with the others and then keeps rising, towards the camera; the rest settles back
    const hero = slots[DIVE];
    const hit = hitAt(hero.z, data, C);
    near(pure('tileAt')(hero.z, true, hit + 1, data, C).h, 0.16);
    near(pure('tileAt')(hero.z, true, DIVE_END, data, C).h, 0.16 + C.HERO_RISE);
    near(pure('tileAt')(slots[0].z, false, DIVE_END, data, C).h, 0.025 + 0.135 * 0.3);
});

// ---------- the dive and the window: the pure parts

test('the dive and the unfold start in their own time, never go back, and end at 1', () => {
    for (const [name, fn, from, dur] of [
        ['diveAt', pure('diveAt'), C.DIVE.at, C.DIVE.dur],
        ['openAt', pure('openAt'), C.OPEN.at, C.OPEN.dur]
    ]) {
        assert.equal(fn(0, C), 0, name);
        assert.equal(fn(from, C), 0);
        near(fn(from + dur, C), 1);
        assert.equal(fn(30, C), 1);
        let last = 0;
        for (let t = 0; t <= 9; t += 0.01) {
            assert.ok(fn(t, C) >= last, `${name} is monotone at ${t}`);
            last = fn(t, C);
        }
    }
    // the unfold begins while the camera is still settling, as the draft has it: 99.5 % of the dive is done
    assert.ok(pure('diveAt')(C.OPEN.at, C) > 0.99);
    // the grid fades away under the window, after it has begun to open
    const away = pure('awayAt');
    assert.equal(away(C.OPEN.at, C), 0);
    assert.equal(away(END, C), 1);
});

test('the window unfolds out of the tile’s picture and lands on the app window, front-on', () => {
    const unfold = pure('unfold');
    const crop = data.crop;
    // from the crop: its centre from the window's centre (x right, y up), its half size, the corner radius 6
    const from = unfold(0, crop, C);
    assert.deepEqual(from, { cx: crop.x + crop.w / 2 - 720, cy: 450 - (crop.y + crop.h / 2), hx: crop.w / 2, hy: crop.h / 2, radius: 6 });
    // to the whole window: 1440 x 900 centred on the stage's centre, which is (240, 90) to (1680, 990), radius 12
    assert.deepEqual(unfold(1, crop, C), { cx: 0, cy: 0, hx: 720, hy: 450, radius: 12 });
    // on the way it only grows, and the crop stays inside it
    let last = unfold(0, crop, C);
    for (let u = 0.05; u <= 1; u += 0.05) {
        const r = unfold(u, crop, C);
        assert.ok(r.hx >= last.hx && r.hy >= last.hy && r.radius >= last.radius);
        assert.ok(r.cx - r.hx <= from.cx - from.hx + 1e-9 && r.cx + r.hx >= from.cx + from.hx - 1e-9);
        assert.ok(r.cy - r.hy <= from.cy - from.hy + 1e-9 && r.cy + r.hy >= from.cy + from.hy - 1e-9);
        last = r;
    }
    // the window looks like the app's (shadow, ring, a crisp edge) from 60 % of the way, and wholly when it has landed
    const land = pure('landAt');
    assert.equal(land(0, C), 0);
    near(land(C.OPEN.at + 0.6 * C.OPEN.dur, C), 0);
    assert.equal(land(END, C), 1);
    assert.equal(land(30, C), 1);
    near(land((C.OPEN.at + 0.6 * C.OPEN.dur + END) / 2, C), 0.5);
});

test('the camera ends straight above the tile’s picture, framed on the crop', () => {
    const overhead = pure('overhead');
    const hero = { x: 0.6, z: -1.2 };
    const crop = { x: 100, y: 200, w: 320, h: 200 };
    const end = overhead(hero, crop, C);
    // the thumbnail's width on the screen is the crop's: the camera is as high above it as that takes
    const thumbW = (456 / 480) * C.TW;
    const height = end[1] - (0.16 + C.HERO_RISE + 0.002);
    near((thumbW / (2 * height * Math.tan(((C.FOV / 2) * Math.PI) / 180) * C.ASPECT)) * 1920, crop.w, 1e-6);
});

// ---------- the camera of the ground

test('the camera is the library’s own: one of pure, at rest at both ends, never below the resting zoom, and restrained', () => {
    assert.equal(library.camera, pure('camera'));
    const rest = { cx: 960, cy: 540, z: 1 };
    // the scene is entered from a rest (a title, a pan) and hands over to an app beat whose camera starts at rest
    assert.deepEqual(library.camera(0, data, C), rest);
    assert.deepEqual(library.camera(DIVE_END, data, C), rest);
    assert.deepEqual(library.camera(END, data, C), rest);
    assert.deepEqual(library.camera(30, data, C), rest);
    let moved = false;
    for (let t = 0; t <= 12; t += 0.05) {
        const cam = library.camera(t, data, C);
        assert.ok(cam.z >= 1 && Number.isFinite(cam.cx) && Number.isFinite(cam.cy), `at ${t}`);
        // a little lean and push, not a move: the picture does the travelling
        assert.ok(Math.abs(cam.cx - 960) <= 60 && Math.abs(cam.cy - 540) <= 40 && cam.z <= 1.08, `restrained at ${t}`);
        if (cam.cx !== 960) moved = true;
    }
    assert.ok(moved, 'it follows the picture’s camera');
    // it follows the camera the picture has: the overview drifts to the right and pushes in, the dive swings it over the grid
    assert.ok(library.camera(C.DIVE.at, data, C).cx > 960);
    assert.ok(library.camera(C.DIVE.at, data, C).z > 1);
    assert.ok(library.camera(C.DIVE.at + C.DIVE.dur / 2, data, C).cy < 540);
});

// ---------- the page: the pattern's source alone, with the page's three.js replaced by a recording one

// a 2D context that records what is drawn; gradients hand back an object that records its stops; text measures 0.55 em a letter
function recorder() {
    const calls = [];
    let font = '';
    const g = new Proxy(
        {},
        {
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
    // every fillText with the font and the fill it is drawn with
    const texts = () => {
        const state = {};
        const out = [];
        for (const [name, ...args] of calls) {
            if (name === 'set') state[args[0]] = args[1];
            else if (name === 'fillText') out.push({ text: args[0], x: args[1], y: args[2], font: state.font, fill: state.fillStyle });
        }
        return out;
    };
    return { g, calls, texts };
}

// A page for `library.scene`, run from the pattern's source in a context of its own. three.js is the real one but for the renderer
// (no GPU here), the texture loader and the image loader (no files); `document` makes the canvases the textures are painted on.
async function stand(sceneData, { fonts = [{}] } = {}) {
    const renders = [];
    const loaded = [];
    const options = [];
    const painter = recorder();
    class Renderer {
        constructor(o) {
            options.push(o);
            this.capabilities = { getMaxAnisotropy: () => 4 };
        }
        setSize() {}
        setPixelRatio() {}
        compile() {}
        initTexture() {}
        setClearColor(color, alpha) {
            options.push({ clear: [color, alpha] });
        }
        clear() {
            renders.push('clear');
        }
        render(scene, camera) {
            renders.push({ scene, camera });
        }
    }
    class Loader {
        async loadAsync(url) {
            loaded.push(url);
            return new THREE.Texture();
        }
    }
    class Images {
        async loadAsync(url) {
            loaded.push(url);
            return { width: 912, height: 570, url };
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
    const context = createContext({ document, THREE: { ...THREE, WebGLRenderer: Renderer, TextureLoader: Loader, ImageLoader: Images } });
    runInContext(heroSource(library), context);
    const canvas = { style: {} };
    const built = await runInContext('SCENE', context)(context.THREE, canvas, sceneData, runInContext('CONSTS', context));
    // the two renders of the last frame: the landscape and, over it, the window
    const frame = () => {
        const [land, hud] = renders.filter((r) => r !== 'clear').slice(-2);
        land.scene.updateMatrixWorld(true);
        land.camera.updateMatrixWorld(true);
        hud.scene.updateMatrixWorld(true);
        hud.camera.updateMatrixWorld(true);
        return { land, hud };
    };
    const named = (name) => frame().land.scene.children.find((m) => m.name === name);
    const hudNamed = (name) => frame().hud.scene.children.find((m) => m.name === name);
    return { scene: built, renders, loaded, options, canvas, painter, made, frame, named, hudNamed };
}

test('the scene builds the landscape from the pattern source alone, on a transparent canvas', async () => {
    const page = await stand(data);
    // the window, and every tile's shot, and both fonts the labels are painted in
    assert.ok(page.loaded.includes('assets/hero/library/button.png'));
    for (const tile of data.tiles) assert.ok(page.loaded.includes(tile.url), tile.url);
    assert.ok(page.loaded.includes("font 600 24px 'Inter Prism'") && page.loaded.includes("font 500 17px 'JBM Prism'"));
    // it draws on the page's transparent canvas: the film's ground is the only ground
    assert.equal(page.options[0].alpha, true);
    assert.deepEqual(page.options[1].clear, [0x000000, 0]);
    page.scene.draw(2);
    // every tile has a body, its skeleton, its picture, its glow and its shade; and there is the floor, the ring and the scan's three
    const { land, hud } = page.frame();
    assert.equal(land.scene.children.length, 25 * 5 + 1 + 1 + 3);
    for (let i = 0; i < 25; i++) for (const part of ['body', 'skeleton', 'picture', 'glow', 'shade']) assert.ok(page.named(`tile-${i}-${part}`), `${part} of ${i}`);
    assert.ok(page.named('floor') && page.named('ring') && page.named('line') && page.named('sheet') && page.named('wash'));
    // the window and its shadow stand over the landscape, in the stage's own pixels
    assert.deepEqual(
        hud.scene.children.map((m) => m.name),
        ['window-shadow', 'window']
    );
    assert.equal(hud.camera.isOrthographicCamera, true);
    assert.equal(hud.camera.right - hud.camera.left, 1920);
    assert.equal(hud.camera.top - hud.camera.bottom, 1080);
    // the landscape is cleared once and then the window is drawn over it: one frame, one clear
    assert.deepEqual(
        page.renders.slice(-3).map((r) => (r === 'clear' ? r : r.camera.isOrthographicCamera ? 'hud' : 'land')),
        ['clear', 'land', 'hud']
    );
});

test('the scene says which font the page lacks', async () => {
    await assert.rejects(stand(data, { fonts: [] }), /'Inter Prism'.*look\.mjs FONTS/);
});

test('the atlas is painted once, when the scene is built, and not again', async () => {
    const page = await stand(data);
    const atlas = () => page.named('tile-0-picture').material.map;
    page.scene.draw(0);
    const version = atlas().version;
    for (const t of [0.5, 2, 4, 6, 7.4]) {
        page.scene.draw(t);
        assert.equal(atlas().version, version, `at ${t}`);
    }
    // one texture for all 25 pictures, 5 x 5 cells of 480 x 360
    assert.equal(page.named('tile-24-picture').material.map, atlas());
    assert.ok(page.made.some((c) => c.width === 2400 && c.height === 1800));
});

test('a tile rises in the scene when the line passes it, not before', async () => {
    const page = await stand(data);
    const layout = pure('layout');
    const hitAt = pure('hitAt');
    const slots = layout(25, C);
    for (const i of [0, 7, 22]) {
        const hit = hitAt(slots[i].z, data, C);
        page.scene.draw(hit - 0.1);
        assert.equal(page.named(`tile-${i}-picture`).material.opacity, 0, `tile ${i} shows nothing before the line`);
        near(page.named(`tile-${i}-body`).scale.y, 0.025);
        page.scene.draw(hit + 0.4);
        assert.ok(page.named(`tile-${i}-picture`).material.opacity > 0.5);
        assert.ok(page.named(`tile-${i}-body`).scale.y > 0.1);
    }
    // the line itself stands where the pure function says
    for (const t of [0.7, 1.8, 2.9]) {
        page.scene.draw(t);
        near(page.named('line').position.z, pure('lineZ')(t, data, C));
    }
    // the tiles stand where the grid puts them
    page.scene.draw(5);
    slots.forEach((s, i) => {
        near(page.named(`tile-${i}-body`).position.x, s.x);
        near(page.named(`tile-${i}-body`).position.z, s.z);
    });
});

// the stage's px of a point of the landscape, through the camera the scene drew with
function onStage(page, mesh, x, y) {
    const { land } = page.frame();
    const v = mesh.localToWorld(new THREE.Vector3(x, y, 0)).project(land.camera);
    return [(v.x + 1) * 960, (1 - v.y) * 540];
}

test('the dive lands exactly on the window: the tile’s picture covers the crop, and the window opens from it', async () => {
    const page = await stand(data);
    // the picture of the tile: its 456 x 285 px of the cell, in the plane's own coordinates (x right, y up: north)
    const picture = (page.scene.draw(0), page.named(`tile-${DIVE}-picture`));
    const cell = (px, py) => [(px / 480 - 0.5) * C.TW, (0.5 - py / 360) * C.TD];
    const crop = data.crop;
    for (const t of [DIVE_END, DIVE_END + 0.01, 7, END, 9.6]) {
        page.scene.draw(t);
        const [[x0, y0], [x1, y1]] = [cell(12, 12), cell(468, 297)].map(([x, y]) => onStage(page, picture, x, y));
        for (const [got, want] of [
            [x0, 240 + crop.x],
            [y0, 90 + crop.y],
            [x1, 240 + crop.x + crop.w],
            [y1, 90 + crop.y + crop.h]
        ])
            near(got, want, 0.01);
    }
    // the test measures something: well before the dive, the picture is somewhere else
    page.scene.draw(1);
    assert.ok(Math.abs(onStage(page, picture, ...cell(12, 12))[0] - (240 + crop.x)) > 20);
    // and the window is not there yet
    assert.equal(page.hudNamed('window').visible, false);
    // it opens at the crop (the draft's clip) ...
    page.scene.draw(C.OPEN.at);
    const win = page.hudNamed('window');
    assert.equal(win.visible, true);
    const rect = win.material.uniforms.uRect.value;
    assert.deepEqual([rect.x, rect.y, rect.z, rect.w], [crop.x + crop.w / 2 - 720, 450 - (crop.y + crop.h / 2), crop.w / 2, crop.h / 2]);
    assert.equal(win.material.uniforms.uRadius.value, 6);
    assert.equal(win.material.uniforms.uLand.value, 0);
    // ... and lands on the app window: (240, 90) to (1680, 990), the radius 12, the shadow and the ring of the app's own
    for (const t of [END, END + 0.01, 9, 9.6]) {
        page.scene.draw(t);
        const { hud } = page.frame();
        const w = page.hudNamed('window');
        const r = w.material.uniforms.uRect.value;
        assert.equal(w.position.x, 0);
        assert.equal(w.position.y, 0);
        const corners = [
            [960 + r.x - r.z, 540 - (r.y + r.w)],
            [960 + r.x + r.z, 540 - (r.y - r.w)]
        ];
        assert.deepEqual(corners, [
            [240, 90],
            [1680, 990]
        ]);
        assert.equal(w.material.uniforms.uRadius.value, 12);
        assert.equal(w.material.uniforms.uLand.value, 1);
        assert.equal(page.hudNamed('window-shadow').material.uniforms.uLand.value, 1);
        assert.equal(hud.camera.position.x, 0);
    }
    // it shows the window's shot, drawn as it is (no colour conversion: the app beat has the same pixels)
    assert.equal(page.hudNamed('window').material.uniforms.uWin.value.colorSpace, THREE.NoColorSpace);
    // by then the landscape has gone from under it
    page.scene.draw(END);
    assert.equal(page.named('floor').material.opacity, 0);
    assert.equal(page.named('tile-0-picture').material.opacity, 0);
});

test('the window takes its look from the shared landed window, as scan’s card does', () => {
    assert.ok(C.WINDOW_FRAG.includes(LANDED), 'the window’s shader');
    assert.ok(C.WINDOW_FRAG.includes('landedEdge('), 'it calls it');
    assert.ok(C.SHADOW_FRAG.includes(CSS_SHADOW), 'the shadow’s shader');
    assert.equal(C.PLAIN_VERT, PLAIN_VERT);
});

test('the view is the draft’s camera, placed by the camera the ground gets', async () => {
    const page = await stand(data);
    const viewAt = pure('viewAt');
    const leanOf = pure('leanOf');
    for (const t of [0, 1, 3, 4.4, 5, 5.55, 6.2, 6.8, 8]) {
        page.scene.draw(t);
        const cam = page.frame().land.camera;
        const view = viewAt(t, data, C);
        const lean = leanOf(library.camera(t, data, C), view.dist, C);
        const want = new THREE.Vector3(...lean).applyQuaternion(cam.quaternion).add(new THREE.Vector3(...view.pos));
        for (const axis of ['x', 'y', 'z']) near(cam.position[axis], want[axis], 1e-9);
    }
    // it does lean while the dive swings (the test measures something) and not at all at rest
    assert.ok(Math.hypot(...leanOf(library.camera(5.5, data, C), 14, C)) > 0.05);
    assert.deepEqual(leanOf(library.camera(0, data, C), 14, C).map(Math.abs), [0, 0, 0]);
    // the overview at the start is the draft's: (-0.8, 10.4, 9.6) looking at (0, 0, 1.45)
    page.scene.draw(0);
    const cam = page.frame().land.camera;
    near(cam.position.x, -0.8);
    near(cam.position.y, 10.4);
    near(cam.position.z, 9.6);
});

test('draw is a pure function of the time: any order of seeks gives the same picture', async () => {
    const page = await stand(data);
    const state = () => {
        const { land, hud } = page.frame();
        const meshes = [...land.scene.children, ...hud.scene.children];
        return JSON.stringify({
            opacity: page.canvas.style.opacity,
            camera: land.camera.position.toArray(),
            meshes: meshes.map((m) => [
                m.name,
                m.visible,
                m.position.toArray(),
                m.scale.toArray(),
                m.material.opacity,
                m.material.transparent,
                m.material.version,
                Object.values(m.material.uniforms ?? {}).map((u) => u.value?.toArray?.() ?? (typeof u.value === 'number' ? u.value : 0))
            ])
        });
    };
    const at = (t) => (page.scene.draw(t), state());
    const first = [1.2, 3.3, 5.1, 6.6, 7.1, 9].map(at);
    // the same times again, backwards and with others between them
    const again = [9, 0.2, 7.1, 6.6, 4, 5.1, 3.3, 8, 1.2].map(at);
    assert.equal(again[8], first[0]);
    assert.equal(again[0], first[5]);
    assert.equal(again[2], first[4]);
    assert.equal(again[3], first[3]);
    assert.equal(again[5], first[2]);
    assert.equal(again[6], first[1]);
    assert.notEqual(first[0], first[1]);
});

// A material that is compiled opaque is drawn with its alpha forced to 1 until `needsUpdate`, whatever `transparent` and `opacity`
// say later (three.js programs.opaque), so what fades has to be transparent from its creation: a flag flipped by `draw` would work
// or not by which frame was drawn first. The stub renderer cannot see the GPU, so the flags and the versions are what is pinned.
test('what fades out is transparent from the start, and `draw` never flips a flag that needs a recompile', async () => {
    const page = await stand(data);
    const materials = () => [...new Set(page.frame().land.scene.children.map((m) => m.material))];
    page.scene.draw(0);
    const start = new Map(materials().map((m) => [m, [m.transparent, m.version]]));
    // the bodies and the skeletons fade with the grid
    for (const part of ['body', 'skeleton']) assert.equal(page.named(`tile-${DIVE}-${part}`).material.transparent, true, part);
    // a film is rendered from the first frame on; a seek can come from anywhere
    for (const t of [5, 6.7, 7.2, 9, 0.3, 9.6, 3, 8]) {
        page.scene.draw(t);
        for (const m of materials()) assert.deepEqual([m.transparent, m.version], start.get(m), `at ${t}`);
    }
});

test('the grid fades away under the window: nothing of it is left to draw when the window has landed', async () => {
    const page = await stand(data);
    const parts = (i) => ['body', 'skeleton', 'picture', 'glow', 'shade'].map((part) => page.named(`tile-${i}-${part}`));
    // while the window opens everything standing dims with the grid, the bodies and the skeletons as the pictures do
    let last = 1;
    for (let t = C.OPEN.at; t <= END; t += 0.05) {
        page.scene.draw(t);
        const [body, skeleton] = parts(0);
        assert.ok(body.material.opacity <= last + 1e-9, `the bodies dim, at ${t}`);
        assert.equal(body.material.opacity, 1 - pure('awayAt')(t, C));
        assert.equal(skeleton.material.opacity, 1 - pure('awayAt')(t, C));
        last = body.material.opacity;
    }
    assert.ok(page.named('tile-0-body').material.opacity < 0.5 || last < 0.01);
    page.scene.draw(7.2);
    assert.ok(page.named('tile-3-body').material.opacity < 1 && page.named('tile-3-body').material.opacity > 0);
    assert.ok(page.named('tile-3-skeleton').material.opacity < 1);
    // from the landing on the landscape is not drawn at all, so it cannot stand in the margins around the window
    for (const t of [END, 8, 9, 9.6]) {
        page.scene.draw(t);
        for (let i = 0; i < 25; i++) for (const mesh of parts(i)) assert.equal(mesh.visible, false, `tile ${i} ${mesh.name} at ${t}`);
        for (const name of ['floor', 'ring', 'line', 'sheet', 'wash']) assert.equal(page.named(name).visible, false, `${name} at ${t}`);
    }
    // and it is drawn again when the scene is sought back
    page.scene.draw(3.3);
    assert.equal(page.named('tile-0-body').visible, true);
    assert.equal(page.named('tile-0-body').material.opacity, 1);
});

// ---------- the way in, the sound, the film

test('entered by a pan, the landscape is there from the first frame; otherwise it fades in as the draft has it', async () => {
    const opacity = pure('opacityAt');
    const panned = library.data({ ...SPEC, edges: PAN_IN }, ctx);
    for (const t of [0, 0.02, 0.3, 1, 5]) assert.equal(opacity(t, panned, C), 1, `a pan brings it in, at ${t}`);
    for (const edges of [undefined, { in: 'none', out: 'none' }, { in: 'cut', out: 'pan' }, { in: 'handover', out: 'none' }]) {
        const plain = library.data({ ...SPEC, edges }, ctx);
        // the draft: from nothing, in 0.5 s
        assert.equal(opacity(0, plain, C), 0, JSON.stringify(edges));
        near(opacity(0.25, plain, C), 0.5);
        assert.equal(opacity(0.5, plain, C), 1);
        assert.equal(opacity(5, plain, C), 1);
    }
    // the canvas carries it (the page's canvas is the scene's one layer), and the floor with it as in the draft
    const cut = await stand(data);
    cut.scene.draw(0);
    assert.equal(cut.canvas.style.opacity, '0');
    cut.scene.draw(0.25);
    assert.equal(cut.canvas.style.opacity, '0.5');
    cut.scene.draw(2);
    assert.equal(cut.canvas.style.opacity, '1');
    const pan = await stand(panned);
    pan.scene.draw(0);
    assert.equal(pan.canvas.style.opacity, '1');
    near(pan.named('floor').material.opacity, 0.5);
});

test('a library has one sound of its own, a restrained whoosh as the dive starts', () => {
    const sounds = library.sfx(SPEC, C);
    assert.deepEqual(sounds, [{ name: 'whoosh', at: C.DIVE.at + 0.3, volume: 0.3 }]);
    // it is the scene's own time: a pan in puts it after the pan, like every other sound of the scene
    const at = (edges) => heroComposition(library, { ...SPEC, dur: 12, edges }, ctx).sfx.filter((s) => s[0] === 'whoosh');
    assert.deepEqual(at({ in: 'cut', out: 'none' }), [['whoosh', 4.7, 0.3]]);
    near(at({ in: 'pan', out: 'none' })[0][1], 4.7 + PAN.dur);
    // a pan out adds the pans' own whoosh at its start (the runtime's)
    assert.equal(at({ in: 'cut', out: 'pan' }).length, 2);
});

test('a library scene is a hero scene: its source, its camera and no ground of its own', () => {
    const { html, camera } = heroComposition(library, { ...SPEC, edges: { in: 'cut', out: 'handover' } }, ctx);
    for (const fn of library.pure) assert.ok(html.includes(String(fn)), fn.name);
    assert.ok(html.includes(String(library.scene)));
    assert.doesNotMatch(html, /Math\.random\(/);
    assert.doesNotMatch(html, /requestAnimationFrame/);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.doesNotMatch(html, /class="ground"/);
    // the build hands the ground the scene's camera at the scene's own time
    assert.deepEqual(camera(2), library.camera(2, data, C));
    assert.ok(camera(2).cx > 960);
    assert.deepEqual(camera(SPEC.dur), { cx: 960, cy: 540, z: 1 });
    // a pattern that writes itself into the page needs every helper it names to be listed
    const listed = new Set(library.pure.map((fn) => fn.name));
    for (const fn of library.pure)
        for (const used of String(fn).match(/\b(?:clamp01|seg|lerp|p2InOut|p3InOut|p3Out|p2Inverse)\b(?=\()/g) ?? [])
            assert.ok(listed.has(used), `${fn.name} calls ${used}`);
});

// ---------- the atlas the tiles' pictures are painted on

test('the atlas holds every tile in its cell: the shot, covering the thumbnail, and its label strip', () => {
    const paint = pure('paintAtlas');
    const r = recorder();
    // shots at the lift's 2x of the thumbnail's own aspect (912 x 570), but for the last, which is square
    const images = data.tiles.map((t, i) => ({ width: 912, height: i === 24 ? 912 : 570, url: t.url }));
    paint(r.g, data, C, images);
    // each shot is drawn into its cell's thumbnail (456 x 285 at 12, 12) and covers it: the part of the shot that has its aspect
    const drawn = r.calls.filter(([name]) => name === 'drawImage');
    assert.equal(drawn.length, 25);
    drawn.forEach(([, image, sx, sy, sw, sh, dx, dy, dw, dh], i) => {
        assert.equal(image, images[i]);
        near(dx, (i % 5) * 480 + 12);
        near(dy, Math.floor(i / 5) * 360 + 12);
        assert.deepEqual([dw, dh], [456, 285]);
        near(sw / sh, 456 / 285, 1e-9);
        assert.ok(sx >= 0 && sy >= 0 && sx + sw <= image.width + 1e-9 && sy + sh <= image.height + 1e-9, `the source lies inside the shot ${i}`);
        // centred on the shot, whichever side is cropped
        near(sx + sw / 2, image.width / 2);
        near(sy + sh / 2, image.height / 2);
    });
    // a shot of the thumbnail's own aspect is drawn whole; a square one is cropped top and bottom
    assert.deepEqual(drawn[0].slice(2, 6), [0, 0, 912, 570]);
    assert.ok(drawn[24][5] < 912);
    // the label strip: the name at the left, white-ish, and the badge in the tone's colour (the draft's cyan, amber, rose, slate)
    const texts = r.texts();
    const cellOf = (i) => [(i % 5) * 480, Math.floor(i / 5) * 360];
    for (const [i, tile] of data.tiles.entries()) {
        const [x, y] = cellOf(i);
        const name = texts.find((t) => t.text === tile.name && t.x === x + 18);
        assert.ok(name, `the name of tile ${i}`);
        assert.equal(name.y, y + 340);
        assert.equal(name.fill, C.COLORS.name);
        assert.match(name.font, /^600 \d+px 'Inter Prism'/);
        const badge = texts.find((t) => t.text === tile.badge && t.y === y + 339);
        assert.ok(badge, `the badge of tile ${i}`);
        assert.equal(badge.fill, { good: '#00cfea', warn: '#fbbf24', bad: '#fb7185', none: '#8a98b3' }[tile.tone]);
        assert.match(badge.font, /^500 17px 'JBM Prism'/);
    }
    assert.deepEqual(C.TONES, { good: '#00cfea', warn: '#fbbf24', bad: '#fb7185', none: '#8a98b3' });
    // a tile without a badge has a name and no pill
    const bare = recorder();
    paint(bare.g, { ...data, tiles: data.tiles.map((t, i) => (i === 0 ? { ...t, badge: '' } : t)) }, C, images);
    assert.equal(bare.texts().length, r.texts().length - 1);
    assert.equal(bare.calls.filter(([n]) => n === 'arc').length, r.calls.filter(([n]) => n === 'arc').length - 1);
    // a name too long for its strip shrinks instead of running into the badge
    const longName = recorder();
    paint(longName.g, { ...data, tiles: data.tiles.map((t, i) => (i === 0 ? { ...t, name: 'A very long name for a tile that has a badge' } : t)) }, C, images);
    const shrunk = longName.texts().find((t) => t.text.startsWith('A very long'));
    assert.ok(Number(/(\d+)px/.exec(shrunk.font)[1]) < 24);
});

test('the scene’s effect textures: the scan’s line, sheet and wash, the glow, the floor’s dots, a tile’s skeleton and the chosen one’s ring', () => {
    const paint = pure('paintFx');
    assert.deepEqual(Object.keys(C.FX).sort(), ['dots', 'glow', 'line', 'ring', 'sheet', 'skeleton', 'wash']);
    for (const kind of Object.keys(C.FX)) {
        const r = recorder();
        paint(r.g, kind, C);
        assert.ok(r.calls.length > 3, `${kind} paints something`);
    }
    // the line, the sheet and the wash are the film's spectrum, which fades out at both ends (destination-in)
    for (const kind of ['line', 'sheet', 'wash']) {
        const r = recorder();
        paint(r.g, kind, C);
        const stops = r.calls.filter(([n]) => n === 'stop').map(([, , colour]) => colour);
        for (const colour of ['#00cfea', '#078bfa', '#244bff', '#6b1ff7', '#a20cf0']) assert.ok(stops.includes(colour), `${kind}: ${colour}`);
        assert.ok(
            r.calls.some(([n, k, v]) => n === 'set' && k === 'globalCompositeOperation' && v === 'destination-in'),
            kind
        );
    }
    // a skeleton is a cell of the atlas
    assert.deepEqual(C.FX.skeleton, [C.CELL.w, C.CELL.h]);
});
