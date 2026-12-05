import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { GLOWS, glowTransform } from '../lib/ground.mjs';
import { SYMBOL } from '../lib/look.mjs';
import { LOGO } from '../lib/paths.mjs';
import { heroSource } from '../lib/hero/runtime.mjs';
import { serve, sketchPage, sketchScenes, writeSketch } from '../sketch.mjs';
import { dummy } from './fixtures/dummy-pattern.mjs';

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

// A pattern that only records: its scene leaves what it was given and every draw(t) on the canvas, and a draw costs 3 ms of the
// fake clock.
async function probeScene(THREE, canvas, data, consts) {
    canvas.seen = { data, consts };
    return {
        draw(t) {
            canvas.drawn.push(t);
            canvas.cost(3);
        }
    };
}
const probe = { name: 'probe', consts: { X: 1 }, pure: [], scene: probeScene, shots: () => [], data: (spec) => ({ id: spec.id }) };

// a film: the title, two hero scenes (the second one is panned to: it stands 1.05 s after its start) and the end card
const film = {
    id: 'smoke',
    scenes: () => [
        { id: 'title', kind: 'title', dur: 5.6 },
        { id: 'one', kind: 'probe', dur: 4, cap: 'One. **Square.**' },
        { id: 'two', kind: 'probe', dur: 5, cap: 'Two.' },
        { id: 'end', kind: 'end', dur: 5.5 }
    ]
};
// the dummy pattern's film: a square over the ground, without or with a shot that has to be lifted
const hero = (shots) => ({ id: 'smoke', scenes: () => [{ id: 'hero', kind: 'dummy', dur: 7, cap: 'A square. **Over the ground.**', shots, moves: true }] });
const FLIGHT = hero([]);
const SHOTS = hero(['video/dot']);
const liftDir = (build) => join('/nowhere', build);

const scenesOf = (f = film, only = [], patterns = { probe }) => sketchScenes({ film: f, only, liftDir, patterns });
// what came out of the page's module (another realm) as plain test data
const plain = (v) => JSON.parse(JSON.stringify(v));
const moduleOf = (html) => html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1] ?? '';

// the page's module in a browser of fakes: elements by id, a clock that only the test advances, and the callbacks that
// requestAnimationFrame was given. The element `canvas.getContext('webgl2')` stands for a GL context that costs 1 ms to sync.
function browser(html, { search = '' } = {}) {
    const els = new Map();
    const frames = [];
    const logs = [];
    const win = { listeners: {}, addEventListener: (type, fn) => (win.listeners[type] = fn) };
    let clock = 0;
    const el = (id) => {
        if (!els.has(id)) {
            const e = {
                id,
                style: {
                    setProperty(k, v) {
                        this[k] = v;
                    }
                },
                textContent: '',
                clientWidth: 960,
                attrs: {},
                drawn: [],
                listeners: {},
                addEventListener: (type, fn) => (e.listeners[type] = fn),
                setAttribute: (k, v) => (e.attrs[k] = v),
                cost: (ms) => (clock += ms),
                getContext: (type) => (type === 'webgl2' ? { RGBA: 1, UNSIGNED_BYTE: 2, readPixels: () => (e.drawn.push('sync'), (clock += 1)) } : null)
            };
            els.set(id, e);
        }
        return els.get(id);
    };
    const context = createContext({
        document: { getElementById: el },
        window: win,
        location: { search },
        performance: { now: () => clock },
        requestAnimationFrame: (fn) => frames.push(fn),
        URLSearchParams,
        console: { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(`error: ${a.join(' ')}`) },
        THREE: {}
    });
    runInContext(moduleOf(html).replace(/^import .*$/m, 'const THREE = globalThis.THREE;'), context);
    return {
        el,
        win,
        logs,
        // the next frame, `ms` after the clock stood
        step: (ms) => ((clock += ms), frames.shift()(clock)),
        pending: () => frames.length,
        settled: () => new Promise((resolve) => setImmediate(resolve)),
        window: () => context.window
    };
}

