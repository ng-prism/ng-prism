import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, remoteRefs } from '../build.mjs';
import { TITLE_CUES } from '../lib/cards.mjs';
import { camFromKnots } from '../lib/ground.mjs';
import { SYMBOL, n2 } from '../lib/look.mjs';
import { LOGO } from '../lib/paths.mjs';
import { dummy } from './fixtures/dummy-pattern.mjs';

const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };

// the dummy pattern as the hero asks for it: with sounds of its own, or asking its `data` for a shot that its `shots` did not name
const pattern = (hero) => ({
    ...dummy,
    ...(hero?.sounds ? { sfx: () => hero.sounds } : {}),
    ...(hero?.stray ? { data: (spec, ctx) => ({ ...dummy.data(spec, ctx), stray: ctx.shot(hero.stray).url }) } : {})
});

// hero: a scene of the dummy pattern between the beat and the end card, { shots: refs it needs, lifted: false leaves them out of
// the lift dir, moves: its camera pushes in, sounds: its sfx, stray: a shot its data asks for without naming it }
function fixture({ music = null, css = '.ngv .x{color:red;transition:color .2s}', cssName = 'ui-video.css', endVo = false, hero = null } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'build-'));
    mkdirSync(join(dir, 'lift/video'), { recursive: true });
    writeFileSync(join(dir, 'lift/video/mini.html'), '<div class="ngp"><a href="https://ng-prism.github.io/ng-prism/#/">docs</a><button id="b">Save</button></div>');
    writeFileSync(join(dir, 'lift/video', cssName), css);
    for (const ref of hero?.lifted === false ? [] : (hero?.shots ?? [])) {
        mkdirSync(join(dir, 'lift', ref.split('/')[0]), { recursive: true });
        writeFileSync(join(dir, 'lift', ref.split('/')[0], `shot-${ref.split('/')[1]}.png`), 'PNG');
    }
    mkdirSync(join(dir, 'voice'));
    for (const f of ['logo.wav', 'beat.wav', 'end.wav']) writeFileSync(join(dir, 'voice', f), 'RIFF');
    mkdirSync(join(dir, 'music'));
    writeFileSync(join(dir, 'music/track.mp3'), 'ID3');
    const film = {
        id: 'fixture',
        kind: 'release',
        line: '22.8',
        command: 'ng update @ng-prism/core',
        builds: { video: { scope: 'ngv', css: 'ui-video.css' } },
        music,
        scenes: () => [
            { id: 'title', kind: 'title', dur: 5.6 },
            { id: 'beat', kind: 'app', dur: 6, vo: { at: 0.5, text: 'Hello.' }, wins: [['video/mini']], cap: 'Mini. **Beat.**', cam: [{ t: 0, cx: 960, cy: 540, z: 1 }] },
            ...(hero ? [{ id: 'hero', kind: 'dummy', dur: 8, cap: 'A square. **Over the ground.**', shots: hero.shots ?? [], moves: hero.moves ?? false }] : []),
            { id: 'end', kind: 'end', dur: 5.5, ...(endVo ? { vo: { at: 0.3, text: 'Update.' } } : {}) }
        ]
    };
    const out = join(dir, 'project');
    const files = build({
        film,
        coords: {},
        voice: { logo: 3.42, beat: 2, end: 1 },
        words: { title: word, end: word },
        out,
        liftDir: (b) => join(dir, 'lift', b),
        voiceDir: join(dir, 'voice'),
        musicDir: join(dir, 'music'),
        patterns: { dummy: pattern(hero) }
    }).files;
    return { dir, out, files, index: readFileSync(join(out, 'index.html'), 'utf8') };
}

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('no remote URLs', () => {
    const { out } = fixture();
    const text = walk(out).filter((f) => /\.(html|css|js)$/.test(f));
    assert.ok(text.length > 4);
    for (const f of text) assert.deepEqual(remoteRefs(readFileSync(f, 'utf8')), [], f);
});

