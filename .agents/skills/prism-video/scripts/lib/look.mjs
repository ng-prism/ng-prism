// The films' look: brand colours, local fonts, the CSS every scene shares, the cursor and the word-by-word caption.
// Paths are relative to the generated HyperFrames project (`assets/…`), which the build fills.

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const n2 = (n) => Math.round(n * 100) / 100;

export const GRAD = 'linear-gradient(90deg,#00cfea,#078bfa 38%,#244bff 68%,#a20cf0)';
export const SPECTRUM = ['#00cfea', '#078bfa', '#244bff', '#6b1ff7', '#a20cf0'];

// The ng-prism mark, where the project has it: the build and the sketch both write paths.mjs's LOGO here, so a hero pattern may name it.
export const SYMBOL = 'assets/img/symbol.png';

// Own family names, so HyperFrames finds no 'Inter' to fetch from Google Fonts; the lifted CSS gets them through
// --sans and --mono on the window.
export const FONTS = `@font-face{font-family:'Inter Prism';font-weight:100 900;font-display:block;src:url('assets/fonts/inter-var.woff2') format('woff2')}
@font-face{font-family:'JBM Prism';font-weight:100 800;font-display:block;src:url('assets/fonts/jbmono-var.woff2') format('woff2')}`;

// ---------- the window the lifted styleguide shows in: on a desktop, or on a phone
// Desktop: 1440 x 900 at (240, 90), which puts its middle on the stage's. hero/window.mjs lands its patterns on exactly this.
const DESKTOP = `position:absolute;top:90px;left:240px;width:1440px;height:900px;overflow:hidden;border-radius:12px;
 box-shadow:0 40px 120px rgb(0 0 0 / 55%),0 0 0 1px rgb(241 245 249 / 10%)`;

// Phone, after 22.7's scene-mobile.js: the lifted page at 390 x 844 under a 48 px status bar, in a body with a 14 px bezel, its
// middle on the stage's. 22.7 cut the page's last 48 px off under the bar; here the page stays whole and the body 48 px taller.
const BEZEL = 14;
const BAR = 48;
const PAGE = { w: 390, h: 844 };
const BODY = { w: PAGE.w + 2 * BEZEL, h: BAR + PAGE.h + 2 * BEZEL };
const AT = { x: 960 - BODY.w / 2, y: 540 - BODY.h / 2 };
// The constants above are the one source of the phone's geometry: the body's CSS and the window's are derived from them, and so are
// the stage px that measure.mjs returns for a mark in the phone's window, which it lays out with these very rules. A beat on a phone
// takes those numbers as they are: no offset to add. The window stands in the screen, under the status bar; the screen's corners cut it.
const PHONE_WINDOW = `position:absolute;top:${BAR}px;left:0;width:${PAGE.w}px;height:${PAGE.h}px;overflow:hidden`;

// The CSS every scene shares. `place` is what differs between devices: where the lifted window stands and how it is cut (the
// lifted CSS reads --sans, --mono and --ngp-logo from the window, and its transitions stay stopped).
const base = (place) => `
#root{position:absolute;inset:0;overflow:hidden;font-family:'Inter Prism',sans-serif;color:#f1f5f9}
.fill{position:absolute;inset:0}
.persp{position:absolute;inset:0;perspective:2200px}
.cam{position:absolute;left:0;top:0;width:1920px;height:1080px}
.win{--sans:'Inter Prism';--mono:'JBM Prism';--ngp-logo:url('assets/img/symbol.png');${place}}
.win *,.win *::before,.win *::after{transition:none!important;animation:none!important}
.win .prism-header__sheen::after{transform:translateX(var(--sheen,-100%))!important}
.win .prism-header__glow::after{opacity:var(--swell-o,0)!important;transform:scale(var(--swell-s,.9))!important}
.scrim{position:absolute;right:0;bottom:0;left:0;height:324px;background:linear-gradient(to bottom,transparent,rgb(8 13 25 / 88%) 50%,rgb(8 13 25 / 94%))}
.cap{position:absolute;top:930px;right:0;left:0;margin:0;font-size:52px;font-weight:700;line-height:1.1;text-align:center;letter-spacing:-.02em;color:#f1f5f9}
.cap .w{display:inline-block;white-space:pre}
.em{color:transparent;background-image:${GRAD};-webkit-background-clip:text;background-clip:text}
.hi{position:absolute;border:3px solid #078bfa;border-radius:10px;box-shadow:0 0 0 6px rgb(7 139 250 / 22%),0 0 34px rgb(0 207 234 / 40%)}
.cur{position:absolute;left:0;top:0;width:0;height:0}
.cur-z,.cur-p{position:absolute;left:0;top:0;width:0;height:0}
.cur-p{opacity:0}
.cur svg{position:absolute;left:-4px;top:-3px;width:34px;height:34px;filter:drop-shadow(0 3px 6px rgb(0 0 0 / 45%))}
.rip{position:absolute;width:70px;height:70px;margin:-35px 0 0 -35px;border-radius:50%;border:3px solid #00cfea;box-shadow:0 0 22px rgb(0 207 234 / 65%),inset 0 0 12px rgb(162 12 240 / 45%)}
.flash{position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,#fff,rgb(0 207 234 / 85%) 22%,rgb(36 75 255 / 70%) 45%,rgb(162 12 240 / 55%) 70%,#080d19 100%)}
`;

