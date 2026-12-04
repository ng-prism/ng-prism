// The hero pattern `lens`, "Prisma as a lens" (the maintainer's approved draft, idea-lens.js): a cut slab of glass glides over
// the styleguide's window and shows, through itself, the same canvas simulated, first as someone with deuteranopia sees it, then
// in forced colours. Before and after in one picture, side by side. The pictures are one page captured with and without each
// simulation, so they line up pixel for pixel; one fragment shader composes window, slab, bevel, shadows and the pill that
// names the simulation. The window is the app window, drawn with the look the patterns share (window.mjs): its edge, its 1 px
// ring and its shadow, so a handover from or to an app beat is not seen.
//
// A scene of this kind:
//   { id, kind: 'lens', dur, base: 'build/name', sims: { shot: 'build/name', label }[], cam: { t, cx, cy, z, hold?, drift? }[], cap }
//   base   the shot of the styleguide's window as it is, lifted with a "shot" step
//   sims   the simulations the slab shows, in order (1 to 4): the same page with the simulation on (same size as `base`, which
//          `data` checks), and the pill's label for it, up to 24 characters. The slab shows the first from the moment it
//          rests; one switch follows another every 2 s, a line of light crossing the slab with the next simulation behind it
//   cam    the picture's camera, keys that mean what an app beat's `cam` keys mean (beats.mjs): each key holds (`hold`), then the
//          camera eases (GSAP power3.inOut) to the next key by that key's `t`; after the last, `drift: [dx, dy, dz]` runs on in a
//          straight line. `t` is the scene's own time, which starts when the scene stands. The draft's is { t: 0, hold: 0.5 } at
//          (960, 540, 1), then { t: 2.5 } at (1061, 438, 1.55): the whole window, then one push onto the cards. (The draft eased
//          that push with a cubic, a key's power3.inOut is a quartic: the same move, a little slower to start and to settle)
//   dur    long enough for the slab to have gone: 8.6 s after the scene stands for two simulations (the draft's 9 s), 2 s more for
//          each further one; what is left it holds, the plain window under the camera's last key
// The timings are the draft's: the slab slides in 0.8 to 3.0 s, rests while it drifts on, is gone 1.1 s after it starts to leave;
// the first wipe starts at 4.5 s and runs 0.8 s. The pill comes up under the slab at 2.3 s, swaps its label inside each wipe and
// goes just before the slab does. The caption is the film's, over the lower third: the draft's own caption, its glows and its
// fade at the end of the loop are not here.
//
// The ground is the film's: the window and the slab are drawn on the transparent canvas with no fill of their own. The camera
// (`camera`) is both the picture's own framing (the stage is drawn through it, window and slab in the same view) and the one the
// build hands the film's ground, so the clouds follow it. A lens that a pan brings in (`edges.in === 'pan'`) has its window from
// the first frame, where one that is cut or handed in fades it in from nothing as the draft does.
//
// The pill is painted on a 2D canvas (the film's fonts) and mapped onto the stage by the same shader, so one draw makes a frame.
/* global document, Path2D -- the scene paints the pill on a canvas of the page */
import { n2 } from '../look.mjs';
import { PAN, standsAt } from '../space.mjs';
import { closeSync, openSync, readSync } from 'node:fs';
import { BOX, CSS_SHADOW, H, LANDED, W, clamp01, lerp, p2InOut, seg } from './window.mjs';

const MAX_SIMS = 4;
const MAX_LABEL = 24;
// the styleguide's canvas starts this far right of and below the window's corner: the sidebar and the header stay the base picture
const CANVAS = { x: 280, y: 72 };

const VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

