// The hero pattern `scan`, "Scan-Licht" (the maintainer's approved draft, idea-scan.js): the component's file, with its
// @Showcase block, floats tilted in the room as an editor card the size of the styleguide's window. The first `typed` lines
// type themselves, then a sheet of light sweeps through the card like the scanner; behind the sheet the card is the
// styleguide that file makes (a shot of the window), and the edge of the sheet splits into the brand's spectrum. The card
// turns front-on and lands exactly where an app beat's window sits (240, 90, 1440x900, radius 12), so the next scene, which
// the film enters by `from: 'handover'`, takes over in the same picture.
//
// A scene of this kind: { id, kind: 'scan', dur, file, src: string[], typed, t0, seconds, window: 'build/state', cap }
//   file, src   the file's name for the tab and its lines, verbatim; 106 columns and 27 lines fit the card
//   typed       how many of the first lines type themselves (0: none, the card shows the whole file from the start)
//   t0, seconds when the first key lands, and how long the block takes: the pace of tourCode's block (beats.mjs `typing`)
//   window      the shot of the styleguide the card turns into, and lands on
//   dur         long enough for the card to land (4.9 s after the scene stands, plus what typing adds); what is left it holds
// The timings are the draft's: the card flies in 0.05 to 1.45 s, the sheet sweeps 1.45 to 4.05 s, the card lands 2.1 to 4.9 s.
// Typing is a prelude: the sweep and the landing start 0.6 s after the last key instead of at 1.45 s. It sounds as the tour's
// code card's typing does. A scan that a pan brings in (`edges.in === 'pan'`) has its card from the first frame, where one that
// is cut or handed in fades it in from nothing, as the draft does.
//
// The ground is the film's: the card is drawn on the transparent canvas, with no glow or fill of its own. A camera for the
// ground (`scanCamera`, which the view is placed by) leans after the card while it flies and is at rest when it has landed
// and where the scene starts, so neither the ground at a cut in nor the app beat after the handover jumps.
/* global document -- the scene paints the editor card on a canvas of the page */
import { typing } from '../beats.mjs';
import { standsAt } from '../space.mjs';

const W = 1440;
const H = 900;
const FOV = 30;
// the distance at which the stage's 1080 px are the picture's height: a plane there is drawn 1:1
const D = 540 / Math.tan(((FOV / 2) * Math.PI) / 180);
const MARGIN = 4;
const SHADOW = 240;
const FS = 21;
const LH = 29.5;
const X = 104;
const Y0 = 82;
// the card shows this many columns and lines of the file
const COLUMNS = Math.floor((W - X) / (FS * 0.6));
const ROWS = Math.floor((H - Y0) / LH);
// seconds after the last key that the sheet starts
const GAP = 0.6;
const SWEEP = { at: 1.45, dur: 2.6 };
const LAND = { at: 2.1, dur: 2.8 };

const SPEC = `
    vec3 spec(float x) {
      vec3 c0 = vec3(0.0, 0.812, 0.918), c1 = vec3(0.027, 0.545, 0.98), c2 = vec3(0.141, 0.294, 1.0), c3 = vec3(0.635, 0.047, 0.941);
      x = clamp(x, 0.0, 1.0) * 3.0;
      return x < 1.0 ? mix(c0, c1, x) : x < 2.0 ? mix(c1, c2, x - 1.0) : mix(c2, c3, x - 2.0);
    }`;
const BOX = 'float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }';
// The app window's shadow, `box-shadow: 0 40px 120px rgb(0 0 0 / 55%)`, at `p` (px from the window's centre, y up): a gaussian of
// sigma 60 around the window's rectangle, 40 px lower, which for a rectangle is a product of two cumulative normals (a logistic
// stands in for each).
const CSS_SHADOW = `
    float phi(float x) { return 1.0 / (1.0 + exp(-1.702 * x)); }
    float cssShadow(vec2 p) {
      p.y += 40.0;
      return 0.55 * (phi((p.x + ${W / 2}.0) / 60.0) - phi((p.x - ${W / 2}.0) / 60.0)) * (phi((p.y + ${H / 2}.0) / 60.0) - phi((p.y - ${H / 2}.0) / 60.0));
    }`;
