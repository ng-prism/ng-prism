// The title and the end card, kept plain (the maintainer's call: less is more): on the film's ground the logo's three
// shards fly in flat out of depth and land exactly on the mark, the name follows, and one shine runs from the mark's
// left edge to the end of the name. The title then brings its line and flies into the mark; the end card types its
// command.
import { GRAD, esc, n2, words } from './look.mjs';
import { sounds, stage } from './beats.mjs';
import { STILL, travel } from './space.mjs';
import { TL, composition } from './timeline.mjs';
const WORD = 'ng-prism';

// The mark's three crystals, as the mockup traces them (logo-3d-v2.html): the outline of each in percent of the 556x437
// PNG. Each shard is a copy of the PNG clipped to its outline (a background, not an img: three imgs of one source make
// HyperFrames' lint suspect a media node discovered twice), so at rest the three look exactly like the PNG.
export const HULLS = [
    [
        [19.42, 36.84],
        [48.92, 0.23],
        [42.81, 46.68],
        [0.18, 99.08]
    ],
    [
        [52.7, 0.23],
        [82.55, 36.61],
        [99.46, 99.54],
        [59.17, 45.08],
        [52.34, 1.14]
    ],
    [
        [22.48, 93.59],
        [51.08, 51.72],
        [77.88, 93.36]
    ]
];
// Where each shard comes from, in the mockup's own space (three.js: y up, z toward the viewer): `p` the offset in mark
// units (one unit is the mark's height), `r` the turn in radians, Euler XYZ. Small enough that none turns edge-on.
export const FROM = [
    { p: [-1.25, -0.55, -3.0], r: [0.32, -0.62, 0.3] },
    { p: [1.35, 0.7, -2.6], r: [-0.32, 0.6, -0.26] },
    { p: [0.1, -1.25, -2.2], r: [0.62, 0.14, -0.1] }
];
// The mockup's camera, a field of view of 18 degrees over the stage's 1080 px: the stage's own plane stays 1:1.
const PERSP = Math.round(1080 / (2 * Math.tan((9 * Math.PI) / 180)));

const mul = (A, B) => A.map((row) => B[0].map((_, j) => row.reduce((sum, v, k) => sum + v * B[k][j], 0)));
const rx = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]]; // prettier-ignore
const ry = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]]; // prettier-ignore
const rz = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]]; // prettier-ignore
const DEG = 180 / Math.PI;
/**
 * A shard's start in the page's own terms: the offset in px (`unit` px to a mark unit) and the turn in degrees, as
 * GSAP's x, y, z and rotationX/Y/Z. The mockup is three.js, the page has y pointing down (which flips the sense of
 * every turn about x and z, and the offset's y), and GSAP lays a turn as rotate (z), rotateY, rotateX, where three.js
 * has x, then y, then z. The same three angles would come out as another orientation, so the mockup's matrix is built
 * in the page's axes and the angles GSAP needs are read off it: the shard starts exactly where the mockup has it.
 */
function start({ p, r }, unit) {
    const R = mul(rx(r[0]), mul(ry(r[1]), rz(r[2]))).map((row, i) => row.map((v, j) => ((i === 1) !== (j === 1) ? -v : v)));
    // with R = Rz(γ)·Ry(β)·Rx(α) its bottom row is (-sin β, cos β sin α, cos β cos α), its first column (cos γ cos β, sin γ cos β, -sin β)
    const deg = (rad) => n2(rad * DEG);
    return {
        x: n2(p[0] * unit),
        y: n2(-p[1] * unit),
        z: n2(p[2] * unit),
        rotationX: deg(Math.atan2(R[2][1], R[2][2])),
        rotationY: deg(Math.asin(-R[2][0])),
        rotationZ: deg(Math.atan2(R[1][0], R[0][0]))
    };
}
const ZERO = { x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0 };
// The mockup names its curves by the power in the formula (p4Out is 1 - (1-x)^4, p3Out 1 - (1-x)^3); GSAP counts one
// less (its power1 is already a square). So the mockup's p4Out for the shards is GSAP's power3.out, and the p3Out of the
// mark's turn is power2.out: GSAP's power4.out would be a quintic and carry the shards home visibly sooner.
const EASE = { fly: 'power3.out', turn: 'power2.out' };

