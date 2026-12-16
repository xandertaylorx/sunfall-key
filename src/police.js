// Police. Officers only know what somebody has seen: a crime has to be witnessed or
// phoned in, the search centres on where you were last spotted, and changing cars out of
// sight makes you harder to recognise. Once they have you they work as a team: one car
// on your tail, one going for your rear wheel, the rest cutting you off.
import { G, sfx, say, clamp, distToPlayer, anchorPos, THREE, scene, toon, tracer, flash, particle, wrapAngle, ring } from './engine.js';
import * as S from './sprites.js';
import { W, neighbor, lineOfSight, nearestNode, pointInBuilding, circleVsWorld } from './world.js';
import { Car, aiInit, placeOnEdge, removeCar, setPursuit, pursue, laneAt } from './vehicles.js';
import { Ped, WEAPONS, shoot } from './people.js';
import { copOutfit } from './chars.js';
import { bark, bubble } from './barks.js';
import { hitCraft } from './craft.js';

export const wanted = { points: 0, stars: 0, lostT: 0, blink: false, spawnT: 0, lx: 0, lz: 0, lvx: 0, lvz: 0, seen: false, blockT: 20, car: null, searchR: 30, suspect: 0, shotT: -99 };
const TH = [0, 12, 60, 150, 300, 550, 900];
const CARS_FOR = [0, 2, 3, 4, 5, 6, 7];
const PATROLS = 3;
const strips = G.strips = [], SPIKE_G = new THREE.BoxGeometry(0.9, 0.14, 0.3), SPIKE_M = toon('#8d95a0');
const WHY = ['', 'All units, disturbance reported', 'Suspect is dangerous, approach with care', 'Lethal force authorised', 'Roadblocks going up', 'Tactical team is rolling', 'Every unit on the island'];

function addPoints(pts, at) {
  if (G.state !== 'play' || pts <= 0) return;
  const prev = wanted.stars;
  wanted.points = Math.min(2000, wanted.points + pts);
  let s = 0; for (let i = 1; i < TH.length; i++) if (wanted.points >= TH[i]) s = i;
  wanted.stars = Math.max(prev, s); wanted.lostT = 0;
  const pp = at || anchorPos(); wanted.lx = pp.x; wanted.lz = pp.z; wanted.searched = false; wanted.searchR = at ? 34 : 24;
  if (!at) wanted.car = G.playerCar?.id ?? G.playerCraft?.type ?? null;
  if (G.interior) G.interior.raidT = Math.min(G.interior.raidT ?? 99, wanted.stars >= 3 ? 4 : 7);
  if (wanted.stars > prev) { sfx('star'); wanted.spawnT = Math.min(wanted.spawnT, 1); G.fn.toast && G.fn.toast(`${'★'.repeat(wanted.stars)}  ${WHY[wanted.stars]}`, 2.6); }
}

// officers have eyes in the front of their heads, and it is harder to see at night
function copSees(x, z, r = 42) {
  const alert = wanted.stars > 0 && wanted.lostT < 1.2;
  r *= 1 - G.night * 0.22 - G.rain * 0.12;
  // once they've lost you, a car they haven't seen you in buys you a lot
  const ride = G.playerCar?.id ?? G.playerCraft?.type;
  if (wanted.stars > 0 && !alert && ride !== undefined && wanted.car !== ride) r *= 0.3;
  const look = (o, a, half, close) => { const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz); return d < r && (alert || d < close || Math.abs(wrapAngle(Math.atan2(dx, dz) - a)) < half) && lineOfSight(o.x, o.z, x, z); };
  for (const c of G.cars) if (c.isCopUnit && !c.wreck && c.driver === 'cop' && look(c, c.a, 1.35, 9)) return true;
  for (const p of G.peds) if (p.isCop && !p.dead && !p.rag && look(p, p.yaw, 1.15, 5)) return true;
  return false;
}