// One plane over the stage, one shader. Everything is in stage px (1920 x 1080, y down) through the camera `uCam` (centre, zoom).
// The window is the shared landed window; the slab is the draft's: a parallelogram with rounded corners whose bevel bends the
// picture and splits it into the spectrum at the rim, lit from the top left; the flat top shows the simulation exactly.
const FRAG = `
    uniform sampler2D uBase, uA, uB, uPill;
    uniform vec2 uRes, uPillAt;
    uniform vec3 uCam;
    uniform vec4 uLens, uPillRect;
    uniform float uSk, uR, uWipe, uOn, uSheen, uTilt, uFade, uPillK, uPillOn;
    ${BOX}
    ${CSS_SHADOW}
    ${LANDED}

    // a parallelogram (y up, the top edge shifted right by sk), after Inigo Quilez
    float sdPar(vec2 p, float wi, float he, float sk) {
      vec2 e = vec2(sk, he);
      p = (p.y < 0.0) ? -p : p;
      vec2 w = p - e; w.x -= clamp(w.x, -wi, wi);
      vec2 d = vec2(dot(w, w), -w.y);
      float s = p.x * e.y - p.y * e.x;
      p = (s < 0.0) ? -p : p;
      vec2 v = p - vec2(wi, 0.0); v -= e * clamp(dot(v, e) / dot(e, e), -1.0, 1.0);
      d = min(d, vec2(dot(v, v), wi * he - abs(s)));
      return sqrt(d.x) * sign(-d.y);
    }
    float lensSd(vec2 p) { vec2 q = p - uLens.xy; q.y = -q.y; return sdPar(q, uLens.z - uR, uLens.w - uR, uSk) - uR; }
    // where the stage's point p lies in a picture of the window, 0 to 1 across it, top left first
    vec2 wuv(vec2 p) { return (p - vec2(${(1920 - W) / 2}.0, ${(1080 - H) / 2}.0)) / vec2(${W}.0, ${H}.0); }
    // a texture is stored bottom row first
    vec3 tex(sampler2D t, vec2 uv) { return texture2D(t, vec2(uv.x, 1.0 - uv.y)).rgb; }
    // the slab's x across its width, -1 to 1, parallel to its slanted sides
    float across(vec2 p) { vec2 q = p - uLens.xy; return (q.x + q.y / uLens.w * uSk) / uLens.z; }
    // the simulation only touches the canvas; the header and the sidebar stay the base picture
    vec3 sim(vec2 p) {
      vec2 uv = wuv(p);
      float b = 1.0 - smoothstep(uWipe - 0.004, uWipe + 0.004, across(p));
      float canvas = step(${CANVAS.x}.0 / ${W}.0, uv.x) * step(${CANVAS.y}.0 / ${H}.0, uv.y);
      return mix(tex(uBase, uv), mix(tex(uA, uv), tex(uB, uv), b), canvas);
    }

    void main() {
      vec2 s = vec2(gl_FragCoord.x / uRes.x * 1920.0, (1.0 - gl_FragCoord.y / uRes.y) * 1080.0);
      vec2 p = uCam.xy + (s - vec2(960.0, 540.0)) / uCam.z;
      // one screen pixel, in stage px
      float px = 1920.0 / uRes.x / uCam.z;

      // the app window as an app beat has it: the edge, the ring and the shadow of window.mjs (its centre is the stage's, y up)
      vec2 pw = vec2(p.x - 960.0, 540.0 - p.y);
      vec4 win = landedEdge(tex(uBase, wuv(p)), box(pw, windowHalf, 12.0), pw, windowHalf, 1.0);
      vec4 under = vec4(win.rgb * win.a, win.a) + vec4(0.0, 0.0, 0.0, cssShadow(pw, windowHalf)) * (1.0 - win.a);

      float d = lensSd(p);
      // the slab's shadow, down and to the right of it
      float ls = 0.36 * uOn * (1.0 - smoothstep(-8.0, 44.0, lensSd(p - vec2(16.0, 24.0))));
      under = under * (1.0 - ls) + vec4(0.0, 0.0, 0.0, ls);

      vec4 frame = under;
      // Only the slab and its rim need the rest: outside it the slab's share (inL) is 0, and the picture is fetched in here alone,
      // so the pixels round the slab, nearly all of them, cost no more than the window.
      if (uOn > 0.0 && d < 4.0) {
        // inside the slab
        float bevel = 10.0;
        vec2 e = vec2(0.75, 0.0);
        vec2 n = vec2(lensSd(p + e.xy) - lensSd(p - e.xy), lensSd(p + e.yx) - lensSd(p - e.yx));
        n = n / max(length(n), 1e-4);
        float b = clamp(-d / bevel, 0.0, 1.0);
        float facet = 1.0 - smoothstep(bevel - px, bevel, -d);
        // the bevel bends the picture and splits it a little into the spectrum at the rim; the flat top shows it exactly
        vec2 off = n * pow(1.0 - b, 1.5) * 7.0;
        float disp = pow(1.0 - b, 2.0) * 3.0;
        vec3 c = vec3(sim(p - off - n * disp).r, sim(p - off).g, sim(p - off + n * disp).b);
        float content = 1.0 - smoothstep(-px * 0.5, px * 0.5, box(p - off - vec2(960.0, 540.0), windowHalf, 12.0));
        vec4 C = vec4(c * content, content);
        // over the ground the slab is clear: a breath of light, so it still reads as a thing
        C += vec4(vec3(0.85, 0.92, 1.0) * 0.045, 0.045) * (1.0 - content);
        // light from the top left on a chamfer: facets facing it brighten, the others darken
        vec3 L = normalize(vec3(-0.55 - uTilt, 0.62, 0.58));
        vec3 N = normalize(mix(vec3(0.0, 0.0, 1.0), vec3(n.x, -n.y, 1.15), facet));
        float shade = dot(N, L) - L.z;
        vec3 lit = vec3(max(shade, 0.0)) * 0.12;
        C.rgb = C.rgb * (1.0 + 0.55 * shade) + lit;
        C.a = max(C.a, max(shade, 0.0) * 0.3);
        // the brand's spectrum along the bevel, cyan on the left to violet on the right
        float hx = clamp(across(p) * 0.5 + 0.5, 0.0, 1.0);
        vec3 tint = mix(mix(vec3(0.0, 0.81, 0.92), vec3(0.03, 0.55, 0.98), clamp(hx * 2.0, 0.0, 1.0)), vec3(0.64, 0.05, 0.94), clamp(hx * 2.0 - 1.0, 0.0, 1.0));
        C.rgb += tint * facet * (1.0 - b) * 0.2;
        C.a = max(C.a, facet * (1.0 - b) * 0.2);
        // the cut: a crisp line where the chamfer meets the top, and the outer rim
        float cut = (1.0 - smoothstep(0.0, px * 1.1, abs(d + bevel))) * (0.16 + 0.3 * max(dot(vec2(n.x, -n.y), normalize(vec2(-0.65, 0.75))), 0.0));
        float rim = (1.0 - smoothstep(0.0, px * 1.4, abs(d + px * 0.7))) * 0.45;
        C.rgb += vec3(cut + rim);
        C.a = max(C.a, cut + rim);
        // a soft sheen across the top, as if it caught a light; it travels as the slab moves
        vec2 q = p - uLens.xy;
        C.rgb += vec3(0.035) * exp(-pow((q.x * 0.8 + q.y * 0.6 - uSheen) / 95.0, 2.0)) * (1.0 - facet) * C.a;
        // the switch: a line of light runs across the slab, the next simulation behind it
        float wl = exp(-pow((across(p) - uWipe) * uLens.z / 5.0, 2.0)) * step(-1.05, uWipe) * step(uWipe, 1.05);
        vec3 wc = mix(vec3(0.0, 0.81, 0.92), vec3(0.64, 0.05, 0.94), clamp(q.y / uLens.w * 0.5 + 0.5, 0.0, 1.0));
        C.rgb += wc * wl * 0.9;
        C.a = max(C.a, wl * 0.9);

        float inL = (1.0 - smoothstep(-px * 0.5, px * 0.5, d)) * uOn;
        frame = mix(under, C, inL);
      }
      // the pill, painted on a texture, over everything: its place and size are the pill's own px (y down, its corner the origin)
      vec2 tuv = ((s - uPillAt) / uPillK - uPillRect.xy) / uPillRect.zw;
      vec4 pill = texture2D(uPill, vec2(tuv.x, 1.0 - tuv.y));
      float pa = pill.a * uPillOn * step(0.0, min(tuv.x, tuv.y)) * step(max(tuv.x, tuv.y), 1.0);
      frame = vec4(pill.rgb * pa, pa) + frame * (1.0 - pa);
      gl_FragColor = frame * uFade;
    }`;