test("a sketch runs the film's own scene code", () => {
    const html = sketchPage(FLIGHT, scenesOf(FLIGHT, [], { dummy }));
    // the very text the film's composition carries (heroSource), so what the sketch shows is what the film renders
    assert.ok(html.includes(heroSource(dummy)));
    assert.ok(html.includes(String(dummy.scene)));
    for (const fn of dummy.pure) assert.ok(html.includes(String(fn)), fn.name);
    assert.match(html, /from '\.\/assets\/three\.module\.js'/);
    assert.match(html, />Neu starten</);
    assert.match(html, />Zeitlupe</);
    // one clock, and it only calls draw(t)
    assert.equal(html.match(/requestAnimationFrame/g).length, 1);
    assert.doesNotMatch(html, /Math\.random\(|setInterval|setTimeout|hf-seek/);
    assert.doesNotMatch(html, /https?:\/\//);
});

test('a card per hero scene, each with its own canvas, ground and buttons', () => {
    const html = sketchPage(film, scenesOf());
    for (const id of ['one', 'two']) {
        assert.match(html, new RegExp(`<canvas id="${id}-gl" width="1920" height="1080"`));
        for (const part of ['view', 'time', 'restart', 'slow']) assert.match(html, new RegExp(`id="${id}-${part}"`));
        for (let i = 0; i < GLOWS.length; i++) assert.match(html, new RegExp(`class="glow" id="${id}-glow${i}"`));
    }
    assert.doesNotMatch(html, /id="(title|end)-gl"/);
    // a pattern used twice is on the page once
    assert.equal(html.split('async function probeScene').length - 1, 1);
});

test('the scenes of a film: its heroes, each over its own time and with its own data', () => {
    const [one, two] = scenesOf();
    assert.deepEqual([one.id, two.id], ['one', 'two']);
    // title -> one is a cut, one -> two a pan, which the scene stands out after 1.05 s
    assert.equal(one.own, 4);
    assert.equal(two.own, 3.95);
    assert.deepEqual(one.data, { id: 'one' });
    assert.equal(one.cap, 'One. **Square.**');
});

test('naming a scene sketches only that one; an unknown or no hero scene is refused', () => {
    assert.deepEqual(
        scenesOf(film, ['two']).map((s) => s.id),
        ['two']
    );
    assert.throws(() => scenesOf(film, ['two', 'nine']), /no hero scene 'nine'.*one, two/);
    assert.throws(() => scenesOf({ id: 'plain', scenes: () => [{ id: 'title', kind: 'title', dur: 5 }] }), /film 'plain' has no hero scene/);
});

test("a missing shot stops the sketch with the build's message", () => {
    assert.throws(() => scenesOf(SHOTS, [], { dummy }), /^Error: scene 'hero': no shot 'video\/dot' \(lift it with a "shot" step\)$/);
});

test('a pattern\u2019s data may only ask for the shots it named, as in the build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sketch-'));
    mkdirSync(join(dir, 'lift/video'), { recursive: true });
    for (const name of ['dot', 'ring']) writeFileSync(join(dir, `lift/video/shot-${name}.png`), 'PNG');
    const liftDir = (build) => join(dir, 'lift', build);
    const asking = (ref) => ({ ...dummy, data: (spec, ctx) => ({ ...dummy.data(spec, ctx), asked: ctx.shot(ref).url }) });
    // `ring` is lifted, but the scene's pattern did not name it: the sketch folder would not have it, as the project would not
    assert.throws(
        () => sketchScenes({ film: hero(['video/dot']), liftDir, patterns: { dummy: asking('video/ring') } }),
        /^Error: scene 'hero': .*shot 'video\/ring'.*did not name.*names 'video\/dot'/
    );
    assert.equal(sketchScenes({ film: hero(['video/dot']), liftDir, patterns: { dummy: asking('video/dot') } })[0].data.asked, 'assets/hero/hero/dot.png');
});

test('the clock plays each card over its own time and loops it', async () => {
    const page = browser(sketchPage(film, scenesOf()));
    await page.settled();
    assert.equal(page.window().__ready, true);
    // the first picture is own time 0; the stage is fitted to the card (960 of 1920 px)
    assert.deepEqual(page.el('one-gl').drawn, [0]);
    // the scene is built as the film builds it: the pattern's consts and the scene's data
    assert.deepEqual(plain(page.el('one-gl').seen), { data: { id: 'one' }, consts: { X: 1 } });
    assert.equal(page.el('one-view').style['--k'], '0.5');
    for (let i = 0; i < 16; i++) page.step(250);
    // 4 s on: card one (4 s) is back at 0, card two (3.95 s) is 0.05 s into its second round
    const one = page.el('one-gl').drawn;
    assert.deepEqual(one.slice(0, 5), [0, 0.25, 0.5, 0.75, 1]);
    assert.equal(one[16], 0);
    near(page.el('two-gl').drawn[16], 0.05);
    assert.equal(page.el('one-time').textContent, '0.00 / 4.00 s');
    // one clock: one callback waits for the next frame, however many cards there are
    assert.equal(page.pending(), 1);
});

