// The hero pattern `states`, "states as a spectrum" (the maintainer's approved draft, idea-states.js): one card of a component,
// lit white from behind, splits into its variants; the backlights of the variants, the brand's colours, added up to that white
// and now come apart like light behind a prism. The fan settles into the matrix of the styleguide's Overview page, and each
// variant lets its states (hover, pressed, focus visible) come out from behind it. The cards are the real cells of that page, one
// shot each.
//
// A scene of this kind:
//   { id, kind: 'states', dur, variants: string[], states: string[], cells: 'build/prefix', headers: { name, sub }[], cap, vo? }
//   variants  the component's variants, 1 to 5 (the brand's spectrum has five colours: a card, its light and its row are the
//             colour of its index): the name is the label beside the fan and the label of the row in the matrix
//   states    the states each variant shows, 1 to 6, the first the default one (the card that makes the fan); a name each
//   cells     the shots of the matrix's cells, 'build/prefix': the shot `<prefix>-<r><c>` is the cell of variant r (index in
//             `variants`) in state c (index in `states`), lifted with a "shot" step each. They are one capture's cells, so all one
//             size (read from their PNGs' headers, which also gives the matrix its cell shape: the draft's are 504 x 144)
//   headers   the head over each state's column, one `{ name, sub }` for each state: the name, and a second line under it in the
//             mono font (`sub` may be left out)
//   vo        the voice line, as every scene has it (mix.mjs); its `at` counts from the moment the scene stands
//   dur       long enough for the matrix to be complete (6.04 s after the scene stands for the draft's five variants of four states,
//             a pan in or out taken off what dur has); what is left it holds, the whole matrix standing
// The timings are the draft's: the stack and its five backlights come up at 0.05 s, the stack splits into the fan from 1.05 s, the
// rays of light run from the logo to the cards while the fan is open (1.1 to 3.7 s), the fan settles into the matrix from 3.35 s,
// row after row, and the states come out from 4.55 s. The caption is the film's, over the lower third; the draft's own caption,
// its glows (the ground) and its fade at the end of the loop are not here.
//
// The ground is the film's: the cards are drawn on the transparent canvas with no fill of their own. The camera (`camera`) is the
// ground's, a restrained shadow of the picture's own, which is the draft's (the view starts off to one side and farther away and
// squares up to the matrix as it forms): at rest where the scene starts and again from the moment the view is square on the
// matrix, which is before the states have come out. The picture's view is placed by it too (it leans with the ground, as the
// library's does). A scene that a pan brings in (`edges.in === 'pan'`) has its first card whole from the first frame, lit white
// from behind, where one that is cut or handed in fades it in from nothing as the draft does.
//
// The labels (the fan's, the rows', the columns' heads) are painted on 2D canvases in the film's fonts and stand over the picture
// as planes in the stage's own pixels, so they are as crisp as text of the page. The halos and rims are blurred by the canvas's
// `filter` (Chromium has it; the scene says so when a page lacks it).
/* global document -- the scene paints its textures on canvases of the page */
import { SPECTRUM, SYMBOL, n2 } from '../look.mjs';
import { PAN, standsAt } from '../space.mjs';
import { pngSize } from './shots.mjs';
import { clamp01, leanOf, lerp, p3InOut, seg } from './window.mjs';

const FOV = 30;
const MAX_STATES = 6;

// ---------- the pure parts: the tests run these, and the page runs their source

