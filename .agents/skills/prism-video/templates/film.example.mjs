// A worked example: the ng-prism tour on the docs start page (.videos/reference/tour/film.mjs), in 3D: the whole library found
// and rendered, one component's file turned into its styleguide by the scan's light, its controls and its states, then the
// highlights of 22.7 (compiled templates, service and pipe pages, the phone) and 22.8 (Simulate, seen through the lens), and
// the API page from JSDoc. A new film starts from a copy of this file in .videos/reference/<film>/film.mjs; SKILL.md, step 6,
// lists every kind of scene and its fields. Built with `measure.mjs`, `narrate.mjs`, `build.mjs` and `deliver.mjs` (skill
// prism-video).
//
// Every time in a scene (caption, camera keys, cursor, clicks, typing, a voice line's `at`) is seconds after the scene stands,
// after its pan in. A scene's `dur` counts its pans (1.05 s at each end it has one), so a scene has `dur` less its pans for its
// own content; each scene's comment says how much that is.
//
// Builds: `test` is test-lib (the DOM states from a config shaped like lift-config.example.json, the shots from one shaped like
// lift-hero.example.json), `video` is video-lib (the same two), `phone` is video-lib again, lifted at 390 x 844 with touch, with
// a scope of its own: a state a phone shows is laid out in the phone.

// test-workspace/projects/video-lib/src/lib/button/button.component.ts, lines 4-30 verbatim (the @Showcase block and the class):
// 27 lines of up to 98 columns, which the `scan` card shows (106 columns, 27 rows); a `code` or `tourCode` card has ~71
const BUTTON = [
    '@Showcase({',
    "    title: 'Button',",
    "    category: 'Inputs',",
    '    variants: [',
    "        { name: 'Filled', inputs: { label: 'Save' } },",
    "        { name: 'Outlined', inputs: { label: 'Save', variant: 'outlined' } },",
    "        { name: 'Elevated', inputs: { label: 'Save', variant: 'elevated' } },",
    "        { name: 'Text', inputs: { label: 'Save', variant: 'text' } },",
    "        { name: 'Icon Only', inputs: { variant: 'icon-only', icon: '★', label: 'Favorite' } }",
    '    ],',
    '    states: [',
    "        { name: 'Hover', pseudo: { hover: '.btn' } },",
    "        { name: 'Focus visible', pseudo: { 'focus-visible': '.btn' } },",
    "        { name: 'Pressed', pseudo: { hover: '.btn', active: '.btn' } }",
    '    ]',
    '})',
    '@Component({',
    "    selector: 'ui-button',",
    "    templateUrl: './button.component.html',",
    "    styleUrl: './button.component.css'",
    '})',
    'export class ButtonComponent {',
    "    readonly label = input('Button');",
    "    readonly variant = input<'filled' | 'outlined' | 'elevated' | 'text' | 'icon-only'>('filled');",
    "    readonly icon = input('');",
    '    readonly clicked = output<void>();',
    '}'
];

// test-workspace/projects/video-lib/src/lib/field/field.component.ts, lines 4-14 verbatim (22.7's compose beat): up to 71 columns,
// which a `code` card just holds; line 7 is the one that types
const FIELD = [
    '@Showcase({',
    "    title: 'Field',",
    "    category: 'Inputs',",
    '    variants: [',
    '        {',
    "            name: 'E-Mail',",
    "            inputs: { label: 'E-Mail' },",
    '            template: \'<input uiInput placeholder="you@example.com" />\'',
    '        }',
    '    ]',
    '})'
];