test('refuses a lift that loads from the network', () => {
    assert.throws(() => fixture({ css: "@import url('https://fonts.googleapis.com/css2?family=Inter');" }), /ui-video\.css/);
});

test('remoteRefs finds loads, not links', () => {
    assert.deepEqual(remoteRefs('<a href="https://x.dev">x</a><svg xmlns="http://www.w3.org/2000/svg"></svg>'), []);
    assert.equal(remoteRefs('<img src="https://x.dev/a.png">').length, 1);
    assert.equal(remoteRefs(".a{background:url( 'https://x.dev/a.png')}").length, 1);
    assert.equal(remoteRefs('<link rel="stylesheet" href="https://x.dev/a.css">').length, 1);
});

test('no music without music', () => {
    const { index, out } = fixture();
    assert.doesNotMatch(index, /data-timeline-role="music"/);
    assert.ok(!existsSync(join(out, 'assets/music')));
    assert.match(fixture({ music: { file: 'track.mp3', from: 15.485 } }).index, /data-timeline-role="music"[^>]*/);
});

test("the music's beat lands as the first shard starts to fly", () => {
    const { index } = fixture({ music: { file: 'track.mp3', from: 15.485 } });
    const clip = index.match(/<audio id="music"[^>]*>/)[0];
    const at = Number(clip.match(/data-start="([\d.]+)"/)[1]);
    // the beat is the track's `from`; the music starts 0.02 s ahead of the moment it should land, as it always did
    assert.equal(n2(at + 0.02), TITLE_CUES.shards);
    assert.equal(Number(clip.match(/data-media-start="([\d.]+)"/)[1]), 15.485);
    // a film that says where its music starts keeps that
    const own = fixture({ music: { file: 'track.mp3', from: 15.485, at: 3 } }).index.match(/<audio id="music"[^>]*data-start="([\d.]+)"/);
    assert.equal(Number(own[1]), 3);
});

