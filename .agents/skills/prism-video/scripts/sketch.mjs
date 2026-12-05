// Live sketches of a film's hero scenes, to watch them before the film is built.
//   node sketch.mjs <film> [scene…] [--no-open]
// Writes .videos/work/<film>/sketch/ (index.html: a 16:9 card per hero scene of the film, or per scene named; three.js, the
// fonts, the ng-prism mark and the scenes' shots next to it, in the layout of a project), serves that folder on 127.0.0.1:4433 and opens it. A
// card runs the film's own scene code (hero/runtime.mjs's `heroSource`) over the film's ground with its camera at rest, and
// loops the scene's own time. "Neu starten" starts it again, "Zeitlupe" plays it at 0.35x. `?bench` on the URL measures
// `draw` over 120 frames per card, with a GPU sync after each, and writes ms per frame onto the card and into the console.
/* global document, window, location, requestAnimationFrame -- run() runs in the sketch page */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFile, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sceneCtx } from './lib/beats.mjs';
import { GLOWS, cloud, glowTransform } from './lib/ground.mjs';
import { PATTERNS } from './lib/hero/index.mjs';
import { heroSource, scriptJson } from './lib/hero/runtime.mjs';
import { heroShots, missingShots, shotCtx } from './lib/hero/shots.mjs';
import { FONTS, SYMBOL, esc, n2 } from './lib/look.mjs';
import { LOGO, ROOT, SKILL, loadFilm, paths } from './lib/paths.mjs';
import { edges, standsAt } from './lib/space.mjs';

export const PORT = 4433;

/**
 * The hero scenes a sketch shows: those of `film` (all, or the ids in `only`), each as { id, kind, pattern, cap, own, shots,
 * data }. `own` is the scene's own time, the seconds it has once its pan in has landed; `data` is what the pattern makes of
 * the scene, with the shots the way the sketch folder has them. A shot that was not lifted stops it, as it stops the build.
 */
export function sketchScenes({ film, coords, only = [], liftDir = film.liftDir, patterns = PATTERNS }) {
    const specs = film.scenes(sceneCtx(coords));
    const around = edges(specs);
    const heroes = specs.flatMap((spec, i) => (patterns[spec.kind] ? [{ ...spec, edges: around[i] }] : []));
    const kinds = Object.keys(patterns).join(', ');
    if (!heroes.length) throw new Error(`film '${film.id}' has no hero scene (${kinds ? `a scene of kind ${kinds}` : 'no hero pattern is registered'})`);
    const unknown = only.filter((id) => !heroes.some((h) => h.id === id));
    if (unknown.length)
        throw new Error(`film '${film.id}' has no hero scene ${unknown.map((id) => `'${id}'`).join(', ')} (its hero scenes: ${heroes.map((h) => h.id).join(', ')})`);
    const picked = heroes
        .filter((spec) => !only.length || only.includes(spec.id))
        .map((spec) => ({ spec, pattern: patterns[spec.kind], shots: heroShots(patterns[spec.kind], spec, liftDir) }));
    const noShots = picked.flatMap(({ spec, shots }) => missingShots(spec.id, shots));
    if (noShots.length) throw new Error(noShots.join('\n'));
    return picked.map(({ spec, pattern, shots }) => ({
        id: spec.id,
        kind: spec.kind,
        pattern,
        cap: spec.cap ?? '',
        own: n2(spec.dur - standsAt(spec.edges)),
        shots,
        data: pattern.data(spec, shotCtx(spec.id, shots))
    }));
}

/**
 * The page's driver, in the browser (the page carries its source). `cfg` is { scenes: { id, kind, own, data }[] }; `deps` is
 * what the module declares: THREE, PATTERNS (kind -> { scene, consts }), GLOWS and glowTransform. It builds every scene as
 * the film does and then runs the page's one clock, a requestAnimationFrame loop that does nothing but draw(t): each card has
 * its own time, which loops over `own` seconds, a rate (1, or 0.35 in Zeitlupe) and a ground time, which only grows. The
 * ground is the film's, its camera at rest. With `?bench` the clock draws 120 frames per card (after a few warm-up draws, for
 * the shaders), each with a 1 pixel readPixels behind it that waits for the GPU, reports ms per frame and stops.
 */
