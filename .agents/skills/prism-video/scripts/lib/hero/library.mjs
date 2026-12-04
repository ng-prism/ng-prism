// The hero pattern `library`, "the library as a landscape" (the maintainer's approved draft, idea-library.js): every showcase of
// the library lies as a tile on a plane, seen from above and behind. A scan line in the brand's spectrum runs across it, and each
// tile it passes rises and shows its real render with its label; then one tile lifts towards the camera, which swings overhead,
// and the styleguide's window unfolds out of that tile's picture and lands exactly where an app beat's window sits (240, 90,
// 1440x900, radius 12), so the next scene, which the film enters by `from: 'handover'`, takes over in the same picture.
//
// A scene of this kind:
//   { id, kind: 'library', dur, tiles: { name, shot: 'build/name', badge, tone }[], dive, window: 'build/state', crop, cap }
//   tiles   the library's showcases, in reading order; one per tile (up to 36), on a grid as near to square as the count allows
//           (five by five for the draft's 25). `shot` is the tile's own picture (a shot of the showcase, lifted with a "shot"
//           step), `name` and `badge` are painted on the label strip under it, the badge in the colour of its `tone`: good
//           (cyan), warn (amber), bad (rose) or none (slate; the tile has no shimmer in a colour of its own, only the faint
//           blue glow the draft gives a tile without a score). `badge` may be left out (no pill)
//   dive    the index of the tile the camera dives into and the window opens from: the one whose page the film goes on with
//   window  the shot of the styleguide that tile's page is, which the window shows and lands on
//   crop    required: where the dive tile's picture lies in that window, `{ x, y, w, h }` in px of the 1440x900 window and as
//           wide as 456:285; the window opens from there and the camera ends framed on it, so a wrong one unfolds the window
//           from the wrong spot. A film takes it from what it measured in the lift (`box` of a mark on the page's demo), as
//           the tile's shot is taken of the same region. The draft's playground shows the Button at { x: 732, y: 272,
//           w: 256, h: 160 }
//   dur     long enough for the window to land (6.45 + 0.95 s after the scene stands, with a pan in or out taken off what dur
//           has); what is left it holds
// The timings are the draft's: the line runs 0.6 to 3.0 s, the dive 4.4 to 6.7 s, the window opens 6.45 to 7.4 s. The caption is
// the film's, over the lower third; the draft's own caption, its ground and its fade at the end of the loop are not here.
//
// The ground is the film's: the landscape is drawn on the transparent canvas with no fill or glow of its own. A scene that a pan
// brings in (`edges.in === 'pan'`) has its landscape from the first frame, where one that is cut or handed in fades it in from
// nothing as the draft does. A camera for the ground (`camera`) leans after the picture's camera a little, while it drifts and
// swings overhead, and is at rest where the scene starts and again as the window has landed. The view is placed by it too (the
// picture leans with the ground), so the two never part.
//
// The pictures of the tiles are painted into one atlas when the scene is built (5x5 cells of 480x360: the shot, covering a
// 456x285 thumbnail inset 12 px, and the label strip under it), which one texture carries.
/* global document -- the scene paints its textures on canvases of the page */
import { SPECTRUM, n2 } from '../look.mjs';
import { PAN, standsAt } from '../space.mjs';
import { BOX, CSS_SHADOW, H, LANDED, PLAIN_VERT, W, clamp01, lerp, p2InOut, p3InOut, seg } from './window.mjs';

const FOV = 32;
const ASPECT = 16 / 9;
// a tile and the grid's steps (world units), the atlas' cell and the thumbnail in it (px)
const TW = 1.6;
const TD = 1.2;
const GX = 1.88;
const GZ = 1.48;
const CELL = { w: 480, h: 360 };
const THUMB = { x: 12, y: 12, w: 456, h: 285, r: 10 };
// the thumbnail's width in the world, and how far its centre lies from the tile's along z (north is -z)
const THUMB_W = (THUMB.w / CELL.w) * TW;
const THUMB_DZ = ((THUMB.y + THUMB.h / 2) / CELL.h) * TD - TD / 2;
// the atlas of a full grid is 6 x 480 px wide, which every GPU holds
const MAX_TILES = 36;
// when: the scan line (it lights a tile when it stands on its centre), the dive, the window unfolding
const SCAN = { at: 0.6, dur: 2.4 };
const DIVE = { at: 4.4, dur: 2.3 };
const OPEN = { at: 6.45, dur: 0.95 };
const SHADOW = 240;

// The window: its shader draws the window's picture inside a rounded rectangle that grows from the crop to the whole window, with
// the app window's own edge, ring and (in a mesh of its own behind) shadow, as the shared landed window has them. Everything is in
// px from the window's centre, which is the stage's centre, y up.
const WINDOW_FRAG = `
    uniform sampler2D uWin;
    uniform vec4 uRect;
    uniform float uRadius, uLand;
    uniform vec2 uSize;
    varying vec2 vUv;
    ${BOX}
    ${CSS_SHADOW}
    ${LANDED}
    void main() {
      vec2 q = (vUv - 0.5) * uSize;
      vec2 p = q - uRect.xy;
      vec3 col = texture2D(uWin, q / vec2(${W}.0, ${H}.0) + 0.5).rgb;
      gl_FragColor = landedEdge(col, box(p, uRect.zw, uRadius), p, uRect.zw, uLand);
    }`;
