// Writes a scene's GSAP timeline as script lines, and the HyperFrames composition around it. Every tween sits at an
// absolute position in the scene; nothing reads layout at play time (HyperFrames forbids it, the build measures before).
import { BASE, FONTS, n2 } from './look.mjs';

const J = (o) => JSON.stringify(o);

export class TL {
    // t0: seconds after its start that a scene's own time begins (the pan in takes that long): every position given to
    // `ft` and `set` is in the scene's own time
    constructor(t0 = 0) {
        this.l = [];
        this.t0 = t0;
    }
    // the same script, counted from the scene's start: for what happens to the scene as a whole, like its pans
    get abs() {
        const whole = new TL();
        whole.l = this.l;
        return whole;
    }
    ft(sel, from, to, at) {
        this.l.push(`tl.fromTo(${J(sel)}, ${J(from)}, ${J(to)}, ${n2(at + this.t0)});`);
        return this;
    }
    set(sel, vars, at) {
        this.l.push(`tl.set(${J(sel)}, ${J(vars)}, ${n2(at + this.t0)});`);
        return this;
    }
    raw(js) {
        this.l.push(js);
        return this;
    }
    toString() {
        return this.l.join('\n    ');
    }
}

// The caption comes in word by word with a blur; its scrim a little before.
export const caption = (tl, id, at) => {
    tl.ft(`#${id}-scrim`, { opacity: 0 }, { opacity: 1, duration: 0.35 }, at - 0.05);
    tl.ft(`#${id}-cap .w`, { opacity: 0, filter: 'blur(10px)', y: 16 }, { opacity: 1, filter: 'blur(0px)', y: 0, duration: 0.3, stagger: 0.055, ease: 'expo.out' }, at);
};

// `module`: the source of an ES module script that comes after the timeline, for a scene that draws itself (a hero scene).
// `base`: the CSS every scene shares, for a scene that needs the phone's window's (`BASE_PHONE`) instead of the desktop's.
export const composition = ({ id, dur, style = '', body, tl, module, base = BASE }) => `<template>
  <style>${FONTS}${base}${style}</style>
  <div id="root" data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="${n2(dur)}">
${body}
  </div>
  <script>
  (function () {
    const tl = gsap.timeline({ paused: true });
    ${tl}
    window.__timelines = window.__timelines || {};
    window.__timelines["${id}"] = tl;
  })();
  </script>${module ? `\n  <script type="module">\n${module}\n  </script>` : ''}
</template>
`;
