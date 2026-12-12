// Police: witnesses report crimes, patrols cruise the streets, pursuits chase
// you on the road graph, officers take cover behind their cars, roadblocks.
import { G, sfx, clamp, setSiren, distToPlayer, playerPos, anchorPos, THREE, scene, toon, tracer, flash, particle } from './engine.js';
import * as S from './sprites.js';
import { W, neighbor, lineOfSight, nearestNode, pointInBuilding } from './world.js';
import { Car, aiInit, placeOnEdge, removeCar, setPursuit, pursue, laneAt } from './vehicles.js';
import { Ped, WEAPONS, shoot } from './people.js';
import { copOutfit } from './chars.js';

export const wanted = { points: 0, stars: 0, lostT: 0, blink: false, spawnT: 0, lx: 0, lz: 0, seen: false, blockT: 20 };
const TH = [0, 12, 60, 150, 300, 550, 900];
const CARS_FOR = [0, 1, 2, 3, 4, 5, 6];
const PATROLS = 3;

function addPoints(pts) {
  if (G.state !== 'play' || pts <= 0) return;
  const prev = wanted.stars;
  wanted.points = Math.min(2000, wanted.points + pts);
  let s = 0; for (let i = 1; i < TH.length; i++) if (wanted.points >= TH[i]) s = i;
  wanted.stars = Math.max(prev, s);
  wanted.lostT = 0;
  const pp = anchorPos(); wanted.lx = pp.x; wanted.lz = pp.z; wanted.searched = false;
  if (G.interior) G.interior.raidT = Math.min(G.interior.raidT ?? 99, wanted.stars >= 3 ? 4 : 7);
  if (wanted.stars > prev) { sfx('star'); wanted.spawnT = Math.min(wanted.spawnT, 1); G.fn.toast && G.fn.toast(wanted.stars === 6 ? 'MAXIMUM HEAT' : `WANTED ${'★'.repeat(wanted.stars)}`, 2); }
}

function copSees(x, z, r = 42) {
  for (const c of G.cars) if (c.isCopUnit && !c.wreck && (c.driver === 'cop') && Math.hypot(c.x - x, c.z - z) < r && lineOfSight(c.x, c.z, x, z)) return true;
  for (const p of G.peds) if (p.isCop && !p.dead && Math.hypot(p.x - x, p.z - z) < r && lineOfSight(p.x, p.z, x, z)) return true;
  return false;
}

// a crime happened at (x,z): cops nearby see it at once, otherwise someone has to call it in
export function crime(pts, x, z, vsCop = false) {
  if (G.state !== 'play' || pts <= 0) return;
  if (x === undefined) { const pp = G.interior ? G.player : anchorPos(); x = pp.x; z = pp.z; }
  if (wanted.stars > 0 || vsCop || copSees(x, z)) { addPoints(pts); return; }
  // already calling?
  for (const p of G.peds) if (p.state === 'call' && !p.dead && p.report) { p.report += pts; return; }
  let best = null, bd = 28;
  for (const p of G.peds) {
    if (p.isPlayer || p.isCop || p.dead || p.inCar || p.inside || p.tough) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd && d > 2.5 && lineOfSight(p.x, p.z, x, z)) { bd = d; best = p; }
  }
  if (!best) return;
  best.state = 'call'; best.stateT = 2.6 + Math.random() * 1.5; best.report = pts; best.vx = best.vz = 0;
  best.faceYaw = Math.atan2(x - best.x, z - best.z);
  best.onCall = () => { if (!best.dead) { addPoints(best.report); G.fn.toast && G.fn.toast('A witness called the cops', 1.6); } best.report = 0; };
}
export function clearWanted() { wanted.points = 0; wanted.stars = 0; wanted.lostT = 0; wanted.blink = false; wanted.blockT = 20; wanted.searched = false; }

