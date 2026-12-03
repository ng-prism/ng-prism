// The film's space: how two neighbouring scenes meet. A camera pan lets them overlap for PAN.dur seconds while the camera
// travels along a rail: the leaving scene slides out to the left, the next one in from the right, and both are pulled back
// and turned a little on the way, deepest halfway. Only numbers live here; the tweens and the moving background are built
// from them elsewhere.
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
 * entered with `from`; without it the scene after the title is cut in and every other one panned to. A scene's `out` is
 * the next one's `in`.
 */
export function edges(scenes) {
    const into = scenes.map((s, i) => (i === 0 ? 'none' : (s.from ?? (scenes[i - 1].kind === 'title' ? 'cut' : 'pan'))));
    return into.map((entry, i) => ({ in: entry, out: into[i + 1] ?? 'none' }));
}
