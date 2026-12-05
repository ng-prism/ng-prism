// Renders a film and delivers it: the web version, the YouTube version, its thumbnail and the English subtitles.
//   node deliver.mjs <film> [--force] [--skip-render]     renders .videos/work/<film>/master-60.mp4 (HyperFrames, 60 fps),
//                                                         then writes .videos/ng-prism-<film>.mp4, -youtube.mp4,
//                                                         -youtube-thumbnail.png and .en.srt
//   node deliver.mjs tour --docs [--force]                after the maintainer's OK: writes the tour to
//                                                         docs/assets/video/tour.mp4 (the web version if it fits the docs
//                                                         budget, else re-encoded to it) and writes tour-poster.jpg
// Nothing that exists is overwritten without --force; the run stops first and names every such file. --skip-render
// encodes the existing master again. The master's loudness is measured (target -16 LUFS ±1, true peak ≤ -1.5 dBFS); a master
// off level or above -2.0 dBFS true peak (LOUD.TP - LOUD.HEADROOM, room for the AAC encode) is corrected in the encodes by a
// two-pass loudnorm aimed at -2.0, and both encodes are measured again: one that misses the target stops the run. A release clip's web version must stay under 10 MB
// (GitHub release asset), the tour's docs copy under 12 MB (BUDGET_MB). Writes a contact sheet of the web version, all of
// it, to .videos/work/<film>/sheet.jpg: read it.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sceneCtx } from './lib/beats.mjs';
import { TITLE_LOCKUP } from './lib/cards.mjs';
import { layout } from './lib/mix.mjs';
import { ROOT, SKILL, loadFilm, paths } from './lib/paths.mjs';
import { srt } from './lib/srt.mjs';

const DOCS = { video: join(ROOT, 'docs/assets/video/tour.mp4'), poster: join(ROOT, 'docs/assets/video/tour-poster.jpg') };
// What a delivered encode must land on: integrated loudness I ±1 LUFS, true peak at most TP dBFS. HEADROOM is what
// loudnorm leaves between its own peak ceiling and TP: the AAC encode adds 0.1 to 0.3 dB of true peak on top of the
// ceiling (the tour of 2026-12-04 aimed at -1.5 and came out at -1.2), so loudnorm aims at TP - HEADROOM.
export const LOUD = { I: -16, TP: -1.5, LRA: 11, HEADROOM: 0.5 };
const LOUDNORM_TP = LOUD.TP - LOUD.HEADROOM;

const loudnormHead = () => `loudnorm=I=${LOUD.I}:TP=${LOUDNORM_TP}:LRA=${LOUD.LRA}`;
/** The first pass of the two-pass loudnorm: measures the master, prints JSON. */
export const loudnormProbe = () => `${loudnormHead()}:print_format=json`;
/** The second pass, from the first one's JSON (`input_i`, `input_tp`, `input_lra`, `input_thresh`, `target_offset`). */
export const loudnormFilter = (m) =>
    `${loudnormHead()}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
/** A master (`{ I, TP }` as `loudness` measures it) that the encodes must correct: off level, or peaks without room for AAC. */
export const needsLoudnorm = ({ I, TP }) => Math.abs(I - LOUD.I) > 1 || TP > LOUDNORM_TP;
/** An encode that is as loud and as clean as the film is meant to be. */
export const onTarget = ({ I, TP }) => Math.abs(I - LOUD.I) <= 1 && TP <= LOUD.TP;

// The size budgets in MB (decimal, as `mb` measures). A release clip's web version is a GitHub release asset: under 10 MB.
// The tour's copy is committed as docs/assets/video/tour.mp4 and may be a little bigger: under 12 MB.
export const BUDGET_MB = { release: 10, docs: 12 };
export const fits = (kind, mb) => mb < BUDGET_MB[kind];

const AUDIO_KBPS = 192;
// the docs copy aims at this share of its budget: a two-pass encode and its container do not land exactly
const DOCS_FILL = 0.95;
const DOCS_TRIES = 3;

export const titleOf = (film) => `ng-prism ${film} · voice: elevenlabs.io`;

// Everything a delivery of this film may write; the docs only for the tour.
export function targets(film, kind) {
    const p = paths(film);
    return [p.web, p.youtube, p.thumb, p.srt, ...(kind === 'tour' ? [DOCS.video, DOCS.poster] : [])];
}

export const clobbered = (files, exists = existsSync) => files.filter((f) => exists(f));

const audio = (loudnorm) => [...(loudnorm ? ['-af', loudnorm] : []), '-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`, '-ar', '48000'];