const SHADOW_FRAG = `
    uniform vec4 uRect;
    uniform float uLand;
    uniform vec2 uSize;
    varying vec2 vUv;
    ${CSS_SHADOW}
    void main() {
      vec2 p = (vUv - 0.5) * uSize - uRect.xy;
      gl_FragColor = vec4(0.0, 0.0, 0.0, cssShadow(p, uRect.zw) * uLand);
    }`;

// ---------- the pure parts: the tests run these, and the page runs their source

function p3Out(x) {
    return 1 - Math.pow(1 - x, 3);
}

/** The inverse of p2InOut: the x at which it has come `y` of its way. */
function p2Inverse(y) {
    return y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt((1 - y) / 2);
}

/** The grid of `n` tiles: as near to square as the count allows. */
function gridOf(n) {
    const cols = Math.ceil(Math.sqrt(n));
    return { cols, rows: Math.ceil(n / cols) };
}

/** Where each of the `n` tiles stands: the cell (c, r) and the centre (x, z) in the world, the grid centred on the origin. */
function layout(n, consts) {
    const { cols, rows } = gridOf(n);
    return Array.from({ length: n }, (_, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        // a short last row stands in the middle
        const inRow = Math.min(cols, n - r * cols);
        return { c, r, x: (c - (inRow - 1) / 2) * consts.GX, z: (r - (rows - 1) / 2) * consts.GZ };
    });
}

/** The scan line's z: it waits beyond the grid's far row (z0), runs with p2InOut to beyond its near row (z1), and stays there. */
function lineZ(t, data, consts) {
    return lerp(data.z0, data.z1, p2InOut(seg(t, consts.SCAN.at, consts.SCAN.dur)));
}

/** How strongly the line shows: it comes up just before it runs and is gone by the dive. */
function lineOn(t, consts) {
    const end = consts.SCAN.at + consts.SCAN.dur;
    return seg(t, consts.SCAN.at - 0.2, 0.3) * (1 - seg(t, end - 0.05, 0.35));
}

/** When the line stands on a tile whose centre lies at `z`. */
function hitAt(z, data, consts) {
    return consts.SCAN.at + consts.SCAN.dur * p2Inverse(clamp01((z - data.z0) / (data.z1 - data.z0)));
}

/** How far the dive is, 0 to 1. */
function diveAt(t, consts) {
    return p3InOut(seg(t, consts.DIVE.at, consts.DIVE.dur));
}

/** How far the window has unfolded, 0 to 1. */
function openAt(t, consts) {
    return p3InOut(seg(t, consts.OPEN.at, consts.OPEN.dur));
}

/** How far the grid has gone from under the window: from a sixth of the unfold on, wholly gone when the window has landed. */
function awayAt(t, consts) {
    return clamp01((seg(t, consts.OPEN.at, consts.OPEN.dur) - consts.AWAY) / (1 - consts.AWAY));
}

/** How far the window looks like the app's (its shadow, its ring, a crisp edge): from 60 % of the unfold, 1 when it has landed. */
function landAt(t, consts) {
    return clamp01((seg(t, consts.OPEN.at, consts.OPEN.dur) - consts.LAND) / (1 - consts.LAND));
}

/** The grid's opacity: out of nothing in 0.5 s as the draft has it, or there from the first frame when a pan carries it in. */
function opacityAt(t, data, consts) {
    return data.panned ? 1 : seg(t, 0, consts.FADE);
}

/** The height of the chosen tile's top: a risen tile's, plus its lift towards the camera by `dive` of its way. */
function heroTop(dive, consts) {
    return consts.H0 + consts.H1 + consts.HERO_RISE * dive;
}

/** The ring round the chosen tile: it comes up as the dive begins and goes as the window opens. */
function ringAt(t, consts) {
    return seg(t, consts.DIVE.at - 0.1, 0.5) * (1 - seg(t, consts.OPEN.at - 0.2, 0.4));
}

/**
 * One tile at time `t`, the tile at `z` (the chosen one if `hero`): how risen it is and how lit, the flash as the line passes, how
 * far it sinks back as the camera picks the chosen one, its height and its brightness. Nothing happens to it before the line has
 * reached its centre (`hit`).
 */
function tileAt(z, hero, t, data, consts) {
    const hit = hitAt(z, data, consts);
    const dive = diveAt(t, consts);
    const lit = seg(t, hit, consts.LIT);
    const rise = p3Out(seg(t, hit, consts.RISE));
    const flash = t >= hit ? Math.exp(-(t - hit) / consts.FLASH) : 0;
    const sink = hero ? 0 : dive;
    const h = consts.H0 + consts.H1 * rise * (1 - 0.7 * sink) + (hero ? consts.HERO_RISE * dive : 0);
    return { hit, lit, rise, flash, sink, h, bright: (1 + 0.7 * flash) * (1 - 0.45 * sink) };
}