// The library: test-lib's 25 showcases as test-lib-prism's sidebar lists them (no component pages, no parts), each with the
// A11y score its page shows (the badge; a page without one shows none). Form Field, the tile the camera dives into, stands in
// the middle; the scores are the ones the build showed on 2026-12-04.
// tone: good from 95, warn from 80, bad below; a tile without a score has none.
const tile = (name, score, slug) => ({
    name,
    shot: `test/tile-${slug}`,
    ...(score === null ? { tone: 'none' } : { badge: `A11y ${score}`, tone: score >= 95 ? 'good' : score >= 80 ? 'warn' : 'bad' })
});
const TILES = [
    tile('Button', 90, 'button'),
    tile('Slider', 75, 'slider'),
    tile('Textarea', 100, 'textarea'),
    tile('Toggle', 65, 'toggle'),
    tile('Avatar', 100, 'avatar'),
    tile('Badge', 100, 'badge'),
    tile('Chip', 100, 'chip'),
    tile('List', 100, 'list'),
    tile('Alert', null, 'alert'),
    tile('Progress Bar', 80, 'progress-bar'),
    tile('Spinner', 100, 'spinner'),
    tile('Date Field', 90, 'date-field'),
    tile('Form Field', 100, 'form-field'),
    tile('Radio', 100, 'radio'),
    tile('Radio Group', 100, 'radio-group'),
    tile('Card', null, 'card'),
    tile('Divider', 100, 'divider'),
    tile('Tabs', 90, 'tabs'),
    tile('Snackbar', 100, 'snackbar'),
    tile('Tooltip', 90, 'tooltip'),
    tile('Input', 100, 'input'),
    tile('Copy to Clipboard', 100, 'copy-to-clipboard'),
    tile('Tooltip Directive', 90, 'tooltip-directive'),
    { name: 'Notification Service', shot: 'test/tile-notification-service', badge: 'Service', tone: 'none' },
    { name: 'Time Ago', shot: 'test/tile-time-ago', badge: 'Pipe', tone: 'none' }
];
const DIVE = TILES.findIndex((t) => t.name === 'Form Field');

// the canvas button gets one span per typed prefix of the label; the control gets its value per key
const LABEL = 'Ship it';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const typedButton = (h) =>
    h
        .replace(
            // the lifted button reads ` Save ` (Angular's whitespace round the label), not `Save`
            /(<button[^>]*data-v="canvas-btn"[^>]*>)\s*Save\s*(<\/button>)/,
            (_, a, z) =>
                a +
                '<span id="controls-p0">Save</span>' +
                [...LABEL].map((_, k) => `<span id="controls-p${k + 1}" style="display:none">${esc(LABEL.slice(0, k + 1))}</span>`).join('') +
                z
        )
        .replace(/(<input[^>]*data-v="label")/, '$1 id="controls-inp"');

// The desktop window, 1440 x 900 at (240, 90): a camera key keeps its view inside it (House style, Framing), so no ground
// shows at its edges. `frame` moves a centre the least it takes.
const WIN = { x: 240, y: 90, w: 1440, h: 900 };
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const frame = (cx, cy, z) => ({
    cx: clamp(cx, WIN.x + 960 / z, WIN.x + WIN.w - 960 / z),
    cy: clamp(cy, WIN.y + 540 / z, WIN.y + WIN.h - 540 / z),
    z
});