test('"Neu starten" puts its card back to 0, "Zeitlupe" slows it to 0.35', async () => {
    const page = browser(sketchPage(film, scenesOf()));
    await page.settled();
    for (let i = 0; i < 6; i++) page.step(250);
    page.el('one-restart').listeners.click();
    page.step(250);
    const one = page.el('one-gl').drawn;
    assert.equal(one.at(-1), 0);
    // the other card runs on
    near(page.el('two-gl').drawn.at(-1), 1.75);
    // slow: 250 ms of the clock are 0.0875 s of the card, and the button says so
    page.el('one-slow').listeners.click();
    assert.equal(page.el('one-slow').attrs['aria-pressed'], 'true');
    page.step(250);
    near(page.el('one-gl').drawn.at(-1), 0.0875);
    near(page.el('two-gl').drawn.at(-1), 2);
    page.el('one-slow').listeners.click();
    assert.equal(page.el('one-slow').attrs['aria-pressed'], 'false');
    page.step(250);
    near(page.el('one-gl').drawn.at(-1), 0.3375);
});

test('a throttled tab does not jump a card ahead: a frame is at most 0.25 s of time', async () => {
    const page = browser(sketchPage(film, scenesOf()));
    await page.settled();
    page.step(60000);
    near(page.el('one-gl').drawn.at(-1), 0.25);
});

test('a frame that arrives stamped before the first one does not run a card backwards', async () => {
    // requestAnimationFrame stamps a frame with its start, which can lie before the performance.now() that the first draw was
    // taken at: the card stands still for that frame, it never draws a time below 0. (The two first draws cost 6 ms of the fake
    // clock, so a step of -10 ms is a frame stamped 4 ms before the first.)
    const page = browser(sketchPage(film, scenesOf()));
    await page.settled();
    page.step(-10);
    page.step(250);
    for (const id of ['one-gl', 'two-gl'])
        assert.ok(
            page.el(id).drawn.every((t) => t >= 0),
            `${id}: ${page.el(id).drawn}`
        );
    assert.deepEqual(page.el('one-gl').drawn.slice(0, 2), [0, 0]);
    assert.equal(page.el('one-time').textContent, '0.25 / 4.00 s');
});

test('the ground lies under each card with a camera at rest, on the same clock', async () => {
    const page = browser(sketchPage(film, scenesOf()));
    await page.settled();
    const STILL = { x: 0, y: 0, z: 1, pan: 0 };
    const clouds = (id) => GLOWS.map((_, i) => page.el(`${id}-glow${i}`).style.transform);
    assert.deepEqual(
        clouds('one'),
        GLOWS.map((g) => glowTransform(g, STILL, 0))
    );
    page.step(250);
    page.step(250);
    assert.deepEqual(
        clouds('one'),
        GLOWS.map((g) => glowTransform(g, STILL, 0.5))
    );
    // the ground keeps its own time: "Neu starten" does not make the clouds jump, "Zeitlupe" slows them with the card
    page.el('one-restart').listeners.click();
    page.el('one-slow').listeners.click();
    page.step(250);
    assert.deepEqual(
        clouds('one'),
        GLOWS.map((g) => glowTransform(g, STILL, 0.5 + 0.0875))
    );
    // a pattern with a moving camera would not change that: the camera is the scene's own, the ground rests
    assert.notEqual(clouds('one')[0], glowTransform(GLOWS[0], { x: 40, y: 0, z: 1.1, pan: 0 }, 0.5875));
});