/** The draft's own ease for what comes out from behind a card: it starts fast and settles. */
function expoOut(x) {
    return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

/**
 * The matrix of `rows` variants by `cols` states of cells with the shape `aspect` (width over height): `{ cw, ch, mx, my }`, the
 * cell's size and the matrix's top left corner (px, y down) on the stage. The label column and the matrix lie side by side, with
 * the same room right and left of them; the cells are at most the draft's width and shrink to fit more columns. A full matrix
 * (five rows) starts at the draft's height, fewer rows stand in the middle of the band it has.
 */
function grid(rows, cols, aspect, consts) {
    const { MATRIX } = consts;
    const room = 1920 - 2 * MATRIX.side - MATRIX.label;
    const cw = Math.min(MATRIX.cw, (room - (cols - 1) * MATRIX.gx) / cols);
    const ch = cw / aspect;
    const width = cols * cw + (cols - 1) * MATRIX.gx;
    return {
        cw,
        ch,
        mx: (1920 - (MATRIX.label + width)) / 2 + MATRIX.label,
        my: MATRIX.top + ((MATRIX.maxRows - rows) * (ch + MATRIX.gy)) / 2
    };
}

/** The middle of column `c`'s cells, in stage px. */
function cellX(data, c, consts) {
    const { cw, mx } = data.grid;
    return mx + c * (cw + consts.MATRIX.gx) + cw / 2;
}

/** The middle of row `r`'s cells, in stage px (y down). */
function cellY(data, r, consts) {
    const { ch, my } = data.grid;
    return my + r * (ch + consts.MATRIX.gy) + ch / 2;
}

/**
 * Where variant `r`'s default card stands in the fan: on a ray of the prism (FAN.x, FAN.y), FAN.step degrees from the next, the
 * first variant on top and nearest to the camera, the fan centred on the prism's level line. Stage px for x and y, world units
 * for z and the angles (the card is turned a little after its ray, and a little away).
 */
function fanPose(r, data, consts) {
    const { FAN } = consts;
    const a = ((r - (data.rows - 1) / 2) * FAN.step * Math.PI) / 180;
    return { x: FAN.x + FAN.R * Math.cos(a), y: FAN.y + FAN.R * Math.sin(a), z: ((data.rows - 1) / 2 - r) * FAN.z, s: FAN.s, rz: -a * FAN.tilt, ry: FAN.ry, rx: 0 };
}

/** How far the stack has come apart, for variant `r`: the middle variants go first, the outer ones after them. */
function splitAt(t, r, data, consts) {
    const { SPLIT } = consts;
    return p3InOut(seg(t, SPLIT.at + Math.abs(r - (data.rows - 1) / 2) * SPLIT.row, SPLIT.dur));
}

/** How far variant `r`'s default card has gone home from the fan into its cell: the first row first. */
function homeAt(t, r, consts) {
    const { HOME } = consts;
    return p3InOut(seg(t, HOME.at + r * HOME.row, HOME.dur));
}

/** How far the view has squared up to the matrix, 0 to 1. */
function settleAt(t, consts) {
    return p3InOut(seg(t, consts.SETTLE.at, consts.SETTLE.dur));
}

/** When state `c` of variant `r` starts to come out from behind the variant's default card: later states and later variants later. */
function unfoldAt(r, c, consts) {
    const { UNFOLD } = consts;
    return UNFOLD.at + c * UNFOLD.col + r * UNFOLD.row;
}

/** When the matrix of `rows` by `cols` is complete: the cards home, the states out, and the labels all the way in. */
function doneAt(rows, cols, consts) {
    const { HOME, UNFOLD, ROWLABEL, HEAD } = consts;
    const home = HOME.at + (rows - 1) * HOME.row + HOME.dur;
    const labels = Math.max(ROWLABEL.at + (rows - 1) * ROWLABEL.row + ROWLABEL.dur, HEAD.at + (cols - 1) * HEAD.col + HEAD.dur);
    const out = cols > 1 ? unfoldAt(rows - 1, cols - 1, consts) + UNFOLD.dur : 0;
    return Math.max(home, labels, out);
}

/** The first card's opacity: out of nothing in SHOW.dur seconds, or there from the first frame when a pan carries it in. */
function opacityAt(t, data, consts) {
    return data.panned ? 1 : seg(t, consts.SHOW.at, consts.SHOW.dur);
}

/**
 * One card at time `t`: variant `r` (a row), state `c` (a column, 0 the default). `x` and `y` are the stage's px (y down), `z` the
 * world's, `s` the scale and `rx`, `ry`, `rz` the turn. `op` says whether it is there (its light and its picture), `glow` is its
 * backlight's opacity, `edge` its rim's and `face` its picture's. A default card goes from the stack (all five lie on one another,
 * the first on top) to the fan to its cell; a state lies behind its variant's default card from the moment it is there and slides
 * out to its own cell.
 */
function cardAt(t, r, c, data, consts) {
    const { START, LIT, EDGE, STATE, SPLIT, UNFOLD } = consts;
    const split = splitAt(t, r, data, consts);
    const home = homeAt(t, r, consts);
    const F = fanPose(r, data, consts);
    const there = (a, b, h) => lerp(lerp(a, b, split), h, home);
    let x = there(START.x, F.x, cellX(data, 0, consts));
    const y = there(START.y, F.y, cellY(data, r, consts));
    let z = there(r === 0 ? START.lead : -r * START.stack, F.z, 0);
    const s = there(START.s, F.s, 1);
    const show = opacityAt(t, data, consts);
    // all five backlights are there from the start (on the stack they add up to white); a variant's card shows as it leaves the stack
    let op = c === 0 ? show : 0;
    let face = c === 0 ? (r === 0 ? show : show * clamp01((split - SPLIT.face.from) / SPLIT.face.span)) : 0;
    if (c > 0) {
        const from = unfoldAt(r, c, consts);
        x = lerp(cellX(data, 0, consts), cellX(data, c, consts), expoOut(seg(t, from, UNFOLD.dur)));
        z = STATE.z - c * STATE.zStep;
        op = face = t >= from ? 1 : 0;
    }
    // the backlight: the five add up to white on the stack, full colour in the fan, a quiet tint in the grid
    const light = (k) => (c === 0 ? lerp(lerp(k.stack, k.fan, split), k.grid, home) : k.state);
    return {
        x,
        y,
        z,
        s: c > 0 ? 1 : s,
        rx: there(START.rx, 0, 0),
        ry: there(START.ry, F.ry, 0),
        rz: there(0, F.rz, 0),
        op,
        glow: op * light(LIT),
        edge: face * light(EDGE),
        face
    };
}

/** How strongly the rays of light from the logo to the cards show: they come up as the stack splits and are gone as the cards go home. */
function beamAt(t, consts) {
    const { BEAM } = consts;
    return seg(t, BEAM.at, BEAM.in) * (1 - seg(t, BEAM.out.at, BEAM.out.dur));
}

/** The white light on the stack, before it splits: as strong as the first card is there, and gone as the stack comes apart. */
function whiteAt(t, data, consts) {
    const { WHITE, SPLIT } = consts;
    return opacityAt(t, data, consts) * WHITE.opacity * (1 - p3InOut(seg(t, SPLIT.at, WHITE.fade)));
}

/** How strongly the mark shows, the prism the light comes out of: it comes up in the fan and goes as the cards go home. */
function markAt(t, consts) {
    const { MARK } = consts;
    return p3InOut(seg(t, MARK.in.at, MARK.in.dur)) * (1 - seg(t, MARK.out.at, MARK.out.dur));
}

/** The opacity of the labels beside the fan: they are there while the fan is open. */
function fanLabelAt(t, consts) {
    const { FANLABEL } = consts;
    return seg(t, FANLABEL.in.at, FANLABEL.in.dur) * (1 - seg(t, FANLABEL.out.at, FANLABEL.out.dur));
}

/** The opacity of row `r`'s label in the matrix: row after row, once the cards are on their way home. */
function rowLabelAt(t, r, consts) {
    const { ROWLABEL } = consts;
    return seg(t, ROWLABEL.at + r * ROWLABEL.row, ROWLABEL.dur);
}

/** The opacity of column `c`'s head, column after column, as the states come out. */
function headAt(t, c, consts) {
    const { HEAD } = consts;
    return seg(t, HEAD.at + c * HEAD.col, HEAD.dur);
}

/**
 * The picture's view at `t`: where the draft's camera stands (`pos`) and what it looks at (`look`), world units, and how far
 * apart they are (`dist`). It starts off to the right and a little below, farther away, looking just right of the middle, with a
 * slow sway; it squares up as the matrix forms, and from then on it is at (0, 0, D) looking at the origin: the plane that holds
 * the matrix fills the frame, one world unit to the stage's pixel. (The draft's sway ran on after that; here it dies away with
 * the rest, so the matrix stands still.)
 */
function viewAt(t, consts) {
    const { D, VIEW } = consts;
    const off = 1 - settleAt(t, consts);
    const pos = [VIEW.x * off + VIEW.sway * off * Math.sin((2 * Math.PI * t) / VIEW.period), VIEW.y * off, D + VIEW.z * off];
    const look = [VIEW.look * off, 0, 0];
    return { pos, look, dist: Math.hypot(pos[0] - look[0], pos[1] - look[1], pos[2] - look[2]) };
}

/**
 * The camera of the film's ground, `{ cx, cy, z }` in the scene's own time `t`: a restrained shadow of the picture's view. It
 * leans to the right and pushes in a little while the stack splits and the fan stands open (slowly, from the start), and settles
 * back as the view squares up to the matrix. At rest (960, 540, 1) where the scene starts, which is entered from a rest, and
 * again from the moment the view is square, which is before the states have come out.
 */
function camera(t, data, consts) {
    const { LEAN, SETTLE } = consts;
    const drift = seg(t, 0, SETTLE.at) * (1 - settleAt(t, consts));
    return { cx: 960 + LEAN.x * drift, cy: 540 + LEAN.y * drift, z: 1 + LEAN.z * drift };
}

/** A font as the canvas takes it, at `size` px if that is not the font's own. */
function fontOf(f, size = f.size) {
    return `${f.weight} ${size}px '${f.family}'`;
}

/** The font for `text` in a room of `room` px: the font's own, or the biggest smaller size that fits (not below 10 px). */
function fitFont(g, f, text, room) {
    g.font = fontOf(f);
    const wide = g.measureText(text).width;
    return wide > room ? fontOf(f, Math.max(10, Math.floor((f.size * room) / wide))) : fontOf(f);
}

/**
 * The size of one label's texture in px (before the scale), `{ w, h }`, even numbers so it sits on whole pixels. spec: `{ kind,
 * text, sub?, room? }`. A `fan` label is a dot, a gap and the name, with `dot.pad` of room round the dot on the left, above and
 * below, which its glow needs (a canvas cuts a shadow at its edge); a `row` label is as wide as its `room` (the column left of the
 * matrix), a `head` as wide as its `room` (the cell) and has two lines.
 */
function labelBox(g, spec, consts) {
    const { LABELS, FONTS } = consts;
    if (spec.kind === 'row') return { w: spec.room, h: LABELS.row.h };
    if (spec.kind === 'head') return { w: spec.room, h: LABELS.head.h };
    g.font = fontOf(FONTS.fan);
    const { dot } = LABELS;
    const text = dot.pad + dot.r * 2 + dot.gap;
    return { w: Math.ceil((text + g.measureText(spec.text).width) / 2) * 2, h: LABELS.fan.h + 2 * dot.pad };
}

/**
 * Paints one label on a 2D context `g` whose canvas is `box` times consts.S: the fan's label (a dot in the variant's colour with
 * a glow, then the name; spec.color; `labelBox` leaves the room round the dot that the glow needs), a row's (the name,
 * right-aligned) or a column's head (the name and, under it, its second line, in the mono font). A name wider than its room is
 * painted smaller.
 */
function paintLabel(g, spec, box, consts) {
    const { S, LABELS, FONTS, COLORS } = consts;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, box.w * S, box.h * S);
    g.setTransform(S, 0, 0, S, 0, 0);
    if (spec.kind === 'fan') {
        const { dot } = LABELS;
        g.save();
        // a canvas's shadow is in canvas px, whatever the transform is
        g.shadowColor = spec.color;
        g.shadowBlur = dot.glow * S;
        g.fillStyle = spec.color;
        g.beginPath();
        g.arc(dot.pad + dot.r, dot.pad + LABELS.fan.dotY, dot.r, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.textAlign = 'left';
        g.textBaseline = 'alphabetic';
        g.font = fontOf(FONTS.fan);
        g.fillStyle = COLORS.fan;
        g.fillText(spec.text, dot.pad + dot.r * 2 + dot.gap, dot.pad + LABELS.fan.baseline);
        return;
    }
    g.textBaseline = 'middle';
    if (spec.kind === 'row') {
        g.textAlign = 'right';
        g.font = fitFont(g, FONTS.row, spec.text, spec.room);
        g.fillStyle = COLORS.row;
        g.fillText(spec.text, box.w, box.h / 2);
        return;
    }
    g.textAlign = 'left';
    g.font = fitFont(g, FONTS.head, spec.text, spec.room);
    g.fillStyle = COLORS.head;
    g.fillText(spec.text, 0, LABELS.head.name);
    if (spec.sub) {
        g.font = fitFont(g, FONTS.sub, spec.sub, spec.room);
        g.fillStyle = COLORS.sub;
        g.fillText(spec.sub, 0, LABELS.head.sub);
    }
}

/** The size of one of the effect textures (px): the halo and the wedge are the draft's, the rim has the shape of the cells and room round it. */
function fxSize(kind, data, consts) {
    const { FX, RIM } = consts;
    if (kind === 'rim') return [RIM.inner + 2 * RIM.margin, Math.round(RIM.inner / data.aspect) + 2 * RIM.margin];
    if (!Object.hasOwn(FX, kind)) throw new Error(`no effect texture '${kind}'`);
    return FX[kind];
}

/**
 * Paints one of the scene's effect textures on a 2D context `g` (the size `fxSize` has for `kind`), all white and tinted by the
 * material: the `halo`, a soft rounded light for a card's backlight and for the white on the stack (faded out at its edges, so the
 * plane has none); the `rim`, the light that wraps a card's edge; the `wedge`, brightest at the prism, soft along its sides, thinning
 * out towards its card. The blur is the canvas's own.
 */
function paintFx(g, kind, data, consts) {
    const { RIM } = consts;
    const [w, h] = fxSize(kind, data, consts);
    if (kind === 'halo') {
        g.filter = 'blur(44px)';
        g.fillStyle = '#fff';
        g.beginPath();
        g.roundRect(146, 98, 220, 60, 30);
        g.fill();
        g.filter = 'blur(14px)';
        g.globalAlpha = 0.6;
        g.beginPath();
        g.roundRect(166, 108, 180, 40, 20);
        g.fill();
        // The first blur is 44 px wide and its tail is still 3/255 at the top and bottom edge of this texture, which the plane would
        // show as a hard line: the outer HALO.fade of each axis is faded out to nothing.
        g.filter = 'none';
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in';
        for (const [x1, y1] of [
            [w, 0],
            [0, h]
        ]) {
            const edge = g.createLinearGradient(0, 0, x1, y1);
            edge.addColorStop(0, 'rgb(0 0 0 / 0)');
            edge.addColorStop(consts.HALO.fade, 'rgb(0 0 0 / 1)');
            edge.addColorStop(1 - consts.HALO.fade, 'rgb(0 0 0 / 1)');
            edge.addColorStop(1, 'rgb(0 0 0 / 0)');
            g.fillStyle = edge;
            g.fillRect(0, 0, w, h);
        }
        g.globalCompositeOperation = 'source-over';
    } else if (kind === 'rim') {
        g.filter = 'blur(3px)';
        g.strokeStyle = '#fff';
        g.lineWidth = RIM.line;
        g.beginPath();
        g.roundRect(RIM.margin, RIM.margin, RIM.inner, h - 2 * RIM.margin, RIM.radius);
        g.stroke();
    } else if (kind === 'wedge') {
        const along = g.createLinearGradient(0, 0, w, 0);
        along.addColorStop(0, 'rgb(255 255 255 / 0)');
        along.addColorStop(0.06, 'rgb(255 255 255 / 0.9)');
        along.addColorStop(0.55, 'rgb(255 255 255 / 0.45)');
        along.addColorStop(1, 'rgb(255 255 255 / 0.12)');
        g.fillStyle = along;
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'destination-in';
        const across = g.createLinearGradient(0, 0, 0, h);
        across.addColorStop(0, 'rgb(0 0 0 / 0)');
        across.addColorStop(0.5, 'rgb(0 0 0 / 1)');
        across.addColorStop(1, 'rgb(0 0 0 / 0)');
        g.fillStyle = across;
        g.fillRect(0, 0, w, h);
    } else throw new Error(`no effect texture '${kind}'`);
}

/** Paints a cell's picture on a 2D context `g` (a canvas of the pictures' size): cut to the matrix's rounded corners, drawn as it is. */
function paintCell(g, image, data, consts) {
    const { w, h } = data.size;
    g.beginPath();
    g.roundRect(0, 0, w, h, (w * consts.CELL.radius) / consts.CELL.of);
    g.clip();
    g.drawImage(image, 0, 0);
}

// ---------- the scene, in the page

async function statesScene(THREE, canvas, data, consts) {
    const { S, MATRIX, FONTS, HALO, RIM, MARK, BEAM, LABELS, FAN, SPECTRUM } = consts;
    const { rows, cols, grid: size } = data;
    // the labels are painted in the film's fonts, which the page declares (look.mjs FONTS)
    const fonts = Object.values(FONTS);
    const faces = await Promise.all(fonts.map((f) => document.fonts.load(fontOf(f))));
    faces.forEach((face, i) => {
        if (!face.length) throw new Error(`the page does not declare the font '${fonts[i].family}' (look.mjs FONTS): the labels are painted in the film's fonts`);
    });
    const measure = document.createElement('canvas').getContext('2d');
    if (!('filter' in measure)) throw new Error("this page's canvas has no `filter`: the halos and the rims are blurred by it (HyperFrames' Chromium has it)");
    const images = new THREE.ImageLoader();
    const [symbol, ...pictures] = await Promise.all([data.symbol, ...data.cells].map((url) => images.loadAsync(url)));

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(1920, 1080, false);
    renderer.setClearColor(0x000000, 0);
    // the picture and, over it, the labels: two renders into one frame, which is cleared once
    renderer.autoClear = false;
    const anisotropy = renderer.capabilities.getMaxAnisotropy();
    const painted = (width, height, paint) => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        paint(c.getContext('2d'));
        const texture = new THREE.CanvasTexture(c);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = anisotropy;
        return texture;
    };
    const fx = (kind) => painted(...fxSize(kind, data, consts), (g) => paintFx(g, kind, data, consts));
    const halo = fx('halo');
    const rim = fx('rim');
    const wedge = fx('wedge');
    const mark = new THREE.Texture(symbol);
    mark.colorSpace = THREE.SRGBColorSpace;
    mark.anisotropy = anisotropy;
    mark.needsUpdate = true;

    // the picture: one world unit is one stage pixel on the plane z = 0, which fills the frame when the view is square on it
    const stage = new THREE.Scene();
    const view = new THREE.PerspectiveCamera(consts.FOV, consts.ASPECT, 10, 20000);
    const add = (mesh, name, order) => {
        mesh.name = name;
        if (order !== undefined) mesh.renderOrder = order;
        stage.add(mesh);
        return mesh;
    };
    // Everything here fades, so every material is transparent from the start. three.js compiles a material that is opaque into a
    // program that forces its alpha to 1 and does not look at `transparent` or `opacity` again until `needsUpdate`, so a flag
    // flipped later would leave the frame depending on which frame was drawn first.
    const light = (map, color) => new THREE.MeshBasicMaterial({ map, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const cardGeo = new THREE.PlaneGeometry(size.cw, size.ch);
    const haloGeo = new THREE.PlaneGeometry(size.cw * HALO.w, size.ch * HALO.h);
    const [rimW, rimH] = fxSize('rim', data, consts);
    const rimGeo = new THREE.PlaneGeometry((size.cw * rimW) / RIM.inner, (size.ch * rimH) / (rimH - 2 * RIM.margin));

    // the rays of light, from the logo to each variant's card, rebuilt each frame
    const wedges = SPECTRUM.slice(0, rows).map((hue, r) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        const mesh = add(new THREE.Mesh(geometry, light(wedge, hue)), `wedge-${r}`, -1);
        mesh.material.side = THREE.DoubleSide;
        mesh.frustumCulled = false;
        return mesh;
    });
    // white light on the stack, before it splits
    const white = add(new THREE.Mesh(haloGeo, light(halo, 0xffffff)), 'white', -2);
    // the prism the light comes out of: ng-prism's mark where the stack was
    const logo = add(
        new THREE.Mesh(
            new THREE.PlaneGeometry((MARK.h * symbol.width) / symbol.height, MARK.h),
            new THREE.MeshBasicMaterial({ map: mark, transparent: true, depthWrite: false })
        ),
        'mark',
        20
    );
    const cards = [];
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
            const name = `card-${r}-${c}`;
            const group = new THREE.Group();
            group.name = name;
            const glow = new THREE.Mesh(haloGeo, light(halo, SPECTRUM[r]));
            glow.position.z = -6;
            const face = new THREE.Mesh(
                cardGeo,
                new THREE.MeshBasicMaterial({ map: painted(data.size.w, data.size.h, (g) => paintCell(g, pictures[r * cols + c], data, consts)), transparent: true })
            );
            const edge = new THREE.Mesh(rimGeo, light(rim, SPECTRUM[r]));
            edge.position.z = 0.5;
            glow.name = `${name}-glow`;
            face.name = `${name}-face`;
            edge.name = `${name}-rim`;
            // the row's default card is drawn last at the start, where the variants lie on one another
            face.renderOrder = c === 0 ? 10 - r : 1;
            group.add(glow, face, edge);
            stage.add(group);
            cards.push({ r, c, group, glow, face, edge });
        }

    // the labels, over the picture, in the stage's own pixels (y up, the stage's centre in the middle)
    const hud = new THREE.Scene();
    const flat = new THREE.OrthographicCamera(-960, 960, 540, -540, 0.1, 100);
    flat.position.z = 10;
    const label = (name, spec) => {
        const box = labelBox(measure, spec, consts);
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(box.w, box.h),
            new THREE.MeshBasicMaterial({
                map: painted(box.w * S, box.h * S, (g) => paintLabel(g, spec, box, consts)),
                transparent: true,
                depthTest: false,
                depthWrite: false
            })
        );
        mesh.name = name;
        hud.add(mesh);
        return { mesh, box };
    };
    // a label's place, as its top left corner on the stage (px, y down)
    const place = ({ mesh, box }, left, top) => mesh.position.set(left + box.w / 2 - 960, 540 - (top + box.h / 2), 0);
    const fanLabels = data.variants.map((name, r) => label(`fan-label-${r}`, { kind: 'fan', text: name, color: SPECTRUM[r] }));
    const rowRoom = MATRIX.label - MATRIX.rowGap;
    const rowLabels = data.variants.map((name, r) => {
        const row = label(`row-label-${r}`, { kind: 'row', text: name, room: rowRoom });
        place(row, size.mx - MATRIX.rowGap - rowRoom, Math.round(cellY(data, r, consts) + LABELS.row.dy - row.box.h / 2));
        return row;
    });
    const heads = data.headers.map((head, c) => {
        const col = label(`head-${c}`, { kind: 'head', text: head.name, sub: head.sub, room: size.cw });
        place(col, cellX(data, c, consts) - size.cw / 2, Math.round(size.my - MATRIX.headRise));
        return col;
    });

    // every shader is compiled and every texture is on the GPU now, so no frame of the film pays for one when a mesh first shows
    renderer.compile(stage, view);
    renderer.compile(hud, flat);
    const textures = new Set([...stage.children.flatMap((o) => (o.isGroup ? o.children : [o])), ...hud.children].map((m) => m.material.map));
    for (const tx of textures) renderer.initTexture(tx);

    const probe = new THREE.Vector3();
    const toStage = (v) => [((v.x + 1) / 2) * 1920, ((1 - v.y) / 2) * 1080];
    const shown = (mesh, opacity) => {
        mesh.material.opacity = opacity;
        mesh.visible = opacity > 0;
    };

    return {
        draw(t) {
            for (const k of cards) {
                const s = cardAt(t, k.r, k.c, data, consts);
                k.group.position.set(s.x - 960, 540 - s.y, s.z);
                k.group.rotation.set(s.rx, s.ry, s.rz);
                k.group.scale.setScalar(s.s);
                k.glow.material.opacity = s.glow;
                k.face.material.opacity = s.face;
                k.edge.material.opacity = s.edge;
                k.group.visible = s.op > 0.001;
            }
            // the view: the draft's camera, leaning after the camera the ground gets
            const pose = viewAt(t, consts);
            view.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
            view.up.set(0, 1, 0);
            view.lookAt(pose.look[0], pose.look[1], pose.look[2]);
            const lean = leanOf(camera(t, data, consts), pose.dist, consts);
            view.translateX(lean[0]);
            view.translateY(lean[1]);
            view.translateZ(lean[2]);
            view.updateMatrixWorld();
            stage.updateMatrixWorld(true);

            // the white on the stack follows the first card until it splits; the mark stands where the light comes out of
            const lead = cards[0].group;
            white.position.set(lead.position.x, lead.position.y, lead.position.z + consts.WHITE.z);
            white.rotation.copy(lead.rotation);
            white.scale.copy(lead.scale);
            shown(white, whiteAt(t, data, consts));
            const mk = markAt(t, consts);
            logo.position.set(FAN.x - 960 + MARK.dx, 540 - FAN.y, MARK.z);
            logo.scale.setScalar(1 - MARK.grow + MARK.grow * mk);
            shown(logo, mk);

            // the rays, from the logo to the middle of each variant's card's left edge, there while the fan is open
            const beam = beamAt(t, consts);
            const ox = FAN.x - 960;
            const oy = 540 - FAN.y;
            wedges.forEach((wedge, r) => {
                const k = cards[r * cols];
                const p = wedge.geometry.attributes.position;
                probe.set(-size.cw / 2, 0, 0).applyMatrix4(k.group.matrixWorld);
                const dx = probe.x - ox;
                const dy = probe.y - oy;
                const len = Math.hypot(dx, dy) || 1;
                const nx = -dy / len;
                const ny = dx / len;
                const w1 = size.ch * BEAM.w1 * k.group.scale.x;
                p.setXYZ(0, ox + nx * BEAM.w0, oy + ny * BEAM.w0, BEAM.z);
                p.setXYZ(1, probe.x + nx * w1, probe.y + ny * w1, probe.z + BEAM.z);
                p.setXYZ(2, probe.x - nx * w1, probe.y - ny * w1, probe.z + BEAM.z);
                p.setXYZ(3, ox - nx * BEAM.w0, oy - ny * BEAM.w0, BEAM.z);
                p.needsUpdate = true;
                shown(wedge, beam * BEAM.opacity);
            });

            // the labels: beside the fan while it is open, then the matrix's own
            const fanOn = fanLabelAt(t, consts);
            fanLabels.forEach((fl, r) => {
                const [px, py] = toStage(
                    probe
                        .set(size.cw / 2 + LABELS.fan.dx, 0, 0)
                        .applyMatrix4(cards[r * cols].group.matrixWorld)
                        .project(view)
                );
                // the dot stands at the card's right edge plus dx; the room round it is left of that, and above and below
                place(fl, px - LABELS.dot.pad, py + LABELS.fan.dy - fl.box.h / 2);
                shown(fl.mesh, fanOn);
            });
            rowLabels.forEach((row, r) => shown(row.mesh, rowLabelAt(t, r, consts)));
            heads.forEach((head, c) => shown(head.mesh, headAt(t, c, consts)));

            renderer.clear();
            renderer.render(stage, view);
            renderer.render(hud, flat);
        }
    };
}

