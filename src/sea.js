// The sea is the edge of the world. Drive off the island and the car sinks; swim out and
// the water gets rougher: a rip current drags you back toward the beach, sea mist closes
// in, and if you keep pushing, a shark comes to see what's splashing.
import { THREE, scene, G, sfx, particle, decal, toon, BOX } from './engine.js';
import { isLand, shoreDist, toShore, onPier } from './world.js';
import * as HUD from './hud.js';

const CURRENT_START = 26, CURRENT_FULL = 46, SHARK_AT = 34;
let warned = 0, farT = 0, shark = null, bubbleT = 0;

export function isWater(x, z) { return !isLand(x, z) && !onPier(x, z); }

// the player hops out of a sinking car into the water
export function bailOut(c) {
  const p = G.player;
  p.inCar = null; c.driver = null; G.playerCar = null;
  p.x = c.x + Math.cos(c.a) * 1.6; p.z = c.z - Math.sin(c.a) * 1.6; p.vx = c.vx * 0.3; p.vz = c.vz * 0.3;
  G.fn.afterExit && G.fn.afterExit(c);
  HUD.toast('Your ride is going under. Swim for it!', 2.4);
}
G.fn.bailOut = bailOut;

function makeShark() {
  const g = new THREE.Group();
  const grey = toon('#5d6873'), pale = toon('#c9d3da');
  const fin = new THREE.Mesh(BOX, grey); fin.scale.set(0.18, 1.1, 0.9); fin.position.y = 0.3; fin.rotation.x = -0.45; g.add(fin);
  const back = new THREE.Mesh(BOX, grey); back.scale.set(0.9, 0.25, 3.6); back.position.y = -0.25; g.add(back);
  const belly = new THREE.Mesh(BOX, pale); belly.scale.set(0.7, 0.2, 3.0); belly.position.y = -0.45; g.add(belly);
  const tail = new THREE.Mesh(BOX, grey); tail.scale.set(0.15, 0.9, 0.5); tail.position.set(0, 0.0, -2.0); g.add(tail);
  g.position.y = -0.45; scene.add(g);
  return { g, tail, x: 0, z: 0, a: 0, t: 0, bite: 0, mode: 'circle', r: 14 };
}

export function updateSea(dt) {
  const p = G.player;
  if (!p || p.dead || G.interior) { p && (p.swim = false); hideShark(dt); return; }
  const inCar = !!G.playerCar;
  p.swim = !inCar && isWater(p.x, p.z) && shoreDist(p.x, p.z) >= 1;
  if (!p.swim) { farT = 0; hideShark(dt); return; }
  const d = shoreDist(p.x, p.z);
  // splashes and a wake while swimming
  bubbleT -= dt;
  if (bubbleT <= 0) { bubbleT = 0.12; const sp = Math.hypot(p.vx, p.vz); if (sp > 1) particle(p.x - p.vx * 0.15, -0.4, p.z - p.vz * 0.15, (Math.random() - 0.5) * 1.5, 1.5, (Math.random() - 0.5) * 1.5, 0.5, 0.22, '#f4fbff', { g: 10 }); }
  // the rip current: gentle at first, then stronger than you can swim
  if (d > CURRENT_START) {
    const [sx, sz] = toShore(p.x, p.z), f = Math.min(1, (d - CURRENT_START) / (CURRENT_FULL - CURRENT_START));
    const pull = 1.5 + f * 5.5;
    p.x += sx * pull * dt; p.z += sz * pull * dt;
    if (G.time - warned > 8) { warned = G.time; HUD.toast(f > 0.6 ? 'The current is too strong. Turn back!' : 'A strong current is pulling you back toward the island', 2.6); }
  }
  // stay out too long and something notices
  farT = d > SHARK_AT ? farT + dt : Math.max(0, farT - dt * 0.5);
  if (farT > 3 && !shark) { shark = makeShark(); const a = Math.random() * 6.28; shark.x = p.x + Math.cos(a) * 22; shark.z = p.z + Math.sin(a) * 22; HUD.toast('Something is circling you...', 2.5); }
  if (shark) updateShark(dt, p, d);
}

function updateShark(dt, p, d) {
  const s = shark; s.t += dt;
  const dx = p.x - s.x, dz = p.z - s.z, dist = Math.hypot(dx, dz) || 1;
  // circle tighter and tighter, then lunge
  if (s.mode === 'circle') {
    s.r = Math.max(3, s.r - dt * 1.4);
    const ang = Math.atan2(s.z - p.z, s.x - p.x) + dt * 0.9;
    const tx = p.x + Math.cos(ang) * s.r, tz = p.z + Math.sin(ang) * s.r;
    moveShark(s, tx, tz, 9, dt);
    if (s.r <= 3.2 && Math.random() < dt * 0.8) s.mode = 'lunge';
  } else if (s.mode === 'lunge') {
    moveShark(s, p.x, p.z, 16, dt);
    if (dist < 1.6) {
      p.hurt(34, s.x, s.z, null, 'bite', 'torso', [dx / dist, dz / dist]);
      sfx('bite', p.x, p.z); G.shake = Math.max(G.shake, 1.2);
      for (let k = 0; k < 24; k++) particle(p.x, -0.3, p.z, (Math.random() - 0.5) * 5, 2 + Math.random() * 4, (Math.random() - 0.5) * 5, 1, 0.3, '#b3141a', { g: 14, blood: true });
      decal(p.x, p.z, 2.5, '#8a1218');
      s.mode = 'circle'; s.r = 12;
    }
  }
  // leaves you alone once you're back in the shallows
  if (d < SHARK_AT - 10 || s.t > 60) s.mode = 'leave';
  if (s.mode === 'leave') { moveShark(s, s.x + (s.x - p.x), s.z + (s.z - p.z), 10, dt); s.g.position.y -= dt * 0.5; if (s.g.position.y < -2.5) { scene.remove(s.g); shark = null; } }
}
function moveShark(s, tx, tz, sp, dt) {
  const want = Math.atan2(tx - s.x, tz - s.z);
  let da = want - s.a; da = Math.atan2(Math.sin(da), Math.cos(da)); s.a += Math.max(-3 * dt, Math.min(3 * dt, da));
  s.x += Math.sin(s.a) * sp * dt; s.z += Math.cos(s.a) * sp * dt;
  s.g.position.x = s.x; s.g.position.z = s.z; s.g.rotation.y = s.a;
  s.tail.rotation.y = Math.sin(G.time * 8) * 0.5;
  if (Math.random() < dt * 10) particle(s.x - Math.sin(s.a) * 1.5, -0.4, s.z - Math.cos(s.a) * 1.5, 0, 0.6, 0, 0.5, 0.2, '#f4fbff', { g: 3 });
}
function hideShark(dt) { if (shark) { shark.mode = 'leave'; updateShark(dt, G.player || { x: 0, z: 0 }, 0); } }
