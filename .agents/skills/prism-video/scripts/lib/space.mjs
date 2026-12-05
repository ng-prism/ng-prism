// The film's space: how two neighbouring scenes meet. A camera pan lets them overlap for PAN.dur seconds while the camera
// travels along a rail: the leaving scene slides out to the left, the next one in from the right, and both are pulled back
// and turned a little on the way, deepest halfway. The poses and `travel`, which lays a scene's pans as tweens, live here;
// the moving background is built from them elsewhere.
import { n2 } from './look.mjs';

// dur: seconds of a pan; gap: px between two scenes on the rail; pull: px a scene is pulled back at the deepest;
// yaw: degrees it turns then; persp: the perspective (px) around the stage's centre
export const PAN = { dur: 1.05, gap: 1800, pull: 900, yaw: 7, persp: 2200 };

// How a scene may be entered. `none` is only the first scene's way in and the last scene's way out.
export const FROM = ['pan', 'handover', 'cut'];

// GSAP's power3.inOut, which the pans are tweened with
export const ease = (p) => (p < 0.5 ? 8 * p ** 4 : 1 - 8 * (1 - p) ** 4);

// n2 rounds a sine that should be 0 to -0, which deep-equals nothing
const flat = (n) => n2(n) + 0;

/**
 * The pose of a scene at progress e (0 to 1, eased) of a pan: it leaves ('out', from the stage to the left) or arrives
 * ('in', from the right onto the stage). The pull and the turn follow sin(π·e): nil at both ends, deepest halfway.
 */
export function panPose(e, dir) {
    const swing = Math.sin(Math.PI * e);
    const x = dir === 'out' ? -PAN.gap * e : PAN.gap * (1 - e);
    return { x: flat(x), z: flat(-PAN.pull * swing), ry: flat(-PAN.yaw * swing) };
}

/**
 * How each scene is entered and left: { in, out }[] with 'pan' | 'handover' | 'cut' | 'none'. A scene says how it is
 * entered with `from`; without it the scene after the title is cut in, and so is a scene with `scan` (the styleguide builds
 * from nothing there, which a pan's window would already be), and every other one is panned to. A scene's `out` is the
 * next one's `in`.
 */
export function edges(scenes) {
    const into = scenes.map((s, i) => (i === 0 ? 'none' : (s.from ?? (scenes[i - 1].kind === 'title' || s.scan ? 'cut' : 'pan'))));
    return into.map((entry, i) => ({ in: entry, out: into[i + 1] ?? 'none' }));
}

// A scene without edges (a unit test, an old caller) has no pan to lay.
export const STILL = Object.freeze({ in: 'none', out: 'none' });

// Seconds after its start that a scene stands: its pan in has landed. Its own time (film.mjs's times, the caption, the
// camera, the voice line) is counted from there.
export const standsAt = (edges = STILL) => (edges.in === 'pan' ? PAN.dur : 0);

// Seconds a scene of `dur` has between standing and its pan out starting: what is left of it once the pan in has landed and
// before the camera leaves. What a scene has to have done by then (a hero's landing, its slab gone, its matrix unfolded) must fit
// in it: the guard of every pattern that lands in the window.
export const room = (edges = STILL, dur) => dur - standsAt(edges) - (edges.out === 'pan' ? PAN.dur : 0);

// A pan is tweened as STEPS straight segments between samples of panPose: the same samples for both scenes, so the
// leaving and the arriving one stay exactly PAN.gap apart on every segment.
const STEPS = 12;
const SEGMENT = Math.round((PAN.dur / STEPS) * 1e4) / 1e4;
const sample = (k, dir) => {
    const { x, z, ry } = panPose(ease(k / STEPS), dir);
    return { x, z, rotationY: ry };
};
const sweep = (dir) => Array.from({ length: STEPS }, (_, i) => ({ ...sample(i + 1, dir), duration: SEGMENT, ease: 'none' }));

/**
 * Lays a scene's camera pans on `sel`, the element that carries the scene inside `.persp`: the pan in from 0 when the
 * scene is entered by one, the pan out from `dur - PAN.dur` when it is left by one. A handover, a cut or no edge lays
 * no pan. The caption and its scrim (`#<id>-cap`, `#<id>-scrim`, which do not travel) fade 0.2 s before the pan out
 * begins, or before the end of the scene without one, unless `caption` is false. The pan out carries the pan's one
 * whoosh: the arriving scene is silent.
 * Pans belong to the scene as a whole, so they are laid from its start (`tl.abs`, `s.abs`), not from when it stands.
 * edges: { in, out } of `edges`; tl, s: the scene's `stage`.
 */
export function travel(tl, s, sel, id, dur, edges = STILL, { caption = true } = {}) {
    const whole = tl.abs;
    if (edges.in === 'pan') whole.ft(sel, sample(0, 'in'), { keyframes: sweep('in') }, 0);
    const out = edges.out === 'pan';
    const at = out ? dur - PAN.dur : dur;
    if (caption) for (const part of ['cap', 'scrim']) whole.ft(`#${id}-${part}`, { opacity: 1 }, { opacity: 0, duration: 0.18, immediateRender: false }, at - 0.2);
    if (!out) return;
    whole.ft(sel, sample(0, 'out'), { keyframes: sweep('out'), immediateRender: false }, at);
    s.abs.add('whoosh', at, 0.4);
}