async function run(cfg, deps) {
    const { THREE, PATTERNS, GLOWS, glowTransform } = deps;
    // the ground's camera (ground.mjs: the centre less (960, 540), the zoom, the pans so far): the stage's resting frame
    const STILL = { x: 0, y: 0, z: 1, pan: 0 };
    const SLOW = 0.35;
    const WARM = 5;
    const FRAMES = 120;
    const LIMIT = 5;
    const cards = await Promise.all(
        cfg.scenes.map(async (s) => {
            const at = (name) => document.getElementById(`${s.id}-${name}`);
            const card = {
                ...s,
                view: at('view'),
                time: at('time'),
                restart: at('restart'),
                slow: at('slow'),
                clouds: GLOWS.map((_, i) => at(`glow${i}`)),
                scene: null,
                gl: null,
                t: 0,
                ground: 0,
                rate: 1,
                fresh: false,
                ms: []
            };
            const canvas = at('gl');
            const pattern = PATTERNS[s.kind];
            try {
                card.scene = await pattern.scene(THREE, canvas, s.data, pattern.consts);
                card.gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
            } catch (e) {
                console.error(e);
                card.time.textContent = `error: ${e && e.message}`;
            }
            return card;
        })
    );
    const live = cards.filter((c) => c.scene);
    if (!live.length) return;
    // the stage is 1920 px wide; a card shows it scaled to the card's width
    const fit = () => live.forEach((c) => c.view.style.setProperty('--k', String(c.view.clientWidth / 1920)));
    fit();
    window.addEventListener('resize', fit);
    for (const c of live) {
        c.restart.addEventListener('click', () => {
            c.fresh = true;
        });
        c.slow.addEventListener('click', () => {
            c.rate = c.rate === 1 ? SLOW : 1;
            c.slow.setAttribute('aria-pressed', String(c.rate !== 1));
        });
    }

    const bench = new URLSearchParams(location.search).has('bench');
    const pixel = new Uint8Array(4);
    let frame = -WARM;
    let last = null;
    const tick = (now) => {
        // a throttled tab gives one late frame: not a jump of seconds. A frame stamped before the one it follows (the first
        // callback's stamp can lie before the performance.now() of the direct call) stands still, it does not run time backwards
        const dt = last === null ? 0 : Math.max(0, Math.min((now - last) / 1000, 0.25));
        last = now;
        if (bench) {
            for (const c of live) {
                const t0 = performance.now();
                c.scene.draw(frame < 0 ? 0 : (c.own * frame) / (FRAMES - 1));
                if (c.gl) c.gl.readPixels(0, 0, 1, 1, c.gl.RGBA, c.gl.UNSIGNED_BYTE, pixel);
                if (frame >= 0) c.ms.push(performance.now() - t0);
            }
            if (++frame === FRAMES) {
                const round = (n) => Math.round(n * 100) / 100;
                const report = live.map((c) => ({
                    id: c.id,
                    frames: c.ms.length,
                    avg: round(c.ms.reduce((a, b) => a + b, 0) / c.ms.length),
                    max: round(Math.max(...c.ms))
                }));
                window.__bench = report;
                report.forEach((r, i) => {
                    live[i].time.textContent =
                        `${r.avg.toFixed(2)} ms per frame (max ${r.max.toFixed(2)}, ${r.frames} frames)${r.avg > LIMIT ? `, over the ${LIMIT} ms limit` : ''}`;
                });
                console.log(`bench ${JSON.stringify(report)}`);
                return;
            }
        } else
            for (const c of live) {
                c.t = c.fresh ? 0 : c.own > 0 ? (c.t + dt * c.rate) % c.own : 0;
                c.fresh = false;
                c.ground += dt * c.rate;
                c.scene.draw(c.t);
                c.clouds.forEach((el, i) => {
                    el.style.transform = glowTransform(GLOWS[i], STILL, c.ground);
                });
                c.time.textContent = `${c.t.toFixed(2)} / ${c.own.toFixed(2)} s`;
            }
        requestAnimationFrame(tick);
    };
    tick(performance.now());
    window.__ready = true;
}