// ---------- the pure parts: the tests run these, and the page runs their source

function p3Out(x) {
    return 1 - Math.pow(1 - x, 3);
}

function p2In(x) {
    return x * x;
}

/** GSAP's power3.inOut (a quartic), the ease an app beat's camera keys are tweened with (space.mjs `ease`). */
function camEase(p) {
    return p < 0.5 ? 8 * p ** 4 : 1 - 8 * (1 - p) ** 4;
}

/** `v` rounded to hundredths, as beats.mjs rounds the numbers it writes into a timeline (look.mjs `n2`). */
function cents(v) {
    return Math.round(v * 100) / 100;
}

/**
 * The picture's camera at the scene's own time `t`, `{ cx, cy, z }`, from the spec's keys (`data.keys`, `data.own`): the arithmetic
 * of an app beat's `cam` keys, as the beat's tweens lay it (beats.mjs `camera`) and the ground follows it (ground.mjs `keyCam`),
 * and pinned equal to them by the tests. Each key's pose is the scene moved by (x, y) and scaled by z around the stage's top left;
 * a key holds, the pose eases (power3.inOut) to the next key's by that key's `t`, and after the last the drift runs straight on.
 */
function camera(t, data) {
    const keys = data.keys;
    const pose = (k) => ({ x: cents(960 - k.cx * k.z), y: cents(540 - k.cy * k.z), scale: cents(k.z * 10000) / 10000 });
    const moves = [];
    for (let i = 1; i < keys.length; i++) {
        const a = keys[i - 1];
        const from = a.t + (a.hold || 0);
        moves.push({ at: cents(from), dur: cents(keys[i].t - from), from: pose(a), to: pose(keys[i]), eased: true });
    }
    const last = keys[keys.length - 1];
    if (last.drift) {
        const from = last.t + (last.hold || 0);
        const span = data.own - from;
        const [dx, dy, dz] = last.drift;
        const to = pose({ cx: last.cx + dx * span, cy: last.cy + dy * span, z: last.z * (1 + dz * span) });
        moves.push({ at: cents(from), dur: cents(span), from: pose(last), to, eased: false });
    }
    let v = pose(keys[0]);
    for (const m of moves) {
        if (t < m.at) break;
        const p = m.dur > 0 ? Math.min(Math.max((t - m.at) / m.dur, 0), 1) : 1;
        const e = m.eased ? camEase(p) : p;
        v = { x: lerp(m.from.x, m.to.x, e), y: lerp(m.from.y, m.to.y, e), scale: lerp(m.from.scale, m.to.scale, e) };
    }
    return { cx: (960 - v.x) / v.scale, cy: (540 - v.y) / v.scale, z: v.scale };
}

