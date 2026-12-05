import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { test } from 'node:test';
import * as THREE from 'three';
import { code, hl, tourCode, typing } from '../lib/beats.mjs';
import { PATTERNS } from '../lib/hero/index.mjs';
import { heroComposition, heroSource } from '../lib/hero/runtime.mjs';
import { scan } from '../lib/hero/scan.mjs';
import { PAN } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);
const pure = (name) => scan.pure.find((fn) => fn.name === name);

// test-workspace/projects/video-lib/src/lib/button/button.component.ts, as the approved draft (idea-scan.js) shows it
const SRC = [
    "import { Component, input, output } from '@angular/core';",
    "import { Showcase } from '@ng-prism/core';",
    '',
    '@Showcase({',
    "    title: 'Button',",
    "    category: 'Inputs',",
    '    variants: [',
    "        { name: 'Primary', inputs: { label: 'Save' } },",
    "        { name: 'Ghost', inputs: { label: 'Save', variant: 'ghost' } }",
    '    ],',
    '    states: [',
    "        { name: 'Hover', pseudo: { hover: '.btn' } },",
    "        { name: 'Focus visible', pseudo: { 'focus-visible': '.btn' } },",
    "        { name: 'Pressed', pseudo: { hover: '.btn', active: '.btn' } }",
    '    ]',
    '})',
    '@Component({',
    "    selector: 'ui-button',",
    "    templateUrl: './button.component.html',",
    "    styleUrl: './button.component.css'",
    '})',
    'export class ButtonComponent {',
    "    readonly label = input('Button');",
    "    readonly variant = input<'primary' | 'ghost'>('primary');",
    '    readonly clicked = output<void>();',
    '}'
];
const SPEC = {
    id: 'scan',
    kind: 'scan',
    dur: 8.2,
    file: 'button.component.ts',
    src: SRC,
    typed: 0,
    window: 'video/button',
    cap: 'Built from your code. **No story files.**'
};
// the first 16 lines (the imports and the @Showcase block) type themselves; the sheet follows the last key by GAP
const TYPED = { ...SPEC, dur: 10, typed: 16, t0: 1.4, seconds: 3 };
const ctx = { shot: (ref) => ({ url: `assets/hero/scan/${ref.split('/')[1]}.png` }) };

const still = scan.data(SPEC, ctx);
const typed = scan.data(TYPED, ctx);
const C = scan.consts;

// ---------- registry and material

test('scan is registered under its name, and asks for the shot of its window only', () => {
    assert.equal(PATTERNS.scan, scan);
    assert.equal(scan.name, 'scan');
    assert.deepEqual(scan.shots(SPEC), ['video/button']);
    const asked = [];
    const data = scan.data(SPEC, { shot: (ref) => (asked.push(ref), { url: 'assets/hero/scan/button.png' }) });
    assert.deepEqual(asked, ['video/button']);
    assert.equal(data.window, 'assets/hero/scan/button.png');
    assert.throws(() => scan.shots({ ...SPEC, window: undefined }), /scene 'scan': .*window/);
});

test('the card carries the file verbatim, the block the scanner reads and, when it types, the pace', () => {
    assert.equal(still.file, 'button.component.ts');
    assert.deepEqual(still.src, SRC);
    assert.equal(still.typed, 0);
    assert.equal(still.type, null);
    assert.equal(still.shift, 0);
    // the @Showcase block is the lines from `@Showcase({` to its closing `})`
    assert.deepEqual(still.block, { from: 3, count: 13 });
    assert.equal(scan.data({ ...SPEC, src: ['class A {}'] }, ctx).block, null);
    const sched = typing(SRC, 16, 1.4, 3);
    assert.deepEqual(typed.type, { t0: 1.4, cps: sched.cps, N: sched.N, starts: sched.starts });
    // the sweep follows the last key by 0.6 s: it starts there instead of at the draft's 1.45 s
    near(typed.shift, 1.4 + 3 + 0.6 - 1.45);
});