const CSS = `${FONTS}
*{box-sizing:border-box}
html{background:#05080f}
body{margin:0;padding:24px 16px 48px;font:14px/1.4 'Inter Prism',system-ui,sans-serif;color:#f1f5f9}
h1{margin:0 0 4px;font-size:20px;font-weight:700}
.lede{margin:0 0 20px;color:#94a3b8}
main{display:flex;flex-wrap:wrap;gap:24px}
.card{width:min(100%,960px)}
.view{position:relative;aspect-ratio:16/9;overflow:hidden;border-radius:10px;background:#080d19;box-shadow:0 0 0 1px rgb(241 245 249 / 10%)}
.stage{position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden;transform-origin:0 0;transform:scale(var(--k,.5))}
.glow{position:absolute}
.h-gl{position:absolute;left:0;top:0;width:1920px;height:1080px}
.bar{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px;padding:10px 2px}
.bar h2{margin:0;font-size:15px}
.cap{flex:1 1 200px;margin:0;color:#94a3b8}
.time{font:12px 'JBM Prism',ui-monospace,monospace;color:#94a3b8;font-variant-numeric:tabular-nums}
button{padding:6px 12px;border:1px solid rgb(241 245 249 / 18%);border-radius:8px;background:#0f172a;color:#f1f5f9;font:inherit;cursor:pointer}
button:hover{border-color:#078bfa}
button:focus-visible{outline:2px solid #00cfea;outline-offset:2px}
button[aria-pressed=true]{border-color:#00cfea;background:#0c2a3d}`;

const card = (s) => {
    const cap = s.cap.replaceAll('**', '');
    return `    <article class="card">
      <div class="view" id="${s.id}-view"><div class="stage">
${GLOWS.map((g, i) => cloud(g, `${s.id}-glow${i}`)).join('\n')}
        <canvas id="${s.id}-gl" width="1920" height="1080" class="h-gl" role="img" aria-label="${esc(cap || s.id)}"></canvas>
      </div></div>
      <div class="bar">
        <h2>${esc(s.id)}</h2>
        <p class="cap">${esc(cap)}</p>
        <output class="time" id="${s.id}-time">0.00 / ${s.own.toFixed(2)} s</output>
        <button type="button" id="${s.id}-restart">Neu starten</button>
        <button type="button" id="${s.id}-slow" aria-pressed="false" title="0,35×">Zeitlupe</button>
      </div>
    </article>`;
};

/**
 * The sketch's page for `scenes` (`sketchScenes`'s), as text. Each pattern's `heroSource`, the very text of the film's
 * composition, sits in a scope of its own (two patterns may name a helper alike), the ground's source comes from ground.mjs,
 * and `run` is the page's only code of its own.
 */