// ---------- spawning ----------
function edgeAround(pp, rmin, rmax) {
  const cands = [];
  for (const n of W.nodes) {
    const d = Math.hypot(n.x - pp.x, n.z - pp.z);
    if (d < rmin || d > rmax) continue;
    for (const k of ['E', 'W', 'N', 'S']) { const m = neighbor(n, k); if (m) cands.push([n, m]); }
  }
  return cands.length ? cands[(Math.random() * cands.length) | 0] : null;
}
function spawnCopCar(pursuit, type = 'police') {
  const pp = anchorPos();
  const e = edgeAround(pp, 75, 150); if (!e) return null;
  const [a, b] = e;
  const p = laneAt(a, b, 12);
  if (G.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 7)) return null;
  const c = new Car(type, p.x, p.z, 0);
  aiInit(c, pursuit ? 26 : 11); placeOnEdge(c, a, b, 12);
  c.driver = 'cop'; c.cops = type === 'swat' ? 4 : 2; c.isCopUnit = true; c.siren = pursuit; c.swat = type === 'swat';
  if (pursuit) setPursuit(c, true);
  return c;
}
function makeOfficer(x, z, car) {
  if (pointInBuilding(x, z)) { x = car ? car.x : x; z = car ? car.z : z; }
  const p = new Ped(copOutfit(), x, z, { cop: true });
  p.copCar = car; p.gunType = 1; p.state = 'chase';
  return p;
}
function deployOfficers(c) {
  const fx = Math.sin(c.a), fz = Math.cos(c.a);
  for (let k = 0; k < c.cops; k++) {
    const side = k === 0 ? -1 : 1;
    const back = k >= 2 ? -2.2 : 0;
    const q = makeOfficer(c.x + fz * side * (c.T.w / 2 + 0.7) + fx * back, c.z - fx * side * (c.T.w / 2 + 0.7) + fz * back, c);
    if (c.swat) { q.gunType = 2; q.swat = true; q.hp = q.maxHp = 160; }
  }
  c.cops = 0; c.driver = null; c.ai.direct = null; c.sleep = false;
  sfx('door', c.x, c.z);
}
// two cruisers parked across the road ahead of the player
export function roadblock() {
  const pp = anchorPos();
  const c = G.playerCar; if (!c || c.speed < 6) return;
  const vx = c.vx / c.speed, vz = c.vz / c.speed;
  let best = null, bs = -1e9;
  for (const n of W.nodes) {
    const dx = n.x - pp.x, dz = n.z - pp.z, d = Math.hypot(dx, dz);
    if (d < 60 || d > 110) continue;
    const s = (dx * vx + dz * vz) / d;
    if (s > 0.85 && s - d * 0.002 > bs) { bs = s - d * 0.002; best = n; }
  }
  if (!best) return;
  const side = Math.abs(vx) > Math.abs(vz) ? (vx > 0 ? 'W' : 'E') : (vz > 0 ? 'N' : 'S');
  const m = neighbor(best, side); if (!m) return;
  const dx = Math.sign(m.x - best.x), dz = Math.sign(m.z - best.z);
  const bx = best.x + dx * 13, bz = best.z + dz * 13;
  for (const o of [-1, 1]) {
    const x = bx - dz * o * 3.1, z = bz + dx * o * 3.1;
    const car = new Car('police', x, z, Math.atan2(dz, -dx) + (o > 0 ? 0.25 : -0.25));
    aiInit(car, 0); car.ai.mode = 'parked'; car.isCopUnit = true; car.siren = true; car.cops = 0; car.sleep = true; car.sync();
    for (let k = 0; k < 2; k++) { const p = makeOfficer(x + dx * (2.5 + k), z + dz * (2.5 + k) + (k ? 1 : -1) * 0.5, car); p.state = 'cover'; }
  }
  G.fn.toast && G.fn.toast('ROADBLOCK AHEAD', 1.6);
}