// a crime happened at (x,z): cops nearby see it at once, otherwise someone has to call it in
export function crime(pts, x, z, vsCop = false) {
  if (G.state !== 'play' || pts <= 0) return;
  if (x === undefined) { const pp = G.interior ? G.player : anchorPos(); x = pp.x; z = pp.z; }
  const me = G.interior ? G.player : anchorPos();
  if (vsCop || copSees(x, z) || copSees(me.x, me.z)) { addPoints(pts); return; }
  // already calling?
  for (const p of G.peds) if (p.state === 'call' && !p.dead && p.report) { p.report += pts; return; }
  if (wanted.stars > 0 && wanted.lostT < 4) { addPoints(pts * 0.6); return; }
  let best = null, bd = 28;
  for (const p of G.peds) {
    if (p.isPlayer || p.isCop || p.dead || p.rag || p.inCar || p.inside || p.tough || p.state === 'handsup' || p.state === 'fight' || p.ally) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd && d > 4 && Math.hypot(p.x - me.x, p.z - me.z) > 8 && lineOfSight(p.x, p.z, x, z)) { bd = d; best = p; }
  }
  if (!best) return;
  best.state = 'call'; best.stateT = 3 + Math.random() * 1.8; best.report = pts; best.vx = best.vz = 0;
  best.faceYaw = Math.atan2(x - best.x, z - best.z); bubble(best, 'Police? Yes, hurry!', 'call', 3.4); say(best, 'talk');
  best.onCall = () => { if (!best.dead) { addPoints(best.report, { x, z }); G.fn.toast && G.fn.toast('A witness called the cops', 1.6); } best.report = 0; };
}
export function crimeAt(pts, x, z, why) { if (G.state !== 'play') return; addPoints(pts, { x, z }); if (why && G.fn.toast) G.fn.toast(why, 1.8); }
export function clearWanted() { Object.assign(wanted, { points: 0, stars: 0, lostT: 0, blink: false, blockT: 20, searched: false, car: null, suspect: 0 }); G.search = null; G.surrender = false; }

// ---------- spawning ----------
function edgeAround(pp, rmin, rmax) {
  const cands = [], sp = Math.hypot(pp.vx || 0, pp.vz || 0);
  for (const n of W.nodes) {
    const dx = n.x - pp.x, dz = n.z - pp.z, d = Math.hypot(dx, dz);
    if (d < rmin || d > rmax) continue;
    // units come from where you're heading more often than from where you've been
    const ahead = sp > 8 ? (dx * pp.vx + dz * pp.vz) / (d * sp) : 0; if (ahead < -0.2 && Math.random() < 0.75) continue;
    for (const k of ['E', 'W', 'N', 'S']) { const m = neighbor(n, k); if (m) cands.push([n, m]); }
  }
  return cands.length ? cands[(Math.random() * cands.length) | 0] : null;
}
function spawnCopCar(pursuit, type = 'police') {
  const e = edgeAround(anchorPos(), 70, 130); if (!e) return null;
  const [a, b] = e, p = laneAt(a, b, 12);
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
  p.copCar = car; p.gunType = 1; p.state = 'chase'; p.clip = 9; p.fireT = 0.5 + Math.random() * 0.7; p.warnT = 0; p.side = Math.random() < 0.5 ? -1 : 1;
  return p;
}
function deployOfficers(c) {
  const fx = Math.sin(c.a), fz = Math.cos(c.a);
  for (let k = 0; k < c.cops; k++) {
    const side = k % 2 ? 1 : -1, back = k >= 2 ? -2.2 : 0;
    const q = makeOfficer(c.x + fz * side * (c.T.w / 2 + 0.7) + fx * back, c.z - fx * side * (c.T.w / 2 + 0.7) + fz * back, c);
    q.side = side;
    if (c.swat) { q.gunType = k % 2 ? 4 : 2; q.swat = true; q.hp = q.maxHp = 150; q.clip = 24; q.o.hat.c.set('#101216'); q.o.shirt.set('#23272f'); q.o.pants.set('#16181d'); }
    if (k === 0) { bark(q, 'freeze', 1); sfx('shout', q.x, q.z); }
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
    for (let k = 0; k < 2; k++) { const p = makeOfficer(x - dx * 2.3 + dz * (k ? 1.2 : -1.2), z - dz * 2.3 + dx * (k ? 1.2 : -1.2), car); p.state = 'cover'; }
  }
  // a spike strip laid out in front of the cars
  const strip = new THREE.Group(), sx = bx + dx * 5, sz = bz + dz * 5;
  for (let k = -6; k <= 6; k++) { const b = new THREE.Mesh(SPIKE_G, SPIKE_M); b.position.set(-dz * k * 0.95, 0.1, dx * k * 0.95); b.rotation.y = 0.8; strip.add(b); }
  strip.position.set(sx, 0.02, sz); scene.add(strip); strips.push({ m: strip, x: sx, z: sz, dx, dz, t: 40 });
  G.fn.toast && G.fn.toast('ROADBLOCK AHEAD', 1.6);
}

