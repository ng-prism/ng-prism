// What the hero patterns share: the app window they hand over to. A hero scene that is entered from a cut or a handover ends in
// the picture of the next scene, an app beat, whose window (`.win` in look.mjs BASE) is 1440 x 900 at (240, 90) on the 1920 x
// 1080 stage with a radius of 12 px, a shadow `0 40px 120px rgb(0 0 0 / 55%)` and a ring `0 0 0 1px rgb(241 245 249 / 10%)`
// (the shadow lies over the ring, as the CSS order has it). Landed, a pattern's window has to be that window to the pixel, so
// its look is written once, here, as shader chunks and the small pure helpers the patterns' timings are made of. A pattern
// puts the chunks into its shaders and the helpers into its `pure` array (the page runs the pattern's own source, which
// `heroSource` writes from it). One helper is for a pattern that is not about the window: `leanOf`, which places a perspective
// view of the pattern's own by the film ground's camera.

/** The app window's size (px). It stands at (240, 90) on the stage, which puts its centre on the stage's centre. */
export const W = 1440;
export const H = 900;

// ---------- the pure helpers: patterns list them in `pure`, so the page runs these very functions

export function clamp01(x) {
    return Math.min(1, Math.max(0, x));
}

/** How far `t` is through the span that starts at `from` and lasts `dur`, 0 before it and 1 after it. */
export function seg(t, from, dur) {
    return clamp01((t - from) / dur);
}

export function lerp(a, b, k) {
    return a + (b - a) * k;
}

export function p2InOut(x) {
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export function p3InOut(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * What the camera of the film's ground (`{ cx, cy, z }`, as a pattern's `camera` gives it) does to a picture drawn by a
 * perspective camera of the pattern's own, as a move along that camera's axes (right, up, forward) in world units: the picture
 * leans after the ground by `cam.cx - 960` px sideways and `540 - cam.cy` up, `dist` being how far the camera stands from what it
 * looks at, and pushes in by `cam.z`. `consts.FOV` is that camera's vertical field of view, in degrees. A pattern places its view
 * with it, so picture and ground never part.
 */
export function leanOf(cam, dist, consts) {
    const px = (2 * dist * Math.tan(((consts.FOV / 2) * Math.PI) / 180)) / 1080;
    return [(cam.cx - 960) * px, (540 - cam.cy) * px, -dist * (1 - 1 / cam.z)];
}

// ---------- the shader chunks

/** The signed distance (px, negative inside) from `p` to a rounded box with half size `b` and corner radius `r`. */
export const BOX = 'float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }';

/**
 * The app window's shadow, `box-shadow: 0 40px 120px rgb(0 0 0 / 55%)`, as `cssShadow(p, h)`: the shadow's strength (0 to 0.55) at
 * `p` (px from the window's centre, y up) for a window of half size `h`. A gaussian of sigma 60 around the window's rectangle, 40
 * px lower, which for a rectangle is a product of two cumulative normals (a logistic stands in for each). `windowHalf` is the
 * app window's own half size, for a pattern whose window always has it.
 */
export const CSS_SHADOW = `
    const vec2 windowHalf = vec2(${W / 2}.0, ${H / 2}.0);
    float phi(float x) { return 1.0 / (1.0 + exp(-1.702 * x)); }
    float cssShadow(vec2 p, vec2 h) {
      p.y += 40.0;
      return 0.55 * (phi((p.x + h.x) / 60.0) - phi((p.x - h.x) / 60.0)) * (phi((p.y + h.y) / 60.0) - phi((p.y - h.y) / 60.0));
    }`;

/**
 * The landed window's edge, `landedEdge(col, d, p, h, land)` -> straight rgba: `col` is the window's surface at `p`, `d` its
 * signed distance to the window's edge (BOX), `h` the half size that CSS_SHADOW needs, `land` 0 to 1 how far the window looks as
 * the app's. Landed (1) the edge is crisp (half a pixel of anti-aliasing) and outside it lies the 1 px ring of `box-shadow: 0 0
 * 0 1px rgb(241 245 249 / 10%)`, tinted by the window's big shadow as the CSS order does (the ring lies under it). The shadow
 * itself is a mesh of its own behind the window (strength cssShadow * land), so the cut to the app's window is not seen. At 0
 * (a window still in the air) the edge is a little soft and there is no ring.
 */
export const LANDED = `
    const vec3 windowWhite = vec3(0.945, 0.96, 0.976);
    vec4 landedEdge(vec3 col, float d, vec2 p, vec2 h, float land) {
      float aa = mix(0.8, 0.5, land);
      float a = 1.0 - smoothstep(-aa, aa, d);
      float ring = (1.0 - smoothstep(0.5, 1.5, d)) * 0.1 * land;
      vec3 ringCol = windowWhite * (1.0 - cssShadow(p, h) * land);
      float alpha = a + ring * (1.0 - a);
      return vec4((col * a + ringCol * ring * (1.0 - a)) / max(alpha, 0.0001), alpha);
    }`;

/** A vertex shader that only passes the plane's uv on. */
export const PLAIN_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