// ---------- the pattern

const refOf = (spec) => {
    if (typeof spec.cells !== 'string' || !/^[^/]+\/[^/]+$/.test(spec.cells))
        throw new Error(
            `scene '${spec.id}': a states scene needs cells: 'build/prefix', the lifted cells of the matrix: the shot '<prefix>-<variant><state>' for each (got ${String(spec.cells)})`
        );
    return spec.cells;
};

// The names of a list of a spec (`what`: 'variant' or 'state'), checked: 1 to `max`, each a name.
function namesOf(spec, what, max, why) {
    const list = spec[`${what}s`];
    const refuse = (message) => {
        throw new Error(`scene '${spec.id}': ${message}`);
    };
    if (!Array.isArray(list)) refuse(`a states scene needs ${what}s, ${why}`);
    if (!list.length) refuse(`a states scene needs at least one ${what} (got none)`);
    if (list.length > max)
        refuse(
            `a states scene shows at most ${max} ${what}s${what === 'variant' ? ", one colour of the brand's spectrum each" : ', the matrix has no room for narrower cells'} (got ${list.length})`
        );
    list.forEach((name, i) => {
        if (typeof name !== 'string' || !name) refuse(`${what} ${i} needs a name (got ${String(name)})`);
    });
    return list;
}

const variantsOf = (spec) => namesOf(spec, 'variant', SPECTRUM.length, 'the cards of the fan and the rows of the matrix, by name');
const statesOf = (spec) => namesOf(spec, 'state', MAX_STATES, 'the columns of the matrix, the first the default one (a name each)');