// ---------- per-tick ----------
export function updatePolice(dt) {
  const pp = anchorPos(), pc = G.playerCar, me = G.interior ? G.player : pp;
  const ride = pc?.id ?? G.playerCraft?.type ?? null;
  const offGround = G.playerCraft && !G.playerCraft.landed;
  const copCars = G.cars.filter((c) => c.isCopUnit && !c.wreck);
  const copPeds = G.peds.filter((p) => p.isCop && !p.dead);
  G.sirens = copCars.filter((c) => c.siren && c.driver === 'cop');
  for (let i = strips.length - 1; i >= 0; i--) {
    const s = strips[i]; s.t -= dt;
    for (const c of G.cars) if (!c.sleep && c.speed > 3 && !c.T.police && Math.abs((c.x - s.x) * s.dx + (c.z - s.z) * s.dz) < 1.6 && Math.abs((c.x - s.x) * -s.dz + (c.z - s.z) * s.dx) < 6.4 && c.strip !== s) { c.strip = s; c.popTyre(); c.popTyre(); }
    if (s.t <= 0) { scene.remove(s.m); strips.splice(i, 1); }
  }

  if (wanted.stars > 0) {
    wanted.seen = copSees(me.x, me.z, G.interior ? 30 : 48);
    if (wanted.seen) {
      if (wanted.lostT > 3) { const q = copPeds.find((p) => Math.hypot(p.x - me.x, p.z - me.z) < 22); if (q) { bark(q, 'spotted', 1); sfx('shout', q.x, q.z); } }
      wanted.lostT = 0; wanted.lx = pp.x; wanted.lz = pp.z; wanted.lvx = pp.vx || 0; wanted.lvz = pp.vz || 0; wanted.searched = false; wanted.car = ride; wanted.searchR = 22;
    } else {
      // out of sight: the circle they search grows, and you're clear once you stay out of it
      wanted.searchR = Math.min(34 + wanted.stars * 11, wanted.searchR + dt * 4.5);
      const out = Math.hypot(pp.x - wanted.lx, pp.z - wanted.lz) > wanted.searchR, swapped = ride && wanted.car !== ride;
      wanted.lostT += dt * (out ? 1.5 : 0.55) * (swapped ? 1.5 : 1);
      wanted.lx += clamp(wanted.lvx, -9, 9) * dt * Math.exp(-wanted.lostT * 0.6); wanted.lz += clamp(wanted.lvz, -9, 9) * dt * Math.exp(-wanted.lostT * 0.6);
    }
    wanted.blink = wanted.lostT > 2.5;
    G.search = wanted.lostT > 1.2 ? { x: wanted.lx, z: wanted.lz, r: wanted.searchR } : null;
    if (wanted.lostT > 12 + wanted.stars * 4) { clearWanted(); G.fn.toast && G.fn.toast('You lost them', 2); sfx('check'); }
    wanted.spawnT -= dt;
    const active = copCars.filter((c) => c.driver === 'cop' && c.ai && c.ai.mode === 'pursuit').length + Math.ceil(copPeds.length / 2);
    if (active < CARS_FOR[wanted.stars] && wanted.spawnT <= 0) {
      const swats = copCars.filter((c) => c.swat).length;
      wanted.spawnT = spawnCopCar(true, wanted.stars >= 5 && swats < wanted.stars - 3 ? 'swat' : 'police') ? 5 - wanted.stars * 0.5 : 0.5;
    }
    if (wanted.stars >= 4 && wanted.lostT < 2) { wanted.blockT -= dt; if (wanted.blockT <= 0) { wanted.blockT = 24; roadblock(); } }
  } else {
    G.search = null;
    // keep a few patrols cruising near the player
    const pat = copCars.filter((c) => c.driver === 'cop').length;
    wanted.spawnT -= dt;
    if (pat < PATROLS && wanted.spawnT <= 0) { spawnCopCar(false); wanted.spawnT = 6; }
    // walking around with a gun out in front of a patrol: they warn you first
    const armed = !pc && !G.interior && G.player.aiming, w = armed && copCars.find((c) => c.driver === 'cop' && Math.hypot(c.x - pp.x, c.z - pp.z) < 20 && lineOfSight(c.x, c.z, pp.x, pp.z));
    if (w) { if (wanted.suspect === 0) { bubble(w, 'PUT THE GUN DOWN!', 'cop', 2.2); sfx('shout', w.x, w.z); } wanted.suspect += dt; if (wanted.suspect > 2.6) { wanted.suspect = 0; addPoints(16); } } else wanted.suspect = Math.max(0, wanted.suspect - dt * 0.5);
  }

  // ---- cars ----
  const chase = copCars.filter((c) => c.driver === 'cop' && c.ai).sort((a, b) => Math.hypot(a.x - pp.x, a.z - pp.z) - Math.hypot(b.x - pp.x, b.z - pp.z));
  const pv = pc ? pc.speed : 0, hx = pv > 2 ? pc.vx / pv : Math.sin(pp.a || 0), hz = pv > 2 ? pc.vz / pv : Math.cos(pp.a || 0);
  chase.forEach((c, i) => {
    const d = Math.hypot(c.x - pp.x, c.z - pp.z);
    if (wanted.stars > 0) {
      if (c.ai.mode !== 'pursuit') setPursuit(c, true);
      c.siren = true;
      const top = [0, 25, 32, 38, 42, 46, 46][wanted.stars], sees = wanted.lostT < 1.2;
      let tx, tz, sp = top;
      if (!sees) {
        // sweep the search area, each car taking its own slice of it
        if (!c.sweep || Math.hypot(c.x - c.sweep.x, c.z - c.sweep.z) < 12 || Math.hypot(c.sweep.x - wanted.lx, c.sweep.z - wanted.lz) > wanted.searchR + 15) {
          const a = c.id * 2.4 + G.time * 0.7, r = wanted.searchR * (0.2 + Math.random() * 0.75); c.sweep = c.ai.wasDirect ? { x: wanted.lx, z: wanted.lz } : { x: wanted.lx + Math.cos(a) * r, z: wanted.lz + Math.sin(a) * r }; c.ai.wasDirect = false;
        }
        tx = c.sweep.x; tz = c.sweep.z; sp = Math.min(top, wanted.lostT < 4 ? top : 17);
      } else {
        c.sweep = null; c.ai.wasDirect = true; tx = pp.x; tz = pp.z;
        if (pc && pv > 5) {
          const lead = clamp(d / Math.max(10, c.speed), 0, 1.4), side = c.id % 2 ? 1 : -1, rx = hz * side, rz = -hx * side;
          const f = (c.x - pp.x) * hx + (c.z - pp.z) * hz; // how far along your direction of travel the cruiser is
          if (wanted.stars === 1) { tx = pp.x - hx * 9; tz = pp.z - hz * 9; sp = Math.min(top, pv + clamp((d - 9) * 0.8, -6, 9)); }
          else if (i === 0 && d < 16 && f < 1.5) { // PIT: pull level with the back wheel, then turn in
            const turn = f > -4.4 && f < -0.4; tx = pp.x + pc.vx * 0.32 + rx * (turn ? -1.5 : 2.5) - hx * 1.4; tz = pp.z + pc.vz * 0.32 + rz * (turn ? -1.5 : 2.5) - hz * 1.4; sp = Math.min(top + 5, pv + 7);
          } else if (i === 1 && d < 26) { tx = pp.x + pc.vx * 0.5 + rx * 3 + hx * 6; tz = pp.z + pc.vz * 0.5 + rz * 3 + hz * 6; sp = top + 4; } // box in
          else if (i < 2 || d < 22) { tx = pp.x + pc.vx * lead * 0.6; tz = pp.z + pc.vz * lead * 0.6; }
          else { tx = pp.x + hx * Math.min(85, pv * 3); tz = pp.z + hz * Math.min(85, pv * 3); } // cut off
        } else sp = d < 30 ? (d < 17 ? 0 : 4 + (d - 17) * 1.4) : top;
        if (pc && pv <= 5 && wanted.stars <= 2) sp = Math.max(0, Math.min(sp, (d - 6) * 1.2));
      }
      pursue(c, tx, tz, dt, { reckless: wanted.stars >= 3 && d < 60, speed: sp });
      const stopped = !pc || pv < 2.2;
      // close enough, or hemmed in with the rest of the way quicker on foot
      if (c.cops > 0 && stopped && sees && Math.abs(c.fwdSpeed) < 4 && (d < 24 || (d < 48 && c.ai.jams >= 2))) deployOfficers(c);
      // hopelessly behind: hand over to a unit that's closer
      c.farT = d > 135 ? (c.farT || 0) + dt : 0; if (c.farT > 4) removeCar(c);
    } else {
      if (c.ai.mode === 'pursuit') { setPursuit(c, false); c.ai.cruise = 11; c.sweep = null; }
      c.siren = false;
      if (d > 180) removeCar(c);
    }
  });
  // tidy up idle cop stuff far away when calm
  for (const p of copPeds) { const d = Math.hypot(p.x - pp.x, p.z - pp.z); if (!p.raid && d > (wanted.stars ? 120 : 75)) p.remove(); }
  if (wanted.stars === 0) for (const c of copCars) if (!c.driver && !copPeds.some((p) => p.copCar === c) && Math.hypot(c.x - pp.x, c.z - pp.z) > 90) removeCar(c);

  updateHeli(dt, pp);
  // ---- arrest ----
  let near = false; const helpless = G.surrender || G.player.rag;
  if (!offGround && wanted.stars > 0 && (wanted.stars <= 2 || helpless)) {
    const r = pc ? 3.4 : 2.0, ok = !pc || pv < 1.5;
    if (ok) near = copPeds.some((p) => !p.rag && Math.hypot(p.x - me.x, p.z - me.z) < r);
    // they don't arrest you through the window: you get dragged out
    if (near && pc) { wanted.pull = (wanted.pull || 0) + dt; if (wanted.pull > 0.9) { wanted.pull = 0; G.fn.exitCar(true); G.player.goDown(Math.cos(pc.a) * 2, -Math.sin(pc.a) * 2, 1.2); sfx('door', pc.x, pc.z); near = false; } } else wanted.pull = 0;
  }
  G.arrest = near && !pc ? G.arrest + dt * (helpless ? 1.5 : 1) : Math.max(0, G.arrest - dt * 1.5);
  if (G.arrest > 1.8 && G.fn.busted) { G.arrest = 0; G.fn.busted(); }
}

