import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAN, edges, ease, panPose } from '../lib/space.mjs';

const near = (actual, expected, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

test('a pan ends where it starts the next scene', () => {
    assert.equal(panPose(1, 'out').x, -PAN.gap);
    assert.equal(panPose(0, 'in').x, PAN.gap);
    assert.deepEqual(panPose(1, 'in'), { x: 0, z: 0, ry: 0 });
    assert.deepEqual(panPose(0, 'out'), { x: 0, z: 0, ry: 0 });
});

test('the pull is deepest halfway', () => {
    for (const dir of ['out', 'in']) {
        const { z, ry } = panPose(0.5, dir);
        near(z, -900);
        near(ry, -7);
    }
});

test('the ease is power3.inOut', () => {
    assert.equal(ease(0), 0);
    assert.equal(ease(0.5), 0.5);
    assert.equal(ease(1), 1);
    near(ease(0.25), 0.03125);
    near(ease(0.75), 0.96875);
});

test('edges default to a cut after the title and pans between beats', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app' }, { kind: 'app' }, { kind: 'end' }]);
    assert.deepEqual(
        e.map((x) => x.in),
        ['none', 'cut', 'pan', 'pan']
    );
    assert.deepEqual(
        e.map((x) => x.out),
        ['cut', 'pan', 'pan', 'none']
    );
});

test('a scene may come by handover', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app' }, { kind: 'app', from: 'handover' }, { kind: 'end' }]);
    assert.equal(e[2].in, 'handover');
    assert.equal(e[1].out, 'handover');
});

test('a scene may override the cut after the title', () => {
    const e = edges([{ kind: 'title' }, { kind: 'app', from: 'pan' }]);
    assert.equal(e[1].in, 'pan');
    assert.equal(e[0].out, 'pan');
});
