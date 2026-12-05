// The runtime of the hero scenes: a three.js picture inside a HyperFrames composition. A scene of this kind is a pattern (a
// file of its own in this folder, registered in index.mjs) plus the data a film gives it; the pattern's browser code is
// written into the composition as source, so the page runs exactly the functions the tests run. HyperFrames seeks frames out
// of order, so the page draws only from the time of a seek (`hf-seek`, `e.detail.time`) and from nothing else.
/* global document, window, THREE, CONSTS, SCENE -- start() runs in the composition's module, which heroModule() writes */
import { stage } from '../beats.mjs';
import { capHtml, esc } from '../look.mjs';
import { STILL, standsAt, travel } from '../space.mjs';
import { caption, composition } from '../timeline.mjs';

/**
 * A hero pattern, as index.mjs's PATTERNS holds it under its name (the `kind` of the scenes that use it):
 *   {
 *     name,
 *     consts: object        plain JSON for the browser code: sizes, timings, colours, shader sources
 *     pure: Function[]      the helpers `scene` calls, which the tests call too (`camera`, when the scene uses it)
 *     scene: Function       async (THREE, canvas, data, consts) => { draw(t), camera?(t) }: builds once, then draws any t
 *     shots(spec): string[] the shots the pattern needs, 'build/name' each, lifted with the "shot" step (shots.mjs)
 *     data(spec, ctx): object   the scene's data, JSON, from the film's spec; ctx.shot(ref) is { url, file, ... } of a shot
 *     camera?: Function     (t, data, consts) => { cx, cy, z }
 *     sfx?: Function        (spec, consts) => { name, at, volume, dur? }[]: the scene's own sounds
 *   }
 * `pure` and `scene` are written into the page as their source (`String(fn)`), so each is a named `function` declaration that
 * uses nothing but its arguments, `THREE`, `Math` and the other `pure` functions. `draw(t)` is a pure function of the scene's
 * own time: no `Math.random` (hash an index), no requestAnimationFrame, no clock. It draws on a transparent canvas (`alpha:
 * true`, clear alpha 0), because the film's ground shows through: a hero paints no ground of its own.
 *
 * A pattern whose camera moves has `camera`: the same function in the page (the scene places its view by it) and in the build,
 * which hands it to the film's ground so the clouds follow. It is one of `pure` (`heroSource` refuses a camera that is not, as the
 * page and the ground would follow two). `t` is the scene's own time, in seconds after it stands; the
 * result is the stage's centre in px, and its zoom. Keep z >= 1: below 1 the clouds' wrap seam shows as a sliver.
 *
 * Besides its shots a pattern may use what every project of a film has: the film's fonts (look.mjs `FONTS`, which the page declares:
 * 'Inter Prism' and 'JBM Prism') and the ng-prism mark at look.mjs `SYMBOL` ('assets/img/symbol.png'), which the build and the
 * sketch both write into the project, so the same path is there in both. A pattern names it in its `data` (nothing of `ctx` is needed).
 *
 * A pattern with sounds of its own (typing, say) has `sfx`: the sounds as `{ name, at, volume, dur? }`, `name` a file of the
 * film's sound effects, `at` in the scene's own time (seconds after it stands, like every time of a scene's spec) and `dur` how
 * long it plays, as the `s.add(name, at, volume, dur)` of the beats take them. The hook is asked after `data`, with the scene's
 * spec (its `edges` too) and the pattern's consts; the runtime lays the sounds on the scene's own timeline, so a pan in shifts
 * them like it shifts every other scene's. A pattern without `sfx` brings no sounds of its own (the pans' whoosh is the runtime's).
 */

/**
 * The scene's own time at film time `time`, for a clip that begins at film time `from` and lasts `dur`: held at 0 before it
 * and at `dur` after it. A seek that jumps before or past the clip gets the clip's edge, never nothing.
 */
export function localTime(time, from, dur) {
    return Math.min(Math.max(time - from, 0), dur);
}

/** JSON for inside a script element: no `<` that could close it, no `<!--` that could swallow it. */
export const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

/**
 * Wires the scene to HyperFrames, in the page. cfg: { id, stands, own, data }. The scene is built once behind
 * `window.__hf.buildReady`, then drawn in the `hf-seek` listener at its own time: the film's time less the host's
 * `data-start` and less the seconds a pan in takes (`stands`), held to the `own` seconds it has after that. The same clamp the
 * ground's camera path uses (ground.mjs `cameraPath`), so canvas and ground agree. A seek before the build waits for it.
 */
export function start(cfg) {
    const canvas = document.getElementById(`${cfg.id}-gl`);
    const host = document.getElementById(cfg.id);
    const from = (Number(host && host.getAttribute('data-start')) || 0) + cfg.stands;
    let built = null;
    let want = 0;
    const ready = SCENE(THREE, canvas, cfg.data, CONSTS).then((scene) => {
        built = scene;
        built.draw(want);
    });
    window.__hf = window.__hf || {};
    window.__hf.buildReady = window.__hf.buildReady || {};
    window.__hf.buildReady[`hero-${cfg.id}`] = ready;
    window.addEventListener('hf-seek', (e) => {
        want = localTime(e.detail.time, from, cfg.own);
        if (built) built.draw(want);
        else e.detail.waitUntil(ready);
    });
}

// what the module declares itself
const TAKEN = new Set(['THREE', 'CONSTS', 'SCENE', 'CFG', 'start', 'localTime']);

