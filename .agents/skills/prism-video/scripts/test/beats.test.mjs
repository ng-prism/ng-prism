import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, code, sceneCtx, tourCode } from '../lib/beats.mjs';
import { end } from '../lib/cards.mjs';
import { kinetic, slash, split } from '../lib/interstitials.mjs';
import { esc } from '../lib/look.mjs';

const ctx = { state: (ref, wid) => `<div class="ngv"><span id="${wid}-x">${ref}</span></div>` };
const hasSfx = (sfx, want) => sfx.some((s) => s[0] === want[0] && s[1] === want[1] && s[2] === want[2]);

test('app shows each state once', () => {
    const { html } = app({ id: 'a', dur: 6, wins: [['video/btn'], ['video/btn-ghost']], cap: 'One. **Two.**', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }] }, ctx);
    const wins = [...html.matchAll(/<div id="a-w(\d)" class="win"[^>]*>/g)];
    assert.equal(wins.length, 2);
    assert.doesNotMatch(wins[0][0], /opacity:0/);
    assert.match(wins[1][0], /opacity:0/);
    assert.ok(html.includes('video/btn-ghost'));
});

test('app applies a state transform', () => {
    const { html } = app({ id: 'a', dur: 6, wins: [['video/btn', (h) => h.replace('video/btn', 'changed')]], cap: 'x', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }] }, ctx);
    assert.ok(html.includes('changed'));
});

test('clicks bring a ring and a sound', () => {
    const { html, sfx } = app(
        {
            id: 'a',
            dur: 6,
            wins: [['video/btn']],
            cap: 'x',
            cam: [{ t: 0, cx: 960, cy: 540, z: 1 }],
            cur: [
                { t: 0, x: 100, y: 100 },
                { t: 1, x: 200, y: 200 }
            ],
            vis: [0.9, 1.2],
            clicks: [
                { t: 1.4, x: 200, y: 200 },
                { t: 3, x: 300, y: 300 }
            ]
        },
        ctx
    );
    assert.equal([...html.matchAll(/class="rip"/g)].length, 2);
    assert.ok(hasSfx(sfx, ['click', 1.38, 0.6]));
    assert.ok(hasSfx(sfx, ['click', 2.98, 0.6]));
});

// the tweens a scene lays on one element, in script order
const tweens = (html, sel) =>
    html
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith(`tl.fromTo("${sel}",`));
// a pan in ends on its last segment at rest
const LANDS = /"x":0,"z":0,"rotationY":0,"duration":0\.0875,"ease":"none"\}\]/;
const beat = (edges) => app({ id: 'a', dur: 6, wins: [['video/btn']], cap: 'x', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }], edges }, ctx);

