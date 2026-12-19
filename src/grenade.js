// The preview and the live grenade use the same fixed steps, including
// bounces. At top speed one step travels less than the grenade's radius.
import { clamp } from './engine.js';
import { groundY, circleVsWorld } from './world.js';

export const STEP = 1 / 120, FUSE = 204, BLAST_RADIUS = 7.5;

export function launch(sh, tx, tz) {
  const dx = tx - sh.x, dz = tz - sh.z, d = clamp(Math.hypot(dx, dz), 3, 24);
  const a = Math.atan2(dx, dz), t = 0.45 + d * 0.028;
  return { x: sh.x, y: sh.y + 1.9, z: sh.z, vx: Math.sin(a) * d / t, vz: Math.cos(a) * d / t,
    vy: 11 * t - 1.7 / t, ticks: FUSE, elapsed: 0 };
}

export function advance(n) {
  n.ticks--;
  n.x += n.vx * STEP; n.z += n.vz * STEP;
  n.y += n.vy * STEP - 11 * STEP ** 2;
  n.vy -= 22 * STEP;
  let bounced = false;
  circleVsWorld(n, 0.2, (nx, nz) => {
    const v = n.vx * nx + n.vz * nz;
    if (v < 0) {
      n.vx -= 1.48 * v * nx; n.vz -= 1.48 * v * nz;
      bounced = true;
    }
  }, null, n.y - 0.2);
  const floor = groundY(n.x, n.z) + 0.2;
  if (n.y <= floor) {
    n.y = floor;
    if (n.vy < -1.5) {
      n.vy *= -0.32; n.vx *= 0.42; n.vz *= 0.42;
      bounced = true;
    } else {
      n.vy = 0; n.vx *= 0.93; n.vz *= 0.93;
    }
  }
  return bounced;
}

export function trajectory(sh, tx, tz) {
  const n = launch(sh, tx, tz), points = [];
  while (n.ticks > 0) {
    const bounce = advance(n);
    if (bounce || n.ticks % 6 === 0) points.push({ x: n.x, y: n.y, z: n.z, bounce });
  }
  return points;
}