/**
 * The window's rectangle at `u` (0 to 1) of its unfold, in px from the window's centre (y up) with the corner radius: it opens
 * from the crop, where the tile's picture lies in it, to the whole window, whose centre is the stage's.
 */
function unfold(u, crop, consts) {
    const hw = consts.W / 2;
    const hh = consts.H / 2;
    const left = -hw + crop.x * (1 - u);
    const right = hw - (consts.W - crop.x - crop.w) * (1 - u);
    const top = hh - crop.y * (1 - u);
    const bottom = -hh + (consts.H - crop.y - crop.h) * (1 - u);
    return { cx: (left + right) / 2, cy: (top + bottom) / 2, hx: (right - left) / 2, hy: (top - bottom) / 2, radius: lerp(6, 12, u) };
}

/** The overview at time `t`: the camera's place and what it looks at, drifting slowly; the draft's, grown with the grid. */
function overview(t, data, consts) {
    const o = consts.OVERVIEW;
    const k = t / o.loop;
    const at = (a, d) => [(a[0] + d[0] * k) * data.fit, (a[1] + d[1] * k) * data.fit, (a[2] + d[2] * k) * data.fit];
    return { p: at(o.p, o.dp), look: at(o.look, o.dlook) };
}

/**
 * Where the dive ends: straight above the chosen tile's picture, as high as that takes for the picture to be as wide as the crop
 * and to lie where the crop does on the stage ((240, 90) is the window's corner). `hero` is the tile's { x, z }.
 */
function overhead(hero, crop, consts) {
    const wide = (consts.THUMB_W * 1920) / crop.w;
    const dist = wide / (2 * Math.tan(((consts.FOV / 2) * Math.PI) / 180) * consts.ASPECT);
    const px = wide / 1920;
    // where the crop's centre lies from the stage's centre, which the picture's centre has to be put on
    const sx = crop.x + 240 + crop.w / 2 - 960;
    const sy = crop.y + 90 + crop.h / 2 - 540;
    return [hero.x - sx * px, heroTop(1, consts) + 0.002 + dist, hero.z + consts.THUMB_DZ - sy * px];
}

/**
 * The picture's camera at time `t`: from the overview (which drifts until the dive begins and then holds) to straight above the
 * chosen tile by `dive`, rising a little on the way. `dist` is how far it stands from the chosen tile's top.
 */
function viewAt(t, data, consts) {
    const dive = diveAt(t, consts);
    const from = overview(Math.min(t, consts.DIVE.at), data, consts);
    const to = data.end;
    const pos = [lerp(from.p[0], to[0], dive), lerp(from.p[1], to[1], dive) + Math.sin(Math.PI * dive) * consts.ARC, lerp(from.p[2], to[2], dive)];
    return { pos, from, to, dive, dist: Math.hypot(pos[0] - data.hero.x, pos[1] - heroTop(dive, consts), pos[2] - data.hero.z) };
}

/**
 * The scene's camera, which the film's ground follows (`{ cx, cy, z }`, as every camera of the film), a restrained shadow of the
 * picture's own: it leans to the right and pushes in a little while the overview drifts, leans on (up, and in) as the camera swings
 * overhead and settles back as the dive ends. At rest where the scene starts (it is entered from a rest) and again when the dive is
 * over, which is before the window has landed on an app beat whose camera starts at rest.
 */
function camera(t, data, consts) {
    const dive = diveAt(t, consts);
    const drift = clamp01(t / consts.DIVE.at) * (1 - dive);
    const swing = 4 * dive * (1 - dive);
    const { DRIFT, SWING } = consts.LEAN;
    return { cx: 960 + DRIFT.x * drift + SWING.x * swing, cy: 540 + DRIFT.y * drift + SWING.y * swing, z: 1 + DRIFT.z * drift + SWING.z * swing };
}

/**
 * What the camera of the ground does to the picture's camera, as a move along the camera's own axes (right, up, forward) in world
 * units: the picture leans after the ground by `cam.cx - 960` px sideways and `540 - cam.cy` up, `dist` being how far the camera
 * stands from what it looks at, and pushes in by `cam.z`.
 */
function leanOf(cam, dist, consts) {
    const px = (2 * dist * Math.tan(((consts.FOV / 2) * Math.PI) / 180)) / 1080;
    return [(cam.cx - 960) * px, (540 - cam.cy) * px, -dist * (1 - 1 / cam.z)];
}

/**
 * Paints the atlas on a 2D context `g` (cols x rows cells of 480 x 360): in each tile's cell its shot, covering the thumbnail
 * (centred, as much of the shot as has the thumbnail's aspect), and under it the label strip: the name and the badge in a pill, in
 * the tone's colour. A name too long for the room it has shrinks. `images[i]` is tile i's shot.
 */