// ---------- per-tick ----------
export function updatePolice(dt) {
  const pp = anchorPos();
  const copCars = G.cars.filter((c) => c.isCopUnit && !c.wreck);
  const copPeds = G.peds.filter((p) => p.isCop && !p.dead);
  G.sirens = copCars.filter((c) => c.siren && c.driver === 'cop');
  let sirenVol = 0;
  for (const c of copCars) if (c.siren) sirenVol = Math.max(sirenVol, clamp(1 - distToPlayer(c.x, c.z) / 110, 0, 1));
  setSiren(G.state === 'play' ? sirenVol : 0);

  if (wanted.stars > 0) {
    wanted.seen = G.interior ? copSees(G.player.x, G.player.z, 30) : copSees(pp.x, pp.z, 48);
    // the heat only fades once you've slipped away from where they last saw you,
    // or they've searched that spot and found nothing
    const away = Math.hypot(pp.x - wanted.lx, pp.z - wanted.lz) > 35;
    if (!wanted.searched) wanted.searched = copCars.some((c) => Math.hypot(c.x - wanted.lx, c.z - wanted.lz) < 18) || copPeds.some((p) => Math.hypot(p.x - wanted.lx, p.z - wanted.lz) < 12);
    if (wanted.seen) { wanted.lostT = 0; wanted.lx = pp.x; wanted.lz = pp.z; wanted.searched = false; }
    else if (away || wanted.searched) wanted.lostT += dt;
    wanted.blink = wanted.stars < 6 && wanted.lostT > 4;
    if (wanted.stars < 6 && wanted.lostT > 10 + wanted.stars * 2) { clearWanted(); G.fn.toast && G.fn.toast('LOST THE COPS', 2); }
    wanted.spawnT -= dt;
    const active = copCars.filter((c) => c.driver === 'cop' && c.ai && c.ai.mode === 'pursuit').length + Math.ceil(copPeds.length / 2);
    if (active < CARS_FOR[wanted.stars] && wanted.spawnT <= 0) {
      const swats = copCars.filter((c) => c.swat).length;
      spawnCopCar(true, wanted.stars >= 5 && swats < wanted.stars - 4 ? 'swat' : 'police'); wanted.spawnT = 4;
    }
    if (wanted.stars >= 4) { wanted.blockT -= dt; if (wanted.blockT <= 0) { wanted.blockT = 25; roadblock(); } }
  } else {
    // keep a few patrols cruising near the player
    const pat = copCars.filter((c) => c.driver === 'cop').length;
    wanted.spawnT -= dt;
    if (pat < PATROLS && wanted.spawnT <= 0) { spawnCopCar(false); wanted.spawnT = 6; }
  }

  for (const c of copCars) {
    if (c.driver !== 'cop' || !c.ai) continue;
    const d = Math.hypot(c.x - pp.x, c.z - pp.z);
    if (wanted.stars > 0) {
      if (c.ai.mode !== 'pursuit') setPursuit(c, true);
      c.siren = true;
      const speed = wanted.stars >= 4 ? 38 : wanted.stars >= 3 ? 33 : wanted.stars >= 2 ? 28 : 22;
      const sees = d < 40 && wanted.lostT < 1.5;
      const tx = sees ? pp.x + (G.playerCar ? pp.vx * 0.45 : 0) : wanted.lx, tz = sees ? pp.z + (G.playerCar ? pp.vz * 0.45 : 0) : wanted.lz;
      let sp = speed;
      if (!G.playerCar && d < 16) sp = Math.max(0, (d - 7) * 1.5);
      if (G.playerCar && wanted.stars <= 2 && d < 12) sp = Math.min(sp, 12);
      pursue(c, tx, tz, dt, { reckless: wanted.stars >= 3 && d < 60, speed: sp });
      if (!sees && Math.hypot(c.x - wanted.lx, c.z - wanted.lz) < 10) c.ai.direct = null;
      const slow = Math.abs(c.fwdSpeed) < 3;
      const pStopped = !G.playerCar || G.playerCar.speed < 2;
      if (slow && c.cops > 0 && d < 17 && pStopped && sees) deployOfficers(c);
    } else {
      if (c.ai.mode === 'pursuit') { setPursuit(c, false); c.ai.cruise = 11; }
      c.siren = false;
      if (d > 180) removeCar(c);
    }
  }
  // tidy up idle cop stuff far away when calm
  if (wanted.stars === 0) {
    for (const p of copPeds) if (Math.hypot(p.x - pp.x, p.z - pp.z) > 110) p.remove();
    for (const c of copCars) if (!c.driver && !copPeds.some((p) => p.copCar === c) && Math.hypot(c.x - pp.x, c.z - pp.z) > 120) removeCar(c);
  }

  updateHeli(dt, pp);
  // arrest meter
  let near = false;
  if (wanted.stars > 0 && wanted.stars <= 2) {
    const r = G.playerCar ? 3.4 : 1.7;
    const ok = !G.playerCar || G.playerCar.speed < 1.5;
    const ap = G.interior ? G.player : pp;
    if (ok) near = copPeds.some((p) => Math.hypot(p.x - ap.x, p.z - ap.z) < r);
  }
  G.arrest = near ? G.arrest + dt : Math.max(0, G.arrest - dt * 1.5);
  if (G.arrest > 1.8 && G.fn.busted) { G.arrest = 0; G.fn.busted(); }
}