export function sketchPage(film, scenes) {
    const kinds = new Map(scenes.map((s) => [s.kind, s.pattern]));
    const patterns = [...kinds].map(([kind, pattern]) => `${scriptJson(kind)}: (() => {\n${heroSource(pattern)}\nreturn { scene: SCENE, consts: CONSTS };\n})()`);
    const cfg = { scenes: scenes.map(({ id, kind, own, data }) => ({ id, kind, own, data })) };
    const module = [
        "import * as THREE from './assets/three.module.js';",
        `const PATTERNS = {\n${patterns.join(',\n')}\n};`,
        `const GLOWS = ${scriptJson(GLOWS)};`,
        String(glowTransform),
        String(run),
        `const CFG = ${scriptJson(cfg)};`,
        'run(CFG, { THREE, PATTERNS, GLOWS, glowTransform });'
    ].join('\n');
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ng-prism ${esc(film.id ?? '')}: hero sketches</title>
    <style>
${CSS}
    </style>
  </head>
  <body>
    <h1>ng-prism ${esc(film.id ?? '')}: hero sketches</h1>
    <p class="lede">The film's own scene code, over the film's ground. Add ?bench to the address to measure draw.</p>
    <main>
${scenes.map(card).join('\n')}
    </main>
    <script type="module">
${module}
    </script>
  </body>
</html>
`;
}

/**
 * Writes the sketch folder `out`: index.html, three.js, the fonts, the ng-prism mark and each scene's shots at the paths the scene's data name
 * (the layout of a build's project). Everything is checked first: a shot that was not lifted stops it before a file changes.
 * Returns { files, scenes }.
 */
export function writeSketch({ film, coords, only, out, liftDir = film.liftDir, patterns = PATTERNS }) {
    const scenes = sketchScenes({ film, coords, only, liftDir, patterns });
    rmSync(join(out, 'assets'), { recursive: true, force: true });
    const files = [];
    const put = (rel, write) => {
        const f = join(out, rel);
        mkdirSync(join(f, '..'), { recursive: true });
        write(f);
        files.push(f);
    };
    for (const f of ['three.module.js', 'three.core.js']) put(`assets/${f}`, (to) => copyFileSync(join(ROOT, 'node_modules/three/build', f), to));
    for (const f of ['inter-var.woff2', 'jbmono-var.woff2']) put(`assets/fonts/${f}`, (to) => copyFileSync(join(SKILL, 'assets/fonts', f), to));
    put(SYMBOL, (to) => copyFileSync(LOGO, to));
    for (const s of scenes) for (const shot of s.shots) put(shot.url, (to) => copyFileSync(shot.file, to));
    put('index.html', (to) => writeFileSync(to, sketchPage(film, scenes)));
    return { files, scenes };
}

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.woff2': 'font/woff2'
};

/**
 * Serves `dir` on 127.0.0.1:`port` with Node's own http, nothing outside the folder. Resolves { server, url }; a port that is
 * taken is refused with a message that says so (this tool never looks for another one: 4400 and 4401 are the maintainer's).
 */
export function serve(dir, port = PORT) {
    const root = resolve(dir);
    const server = createServer((req, res) => {
        const send = (status, body, type = 'text/plain; charset=utf-8') => {
            res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
            res.end(body);
        };
        let path;
        try {
            path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
        } catch {
            return send(400, 'bad request');
        }
        // a NUL is no part of a file name, and readFile throws on it in this handler, which would end the process
        if (path.includes('\0')) return send(400, 'bad request');
        const file = resolve(root, `.${path.endsWith('/') ? `${path}index.html` : path}`);
        if (file !== root && !file.startsWith(root + sep)) return send(403, 'forbidden');
        readFile(file, (err, body) => (err ? send(404, 'not found') : send(200, body, TYPES[extname(file)] ?? 'application/octet-stream')));
    });
    return new Promise((ok, fail) => {
        server.once('error', (e) =>
            fail(e.code === 'EADDRINUSE' ? new Error(`port ${port} is in use (see lsof -i :${port}): is another sketch running? Stop it first`) : e)
        );
        server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` }));
    });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const flags = args.filter((a) => a.startsWith('--'));
    const [name, ...only] = args.filter((a) => !a.startsWith('--'));
    if (!name || flags.some((f) => f !== '--no-open')) {
        console.error('usage: node sketch.mjs <film> [scene…] [--no-open]');
        process.exit(2);
    }
    try {
        const p = paths(name);
        // the port first: a sketch that cannot be served is not worth writing over the one that is
        const { url } = await serve(p.sketch, PORT);
        const film = await loadFilm(name);
        const coords = existsSync(p.coords) ? JSON.parse(readFileSync(p.coords, 'utf8')) : undefined;
        const { scenes } = writeSketch({ film, coords, only, out: p.sketch });
        console.log(`${scenes.map((s) => s.id).join(', ')}: ${p.sketch}`);
        console.log(`${url}  (add ?bench to measure draw; Ctrl-C stops the server)`);
        if (!flags.includes('--no-open'))
            spawn('open', [url], { stdio: 'ignore', detached: true })
                .on('error', () => console.error(`could not run open: open ${url} yourself`))
                .unref();
    } catch (e) {
        console.error(e.message);
        process.exit(1);
    }
}