function paintAtlas(g, data, consts, images) {
    const { CELL, THUMB, COLORS, FONTS, TONES } = consts;
    const round = (x, y, w, h, r) => {
        g.beginPath();
        g.roundRect(x, y, w, h, r);
    };
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    data.tiles.forEach((tile, i) => {
        const X = (i % data.cols) * CELL.w;
        const Y = Math.floor(i / data.cols) * CELL.h;
        g.fillStyle = COLORS.cell;
        g.fillRect(X, Y, CELL.w, CELL.h);
        g.save();
        round(X + THUMB.x, Y + THUMB.y, THUMB.w, THUMB.h, THUMB.r);
        g.clip();
        const im = images[i];
        const iw = im.naturalWidth || im.width;
        const ih = im.naturalHeight || im.height;
        const k = Math.max(THUMB.w / iw, THUMB.h / ih);
        const sw = THUMB.w / k;
        const sh = THUMB.h / k;
        g.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, X + THUMB.x, Y + THUMB.y, THUMB.w, THUMB.h);
        g.restore();
        g.strokeStyle = COLORS.frame;
        g.lineWidth = 2;
        round(X + THUMB.x, Y + THUMB.y, THUMB.w, THUMB.h, THUMB.r);
        g.stroke();
        // the badge's pill, right-aligned, and then the name in what is left of the strip
        let room = CELL.w - 2 * 18;
        if (tile.badge) {
            const colour = TONES[tile.tone];
            g.font = `${FONTS.badge.weight} ${FONTS.badge.size}px '${FONTS.badge.family}'`;
            const w = g.measureText(tile.badge).width;
            const left = X + CELL.w - 18 - w - 30;
            g.fillStyle = `${colour}22`;
            round(left, Y + 318, w + 30, 30, 15);
            g.fill();
            g.fillStyle = colour;
            g.beginPath();
            g.arc(left + 13, Y + 333, 4, 0, 7);
            g.fill();
            g.fillText(tile.badge, left + 22, Y + 339);
            room = left - 14 - (X + 18);
        }
        const name = FONTS.name;
        g.font = `${name.weight} ${name.size}px '${name.family}'`;
        const wide = g.measureText(tile.name).width;
        if (wide > room) g.font = `${name.weight} ${Math.max(14, Math.floor((name.size * room) / wide))}px '${name.family}'`;
        g.fillStyle = COLORS.name;
        g.fillText(tile.name, X + 18, Y + 340);
    });
}

/**
 * Paints one of the scene's effect textures on a 2D context `g` (the size consts.FX has for `kind`): the scan's `line`, `sheet`
 * and `wash` (the film's spectrum, faded out at both ends), the `glow` under a tile, the floor's `dots`, the `skeleton` of a tile
 * the line has not reached, and the chosen tile's `ring`.
 */
function paintFx(g, kind, consts) {
    const [w, h] = consts.FX[kind];
    const colours = consts.SPECTRUM;
    const spectrum = () => {
        const l = g.createLinearGradient(0, 0, w, 0);
        colours.forEach((c, i) => l.addColorStop(0.08 + (i / (colours.length - 1)) * 0.84, c));
        return l;
    };
    // fades both ends of a horizontal band, and its top and bottom by `rows` ([offset, alpha][])
    const band = (rows, edge) => {
        g.fillStyle = spectrum();
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'destination-in';
        const v = g.createLinearGradient(0, 0, 0, h);
        rows.forEach(([o, a]) => v.addColorStop(o, `rgba(0,0,0,${a})`));
        g.fillStyle = v;
        g.fillRect(0, 0, w, h);
        const l = g.createLinearGradient(0, 0, w, 0);
        l.addColorStop(0, 'rgba(0,0,0,0)');
        l.addColorStop(edge, '#000');
        l.addColorStop(1 - edge, '#000');
        l.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = l;
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'source-over';
    };
    const round = (x, y, rw, rh, r) => {
        g.beginPath();
        g.roundRect(x, y, rw, rh, r);
    };
    if (kind === 'line')
        band(
            [
                [0, 0],
                [0.35, 0.5],
                [0.5, 1],
                [0.65, 0.5],
                [1, 0]
            ],
            0.14
        );
    else if (kind === 'sheet')
        band(
            [
                [0, 0],
                [0.55, 0.12],
                [0.85, 0.45],
                [1, 1]
            ],
            0.2
        );
    else if (kind === 'wash')
        band(
            [
                [0, 0],
                [0.7, 0.35],
                [1, 1]
            ],
            0.2
        );
    else if (kind === 'glow') {
        const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        r.addColorStop(0, 'rgba(255,255,255,1)');
        r.addColorStop(0.35, 'rgba(255,255,255,0.45)');
        r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r;
        g.fillRect(0, 0, w, w);
    } else if (kind === 'dots') {
        // the canvas' dot grid, fading out from the middle
        for (let y = 16; y < w; y += 32)
            for (let x = 16; x < w; x += 32) {
                const d = Math.hypot(x - w / 2, y - w / 2) / (w / 2);
                const a = 0.55 * Math.max(0, 1 - d * d);
                if (a <= 0.01) continue;
                g.fillStyle = `rgba(148,163,184,${a})`;
                g.beginPath();
                g.arc(x, y, 1.7, 0, Math.PI * 2);
                g.fill();
            }
    } else if (kind === 'skeleton') {
        // an unrendered tile: its frame and two placeholder bars
        g.fillStyle = '#0e1525';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#111a2d';
        round(12, 12, 456, 285, 10);
        g.fill();
        g.strokeStyle = 'rgba(241,245,249,0.09)';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = 'rgba(241,245,249,0.09)';
        round(18, 322, 150, 16, 8);
        g.fill();
        g.fillStyle = 'rgba(241,245,249,0.06)';
        round(372, 318, 90, 30, 15);
        g.fill();
    } else if (kind === 'ring') {
        // the chosen tile's outline, in the spectrum
        g.shadowColor = 'rgba(0,207,234,0.9)';
        g.shadowBlur = 22;
        g.strokeStyle = spectrum();
        g.lineWidth = 6;
        round(40, 40, 480, 360, 16);
        g.stroke();
        g.shadowBlur = 0;
        g.lineWidth = 3;
        g.stroke();
    } else throw new Error(`no effect texture '${kind}'`);
}