/** When each of the `n - 1` switches between `n` simulations starts: the first at SWITCH.at, the others SWITCH.every apart. */
function switchTimes(n, consts) {
    return Array.from({ length: Math.max(n - 1, 0) }, (_, k) => consts.SWITCH.at + k * consts.SWITCH.every);
}

/** When the slab starts to leave: SWITCH.hold after the last wipe is over (a lens with one simulation waits as if it had two). */
function leaveAt(n, consts) {
    const { SWITCH } = consts;
    const last = n > 1 ? SWITCH.at + (n - 2) * SWITCH.every : SWITCH.at;
    return last + SWITCH.dur + SWITCH.hold;
}

/** Which simulation the slab is showing at `t`, as an index of `sims`: it steps up by one exactly at each switch time. */
function simAt(t, data) {
    let n = 0;
    for (const s of data.switches) if (t >= s) n++;
    return n;
}

/**
 * The slab's picture at `t`: the simulations `from` and `to` it is made of, the wipe's `line` across it (the draft's `uWipe`: from
 * -1.08 left of the slab to 1.08 right of it, the `to` behind the line, to its left; -2 when no wipe runs, and then both
 * simulations are the one showing). It never jumps: where a wipe ends, every pixel of the slab is the `to` picture, and so it is
 * after.
 */
function wipeAt(t, data, consts) {
    const k = simAt(t, data);
    if (!k) return { from: 0, to: 0, line: -2 };
    const start = data.switches[k - 1];
    if (t >= start + consts.SWITCH.dur) return { from: k, to: k, line: -2 };
    return { from: k - 1, to: k, line: lerp(-1.08, 1.08, p2InOut(seg(t, start, consts.SWITCH.dur))) };
}

/**
 * How far the pill's label has gone through the switches, 0 to `n - 1`: each swap runs LABEL.after into its wipe, LABEL.dur long.
 * Label `i` shows at the weight 1 - |position - i|.
 */
function labelAt(t, data, consts) {
    let shown = 0;
    for (const s of data.switches) shown += seg(t, s + consts.LABEL.after, consts.LABEL.dur);
    return shown;
}

/** The slab's opacity: it is there from ENTER.at, in ON seconds. */
function slabOn(t, consts) {
    return seg(t, consts.ENTER.at, consts.ON);
}

/** The window's opacity: out of nothing in FADE seconds, or there from the first frame when a pan carries it in. */
function opacityAt(t, data, consts) {
    return data.panned ? 1 : seg(t, 0, consts.FADE);
}

/**
 * The slab at `t` (stage px, y down): it slides in from beyond the left edge (ENTER), drifts on while it rests (to LEAVE.from by
 * `data.leave`) and leaves beyond the right edge. `v` is its speed as the light sees it: it leans the light a little while the
 * slab moves.
 */
function slab(t, data, consts) {
    const { ENTER, LEAVE, SLAB } = consts;
    const arrive = cents(ENTER.at + ENTER.dur);
    const x =
        t < arrive
            ? lerp(ENTER.from, ENTER.to, p3Out(seg(t, ENTER.at, ENTER.dur)))
            : t < data.leave
              ? lerp(ENTER.to, LEAVE.from, p2InOut(seg(t, arrive, data.leave - arrive)))
              : lerp(LEAVE.from, LEAVE.to, p2In(seg(t, data.leave, LEAVE.dur)));
    const v = t < arrive ? (1 - seg(t, ENTER.at, ENTER.dur)) * seg(t, ENTER.at, consts.LEAN_IN) : t > data.leave ? seg(t, data.leave, LEAVE.dur) : consts.LEAN_REST;
    return { x, y: SLAB.y, hw: SLAB.hw, hh: SLAB.hh, sk: SLAB.sk, r: SLAB.r, v };
}

/** How strongly the pill shows: it comes up at PILL.in and goes just before the slab leaves. */
function pillOn(t, data, consts) {
    const { PILL } = consts;
    return seg(t, PILL.in.at, PILL.in.dur) * (1 - seg(t, data.leave - PILL.out.before, PILL.out.dur));
}

/** Where the pill stands on the stage: its top left corner in screen px, and its scale. It hangs below the slab's bottom left corner. */
function pillPlace(t, data, consts) {
    const { PILL } = consts;
    const cam = camera(t, data);
    const L = slab(t, data, consts);
    return {
        x: (L.x - L.hw - L.sk + PILL.dx - cam.cx) * cam.z + 960,
        y: (L.y + L.hh + PILL.dy - cam.cy) * cam.z + 540,
        k: cam.z * PILL.scale
    };
}

/** A font as the canvas takes it. */
function fontOf(f) {
    return `${f.weight} ${f.size}px '${f.family}'`;
}

/** The width of `text` drawn letter by letter with `spacing` after each letter (letter-spacing, as the draft's CSS has it). */
function tracked(g, text, spacing) {
    let w = 0;
    for (const ch of text) w += g.measureText(ch).width + spacing;
    return w;
}