test('hosts are laid out', () => {
    const starts = [...fixture().index.matchAll(/data-composition-src="compositions\/[^"]+" data-start="([\d.]+)"/g)].map((m) => Number(m[1]));
    // the ground, then the scenes: the end card's pan in lets it start before the beat is over
    assert.deepEqual(starts, [0, 0, 5.6, 10.55]);
});

test('writes only under out', () => {
    const { out, files } = fixture();
    assert.ok(files.length > 0);
    for (const f of files) assert.ok(f.startsWith(out + '/'), f);
});

test('lifted CSS is scoped and still', () => {
    const { out } = fixture();
    assert.equal(readFileSync(join(out, 'assets/ui-video.css'), 'utf8'), '.ngv .x{color:red;}');
});

test('scenes travel by the edges the layout gives them', () => {
    const { out } = fixture();
    const read = (id) => readFileSync(join(out, 'compositions', `${id}.html`), 'utf8');
    // title, then cut in, pan out to the end card, which pans in
    assert.doesNotMatch(read('beat'), /"x":1800/);
    assert.match(read('beat'), /"x":-1800/);
    assert.match(read('end'), /"x":1800/);
    assert.doesNotMatch(read('title'), /"x":1800/);
});

test('a voice line starts when its scene stands', () => {
    const { index } = fixture({ endVo: true });
    // the end card starts at 10.55 and is entered by a pan, so its line comes 1.05 s later, 0.3 s into its own time
    assert.match(index, /id="vo-end"[^>]*data-start="11\.9"/);
    // the beat is cut in after the title: its line is 0.5 s after it starts
    assert.match(index, /id="vo-beat"[^>]*data-start="6\.1"/);
});

test('no scene paints its own ground', () => {
    const { out, index } = fixture();
    const compositions = readdirSync(join(out, 'compositions'));
    assert.deepEqual(compositions.sort(), ['beat.html', 'end.html', 'ground.html', 'title.html']);
    for (const f of compositions.filter((f) => f !== 'ground.html')) assert.doesNotMatch(readFileSync(join(out, 'compositions', f), 'utf8'), /class="ground"/, f);
    // one ground, the first host, under every scene, as long as the film (5.6 + 6 + 5.5, less the pan into the end card)
    const hosts = [...index.matchAll(/<div id="([^"]+)" data-composition-id="[^"]+" data-composition-src="compositions\/[^"]+"[^>]*>/g)];
    assert.equal(hosts[0][1], 'ground');
    assert.match(hosts[0][0], /data-start="0"/);
    assert.match(hosts[0][0], /data-duration="16\.05"/);
    assert.match(hosts[0][0], /style="z-index:0"/);
    for (const [i, h] of hosts.slice(1).entries()) assert.match(h[0], new RegExp(`z-index:${i + 1}"`));
    assert.match(readFileSync(join(out, 'compositions/ground.html'), 'utf8'), /class="glow"/);
});

test('stops when a build has no lifted CSS', () => {
    assert.throws(() => fixture({ cssName: 'ui-other.css' }), /build 'video' has no lifted CSS at .*ui-video\.css/);
});

// ---------- hero scenes

test('a film without heroes ships no three.js', () => {
    const { out } = fixture();
    assert.ok(!existsSync(join(out, 'assets/three.module.js')));
    assert.ok(!existsSync(join(out, 'assets/three.core.js')));
    assert.ok(!existsSync(join(out, 'assets/hero')));
    for (const f of readdirSync(join(out, 'compositions'))) assert.doesNotMatch(readFileSync(join(out, 'compositions', f), 'utf8'), /type="module"/, f);
});

test('a hero brings three.js and its shots', () => {
    const { out, files } = fixture({ hero: { shots: ['video/dot', 'video/ring'] } });
    for (const f of ['assets/three.module.js', 'assets/three.core.js', 'assets/hero/hero/dot.png', 'assets/hero/hero/ring.png']) {
        assert.ok(existsSync(join(out, f)), f);
        assert.ok(files.includes(join(out, f)), `${f} is among the written files`);
    }
    assert.equal(readFileSync(join(out, 'assets/hero/hero/dot.png'), 'utf8'), 'PNG');
    // the ng-prism mark is in every project at SYMBOL, which a pattern may name as an asset (the sketch folder has it there too)
    assert.deepEqual(readFileSync(join(out, SYMBOL)), readFileSync(LOGO));
    // three's module imports its core next to it, so both must be the same release
    assert.match(readFileSync(join(out, 'assets/three.module.js'), 'utf8'), /from '\.\/three\.core\.js'/);
    // the pattern was told where the shots are, and the page reads that
    const html = readFileSync(join(out, 'compositions/hero.html'), 'utf8');
    assert.match(html, /assets\/hero\/hero\/dot\.png/);
    assert.match(html, /<script type="module">/);
});

test('a hero is a scene like any other: a host in the index, its sounds and its pans', () => {
    const { index, out } = fixture({ hero: {} });
    // title 0, beat 5.6 (6 s, pan out), hero 10.55 (8 s, pan in and out), end 17.5
    assert.deepEqual(
        [...index.matchAll(/data-composition-src="compositions\/([^"]+)" data-start="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]),
        [
            ['ground.html', 0],
            ['title.html', 0],
            ['beat.html', 5.6],
            ['hero.html', 10.55],
            ['end.html', 17.5]
        ]
    );
    assert.match(readFileSync(join(out, 'compositions/hero.html'), 'utf8'), /"x":1800/);
    // the pan out between hero and end card carries one whoosh, at the hero's pan out (10.55 + 8 - 1.05)
    assert.match(index, /id="sfx\d+" class="clip" src="assets\/sfx\/whoosh\.mp3" data-start="17\.5"/);
});