// ---------- the scene, in the page

async function libraryScene(THREE, canvas, data, consts) {
    const { W, H, TW, TD, FX, CELL } = consts;
    // the labels are painted in the film's fonts, which the page declares (look.mjs FONTS)
    const fonts = Object.values(consts.FONTS);
    const faces = await Promise.all(fonts.map((f) => document.fonts.load(`${f.weight} ${f.size}px '${f.family}'`)));
    faces.forEach((face, i) => {
        if (!face.length) throw new Error(`the page does not declare the font '${fonts[i].family}' (look.mjs FONTS): the tiles' labels are painted in the film's fonts`);
    });
    const images = new THREE.ImageLoader();
    const [photo, ...shots] = await Promise.all([new THREE.TextureLoader().loadAsync(data.window), ...data.tiles.map((tile) => images.loadAsync(tile.url))]);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(1920, 1080, false);
    renderer.setClearColor(0x000000, 0);
    // the landscape and, over it, the window: two renders into one frame, which is cleared once
    renderer.autoClear = false;
    const anisotropy = renderer.capabilities.getMaxAnisotropy();
    const texture = (tx, colorSpace) => {
        tx.colorSpace = colorSpace;
        tx.anisotropy = anisotropy;
        return tx;
    };
    const painted = (width, height, paint, colorSpace = THREE.SRGBColorSpace) => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        paint(c.getContext('2d'));
        return texture(new THREE.CanvasTexture(c), colorSpace);
    };
    const T = Object.fromEntries(Object.entries(FX).map(([kind, [w, h]]) => [kind, painted(w, h, (g) => paintFx(g, kind, consts))]));
    const atlas = painted(data.cols * CELL.w, data.rows * CELL.h, (g) => paintAtlas(g, data, consts, shots));
    // the window's shot is drawn as it is: no colour conversion either way, so the app beat's window has the same pixels
    texture(photo, THREE.NoColorSpace).minFilter = THREE.LinearMipmapLinearFilter;

    const stage = new THREE.Scene();
    const view = new THREE.PerspectiveCamera(consts.FOV, consts.ASPECT, 0.1, 200);
    const add = (mesh, name) => {
        mesh.name = name;
        stage.add(mesh);
        return mesh;
    };
    const flat = (w, d, material) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
        mesh.rotation.x = -Math.PI / 2;
        return mesh;
    };
    const additive = (map, color, opacity = 0) =>
        new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });

    const floor = add(flat(19 * data.fit, 19 * data.fit, new THREE.MeshBasicMaterial({ map: T.dots, transparent: true, opacity: 0.5, depthWrite: false })), 'floor');
    floor.position.y = -0.002;
    floor.renderOrder = -2;

    const slots = layout(data.tiles.length, consts);
    // the bodies share one box and one material: the faces' colours are the box's vertex colours (four vertices a face, in the
    // order +x, -x, +y, -y, +z, -z), which is one draw a tile where a material a face would be six
    const box = new THREE.BoxGeometry(TW, 1, TD);
    box.setAttribute(
        'color',
        new THREE.Float32BufferAttribute(
            consts.BODY.flatMap((hex) => {
                const c = new THREE.Color(hex);
                return [c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b];
            }),
            3
        )
    );
    // Both bodies and skeletons fade out with the grid, so their materials are transparent from the start. three.js compiles a
    // material that is opaque into a program that forces its alpha to 1 and does not look at `transparent` or `opacity` again
    // until `needsUpdate`, so a flag flipped later would leave them standing, and what a frame shows would depend on which
    // frame was drawn first.
    const bodyMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true });
    const tiles = data.tiles.map((tile, i) => {
        const { c, r, x, z } = slots[i];
        const body = add(new THREE.Mesh(box, bodyMat), `tile-${i}-body`);
        body.position.set(x, 0, z);
        const skeleton = add(flat(TW, TD, new THREE.MeshBasicMaterial({ map: T.skeleton, transparent: true })), `tile-${i}-skeleton`);
        // the tile's cell of the atlas
        const geometry = new THREE.PlaneGeometry(TW, TD);
        const uv = geometry.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, (c + uv.getX(k)) / data.cols, 1 - (r + 1 - uv.getY(k)) / data.rows);
        const picture = new THREE.MeshBasicMaterial({ map: atlas, transparent: true, opacity: 0 });
        const thumb = add(new THREE.Mesh(geometry, picture), `tile-${i}-picture`);
        thumb.rotation.x = -Math.PI / 2;
        const scored = tile.tone !== 'none';
        const glow = add(flat(TW * 1.9, TD * 2.1, additive(T.glow, scored ? consts.TONES[tile.tone] : consts.UNSCORED)), `tile-${i}-glow`);
        glow.position.set(x, 0.001, z);
        glow.renderOrder = -1;
        const shade = add(
            flat(TW * 1.5, TD * 1.6, new THREE.MeshBasicMaterial({ map: T.glow, color: 0x000000, transparent: true, opacity: 0, depthWrite: false })),
            `tile-${i}-shade`
        );
        shade.position.set(x, 0.0005, z);
        shade.renderOrder = -1;
        return { x, z, body, skeleton, thumb, picture, glow, shade, scored };
    });
    const hero = tiles[data.dive];
    const ring = add(flat(TW * (560 / 480), TD * (440 / 360), additive(T.ring, 0xffffff)), 'ring');

    // the scan: a line on the ground, a sheet of light standing on it, a wash it leaves behind
    const span = data.cols * consts.GX + 2.2;
    const line = add(flat(span, 0.14, new THREE.MeshBasicMaterial({ map: T.line, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })), 'line');
    const sheet = add(
        new THREE.Mesh(
            new THREE.PlaneGeometry(span, 1.5),
            new THREE.MeshBasicMaterial({ map: T.sheet, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
        ),
        'sheet'
    );
    const wash = add(
        flat(span, 2.4, new THREE.MeshBasicMaterial({ map: T.wash, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })),
        'wash'
    );
    for (const m of [line, sheet, wash]) m.renderOrder = 2;

    // the window, over the landscape in the stage's own pixels (y up, the window's centre in the middle): its shadow behind it
    const hud = new THREE.Scene();
    const flatView = new THREE.OrthographicCamera(-960, 960, 540, -540, 0.1, 100);
    flatView.position.z = 10;
    const size = new THREE.Vector2(W + 2 * consts.SHADOW, H + 2 * consts.SHADOW);
    const rect = { value: new THREE.Vector4() };
    const radius = { value: 6 };
    const land = { value: 0 };
    const surface = (name, uniforms, fragmentShader, order) => {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(size.x, size.y),
            new THREE.ShaderMaterial({ uniforms, vertexShader: consts.PLAIN_VERT, fragmentShader, transparent: true, depthTest: false, depthWrite: false })
        );
        mesh.name = name;
        mesh.renderOrder = order;
        hud.add(mesh);
        return mesh;
    };
    const shadow = surface('window-shadow', { uRect: rect, uLand: land, uSize: { value: size } }, consts.SHADOW_FRAG, 0);
    const win = surface('window', { uWin: { value: photo }, uRect: rect, uRadius: radius, uLand: land, uSize: { value: size } }, consts.WINDOW_FRAG, 1);
    // every shader is compiled and every texture is on the GPU now, so no frame of the film pays for one when a mesh first shows
    renderer.compile(stage, view);
    renderer.compile(hud, flatView);
    for (const tx of [atlas, photo, ...Object.values(T)]) renderer.initTexture(tx);
    shadow.visible = win.visible = false;

    // the camera's aim at a place: a quaternion, from where it stands and what it looks at
    const aim = new THREE.PerspectiveCamera();
    const UP = new THREE.Vector3(0, 1, 0);
    const NORTH = new THREE.Vector3(0, 0, -1);
    const pose = (position, look, up) => {
        aim.position.set(...position);
        aim.up.copy(up);
        aim.lookAt(...look);
        return aim.quaternion.clone();
    };

    return {
        draw(t) {
            const fade = opacityAt(t, data, consts);
            canvas.style.opacity = String(fade);
            const dive = diveAt(t, consts);
            const away = awayAt(t, consts);

            // the scan
            const z = lineZ(t, data, consts);
            const on = lineOn(t, consts);
            line.position.set(0, 0.012, z);
            sheet.position.set(0, 0.75, z);
            wash.position.set(0, 0.006, z - 1.2);
            line.material.opacity = on;
            sheet.material.opacity = 0.42 * on;
            wash.material.opacity = 0.16 * on;
            // what is not seen is not drawn: a mesh with no opacity left is out of the frame
            line.visible = sheet.visible = wash.visible = on > 0;

            // the tiles: each rises as the line passes it, the chosen one goes on towards the camera, the rest settle back
            tiles.forEach((tile) => {
                const isHero = tile === hero;
                const s = tileAt(tile.z, isHero, t, data, consts);
                tile.body.scale.y = s.h;
                tile.body.position.y = s.h / 2;
                tile.skeleton.position.set(tile.x, s.h + 0.001, tile.z);
                tile.thumb.position.set(tile.x, s.h + 0.002, tile.z);
                tile.picture.opacity = s.lit * (1 - away);
                tile.picture.color.setScalar(s.bright);
                tile.skeleton.material.opacity = 1 - away;
                tile.glow.material.opacity = (tile.scored ? 0.85 : 0.15) * s.lit * (1 - 0.6 * s.sink) * (1 - away) + (isHero ? 0.35 * dive * (1 - away) : 0);
                tile.shade.material.opacity = 0.55 * s.rise * (1 - away);
                tile.body.visible = away < 1;
                tile.thumb.visible = tile.picture.opacity > 0;
                // the risen picture covers the skeleton wholly, and when the grid has gone there is nothing of it left to draw
                tile.skeleton.visible = away < 1 && !(s.lit >= 1 && away === 0);
                tile.glow.visible = tile.glow.material.opacity > 0;
                tile.shade.visible = tile.shade.material.opacity > 0;
            });
            bodyMat.opacity = 1 - away;
            ring.position.set(hero.x, heroTop(dive, consts) + 0.003, hero.z);
            ring.material.opacity = ringAt(t, consts);
            ring.visible = ring.material.opacity > 0;
            floor.material.opacity = 0.5 * fade * (1 - away);
            floor.visible = floor.material.opacity > 0;

            // the camera: the draft's (an overview that drifts, then overhead the chosen tile), leaning after the ground's
            const v = viewAt(t, data, consts);
            view.position.set(...v.pos);
            view.quaternion.slerpQuaternions(pose(v.from.p, v.from.look, UP), pose(v.to, [v.to[0], 0, v.to[2]], NORTH), v.dive);
            const lean = leanOf(camera(t, data, consts), v.dist, consts);
            view.translateX(lean[0]);
            view.translateY(lean[1]);
            view.translateZ(lean[2]);

            // the window unfolds out of the chosen tile's picture
            const r = unfold(openAt(t, consts), data.crop, consts);
            rect.value.set(r.cx, r.cy, r.hx, r.hy);
            radius.value = r.radius;
            land.value = landAt(t, consts);
            shadow.visible = win.visible = t >= consts.OPEN.at;

            renderer.clear();
            renderer.render(stage, view);
            renderer.render(hud, flatView);
        }
    };
}

