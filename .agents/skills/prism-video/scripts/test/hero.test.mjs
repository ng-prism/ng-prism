import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { test } from 'node:test';
import { PATTERNS } from '../lib/hero/index.mjs';
import { heroComposition, heroModule, heroSource, localTime, scriptJson, start } from '../lib/hero/runtime.mjs';
import { heroShots, missingShots, parseScale, parseShot, pngSize, shotCtx, shotFile } from '../lib/hero/shots.mjs';
import { PAN } from '../lib/space.mjs';
import { dummy } from './fixtures/dummy-pattern.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

// what a build hands a pattern's `data`: where a shot lives in the project
const ctx = { shot: (ref) => ({ url: `assets/hero/hero/${ref.split('/')[1]}.png` }) };
const SPEC = { id: 'hero', kind: 'dummy', dur: 8, cap: 'A square. **Over the ground.**', shots: ['video/dot'], moves: true };
const PANNED = { in: 'pan', out: 'pan' };

// the module script of a composition
const moduleOf = (html) => html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1] ?? '';

test('no test fixture leaks into the registry', () => {
    assert.equal(PATTERNS.dummy, undefined);
    // a pattern is registered under its own name, which is the kind of the scenes that use it
    for (const [name, pattern] of Object.entries(PATTERNS)) assert.equal(pattern.name, name);
});

test('local time is clamped to the clip', () => {
    assert.equal(localTime(4, 5, 8), 0);
    assert.equal(localTime(20, 5, 8), 8);
    assert.equal(localTime(9, 5, 8), 4);
});

