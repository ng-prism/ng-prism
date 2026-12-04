import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TITLE_CUES } from '../lib/cards.mjs';
import { n2 } from '../lib/look.mjs';
import { duck, layout } from '../lib/mix.mjs';
import { srt } from '../lib/srt.mjs';
import { cacheKey } from '../narrate.mjs';
import { cc0Only, credit } from '../music.mjs';

const vo = (at, text = 'x') => ({ at, text });

// A film written before the camera pans: no scene says how it is entered.
const oldFilm = [
    { id: 'title', kind: 'title', dur: 5.6 },
    { id: 'annotate', kind: 'app', dur: 10 },
    { id: 'nostory', kind: 'slash', dur: 1.9 }
];

test('starts are cumulative', () => {
    const { total, scenes } = layout(oldFilm, { logo: 3.42 });
    assert.deepEqual(
        scenes.map((s) => s.start),
        [0, 5.6, 14.55]
    );
    assert.equal(total, 16.45);
});

test('pans overlap neighbours', () => {
    const { total, scenes } = layout(
        [
            { id: 'title', kind: 'title', dur: 5.6 },
            { id: 'a', kind: 'app', dur: 6 },
            { id: 'b', kind: 'app', dur: 6 },
            { id: 'end', kind: 'end', dur: 5.5 }
        ],
        { logo: 3.42 }
    );
    assert.deepEqual(
        scenes.map((s) => s.start),
        [0, 5.6, 10.55, 15.5]
    );
    assert.equal(total, 21);
});

test('a scan scene is cut in by default, and an explicit pan still overlaps', () => {
    const film = (from) => [
        { id: 'a', kind: 'app', dur: 6 },
        { id: 'b', kind: 'app', dur: 6, scan: true, ...(from && { from }) },
        { id: 'c', kind: 'app', dur: 6 }
    ];
    // the scene before it ends where it starts; the scene after it is panned to
    const cut = layout(film(), {});
    assert.deepEqual(
        cut.scenes.map((s) => s.start),
        [0, 6, 10.95]
    );
    assert.deepEqual(
        cut.scenes.map((s) => s.edges),
        [
            { in: 'none', out: 'cut' },
            { in: 'cut', out: 'pan' },
            { in: 'pan', out: 'none' }
        ]
    );
    assert.deepEqual(
        layout(film('pan'), {}).scenes.map((s) => s.start),
        [0, 4.95, 9.9]
    );
});

test('only pans overlap', () => {
    const { total, scenes } = layout(
        [
            { id: 'a', kind: 'app', dur: 6 },
            { id: 'b', kind: 'app', dur: 6, from: 'handover' },
            { id: 'c', kind: 'app', dur: 6, from: 'cut' }
        ],
        {}
    );
    assert.deepEqual(
        scenes.map((s) => s.start),
        [0, 6, 12]
    );
    assert.equal(total, 18);
});

test('a scene too short for its pans is refused', () => {
    assert.throws(
        () =>
            layout(
                [
                    { id: 'a', kind: 'app', dur: 6 },
                    { id: 'k', kind: 'kinetic', dur: 2.0 },
                    { id: 'b', kind: 'app', dur: 6 }
                ],
                {}
            ),
        /scene 'k'.*too short/
    );
});

test('a scene counts only the pans it has', () => {
    const film = (dur) => [
        { id: 'a', kind: 'app', dur: 6 },
        { id: 'k', kind: 'kinetic', dur, from: 'handover' },
        { id: 'b', kind: 'app', dur: 6 }
    ];
    assert.doesNotThrow(() => layout(film(2.0), {}));
    assert.throws(() => layout(film(1.4), {}), /scene 'k'.*too short/);
});

test('an old film still lays out', () => {
    const { scenes } = layout(oldFilm, { logo: 3.42 });
    assert.deepEqual(
        scenes.map((s) => s.edges),
        [
            { in: 'none', out: 'cut' },
            { in: 'cut', out: 'pan' },
            { in: 'pan', out: 'none' }
        ]
    );
});

