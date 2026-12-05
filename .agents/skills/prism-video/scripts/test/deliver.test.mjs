import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    BUDGET_MB,
    LOUD,
    SHEET,
    clobbered,
    docsArgs,
    docsKbps,
    dropouts,
    fitDocs,
    fits,
    loudnormFilter,
    loudnormProbe,
    needsLoudnorm,
    onTarget,
    posterArgs,
    sheetArgs,
    sheetStep,
    targets,
    titleOf,
    webArgs,
    youtubeArgs
} from '../deliver.mjs';
import { TITLE_LOCKUP } from '../lib/cards.mjs';

const has = (args, ...seq) => args.some((_, i) => seq.every((s, k) => args[i + k] === s));

test('refuses to overwrite', () => {
    assert.deepEqual(
        clobbered(['a.mp4', 'b.png'], (p) => p === 'b.png'),
        ['b.png']
    );
});

test('tour targets include the docs', () => {
    const tour = targets('tour', 'tour');
    assert.ok(tour.some((p) => p.endsWith('docs/assets/video/tour.mp4')));
    assert.ok(tour.some((p) => p.endsWith('docs/assets/video/tour-poster.jpg')));
    const release = targets('22.8', 'release');
    assert.ok(!release.some((p) => p.includes('/docs/')));
    for (const end of ['.videos/ng-prism-22.8.mp4', '.videos/ng-prism-22.8-youtube.mp4', '.videos/ng-prism-22.8-youtube-thumbnail.png', '.videos/ng-prism-22.8.en.srt'])
        assert.ok(
            release.some((p) => p.endsWith(end)),
            end
        );
});

test('the title credits the voice', () => {
    assert.equal(titleOf('22.8'), 'ng-prism 22.8 · voice: elevenlabs.io');
});

test('web encode swaps the first frame', () => {
    const a = webArgs({ master: 'm.mp4', out: 'o.mp4', crf: 22, title: titleOf('22.8') });
    const graph = a[a.indexOf('-filter_complex') + 1];
    assert.match(graph, new RegExp(`trim=start=${TITLE_LOCKUP}[^\\d.]`));
    assert.match(graph, /fps=30/);
    assert.ok(has(a, '-crf', '22'));
    assert.ok(has(a, '-movflags', '+faststart'));
    assert.ok(has(a, '-metadata', 'title=ng-prism 22.8 · voice: elevenlabs.io'));
    assert.ok(has(a, '-preset', 'slow', '-tune', 'animation'));
    assert.ok(has(webArgs({ master: 'm.mp4', out: 'o.mp4', crf: 20, title: 't' }), '-crf', '20'));
    assert.ok(!a.includes('-af'));
    assert.ok(has(webArgs({ master: 'm.mp4', out: 'o.mp4', crf: 22, title: 't', loudnorm: 'loudnorm=I=-16' }), '-af', 'loudnorm=I=-16'));
});

test('youtube is 1440p60', () => {
    const a = youtubeArgs({ master: 'm.mp4', out: 'y.mp4', title: titleOf('tour') });
    assert.ok(a.some((x) => x.includes('scale=2560:1440:flags=lanczos')));
    assert.ok(has(a, '-r', '60'));
    assert.ok(has(a, '-crf', '18'));
    assert.ok(has(a, '-metadata', 'title=ng-prism tour · voice: elevenlabs.io'));
});

test('thumbnail and poster come from the lockup', () => {
    const t = posterArgs({ master: 'm.mp4', out: 't.png', width: 1280, height: 720 });
    assert.ok(has(t, '-ss', String(TITLE_LOCKUP)));
    assert.ok(t.some((x) => x.includes('scale=1280:720')));
});

test('the docs poster is a JPEG', () => {
    const a = posterArgs({ master: 'm.mp4', out: 'tour-poster.jpg', width: 1920, height: 1080 });
    assert.ok(has(a, '-q:v', '3'));
    assert.ok(!posterArgs({ master: 'm.mp4', out: 't.png', width: 1280, height: 720 }).includes('-q:v'));
});