// ---------- officer on foot ----------
const COP_GUN = { ...WEAPONS[1], dmg: 7, spread: 0.05 }, SWAT_SMG = { ...WEAPONS[2], dmg: 5, spread: 0.06 }, SWAT_RIFLE = { ...WEAPONS[4], dmg: 9, spread: 0.035 };
function coverSpot(p, tx, tz) {
  let best = null, bs = 1e9;
  for (const c of G.cars) {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d > 16 || c.fire > 0 || c.speed > 2 || c === G.playerCar) continue;
    const ex = c.x - tx, ez = c.z - tz, e = Math.hypot(ex, ez) || 1;
    if (e < 6 || e > 30) continue;
    const r = c.T.w / 2 + 1.0, x = c.x + (ex / e) * r, z = c.z + (ez / e) * r;
    // don't all pile up behind the same bumper, and prefer spots on your own flank
    let sc = d + Math.abs(e - 14) * 0.4; for (const q of G.peds) if (q !== p && q.isCop && !q.dead && q.cover && q.cover.car === c) sc += 7;
    if (pointInBuilding(x, z)) continue; if (sc < bs) { bs = sc; best = { x, z, car: c }; }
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
function removeHeli() { if (!heli) return; scene.remove(heli.g); scene.remove(heli.spot); heli = null; G.heliPos = null; }
export function heliHit(x, z, dmg) {
  if (!heli || heli.down) return false;
  if (Math.hypot(x - heli.x, z - heli.z) > 2.6) return false;
  heli.hp -= dmg;
  for (let i = 0; i < 3; i++) particle(x, H_Y, z, (Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6, 0.2, 0.12, '#ffe08a', { g: 15 });
  if (heli.hp <= 0) { heli.down = true; heli.vy = 0; sfx('boom', heli.x, heli.z); flash(heli.x, H_Y, heli.z, 60, 50); G.fn.toast && G.fn.toast('CHOPPER DOWN', 1.6); addPoints(60); ring(heli.x, H_Y, heli.z, 8); }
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
  G.heliPos = h;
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
    tracer(h.x, H_Y - 1, h.z, tx, G.playerCraft ? G.playerCraft.y + 0.8 : 0.8, tz); sfx('rifle', h.x, h.z, 0.7);
    if (Math.random() < (G.player.inCar ? 0.5 : 0.3)) {
      if (G.playerCar) G.playerCar.damage(5);
      else if (G.playerCraft) hitCraft(5);
      else G.player.hurt(6, h.x, h.z, 'cop', 'bullet', 'torso');
    }
    else particle(tx, 0.3, tz, 0, 1.5, 0, 0.4, 0.25, '#b8ae98', { s1: 0.6, drag: 3 });
  }
}
// cops storm the building you're hiding in
export function spawnRaid(room, n) {
  for (let k = 0; k < n; k++) {
    const p = makeOfficer(room.exitW.x + (k - (n - 1) / 2) * 0.9, room.exitW.z - 0.4, null);
    p.raid = true; p.state = 'chase'; if (wanted.stars >= 4) p.gunType = 2; if (!k) bark(p, 'freeze', 1);
  }
  G.fn.toast && G.fn.toast('COPS ARE COMING IN', 1.6);
}
export function resetPolice() { removeHeli(); heliCool = 0; for (const s of strips) scene.remove(s.m); strips.length = 0; }

// another officer standing in the line of fire?
function friendly(p, a, d) { const sx = Math.sin(a), sz = Math.cos(a); for (const q of G.peds) { if (q === p || !q.isCop || q.dead) continue; const dx = q.x - p.x, dz = q.z - p.z, f = dx * sx + dz * sz; if (f > 0.5 && f < d && Math.abs(dx * sz - dz * sx) < 0.8) return true; } return false; }
function fireAt(p, dt, d, los) {
  p.fireT -= dt;
  if (!los || p.fireT > 0) return;
  const pl = G.player, mv = G.playerCar ? Math.min(1, G.playerCar.speed / 25) : Math.min(1, Math.hypot(pl.vx, pl.vz) / 11);
  if (friendly(p, p.aim, d)) { p.side *= -1; p.fireT = 0.4; return; }
  if (p.clip <= 0) { p.clip = p.swat ? 24 : 9; p.fireT = 1.7; p.reloadT = 1.7; sfx('reload', p.x, p.z); return; }
  const g = p.gunType === 4 ? SWAT_RIFLE : p.gunType === 2 ? SWAT_SMG : COP_GUN;
  const hit = shoot(p, p.aim + (Math.random() - 0.5) * (0.05 + mv * 0.16), g); p.clip--;
  if (!hit && G.playerCraft && G.playerCraft.y < 2.5 && d < 28 && Math.random() < 0.55) hitCraft(g.dmg * 0.35);
  p.burst = (p.burst || (p.swat ? 5 : 2 + ((Math.random() * 2) | 0))) - 1;
  p.fireT = p.burst > 0 ? (p.swat ? 0.11 : 0.24) : 0.8 + Math.random() * 1.1 - wanted.stars * 0.07;
  if (p.burst <= 0) { p.burst = 0; if (Math.random() < 0.15) bark(p, 'shots'); }
}
export function copThink(p, dt) {
  const pp = p.raid ? G.player : anchorPos(), pl = G.player;
  const car = p.copCar && !p.copCar.wreck && G.cars.includes(p.copCar) ? p.copCar : null;
  const goTo = (tx, tz, sp) => {
    const ex = tx - p.x, ez = tz - p.z, e = Math.hypot(ex, ez) || 1; let dx = ex / e, dz = ez / e;
    // feel for walls and slide round them instead of running on the spot
    if (pointInBuilding(p.x + dx * 1.3, p.z + dz * 1.3)) { const a = Math.atan2(dx, dz); for (const o of [0.7, -0.7, 1.3, -1.3, 2]) { const q = a + o * p.side; if (!pointInBuilding(p.x + Math.sin(q) * 1.5, p.z + Math.cos(q) * 1.5)) { dx = Math.sin(q); dz = Math.cos(q); break; } } }
    const k = Math.min(1, dt * 9); p.vx += (dx * sp - p.vx) * k; p.vz += (dz * sp - p.vz) * k; return e;
  };
  const stop = () => { p.vx *= 1 - Math.min(1, dt * 12); p.vz *= 1 - Math.min(1, dt * 12); };
  p.aiming = false; if (p.reloadT > 0) p.reloadT -= dt; if (p.tazeT > 0) p.tazeT -= dt;
  if (G.state !== 'play') { stop(); return; }
  const gone = wanted.stars === 0 || (G.playerCar && G.playerCar.speed > 6 && Math.hypot(pp.x - p.x, pp.z - p.z) > 20) || wanted.lostT > 9;
  // get back in the cruiser: chase is over, or the suspect drove off
  if (gone && !p.raid) {
    p.state = 'chase'; p.cover = null;
    if (car && !car.driver && car.ai && car.ai.mode !== 'parked') { if (goTo(car.x, car.z, wanted.stars ? 7 : 2.6) < 2.8) { car.cops++; car.driver = 'cop'; car.sleep = false; p.remove(); } return; }
    if (wanted.stars === 0) { stop(); p.faceYaw = p.yaw; return; }
  }
  // lost them: fan out and look
  if (wanted.lostT > 1.6 && !p.raid) {
    p.state = 'chase'; if (!p.hunt || Math.hypot(p.hunt.x - p.x, p.hunt.z - p.z) < 2 || (p.huntT -= dt) < 0) { const a = Math.random() * 6.28, r = Math.random() * Math.min(26, wanted.searchR); p.hunt = { x: wanted.lx + Math.cos(a) * r, z: wanted.lz + Math.sin(a) * r }; p.huntT = 5; bark(p, 'lost', 0.3); }
    goTo(p.hunt.x, p.hunt.z, 4.2); return;
  }
  p.hunt = null;
  const dx = pp.x - p.x, dz = pp.z - p.z, d = Math.hypot(dx, dz) || 1, los = d < 42 && lineOfSight(p.x, p.z, pp.x, pp.z);
  p.aim = Math.atan2(dx, dz);
  if (G.surrender) { p.aiming = d > 2.4; if (d > 1.4) goTo(pp.x, pp.z, d < 5 ? 2.2 : 5); else stop(); return; }
  if (wanted.stars <= 2) {
    const armed = !G.playerCar && pl.aiming, shots = G.time - wanted.shotT < 6;
    if (armed && d < 22 && los && !pl.rag) {
      // gun out: hold at gunpoint, shout, and fire if it isn't put away
      p.aiming = true; p.warnT += dt; if (p.warnT < dt * 1.5) { bark(p, 'freeze', 1); sfx('shout', p.x, p.z); }
      if (d > 13) goTo(pp.x, pp.z, 3.5); else if (d < 6) goTo(p.x - dx, p.z - dz, 2.6); else stop();
      if (shots || p.warnT > 2.6) fireAt(p, dt, d, los); return;
    }
    p.warnT = Math.max(0, p.warnT - dt * 0.5);
    // unarmed runner: taser from a few metres, then cuffs
    if (!pl.inCar && d < 7.5 && d > 2 && los && !(p.tazeT > 0) && !pl.rag && !G.interior && !pl.swim) {
      p.aiming = true; p.tazeW = (p.tazeW || 0) + dt; if (p.tazeW > 0.45) {
        p.tazeW = 0; p.tazeT = 7; sfx('taser', p.x, p.z); tracer(p.x, p.y + 1.5, p.z, pl.x, pl.y + 1.3, pl.z, '#9fe8ff');
        if (Math.random() < 0.72 - Math.min(0.35, Math.hypot(pl.vx, pl.vz) * 0.03)) { pl.goDown(pl.vx * 0.4, pl.vz * 0.4, 1.9); pl.bled = false; if (pl.rag) pl.rag.twitch = 1.4; for (let i = 0; i < 10; i++) particle(pl.x, pl.y + 1, pl.z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 0.3, 0.09, '#bdf3ff'); }
      }
    } else p.tazeW = 0;
    if (d > 1.1) goTo(pp.x + (pl.vx || 0) * 0.25, pp.z + (pl.vz || 0) * 0.25, 7.2); else stop();
    if (Math.random() < dt * 0.35) bark(p, 'freeze');
    return;
  }
  // ---- lethal: work in pairs. One pins you from cover while the other closes on the flank ----
  p.coverT = (p.coverT || 0) - dt;
  if (p.coverT <= 0) { p.cover = d < 34 && !p.raid ? coverSpot(p, pp.x, pp.z) : null; p.coverT = 1.5 + Math.random(); p.push = p.swat || Math.random() < 0.3 || G.reloadT > 0; if (p.push && Math.random() < 0.3) bark(p, 'shots'); }
  const hurt = p.hp < p.maxHp * 0.4;
  if (p.cover && (!p.push || hurt)) {
    if (goTo(p.cover.x, p.cover.z, 6.6) < 0.7) {
      p.vx = p.vz = 0; p.state = 'cover';
      p.aiming = los && !(p.reloadT > 0) && Math.sin(G.time * 1.7 + (p.ph0 ??= Math.random() * 6)) > -0.25; if (p.aiming) fireAt(p, dt, d, los);
    } else p.state = 'chase';
    return;
  }
  p.state = 'chase'; p.aiming = los && d < 34 && !(p.reloadT > 0);
  const want = p.swat ? 8 : 12;
  if (!los || d > want + 6) { const a = Math.atan2(-dx, -dz) + p.side * 0.75 * clamp((d - 6) / 20, 0, 1); goTo(pp.x + Math.sin(a) * want * 0.8, pp.z + Math.cos(a) * want * 0.8, 6.4); }
  else if (d < want - 4) goTo(p.x - dx, p.z - dz, 3.6);
  else goTo(p.x + (dz / d) * p.side * 4, p.z - (dx / d) * p.side * 4, p.aiming ? 2.6 : 5);
  if (p.aiming) fireAt(p, dt, d, los);
}
void nearestNode; void distToPlayer; void circleVsWorld;