export default {
    kind: 'tour',
    line: 'Your components, in **full spectrum.**',
    command: 'ng add @ng-prism/core',
    builds: {
        video: { scope: 'ngv', css: 'ui-video.css' },
        test: { scope: 'ngp', css: 'ui-test.css' },
        phone: { scope: 'ngm', css: 'ui-phone.css' }
    },
    marks: {
        // controls (video-lib's Button playground, the page the scan's card lands on)
        'video/btn': { btn: '[data-v=canvas-btn]', label: '[data-v=label]', outlined: '[data-v=ctl-outlined]' },
        'video/ctl-clicked': { events: '[aria-controls=panel-events]' },
        // compose: the Field with its compiled template
        'video/field': { field: '[data-v=field]' },
        // library: the region of test-lib's Form Field page that the dive tile shows, 456:285 (an element the lift adds round
        // the demo, so the tile's shot can clip it and this box can measure it)
        'test/lib-field': { dive: '[data-v=dive]' },
        // services: the Time Ago pipe's page, then a click on Notification Service in the sidebar
        'test/svc-before': { svc: '[data-v=svc-item]' },
        // api: the API segment over test-lib's Form Field playground
        'test/api-before': { seg: '[data-v=api-seg]' },
        // phone: video-lib on a phone, the menu button, then the Toggle in the navigation
        'phone/ph-btn': { nav: '[data-v=nav-toggle]' },
        'phone/ph-nav': { item: '[data-v=nav-toggle-item]' }
    },
    // "Circuit Synthwave" by Doctor_Dreamchip (Freesound 460357, CC0), 197 s long; 15.485 s is a beat that lands as the title's
    // first shard starts to fly, and the ~92 s of the film end at ~107 s of the track. A new film fetches its own with
    // `music.mjs get` (step 10), which puts the file into its `music/`.
    music: { file: 'circuit-synthwave.mp3', from: 15.485 },

    scenes({ box, mid }) {
        const P = (r, dx, dy, t) => ({ t, ...mid(r, dx, dy) });

        // library: where the dive tile's picture lies in the window, in the window's own px (a box is in stage px). Before the
        // first measuring the box is empty and the crop lies outside the window, which the build refuses
        const crop = (() => {
            const d = box('lib-field.dive');
            return { x: d.x - WIN.x, y: d.y - WIN.y, w: d.w, h: d.h };
        })();

        // controls: type into a control, the button follows; switch to outlined; a click shows in Events
        const controls = (() => {
            const inp = box('btn.label'),
                pill = box('btn.outlined'),
                b = box('btn.btn'),
                ev = box('ctl-clicked.events');
            const z = 1.35;
            const T = { focus: 1.9, type: 2.15, outlined: 4.4, press: 5.9, mark: 6.3 };
            const keyT = [...LABEL].map((_, k) => T.type + k / 8);
            const done = keyT[keyT.length - 1] + 1 / 8 + 0.15;
            return {
                cam: [
                    { t: 0, cx: 960, cy: 540, z: 1, hold: 0.4 },
                    { t: 1.5, ...frame((inp.x + pill.x + pill.w) / 2, b.y + b.h / 2 + (540 - 200) / z, z), drift: [0, 0, 0.004] }
                ],
                cur: [
                    P(inp, 260, 160, 0),
                    P(inp, 260, 160, 1.0),
                    P(inp, 30, 0, 1.8),
                    P(inp, 30, 0, 3.6),
                    P(pill, 0, 0, 4.3),
                    P(pill, 0, 0, 4.8),
                    P(b, 0, 0, 5.8),
                    P(b, 120, 80, 6.6)
                ],
                clicks: [
                    { t: T.focus, ...mid(inp, 30) },
                    { t: T.outlined, ...mid(pill) },
                    { t: T.press, ...mid(b) }
                ],
                fades: [
                    { win: 1, at: done - 0.04 },
                    { win: 2, at: T.outlined },
                    { win: 3, at: T.press }
                ],
                his: [{ name: 'hi', box: { x: ev.x - 4, y: ev.y + 2, w: ev.w + 8, h: ev.h - 4 }, at: T.mark }],
                extra: (tl, sfx) =>
                    keyT.forEach((t, k) => {
                        tl.set('#controls-inp', { attr: { value: LABEL.slice(0, k + 1) } }, t);
                        tl.set(`#controls-p${k}`, { display: 'none' }, t);
                        tl.set(`#controls-p${k + 1}`, { display: 'inline' }, t);
                        sfx('key-press', t, 0.35);
                    })
            };
        })();

        // compose: 22.7's camera, the field right of the card (which ends at x 916); the card covers the window's left edge
        const compose = (() => {
            const f = box('field.field');
            const at = (z) => ({ cx: f.x + f.w / 2 - 430 / z, cy: f.y + f.h / 2 + 70 / z, z });
            return [
                { t: 0, ...at(1.5), hold: 3.6 },
                { t: 4.8, ...at(2.3), drift: [0, 0, 0.01] }
            ];
        })();

        // services: from the Time Ago pipe's page, a click on Notification Service opens the service's own page (22.7's pages
        // beat): one push onto the sidebar, then back out onto the new page
        const services = (() => {
            const s = box('svc-before.svc');
            const T = { click: 2.5 };
            return {
                cam: [
                    { t: 0, cx: 960, cy: 540, z: 1, hold: 0.6 },
                    { t: 1.9, ...frame(s.x + 200, s.y + s.h / 2 - 20, 1.9), hold: 0.95 },
                    { t: 4.0, ...frame(960, 400, 1.4), drift: [3, 0, 0.005] }
                ],
                cur: [P(s, 220, 120, 0), P(s, 220, 120, 1.0), P(s, -40, 0, 2.3), P(s, -40, 0, 2.9), P(s, 160, 140, 3.6)],
                vis: [0.9, 1.2, 3.0, 3.3],
                clicks: [{ t: T.click, ...mid(s, -40) }],
                fades: [{ win: 1, at: T.click }]
            };
        })();

        // phone: a tap on the menu opens the navigation full screen, a tap on Toggle opens that page (22.7's mobile beat). The
        // camera holds the phone 56 px above the stage's middle, so the caption's band covers its bezel, not the page
        const phone = (() => {
            const nav = box('ph-btn.nav'),
                item = box('ph-nav.item');
            const T = { nav: 1.7, item: 3.3 };
            return {
                cam: [{ t: 0, cx: 960, cy: 596, z: 1 }],
                cur: [P(nav, 40, 120, 0), P(nav, 40, 120, 1.0), P(nav, 0, 0, 1.5), P(nav, 0, 0, 1.9), P(item, 0, 0, 3.1), P(item, 0, 0, 3.6), P(item, 60, 120, 4.3)],
                vis: [0.9, 1.2, 4.0, 4.3],
                clicks: [
                    { t: T.nav, ...mid(nav) },
                    { t: T.item, ...mid(item) }
                ],
                fades: [
                    { win: 1, at: T.nav },
                    { win: 2, at: T.item }
                ]
            };
        })();

        // api: a click on API opens the page generated from the Form Field's JSDoc
        const seg = box('api-before.seg');

        return [
            // 5.6 s; the next scene is cut in after the title's flight into the mark
            { id: 'title', kind: 'title', dur: 5.6, vo: { at: 2.9, text: 'Your components, in full spectrum.' } },
            // hero, cut in (fades in from nothing), pans out: 8.35 s of its own; the window lands at 7.4 s and holds ~1 s
            {
                id: 'library',
                kind: 'library',
                dur: 9.4,
                vo: { at: 0.6, text: 'N G prism scans your library and builds the styleguide from it.' },
                tiles: TILES,
                dive: DIVE,
                window: 'test/lib-window',
                crop,
                cap: 'Your whole library. **Found and rendered.**'
            },
            // hero, panned in, handed over: 11.45 s of its own; the @Showcase block (16 lines, 586 characters) types from 1.4 s for
            // 5.6 s (the template's pace, after the caption), then the sheet of light, and the card lands on the window at 11.05 s
            {
                id: 'scan',
                kind: 'scan',
                dur: 12.5,
                vo: {
                    at: 0.8,
                    text: 'Instead of writing stories, you describe a component where it lives: one Showcase decorator, with its variants and its states.'
                },
                file: 'button.component.ts',
                src: BUTTON,
                typed: 16,
                t0: 1.4,
                seconds: 5.6,
                window: 'video/window',
                cap: 'Built from your code. **No story files.**'
            },
            // app, handed over from the scan in the same picture, pans out: 8.15 s of its own
            {
                id: 'controls',
                kind: 'app',
                from: 'handover',
                dur: 9.2,
                vo: { at: 0.4, text: 'Every input gets a control. Change it, and the component follows live. Outputs show up as events.' },
                wins: [['video/btn', typedButton], ['video/ctl-label'], ['video/ctl-outlined'], ['video/ctl-clicked']],
                cap: 'Change inputs. **See it live.**',
                vis: [0.9, 1.2, 7.0, 7.3],
                ...controls
            },
            // hero, pans in and out: 7.1 s of its own; the matrix is complete at 6.04 s
            {
                id: 'states',
                kind: 'states',
                dur: 9.2,
                vo: { at: 0.4, text: 'The Overview shows every variant hovered, focused and pressed at once. No mouse needed.' },
                variants: ['Filled', 'Outlined', 'Elevated', 'Text', 'Icon Only'],
                states: ['Default', 'Hover', 'Focus visible', 'Pressed'],
                cells: 'video/ov',
                headers: [
                    { name: 'Default', sub: 'no state' },
                    { name: 'Hover', sub: 'hover → .btn' },
                    { name: 'Focus visible', sub: 'focus-visible → .btn' },
                    { name: 'Pressed', sub: 'hover + active → .btn' }
                ],
                cap: 'Every variant, every state. **Automatically.**'
            },
            // code, pans in and out: 8.1 s of its own; line 7 types from 1.4 s (59 characters at 34 cps), the field fades in after it
            {
                id: 'compose',
                kind: 'code',
                dur: 10.2,
                vo: { at: 0.4, text: 'Showcases can hold real templates, compiled by Angular, with components and directives working together.' },
                file: 'field.component.ts',
                src: FIELD,
                typedLine: 7,
                t0: 1.4,
                cap: 'Compose real templates. **Compiled, not mocked.**',
                win: { states: ['video/field', 'video/field'], hide: ['[data-v=field]'], cam: compose }
            },
            // app, pans in and out: 5.5 s of its own
            {
                id: 'services',
                kind: 'app',
                dur: 7.6,
                vo: { at: 0.4, text: 'Services and pipes get their own pages too, read from the code.' },
                wins: [['test/svc-before'], ['test/svc-after']],
                cap: 'Services and pipes get **their own pages.**',
                ...services
            },
            // interstitial (Z3), pans in and out: 2.1 s of its own; the line has landed at 0.87 s, its rule is drawn by 1.47 s
            { id: 'others', kind: 'kinetic', dur: 4.2, text: 'Not just **for you.**' },
            // hero, pans in and out: 8.7 s of its own; the slab has left at 8.6 s
            {
                id: 'lens',
                kind: 'lens',
                dur: 10.8,
                vo: { at: 0.4, text: 'Simulate a colour vision deficiency or forced colors, and see your component the way others do.' },
                base: 'test/lens-base',
                sims: [
                    { shot: 'test/lens-deut', label: 'Deuteranopia' },
                    { shot: 'test/lens-forced', label: 'Forced colors' }
                ],
                // made for test-lib's Alert Overview: the whole window, then one push onto the cards
                cam: [
                    { t: 0, cx: 960, cy: 540, z: 1, hold: 0.5 },
                    { t: 2.5, cx: 1061, cy: 438, z: 1.55 }
                ],
                cap: 'As others see it. **Side by side.**'
            },
            // app on a phone, pans in and out: 6.3 s of its own
            {
                id: 'phone',
                kind: 'app',
                device: 'phone',
                dur: 8.4,
                vo: { at: 0.4, text: 'On a phone, the navigation opens full screen, and every control fits a finger.' },
                wins: [['phone/ph-btn'], ['phone/ph-nav'], ['phone/ph-toggle']],
                cap: 'Fully responsive, **down to your phone.**',
                ...phone
            },
            // app, pans in and out: 7.9 s of its own
            {
                id: 'api',
                kind: 'app',
                dur: 10,
                vo: { at: 0.35, text: 'Your J S Doc becomes the API page: description, usage and examples, without a separate docs file.' },
                wins: [['test/api-before'], ['test/api-after']],
                cap: 'API pages, **straight from your JSDoc.**',
                cam: [
                    { t: 0, cx: 960, cy: 540, z: 1, hold: 0.4 },
                    { t: 1.5, ...frame(1680 - 480, 90 + 270, 2), hold: 1.3 },
                    { t: 4.0, ...frame(1100, 180 + 540 / 1.4 - 10, 1.4), drift: [0, 3, 0.004] }
                ],
                cur: [P(seg, -260, 220, 0), P(seg, -260, 220, 1.0), P(seg, 0, 0, 2.0), P(seg, 0, 0, 2.5), P(seg, -120, 160, 3.2)],
                vis: [0.9, 1.2, 3.2, 3.5],
                clicks: [{ t: 2.2, ...mid(seg) }],
                fades: [{ win: 1, at: 2.2 }]
            },
            // 5.5 s, panned in
            { id: 'end', kind: 'end', dur: 5.5, vo: { at: 1.55, text: "One command, and you're set." } }
        ];
    }
};