// 30 fps; the first frame is the title's lockup pose, so a player without a poster shows the name, not black.
export const webArgs = ({ master, out, crf, title, loudnorm }) => [
    '-v',
    'error',
    '-y',
    '-i',
    master,
    '-filter_complex',
    `[0:v]fps=30,split[a][b];[a]trim=start=${TITLE_LOCKUP}:end=${TITLE_LOCKUP + 1 / 30},setpts=PTS-STARTPTS[p];[b]trim=start_frame=1,setpts=PTS-STARTPTS[r];[p][r]concat=n=2:v=1:a=0[v]`,
    '-map',
    '[v]',
    '-map',
    '0:a',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-tune',
    'animation',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    String(crf),
    ...audio(loudnorm),
    '-metadata',
    `title=${title}`,
    '-movflags',
    '+faststart',
    out
];

// 1440p60 from the 60 fps master: YouTube gives 1440p uploads more bitrate (the picture itself is 1080p).
export const youtubeArgs = ({ master, out, title, loudnorm }) => [
    '-v',
    'error',
    '-y',
    '-i',
    master,
    '-vf',
    'scale=2560:1440:flags=lanczos',
    '-r',
    '60',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '18',
    ...audio(loudnorm),
    '-metadata',
    `title=${title}`,
    '-movflags',
    '+faststart',
    out
];

/** The video bitrate (kbit/s) at which a film of this length and its voice fill the docs budget. */
export const docsKbps = ({ seconds, audioKbps = AUDIO_KBPS, budgetMb = BUDGET_MB.docs }) => Math.floor((budgetMb * DOCS_FILL * 8000) / seconds - audioKbps);

// The docs copy: the web version's picture at a target bitrate (two passes of x264), its voice copied untouched, so the
// level that was checked on the web version stays. Pass 1 only analyses.
export const docsArgs = ({ web, out, kbps, pass, passlog, title }) => [
    '-v',
    'error',
    '-y',
    '-i',
    web,
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-tune',
    'animation',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-b:v',
    `${kbps}k`,
    '-pass',
    String(pass),
    '-passlogfile',
    passlog,
    ...(pass === 1 ? ['-an', '-f', 'null', '-'] : ['-c:a', 'copy', '-metadata', `title=${title}`, '-movflags', '+faststart', out])
];

/**
 * Encodes the docs copy until it fits the docs budget: first at the bitrate the length allows, then, if it came out too big,
 * at the bitrate that the size it reached says would have fitted. `encode(kbps)` writes it and returns its size in MB.
 */
export function fitDocs({ seconds, audioKbps = AUDIO_KBPS, encode }) {
    let kbps = docsKbps({ seconds, audioKbps });
    for (let tries = 1; ; tries++) {
        const mb = encode(kbps);
        if (fits('docs', mb)) return { kbps, mb, tries };
        if (tries === DOCS_TRIES) throw new Error(`the docs copy is ${mb.toFixed(1)} MB after ${tries} tries; it must stay under ${BUDGET_MB.docs} MB`);
        kbps = Math.floor(((kbps + audioKbps) * BUDGET_MB.docs * DOCS_FILL) / mb - audioKbps);
    }
}

export const posterArgs = ({ master, out, width, height }) => [
    '-v',
    'error',
    '-y',
    '-ss',
    String(TITLE_LOCKUP),
    '-i',
    master,
    '-frames:v',
    '1',
    '-vf',
    `scale=${width}:${height}:flags=lanczos`,
    // a JPEG for the docs poster: a fraction of the PNG's size for the same frame
    ...(/\.jpe?g$/.test(out) ? ['-q:v', '3'] : []),
    out
];