export const BASE = base(DESKTOP);
/** `BASE` for a beat on a phone: the same rules, the window where the phone has it. */
export const BASE_PHONE = base(PHONE_WINDOW);

// The phone's body, its screen with the status bar (time, island, battery) and the touch point that stands for the cursor. 22.7's
// colours: its `color-mix`es worked out on the ground (#080d19) and the text (#f1f5f9), body 90 % ground, island 55 %.
export const PHONE_CSS = `
.dev{position:absolute;left:${AT.x}px;top:${AT.y}px;width:${BODY.w}px;height:${BODY.h}px;border-radius:62px;background:rgb(31 36 47);box-shadow:0 40px 120px rgb(0 0 0 / 55%),0 0 0 2px rgb(241 245 249 / 16%)}
.dev-screen{position:absolute;left:${BEZEL}px;top:${BEZEL}px;width:${PAGE.w}px;height:${BAR + PAGE.h}px;border-radius:48px;overflow:hidden;background:#080d19}
.dev-bar{position:absolute;left:0;right:0;top:0;height:${BAR}px;font-size:15px;font-weight:600;color:#f1f5f9}
.dev-time{position:absolute;left:34px;top:15px}
.dev-island{position:absolute;left:50%;top:11px;width:104px;height:30px;margin-left:-52px;border-radius:15px;background:rgb(4 7 14)}
.dev-batt{position:absolute;right:30px;top:17px;width:24px;height:12px;box-sizing:border-box;border-radius:4px;border:1.5px solid rgb(241 245 249 / 70%)}
.dev-batt i{position:absolute;left:2px;top:2px;bottom:2px;width:14px;border-radius:1.5px;background:#f1f5f9}
.cur-t{position:absolute;left:-29px;top:-29px;width:58px;height:58px;box-sizing:border-box;border-radius:50%;background:rgb(241 245 249 / 22%);border:2px solid rgb(241 245 249 / 70%)}
`;

/** The phone around `windows` (an app beat's `.win` elements): the body, and inside it the screen, the windows and the status bar. */
export const phoneHtml = (id, windows) => `        <div class="dev" id="${id}-dev" data-layout-ignore>
          <div class="dev-screen">
${windows}
            <div class="dev-bar"><span class="dev-time">9:41</span><span class="dev-island"></span><span class="dev-batt"><i></i></span></div>
          </div>
        </div>`;

export const CURSOR = `<svg viewBox="0 0 24 24"><path d="M3 2.5 L3 19.5 L7.4 15.4 L10.3 21.8 L13.4 20.4 L10.6 14.1 L16.6 14.1 Z" fill="#fff" stroke="#0b1220" stroke-width="1.3" stroke-linejoin="round"/></svg>`;

// Word spans for a line with its **closing part** in the brand gradient; the gradient words share one gradient.
export const words = (text) =>
    text
        .split('**')
        .flatMap((p, i) =>
            p
                .split(/(?<= )/)
                .filter(Boolean)
                .map((w, k, all) => {
                    const g =
                        i % 2 ? ` em" style="background-size:${all.length * 100}% 100%;background-position:${all.length > 1 ? (k / (all.length - 1)) * 100 : 0}% 0` : '';
                    return `<span class="w${g}">${esc(w)}</span>`;
                })
        )
        .join('');

// The caption of a scene: a scrim over the lower third and one line, word by word.
export const capHtml = (id, text) => `<div class="scrim" id="${id}-scrim"></div><p class="cap" id="${id}-cap">${words(text)}</p>`;