// ---------- officer on foot ----------
const COP_GUN = { ...WEAPONS[1], dmg: 8, spread: 0.07 };
function coverSpot(p, tx, tz) {
  let best = null, bd = 14;
  for (const c of G.cars) {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d > bd || c.fire > 0) continue;
    const ex = c.x - tx, ez = c.z - tz, e = Math.hypot(ex, ez) || 1;
    if (e < 5) continue;
    const r = c.T.w / 2 + 1.0;
    best = { x: c.x + (ex / e) * r, z: c.z + (ez / e) * r, car: c }; bd = d;
  }
  return best;
}
// ---------- helicopter with searchlight (3+ stars) ----------
const H_Y = 16;
let heli = null, heliCool = 0;
function makeHeli(x, z) {
  const g = new THREE.Group();
  const body = toon('#1d2b4a'), white = toon('#f4f4f4'), dark = toon('#141418'), glass = toon('#8fd3ff');
  const box = (w, h, l, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  box(2.4, 1.9, 4.2, 0, 0, 0, body); box(2.42, 0.5, 4.22, 0, -0.35, 0, white);
  box(2.0, 1.2, 1.4, 0, 0.25, 1.9, glass);
  box(0.6, 0.6, 4.2, 0, 0.3, -3.8, body); box(0.15, 1.4, 0.9, 0, 0.9, -5.6, white);
  for (const sx of [-1, 1]) box(0.15, 0.15, 4.4, sx * 1.3, -1.3, 0, dark);
  box(0.3, 0.5, 0.3, 0, 1.15, 0, dark);
  const rotor = new THREE.Group(); rotor.position.set(0, 1.45, 0); g.add(rotor);
  for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(11, 0.08, 0.45), dark); b.rotation.y = r; b.castShadow = true; rotor.add(b); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 0.3), dark); tail.position.set(0.25, 0.9, -5.6); g.add(tail);
  // searchlight pool on the ground
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: S.glowTex(), color: '#fff6d8', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  spot.renderOrder = 5; scene.add(spot);
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), new THREE.MeshBasicMaterial({ color: '#ff2030' })); beacon.position.set(0, -0.9, -1.6); g.add(beacon);
  g.position.set(x, H_Y, z); scene.add(g);
  return { g, rotor, tail, spot, beacon, x, z, vx: 0, vz: 0, a: 0, hp: 260, sx: x, sz: z, fireT: 2, down: false, vy: 0, spin: 0 };
}
function removeHeli() { if (!heli) return; scene.remove(heli.g); scene.remove(heli.spot); heli = null; }
export function heliHit(x, z, dmg) {
  if (!heli || heli.down) return false;
  if (Math.hypot(x - heli.x, z - heli.z) > 2.6) return false;
  heli.hp -= dmg;
  for (let i = 0; i < 3; i++) particle(x, H_Y, z, (Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6, 0.2, 0.12, '#ffe08a', { g: 15 });
  if (heli.hp <= 0) { heli.down = true; heli.vy = 0; sfx('boom', heli.x, heli.z); flash(heli.x, H_Y, heli.z, 60, 50); G.fn.toast && G.fn.toast('CHOPPER DOWN', 1.6); addPoints(60); }
  return true;
}
G.heliHit = heliHit;
function updateHeli(dt, pp) {
  if (wanted.stars >= 3 && !heli && heliCool <= 0) {
    const a = Math.random() * Math.PI * 2;
    heli = makeHeli(pp.x + Math.cos(a) * 120, pp.z + Math.sin(a) * 120);
    G.fn.toast && G.fn.toast('POLICE CHOPPER', 1.6);
  }
  heliCool -= dt;
  if (!heli) return;
  const h = heli;
  h.rotor.rotation.y += dt * 38; h.tail.rotation.x += dt * 50;
  h.beacon.visible = Math.floor(G.time * 2) % 2 === 0;
  if (h.down) {
    // spiral down, then blow up
    h.spin += dt * 4; h.vy -= 14 * dt; h.g.position.y += h.vy * dt; h.g.rotation.y += h.spin * dt; h.g.rotation.z = 0.4;
    h.x += h.vx * dt; h.z += h.vz * dt; h.g.position.x = h.x; h.g.position.z = h.z;
    if (Math.random() < 0.6) particle(h.x, h.g.position.y, h.z, 0, 2, 0, 1.2, 0.9, '#3b3640', { s1: 2.4, drag: 1 });
    h.spot.material.opacity = 0;
    if (h.g.position.y < 1.2) {
      for (let i = 0; i < 40; i++) particle(h.x, 1.5, h.z, (Math.random() - 0.5) * 22, Math.random() * 14, (Math.random() - 0.5) * 22, 0.7, 0.5, '#ffb347', { g: 18, c1: '#552211' });
      sfx('boom', h.x, h.z); flash(h.x, 2, h.z, 80, 60); G.shake = Math.max(G.shake, 2);
      const blast = G.cars.find((c) => Math.hypot(c.x - h.x, c.z - h.z) < 4); if (blast) blast.damage(400);
      for (const p of G.peds) if (!p.dead && Math.hypot(p.x - h.x, p.z - h.z) < 6) p.hurt(200, h.x, h.z, 'player', 'blast');
      removeHeli(); heliCool = 45;
    }
    return;
  }
  if (wanted.stars < 3) {
    // fly off and despawn
    h.vx += (Math.sign(h.x - pp.x) * 24 - h.vx) * dt; h.vz += (Math.sign(h.z - pp.z) * 24 - h.vz) * dt;
    if (Math.hypot(h.x - pp.x, h.z - pp.z) > 170) { removeHeli(); return; }
  } else {
    // orbit loosely around the player's last known spot
    const tx = (wanted.lostT < 2 ? pp.x : wanted.lx) + Math.cos(G.time * 0.4) * 14, tz = (wanted.lostT < 2 ? pp.z : wanted.lz) + Math.sin(G.time * 0.4) * 10;
    const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz) || 1, sp = Math.min(30, d * 0.9);
    h.vx += ((dx / d) * sp - h.vx) * Math.min(1, dt * 0.9); h.vz += ((dz / d) * sp - h.vz) * Math.min(1, dt * 0.9);
  }
  h.x += h.vx * dt; h.z += h.vz * dt;
  const want = Math.atan2(h.vx, h.vz); let da = want - h.a; da = Math.atan2(Math.sin(da), Math.cos(da));
  if (Math.hypot(h.vx, h.vz) > 3) h.a += da * Math.min(1, dt * 2);
  h.g.position.set(h.x, H_Y + Math.sin(G.time * 1.3) * 0.4, h.z); h.g.rotation.y = h.a;
  h.g.rotation.x = clamp(Math.hypot(h.vx, h.vz) * 0.008, 0, 0.25);
  // searchlight sweeps toward the player
  const lx = pp.x - h.x, lz = pp.z - h.z, ld = Math.hypot(lx, lz);
  const reach = Math.min(ld, 22);
  const gx = h.x + (ld ? (lx / ld) * reach : 0), gz = h.z + (ld ? (lz / ld) * reach : 0);
  h.sx += (gx - h.sx) * Math.min(1, dt * 1.6); h.sz += (gz - h.sz) * Math.min(1, dt * 1.6);
  h.spot.position.set(h.sx, 0.35, h.sz);
  h.spot.material.opacity = 0.25 + G.night * 0.5;
  const lit = Math.hypot(pp.x - h.sx, pp.z - h.sz) < 6 && !G.interior;
  if (lit && wanted.stars > 0) { wanted.lostT = 0; wanted.lx = pp.x; wanted.lz = pp.z; wanted.searched = false; }
  // door gunner at 4+ stars
  h.fireT -= dt;
  if (wanted.stars >= 4 && lit && h.fireT <= 0 && G.state === 'play') {
    h.fireT = 0.18; h.burst = (h.burst || 0) + 1;
    if (h.burst > 6) { h.burst = 0; h.fireT = 1.8; }
    const tx = pp.x + (Math.random() - 0.5) * 3, tz = pp.z + (Math.random() - 0.5) * 3;
    tracer(h.x, H_Y - 1, h.z, tx, 0.8, tz); sfx('smg', h.x, h.z);
    if (Math.random() < (G.playerCar ? 0.5 : 0.3)) { if (G.playerCar) G.playerCar.damage(5); else G.player.hurt(7, h.x, h.z, 'cop', 'bullet', 'torso'); }
    else particle(tx, 0.3, tz, 0, 1.5, 0, 0.4, 0.25, '#b8ae98', { s1: 0.6, drag: 3 });
  }
}
// cops storm the building you're hiding in
export function spawnRaid(room, n) {
  for (let k = 0; k < n; k++) {
    const p = makeOfficer(room.exitW.x + (k - (n - 1) / 2) * 0.9, room.exitW.z - 0.4, null);
    p.raid = true; p.state = 'chase'; if (wanted.stars >= 4) p.gunType = 2;
  }
  G.fn.toast && G.fn.toast('COPS ARE COMING IN', 1.6);
}
export function resetPolice() { removeHeli(); heliCool = 0; }