// The contact sheet of the web version: 6 x 8 tiles, a tile every 1.5 s at the finest. A film longer than 72 s gets a
// coarser step, so that the tiles reach its end (the tour of 93 s showed only its first 72 s at a fixed 1.5 s).
export const SHEET = { cols: 6, rows: 8, step: 1.5 };
export const sheetStep = (seconds) => Math.max(SHEET.step, Math.ceil((seconds / (SHEET.cols * SHEET.rows)) * 100) / 100);
export const sheetArgs = ({ web, out, seconds }) => [
    '-v',
    'error',
    '-y',
    '-i',
    web,
    '-vf',
    `fps=1/${sheetStep(seconds)},scale=320:-1,tile=${SHEET.cols}x${SHEET.rows}`,
    '-frames:v',
    '1',
    out
];

/**
 * Frames that leave the picture's brightness and come back within `span` frames: a picture that drops out (or flashes up)
 * in single frames, which a contact sheet at one frame per 1.5 s never shows. Cuts (a step that stays), ramps and flashes
 * that fade over several frames are not dropouts. `y` is the mean luma per frame; returns the times in seconds.
 */
export function dropouts(y, fps, threshold = 8, span = 3) {
    const out = [];
    for (let i = 1; i < y.length - 1; i++) {
        const base = y[i - 1],
            d = y[i] - base;
        if (Math.abs(d) <= threshold) continue;
        for (let j = i + 1; j <= Math.min(i + span, y.length - 1); j++) {
            if (Math.abs(y[j] - base) <= threshold / 2) {
                out.push(Math.round((i / fps) * 100) / 100);
                i = j;
                break;
            }
            if (Math.sign(y[j] - base) !== Math.sign(d) || Math.abs(y[j] - base) <= threshold) break;
        }
    }
    return out;
}

const ff = (args) => execFileSync('ffmpeg', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const duration = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }));
const mb = (f) => statSync(f).size / 1e6;

// the mean luma of every frame, from a small copy of the picture
function lumaPerFrame(file) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=320:-1,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
    });
    return [...r.stdout.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
}

function loudness(file) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
    const summary = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
    return { I: Number(summary.match(/I:\s+(-?[\d.]+) LUFS/)[1]), TP: Number(summary.match(/Peak:\s+(-?[\d.]+) dBFS/)[1]) };
}

// the second pass of loudnorm, from the first pass's measurement
function loudnormFor(file) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', loudnormProbe(), '-f', 'null', '-'], { encoding: 'utf8' });
    return loudnormFilter(JSON.parse(r.stderr.slice(r.stderr.lastIndexOf('{'), r.stderr.lastIndexOf('}') + 1)));
}

function stopIfClobbering(files, force) {
    const hit = clobbered(files);
    if (hit.length && !force) {
        console.error('these files exist; pass --force to overwrite them:');
        for (const f of hit) console.error(`  ${f}`);
        process.exit(1);
    }
}