// The shape of the 22.8 film: a card of 2 s between two beats, which is too short for a pan in and a pan out.
const card = (cardPatch = {}, nextPatch = {}) => [
    { id: 'title', kind: 'title', dur: 5.6 },
    { id: 'a', kind: 'app', dur: 6 },
    { id: 'k', kind: 'kinetic', dur: 2, ...cardPatch },
    { id: 'b', kind: 'app', dur: 6, ...nextPatch },
    { id: 'end', kind: 'end', dur: 5.5 }
];

test('a card too short for two pans names the way out', () => {
    assert.throws(
        () => layout(card(), { logo: 3.42 }),
        (e) =>
            /scene 'k'.*too short/.test(e.message) &&
            e.message.includes('2.5 s') &&
            e.message.includes('lengthen') &&
            e.message.includes("from: 'cut' on it or on the next scene")
    );
    // with one pan left, only the cut that removes it is offered
    assert.throws(
        () => layout(card({ from: 'handover', dur: 1.4 }), { logo: 3.42 }),
        (e) => e.message.includes('1.45 s') && e.message.includes("from: 'cut' on the next scene") && !e.message.includes('on it')
    );
});

test('a card lays out once one of its pans is cut', () => {
    const starts = (film) => layout(film, { logo: 3.42 }).scenes.map((s) => s.start);
    assert.deepEqual(starts(card({ from: 'cut' })), [0, 5.6, 11.6, 12.55, 17.5]);
    assert.deepEqual(starts(card({}, { from: 'cut' })), [0, 5.6, 10.55, 12.55, 17.5]);
});

test('a scene without pans is not held to the minimum', () => {
    const { scenes } = layout(
        [
            { id: 'a', kind: 'app', dur: 6 },
            { id: 'k', kind: 'kinetic', dur: 1.0, from: 'handover' },
            { id: 'b', kind: 'app', dur: 6, from: 'cut' }
        ],
        {}
    );
    assert.deepEqual(
        scenes.map((s) => s.start),
        [0, 6, 7]
    );
});

test("a scene's voice line starts when the scene stands", () => {
    // a beat between the title and `a`: the title leaves by its flight, so no pan can come out of it
    const film = (second = {}) => [
        { id: 'title', kind: 'title', dur: 5.6 },
        { id: 'x', kind: 'app', dur: 6 },
        { id: 'a', kind: 'app', dur: 6, vo: vo(0.5), ...second }
    ];
    const line = (from) => layout(film(from && { from }), { logo: 3.42, a: 2 });
    // a pan in lands PAN.dur after the scene starts: the line is 0.5 s after that
    const panned = line('pan');
    assert.deepEqual(
        panned.scenes.map((s) => s.start),
        [0, 5.6, 10.55]
    );
    assert.equal(panned.lines.find((l) => l.id === 'a').start, 12.1);
    // entered any other way, it is 0.5 s after the scene starts
    for (const from of ['cut', 'handover']) assert.equal(line(from).lines.find((l) => l.id === 'a').start, 12.1, from);
});

test('a line still may not run past the end of a scene entered by a pan', () => {
    const film = (from) => [
        { id: 'title', kind: 'title', dur: 5.6 },
        { id: 'x', kind: 'app', dur: 6 },
        { id: 'a', kind: 'app', dur: 6, from, vo: vo(0.5) }
    ];
    // 0.5 s + 4.6 s fits in 6 s, but the scene only stands for 4.95 s
    assert.throws(
        () => layout(film('pan'), { logo: 3.42, a: 4.6 }),
        (e) => e.message.includes("'a'") && e.message.includes('past')
    );
    assert.doesNotThrow(() => layout(film('cut'), { logo: 3.42, a: 4.6 }));
});