test('a spec that cannot be drawn is refused with the scene named', () => {
    const refuse = (spec, re) => assert.throws(() => scan.data({ ...TYPED, ...spec }, ctx), re);
    refuse({ typed: 99 }, /scene 'scan': typed/);
    refuse({ seconds: undefined }, /scene 'scan': .*seconds/);
    refuse({ t0: -1 }, /scene 'scan': .*t0/);
    refuse({ file: undefined }, /scene 'scan': .*file/);
    refuse({ src: 'import x;' }, /scene 'scan': .*src/);
    // the card shows 106 columns and 27 rows of code
    refuse({ src: [...SRC.slice(0, 5), 'x'.repeat(107)] }, /scene 'scan': line 6 .*107 columns/);
    refuse({ src: Array.from({ length: 28 }, () => 'x'), typed: 0 }, /scene 'scan': .*28 lines/);
    // the card has to land before the scene ends: it hands over to the app beat in the same picture
    refuse({ dur: 8 }, /scene 'scan': .*lands 8\.45 s after the scene stands.*8 s of its own/);
    refuse({ typed: 0, dur: 4.5 }, /scene 'scan': .*lands 4\.9 s/);
    // a pan in takes 1.05 s of the scene's time before it stands
    assert.throws(() => scan.data({ ...SPEC, dur: 4.9 + PAN.dur - 0.01, edges: { in: 'pan', out: 'none' } }, ctx), /lands 4\.9 s/);
    assert.doesNotThrow(() => scan.data({ ...SPEC, dur: 4.9 + PAN.dur, edges: { in: 'pan', out: 'none' } }, ctx));
    // and a pan out takes the last seconds: the card is not down when the camera has already left it
    assert.throws(() => scan.data({ ...SPEC, dur: 4.9 + PAN.dur - 0.01, edges: { in: 'cut', out: 'pan' } }, ctx), /lands 4\.9 s.*4\.89 s of its own/);
    assert.doesNotThrow(() => scan.data({ ...SPEC, dur: 4.9 + PAN.dur, edges: { in: 'cut', out: 'pan' } }, ctx));
    assert.throws(() => scan.data({ ...SPEC, dur: 4.9 + PAN.dur, edges: { in: 'pan', out: 'pan' } }, ctx), /lands 4\.9 s.*3\.85 s of its own/);
    assert.throws(() => scan.data({ ...SPEC, dur: 5.95, edges: { in: 'pan', out: 'pan' } }, ctx), /scene 'scan': .*of its own/);
    assert.doesNotThrow(() => scan.data({ ...SPEC, dur: 4.9 + 2 * PAN.dur, edges: { in: 'pan', out: 'pan' } }, ctx));
});

// ---------- landing, sweep, camera, typing: the pure parts

// the stage's px of the card's corners for a placement ({ view, card } of `placement`): the draft's camera, FOV 30 at 1920x1080
function corners(place) {
    const cam = new THREE.PerspectiveCamera(C.FOV, 16 / 9, 10, 20000);
    cam.position.set(place.view.x, place.view.y, place.view.z);
    cam.updateMatrixWorld();
    const card = new THREE.Object3D();
    card.position.set(place.card.x, place.card.y, place.card.z);
    card.rotation.set(place.card.rx, place.card.ry, place.card.rz);
    card.updateMatrixWorld();
    return [
        [-C.W / 2, C.H / 2],
        [C.W / 2, -C.H / 2]
    ].map(([x, y]) => {
        const v = card.localToWorld(new THREE.Vector3(x, y, 0)).project(cam);
        return [(v.x + 1) * 960, (1 - v.y) * 540];
    });
}

test('the scan lands exactly on the window', () => {
    const placement = pure('placement');
    for (const [name, data, last] of [
        ['at once', still, 8.2],
        ['after typing', typed, 10]
    ]) {
        // from the moment the card has landed to the end of the scene, the corners sit on the app beat's window (240, 90, 1440x900)
        const landed = 2.1 + 2.8 + data.shift;
        for (const t of [landed, landed + 0.01, (landed + last) / 2, last]) {
            const [[x0, y0], [x1, y1]] = corners(placement(t, data, C));
            for (const [got, want] of [
                [x0, 240],
                [y0, 90],
                [x1, 1680],
                [y1, 990]
            ])
                near(got, want, 0.5);
            assert.ok(Math.abs(x0 - 240) < 1e-6 && Math.abs(y1 - 990) < 1e-6, `${name} at ${t}: exact, not just within the half pixel`);
        }
    }
    // the test measures something: well before it, the card is somewhere else
    const [[x0]] = corners(placement(1.6, still, C));
    assert.ok(Math.abs(x0 - 240) > 20);
});

