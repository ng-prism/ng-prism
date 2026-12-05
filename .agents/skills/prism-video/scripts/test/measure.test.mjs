import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE, BASE_PHONE, FONTS, PHONE_CSS } from '../lib/look.mjs';
import { local, measurePage, phoneRefs } from '../measure.mjs';
import { phoneWindow, rulePx } from './fixtures/phone.mjs';

const state = '<div class="ngm"><button id="m-nav" data-v="toggle">Menu</button></div>';
const css = '.ngm button{color:red}';

test('a desktop state is measured in the desktop window, as it always was', () => {
    // the page as measure.mjs has always written it
    const was = `<!doctype html><html><head><meta charset="utf-8"><style>${local(FONTS + BASE)}${css}
            body{margin:0;width:1920px;height:1080px;background:#080d19}</style></head>
            <body><div class="win">${state}</div></body></html>`;
    assert.equal(measurePage(state, css), was);
    assert.equal(measurePage(state, css, undefined), was);
    assert.match(measurePage(state, css), /\.win\{[^}]*top:90px;left:240px;width:1440px;height:900px/);
});

test('a phone state is measured in the phone window, under the status bar, in the middle of the stage', () => {
    const page = measurePage(state, css, 'phone');
    // the beat's own CSS and markup: BASE_PHONE with the phone's body, not the desktop window
    assert.ok(page.includes(local(FONTS + BASE_PHONE + PHONE_CSS)));
    assert.ok(!page.includes(BASE));
    assert.doesNotMatch(page, /top:90px;left:240px|width:1440px/);
    const at = phoneWindow(page);
    assert.deepEqual([at.w, at.h], [390, 844]);
    assert.deepEqual([at.frame.left + at.frame.width / 2, at.frame.top + at.frame.height / 2], [960, 540]);
    assert.deepEqual([at.x, at.y], [765, 142]);
    // the status bar's 48 px lie between the screen's top and the window
    assert.equal(rulePx(page, '.dev-bar').height, 48);
    assert.equal(rulePx(page, '.win').top, 48);
    // the state sits in the window, which sits in the screen of the body: `.win <selector>` finds it as in the beat
    const dev = page.indexOf('<div class="dev"');
    assert.ok(dev > -1 && dev < page.indexOf('<div class="win">') && page.indexOf('<div class="win">') < page.indexOf(state));
    assert.equal(page.split(state).length, 2);
    // the build's CSS comes after the film's, as on the desktop page
    assert.ok(page.indexOf(css) > page.indexOf('.dev-batt i{'));
});

const scenes = [
    { id: 'title', kind: 'title', dur: 5 },
    { id: 'beat', kind: 'app', wins: [['test/btn'], ['test/btn-ghost', (h) => h]] },
    { id: 'compose', kind: 'code', win: { states: ['video/before', ['video/after', (h) => h]] } },
    { id: 'phone', kind: 'app', device: 'phone', wins: [['phone/ph-btn'], ['phone/ph-nav']] },
    { id: 'end', kind: 'end' }
];

test('the states of a phone beat are the ones measured in the phone', () => {
    assert.deepEqual([...phoneRefs(scenes)].sort(), ['phone/ph-btn', 'phone/ph-nav']);
    assert.equal(phoneRefs(scenes.filter((s) => s.id !== 'phone')).size, 0);
    // only an app beat has a device: a code beat's states and a scene without `device` stay on the desktop
    assert.equal(phoneRefs([{ id: 'c', kind: 'code', device: 'phone', win: { states: ['video/a'] } }]).size, 0);
});

test('a state a phone beat and another beat both show is refused, naming the state and both scenes', () => {
    const shared = (scene) => [...scenes, scene];
    assert.throws(
        () => phoneRefs(shared({ id: 'again', kind: 'app', wins: [['phone/ph-nav']] })),
        /^Error: state 'phone\/ph-nav' is shown by the phone scene 'phone' and by the scene 'again', which is not on a phone: a lift is measured in one layout/
    );
    // a code beat's window counts too, and so do alt states
    assert.throws(
        () => phoneRefs(shared({ id: 'card', kind: 'code', win: { states: ['video/x', ['phone/ph-btn', (h) => h]] } })),
        /state 'phone\/ph-btn' is shown by the phone scene 'phone' and by the scene 'card'/
    );
    // two phone beats may share a state
    assert.equal(phoneRefs(shared({ id: 'second', kind: 'app', device: 'phone', wins: [['phone/ph-nav']] })).size, 2);
    // every shared state is named
    const both = shared({ id: 'again', kind: 'app', wins: [['phone/ph-btn'], ['phone/ph-nav']] });
    assert.throws(
        () => phoneRefs(both),
        (e) => e.message.split('\n').length === 2
    );
});