test('pans in and out with the film', () => {
    const { html, sfx } = beat({ in: 'pan', out: 'pan' });
    const enter = tweens(html, '#a-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), /"x":-1800/);
    assert.doesNotMatch(html, /blur\(18px\)/);
    // the pan out starts 1.05 s before the end, with the one whoosh of the pan; the pan in adds none
    assert.ok(hasSfx(sfx, ['whoosh', 4.95, 0.4]));
    assert.equal(sfx.filter((s) => s[0].startsWith('whoosh')).length, 1);
    // the caption is gone 0.2 s before the pan out begins
    assert.match(html, /tl\.fromTo\("#a-cap", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 4\.75\);/);
    assert.match(html, /tl\.fromTo\("#a-scrim", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 4\.75\);/);
});

test('a handover or a cut lays no pan', () => {
    for (const edges of [{ in: 'handover', out: 'cut' }, { in: 'none', out: 'none' }, undefined]) {
        const { html, sfx } = beat(edges);
        assert.deepEqual(tweens(html, '#a-enter'), [], JSON.stringify(edges));
        assert.equal(sfx.filter((s) => s[0].startsWith('whoosh')).length, 0);
    }
});

test('a pan in alone arrives from the right and leaves nothing behind', () => {
    const { html, sfx } = beat({ in: 'pan', out: 'cut' });
    const enter = tweens(html, '#a-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), LANDS);
    assert.equal(sfx.length, 0);
    assert.doesNotMatch(html, /#a-cap", \{"opacity":1\}/);
});

test('interstitials travel too', () => {
    const { html } = kinetic({ id: 's3', dur: 3, text: 'Fast. **Really fast.**', edges: { in: 'pan', out: 'none' } });
    assert.match(html, /"x":1800/);
    assert.match(html, /"y":7/);
    assert.doesNotMatch(html, /blur\(18px\)/);
});

test('code types its line at 34 cps', () => {
    const src = ['@Showcase({', "    title: 'Field',", 'template: \'<input uiInput placeholder="x" />\'', '})'];
    const line = "    inputs: { label: 'E-Mail' } },";
    const { html } = code(
        {
            id: 'c',
            dur: 7,
            file: 'field.component.ts',
            src: [...src, line],
            typedLine: 4,
            t0: 1.4,
            cap: 'Compose. **Compiled.**',
            win: { states: ['video/compose-before', 'video/compose-after'], after: 3.45 },
            veil: true
        },
        ctx
    );
    assert.equal(line.trimStart().length, 30);
    const typed = 'abcdefghijklmnopqrstuvwxyz01234567';
    const { html: h34 } = code({ id: 'd', dur: 7, file: 'f.ts', src: [typed], typedLine: 0, t0: 1, cap: 'x', veil: false }, ctx);
    assert.match(h34, /"duration":1,"ease":"steps\(34\)"/);
    // highlight spans never nest, so a line's text ends at the first </span></span>
    const lines = [...html.matchAll(/id="c-i\d+">(.*?)<\/span><\/span>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
    assert.deepEqual(
        lines,
        [...src, line].map((l) => esc(l))
    );
    assert.match(html, /class="k-veil"/);
    assert.match(html, /id="c-w1" class="win"[^>]*opacity:0/);
});

test('code keeps its glow off a light window', () => {
    const card = (veil) => code({ id: 'c', dur: 7, file: 'f.ts', src: ['x'], typedLine: 0, t0: 1, cap: 'x', veil }, ctx).html;
    assert.match(card(true), /class="k-glow"/);
    assert.doesNotMatch(card(false), /class="k-glow"/);
    assert.doesNotMatch(card(false), /#c-glow/);
});

test('tourCode types its block', () => {
    const { html, sfx } = tourCode(
        { id: 't', dur: 10, file: 'button.component.ts', src: ['@Showcase({', "    title: 'Button'", '})'], typed: 3, t0: 1.4, seconds: 2, cap: 'Annotate **it.**' },
        ctx
    );
    assert.match(html, /window\.__timelines\["t"\]/);
    assert.ok(sfx.some((s) => s[0] === 'typing'));
});

const tour = (edges) =>
    tourCode({
        id: 't',
        dur: 10,
        file: 'button.component.ts',
        src: ['@Showcase({', "    title: 'Button'", '})'],
        typed: 3,
        t0: 1.4,
        seconds: 2,
        cap: 'Annotate **it.**',
        edges
    });

test('tourCode keeps its flash and its own exit without pans', () => {
    for (const edges of [undefined, { in: 'cut', out: 'cut' }, { in: 'none', out: 'none' }]) {
        const { html, sfx } = tour(edges);
        assert.match(html, /id="t-in"/, JSON.stringify(edges));
        assert.match(html, /blur\(12px\)/);
        assert.deepEqual(tweens(html, '#t-enter'), []);
        assert.ok(hasSfx(sfx, ['whoosh', 9.6, 0.4]));
    }
});

test('tourCode travels instead of its flash and its exit when it has pans', () => {
    const { html, sfx } = tour({ in: 'pan', out: 'pan' });
    assert.doesNotMatch(html, /id="t-in"/);
    assert.doesNotMatch(html, /blur\(12px\)/);
    const enter = tweens(html, '#t-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), /"x":-1800/);
    assert.ok(hasSfx(sfx, ['whoosh', 8.95, 0.4]));
    assert.equal(sfx.filter((s) => s[0] === 'whoosh').length, 1);
    // card and glow sit in the wrapper that travels
    assert.match(html, /id="t-enter"[^>]*>\s*<div class="t-glow"/);
});

test('tourCode drops the flash after a handover, and its exit only for a pan out', () => {
    assert.doesNotMatch(tour({ in: 'handover', out: 'cut' }).html, /id="t-in"/);
    assert.match(tour({ in: 'pan', out: 'cut' }).html, /blur\(12px\)/);
});

test('interstitials register their timeline', () => {
    for (const { html } of [
        slash({ id: 's1', dur: 1.9, chip: 'button.stories.ts', head: 'No **story files.**' }),
        split({
            id: 's2',
            dur: 2.7,
            outs: [
                ['Primary', 'background:#2563eb;color:#fff'],
                ['Ghost', 'background:#0e1524']
            ],
            cap: 'One. **Every state.**'
        }),
        kinetic({ id: 's3', dur: 2, text: 'Fast. **Really fast.**' })
    ]) {
        const id = html.match(/data-composition-id="([^"]+)"/)[1];
        assert.ok(html.includes(`window.__timelines["${id}"] = tl`), id);
    }
});

test('sceneCtx finds measured marks and names a missing one', () => {
    const c = sceneCtx({ btn: { b: { x: 10, y: 20, w: 30, h: 40 } } });
    assert.deepEqual(c.box('btn.b'), { x: 10, y: 20, w: 30, h: 40 });
    assert.deepEqual(c.mid(c.box('btn.b'), 5), { x: 30, y: 40 });
    assert.throws(() => c.box('btn.nope'), /btn\.nope/);
    assert.deepEqual(sceneCtx(null).box('btn.nope'), { x: 0, y: 0, w: 0, h: 0 });
});

test('a code card can hide what its line adds in the state before', () => {
    const { html } = code(
        {
            id: 'c',
            dur: 7,
            file: 'f.ts',
            src: ['a'],
            typedLine: 0,
            t0: 1,
            cap: 'x',
            win: { states: [['video/compose', (h) => h.replace('<span', '<span style="opacity:0"')], 'video/compose'], after: 3 }
        },
        ctx
    );
    assert.match(html, /id="c-w0" class="win"[^>]*><div class="ngv"><span style="opacity:0" id="c-w0-x">/);
    assert.match(html, /id="c-w1" class="win"[^>]*><div class="ngv"><span id="c-w1-x">/);
});

const card = (extra) => code({ id: 'c', dur: 8, file: 'f.ts', t0: 1.4, cap: 'x', typedLine: 0, ...extra }, ctx);

test('a code card fades its window when the line is typed', () => {
    const typed = 'x'.repeat(34);
    const { html } = card({ src: [typed], win: { states: ['video/a', 'video/a'] } });
    // typed from 1.4 s for 1 s, the window follows 0.1 s later
    assert.match(html, /tl\.fromTo\("#c-w1", \{"opacity":0\}, \{"opacity":1,[^}]*\}, 2\.5\);/);
});

test('a code card hides what its line adds in the window before', () => {
    const { html } = card({ src: ['a'], win: { states: ['video/a', 'video/a'], hide: ['[data-v=field]'] } });
    assert.match(html, /#c-w0 \[data-v=field\]\{opacity:0!important\}/);
    assert.doesNotMatch(html, /#c-w1 \[data-v=field\]/);
});

test('the fade on the right only comes with a line too long for the card', () => {
    assert.doesNotMatch(card({ src: ['short line'] }).html, /class="k-fade"/);
    assert.match(card({ src: ['x'.repeat(80)] }).html, /class="k-fade"/);
});

test('a code card travels', () => {
    const { html, sfx } = card({ src: ['a'], edges: { in: 'pan', out: 'pan' } });
    const enter = tweens(html, '#c-enter');
    assert.match(enter[0], /"x":1800/);
    assert.match(enter.at(-1), /"x":-1800/);
    assert.ok(hasSfx(sfx, ['whoosh', 6.95, 0.4]));
    assert.doesNotMatch(html, /blur\(18px\)/);
});

test('slash and split travel and keep their own animation', () => {
    const edges = { in: 'pan', out: 'pan' };
    const a = slash({ id: 's1', dur: 3, chip: 'button.stories.ts', head: 'No **story files.**', edges });
    const b = split({ id: 's2', dur: 3, outs: [['Primary', 'background:#2563eb']], cap: 'One. **Every state.**', edges });
    for (const [id, { html, sfx }] of [
        ['s1', a],
        ['s2', b]
    ]) {
        // the thud's jolts sit on the same element
        const all = tweens(html, `#${id}-all`).filter((l) => l.includes('rotationY'));
        assert.match(all[0], /"x":1800/, id);
        assert.match(all.at(-1), /"x":-1800/, id);
        assert.ok(hasSfx(sfx, ['whoosh', 1.95, 0.4]), id);
        assert.doesNotMatch(html, /blur\(18px\)/, id);
    }
    // the chip's cut and the slash stay
    assert.match(a.html, /"scaleX":1/);
    // split's caption is faded once, by the pan: it does not fade it a second time itself
    assert.equal(b.html.split('\n').filter((l) => l.includes('"#s2-cap", {"opacity":1}')).length, 1);
});

test('split fades its caption itself when no pan carries it away', () => {
    const { html } = split({ id: 's2', dur: 3, outs: [['Primary', 'background:#2563eb']], cap: 'One. **Every state.**', edges: { in: 'cut', out: 'cut' } });
    assert.match(html, /tl\.fromTo\("#s2-cap", \{"opacity":1\}, \{"opacity":0,[^}]*\}, 2\.78\);/);
    assert.deepEqual(tweens(html, '#s2-all'), []);
});

test('the end card travels in', () => {
    const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };
    const spec = { id: 'e', dur: 5.5, command: 'ng add x', word };
    const { html } = end({ ...spec, edges: { in: 'pan', out: 'none' } });
    // the shine tweens the same element
    const all = tweens(html, '#e-all').filter((l) => l.includes('rotationY'));
    assert.match(all[0], /"x":1800/);
    assert.match(all.at(-1), LANDS);
    assert.match(html, /<div class="persp"><div class="fill l-all" id="e-all"/);
    assert.deepEqual(
        tweens(end(spec).html, '#e-all').filter((l) => l.includes('rotationY')),
        []
    );
});