async function main(name, { force, skipRender, docs }) {
    const film = await loadFilm(name);
    const p = paths(name);
    if (docs) {
        if (film.kind !== 'tour') throw new Error('--docs is for the tour only');
        for (const f of [p.web, p.master]) if (!existsSync(f)) throw new Error(`${f} is missing: deliver the tour first`);
        stopIfClobbering([DOCS.video, DOCS.poster], force);
        if (fits('docs', mb(p.web))) {
            copyFileSync(p.web, DOCS.video);
            console.log('the web version fits the docs budget: copied as it is');
        } else {
            // written in the work dir first, so that a copy that never fits does not replace the tour in the docs
            const draft = join(p.work, 'docs-tour.mp4');
            const passlog = join(p.work, 'docs-pass');
            const title = titleOf(name);
            const r = fitDocs({
                seconds: duration(p.web),
                encode: (kbps) => {
                    ff(docsArgs({ web: p.web, out: draft, kbps, pass: 1, passlog, title }));
                    ff(docsArgs({ web: p.web, out: draft, kbps, pass: 2, passlog, title }));
                    return mb(draft);
                }
            });
            for (const f of [`${passlog}-0.log`, `${passlog}-0.log.mbtree`]) rmSync(f, { force: true });
            copyFileSync(draft, DOCS.video);
            console.log(`the web version is ${mb(p.web).toFixed(1)} MB: re-encoded at ${r.kbps} kbit/s video, two passes, ${r.tries} ${r.tries === 1 ? 'try' : 'tries'}`);
        }
        ff(posterArgs({ master: p.master, out: DOCS.poster, width: 1920, height: 1080 }));
        console.log(`${DOCS.video} (${mb(DOCS.video).toFixed(1)} MB, budget ${BUDGET_MB.docs}) and ${DOCS.poster} written`);
        return;
    }
    stopIfClobbering([p.web, p.youtube, p.thumb, p.srt], force);
    const scenes = film.scenes(sceneCtx(JSON.parse(readFileSync(p.coords, 'utf8'))));
    const { total, lines } = layout(scenes, JSON.parse(readFileSync(p.voiceJson, 'utf8')));
    if (!skipRender) {
        const r = spawnSync(process.execPath, [join(SKILL, 'scripts/hf.mjs'), 'render', '--quality', 'delivery', '--fps', '60', '-o', p.master], {
            cwd: p.project,
            stdio: 'inherit'
        });
        if (r.status !== 0) process.exit(r.status ?? 1);
    }
    const len = duration(p.master);
    if (Math.abs(len - total) > 0.05) throw new Error(`the master runs ${len.toFixed(2)} s, the film ${total} s: rebuild the project`);
    const loud = loudness(p.master);
    const off = needsLoudnorm(loud);
    console.log(`master: ${len.toFixed(2)} s, ${loud.I} LUFS, true peak ${loud.TP} dBFS${off ? ' → corrected in the encodes' : ''}`);
    const luma = lumaPerFrame(p.master);
    const drops = dropouts(luma, luma.length / len);
    if (drops.length) console.warn(`possible dropouts in the master at ${drops.join(', ')} s: look at those frames before the film goes anywhere`);
    else console.log(`no dropouts in ${luma.length} frames`);
    const loudnorm = off ? loudnormFor(p.master) : undefined;
    const title = titleOf(name);

    ff(webArgs({ master: p.master, out: p.web, crf: film.kind === 'tour' ? 20 : 22, title, loudnorm }));
    ff(youtubeArgs({ master: p.master, out: p.youtube, title, loudnorm }));
    ff(posterArgs({ master: p.master, out: p.thumb, width: 1280, height: 720 }));
    writeFileSync(p.srt, srt(lines));
    mkdirSync(p.work, { recursive: true });
    ff(sheetArgs({ web: p.web, out: join(p.work, 'sheet.jpg'), seconds: duration(p.web) }));
    const web = loudness(p.web);
    const yt = loudness(p.youtube);
    console.log(`${p.web}: ${mb(p.web).toFixed(1)} MB, ${web.I} LUFS, true peak ${web.TP} dBFS`);
    console.log(`${p.youtube}: ${mb(p.youtube).toFixed(1)} MB, ${yt.I} LUFS, true peak ${yt.TP} dBFS`);
    console.log(`${p.thumb}, ${p.srt}, contact sheet ${join(p.work, 'sheet.jpg')}`);
    let failed = false;
    for (const [file, l] of [
        [p.web, web],
        [p.youtube, yt]
    ])
        if (!onTarget(l)) {
            console.error(`${file} is off target: ${l.I} LUFS, true peak ${l.TP} dBFS (wanted ${LOUD.I} ±1 LUFS, at most ${LOUD.TP} dBFS)`);
            failed = true;
        }
    if (film.kind === 'release' && !fits('release', mb(p.web))) {
        console.error(`the web version is ${mb(p.web).toFixed(1)} MB; a release asset must stay under ${BUDGET_MB.release} MB: raise the CRF in webArgs for this film`);
        failed = true;
    }
    if (failed) process.exit(1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const name = args.find((a) => !a.startsWith('--'));
    if (!name) {
        console.error('usage: node deliver.mjs <film> [--force] [--skip-render] | node deliver.mjs tour --docs [--force]');
        process.exit(2);
    }
    try {
        await main(name, { force: args.includes('--force'), skipRender: args.includes('--skip-render'), docs: args.includes('--docs') });
    } catch (e) {
        console.error(e.message);
        process.exit(1);
    }
}