// The headers of a spec, one for each state, checked: [{ name, sub }].
function headersOf(spec, states) {
    const { id, headers } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    if (!Array.isArray(headers)) refuse("a states scene needs headers, the head over each state's column ({ name, sub } for each state)");
    if (headers.length !== states.length) refuse(`headers has ${headers.length} entries for ${states.length} states: one { name, sub } for each state`);
    return headers.map((head, i) => {
        const { name, sub = '' } = head ?? {};
        if (typeof name !== 'string' || !name) refuse(`header ${i} needs a name, the text of its column's head (got ${String(name)})`);
        if (typeof sub !== 'string') refuse(`header ${i} ('${name}'): sub must be a string, the second line under the name (got ${String(sub)})`);
        return { name, sub };
    });
}

// The shot of cell (r, c): '<build>/<prefix>-<r><c>', the way the lift names it.
const cellRef = (cells, r, c) => `${cells}-${r}${c}`;

function sceneData(spec, ctx) {
    const { id, dur } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    const variants = variantsOf(spec);
    const states = statesOf(spec);
    const headers = headersOf(spec, states);
    const cells = refOf(spec);
    if (!Number.isFinite(dur) || dur <= 0) refuse(`dur must be a number of seconds above 0 (got ${String(dur)})`);
    const [rows, cols] = [variants.length, states.length];

    // The cells are one page's captured cells: all one size, read from the PNGs' headers, so a cell that does not line up is
    // refused here, with its shot and both sizes. The size is the matrix's cell shape.
    const shots = variants.flatMap((_, r) => states.map((__, c) => ctx.shot(cellRef(cells, r, c))));
    const sizes = shots.map((shot) => {
        try {
            return pngSize(shot.file);
        } catch (e) {
            return refuse(`shot '${shot.ref}' (${shot.file}) cannot be used as a cell of the matrix: ${e.message}`);
        }
    });
    const [first] = sizes;
    sizes.forEach((size, i) => {
        if (size.w !== first.w || size.h !== first.h)
            refuse(
                `cell '${shots[i].ref}' is ${size.w} x ${size.h} but '${shots[0].ref}' is ${first.w} x ${first.h}: the cells have to be one capture of the same size, pixel for pixel`
            );
    });
    const aspect = first.w / first.h;
    const matrix = grid(rows, cols, aspect, consts);
    // a full matrix has to end above the caption: cells that are too tall for it are no cells of an Overview page
    const bottom = consts.MATRIX.top + consts.MATRIX.maxRows * matrix.ch + (consts.MATRIX.maxRows - 1) * consts.MATRIX.gy;
    if (bottom > consts.MATRIX.bottom)
        refuse(
            `the cells are ${first.w} x ${first.h} and too tall for the matrix: ${consts.MATRIX.maxRows} rows of them would reach y ${n2(bottom)}, where the caption's band starts at ${consts.MATRIX.bottom}`
        );

    // the matrix has to be complete before the scene ends: a pan in takes the first seconds of the scene's time, a pan out the last
    const done = n2(doneAt(rows, cols, consts));
    const own = n2(dur - standsAt(spec.edges));
    const room = own - (spec.edges?.out === 'pan' ? PAN.dur : 0);
    if (room + 1e-6 < done) refuse(`the matrix has unfolded ${done} s after the scene stands, but it has ${n2(room)} s of its own: lengthen dur`);

    return {
        rows,
        cols,
        variants,
        headers,
        cells: shots.map((shot) => shot.url),
        symbol: SYMBOL,
        size: first,
        aspect,
        grid: matrix,
        done,
        panned: spec.edges?.in === 'pan'
    };
}