const PLAIN_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

// The card's plane reaches MARGIN px past the window (the landed card's ring lies there), so its uv is worked out from the
// vertex: 0 to 1 across the window, as the draft's plane had it.
const VERT = `
    uniform float uEdge, uAmp, uBand;
    varying vec2 vUv;
    void main() {
      vUv = position.xy / vec2(${W}.0, ${H}.0) + 0.5;
      vec3 p = position;
      float e = vUv.x - uEdge;
      p.z += uAmp * exp(-(e * e) / (uBand * uBand * 2.5));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`;

// In the air the card has the draft's lit rim, a pixel inside its edge, and an edge a little soft. Landed (uLand 1) it has the
// app window's own: no rim, a crisp edge, and outside it the 1 px ring of `box-shadow: 0 0 0 1px rgb(241 245 249 / 10%)`, which
// lies under the window's big shadow. So the cut to the window is not seen.
const FRAG = `
    uniform sampler2D uCode, uUI;
    uniform float uEdge, uBand, uGlow, uOpacity, uRadius, uLand;
    uniform vec2 uSize;
    varying vec2 vUv;
    ${SPEC}
    ${BOX}
    ${CSS_SHADOW}
    void main() {
      float e = vUv.x - uEdge;
      float k = smoothstep(-0.0025, 0.0025, e);
      float near = exp(-(e * e) / (uBand * uBand)) * uGlow;
      // close to the edge the light splits: each channel a little apart, as through a prism
      vec2 o = vec2(0.0055 * near, 0.0);
      vec3 code = vec3(texture2D(uCode, vUv + o).r, texture2D(uCode, vUv).g, texture2D(uCode, vUv - o).b);
      vec3 ui = vec3(texture2D(uUI, vUv - o).r, texture2D(uUI, vUv).g, texture2D(uUI, vUv + o).b);
      code *= 1.0 + 1.4 * near;
      vec3 col = mix(ui, code, k);
      // the fringe: cyan where the styleguide already is, violet on the code still to come
      col += spec(0.5 + e / (2.4 * uBand)) * near * 0.75;
      col += vec3(0.86, 0.97, 1.0) * exp(-(e * e) / (0.0016 * 0.0016)) * uGlow * 0.95;
      // just behind the edge the styleguide is still settling out of the light
      float trail = (1.0 - k) * exp(-(e * e) / (0.07 * 0.07)) * uGlow;
      col += spec(0.1 - e * 5.0) * trail * 0.16;
      vec2 p = (vUv - 0.5) * uSize;
      float d = box(p, uSize * 0.5, uRadius);
      float aa = mix(0.8, 0.5, uLand);
      float a = 1.0 - smoothstep(-aa, aa, d);
      vec3 white = vec3(0.945, 0.96, 0.976);
      col = mix(col, white, (1.0 - smoothstep(0.0, 1.4, abs(d + 1.0))) * 0.12 * (1.0 - uLand));
      float ring = (1.0 - smoothstep(0.5, 1.5, d)) * 0.1 * uLand;
      vec3 ringCol = white * (1.0 - cssShadow(p) * uLand);
      float alpha = a + ring * (1.0 - a);
      gl_FragColor = vec4((col * a + ringCol * ring * (1.0 - a)) / max(alpha, 0.0001), alpha * uOpacity);
    }`;

// the sheet of light itself, standing on the card: brightest where it touches it, gone a short way off
const SHEET_FRAG = `
    uniform float uGlow;
    varying vec2 vUv;
    ${SPEC}
    void main() {
      // the card's surface lies 270 px into the sheet's 900
      float z = (vUv.x * 900.0 - 270.0) / 450.0;
      float fall = z > 0.0 ? exp(-z * z * 4.0) : exp(-z * z * 40.0);
      float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
      vec3 c = mix(vec3(0.75, 0.95, 1.0), spec(0.35 + 0.6 * clamp(z, 0.0, 1.0)), clamp(z * 3.0, 0.0, 1.0));
      gl_FragColor = vec4(c * fall * ends * uGlow * 0.32, 1.0);
    }`;