test('?bench measures 120 draws per card with a GPU sync after each, and stops the clock', async () => {
    const page = browser(sketchPage(film, scenesOf()), { search: '?bench' });
    await page.settled();
    // the warm-up draws and the 120 measured ones all happen on the clock's frames
    while (page.pending()) page.step(16);
    const drawn = page.el('one-gl').drawn;
    // every draw is followed by its sync (a 1 pixel readPixels on the card canvas's context)
    drawn.forEach((x, i) => assert.equal(i % 2 === 1, x === 'sync', `entry ${i}`));
    assert.ok(drawn.filter((x) => x === 'sync').length >= 120);
    // a draw costs 3 ms, its sync 1 ms: 4 ms a frame
    const bench = plain(page.window().__bench);
    assert.deepEqual(
        bench.map((b) => [b.id, b.frames, b.avg, b.max]),
        [
            ['one', 120, 4, 4],
            ['two', 120, 4, 4]
        ]
    );
    // the measured frames sweep the scene's whole time, from 0 to its end
    const times = drawn.filter((x) => x !== 'sync').slice(-120);
    assert.equal(times[0], 0);
    assert.equal(times.at(-1), 4);
    assert.equal(page.el('one-time').textContent, '4.00 ms per frame (max 4.00, 120 frames)');
    assert.ok(page.logs.some((l) => l.startsWith('bench ') && JSON.parse(l.slice(6))[0].id === 'one'));
});

test('without ?bench nothing is measured', async () => {
    const page = browser(sketchPage(film, scenesOf()));
    await page.settled();
    for (let i = 0; i < 5; i++) page.step(16);
    assert.equal(page.window().__bench, undefined);
    assert.equal(page.logs.length, 0);
});

test('the sketch folder: page, three.js, fonts and the shots, in the layout of a project', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sketch-'));
    mkdirSync(join(dir, 'lift/video'), { recursive: true });
    writeFileSync(join(dir, 'lift/video/shot-dot.png'), 'PNG');
    const out = join(dir, 'sketch');
    const lift = (build) => join(dir, 'lift', build);
    const { files, scenes } = writeSketch({ film: SHOTS, out, liftDir: lift, patterns: { dummy } });
    assert.deepEqual(
        scenes.map((s) => s.id),
        ['hero']
    );
    for (const f of [
        'index.html',
        'assets/three.module.js',
        'assets/three.core.js',
        'assets/fonts/inter-var.woff2',
        'assets/fonts/jbmono-var.woff2',
        'assets/img/symbol.png',
        'assets/hero/hero/dot.png'
    ])
        assert.ok(existsSync(join(out, f)), f);
    assert.equal(files.length, 7);
    // the ng-prism mark is where a film's project has it, the same file the build writes: a pattern may name it as an asset
    assert.deepEqual(readFileSync(join(out, SYMBOL)), readFileSync(LOGO));
    assert.equal(SYMBOL, 'assets/img/symbol.png');
    assert.equal(readFileSync(join(out, 'assets/hero/hero/dot.png'), 'utf8'), 'PNG');
    // the shot is where the scene's data say it is: next to the page
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    assert.ok(html.includes('"shots":["assets/hero/hero/dot.png"]'));
    assert.equal(html, sketchPage(SHOTS, scenes));
});

test('a missing shot writes nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sketch-'));
    const out = join(dir, 'sketch');
    assert.throws(() => writeSketch({ film: SHOTS, out, liftDir: (build) => join(dir, 'lift', build), patterns: { dummy } }), /scene 'hero': no shot 'video\/dot'/);
    assert.equal(existsSync(out), false);
});

test('the server hands out the folder, nothing outside it, and refuses a port that is taken', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sketch-'));
    mkdirSync(join(dir, 'site/assets'), { recursive: true });
    writeFileSync(join(dir, 'site/index.html'), '<p>page</p>');
    writeFileSync(join(dir, 'site/assets/three.module.js'), 'export {}');
    writeFileSync(join(dir, 'secret.txt'), 'secret');
    const { server, url } = await serve(join(dir, 'site'), 0);
    try {
        const page = await fetch(url);
        assert.equal(await page.text(), '<p>page</p>');
        assert.match(page.headers.get('content-type'), /text\/html/);
        // an ES module needs a JavaScript type
        assert.match((await fetch(`${url}assets/three.module.js`)).headers.get('content-type'), /text\/javascript/);
        assert.equal((await fetch(`${url}nothing.png`)).status, 404);
        assert.equal((await fetch(`${url}..%2fsecret.txt`)).status, 403);
        // a NUL in the path is no file name: it is a bad request, and the server stays up (readFile throws on it, in the handler)
        for (const bad of ['%00', 'assets/%00.js', 'index.html%00.png']) assert.equal((await fetch(`${url}${bad}`)).status, 400, bad);
        assert.equal(await (await fetch(url)).text(), '<p>page</p>');
        const port = server.address().port;
        await assert.rejects(serve(join(dir, 'site'), port), new RegExp(`port ${port} is in use`));
        assert.equal(server.address().address, '127.0.0.1');
    } finally {
        server.close();
    }
});
