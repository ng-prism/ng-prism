// What lift.mjs wraps a lifted page in (skill prism-video): `.ngp` stands for <html>, `.ngp-body` for <body>.
//
// The styleguide sets `data-prism-mobile` on <html> while its phone layout is active, and its phone rules are written
// `:host-context([data-prism-mobile])`, which Angular compiles to `[data-prism-mobile] [_nghost-x] …`. lift.mjs scopes such a rule
// to `:where(.ngp) [data-prism-mobile] …`, so the attribute has to sit on a descendant of `.ngp`: the body wrapper carries it. A rule
// written `html[data-prism-mobile] …` becomes `.ngp[data-prism-mobile] …`, so the root wrapper carries it too. Without it a phone
// lifts in its desktop form (the header's wordmark and kebab menu).
const MOBILE = ' data-prism-mobile=""';

/**
 * The lifted page `inner` (the body's HTML) in its wrapper. `root` is what <html> and <body> carry: `prismTheme` and `theme` (the
 * data attributes), `mobile` (whether data-prism-mobile is set), the root `style` and the body's `bodyClass`.
 */
export function wrapLifted({ prismTheme = '', theme = '', mobile = false, style = '', bodyClass = '' }, inner) {
    const flag = mobile ? MOBILE : '';
    return `<div class="ngp" data-prism-theme="${prismTheme}" data-theme="${theme}"${flag} style="${style.replace(/"/g, "'")}"><div class="ngp-body ${bodyClass}"${flag}>${inner}</div></div>`;
}