test('the sheet sweeps once, left to right', () => {
    const sweepX = pure('sweepX');
    const edge = pure('sheetEdge');
    for (const data of [still, typed]) {
        const from = 1.45 + data.shift;
        const to = from + 2.6;
        assert.equal(sweepX(0, data, C), 0);
        assert.equal(sweepX(from - 0.01, data, C), 0);
        near(sweepX(from, data, C), 0);
        near(sweepX(to, data, C), 1);
        assert.equal(sweepX(to + 5, data, C), 1);
        let last = 0;
        for (let t = 0; t <= to + 1; t += 0.02) {
            const x = sweepX(t, data, C);
            assert.ok(x >= last, `monotone at ${t}`);
            last = x;
        }
        // the edge crosses the card once: from left of it (-0.08) to right of it (1.08)
        assert.equal(edge(from - 1, data, C), -0.08);
        assert.equal(edge(to + 1, data, C), 1.08);
    }
});

test('typing follows the block at its pace', () => {
    const typedChars = pure('typedChars');
    const sched = typing(SRC, 16, 1.4, 3);
    const type = typed.type;
    // the first key lands at t0 + 1/cps, the n-th at t0 + n/cps: the same pace as tourCode's block
    assert.equal(typedChars(0, typed), 0);
    assert.equal(typedChars(1.4, typed), 0);
    assert.equal(typedChars(1.4 + 0.5 / type.cps, typed), 0);
    for (let k = 1; k <= type.N; k++) {
        assert.equal(typedChars(sched.tAt(k), typed), k, `key ${k} lands at ${sched.tAt(k)}`);
        assert.equal(typedChars(sched.tAt(k) - 0.001, typed), k - 1, `key ${k} is not there 1 ms before`);
    }
    assert.equal(typedChars(sched.end + 10, typed), type.N);
    near(sched.end, 4.4);
    // 3 s for the block, whatever its length
    near(type.N / type.cps, 3);
    // without typing nothing is typed
    assert.equal(typedChars(2, still), 0);
    // the caret stands from 0.2 s before the first key to 0.3 s after the last
    const caret = pure('caretAt');
    assert.equal(caret(1.1, typed), false);
    assert.equal(caret(1.2, typed), true);
    assert.equal(caret(sched.end + 0.2, typed), true);
    assert.equal(caret(sched.end + 0.3, typed), false);
    assert.equal(caret(2, still), false);
});

test('the camera is the scan’s own: one of pure, at rest at both ends, never below the resting zoom', () => {
    assert.equal(scan.camera, pure('scanCamera'));
    const rest = { cx: 960, cy: 540, z: 1 };
    for (const data of [still, typed]) {
        assert.deepEqual(scan.camera(0, data, C), rest);
        // the scene hands over to an app beat, whose camera starts at rest: the scan ends there
        assert.deepEqual(scan.camera(2.1 + 2.8 + data.shift, data, C), rest);
        assert.deepEqual(scan.camera(30, data, C), rest);
        let moved = false;
        for (let t = 0; t <= 12; t += 0.05) {
            const cam = scan.camera(t, data, C);
            assert.ok(cam.z >= 1 && Number.isFinite(cam.cx) && Number.isFinite(cam.cy), `at ${t}`);
            if (cam.cx !== 960) moved = true;
        }
        assert.ok(moved, 'it leans after the card while it flies');
    }
});

// ---------- the film's code card