// The shards fly in one after another (`at` the first one's start, `step` between two, `dur` each one's flight), each
// out of its own place and turn, and fade in over their first 0.35 s. Flat the whole time: the PNG is never lit or
// reshaped, so what lands is exactly the logo.
const fly = (tl, id, unit, { at, step, dur }) =>
    FROM.forEach((f, i) => {
        tl.ft(`#${id}-s${i}`, start(f, unit), { ...ZERO, duration: dur, ease: EASE.fly }, at + i * step);
        tl.ft(`#${id}-s${i}`, { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'none' }, at + i * step);
    });

// The shine: one band of light, slanted, that runs across mark and name in one go. Both layers place the same band at
// the same stage x (`--sx` on the scene), so it travels on unbroken from the mark's left edge to the name's end.
const BAND = 620;
// longhands only: the shorthand would reset the name's background-clip:text and paint a box
const band = (left) =>
    `background-image:linear-gradient(105deg,transparent 22%,rgb(255 255 255 / 18%) 38%,rgb(255 255 255 / 80%) 50%,rgb(255 255 255 / 18%) 62%,transparent 78%);background-repeat:no-repeat;background-size:${BAND}px 100%;background-position:calc(var(--sx) - ${n2(BAND / 2 + left)}px) 0`;
const LOCKUP_CSS = `
.l-all{--sx:-2000px}
.l-3d{position:absolute;inset:0;perspective:${PERSP}px}
.l-mark{position:absolute;transform-style:preserve-3d}
.l-shard{position:absolute;inset:0;background:url('assets/img/symbol.png') center/100% 100% no-repeat}
.l-glint{position:absolute;inset:0;-webkit-mask:url('assets/img/symbol.png') center/contain no-repeat;mask:url('assets/img/symbol.png') center/contain no-repeat}
.l-word{position:absolute;margin:0;white-space:nowrap;font-weight:700;letter-spacing:-.04em;line-height:1.2}
.l-ch{display:inline-block;color:transparent;background-image:${GRAD};background-repeat:no-repeat;-webkit-background-clip:text;background-clip:text}
.l-sheen{color:transparent;-webkit-background-clip:text;background-clip:text}
`;
const mean = (a) => a.reduce((sum, v) => sum + v, 0) / a.length;
// Mark and name side by side, centred; the name's letters share one gradient over its measured width. Every shard turns
// about the middle of its outline.
const lockup = ({ id, word, fs, MH, GAP, CY }) => {
    const MW = Math.round((MH * 556) / 437);
    const left = (1920 - (MW + GAP + word.w)) / 2;
    const ML = n2(left),
        X1 = n2(left + MW / 2),
        WX = n2(left + MW + GAP),
        WY = n2(CY - word.h / 2 + fs / 32);
    const letters = WORD.split('')
        .map((ch, i) => `<span class="l-ch" style="background-size:${n2(word.w)}px 100%;background-position:${-n2(word.xs[i])}px 0">${esc(ch)}</span>`)
        .join('');
    const shards = HULLS.map(
        (hull, i) =>
            `<div class="l-shard" id="${id}-s${i}" style="clip-path:polygon(${hull.map(([x, y]) => `${x}% ${y}%`).join(', ')});transform-origin:${n2(mean(hull.map((p) => p[0])))}% ${n2(mean(hull.map((p) => p[1])))}%"></div>`
    ).join('');
    const css = `#${id}-mark{left:${ML}px;top:${n2(CY - MH / 2)}px;width:${MW}px;height:${MH}px}
#${id}-glint{${band(ML)}}
#${id}-word,#${id}-sheen{left:${WX}px;top:${WY}px;font-size:${fs}px}
#${id}-sheen{${band(WX)}}`;
    const html = `<div class="l-3d"><div class="l-mark" id="${id}-mark">${shards}<div class="l-glint" id="${id}-glint"></div></div></div>
        <p class="l-word" id="${id}-word" data-layout-allow-occlusion>${letters}</p>
        <p class="l-word l-sheen" id="${id}-sheen" data-layout-allow-occlusion>${WORD}</p>`;
    return { MW, ML, X1, WX, WY, css, html, END: n2(WX + word.w) };
};
// the letters come one after another, each settling out of a soft blur; nothing moves on once they have landed
const LETTER = { dur: 0.6, stagger: 0.035 };
const name = (tl, id, at) =>
    tl.ft(
        `#${id}-word .l-ch`,
        { opacity: 0, y: 14, filter: 'blur(8px)' },
        { opacity: 1, y: 0, filter: 'blur(0px)', duration: LETTER.dur, stagger: LETTER.stagger, ease: 'expo.out' },
        at
    );
// the one shine, from the mark's left edge to the end of the name
const SHINE_DUR = 1.35;
const shine = (tl, id, L, at) => tl.ft(`#${id}-all`, { '--sx': `${L.ML - BAND}px` }, { '--sx': `${L.END + BAND}px`, duration: SHINE_DUR, ease: 'power2.inOut' }, at);

