import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, remoteRefs } from '../build.mjs';
import { TITLE_CUES } from '../lib/cards.mjs';
import { n2 } from '../lib/look.mjs';

const word = { w: 860, h: 235, xs: [0, 118, 236, 300, 420, 500, 560, 660] };

function fixture({ music = null, css = '.ngv .x{color:red;transition:color .2s}', cssName = 'ui-video.css', endVo = false } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'build-'));
    mkdirSync(join(dir, 'lift/video'), { recursive: true });
    writeFileSync(join(dir, 'lift/video/mini.html'), '<div class="ngp"><a href="https://ng-prism.github.io/ng-prism/#/">docs</a><button id="b">Save</button></div>');
    writeFileSync(join(dir, 'lift/video', cssName), css);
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
        musicDir: join(dir, 'music')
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