/**
 * The pill's layout on a 2D context `g` that has the film's fonts: the draft's padding, an 18 px eye, the key, and the widest
 * label (the labels stand on one another, so the pill is as wide as the widest). { w, kx, vx }: its width and where the key and
 * the label start (px from its left edge).
 */
function pillLayout(g, data, consts) {
    const { PILL, FONTS } = consts;
    g.font = fontOf(FONTS.key);
    const key = tracked(g, PILL.key, FONTS.key.size * PILL.track);
    g.font = fontOf(FONTS.value);
    const label = Math.max(...data.sims.map((s) => g.measureText(s.label).width));
    const kx = PILL.padL + PILL.icon + PILL.gap;
    const vx = kx + key + PILL.gap;
    return { w: Math.ceil(vx + label + PILL.padR), kx, vx };
}

/**
 * Paints the pill on a 2D context `g` (its canvas is the pill and PILL.pad on every side, times consts.S): the shadow and the ring
 * round a dark capsule, the eye, the key, and the label(s). `shown` is `labelAt`'s position: label i shows at 1 - |shown - i|, the
 * ones going and coming blurred as much as they are away (a canvas without a filter swaps by the opacity alone). `icon` is the
 * eye's outline (a Path2D of consts.EYE).
 */
function paintPill(g, data, consts, layout, shown, icon, blur) {
    const { S, PILL, FONTS, COLORS } = consts;
    const h = PILL.h;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, (layout.w + 2 * PILL.pad) * S, (h + 2 * PILL.pad) * S);
    g.setTransform(S, 0, 0, S, PILL.pad * S, PILL.pad * S);
    const capsule = (x, y, w, hh, r) => {
        g.beginPath();
        g.roundRect(x, y, w, hh, r);
    };
    // the shadow: a canvas's shadow is in canvas px, whatever the transform is
    g.save();
    g.shadowColor = COLORS.shadow;
    g.shadowBlur = PILL.shadow.blur * S;
    g.shadowOffsetY = PILL.shadow.y * S;
    g.fillStyle = '#000';
    capsule(0, 0, layout.w, h, h / 2);
    g.fill();
    g.restore();
    // a CSS box-shadow lies outside its box: what is under the capsule is cleared again
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    capsule(0, 0, layout.w, h, h / 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    // the ring, 1 px outside the capsule
    g.strokeStyle = COLORS.ring;
    g.lineWidth = 1;
    capsule(-0.5, -0.5, layout.w + 1, h + 1, h / 2 + 0.5);
    g.stroke();
    g.fillStyle = COLORS.pill;
    capsule(0, 0, layout.w, h, h / 2);
    g.fill();
    // the eye of lucide's `eye`, drawn in its 24 px box
    g.save();
    g.translate(PILL.padL, (h - PILL.icon) / 2);
    g.scale(PILL.icon / 24, PILL.icon / 24);
    g.strokeStyle = COLORS.icon;
    g.lineWidth = 2;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.stroke(icon);
    g.beginPath();
    g.arc(12, 12, 3, 0, 2 * Math.PI);
    g.stroke();
    g.restore();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = fontOf(FONTS.key);
    g.fillStyle = COLORS.key;
    let x = PILL.padL + PILL.icon + PILL.gap;
    for (const ch of PILL.key) {
        g.fillText(ch, x, h / 2);
        x += g.measureText(ch).width + FONTS.key.size * PILL.track;
    }
    g.font = fontOf(FONTS.value);
    g.fillStyle = COLORS.value;
    data.sims.forEach((sim, i) => {
        const weight = Math.max(0, 1 - Math.abs(shown - i));
        if (weight <= 0) return;
        g.save();
        g.globalAlpha = weight;
        if (blur && weight < 1) g.filter = `blur(${PILL.blur * (1 - weight) * S}px)`;
        g.fillText(sim.label, layout.vx, h / 2);
        g.restore();
    });
}

// ---------- the scene, in the page