test('the title gets the sonic logo, whispered as the name appears', () => {
    const { lines } = layout([{ id: 'title', kind: 'title', dur: 5.6, vo: vo(2.9, 'Your components.') }], { logo: 3.42, title: 2.44 });
    // 0.15 s after the name's first letter starts: the picture sets the time, not a number of its own
    const at = n2(TITLE_CUES.name + 0.15);
    assert.deepEqual(lines[0], { id: 'logo', start: at, dur: 3.42, text: 'ng-prism' });
    assert.equal(at, 1.2);
    // and a title that starts later carries it along
    const later = layout(
        [
            { id: 'a', kind: 'app', dur: 5 },
            { id: 'title', kind: 'title', dur: 5.6, from: 'cut' }
        ],
        { logo: 3.42 }
    );
    assert.equal(later.lines[0].start, n2(5 + at));
    assert.equal(lines[1].start, 2.9);
});

test('throws when a line overruns its scene', () => {
    assert.throws(
        () => layout([{ id: 'annotate', kind: 'app', dur: 10, vo: vo(0.8) }], { annotate: 9.5 }),
        (e) => e.message.includes("'annotate'") && e.message.includes('0.30 s')
    );
});

test('throws when a line runs into the next', () => {
    assert.throws(
        () =>
            layout(
                [
                    { id: 'a', kind: 'app', dur: 5, vo: vo(2) },
                    { id: 'b', kind: 'app', dur: 5, vo: vo(0) }
                ],
                { a: 3.1, b: 2 }
            ),
        (e) => e.message.includes("'a'") && e.message.includes("'b'")
    );
});

test('the sonic logo may overlap the title line', () => {
    assert.doesNotThrow(() => layout([{ id: 'title', kind: 'title', dur: 5.6, vo: vo(2.9) }], { logo: 3.42, title: 2.44 }));
});

const level = (pts, t) => {
    const i = pts.findIndex((p) => p.t > t);
    if (i < 0) return pts[pts.length - 1].v;
    if (i === 0) return pts[0].v;
    const a = pts[i - 1],
        b = pts[i];
    return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
};

test('duck levels', () => {
    const lines = [
        { id: 'logo', start: 0.45, dur: 3.42 },
        { id: 'a', start: 2.9, dur: 3 },
        { id: 'b', start: 7.4, dur: 2 },
        { id: 'c', start: 13.4, dur: 2 }
    ];
    const pts = duck(lines, 0, 20);
    assert.deepEqual(pts[0], { t: 0, v: 0.5 });
    assert.equal(level(pts, 1.5), 0.5);
    assert.equal(level(pts, 4), 0.1);
    assert.equal(level(pts, 6.6), 0.1);
    assert.equal(level(pts, 11.5), 0.3);
    assert.equal(level(pts, 14), 0.1);
    assert.equal(level(pts, 18), 0.5);
});

test('duck points are in music time', () => {
    const pts = duck([{ id: 'a', start: 2.9, dur: 1 }], 0.58, 10);
    assert.ok(pts.some((p) => p.t === 2.32 && p.v === 0.1));
});

test('srt', () => {
    const out = srt([
        { id: 'logo', start: 0.45, dur: 3.42, text: 'ng-prism' },
        { id: 'api', start: 2.9, dur: 2.44, text: 'Your J S Doc becomes N G prism pages.' },
        { id: 'title', start: 6, dur: 2, text: "What's new in twenty-two point eight.", sub: "What's new in 22.8." }
    ]);
    assert.equal(
        out,
        "1\n00:00:00,450 --> 00:00:01,950\nng-prism\n\n2\n00:00:02,900 --> 00:00:05,340\nYour JSDoc becomes ng-prism pages.\n\n3\n00:00:06,000 --> 00:00:08,000\nWhat's new in 22.8.\n"
    );
});

test('cacheKey matches the existing cache', () => {
    assert.equal(cacheKey('iP95p4xoKVk53GoZ742B', 'eleven_v4', 1, 'Try it out!'), '61e862ef96fcb02b');
});