// In the air the draft's soft shadow; landed, the app window's (CSS_SHADOW).
const SHADOW_FRAG = `
    uniform float uOpacity, uLand;
    uniform vec2 uSize;
    varying vec2 vUv;
    ${BOX}
    ${CSS_SHADOW}
    void main() {
      vec2 p = (vUv - 0.5) * uSize;
      float soft = 0.55 * (1.0 - smoothstep(-60.0, 120.0, box(p - vec2(0.0, -40.0), vec2(${W / 2}.0, ${H / 2}.0), 12.0)));
      gl_FragColor = vec4(0.0, 0.0, 0.0, mix(soft, cssShadow(p), uLand) * uOpacity);
    }`;

// ---------- the pure parts: the tests run these, and the page runs their source

function clamp01(x) {
    return Math.min(1, Math.max(0, x));
}

function seg(t, from, dur) {
    return clamp01((t - from) / dur);
}

function lerp(a, b, k) {
    return a + (b - a) * k;
}

function expoOut(x) {
    return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function p2InOut(x) {
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function p3InOut(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * How far the sheet has come through the card, 0 before it starts and 1 after it, never back. The sweep and the landing start
 * later by `data.shift` seconds when the card types first; the card's arrival does not.
 */
function sweepX(t, data, consts) {
    return p2InOut(seg(t - data.shift, consts.SWEEP.at, consts.SWEEP.dur));
}

/** How far the card has turned front-on and landed, 0 to 1. */
function landing(t, data, consts) {
    return p3InOut(seg(t - data.shift, consts.LAND.at, consts.LAND.dur));
}

/** How far the card has come out of the depth into the tilted pose, 0 to 1. */
function arriving(t, consts) {
    return expoOut(seg(t, consts.ARRIVE.at, consts.ARRIVE.dur));
}

/**
 * The card's opacity: out of nothing from 0.05 s on, in 0.5 s, as the draft has it. A card that a pan brings in (`data.panned`)
 * is there from the first frame: the pan carries it in, and an empty canvas would arrive instead.
 */
function opacityAt(t, data, consts) {
    return data.panned ? 1 : seg(t, consts.FADE.at, consts.FADE.dur);
}

/** The sheet's edge in the card's uv (x), from just left of the card to just right of it. */
function sheetEdge(t, data, consts) {
    return lerp(consts.EDGE[0], consts.EDGE[1], sweepX(t, data, consts));
}

/** The light lives on the card only: it rises as the edge reaches the card and goes as it leaves it. */
function glowAt(edge) {
    return clamp01((edge + 0.06) / 0.1) * clamp01((1.06 - edge) / 0.1);
}

/** The card's pose in the picture's own frame (px, radians; y up): out of the depth, held tilted, front-on at (0, 0, 0). */
function cardPose(t, data, consts) {
    const arrive = arriving(t, consts);
    const land = landing(t, data, consts);
    const drift = 1 - land;
    const at = (key) => lerp(lerp(consts.FAR[key], consts.TILT[key], arrive), 0, land);
    return {
        x: at('x') + 14 * Math.sin(t * 0.9) * drift,
        y: at('y'),
        z: at('z'),
        rx: at('rx'),
        ry: at('ry') + 0.025 * Math.sin(t * 0.7) * drift,
        rz: at('rz')
    };
}

/**
 * The scene's camera, which the film's ground follows (`{ cx, cy, z }`, as every camera of the film): it leans after the card
 * as it comes out of the depth, holds while the light reads it, and is back at rest as the card lands. At rest at its start
 * and its end, because the scene is entered from a rest and hands over to an app beat whose camera starts at rest.
 */
function scanCamera(t, data, consts) {
    const lean = arriving(t, consts) * (1 - landing(t, data, consts));
    return { cx: 960 + consts.LEAN.x * lean, cy: 540 + consts.LEAN.y * lean, z: 1 + consts.LEAN.z * lean };
}

/**
 * Where the camera and the card stand in the three.js room. The camera is placed by `scanCamera` (sideways, and closer by
 * what its zoom is), and the card is carried by it, so the picture is the draft's whatever the camera does: the camera follows
 * the card, and the film's ground, which does not belong to the card, slides against it. At rest the camera stands at the
 * draft's (0, 0, D) and the card at its own pose.
 */
function placement(t, data, consts) {
    const cam = scanCamera(t, data, consts);
    const view = { x: cam.cx - 960, y: 540 - cam.cy, z: consts.D / cam.z };
    const pose = cardPose(t, data, consts);
    return {
        view,
        card: { x: pose.x + view.x, y: pose.y + view.y, z: pose.z + view.z - consts.D, rx: pose.rx, ry: pose.ry, rz: pose.rz }
    };
}

/** How many keys of the typed block have landed at `t`: key k lands at t0 + k / cps. */
function typedChars(t, data) {
    const type = data.type;
    if (!type) return 0;
    return Math.min(type.N, Math.max(0, Math.floor((t - type.t0) * type.cps + 1e-6)));
}

/** Whether the caret stands: from 0.2 s before the first key to 0.3 s after the last. */
function caretAt(t, data) {
    const type = data.type;
    return !!type && t >= type.t0 - 0.2 && t < type.t0 + type.N / type.cps + 0.3;
}

/** How many characters of line `i` are on the card once `count` keys have landed (its indentation counts once it has a key). */
function lineChars(i, count, data) {
    const line = data.src[i];
    if (i >= data.typed) return line.length;
    const indent = line.length - line.trimStart().length;
    const keys = Math.min(Math.max(count - data.type.starts[i], 0), line.length - indent);
    return keys > 0 ? indent + keys : 0;
}

/** Where the caret stands after `count` keys: the line being typed and the column in it. */
function caretPos(count, data) {
    let line = 0;
    for (let i = 0; i < data.typed; i++) if (data.type.starts[i] <= count) line = i;
    return { line, col: lineChars(line, count, data) || data.src[line].length - data.src[line].trimStart().length };
}

/** The films' code-card colours for a line: strings green, keys cyan, decorators magenta, the rest slate. [text, colour][] */
function tokens(line, consts) {
    const c = consts.COLORS;
    return line.split(/('[^']*')/).flatMap((part, i) => {
        if (i % 2) return [[part, c.string]];
        const out = [];
        const re = /(@\w+)|(\w+)(?=:)/g;
        let last = 0;
        let m;
        while ((m = re.exec(part))) {
            if (m.index > last) out.push([part.slice(last, m.index), c.text]);
            out.push([m[0], m[1] ? c.decorator : c.key]);
            last = m.index + m[0].length;
        }
        if (last < part.length) out.push([part.slice(last), c.text]);
        return out;
    });
}

/**
 * Paints the editor card on a 2D context `g` (the card's size times consts.S): a tab with the file's name, line numbers, the
 * file, the @Showcase block marked, and the caret. `count` keys of the typed block have landed.
 */
function paintEditor(g, data, consts, count, caret) {
    const { W, H, S, FS, LH, X, Y0, FONT, COLORS } = consts;
    g.setTransform(S, 0, 0, S, 0, 0);
    g.fillStyle = COLORS.card;
    g.fillRect(0, 0, W, H);
    g.fillStyle = COLORS.bar;
    g.fillRect(0, 0, W, 54);
    g.font = `500 16px '${FONT}'`;
    g.textBaseline = 'middle';
    const tab = Math.round(26 + g.measureText(data.file).width + 54);
    g.fillStyle = COLORS.card;
    g.beginPath();
    g.roundRect(18, 12, tab, 42, [10, 10, 0, 0]);
    g.fill();
    g.fillStyle = '#00cfea';
    g.fillRect(18, 12, tab, 2);
    g.fillStyle = '#e2e8f0';
    g.fillText(data.file, 44, 34);
    g.fillStyle = 'rgb(241 245 249 / 8%)';
    g.fillRect(0, 54, W, 1);
    g.font = `500 ${FS}px '${FONT}'`;
    const cw = g.measureText('M').width;
    // the decorator's block, the part the scanner reads
    if (data.block) {
        const { from, count: rows } = data.block;
        const widest = Math.max(...data.src.slice(from, from + rows).map((l) => l.length));
        g.fillStyle = 'rgb(7 139 250 / 10%)';
        g.strokeStyle = 'rgb(0 207 234 / 30%)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.roundRect(X - 16, Y0 + from * LH - 4, Math.max(consts.BAND, widest * cw + 48), rows * LH + 8, 10);
        g.fill();
        g.stroke();
    }
    data.src.forEach((line, i) => {
        const y = Y0 + i * LH + LH / 2;
        g.fillStyle = COLORS.number;
        g.textAlign = 'right';
        g.fillText(String(i + 1), 64, y);
        g.textAlign = 'left';
        let left = lineChars(i, count, data);
        let x = X;
        for (const [text, color] of tokens(line, consts)) {
            if (left <= 0) break;
            const part = text.length > left ? text.slice(0, left) : text;
            left -= part.length;
            g.fillStyle = color;
            g.fillText(part, x, y);
            x += part.length * cw;
        }
    });
    if (caret) {
        const at = caretPos(count, data);
        g.save();
        g.fillStyle = COLORS.caret;
        g.shadowColor = 'rgb(0 207 234 / 60%)';
        g.shadowBlur = 10;
        g.fillRect(X + at.col * cw, Y0 + at.line * LH + (LH - 24) / 2, 2, 24);
        g.restore();
    }
}

// ---------- the scene, in the page

async function scanScene(THREE, canvas, data, consts) {
    const { W, H, S, FONT, MARGIN, SHADOW } = consts;
    const faces = await document.fonts.load(`500 ${consts.FS}px '${FONT}'`);
    if (!faces.length) throw new Error(`the page does not declare the code font '${FONT}' (look.mjs FONTS): the card shows the film's code font`);
    const photo = await new THREE.TextureLoader().loadAsync(data.window);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(1920, 1080, false);
    renderer.setClearColor(0x000000, 0);
    const editor = document.createElement('canvas');
    editor.width = W * S;
    editor.height = H * S;
    const g = editor.getContext('2d');
    const code = new THREE.CanvasTexture(editor);
    for (const tx of [code, photo]) {
        tx.colorSpace = THREE.NoColorSpace;
        tx.anisotropy = renderer.capabilities.getMaxAnisotropy();
        tx.minFilter = THREE.LinearMipmapLinearFilter;
    }
    const stage = new THREE.Scene();
    const view = new THREE.PerspectiveCamera(consts.FOV, 16 / 9, 10, 20000);
    const card = new THREE.Group();
    stage.add(card);
    const U = {
        uCode: { value: code },
        uUI: { value: photo },
        uEdge: { value: -0.2 },
        uBand: { value: 0.035 },
        uAmp: { value: 0 },
        uGlow: { value: 0 },
        uOpacity: { value: 0 },
        uRadius: { value: 12 },
        uLand: { value: 0 },
        uSize: { value: new THREE.Vector2(W, H) }
    };
    const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(W + 2 * MARGIN, H + 2 * MARGIN, 220, 12),
        new THREE.ShaderMaterial({ uniforms: U, vertexShader: consts.VERT, fragmentShader: consts.FRAG, transparent: true })
    );
    const shadowU = { uOpacity: { value: 0 }, uLand: { value: 0 }, uSize: { value: new THREE.Vector2(W + 2 * SHADOW, H + 2 * SHADOW) } };
    const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(W + 2 * SHADOW, H + 2 * SHADOW),
        new THREE.ShaderMaterial({ uniforms: shadowU, vertexShader: consts.PLAIN_VERT, fragmentShader: consts.SHADOW_FRAG, transparent: true, depthWrite: false })
    );
    const sheetU = { uGlow: { value: 0 } };
    const sheet = new THREE.Mesh(
        new THREE.PlaneGeometry(900, H + 160),
        new THREE.ShaderMaterial({
            uniforms: sheetU,
            vertexShader: consts.PLAIN_VERT,
            fragmentShader: consts.SHEET_FRAG,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            // light only adds colour; the canvas's alpha stays as it is, so the sheet never darkens what lies behind it
            blending: THREE.CustomBlending,
            blendEquation: THREE.AddEquation,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneFactor,
            blendSrcAlpha: THREE.ZeroFactor,
            blendDstAlpha: THREE.OneFactor
        })
    );
    // the sheet stands upright on the card: its width runs along the card's depth
    sheet.rotation.y = -Math.PI / 2;
    shadow.renderOrder = -1;
    sheet.renderOrder = 1;
    card.add(shadow, plane, sheet);

    // the editor's texture is painted when a key lands or the caret flips, not on every frame
    let painted = null;
    return {
        draw(t) {
            const count = typedChars(t, data);
            const caret = caretAt(t, data);
            const key = count * 2 + (caret ? 1 : 0);
            if (key !== painted) {
                painted = key;
                paintEditor(g, data, consts, count, caret);
                code.needsUpdate = true;
            }
            const place = placement(t, data, consts);
            view.position.set(place.view.x, place.view.y, place.view.z);
            card.position.set(place.card.x, place.card.y, place.card.z);
            card.rotation.set(place.card.rx, place.card.ry, place.card.rz);
            const land = landing(t, data, consts);
            const opacity = opacityAt(t, data, consts);
            const edge = sheetEdge(t, data, consts);
            const glow = glowAt(edge);
            U.uOpacity.value = opacity;
            shadowU.uOpacity.value = opacity;
            U.uLand.value = land;
            shadowU.uLand.value = land;
            // the shadow lies behind the card in the air and in the card's plane once it has landed, as the window's does
            shadow.position.z = -40 * (1 - land);
            U.uEdge.value = edge;
            U.uGlow.value = glow;
            U.uAmp.value = consts.AMP * glow;
            sheet.position.set((edge - 0.5) * W, 0, 180);
            sheetU.uGlow.value = glow;
            renderer.render(stage, view);
        }
    };
}