// ---------- the pattern

const refOf = (spec, ref, what) => {
    if (typeof ref !== 'string' || !/^[^/]+\/[^/]+$/.test(ref)) throw new Error(`scene '${spec.id}': ${what} (got ${String(ref)})`);
    return ref;
};

const windowOf = (spec) => refOf(spec, spec.window, "a library needs window: 'build/state', the lifted shot of the styleguide it lands on");

// The tiles of a spec, each with its shot's ref checked and its label as the atlas paints it.
function tilesOf(spec) {
    const { id, tiles } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    if (!Array.isArray(tiles)) refuse("a library needs tiles, the list of its showcases ({ name, shot: 'build/name', badge, tone })");
    if (!tiles.length) refuse('a library needs at least one tile (got none)');
    if (tiles.length > MAX_TILES) refuse(`a library shows at most ${MAX_TILES} tiles, the atlas the pictures are painted on has no room for more (got ${tiles.length})`);
    return tiles.map((tile, i) => {
        const { name, shot, badge = '', tone = 'none' } = tile ?? {};
        if (typeof name !== 'string' || !name) refuse(`tile ${i} needs a name, the label under its picture`);
        const label = `tile ${i} ('${name}')`;
        refOf(spec, shot, `${label}: shot must be 'build/name', the lifted shot of the tile's picture`);
        if (typeof badge !== 'string') refuse(`${label}: badge must be a string, the text of the pill under the picture (got ${String(badge)})`);
        if (!Object.hasOwn(consts.TONES, tone)) refuse(`${label}: the tone '${String(tone)}' is none of good, warn, bad or none`);
        return { name, shot, badge, tone };
    });
}