test('the sounds of a hero reach the film in film time, with their file', () => {
    // the hero starts at 10.55 and stands 1.05 s later (a pan in): a sound at its own 1 s is at 12.6 in the film
    const { index, out } = fixture({ hero: { sounds: [{ name: 'typing', at: 1, volume: 0.32, dur: 1.5 }] } });
    assert.match(index, /id="sfx\d+" class="clip" src="assets\/sfx\/typing\.mp3" data-start="12\.6" data-duration="1\.5" data-volume="0\.32"/);
    assert.ok(existsSync(join(out, 'assets/sfx/typing.mp3')));
    // a hero without sounds of its own adds none (the title types too: count against the film without the hero's sound)
    const typings = (html) => html.match(/assets\/sfx\/typing\.mp3" data-start/g).length;
    assert.equal(typings(index), typings(fixture({ hero: {} }).index) + 1);
});

test('a missing shot stops the build, naming the scene and the shot', () => {
    assert.throws(() => fixture({ hero: { shots: ['video/dot'], lifted: false } }), /scene 'hero': no shot 'video\/dot' \(lift it with a "shot" step\)/);
    // every missing shot is named, not only the first
    assert.throws(() => fixture({ hero: { shots: ['video/dot', 'video/ring'], lifted: false } }), /no shot 'video\/dot'[^]*no shot 'video\/ring'/);
});

test('a hero\u2019s data may only ask for the shots its pattern named: the build copies no others, the page would 404', () => {
    assert.throws(() => fixture({ hero: { shots: ['video/dot'], stray: 'video/ring' } }), /scene 'hero': .*shot 'video\/ring'.*did not name.*names 'video\/dot'/);
    // a named one is the same ref and the same file as ever
    assert.doesNotThrow(() => fixture({ hero: { shots: ['video/dot'], stray: 'video/dot' } }));
});

test('two builds cannot lend a hero the same shot name', () => {
    assert.throws(
        () => fixture({ hero: { shots: ['video/dot', 'other/dot'] } }),
        /scene 'hero': shots 'video\/dot' and 'other\/dot' would both be assets\/hero\/hero\/dot\.png/
    );
});

test('without the pattern a hero kind is unknown, the error lists the kinds there are, and nothing is written', () => {
    // the real registry has no `dummy`: only a test hands it over
    const out = mkdtempSync(join(tmpdir(), 'build-'));
    const film = { builds: {}, scenes: () => [{ id: 'x', kind: 'dummy', dur: 3 }] };
    assert.throws(() => build({ film, coords: {}, voice: {}, words: {}, out }), /scene 'x': unknown kind 'dummy' \(title, end,/);
    assert.deepEqual(readdirSync(out), []);
});

// The knots of the ground layer as the page carries them
const knotsOf = (out) => JSON.parse(readFileSync(join(out, 'compositions/ground.html'), 'utf8').match(/const KNOTS = (\[.*\]);/)[1]);

test("a hero's camera reaches the ground: the clouds follow it while the hero stands", () => {
    const moving = knotsOf(fixture({ hero: { moves: true } }).out);
    const still = knotsOf(fixture({ hero: { moves: false } }).out);
    // the hero starts at 10.55 and is entered by a pan, so it stands at 11.6 and its own time 2 is film time 13.6
    const at = 10.55 + 1.05 + 2;
    const want = dummy.camera(2, { moves: true }, dummy.consts);
    const got = camFromKnots(moving, at);
    // the knots keep 2 digits of px and 4 of zoom
    assert.ok(Math.abs(got.x - (want.cx - 960)) < 0.02, `x ${got.x}`);
    assert.ok(Math.abs(got.y - (want.cy - 540)) < 0.02, `y ${got.y}`);
    assert.ok(Math.abs(got.z - want.z) < 0.0002, `z ${got.z}`);
    // a hero whose camera rests leaves the ground where a film without one has it, so the two paths differ there
    assert.deepEqual(camFromKnots(still, at), { x: 0, y: 0, z: 1, pan: camFromKnots(still, at).pan });
    assert.ok(Math.abs(camFromKnots(moving, at).x - camFromKnots(still, at).x) > 50);
    // before it has stood (the pan in is running) and before the hero at all, the cameras are the same
    assert.deepEqual(camFromKnots(moving, 5), camFromKnots(still, 5));
});