test('the editor card wears the film’s code-card colours', () => {
    const html = code({ id: 'c', dur: 6, file: 'a.ts', src: ['@Showcase({', '})'], typedLine: 0, t0: 1, cap: 'x' }, ctx).html;
    const css = (re) => re.exec(html)?.[1];
    const k = C.COLORS;
    assert.equal(css(/\.k-code\{[^}]*color:(#\w+)\}/), k.text);
    assert.equal(css(/\.k-s\{color:(#\w+)\}/), k.string);
    assert.equal(css(/\.k-k\{color:(#\w+)\}/), k.key);
    assert.equal(css(/\.k-d\{color:(#\w+)\}/), k.decorator);
    // the card's own ground is the code card's: rgb(13 19 42)
    assert.match(html, /\.k-card\{[^}]*background:rgb\(13 19 42\)/);
    assert.equal(k.card, '#0d132a');
});

test('the editor colours a line as the code cards do', () => {
    const tokens = pure('tokens');
    const asClass = { [C.COLORS.text]: '', [C.COLORS.string]: 'k-s', [C.COLORS.key]: 'k-k', [C.COLORS.decorator]: 'k-d' };
    // [text, class][] with neighbours of one class merged: what both sides agree on
    const merge = (parts) =>
        parts
            .filter(([text]) => text)
            .reduce((out, [text, cls]) => (out.at(-1)?.[1] === cls ? [...out.slice(0, -1), [out.at(-1)[0] + text, cls]] : [...out, [text, cls]]), []);
    const viaHl = (line) => {
        const html = hl(line);
        const text = (h) => h.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        const parts = [];
        let at = 0;
        for (const m of html.matchAll(/<span class="(k-[sdk])">([^<]*)<\/span>/g)) {
            parts.push([text(html.slice(at, m.index)), ''], [text(m[2]), m[1]]);
            at = m.index + m[0].length;
        }
        parts.push([text(html.slice(at)), '']);
        return merge(parts);
    };
    for (const line of [...SRC, "    title: 'Button: a'", '@Component({', "        { name: 'Focus visible', pseudo: { 'focus-visible': '.btn' } }"]) {
        const parts = tokens(line, C);
        assert.equal(parts.map(([text]) => text).join(''), line, 'nothing lost');
        assert.deepEqual(merge(parts.map(([text, color]) => [text, asClass[color]])), viaHl(line), line);
    }
});

// a 2D context that records what is drawn: the texts, in order, and the font it measures with
function recorder() {
    const calls = [];
    const g = new Proxy(
        {},
        {
            get: (_, name) => (name === 'measureText' ? () => ({ width: 12.6 }) : (...args) => calls.push([name, ...args])),
            set: (_, name, value) => (calls.push(['set', name, value]), true)
        }
    );
    return { g, calls, texts: () => calls.filter(([n]) => n === 'fillText').map(([, text]) => text) };
}

test('the editor types only the typed block, key by key, and shows the rest from the start', () => {
    const paint = pure('paintEditor');
    const sched = typing(SRC, 16, 1.4, 3);
    const draw = (data, count, caret = false) => {
        const r = recorder();
        paint(r.g, data, C, count, caret);
        return r;
    };
    // what each line of the card shows (the tab's name and the line numbers, at x 64, apart)
    const rowsOf = (r) => {
        const rows = SRC.map(() => '');
        for (const [name, text, x, y] of r.calls) {
            const i = Math.round((y - C.Y0 - C.LH / 2) / C.LH);
            if (name === 'fillText' && x !== 64 && i >= 0 && i < rows.length) rows[i] += text;
        }
        return rows;
    };
    // typed lines show their indentation and the keys that have landed; the others stand from the start
    const expected = (n) =>
        SRC.map((line, i) => {
            if (i >= 16) return line;
            const indent = line.length - line.trimStart().length;
            const keys = Math.min(Math.max(n - sched.starts[i], 0), sched.typed[i].length);
            return keys ? line.slice(0, indent + keys) : '';
        });
    for (const n of [0, 1, 20, sched.starts[1], sched.starts[1] + 7, sched.starts[4] + 3, sched.starts[15] + 1, sched.N])
        assert.deepEqual(rowsOf(draw(typed, n)), expected(n), `after ${n} keys`);
    const bare = draw(typed, 0);
    const texts = bare.texts();
    assert.ok(texts.includes('button.component.ts'), 'the tab');
    assert.ok(texts.includes('1') && texts.includes('24'), 'the line numbers stand from the start');
    // the marked block is drawn behind the text, before it is typed too
    const band = bare.calls.find((call) => call[0] === 'roundRect' && call[5] === 10);
    assert.ok(band);
    // the draft's field is 980 px wide, from 16 px left of the text, for the draft's block (its widest line needs 943)
    assert.equal(band[3], 980);
    assert.equal(band[1], C.X - 16);
    // a wider line widens it
    const wide = recorder();
    paint(wide.g, { ...typed, src: typed.src.map((l, i) => (i === 5 ? 'x'.repeat(100) : l)) }, C, 0, false);
    assert.equal(wide.calls.find((call) => call[0] === 'roundRect' && call[5] === 10)[3], 100 * 12.6 + 48);
    // a card that does not type shows every line whatever the count
    assert.deepEqual(rowsOf(draw(still, 0)), SRC);
    // the caret is a bar after the last key while there is one, and none without
    const bars = (caret) => draw(typed, sched.starts[1] + 7, caret).calls.filter((call) => call[0] === 'fillRect' && call[3] === 2).length;
    assert.equal(bars(false), 0);
    assert.equal(bars(true), 1);
});

// ---------- the page: the pattern's source alone, with the page's three.js replaced by a recording one

// A page for `scan.scene`, run from the pattern's source in a context of its own (so it needs nothing from its file). three.js is
// the real one but for the renderer (no GPU here) and the texture loader (no image); `document` makes the editor's canvas.
async function stand(data) {
    const renders = [];
    const loaded = [];
    const options = [];
    class Renderer {
        constructor(o) {
            options.push(o);
            this.capabilities = { getMaxAnisotropy: () => 4 };
        }
        setSize() {}
        setPixelRatio() {}
        setClearColor(color, alpha) {
            options.push({ clear: [color, alpha] });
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
    const editor = recorder();
    const document = { createElement: () => ({ getContext: () => editor.g }), fonts: { load: async () => [{}] } };
    const context = createContext({ document, THREE: { ...THREE, WebGLRenderer: Renderer, TextureLoader: Loader } });
    runInContext(heroSource(scan), context);
    const built = await runInContext('SCENE', context)(context.THREE, {}, data, runInContext('CONSTS', context));
    // the card's plane: the mesh that carries the editor's texture
    const plane = () => renders.at(-1).scene.children[0].children.find((m) => m.material.uniforms.uCode);
    return { scene: built, renders, loaded, options, editor, plane, texture: () => plane().material.uniforms.uCode.value };
}

test('the scene draws the landed card on the window, from the pattern source alone', async () => {
    const page = await stand(still);
    assert.deepEqual(page.loaded, ['assets/hero/scan/button.png']);
    page.scene.draw(8.2);
    const { scene, camera } = page.renders.at(-1);
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const plane = page.plane();
    for (const [x, y, wantX, wantY] of [
        [-C.W / 2, C.H / 2, 240, 90],
        [C.W / 2, -C.H / 2, 1680, 990]
    ]) {
        const v = plane.localToWorld(new THREE.Vector3(x, y, 0)).project(camera);
        near((v.x + 1) * 960, wantX, 0.5);
        near((1 - v.y) * 540, wantY, 0.5);
    }
    // it draws on the page's transparent canvas: the film's ground is the only ground
    assert.equal(page.options[0].alpha, true);
    assert.deepEqual(page.options[1].clear, [0x000000, 0]);
    // the shadow lies in the card's plane by then, which is what the app window's own shadow does
    const shadow = scene.children[0].children[0];
    near(shadow.position.z, 0);
    assert.equal(plane.material.uniforms.uLand.value, 1);
    assert.equal(plane.material.uniforms.uGlow.value, 0);
    assert.equal(plane.material.uniforms.uOpacity.value, 1);
});

test('the view is placed by the camera the ground gets', async () => {
    const page = await stand(typed);
    const placement = pure('placement');
    for (const t of [0.3, 2.5, 5, 7, 9.5]) {
        page.scene.draw(t);
        const { camera, scene } = page.renders.at(-1);
        const place = placement(t, typed, C);
        assert.deepEqual([camera.position.x, camera.position.y, camera.position.z], [place.view.x, place.view.y, place.view.z], `at ${t}`);
        const card = scene.children[0];
        assert.deepEqual([card.position.x, card.position.y, card.position.z], [place.card.x, place.card.y, place.card.z], `at ${t}`);
        // the picture is the draft's whatever the camera does: the card lies where the camera is not
        const cam = scan.camera(t, typed, C);
        near(camera.position.x, cam.cx - 960);
        near(camera.position.y, 540 - cam.cy);
    }
});

test('the editor texture is painted again only when a key lands or the caret flips', async () => {
    const page = await stand(typed);
    const sched = typing(SRC, 16, 1.4, 3);
    const versions = (t) => (page.scene.draw(t), page.texture().version);
    const v0 = versions(0.5);
    // before the first key: the same picture however often it is asked for
    assert.equal(versions(0.6), v0);
    assert.equal(versions(0.5), v0);
    // the caret comes up 0.2 s before the first key: one paint
    const v1 = versions(1.25);
    assert.equal(v1, v0 + 1);
    assert.equal(versions(1.3), v1);
    // a key every 1/cps: inside one interval nothing is painted, at the next key it is, once
    const k = 40;
    const mid = (sched.tAt(k) + sched.tAt(k + 1)) / 2;
    const v2 = versions(sched.tAt(k) + 1e-4);
    assert.equal(versions(mid), v2);
    assert.equal(versions(sched.tAt(k + 1) - 1e-4), v2);
    assert.equal(versions(sched.tAt(k + 1) + 1e-4), v2 + 1);
    // the sheet and the landing (a long way past the typing) paint nothing
    const v3 = versions(sched.end + 5);
    assert.equal(versions(sched.end + 6), v3);
    assert.equal(versions(10), v3);
    // a card that does not type paints once, for the whole scene
    const flat = await stand(still);
    const first = (flat.scene.draw(0), flat.texture().version);
    for (const t of [0.5, 2, 4, 8.2]) {
        flat.scene.draw(t);
        assert.equal(flat.texture().version, first, `at ${t}`);
    }
});

// The glyphs a recorded 2D context drew, each with the font it was drawn in: a Set of 'font glyph'.
function drawn(calls) {
    const seen = new Set();
    let font = '';
    for (const call of calls) {
        if (call[0] === 'set' && call[1] === 'font') font = call[2];
        if (call[0] === 'fillText') for (const glyph of call[1]) seen.add(`${font} ${glyph}`);
    }
    return seen;
}

// The bench's one slow frame: a glyph that the code font lacks (the ★ of an icon input) is looked up in a fallback font the first
// time it is drawn, which took 16 to 30 ms of the frame that types it (the tour's scan, key 371 of 586). Drawn while the scene is
// built, the lookup is done before the first frame.
test('every glyph the card will ever show is drawn while the scene is built', async () => {
    const icon = "        { name: 'Icon Only', inputs: { icon: '★' } },";
    const star = scan.data({ ...TYPED, file: 'knöpfe.ts', src: SRC.map((l, i) => (i === 7 ? icon : l)) }, ctx);
    const page = await stand(star);
    const built = drawn(page.editor.calls);
    assert.ok(
        [...built].some((pair) => pair.endsWith(' ★')),
        'the ★ of the typed block'
    );
    assert.ok(
        [...built].some((pair) => pair.endsWith(' ö')),
        'the tab’s name, which has its own font size'
    );
    // paint the card once for every key, with the caret and without, and once after the last one
    page.editor.calls.length = 0;
    for (let k = 0; k <= star.type.N; k++) page.scene.draw(star.type.t0 + k / star.type.cps + 1e-4);
    page.scene.draw(star.type.t0 + star.type.N / star.type.cps + 1);
    const later = drawn(page.editor.calls);
    assert.ok(later.size > 20);
    for (const pair of later) assert.ok(built.has(pair), `${pair} is drawn for the first time in a frame, not while the scene is built`);
    // a card that does not type has all its glyphs to meet on its first frame
    const flat = await stand(scan.data({ ...SPEC, src: SRC.map((l, i) => (i === 7 ? icon : l)) }, ctx));
    assert.ok([...drawn(flat.editor.calls)].some((pair) => pair.endsWith(' ★')));
});

// ---------- sound and the way in

test('a scan that types sounds its typing as tourCode does, and one that does not is silent', () => {
    const typingOf = (sfx) => sfx.filter((s) => s[0] === 'typing');
    const cut = { in: 'cut', out: 'none' };
    const pan = { in: 'pan', out: 'none' };
    // the same block, in a tour card: the same sounds, to the length rule
    const block = { id: 'scan', dur: 12, file: TYPED.file, src: SRC, typed: TYPED.typed, t0: TYPED.t0, seconds: TYPED.seconds, cap: TYPED.cap };
    for (const edges of [cut, pan]) {
        const mine = typingOf(heroComposition(scan, { ...TYPED, dur: 12, edges }, ctx).sfx);
        const tour = typingOf(tourCode({ ...block, edges }).sfx);
        assert.ok(mine.length > 1);
        assert.deepEqual(mine, tour, JSON.stringify(edges));
    }
    // the first chunk at t0 (after the pan's 1.05 s when it is entered by one), the last as long as what is left of the typing
    const [first, ...rest] = typingOf(heroComposition(scan, { ...TYPED, dur: 12, edges: cut }, ctx).sfx);
    assert.deepEqual(first, ['typing', 1.4, 0.32, 1.5]);
    assert.equal(typingOf(heroComposition(scan, { ...TYPED, dur: 12, edges: pan }, ctx).sfx)[0][1], 1.4 + PAN.dur);
    const end = typing(SRC, 16, 1.4, 3).end;
    const last = rest.at(-1);
    near(last[1] + last[3], end);
    // the hook gives them in the scene's own time; no typing, no sound
    assert.equal(scan.sfx(SPEC, C).length, 0);
    assert.deepEqual(heroComposition(scan, { ...SPEC, edges: cut }, ctx).sfx, []);
    assert.equal(scan.sfx(TYPED, C)[0].name, 'typing');
});

test('entered by a pan, the card is there from the first frame; otherwise it fades in as the draft has it', () => {
    const opacity = pure('opacityAt');
    const panned = scan.data({ ...SPEC, edges: { in: 'pan', out: 'none' } }, ctx);
    for (const t of [0, 0.02, 0.3, 1, 5]) assert.equal(opacity(t, panned, C), 1, `a pan brings the card in, at ${t}`);
    for (const edges of [undefined, { in: 'none', out: 'none' }, { in: 'cut', out: 'pan' }, { in: 'handover', out: 'none' }]) {
        const data = scan.data({ ...SPEC, edges }, ctx);
        // the draft: from nothing at 0.05 s, in 0.5 s
        assert.equal(opacity(0, data, C), 0, JSON.stringify(edges));
        assert.equal(opacity(0.05, data, C), 0);
        near(opacity(0.3, data, C), 0.5);
        near(opacity(0.55, data, C), 1);
    }
    assert.equal(opacity(0, still, C), 0);
});

test('the scene draws the card at that opacity', async () => {
    const panned = await stand(scan.data({ ...SPEC, edges: { in: 'pan', out: 'none' } }, ctx));
    panned.scene.draw(0);
    assert.equal(panned.plane().material.uniforms.uOpacity.value, 1);
    // the shadow comes with it
    assert.equal(panned.renders.at(-1).scene.children[0].children[0].material.uniforms.uOpacity.value, 1);
    const cut = await stand(still);
    cut.scene.draw(0);
    assert.equal(cut.plane().material.uniforms.uOpacity.value, 0);
});

// ---------- in a film

test('a scan scene is a hero scene: its source, its camera and no ground of its own', () => {
    const { html, camera } = heroComposition(scan, { ...SPEC, edges: { in: 'cut', out: 'none' } }, ctx);
    for (const fn of scan.pure) assert.ok(html.includes(String(fn)), fn.name);
    assert.ok(html.includes(String(scan.scene)));
    assert.doesNotMatch(html, /Math\.random\(/);
    assert.doesNotMatch(html, /requestAnimationFrame/);
    assert.doesNotMatch(html, /https?:\/\//);
    assert.doesNotMatch(html, /class="ground"/);
    // the build hands the ground the scene's camera at the scene's own time
    assert.deepEqual(camera(2), scan.camera(2, still, C));
    assert.ok(camera(2).cx < 960);
    assert.deepEqual(camera(8.2), { cx: 960, cy: 540, z: 1 });
});
