import test from 'node:test';
import assert from 'node:assert/strict';
import { rayBox, rayCircle, rayCar, carImpact, gunSpread, damageScale, shotOffset } from '../src/ballistics.js';
import { WEAPONS, trigger } from '../src/handling.js';

test('thin walls, parallel rays and shots starting inside cover', () => {
  const box = [0.45, 0.46, -1, 1];
  assert.equal(rayBox(0, 0, 1, 0, ...box), 0.45);
  assert.equal(rayBox(0, 0, 0, 1, ...box), Infinity);
  assert.equal(rayBox(0, 0, -1, 0, ...box), Infinity);
  assert.equal(rayBox(0.455, 0, 0, -1, ...box), 0);
  assert.equal(rayBox(0.455, 4, 0, -1, ...box), 3);
});

test('a fast round hits the entry point of a body between ticks', () => {
  const distance = rayCircle(0, 0, 1, 0, 2, 0, 0.5);
  assert.equal(distance, 1.5);
  assert.ok(WEAPONS[4].speed / 60 > distance + 1);
  assert.equal(rayCircle(0, 0, 1, 0, -1, 0, 0.5), Infinity);
  assert.equal(rayCircle(0, 0, 1, 0, 2, 0.51, 0.5), Infinity);
  assert.equal(rayCircle(0, 0, 1, 0, 0, 0, 0.5), 0);
});

test('car entry, glass and wheel locations follow the car rotation', () => {
  const c = { x: 0, z: 0, a: 0, T: { w: 2, len: 5, cab: { l: 2, z: 0 } } };
  assert.equal(rayCar(-5, 0, 1, 0, c), 4);
  assert.equal(carImpact(c, -1, 0).glass, true);
  const wheels = new Set();
  for (const x of [-1, 1]) for (const z of [-1.65, 1.65]) wheels.add(carImpact(c, x, z).wheel);
  assert.equal(wheels.size, 4);
  assert.ok(!wheels.has(0));
  c.a = Math.PI / 2;
  assert.equal(rayCar(-5, 0, 1, 0, c), 2.5);
  assert.equal(carImpact(c, 0, -1).wheel, 0);
  assert.ok(carImpact(c, 1.65, -1).wheel);
});

test('shotgun fan stays balanced with one on-axis pellet', () => {
  const w = WEAPONS[3];
  for (const r of [0, 0.5, 1]) {
    const offsets = Array.from({ length: w.pellets }, (_, i) => shotOffset(i, w.pellets, w.spread, () => r));
    assert.equal(offsets[0], 0);
    assert.equal(offsets.filter(x => x < 0).length, 4);
    assert.equal(offsets.filter(x => x > 0).length, 4);
    assert.ok(offsets.every(x => Math.abs(x) <= w.spread));
  }
  assert.ok(damageScale(w, 3) > 2 * damageScale(w, 20));
});

test('focus tightens the cone and recoil, movement and driving widen it', () => {
  for (const w of WEAPONS.filter(w => w.pellets)) {
    const base = gunSpread(w, 0, 0, false, 0);
    assert.ok(gunSpread(w, 0, 0, false, 1) < base);
    assert.ok(gunSpread(w, w.bloom, 0, false, 0) > base);
    assert.ok(gunSpread(w, 0, 10, false, 0) > base);
    assert.ok(gunSpread(w, 0, 28, true, 0) > gunSpread(w, 0, 0, true, 0));
  }
});

function setup(i, fps = 60) {
  const g = { mouse: {}, pressed: {}, mag: WEAPONS.map(w => w.mag), ammo: WEAPONS.map(() => 24), reloadT: 0 };
  const p = {};
  function tick(clicked = false, enabled = true) {
    g.mouse.clicked = clicked;
    const result = trigger(g, p, WEAPONS[i], 1 / fps, enabled);
    g.pressed = {};
    return result;
  }
  return { g, p, tick };
}

test('automatic cadence stays consistent at different frame rates', () => {
  for (const fps of [30, 60, 75, 120, 144, 240]) for (const i of [2, 4]) {
    // The loop subdivides slow frames so each physics tick is at most 1/60 s.
    const ticks = fps * Math.ceil(60 / fps);
    const { g, tick } = setup(i, ticks);
    g.mouse.down = true;
    for (let n = 0; n < ticks; n++) tick(n === 0);
    assert.equal(WEAPONS[i].mag - g.mag[i], Math.ceil(1 / WEAPONS[i].rate));
  }
});

test('one early tap queues exactly one follow-up, and menus clear the queue', () => {
  const { g, tick } = setup(1);
  assert.equal(tick(true), 'fire');
  for (let n = 0; n < 6; n++) tick();
  assert.equal(tick(true), null);
  g.mouse.down = true;
  for (let n = 0; n < 45; n++) tick();
  assert.equal(g.mag[1], 10);
  tick(true); tick(true); tick(false, false);
  for (let n = 0; n < 20; n++) tick();
  assert.equal(g.mag[1], 9);
});

test('a shotgun can fire mid-reload without losing reserve shells', () => {
  const { g, tick } = setup(3);
  g.mag[3] = 0;
  g.pressed.KeyR = true;
  assert.equal(tick(), 'reload');
  for (let n = 0; n < 57; n++) tick();
  assert.equal(g.mag[3], 2);
  assert.equal(tick(true), 'fire');
  assert.equal(g.reloadT, 0);
  assert.equal(g.mag[3], 1);
  assert.equal(g.ammo[3], 22);
});

test('empty magazine reloads only what remains, including a buffered shot', () => {
  const { g, tick } = setup(1);
  g.mag[1] = 1; g.ammo[1] = 3;
  tick(true);
  for (let n = 0; n < 63; n++) tick();
  tick(true);
  for (let n = 0; n < 15; n++) tick();
  assert.equal(g.mag[1], 2);
  assert.equal(g.ammo[1], 0);
});

test('grenades load from reserve and never duplicate the last one', () => {
  const { g, tick } = setup(5);
  g.mag[5] = 0; g.ammo[5] = 2;
  for (const action of ['throw', 'throw', 'empty']) {
    assert.equal(tick(true), action);
    for (let n = 0; n < 60; n++) tick();
  }
  assert.equal(g.ammo[5] + g.mag[5], 0);
});