const consts = {
    FOV,
    ASPECT: 16 / 9,
    // the view's distance at which the plane z = 0 fills the frame: one world unit is one stage px
    D: 540 / Math.tan(((FOV / 2) * Math.PI) / 180),
    // the labels are painted at this many px to a px of the stage
    S: 2,
    // the matrix (stage px): cells at most `cw` wide, `gx` and `gy` apart; the label column of `label` px ahead of it, `rowGap` of it
    // empty; `side` of stage left of the label column (and right of the matrix) when four columns of cells fill it; the top of a
    // full matrix (five rows) and where the caption's band starts, below it; the heads stand `headRise` above it
    MATRIX: { cw: 330, gx: 18, gy: 16, label: 200, rowGap: 26, side: 173, top: 214, bottom: 756, headRise: 62, maxRows: SPECTRUM.length },
    // the fan: its prism (px), the radius of its rays, the angle (degrees) and the depth (world units) between two, how big a card
    // is in it and how it is turned (a share of its ray's angle, and away)
    FAN: { x: 560, y: 474, R: 640, step: 14, z: 34, s: 1.18, tilt: 0.7, ry: -0.16 },
    // the stack: where the five lie on one another, its scale and turn, the first card's depth and the others' step behind it
    START: { x: 560, y: 474, s: 1.5, ry: -0.16, rx: 0.08, lead: 3, stack: 0.6 },
    // a state's card lies this far behind its variant's, and a step further for each state
    STATE: { z: -3, zStep: 1.5 },
    // a card's backlight and its rim, as opacities: on the stack (five add up to white), in the fan, in the grid, and for a state
    LIT: { stack: 0.78, fan: 1, grid: 0.34, state: 0.24 },
    EDGE: { stack: 0.35, fan: 0.95, grid: 0.28, state: 0.2 },
    // when: the stack comes up; it splits (the fan opens, an outer row `row` s after the one inside it, a card's picture showing
    // from `face.from` of its way, `face.span` long); the view squares up; the cards go home (a row `row` s after the one before);
    // the states come out; the rays; the white on the stack goes; the mark; the labels beside the fan, the rows' and the heads'
    SHOW: { at: 0.05, dur: 0.4 },
    SPLIT: { at: 1.05, dur: 1.6, row: 0.05, face: { from: 0.04, span: 0.22 } },
    SETTLE: { at: 3.35, dur: 1.6 },
    HOME: { at: 3.35, dur: 1.5, row: 0.04 },
    UNFOLD: { at: 4.55, dur: 0.9, col: 0.13, row: 0.05 },
    // a ray: from its origin's `w0` wide to `w1` of a card's height at its card, `z` behind the picture, at `opacity` at most
    BEAM: { at: 1.1, in: 0.5, out: { at: 3.2, dur: 0.5 }, opacity: 0.55, w0: 10, w1: 0.42, z: -8 },
    WHITE: { opacity: 0.55, fade: 0.7, z: -7 },
    // the mark: its height, how far left of the prism it stands, how far in front of the cards, and how much it grows as it comes up
    MARK: { in: { at: 2.0, dur: 0.45 }, out: { at: 3.15, dur: 0.45 }, h: 74, dx: -30, z: 12, grow: 0.15 },
    FANLABEL: { in: { at: 2.35, dur: 0.45 }, out: { at: 3.25, dur: 0.3 } },
    ROWLABEL: { at: 4.6, row: 0.04, dur: 0.45 },
    HEAD: { at: 4.8, col: 0.1, dur: 0.45 },
    // the view: off to the right (x), below (y) and farther away (z) at the start, looking `look` right of the middle, swaying by
    // `sway` with a period of `period` s (the draft's loop); the ground's camera leans by `LEAN` at most, in px and a share of zoom
    VIEW: { x: 90, y: -30, z: 160, look: 40, sway: 20, period: 8.6 },
    LEAN: { x: 20, y: 4, z: 0.01 },
    // the soft sound of the fan splitting: a file of the film's sound effects, its time in the scene's own time, its volume
    SOUND: { name: 'whoosh-short', at: 1.1, volume: 0.16 },
    // the halo's texture (the rays' wedge is 256 x 64); the halo plane's size in cells and the share of its texture, at each edge,
    // that fades out; the cells' corners (14 px of 504); the rim
    FX: { halo: [512, 256], wedge: [256, 64] },
    HALO: { w: 2.5, h: 4.4, fade: 0.08 },
    CELL: { radius: 14, of: 504 },
    RIM: { margin: 24, inner: 1008, radius: 26, line: 5 },
    // the labels' boxes and where things lie in them (px): the fan label's height (the dot's room, `pad`, comes on top of it above
    // and below), how far right of its card's edge its dot stands, the shift of its middle from its card's, its dot's centre and the
    // name's baseline; the dot's radius, its gap to the name, the blur of its glow and the room round it that glow needs (1.5 x the
    // blur, 3 sigma of it, where a shadow has faded out); a row label's height and the shift of its middle from its row's; a
    // head's height and where its two lines are
    LABELS: {
        fan: { h: 36, dx: 30, dy: -2, dotY: 19, baseline: 26 },
        dot: { r: 5, gap: 12, glow: 12, pad: 18 },
        row: { h: 28, dy: -1 },
        head: { h: 48, name: 12, sub: 38 }
    },
    // the film's fonts (look.mjs FONTS), which the page declares
    FONTS: {
        fan: { weight: 650, size: 24, family: 'Inter Prism' },
        row: { weight: 600, size: 20, family: 'Inter Prism' },
        head: { weight: 650, size: 20, family: 'Inter Prism' },
        sub: { weight: 400, size: 15, family: 'JBM Prism' }
    },
    COLORS: { fan: '#f1f5f9', row: '#e2e8f0', head: '#f1f5f9', sub: '#8a98b3' },
    // a variant's colour, by its index
    SPECTRUM
};

export const states = {
    name: 'states',
    consts,
    pure: [
        clamp01,
        seg,
        lerp,
        p3InOut,
        expoOut,
        grid,
        cellX,
        cellY,
        fanPose,
        splitAt,
        homeAt,
        settleAt,
        unfoldAt,
        doneAt,
        opacityAt,
        cardAt,
        beamAt,
        whiteAt,
        markAt,
        fanLabelAt,
        rowLabelAt,
        headAt,
        viewAt,
        camera,
        leanOf,
        fontOf,
        fitFont,
        labelBox,
        paintLabel,
        fxSize,
        paintFx,
        paintCell
    ],
    scene: statesScene,
    shots: (spec) => {
        const [cells, variants, states] = [refOf(spec), variantsOf(spec), statesOf(spec)];
        return variants.flatMap((_, r) => states.map((__, c) => cellRef(cells, r, c)));
    },
    data: sceneData,
    camera,
    // one soft whoosh-short as the stack splits and the rays set off
    sfx: (spec, c) => [{ name: c.SOUND.name, at: c.SOUND.at, volume: c.SOUND.volume }]
};