test('cc0Only drops every other licence', () => {
    const r = cc0Only([
        { id: 1, license: 'cc0' },
        { id: 2, license: 'by' },
        { id: 3, license: 'by-nc' }
    ]);
    assert.deepEqual(
        r.map((x) => x.id),
        [1]
    );
});

test('credit records source and licence', () => {
    assert.deepEqual(
        credit({ title: 'Circuit Synthwave', creator: 'Doctor_Dreamchip', foreign_landing_url: 'https://freesound.org/s/460357' }, 'circuit-synthwave.mp3'),
        {
            file: 'circuit-synthwave.mp3',
            title: 'Circuit Synthwave',
            creator: 'Doctor_Dreamchip',
            source: 'https://freesound.org/s/460357',
            licence: 'CC0'
        }
    );
});

test('refuses what would turn into NaN', () => {
    assert.throws(() => layout([{ id: 'a', kind: 'app' }], {}), /scene 'a'.*dur/);
    assert.throws(() => layout([{ id: 'a', kind: 'app', dur: 5, vo: { t: 1, text: 'x' } }], { a: 9 }), /scene 'a'.*vo\.at/);
    assert.throws(() => layout([{ id: 'a', kind: 'app', dur: 5, vo: { at: -0.5, text: 'x' } }], { a: 1 }), /scene 'a'.*vo\.at/);
    assert.throws(() => layout([{ id: 'a', kind: 'app', dur: 5, vo: { at: 0.5, text: 'x' } }], { a: null }), /scene 'a'.*narrate/);
});

test('refuses an entry the film does not know', () => {
    assert.throws(
        () =>
            layout(
                [
                    { id: 'a', kind: 'app', dur: 5 },
                    { id: 'b', kind: 'app', dur: 5, from: 'whip' }
                ],
                {}
            ),
        /scene 'b'.*from/
    );
});

test('the scene after the title cannot be entered by a pan: the title leaves by its flight into the mark', () => {
    const film = (from) => [
        { id: 'title', kind: 'title', dur: 5.6 },
        { id: 'a', kind: 'app', dur: 6, ...(from && { from }) },
        { id: 'end', kind: 'end', dur: 5.5 }
    ];
    assert.throws(
        () => layout(film('pan'), { logo: 3.42 }),
        (e) => e.message === "scene 'a': the title leaves by its flight into the mark, so the scene after it cannot be entered by a pan (drop from, or use 'cut')"
    );
    // without `from` the scene is cut in, and `cut` says the same
    assert.deepEqual(
        layout(film(), { logo: 3.42 }).scenes.map((s) => s.start),
        [0, 5.6, 10.55]
    );
    assert.deepEqual(
        layout(film('cut'), { logo: 3.42 }).scenes.map((s) => s.start),
        [0, 5.6, 10.55]
    );
    // a scene that is not right after a title is panned to as before
    assert.doesNotThrow(() =>
        layout(
            [
                { id: 'title', kind: 'title', dur: 5.6 },
                { id: 'a', kind: 'app', dur: 6 },
                { id: 'b', kind: 'app', dur: 6, from: 'pan' }
            ],
            { logo: 3.42 }
        )
    );
});

test('refuses an entry on the first scene', () => {
    assert.throws(() => layout([{ id: 'a', kind: 'app', dur: 5, from: 'cut' }], {}), /scene 'a'.*first scene/);
});

test('refuses duplicate and reserved scene ids', () => {
    assert.throws(
        () =>
            layout(
                [
                    { id: 'a', kind: 'app', dur: 5 },
                    { id: 'a', kind: 'app', dur: 5 }
                ],
                {}
            ),
        /'a'.*twice/
    );
    for (const id of ['logo', 'main', 'music', 'ground']) assert.throws(() => layout([{ id, kind: 'app', dur: 5 }], {}), new RegExp(`'${id}'`));
});
