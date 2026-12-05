import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapLifted } from '../lib/lift-wrap.mjs';

const inner = '<main>page</main>';

test('a desktop page is wrapped by its theme, root style and body class, and carries no phone flag', () => {
    const html = wrapLifted({ prismTheme: 'dark', theme: 'dark', style: '--a: 1;', bodyClass: 'mat' }, inner);
    assert.equal(html, `<div class="ngp" data-prism-theme="dark" data-theme="dark" style="--a: 1;"><div class="ngp-body mat">${inner}</div></div>`);
    assert.doesNotMatch(html, /data-prism-mobile/);
});

test('the quotes of the root style become apostrophes, so the attribute holds', () => {
    const html = wrapLifted({ style: '--f: "Inter";' }, inner);
    assert.match(html, /style="--f: 'Inter';"/);
});

// The app sets data-prism-mobile on <html> and writes its phone rules as :host-context([data-prism-mobile]), which Angular compiles
// to `[data-prism-mobile] [_nghost-x] …`. lift.mjs scopes that to `:where(.ngp) [data-prism-mobile] …`: it needs the attribute on a
// descendant of .ngp, so the body wrapper carries it; `html[data-prism-mobile]` turns into `.ngp[data-prism-mobile]`, so .ngp does too.
test("a phone page keeps the styleguide's mobile layout: the flag sits on the root wrapper and on the body wrapper", () => {
    const html = wrapLifted({ prismTheme: 'dark', theme: 'dark', mobile: true, style: '', bodyClass: '' }, inner);
    assert.match(html, /^<div class="ngp"[^>]* data-prism-mobile=""[^>]*>/);
    assert.match(html, /<div class="ngp-body[^"]*"[^>]* data-prism-mobile=""[^>]*>/);
    assert.equal(html.match(/data-prism-mobile/g).length, 2);
    assert.ok(html.includes(inner));
});

test('the body wrapper keeps `class="ngp-body` as its start, which a scope rename looks for', () => {
    assert.match(wrapLifted({ mobile: true }, inner), /<div class="ngp-body/);
});