async function lensScene(THREE, canvas, data, consts) {
    const { S, PILL } = consts;
    // the pill is painted in the film's fonts, which the page declares (look.mjs FONTS)
    const fonts = Object.values(consts.FONTS);
    const faces = await Promise.all(fonts.map((f) => document.fonts.load(fontOf(f))));
    faces.forEach((face, i) => {
        if (!face.length) throw new Error(`the page does not declare the font '${fonts[i].family}' (look.mjs FONTS): the pill is painted in the film's fonts`);
    });
    const loader = new THREE.TextureLoader();
    const [base, ...sims] = await Promise.all([data.base, ...data.sims.map((s) => s.url)].map((url) => loader.loadAsync(url)));

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
    renderer.setSize(1920, 1080, false);
    renderer.setClearColor(0x000000, 0);
    const anisotropy = renderer.capabilities.getMaxAnisotropy();
    // the pictures are drawn as they are, with no colour conversion either way: the app beat's window has the same pixels
    for (const tx of [base, ...sims]) {
        tx.colorSpace = THREE.NoColorSpace;
        tx.minFilter = THREE.LinearMipmapLinearFilter;
        tx.anisotropy = anisotropy;
    }

    // the pill's texture: sized to its widest label, painted for the first label now and again while the label swaps
    const surface = document.createElement('canvas');
    const g = surface.getContext('2d');
    const layout = pillLayout(g, data, consts);
    surface.width = (layout.w + 2 * PILL.pad) * S;
    surface.height = (PILL.h + 2 * PILL.pad) * S;
    const icon = new Path2D(consts.EYE);
    const blur = 'filter' in g;
    paintPill(g, data, consts, layout, 0, icon, blur);
    const pill = new THREE.CanvasTexture(surface);
    pill.colorSpace = THREE.NoColorSpace;
    let painted = 0;

    const U = {
        uBase: { value: base },
        uA: { value: sims[0] },
        uB: { value: sims[0] },
        uPill: { value: pill },
        uRes: { value: new THREE.Vector2(1920, 1080) },
        uCam: { value: new THREE.Vector3(960, 540, 1) },
        uLens: { value: new THREE.Vector4() },
        uPillRect: { value: new THREE.Vector4(-PILL.pad, -PILL.pad, layout.w + 2 * PILL.pad, PILL.h + 2 * PILL.pad) },
        uPillAt: { value: new THREE.Vector2() },
        uSk: { value: 0 },
        uR: { value: 0 },
        uWipe: { value: -2 },
        uOn: { value: 0 },
        uSheen: { value: 0 },
        uTilt: { value: 0 },
        uFade: { value: 1 },
        uPillK: { value: 1 },
        uPillOn: { value: 0 }
    };
    // The fade is the shader's own: nothing about the material changes after it is made (a flag flipped later, with no
    // `needsUpdate`, would leave the frame depending on which frame came first).
    const material = new THREE.ShaderMaterial({
        uniforms: U,
        vertexShader: consts.VERT,
        fragmentShader: consts.FRAG,
        blending: THREE.NoBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    mesh.frustumCulled = false;
    const stage = new THREE.Scene();
    stage.add(mesh);
    const view = new THREE.Camera();
    // every shader is compiled and every texture is on the GPU now, so no frame of the film pays for it
    renderer.compile(stage, view);
    for (const tx of [base, ...sims, pill]) renderer.initTexture(tx);

    return {
        draw(t) {
            const cam = camera(t, data);
            const L = slab(t, data, consts);
            const wipe = wipeAt(t, data, consts);
            U.uCam.value.set(cam.cx, cam.cy, cam.z);
            U.uLens.value.set(L.x, L.y, L.hw, L.hh);
            U.uSk.value = L.sk;
            U.uR.value = L.r;
            U.uOn.value = slabOn(t, consts);
            U.uTilt.value = L.v * 0.35;
            U.uSheen.value = -(L.x - 900) * 0.45 + 40;
            U.uWipe.value = wipe.line;
            U.uA.value = sims[wipe.from];
            U.uB.value = sims[wipe.to];
            U.uFade.value = opacityAt(t, data, consts);
            const place = pillPlace(t, data, consts);
            U.uPillAt.value.set(place.x, place.y);
            U.uPillK.value = place.k;
            U.uPillOn.value = pillOn(t, data, consts);
            // the pill's picture is a function of the label's position alone, painted again when that moves
            const shown = labelAt(t, data, consts);
            if (shown !== painted) {
                painted = shown;
                paintPill(g, data, consts, layout, shown, icon, blur);
                pill.needsUpdate = true;
            }
            renderer.render(stage, view);
        }
    };
}

// ---------- the pattern

const refOf = (spec, ref, what) => {
    if (typeof ref !== 'string' || !/^[^/]+\/[^/]+$/.test(ref)) throw new Error(`scene '${spec.id}': ${what} (got ${String(ref)})`);
    return ref;
};

const baseOf = (spec) => refOf(spec, spec.base, "a lens needs base: 'build/name', the lifted shot of the styleguide's window as it is");

// The simulations of a spec, each with its shot's ref checked: [{ shot, label }].
function simsOf(spec) {
    const { id, sims } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    if (!Array.isArray(sims)) refuse("a lens needs sims, the simulations it shows, in order ({ shot: 'build/name', label })");
    if (!sims.length) refuse('a lens needs at least one simulation (got none)');
    if (sims.length > MAX_SIMS) refuse(`a lens shows at most ${MAX_SIMS} simulations, after that it is a slideshow, not a lens (got ${sims.length})`);
    return sims.map((sim, i) => {
        const { shot, label } = sim ?? {};
        if (typeof label !== 'string' || !label) refuse(`simulation ${i} needs a label, the pill's text (got ${String(label)})`);
        const what = `simulation ${i} ('${label}')`;
        if (label.length > MAX_LABEL) refuse(`${what}: the label is ${label.length} characters long, the pill has room for ${MAX_LABEL} characters`);
        refOf(spec, shot, `${what}: shot must be 'build/name', the lifted shot of the page with the simulation on`);
        return { shot, label };
    });
}

// The camera's keys of a spec, checked as far as an app beat's are and a little further: the zoom is never below 1 (the ground's
// clouds wrap at their seam, which a zoom out would show), and a key's `t` lies after the hold of the key before it.
function keysOf(spec, own) {
    const { id, cam } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    if (!Array.isArray(cam) || !cam.length) refuse("a lens needs cam, the camera's keys like an app beat's ({ t, cx, cy, z, hold?, drift? }[])");
    const keys = cam.map((k, i) => {
        const { t, cx, cy, z, hold, drift } = k ?? {};
        if (![cx, cy, z].every(Number.isFinite)) refuse(`cam key ${i} needs cx, cy and z, the camera's centre and zoom in stage px (got ${JSON.stringify(k)})`);
        if (!Number.isFinite(t) || t < 0) refuse(`cam key ${i} needs t, the scene's own time in seconds at which it is reached (got ${String(t)})`);
        if (z < 1) refuse(`cam key ${i}: z must be 1 or more, a zoom out would show the seam of the ground's clouds (got ${z})`);
        if (hold !== undefined && !(Number.isFinite(hold) && hold >= 0)) refuse(`cam key ${i}: hold must be seconds, 0 or more (got ${String(hold)})`);
        if (drift !== undefined && !(Array.isArray(drift) && drift.length === 3 && drift.every(Number.isFinite)))
            refuse(`cam key ${i}: drift must be [dx, dy, dz], three numbers (got ${JSON.stringify(drift)})`);
        return { t, cx, cy, z, ...(hold === undefined ? {} : { hold }), ...(drift === undefined ? {} : { drift }) };
    });
    keys.forEach((k, i) => {
        const before = keys[i - 1];
        if (before && !(k.t > before.t + (before.hold || 0)))
            refuse(
                `cam key ${i}: t is ${k.t}, which is not after the hold of the key before it (it holds until ${n2(before.t + (before.hold || 0))}): a key's t is when its pose is reached`
            );
    });
    const end = camera(own, { keys, own });
    if (end.z < 1 - 1e-9) refuse(`the camera's drift takes the zoom to ${n2(end.z)} by the end of the scene, below 1: the seam of the ground's clouds would show`);
    return keys;
}

// The size of a PNG, from its header: the signature, then the IHDR chunk, whose first two numbers are the width and the height.
function pngSize(file) {
    const head = Buffer.alloc(24);
    const fd = openSync(file, 'r');
    try {
        readSync(fd, head, 0, 24, 0);
    } finally {
        closeSync(fd);
    }
    if (head.readUInt32BE(0) !== 0x89504e47 || head.readUInt32BE(4) !== 0x0d0a1a0a || head.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG');
    return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) };
}

/**
 * The slab's bounding box in screen px at `t` (the picture through the camera): `{ left, right, top, bottom }`. The slab leans,
 * so its bottom edge starts `sk` left of its corner and its top edge ends `sk` right of the other.
 */
export function lensBox(t, data, consts) {
    const cam = camera(t, data);
    const L = slab(t, data, consts);
    const sx = (x) => (x - cam.cx) * cam.z + 960;
    const sy = (y) => (y - cam.cy) * cam.z + 540;
    return { left: sx(L.x - L.hw - L.sk), right: sx(L.x + L.hw + L.sk), top: sy(L.y - L.hh), bottom: sy(L.y + L.hh) };
}

function sceneData(spec, ctx) {
    const { id, dur } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    const base = baseOf(spec);
    const sims = simsOf(spec);
    if (!Number.isFinite(dur) || dur <= 0) refuse(`dur must be a number of seconds above 0 (got ${String(dur)})`);
    const own = n2(dur - standsAt(spec.edges));
    const keys = keysOf(spec, own);

    // The pictures are one page captured with and without each simulation: the same size to the pixel, which is a shot of the
    // 1440 x 900 window at the lift's scale. Read from the PNGs' headers, so a pair that does not line up is refused here.
    const sizeOf = (ref) => {
        const shot = ctx.shot(ref);
        try {
            return { shot, ...pngSize(shot.file) };
        } catch (e) {
            return refuse(`shot '${ref}' (${shot.file}) cannot be used as a picture of the window: ${e.message}`);
        }
    };
    const plain = sizeOf(base);
    if (Math.abs(plain.w / plain.h - W / H) > 0.005) refuse(`shot '${base}' is ${plain.w} x ${plain.h}, not the ${W}:${H} of the app window: lift the window itself`);
    const pictures = sims.map((sim) => {
        const picture = sizeOf(sim.shot);
        if (picture.w !== plain.w || picture.h !== plain.h)
            refuse(
                `simulation '${sim.shot}' is ${picture.w} x ${picture.h} but the base '${base}' is ${plain.w} x ${plain.h}: the pictures have to be one page captured with and without the simulation, pixel for pixel`
            );
        return picture.shot;
    });

    const switches = switchTimes(sims.length, consts);
    const leave = cents(leaveAt(sims.length, consts));
    // the slab has to be gone before the scene ends (it hands over to the next scene in the window's own picture); a pan out takes the last PAN.dur
    const gone = cents(leave + consts.LEAVE.dur);
    const room = own - (spec.edges?.out === 'pan' ? PAN.dur : 0);
    if (room + 1e-6 < gone) refuse(`the lens has left ${n2(gone)} s after the scene stands, but it has ${n2(room)} s of its own: lengthen dur`);

    const data = {
        base: ctx.shot(base).url,
        sims: sims.map((sim, i) => ({ url: pictures[i].url, label: sim.label })),
        keys,
        own,
        switches,
        leave,
        panned: spec.edges?.in === 'pan'
    };
    // the slab and the pill rest in the picture, through the camera's keys: a camera that puts them out of the canvas is a mistake
    const arrive = cents(consts.ENTER.at + consts.ENTER.dur);
    for (let i = 0; ; i++) {
        const t = cents(arrive + i * 0.05);
        if (t > leave) break;
        const box = lensBox(t, data, consts);
        const pill = pillPlace(t, data, consts);
        const bottom = pill.y + consts.PILL.h * pill.k;
        if (box.left < 0 || box.right > 1920 || box.top < 0 || box.bottom > 1080 || pill.x < 0 || pill.y < 0 || bottom > 1080)
            refuse(
                `the lens leaves the canvas at ${t} s (the slab spans x ${n2(box.left)} to ${n2(box.right)}, y ${n2(box.top)} to ${n2(box.bottom)}, the pill's bottom is at ${n2(bottom)}; the canvas is 1920 x 1080): the camera's keys put the cards out of the picture`
            );
    }
    return data;
}

const consts = {
    // the draft's slab (stage px): half width and height, how far its top edge leans right of its bottom edge, the corner radius, its y
    SLAB: { hw: 250, hh: 176, sk: 34, r: 16, y: 318 },
    // its way: in from the left (ENTER, p3Out), drifting on while it rests (to LEAVE.from), out to the right (LEAVE, p2In)
    ENTER: { at: 0.8, dur: 2.2, from: -330, to: 1150 },
    LEAVE: { dur: 1.1, from: 1300, to: 2550 },
    // seconds it takes to show (ON) and to fade the window in from nothing (FADE)
    ON: 0.25,
    FADE: 0.3,
    // how the slab's speed leans the light: while it comes in (ramped over LEAN_IN s) it is its distance still to go; at rest LEAN_REST
    LEAN_IN: 0.2,
    LEAN_REST: 0.12,
    // the first wipe's start, its length, the step from one wipe to the next, and how long the slab holds after the last one
    SWITCH: { at: 4.5, dur: 0.8, every: 2.0, hold: 2.2 },
    // the label swaps this long after its wipe starts, in this many seconds
    LABEL: { after: 0.25, dur: 0.35 },
    // the soft sound of a wipe: seconds after it starts, and its volume
    WHOOSH: { after: 0.1, volume: 0.18 },
    PILL: {
        key: 'SIMULATE',
        h: 36,
        padL: 13,
        padR: 16,
        icon: 18,
        gap: 9,
        // the painted texture reaches this far round the capsule (the shadow's, the ring's room)
        pad: 48,
        // letter-spacing of the key in em, the label swap's blur (px), the shadow
        track: 0.12,
        blur: 6,
        shadow: { y: 10, blur: 30 },
        // the pill hangs below the slab's bottom left corner, scaled with the camera by `scale`
        dx: 4,
        dy: 14,
        scale: 0.82,
        in: { at: 2.3, dur: 0.35 },
        out: { before: 0.05, dur: 0.3 }
    },
    // the pill's texture is painted at this many px to the pill's px
    S: 2,
    // the film's fonts (look.mjs FONTS), which the page declares
    FONTS: { key: { weight: 700, size: 12, family: 'Inter Prism' }, value: { weight: 500, size: 17, family: 'JBM Prism' } },
    COLORS: { pill: 'rgb(14 20 36 / 92%)', ring: 'rgb(241 245 249 / 16%)', shadow: 'rgb(0 0 0 / 45%)', icon: '#9fb3d1', key: '#8a98b3', value: '#e2e8f0' },
    // lucide's eye, in its 24 px box (the pupil is a circle of 3 at the middle)
    EYE: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0',
    VERT,
    FRAG
};

export const lens = {
    name: 'lens',
    consts,
    pure: [
        clamp01,
        seg,
        lerp,
        p2InOut,
        p3Out,
        p2In,
        camEase,
        cents,
        camera,
        switchTimes,
        simAt,
        wipeAt,
        labelAt,
        slabOn,
        opacityAt,
        slab,
        pillOn,
        pillPlace,
        fontOf,
        tracked,
        pillLayout,
        paintPill
    ],
    scene: lensScene,
    shots: (spec) => [baseOf(spec), ...simsOf(spec).map((sim) => sim.shot)],
    data: sceneData,
    camera,
    // one soft whoosh-short as each wipe's line sets off
    sfx: (spec, c) => switchTimes(simsOf(spec).length, c).map((at) => ({ name: 'whoosh-short', at: cents(at + c.WHOOSH.after), volume: c.WHOOSH.volume }))
};