test('a hero composition imports three from assets and draws on seek', () => {
    const { html } = heroComposition(dummy, { ...SPEC, edges: PANNED }, ctx);
    assert.match(html, /<script type="module">/);
    assert.match(html, /from '\.\/assets\/three\.module\.js'/);
    assert.match(html, /hf-seek/);
    assert.match(html, /buildReady/);
    for (const fn of dummy.pure) assert.ok(html.includes(String(fn)), fn.name);
    assert.ok(html.includes(String(dummy.scene)));
    assert.doesNotMatch(html, /Math\.random\(/);
    assert.doesNotMatch(html, /requestAnimationFrame/);
    assert.doesNotMatch(html, /https?:\/\//);
});

test('a hero scene is a canvas in the scene that travels, with a caption and no ground of its own', () => {
    const { html, sfx } = heroComposition(dummy, { ...SPEC, edges: PANNED }, ctx);
    assert.match(html, /<canvas id="hero-gl" width="1920" height="1080"/);
    assert.match(html, /id="hero-enter"/);
    assert.match(html, /id="hero-cap"/);
    assert.doesNotMatch(html, /class="ground"/);
    // it travels in and out by pans, the way every scene does
    assert.match(html, /"x":1800/);
    assert.match(html, /"x":-1800/);
    // the caption comes in 0.3 s after the scene stands: 1.05 s of pan, then 0.3 s
    assert.match(html, /#hero-cap \.w", \{"opacity":0[^}]*\}, \{[^}]*\}, 1\.35\)/);
    assert.deepEqual(
        sfx.map((s) => s[0]),
        ['whoosh']
    );
});

test('a pattern without sfx adds no sound but the pans\u2019', () => {
    assert.equal(dummy.sfx, undefined);
    assert.deepEqual(heroComposition(dummy, { ...SPEC, edges: { in: 'cut', out: 'none' } }, ctx).sfx, []);
    assert.deepEqual(
        heroComposition(dummy, { ...SPEC, edges: PANNED }, ctx).sfx.map((s) => s[0]),
        ['whoosh']
    );
});

test('the sounds a pattern gives are the scene\u2019s own, timed from when it stands like every other scene\u2019s', () => {
    const asked = [];
    const sounding = {
        ...dummy,
        sfx: (spec, consts) => (
            asked.push([spec.id, consts]),
            [
                { name: 'typing', at: 1, volume: 0.32, dur: 1.5 },
                { name: 'click', at: 2.5, volume: 0.6 }
            ]
        )
    };
    // entered by a cut: its own time starts with the scene
    const cut = heroComposition(sounding, { ...SPEC, edges: { in: 'cut', out: 'none' } }, ctx);
    assert.deepEqual(cut.sfx, [
        ['typing', 1, 0.32, 1.5],
        ['click', 2.5, 0.6]
    ]);
    // entered by a pan: after the 1.05 s of the pan, as the beats' sounds are; the pan out's whoosh comes after them
    const pan = heroComposition(sounding, { ...SPEC, edges: PANNED }, ctx);
    assert.deepEqual(pan.sfx, [
        ['typing', 2.05, 0.32, 1.5],
        ['click', 3.55, 0.6],
        ['whoosh', 6.95, 0.4]
    ]);
    // it is asked with the scene's spec and the pattern's consts
    assert.deepEqual(asked[0], ['hero', dummy.consts]);
});

test('a pattern\u2019s sound without a name, a time or a volume is refused with the scene named', () => {
    const refuse = (give) => assert.throws(() => heroComposition({ ...dummy, sfx: () => give }, { ...SPEC, edges: PANNED }, ctx), /scene 'hero': pattern 'dummy' sfx/);
    refuse([{ at: 1, volume: 0.3 }]);
    refuse([{ name: 'typing', volume: 0.3 }]);
    refuse([{ name: 'typing', at: -1, volume: 0.3 }]);
    refuse([{ name: 'typing', at: 1 }]);
    refuse([{ name: 'typing', at: 1, volume: 0.3, dur: 0 }]);
    refuse('typing');
});

test('script data cannot close the tag', () => {
    assert.doesNotMatch(scriptJson({ a: '</script>' }), /<\//);
    assert.deepEqual(JSON.parse(scriptJson({ a: '</script><!--' })), { a: '</script><!--' });
    // the same goes for what a pattern lets into the page: the timeline's script and the module are the only two
    const { html } = heroComposition(dummy, { ...SPEC, edges: PANNED }, { shot: () => ({ url: '</script>' }) });
    assert.equal(html.match(/<\/script>/g).length, 2);
    assert.match(html, /\\u003c\/script>/);
    // and for a function that would write it
    function bad() {
        return '</script>';
    }
    assert.throws(() => heroSource({ ...dummy, pure: [bad] }), /bad.*<\/script/);
});

test('a pattern may only hand over functions the page can name', () => {
    assert.throws(() => heroSource({ ...dummy, pure: [(t) => t] }), /named function declaration/);
    function start() {}
    assert.throws(() => heroSource({ ...dummy, pure: [start] }), /'start' is taken by the runtime/);
    assert.throws(() => heroSource({ ...dummy, pure: [dummy.pure[0], dummy.pure[0]] }), /'squareAt' is listed twice/);
    assert.throws(() => heroSource({ ...dummy, scene: 'scene' }), /scene must be a function/);
});

test('a pattern\u2019s camera is one of its pure functions: the ground and the page follow the same one', () => {
    // a camera the page does not have is a camera the ground follows alone
    function elsewhere(t) {
        return { cx: 960, cy: 540, z: 1 + t };
    }
    assert.throws(() => heroSource({ ...dummy, camera: elsewhere }), /pattern 'dummy': camera 'elsewhere' is not one of its pure functions.*page/);
    // a copy of the pure one under the same name is another function
    const copy = { [dummy.camera.name]: (...a) => dummy.camera(...a) }[dummy.camera.name];
    assert.throws(() => heroSource({ ...dummy, camera: copy }), /camera 'dummyCamera' is not one of its pure functions/);
    // the pure one, and no camera at all, are fine; so is every pattern of the registry
    assert.doesNotThrow(() => heroSource(dummy));
    assert.doesNotThrow(() => heroSource({ ...dummy, camera: undefined }));
    for (const pattern of Object.values(PATTERNS)) assert.doesNotThrow(() => heroSource(pattern), pattern.name);
});

test('the page is the film pattern at its own time, shifted by the pan in', () => {
    // dur 8, entered by a pan: it stands after PAN.dur and has 8 - PAN.dur seconds of its own
    const { html } = heroComposition(dummy, { ...SPEC, edges: PANNED }, ctx);
    const cfg = JSON.parse(moduleOf(html).match(/const CFG = (\{.*\});/)[1]);
    near(cfg.stands, PAN.dur);
    near(cfg.own, 8 - PAN.dur, 1e-6);
    assert.equal(cfg.id, 'hero');
    assert.deepEqual(cfg.data, { moves: true, shots: ['assets/hero/hero/dot.png'] });
    const cut = JSON.parse(moduleOf(heroComposition(dummy, { ...SPEC, edges: { in: 'cut', out: 'none' } }, ctx).html).match(/const CFG = (\{.*\});/)[1]);
    assert.equal(cut.stands, 0);
    assert.equal(cut.own, 8);
});

test('the camera of a hero is the pattern camera at the hero time, the same function the page runs', () => {
    const { camera } = heroComposition(dummy, { ...SPEC, edges: PANNED }, ctx);
    const at2 = camera(2);
    assert.deepEqual([at2.cx, at2.cy], [960 + 40 * 2, 540]);
    near(at2.z, 1.04);
    // a pattern without a camera hands none over
    assert.equal(heroComposition({ ...dummy, camera: undefined }, { ...SPEC, edges: PANNED }, ctx).camera, undefined);
    // the zoom never drops below the resting frame (the ground's clouds show a seam when it does)
    for (const t of [0, 1, 3, 7]) assert.ok(camera(t).z >= 1);
});

test('a hero scene needs a caption', () => {
    assert.throws(() => heroComposition(dummy, { ...SPEC, cap: undefined, edges: PANNED }, ctx), /scene 'hero': .*cap/);
});

// ---------- start(cfg), the browser's side, run with a stand-in for the page

// A page for `start`: its window records the listeners, its host carries data-start, its scene is `scene`. `start` and
// `localTime` run as the composition's module carries them (their source, in a context of their own).
function page({ hostStart = 10, scene }) {
    const listeners = [];
    const window = { addEventListener: (type, fn) => listeners.push([type, fn]) };
    const document = {
        getElementById: (id) => (id === 'hero' ? { getAttribute: (n) => (n === 'data-start' ? String(hostStart) : null) } : { id })
    };
    const THREE = { three: true };
    const CONSTS = { c: 1 };
    const context = createContext({ window, document, THREE, CONSTS, SCENE: scene });
    const run = runInContext(`${localTime}\n${start}\nstart`, context);
    // fires a seek and reports whether the page asked the runtime to wait for something
    const seek = (time) => {
        const waits = [];
        for (const [type, fn] of listeners) if (type === 'hf-seek') fn({ detail: { time, waitUntil: (p) => waits.push(p) } });
        return waits;
    };
    return { run, seek, window, listeners };
}

// a scene that records each draw, and builds when `built()` is called
function recorder() {
    const draws = [];
    const args = [];
    let built;
    const scene = (...a) => {
        args.push(a);
        return new Promise((resolve) => {
            built = () => resolve({ draw: (t) => draws.push(t) });
        });
    };
    return { scene, draws, args, built: () => built() };
}

// host starts at 10 s, the clip stands 2 s later and has 6 s of its own: it shows its own time 0 to 6 from film time 12 to 18
const CFG = { id: 'hero', stands: 2, own: 6, data: { k: 1 } };

test('start builds the scene once, behind buildReady, and hands it the page, its data and its consts', async () => {
    const r = recorder();
    const p = page({ scene: r.scene });
    p.run(CFG);
    assert.equal(r.args.length, 1);
    const [three, canvas, data, consts] = r.args[0];
    assert.deepEqual([three, canvas, data, consts], [{ three: true }, { id: 'hero-gl' }, { k: 1 }, { c: 1 }]);
    assert.ok(p.window.__hf.buildReady['hero-hero'] instanceof Promise);
    r.built();
    await p.window.__hf.buildReady['hero-hero'];
    // nothing was asked for yet: the first picture is the scene at its own time 0
    assert.deepEqual(r.draws, [0]);
});

test('a seek before, inside, after or out of order draws the clamped time, once, and never nothing', async () => {
    const r = recorder();
    const p = page({ scene: r.scene });
    p.run(CFG);
    r.built();
    await p.window.__hf.buildReady['hero-hero'];
    r.draws.length = 0;
    // after, before, inside, before, after, at the start, in the middle: the clip is 12 to 18
    const times = [20, 1, 13.5, 3, 18, 12, 15, 17.5, 9];
    for (const time of times) assert.deepEqual(p.seek(time), [], `no waiting at ${time}`);
    assert.deepEqual(r.draws, [6, 0, 1.5, 0, 6, 0, 3, 5.5, 0]);
});

test('a seek that comes before the build waits for it, then draws its time', async () => {
    const r = recorder();
    const p = page({ scene: r.scene });
    p.run(CFG);
    const waits = p.seek(15);
    assert.equal(waits.length, 1);
    assert.equal(waits[0], p.window.__hf.buildReady['hero-hero']);
    assert.deepEqual(r.draws, []);
    r.built();
    await waits[0];
    assert.deepEqual(r.draws, [3]);
    // from then on a seek draws at once
    assert.deepEqual(p.seek(99), []);
    assert.deepEqual(r.draws, [3, 6]);
});

test('a host without a start counts from 0', async () => {
    const r = recorder();
    const p = page({ hostStart: 0, scene: r.scene });
    p.run(CFG);
    r.built();
    await p.window.__hf.buildReady['hero-hero'];
    r.draws.length = 0;
    p.seek(3);
    assert.deepEqual(r.draws, [1]);
});

// ---------- the whole module, as the browser reads it

// A three.js that only counts what the dummy asks of it
function fakeThree() {
    const log = { renders: 0, squares: [], views: [] };
    const thing = (extra = {}) =>
        class {
            constructor() {
                this.position = { set: (...p) => (this.at = p) };
                Object.assign(this, extra);
            }
            setSize() {}
            setClearColor() {}
            add() {}
            updateProjectionMatrix() {}
        };
    const THREE = {
        WebGLRenderer: class extends thing() {
            render(scene, view) {
                log.renders++;
                log.views.push({ at: view.at, zoom: view.zoom });
            }
        },
        Scene: thing(),
        OrthographicCamera: thing({ zoom: 1 }),
        Mesh: class extends thing() {
            constructor(...a) {
                super(...a);
                log.squares.push(this);
            }
        },
        PlaneGeometry: thing(),
        MeshBasicMaterial: thing()
    };
    return { THREE, log };
}

test('the module runs on its own: the pattern code needs nothing from its file, a seek draws its picture', async () => {
    const { html } = heroComposition(dummy, { ...SPEC, edges: PANNED }, ctx);
    // the same source with the import taken out and three handed over as a global
    const source = moduleOf(html).replace(/^import \* as THREE from '[^']+';\n/m, '');
    assert.doesNotMatch(source, /^import /m);
    const { THREE, log } = fakeThree();
    const listeners = [];
    const window = { addEventListener: (type, fn) => listeners.push(fn) };
    const document = { getElementById: (id) => ({ id, getAttribute: () => '10' }) };
    runInContext(source, createContext({ window, document, THREE }));
    await window.__hf.buildReady['hero-hero'];
    assert.equal(log.renders, 1);
    // the clip stands at 10 + 1.05 and has 6.95 s: at 13.05 it is at its own time 2, the square a half way over its 4 s span
    listeners[0]({ detail: { time: 10 + PAN.dur + 2, waitUntil() {} } });
    assert.equal(log.renders, 2);
    assert.deepEqual(log.squares[0].at, [0, 0, 0]);
    // the pattern's own camera moved the view: pushed in by 2 s of the dummy's drift
    assert.deepEqual(log.views[1].at, [40 * 2, 0, 0]);
    near(log.views[1].zoom, 1.04);
    // a seek far past the clip draws the clamped end, never an empty frame
    listeners[0]({ detail: { time: 500, waitUntil() {} } });
    assert.equal(log.renders, 3);
    near(log.views[2].zoom, 1 + 0.02 * (8 - PAN.dur));
});

// ---------- shots: what lift.mjs writes and the build reads

const liftDir = (b) => `/lift/${b}`;

test('a shot is lifted to shot-<name>.png and shows up in the project under the scene', () => {
    assert.equal(shotFile('dot'), 'shot-dot.png');
    assert.deepEqual(heroShots(dummy, { ...SPEC, shots: ['video/dot', 'test/menu-open'] }, liftDir), [
        { ref: 'video/dot', build: 'video', name: 'dot', file: '/lift/video/shot-dot.png', url: 'assets/hero/hero/dot.png' },
        { ref: 'test/menu-open', build: 'test', name: 'menu-open', file: '/lift/test/shot-menu-open.png', url: 'assets/hero/hero/menu-open.png' }
    ]);
    // a shot used twice is one file
    assert.equal(heroShots(dummy, { ...SPEC, shots: ['video/dot', 'video/dot'] }, liftDir).length, 1);
});

test('a pattern is handed the shots it named, and a shot it did not name is refused with the scene and the ref', () => {
    const named = heroShots(dummy, { ...SPEC, shots: ['video/dot', 'test/menu-open'] }, liftDir);
    const { shot } = shotCtx('hero', named);
    assert.equal(shot('video/dot'), named[0]);
    assert.deepEqual(shot('test/menu-open'), {
        ref: 'test/menu-open',
        build: 'test',
        name: 'menu-open',
        file: '/lift/test/shot-menu-open.png',
        url: 'assets/hero/hero/menu-open.png'
    });
    assert.throws(() => shot('video/ring'), /^Error: scene 'hero': .*shot 'video\/ring'.*did not name.*names 'video\/dot', 'test\/menu-open'/);
    // a pattern that names none is told so
    assert.throws(() => shotCtx('hero', []).shot('video/dot'), /scene 'hero': .*shot 'video\/dot'.*names no shot/);
});

test('a shot is named build/name, and two builds cannot lend the same name', () => {
    assert.throws(() => heroShots(dummy, { ...SPEC, shots: ['dot'] }, liftDir), /scene 'hero': shot 'dot' is not 'build\/name'/);
    assert.throws(() => heroShots(dummy, { ...SPEC, shots: ['a/b/c'] }, liftDir), /not 'build\/name'/);
    assert.throws(
        () => heroShots(dummy, { ...SPEC, shots: ['video/dot', 'test/dot'] }, liftDir),
        /scene 'hero': shots 'video\/dot' and 'test\/dot' would both be assets\/hero\/hero\/dot\.png/
    );
});

test('a missing shot is named with its scene and how to lift it', () => {
    const shots = heroShots(dummy, { ...SPEC, shots: ['video/dot', 'video/gone'] }, liftDir);
    const there = (f) => f === '/lift/video/shot-dot.png';
    assert.deepEqual(missingShots('hero', shots, there), [`scene 'hero': no shot 'video/gone' (lift it with a "shot" step)`]);
    assert.deepEqual(missingShots('hero', shots.slice(0, 1), there), []);
});

test('the size of a shot is read from its PNG header, and what is no PNG is said', () => {
    const dir = mkdtempSync(join(tmpdir(), 'png-size-'));
    const head = Buffer.alloc(40);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head);
    head.writeUInt32BE(13, 8);
    head.write('IHDR', 12, 'latin1');
    head.writeUInt32BE(1008, 16);
    head.writeUInt32BE(288, 20);
    writeFileSync(join(dir, 'cell.png'), head);
    writeFileSync(join(dir, 'text.png'), 'this is not a picture, but long enough to be read');
    assert.deepEqual(pngSize(join(dir, 'cell.png')), { w: 1008, h: 288 });
    assert.throws(() => pngSize(join(dir, 'text.png')), /not a PNG/);
    assert.throws(() => pngSize(join(dir, 'gone.png')), /ENOENT|no such file/);
});

test('the shot step of a lift config is checked before a browser starts', () => {
    assert.deepEqual(parseShot({ shot: 'tile' }), { name: 'tile', clip: undefined, file: 'shot-tile.png' });
    assert.deepEqual(parseShot({ shot: 'tile', clip: '[data-v=tile]' }), { name: 'tile', clip: '[data-v=tile]', file: 'shot-tile.png' });
    for (const bad of [{ shot: '' }, { shot: 'a/b' }, { shot: '../x' }, { shot: 'a b' }, { shot: 4 }]) assert.throws(() => parseShot(bad), /shot/, JSON.stringify(bad));
    assert.throws(() => parseShot({ shot: 'tile', clip: 3 }), /clip/);
    assert.throws(() => parseShot({ shot: 'tile', clip: '' }), /clip/);
});

test('scale is the pixel ratio of a lift, 1 unless the config says more', () => {
    assert.equal(parseScale({}), 1);
    assert.equal(parseScale({ scale: 2 }), 2);
    for (const bad of [0, -1, '2', NaN, Infinity]) assert.throws(() => parseScale({ scale: bad }), /scale/, String(bad));
});

test('heroModule is what heroComposition puts in the page', () => {
    const cfg = { id: 'hero', stands: 0, own: 8, data: {} };
    const source = heroModule(dummy, cfg);
    assert.ok(source.startsWith("import * as THREE from './assets/three.module.js';"));
    assert.ok(source.includes(heroSource(dummy)));
    assert.ok(source.endsWith('start(CFG);'));
});