// ---------- the pattern

const windowOf = (spec) => {
    if (typeof spec.window !== 'string' || !/^[^/]+\/[^/]+$/.test(spec.window))
        throw new Error(`scene '${spec.id}': a scan needs window: 'build/state', the lifted shot of the styleguide it lands on (got ${String(spec.window)})`);
    return spec.window;
};

// The lines of the @Showcase block, found by its brackets: { from, count }, or null for a file without one.
function blockOf(src) {
    const from = src.findIndex((l) => l.trimStart().startsWith('@Showcase('));
    if (from < 0) return null;
    let depth = 0;
    for (let i = from; i < src.length; i++) {
        for (const ch of src[i].replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')) depth += '([{'.includes(ch) ? 1 : ')]}'.includes(ch) ? -1 : 0;
        if (depth <= 0) return { from, count: i - from + 1 };
    }
    return null;
}

function sceneData(spec, ctx) {
    const { id, file, src, typed = 0 } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    const url = ctx.shot(windowOf(spec)).url;
    if (typeof file !== 'string' || !file) refuse('a scan needs file, the name of the file on its tab');
    if (!Array.isArray(src) || !src.length || src.some((l) => typeof l !== 'string')) refuse('a scan needs src, the lines of the file (strings)');
    if (src.length > ROWS) refuse(`src has ${src.length} lines, the card shows ${ROWS}: show an excerpt`);
    const wide = src.findIndex((l) => l.length > COLUMNS);
    if (wide >= 0) refuse(`line ${wide + 1} of src is ${src[wide].length} columns wide, the card shows ${COLUMNS}`);
    if (!Number.isInteger(typed) || typed < 0 || typed > src.length)
        refuse(`typed is ${typed}: a whole number of the ${src.length} lines of src, or 0 for a card that does not type`);
    let type = null;
    let shift = 0;
    if (typed) {
        const { t0, seconds } = spec;
        if (!Number.isFinite(t0) || t0 < 0) refuse(`a scan that types needs t0, the seconds after it stands that the first key lands (got ${String(t0)})`);
        if (!Number.isFinite(seconds) || seconds <= 0) refuse(`a scan that types needs seconds, how long the block takes to type (got ${String(seconds)})`);
        const sched = typing(src, typed, t0, seconds);
        if (!sched.N) refuse(`the first ${typed} lines of src have nothing to type`);
        type = { t0, cps: sched.cps, N: sched.N, starts: sched.starts };
        shift = Math.max(0, sched.end + GAP - SWEEP.at);
    }
    // it hands over to the app beat in the picture it lands in: the card has to be down before the scene ends
    const lands = LAND.at + LAND.dur + shift;
    const own = spec.dur - standsAt(spec.edges);
    const n2 = (n) => Math.round(n * 100) / 100;
    if (own + 1e-6 < lands) refuse(`the card lands ${n2(lands)} s after the scene stands, but it has ${n2(own)} s of its own: lengthen dur`);
    return { file, src, typed, window: url, type, shift, block: blockOf(src), panned: spec.edges?.in === 'pan' };
}

export const scan = {
    name: 'scan',
    consts: {
        W,
        H,
        FOV,
        D,
        S: 2,
        FS,
        LH,
        X,
        Y0,
        MARGIN,
        SHADOW,
        // the marked block's field is at least this wide (px), wider where a line of the block needs it
        BAND: 980,
        // the film's code font (look.mjs FONTS), which the page declares
        FONT: 'JBM Prism',
        // the film's code cards (beats.mjs CODE_CSS); the numbers and the caret are the card's own
        COLORS: { card: '#0d132a', bar: '#0a0f22', text: '#cbd5e1', string: '#86efac', key: '#67e8f9', decorator: '#e879f9', number: '#3b4766', caret: '#f1f5f9' },
        // the card comes out of the depth (far), holds tilted (tilt) and turns front-on (0): px and radians, y up
        FAR: { x: -180, y: 70, z: -1500, rx: 0.3, ry: -0.72, rz: 0.06 },
        TILT: { x: -70, y: 24, z: -380, rx: 0.2, ry: -0.5, rz: 0.03 },
        // the camera at its deepest: how far it leans after the card (px) and how far it pushes in
        LEAN: { x: -36, y: -12, z: 0.04 },
        ARRIVE: { at: 0.05, dur: 1.4 },
        FADE: { at: 0.05, dur: 0.5 },
        SWEEP,
        LAND,
        // the sheet's edge, in the card's uv, before the sweep and after it; the card bulges where it passes
        EDGE: [-0.08, 1.08],
        AMP: 22,
        VERT,
        FRAG,
        SHEET_FRAG,
        SHADOW_FRAG,
        PLAIN_VERT
    },
    pure: [
        clamp01,
        seg,
        lerp,
        expoOut,
        p2InOut,
        p3InOut,
        sweepX,
        landing,
        arriving,
        opacityAt,
        sheetEdge,
        glowAt,
        cardPose,
        scanCamera,
        placement,
        typedChars,
        caretAt,
        lineChars,
        caretPos,
        tokens,
        paintEditor
    ],
    scene: scanScene,
    shots: (spec) => [windowOf(spec)],
    data: sceneData,
    camera: scanCamera,
    // the typing sounds like the tour's code card's (beats.mjs `typing`), from the first key to the last
    sfx: (spec) => (spec.typed ? typing(spec.src, spec.typed, spec.t0, spec.seconds).sounds : [])
};