// Where the dive tile's (`name`) picture lies in the window: `crop`, which the spec has to give, checked. It cannot be worked
// out from the rest of the spec: it is where the page puts that component's demo, which only the lift has measured.
function cropOf(spec, name) {
    const crop = spec.crop;
    const refuse = (why) => {
        throw new Error(`scene '${spec.id}': ${why}`);
    };
    if (crop === undefined)
        refuse(
            `a library needs crop, where the picture of its dive tile ('${name}') lies in the window: { x, y, w, h } in px of the ${W} x ${H} window, measured from the lift`
        );
    if (!['x', 'y', 'w', 'h'].every((k) => Number.isFinite(crop?.[k])))
        refuse(`crop must be { x, y, w, h }, where the tile's picture lies in the window, in px of the window (got ${JSON.stringify(crop)})`);
    const { x, y, w, h } = crop;
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > W || y + h > H) refuse(`crop ${JSON.stringify(crop)} must lie inside the ${W} x ${H} window`);
    if (Math.abs(w / h - THUMB.w / THUMB.h) > 0.02)
        refuse(`crop ${JSON.stringify(crop)} must have the aspect of a tile's picture, ${THUMB.w}:${THUMB.h} (got ${w}:${h})`);
    return { x, y, w, h };
}

function sceneData(spec, ctx) {
    const { id, dive } = spec;
    const refuse = (why) => {
        throw new Error(`scene '${id}': ${why}`);
    };
    const tiles = tilesOf(spec);
    const n = tiles.length;
    if (!Number.isInteger(dive) || dive < 0 || dive >= n)
        refuse(`dive is ${String(dive)}: the index of the tile that opens into the window, 0 to ${n - 1} (the library has ${n} tiles)`);
    const window = ctx.shot(windowOf(spec)).url;
    const crop = cropOf(spec, tiles[dive].name);
    // the window has to be down before the scene ends: it hands over to the app beat in the picture it lands in. A pan in takes
    // the first seconds of the scene's time, a pan out the last
    const lands = OPEN.at + OPEN.dur;
    const own = spec.dur - standsAt(spec.edges) - (spec.edges?.out === 'pan' ? PAN.dur : 0);
    if (own + 1e-6 < lands) refuse(`the window lands ${n2(lands)} s after the scene stands, but it has ${n2(own)} s of its own: lengthen dur`);
    const { cols, rows } = gridOf(n);
    const hero = layout(n, consts)[dive];
    // the scan line runs from 0.54 before the first row to behind the last, as in the draft (-4.1 to 4.1 for five rows)
    const reach = ((rows - 1) * GZ + TD) / 2 + 0.54;
    return {
        cols,
        rows,
        // the draft's camera is made for five tiles across; a bigger or smaller grid takes it scaled
        fit: Math.max(cols, rows) / 5,
        z0: -reach,
        z1: reach,
        tiles: tiles.map(({ name, shot, badge, tone }) => ({ name, badge, tone, url: ctx.shot(shot).url })),
        dive,
        window,
        crop,
        hero: { x: hero.x, z: hero.z },
        end: overhead(hero, crop, consts),
        panned: spec.edges?.in === 'pan'
    };
}

