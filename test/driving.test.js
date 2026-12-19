import test from 'node:test';
import assert from 'node:assert/strict';
import { ramps, onRunway, rampHeight, RUN, HALF, RISE, takeoff, fly, closePass, bodyContact, newChain, addTrick, settle } from '../src/driving.js';

const car = { x: 0, z: 0, a: 0, av: 0, vx: 0, vz: 24, T: { w: 2, len: 4 } };

test('each ramp has two approaches and launches once at its peak', () => {
  assert.equal(new Set(ramps.map(r => r.id)).size, ramps.length);
  for (const r of ramps) for (const dir of [-1, 1]) {
    const dx = r.axis === 'x' ? dir : 0, dz = r.axis === 'z' ? dir : 0;
    assert.equal(onRunway(r.x, r.z), r);
    assert.equal(onRunway(r.x + dz * (HALF + 0.1), r.z - dx * (HALF + 0.1)), undefined);
    assert.equal(rampHeight(r, r.x - dx * RUN, r.z - dz * RUN), 0);
    assert.equal(rampHeight(r, r.x, r.z), RISE);
    const c = { x: r.x, z: r.z, speed: 24, vx: dx * 24, vz: dz * 24 };
    assert.equal(takeoff(r, r.x - dx, r.z - dz, c), 24 * RISE / RUN);
    assert.equal(takeoff(r, r.x, r.z, c), 0);
    assert.equal(takeoff(r, r.x - dx, r.z - dz, { ...c, speed: 45 }), 0);
    assert.equal(takeoff(r, r.x - dx, r.z - dz, { ...c, speed: 9, vx: dx * 9, vz: dz * 9 }), 0);
  }
});

test('air control rotates the car without redirecting momentum or changing flight time', () => {
  const flight = hz => {
    const c = { ...car, hop: RISE, vy: 8 };
    for (let i = 0; i < hz; i++) {
      const impact = fly(c, 1 / hz, 1);
      if (impact) {
        assert.ok(impact > 8 && c.a > 0);
        assert.equal(c.hop, 0);
        assert.equal(c.vy, 0);
        assert.equal(c.vz, car.vz);
        assert.equal(c.x, 0);
        return c.z;
      }
    }
    assert.fail('car never landed');
  };
  assert.ok(Math.abs(flight(60) - flight(144)) <= car.vz / 60);
});

test('a close call needs a clean, fast pass at the door', () => {
  const other = { ...car, x: 2.6, z: -0.1, vz: 8 };
  const pass = changes => closePass(car, { ...other, ...changes }, 1 / 60);
  assert.ok(pass({}));
  assert.ok(pass({ a: Math.PI, vz: -20 }));
  for (const c of [{ z: 1 }, { z: -1 }, { x: 1.9 }, { x: 3.1 }, { vz: 20 }, { a: Math.PI / 2 }]) {
    assert.equal(pass(c), false);
  }
});

test('chains refresh, pay once, cap rewards and reset on impact', () => {
  const c = newChain();
  addTrick(c, 'DRIFT', 80);
  assert.equal(settle(c, 2.9, false), null);
  addTrick(c, 'CLOSE CALL', 160);
  assert.equal(settle(c, 2, false), null);
  assert.deepEqual(settle(c, 1, false), { score: 400, payout: 10 });
  assert.equal(settle(c, 3, false), null);
  for (let i = 0; i < 20; i++) addTrick(c, 'DRIFT', 100);
  assert.equal(c.multiplier, 5);
  assert.equal(settle(c, 3, false).payout, 150);
  addTrick(c, 'AIR', 320);
  assert.deepEqual(settle(c, 0, true), { score: 0, payout: 0 });
  assert.deepEqual(c, newChain());
});

test('impact strength uses relative speed, bumper direction and yaw', () => {
  assert.deepEqual(bodyContact(car, 2, 0, 0, 4), { nx: 0, nz: 1, speed: 20 });
  const reverse = bodyContact({ ...car, vz: -12 }, -2, 0, 0, 0);
  assert.equal(reverse.nz, -1);
  assert.equal(reverse.speed, 12);
  assert.equal(bodyContact(car, -2, 0, 0, 0).speed, 0);
  assert.equal(bodyContact(car, 1, 1, 0, 0).speed, 0);
  const side = bodyContact({ ...car, av: 4 }, 1, 1, 0, 0);
  assert.ok(side.nx > 0.8 && side.speed >= 4 && side.speed < 5);
});