test('dropouts finds frames that leave the light and come back', () => {
    // one frame dark, two frames bright: both are dropouts; times in seconds at 10 fps
    assert.deepEqual(dropouts([100, 100, 40, 100, 100, 100, 160, 160, 100, 100], 10), [0.2, 0.6]);
});

test('dropouts leaves cuts, ramps and flashes that fade alone', () => {
    assert.deepEqual(dropouts([100, 100, 40, 40, 40, 40], 10), []);
    assert.deepEqual(dropouts([10, 20, 30, 40, 50, 60], 10), []);
    assert.deepEqual(dropouts([60, 60, 200, 170, 140, 110, 80, 60], 10), []);
});

test('a release clip stays under 10 MB, the tour in the docs under 12 MB', () => {
    assert.equal(BUDGET_MB.release, 10);
    assert.equal(BUDGET_MB.docs, 12);
    assert.ok(fits('release', 9.99));
    assert.ok(!fits('release', 10));
    assert.ok(fits('docs', 11.99));
    assert.ok(!fits('docs', 12));
    assert.ok(!fits('release', 21.5), 'the tour as rendered would not pass for a release clip');
});

test('the docs bitrate is worked out from the length so that video and voice fill the budget, not more', () => {
    const seconds = 93.17;
    const kbps = docsKbps({ seconds, audioKbps: 192 });
    const mbAt = (k) => ((k + 192) * seconds) / 8000;
    assert.ok(mbAt(kbps) < BUDGET_MB.docs, `${mbAt(kbps)} MB`);
    assert.ok(mbAt(kbps) > BUDGET_MB.docs * 0.9, `${mbAt(kbps)} MB: the budget is not wasted`);
    assert.ok(docsKbps({ seconds: 60, audioKbps: 192 }) > kbps, 'a shorter film gets more bits a second');
});

test('the docs copy is two passes of x264 at that bitrate, the voice copied as it is', () => {
    const one = docsArgs({ web: 'w.mp4', out: 'd.mp4', kbps: 790, pass: 1, passlog: 'log', title: 't' });
    const two = docsArgs({ web: 'w.mp4', out: 'd.mp4', kbps: 790, pass: 2, passlog: 'log', title: 't' });
    for (const a of [one, two]) {
        assert.ok(has(a, '-b:v', '790k'));
        assert.ok(has(a, '-passlogfile', 'log'));
        assert.ok(has(a, '-preset', 'slow', '-tune', 'animation'));
        assert.ok(has(a, '-i', 'w.mp4'));
        assert.ok(!a.includes('-crf'));
    }
    assert.ok(has(one, '-pass', '1') && one.includes('-an') && has(one, '-f', 'null'));
    assert.ok(!one.includes('d.mp4'));
    assert.ok(has(two, '-pass', '2') && has(two, '-c:a', 'copy') && has(two, '-movflags', '+faststart') && has(two, '-metadata', 'title=t'));
    assert.equal(two.at(-1), 'd.mp4');
    assert.ok(!two.includes('-af'), 'no second loudnorm: the web version already has the right level');
});

test('fitDocs encodes again at a lower bitrate until the copy fits', () => {
    const tried = [];
    // an encoder that lands 15 % above the bitrate's promise on the first go, then right
    const encode = (kbps) => {
        tried.push(kbps);
        return tried.length === 1 ? (((kbps + 192) * 93) / 8000) * 1.15 : ((kbps + 192) * 93) / 8000;
    };
    const r = fitDocs({ seconds: 93, audioKbps: 192, encode });
    assert.equal(tried.length, 2);
    assert.ok(tried[1] < tried[0]);
    assert.ok(r.mb < BUDGET_MB.docs);
    assert.equal(r.kbps, tried[1]);
});

test('fitDocs stops when the copy does not fit after a few tries', () => {
    let n = 0;
    assert.throws(() => fitDocs({ seconds: 93, audioKbps: 192, encode: () => (n++, 20) }), /20\.0 MB.*12 MB/);
    assert.equal(n, 3);
});