// A function the page can name: `String(fn)` of a declaration is `function name(...) {...}`; of an arrow function, a method or
// an anonymous one it is not, and the page could not call it by its name.
function declared(pattern, fn, what) {
    const head = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/.exec(String(fn));
    if (!head || head[1] !== fn.name)
        throw new Error(
            `pattern '${pattern.name}': ${what} must be a named function declaration: the page writes its source, and an arrow function or a method has no name there (got ${String(fn).slice(0, 40)}...)`
        );
    if (/<\/script/i.test(String(fn))) throw new Error(`pattern '${pattern.name}': function '${fn.name}' writes '</script', which would end the page's script`);
    return String(fn);
}

/**
 * The pattern's own part of a hero page: its consts, its `pure` functions and its `scene` as source. The film's composition
 * and a sketch of the pattern both run this very text, so what the sketch shows is what the film renders.
 */
export function heroSource(pattern) {
    if (typeof pattern.scene !== 'function') throw new Error(`pattern '${pattern.name}': scene must be a function`);
    const seen = new Set();
    const pure = pattern.pure.map((fn) => {
        const source = declared(pattern, fn, 'a pure function');
        if (TAKEN.has(fn.name)) throw new Error(`pattern '${pattern.name}': '${fn.name}' is taken by the runtime, rename the function`);
        if (seen.has(fn.name)) throw new Error(`pattern '${pattern.name}': '${fn.name}' is listed twice`);
        seen.add(fn.name);
        return source;
    });
    // the build hands the ground `pattern.camera`, the page places its view by the `camera` among `pure`: they have to be one function
    if (pattern.camera && !pattern.pure.includes(pattern.camera))
        throw new Error(
            `pattern '${pattern.name}': camera '${pattern.camera.name}' is not one of its pure functions, so the page would follow another camera than the film's ground: list it in pure`
        );
    return [`const CONSTS = ${scriptJson(pattern.consts)};`, ...pure, `const SCENE = ${declared(pattern, pattern.scene, 'scene')};`].join('\n');
}

/** The composition's module: three.js from the project's assets, the pattern, `localTime`, `start`, and the call. */
export function heroModule(pattern, cfg) {
    return [
        "import * as THREE from './assets/three.module.js';",
        heroSource(pattern),
        String(localTime),
        String(start),
        `const CFG = ${scriptJson(cfg)};`,
        'start(CFG);'
    ].join('\n');
}

// The sounds a pattern's `sfx` gives for a scene, checked: each has a file name, a time of the scene's own (0 or more), a volume
// and, if it has one, a length above 0. A pattern without the hook gives none.
function soundsOf(pattern, spec) {
    if (!pattern.sfx) return [];
    const sounds = pattern.sfx(spec, pattern.consts);
    const bad = (why) => new Error(`scene '${spec.id}': pattern '${pattern.name}' sfx must give [{ name, at, volume, dur? }]: ${why}`);
    if (!Array.isArray(sounds)) throw bad(`got ${typeof sounds}`);
    for (const sound of sounds) {
        if (typeof sound?.name !== 'string' || !sound.name) throw bad('a sound has no name');
        if (!Number.isFinite(sound.at) || sound.at < 0) throw bad(`'${sound.name}' needs at, its time in the scene's own time (0 or more)`);
        if (!Number.isFinite(sound.volume) || sound.volume < 0) throw bad(`'${sound.name}' needs volume`);
        if (sound.dur !== undefined && !(Number.isFinite(sound.dur) && sound.dur > 0)) throw bad(`'${sound.name}': dur must be above 0`);
    }
    return sounds;
}

/**
 * A hero scene: a canvas of the stage's size in the element that carries the scene through its pans, the caption from 0.3 s
 * after the scene stands, and the module that draws. spec: { id, dur, cap, edges?, ...the pattern's own }; ctx is what the
 * pattern's `data` gets. Returns { html, sfx, camera }: `sfx` is the scene's sounds ([file, at, volume, dur?][] in the scene's
 * time from its start: the pattern's own (`sfx`) and the pan's whoosh), `camera(t)` is the pattern's camera for the film's ground
 * (undefined for a pattern whose camera rests), asked with the scene's own time.
 */
export function heroComposition(pattern, spec, ctx) {
    const { id, dur, cap, edges = STILL } = spec;
    if (typeof cap !== 'string' || !cap) throw new Error(`scene '${id}': a hero scene needs a cap, its caption`);
    const { tl, s, own } = stage(edges, dur);
    const data = pattern.data(spec, ctx);
    for (const sound of soundsOf(pattern, spec)) s.add(sound.name, sound.at, sound.volume, sound.dur);
    const style = '.h-gl{position:absolute;left:0;top:0;width:1920px;height:1080px}';
    const body = `    <div class="persp"><div class="fill" id="${id}-enter" data-layout-ignore>
      <canvas id="${id}-gl" width="1920" height="1080" class="h-gl" role="img" aria-label="${esc(cap.replaceAll('**', ''))}"></canvas>
    </div></div>
    ${capHtml(id, cap)}`;
    travel(tl, s, `#${id}-enter`, id, dur, edges);
    caption(tl, id, 0.3);
    const module = heroModule(pattern, { id, stands: standsAt(edges), own, data });
    const camera = pattern.camera && ((t) => pattern.camera(t, data, pattern.consts));
    return { html: composition({ id, dur, style, body, tl, module }), sfx: s.list, camera };
}