const consts = {
    W,
    H,
    FOV,
    ASPECT,
    TW,
    TD,
    GX,
    GZ,
    CELL,
    THUMB,
    THUMB_W,
    THUMB_DZ,
    SCAN,
    DIVE,
    OPEN,
    SHADOW,
    // a tile's height: lying flat (H0), risen when the line has passed (H1 more), and the chosen one's lift towards the camera
    H0: 0.025,
    H1: 0.135,
    HERO_RISE: 1.4,
    // seconds a tile takes to light (LIT) and to rise (RISE), and how fast its flash dies (FLASH)
    LIT: 0.35,
    RISE: 0.6,
    FLASH: 0.18,
    // the grid fades in over this many seconds; of the unfold, the share before the grid starts to go (AWAY) and before the
    // window takes the app's look (LAND)
    FADE: 0.5,
    AWAY: 0.16,
    LAND: 0.6,
    // the overview's camera at its start (p), how it moves in a loop of `loop` seconds (dp), and what it looks at (look, dlook)
    OVERVIEW: { loop: 9.6, p: [-0.8, 10.4, 9.6], dp: [1.4, -0.5, -0.7], look: [0, 0, 1.45], dlook: [0.1, 0, 0] },
    // how high the camera rises on its way overhead
    ARC: 1.2,
    // the colours of a tile's body, face by face: +x, -x, +y, -y, +z, -z
    BODY: [0x141d33, 0x141d33, 0x0e1525, 0x0e1525, 0x1c2744, 0x141d33],
    // the ground's camera at its most (px, and the zoom's share): while the overview drifts, and in the middle of the swing
    LEAN: { DRIFT: { x: 20, y: 4, z: 0.01 }, SWING: { x: 10, y: -18, z: 0.04 } },
    SPECTRUM,
    // the effect textures' sizes (px)
    FX: { line: [1024, 32], sheet: [1024, 256], wash: [1024, 256], glow: [256, 256], dots: [1024, 1024], skeleton: [CELL.w, CELL.h], ring: [560, 440] },
    // the label strip's fonts: the film's (look.mjs FONTS), which the page declares
    FONTS: { name: { weight: 600, size: 24, family: 'Inter Prism' }, badge: { weight: 500, size: 17, family: 'JBM Prism' } },
    COLORS: { cell: '#101828', frame: 'rgba(241,245,249,0.08)', name: '#e2e8f0' },
    // the colour of a badge and of the glow under its tile (the a11y score's: 95 and over, 80 to 94, below); a tile with the tone
    // none has a slate badge and, instead of a glow in the tone's colour, the faint one of UNSCORED
    TONES: { good: '#00cfea', warn: '#fbbf24', bad: '#fb7185', none: '#8a98b3' },
    UNSCORED: '#244bff',
    WINDOW_FRAG,
    SHADOW_FRAG,
    PLAIN_VERT
};

export const library = {
    name: 'library',
    consts,
    pure: [
        clamp01,
        seg,
        lerp,
        p2InOut,
        p3InOut,
        p3Out,
        p2Inverse,
        gridOf,
        layout,
        lineZ,
        lineOn,
        hitAt,
        diveAt,
        openAt,
        awayAt,
        landAt,
        opacityAt,
        heroTop,
        ringAt,
        tileAt,
        unfold,
        overview,
        overhead,
        viewAt,
        camera,
        leanOf,
        paintAtlas,
        paintFx
    ],
    scene: libraryScene,
    shots: (spec) => [...tilesOf(spec).map((tile) => tile.shot), windowOf(spec)],
    data: sceneData,
    camera,
    // one restrained whoosh as the dive starts: the grid's slow part is over and the camera begins to swing
    sfx: (spec, c) => [{ name: 'whoosh', at: c.DIVE.at + 0.3, volume: 0.3 }]
};