test('fitDocs takes the first copy that fits', () => {
    let n = 0;
    const r = fitDocs({ seconds: 93, audioKbps: 192, encode: () => (n++, 11.2) });
    assert.equal(n, 1);
    assert.equal(r.mb, 11.2);
});

const MEASURED = { input_i: '-17.74', input_tp: '-2.89', input_lra: '6.60', input_thresh: '-28.19', target_offset: '0.44' };
const tpOf = (filter) => Number(filter.match(/:TP=(-?[\d.]+)/)[1]);

test('loudnorm aims below the true peak the film is allowed, because the AAC encode adds up to 0.3 dB', () => {
    const probe = loudnormProbe();
    const second = loudnormFilter(MEASURED);
    for (const f of [probe, second]) {
        assert.ok(tpOf(f) <= LOUD.TP - 0.3, f);
        assert.match(f, /^loudnorm=I=-16:TP=-?[\d.]+:LRA=11/);
    }
    // both passes must aim at the same peak: loudnorm's offset depends on it
    assert.equal(tpOf(probe), tpOf(second));
    assert.match(probe, /:print_format=json$/);
    assert.match(second, /:measured_I=-17.74:measured_TP=-2.89:measured_LRA=6.60:measured_thresh=-28.19:offset=0.44:linear=true$/);
});

test('a master is corrected when its level is off or its peaks leave no room for the encode', () => {
    assert.ok(needsLoudnorm({ I: -17.7, TP: -2.9 }));
    assert.ok(needsLoudnorm({ I: -14.8, TP: -3 }));
    assert.ok(needsLoudnorm({ I: -16.2, TP: -1.6 }), 'within the target, but the AAC encode would take it above -1.5');
    assert.ok(!needsLoudnorm({ I: -16.2, TP: -2.5 }));
    assert.ok(!needsLoudnorm({ I: -16.9, TP: -3 }));
});

test('an encode is on target at -16 LUFS ±1 and at most -1.5 dBFS true peak', () => {
    assert.ok(onTarget({ I: -16.1, TP: -1.9 }));
    assert.ok(onTarget({ I: -15, TP: -1.5 }));
    assert.ok(onTarget({ I: -17, TP: -3 }));
    assert.ok(!onTarget({ I: -16, TP: -1.2 }), 'the tour of 2026-12-04: right level, peaks too high');
    assert.ok(!onTarget({ I: -17.1, TP: -3 }));
    assert.ok(!onTarget({ I: -14.9, TP: -3 }));
});

test('the contact sheet covers the whole film, 48 tiles at most, a tile every 1.5 s at the finest', () => {
    const tiles = SHEET.cols * SHEET.rows;
    for (const seconds of [12, 28.4, 72, 72.5, 93.17, 150]) {
        const step = sheetStep(seconds);
        assert.ok(step >= 1.5, `${seconds} s: ${step}`);
        assert.ok(step * tiles >= seconds, `${seconds} s: ${tiles} tiles of ${step} s do not reach the end`);
        assert.ok(step * (tiles - 1) < seconds || step === 1.5, `${seconds} s: the last tile is past the end`);
    }
    assert.equal(sheetStep(28.4), 1.5, 'a short clip keeps its 1.5 s');
    assert.equal(sheetStep(72), 1.5);
    assert.equal(sheetStep(93.17), 1.95, 'the tour: the old 1.5 s showed 72 s of its 93 s');
});

test('the contact sheet is one picture of 6 x 8 tiles from the web version', () => {
    const a = sheetArgs({ web: 'w.mp4', out: 'sheet.jpg', seconds: 93.17 });
    assert.ok(has(a, '-i', 'w.mp4'));
    assert.ok(has(a, '-vf', 'fps=1/1.95,scale=320:-1,tile=6x8'));
    assert.ok(has(a, '-frames:v', '1'));
    assert.equal(a.at(-1), 'sheet.jpg');
});