// The title's times in seconds: the shards (the mockup's), the mark's turn (`turn` is how long it lasts, the rest are
// starts), the name, the shine, the hairline and the line.
const TITLE = { shards: { at: 0.1, step: 0.12, dur: 1.7 }, turn: 2, name: 1.05, shine: 2.35, rule: 2.9, line: 3.05 };
// The moments of the title's picture that its sound is timed to: the first shard starts to fly (the music's beat lands
// there) and the name's first letter starts (the sonic logo is whispered just after). The film's mix reads them from here.
export const TITLE_CUES = { shards: TITLE.shards.at, name: TITLE.name };
// the end card's: the same shards, quicker, and its shine and command half a second earlier than they were with the flat mark
const END = { shards: { at: 0.05, step: 0.08, dur: 0.6 }, name: 0.2, shine: 0.35, cmd: 0.85 };
// the hairline's and the line's tweens (a slogan of up to LINE_WORDS words), which TITLE_LOCKUP waits for
const RULE_DUR = 0.7;
const WORDS = { dur: 0.3, stagger: 0.07 };
const LINE_WORDS = 6;
const settled = (at, { dur, stagger = 0 }, n = 1) => at + dur + stagger * (n - 1);
/**
 * The second of the title where shards, name, shine, hairline and line have all come to rest, and a breath after the
 * last of them: the web version's first frame and the thumbnail.
 */
export const TITLE_LOCKUP = n2(
    Math.max(
        settled(TITLE.shards.at + (FROM.length - 1) * TITLE.shards.step, TITLE.shards),
        TITLE.turn,
        settled(TITLE.name, LETTER, WORD.length),
        settled(TITLE.shine, { dur: SHINE_DUR }),
        settled(TITLE.rule, { dur: RULE_DUR }),
        settled(TITLE.line, WORDS, LINE_WORDS)
    ) + 0.2
);

/**
 * The title, kept simple: the three shards of the logo fly in from depth and land on the mark while it turns to face
 * the camera, the name follows, one shine runs from the mark's left edge to the end of the name, the line comes in under
 * a hairline of the spectrum; at the end a flight into the mark.
 * spec: { id, dur, line, word } — `line` is the tour's slogan (Inter, with a **closing part** in the gradient) or a
 * release's version (starts with a digit: mono); `word` is the name's measured box at 196 px: { w, h, xs[] }.
 */