export function copThink(p, dt) {
  const pp = p.raid ? G.player : anchorPos();
  const dx = pp.x - p.x, dz = pp.z - p.z, d = Math.hypot(dx, dz) || 1;
  const car = p.copCar && !p.copCar.wreck && G.cars.includes(p.copCar) ? p.copCar : null;
  const goTo = (tx, tz, sp) => { const ex = tx - p.x, ez = tz - p.z, e = Math.hypot(ex, ez) || 1; p.vx = (ex / e) * sp; p.vz = (ez / e) * sp; return e; };
  p.aiming = false;
  if (G.state !== 'play') { p.vx = p.vz = 0; return; }
  // get back in the cruiser: chase is over, or the suspect drove off
  const returning = wanted.stars === 0 || (G.playerCar && G.playerCar.speed > 6 && d > 22);
  if (returning) {
    p.state = 'chase';
    if (car && !car.driver && car.ai && car.ai.mode !== 'parked') {
      const e = goTo(car.x, car.z, wanted.stars ? 6.5 : 3);
      if (e < 2.8) { car.cops++; car.driver = 'cop'; car.sleep = false; p.remove(); }
      return;
    }
    if (wanted.stars === 0) { p.vx = p.vz = 0; p.faceYaw = p.yaw; return; }
  }
  const los = d < 40 && lineOfSight(p.x, p.z, pp.x, pp.z);
  p.aim = Math.atan2(dx, dz);
  if (wanted.stars <= 2) {
    // arrest: run up and grab. Draw a pistol if the suspect is armed
    const armed = !G.playerCar && G.weapon > 0;
    if (armed && d < 18 && los) {
      p.aiming = true; p.vx = p.vz = 0;
      p.fireT -= dt; if (p.fireT <= 0 && wanted.stars === 2) { shoot(p, p.aim, COP_GUN); p.fireT = 1 + Math.random(); }
      if (d > 6) goTo(pp.x, pp.z, 2.5);
      return;
    }
    if (d > 1.1) goTo(pp.x, pp.z, 5.6); else p.vx = p.vz = 0;
    return;
  }
  // armed response: take cover behind a car, pop out and shoot
  p.coverT = (p.coverT || 0) - dt;
  if (p.coverT <= 0) { p.cover = d < 32 ? coverSpot(p, pp.x, pp.z) : null; p.coverT = 1.2; }
  p.fireT -= dt;
  if (p.cover && d < 34) {
    const e = goTo(p.cover.x, p.cover.z, 6);
    if (e < 0.6) {
      p.vx = p.vz = 0; p.state = 'cover';
      // pop up and fire in bursts
      const up = Math.sin(G.time * 1.6 + p.phase) > -0.2;
      p.aiming = up && los;
      if (p.aiming && p.fireT <= 0) { shoot(p, p.aim + (Math.random() - 0.5) * 0.05, wanted.stars >= 4 ? { ...COP_GUN, dmg: 10 } : COP_GUN); p.fireT = 0.45 + Math.random() * 0.6; }
    } else { p.state = 'chase'; p.aiming = false; }
    return;
  }
  p.state = 'chase';
  p.aiming = los && d < 30;
  if (!los || d > 16) goTo(pp.x, pp.z, 5.8);
  else if (d < 7) { p.vx = -(dx / d) * 3; p.vz = -(dz / d) * 3; }
  else {
    // strafe around the suspect
    const s = Math.sin(p.phase) > 0 ? 1 : -1;
    p.vx = (dz / d) * 2.2 * s; p.vz = (-dx / d) * 2.2 * s;
  }
  if (p.aiming && p.fireT <= 0) { shoot(p, p.aim, COP_GUN); p.fireT = 0.6 + Math.random() * 0.7; }
}
void nearestNode;