export function title({ id, dur, line, word }) {
    const MH = 280,
        CY = 470;
    const L = lockup({ id, word, fs: 196, MH, GAP: 62, CY });
    const version = /^\d/.test(line);
    const s = sounds();
    const EXIT = dur - 0.75;
    const style = `${LOCKUP_CSS}${L.css}
.t-rule{position:absolute;left:${960 - 300}px;top:${CY + 150}px;width:600px;height:2px;background:linear-gradient(90deg,transparent,#00cfea 20%,#078bfa 40%,#244bff 60%,#a20cf0 80%,transparent);box-shadow:0 0 14px rgb(36 75 255 / 80%),0 0 30px rgb(0 207 234 / 35%)}
.t-line-txt{position:absolute;left:0;right:0;top:${CY + 172}px;margin:0;text-align:center;font-size:44px;font-weight:500;letter-spacing:-.01em;color:#dbe4f0}
.t-line-txt .w{display:inline-block;white-space:pre}
.t-ver{font-family:'JBM Prism',monospace;font-size:56px;letter-spacing:.06em;top:${CY + 166}px}
`;
    const body = `    <div class="fill l-all" id="${id}-all" data-layout-allow-overflow>
        ${L.html}
        <div class="t-rule" id="${id}-rule"></div>
        <p class="t-line-txt${version ? ' t-ver' : ''}" id="${id}-line">${words(line)}</p>
    </div>
    <div class="flash" id="${id}-out" style="opacity:0"></div>`;
    const tl = new TL();
    fly(tl, id, MH, TITLE.shards);
    // the whole mark turns a little (0.2 rad about its middle) and comes to face the camera
    tl.ft(`#${id}-mark`, { rotationY: n2(0.2 * DEG) }, { rotationY: 0, duration: TITLE.turn, ease: EASE.turn }, 0);
    name(tl, id, TITLE.name);
    shine(tl, id, L, TITLE.shine);
    tl.ft(`#${id}-rule`, { scaleX: 0, opacity: 1 }, { scaleX: 1, opacity: 1, duration: RULE_DUR, ease: 'expo.out' }, TITLE.rule);
    tl.ft(
        `#${id}-line .w`,
        { opacity: 0, filter: 'blur(8px)', y: 12 },
        { opacity: 1, filter: 'blur(0px)', y: 0, duration: WORDS.dur, stagger: WORDS.stagger, ease: 'expo.out' },
        TITLE.line
    );
    // into the mark
    tl.raw(`gsap.set('#${id}-all', { transformOrigin: '${L.X1}px ${CY}px' });`);
    tl.ft(`#${id}-all`, { scale: 1, filter: 'blur(0px)' }, { scale: 9, filter: 'blur(12px)', duration: 0.75, ease: 'power3.in', immediateRender: false }, EXIT);
    tl.ft(`#${id}-out`, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.in' }, dur - 0.3);
    s.add('whoosh', TITLE.shards.at - 0.05, 0.3);
    s.add('whoosh-short', TITLE.shine + 0.15, 0.22);
    s.add('whoosh-cinematic', EXIT - 0.3, 0.5, 1.6);
    return { html: composition({ id, dur, style, body, tl }), sfx: s.list };
}

/**
 * The end card, as plain as the title: the shards fly in and land on the mark (quicker than in the title), the name
 * follows, one shine runs across them, the command types itself into its pill (`ng add @ng-prism/core` for the tour,
 * `ng update @ng-prism/core` for a release), the address under it. It travels in with the camera when `edges.in` is a pan.
 * spec: { id, dur, command, word, edges? } — `word` is the name's measured box at 136 px.
 */
export function end({ id, dur, command, word, edges = STILL }) {
    const MH = 190,
        CY = 420;
    const L = lockup({ id, word, fs: 136, MH, GAP: 48, CY });
    const { tl, s } = stage(edges, dur);
    const T0 = END.cmd + 0.28;
    const cmdChars = [...command].map((ch, i) => `<span id="${id}-k${i}" style="opacity:0">${esc(ch)}</span>`).join('');
    const style = `${LOCKUP_CSS}${L.css}
.e-cmdrow{position:absolute;left:0;right:0;top:${CY + 150}px;text-align:center}
.e-cmd{display:inline-block;position:relative;margin:0;padding:24px 52px;border:3px solid transparent;border-radius:999px;font-family:'JBM Prism',monospace;font-size:46px;font-weight:500;color:#f1f5f9;
 background:linear-gradient(rgb(14 20 44 / 88%),rgb(14 20 44 / 88%)) padding-box,${GRAD} border-box;box-shadow:0 0 50px rgb(36 75 255 / 40%);white-space:pre}
.e-caret{display:inline-block;width:3px;height:48px;margin-left:4px;vertical-align:-8px;background:#f1f5f9;box-shadow:0 0 10px #00cfea}
.e-url{position:absolute;left:0;right:0;top:${CY + 300}px;margin:0;text-align:center;font-family:'JBM Prism',monospace;font-size:30px;color:#8a98b3}
`;
    const body = `    <div class="persp"><div class="fill l-all" id="${id}-all" data-layout-allow-overflow>
        ${L.html}
        <div class="e-cmdrow"><p class="e-cmd" id="${id}-cmd">${cmdChars}<span class="e-caret" id="${id}-caret"></span></p></div>
        <p class="e-url" id="${id}-url">github.com/ng-prism/ng-prism</p>
    </div></div>`;
    travel(tl, s, `#${id}-all`, id, dur, edges, { caption: false });
    fly(tl, id, MH, END.shards);
    name(tl, id, END.name);
    shine(tl, id, L, END.shine);
    // the command, typed into its pill at 34 characters a second; the address under it
    tl.ft(`#${id}-cmd`, { opacity: 0, y: 24, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'back.out(1.8)' }, END.cmd);
    [...command].forEach((_, i) => tl.set(`#${id}-k${i}`, { opacity: 1 }, T0 + i / 34));
    const TE = T0 + command.length / 34;
    for (let k = 0; k < 6; k++) tl.set(`#${id}-caret`, { opacity: k % 2 ? 1 : 0 }, TE + 0.25 + k * 0.5);
    tl.ft(`#${id}-url`, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power2.out' }, TE + 0.1);
    s.add('whoosh', END.shards.at, 0.3);
    s.add('whoosh-short', END.shine + 0.15, 0.22);
    s.add('typing', T0, 0.32, n2(TE - T0 + 0.05));
    return { html: composition({ id, dur, style, body, tl }), sfx: s.list };
}
