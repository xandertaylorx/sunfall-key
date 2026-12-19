import { G, CAM_OFF, sfx, flash, particle, kick, shake, tracer, decal } from './engine.js';
import { nearAABBs, groundY, smashProp } from './world.js';
import { CS } from './chars.js';
import { hitCraft } from './craft.js';
import { rayBox, rayCircle, rayCar, carImpact, damageScale, shotOffset } from './ballistics.js';

const rounds = [];
const projection = CAM_OFF.z / CAM_OFF.y;
export const muzzleHeight = 1.25 * CS;

export function wallAlong(x, z, dx, dz, y, slope, length) {
  let wall = null, distance = length;
  // On a descending path the ray may cross the top after entering the footprint.
  const half = length * 0.5;
  for (const b of nearAABBs(x + dx * half, z + dz * half, half + 0.01)) {
    const t = entry(y, slope, b.h);
    if (t > distance) continue;
    const contact = t + rayBox(x + dx * t, z + dz * t, dx, dz, b.minX, b.maxX, b.minZ, b.maxZ);
    if (contact <= distance && y + slope * contact <= b.h + 1e-6) { distance = contact; wall = b; }
  }
  return wall && { object: wall, kind: 'wall', distance };
}

function entry(y, slope, top) {
  if (y <= top) return 0;
  return slope < 0 ? (top - y) / slope : Infinity;
}

// Share the vertical interval between sighting and live shots. A round
// can meet the underside of a car in flight, or pass cleanly underneath.
function carContact(c, x, y, z, dx, dz, slope, length) {
  const base = c.y + c.hop, bottom = base - 0.1, top = base + 2.4;
  const t = y < bottom ? entry(-y, -slope, -bottom) : entry(y, slope, top);
  if (t > length) return Infinity;
  const hit = t + rayCar(x + t * dx, z + t * dz, dx, dz, c);
  if (hit > length) return Infinity;
  const height = y + slope * hit;
  return height >= bottom - 1e-6 && height <= top + 1e-6 ? hit : Infinity;
}

// Resolve the cursor on the projected body, including the camera tilt. An
// intentional lead into empty space must stay there, even near a crowd.
export function sight(p, cursor, w) {
  const y = p.y + muzzleHeight;
  let best = null, score = Infinity;
  for (const q of G.peds) {
    if (q === p || q.dead || q.inCar || q.inside || q.ally || Math.abs(q.x - cursor.x) > 0.55) continue;
    const h = q.o.H * CS, base = q.y + (q.pose.bob - q.pose.crouch) * CS;
    const height = (y + (q.z - cursor.z) / projection - base) / h;
    if (q.rag ? Math.abs(cursor.z - q.z - (y - q.rag.cy) * projection) > 0.7 : height < -0.1 || height > 2.05) continue;
    const x = q.x - p.x, z = q.z - p.z, d = Math.hypot(x, z);
    const sc = Math.abs(q.x - cursor.x) + (q.rag ? 0.4 : Math.abs(height - 1.25) * 0.18);
    if (d < 0.2 || d > w.range || sc >= score) continue;
    const head = !q.rag && height >= 1.5 && Math.abs(q.x - cursor.x) < 0.29;
    const zone = head ? 'head' : !q.rag && height < 0.76 ? 'leg' : 'torso';
    const targetY = q.rag ? q.rag.cy : base + h * (head ? 1.66 : zone === 'leg' ? 0.52 : 1.2);
    const slope = (targetY - y) / d;
    if (wallAlong(p.x, p.z, x / d, z / d, y, slope, d)) continue;
    if (G.cars.some(c => c !== p.inCar && Math.abs(c.x - p.x) < d + 4 &&
      Math.abs(c.z - p.z) < d + 4 && carContact(c, p.x, y, p.z, x / d, z / d, slope, d) < d)) continue;
    score = sc;
    best = { target: q, angle: Math.atan2(x, z), zone, slope };
  }
  // Project visible tyres back down from the aiming plane to axle height.
  if (!best) for (const car of G.cars) {
    if (car === p.inCar || car.wreck || Math.abs(car.x - cursor.x) > 4 || Math.abs(car.z - cursor.z) > 5) continue;
    const wheelY = car.y + car.hop + 0.35, z = cursor.z - (y - wheelY) * projection;
    if (!carImpact(car, cursor.x, z).wheel) continue;
    const dx = cursor.x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.5 || d > w.range) continue;
    const t = rayCar(p.x, p.z, dx / d, dz / d, car);
    if (!Number.isFinite(t) || t < d - 0.5 || wallAlong(p.x, p.z, dx / d, dz / d, y, (wheelY - y) / d, d)) continue;
    best = { target: car, angle: Math.atan2(dx, dz), slope: (wheelY - y) / d };
    break;
  }
  const heli = G.heliPos;
  if (!best && heli && !heli.down && Math.hypot(cursor.x - heli.x, cursor.z - heli.z + (heli.g.position.y - y) * projection) < 2.6) {
    const x = heli.x - p.x, z = heli.z - p.z, d = Math.hypot(x, z);
    const rise = heli.g.position.y - y;
    if (d > 0.1 && Math.hypot(d, rise) < w.range && !wallAlong(p.x, p.z, x / d, z / d, y, rise / d, d)) {
      best = { target: heli, angle: Math.atan2(x, z), slope: rise / d };
    }
  }
  return best;
}

export function fireRounds(sh, angle, w, aim) {
  const x = sh.x, z = sh.z, y = sh.y + muzzleHeight, sx = Math.sin(angle), sz = Math.cos(angle);
  const big = w.type === 3 || w.type === 4;
  const muzzle = Math.min(big ? 1.7 : 1.15, wallAlong(x, z, sx, sz, y, 0, 1.7)?.distance ?? Infinity);
  const mx = x + sx * muzzle, mz = z + sz * muzzle;
  sfx(w.snd, x, z);
  if (w.type === 3) setTimeout(() => sfx('pump', x, z), 330);
  flash(mx, y, mz, big ? 46 : 26, 16);
  particle(mx, y, mz, sx * 3, 0, sz * 3, 0.05, big ? 0.85 : 0.6, '#fffdf0');
  for (let i = 0; i < (big ? 6 : 4); i++) {
    const a = angle + (Math.random() - 0.5) * 0.7, v = 9 + Math.random() * 16;
    particle(mx, y, mz, Math.sin(a) * v, (Math.random() - 0.3) * 4, Math.cos(a) * v, 0.05 + Math.random() * 0.05, 0.26, '#ffd36b', { c1: '#ff7a1a', drag: 8 });
  }
  particle(mx, y, mz, sx * 3, 0.8, sz * 3, 0.56, 0.22, '#d8d4cc', { s1: 0.8, drag: 3.5, c1: '#8d8a88' });
  particle(x - sz * 0.3, y, z + sx * 0.3, -sz * 4, 4 + Math.random() * 2, sx * 4, 2.5, 0.11, w.type === 3 ? '#c62828' : '#e0b040', { g: 22, bounce: 0.45 });
  if (Math.random() < 0.6) setTimeout(() => sfx('shell', x, z), 420);

  sh.recoil = big ? 0.8 : 0.5;
  if (sh.isPlayer) {
    const force = w.punch * (1 - G.focus * 0.32);
    kick(-sx, -sz, force);
    shake(force * 0.48);
    G.bloom = Math.min(w.maxBloom, G.bloom + w.bloom);
    if (!sh.inCar) { sh.vx -= sx * force * 2.2; sh.vz -= sz * force * 2.2; }
  }
  const shot = { sh, w, aim, x, z, y, muzzle, car: sh.inCar || sh.cover?.car, player: sh.isPlayer };
  for (let i = 0; i < w.pellets; i++) {
    const a = angle + shotOffset(i, w.pellets, w.spread);
    rounds.push({ shot, dx: Math.sin(a), dz: Math.cos(a), slope: aim?.slope || 0, travel: 0, energy: 1 });
  }
}

// The helicopter aims at a point on the street. The player can move clear
// during flight and the round can strike a roof on the way down.
const doorGun = { type: 4, dmg: 6, kick: 3, speed: 190, range: 80, pellets: 1 };
export function fireFromAir(heli, targetX, targetY, targetZ) {
  const x = heli.x, z = heli.z, y = heli.g.position.y - 1;
  const a = Math.atan2(targetX - x, targetZ - z), d = Math.max(0.1, Math.hypot(targetX - x, targetZ - z));
  const shot = { sh: { isCop: true }, w: doorGun, x, z, y, muzzle: 0, player: false };
  rounds.push({ shot, dx: Math.sin(a), dz: Math.cos(a), slope: (targetY - y) / d, travel: 0, energy: 1 });
  sfx('rifle', x, z, 0.7);
}

// Sweep the entire distance travelled this tick, always resolving the nearest
// contact, including the space between the shooter's centre and the barrel.
function trace(b, x, y, z, length) {
  const { dx, dz, slope, shot } = b;
  let hit = wallAlong(x, z, dx, dz, y, slope, length);
  if (slope < 0) {
    const t = entry(y, slope, groundY(x + length * dx, z + length * dz));
    if (t <= length && t < (hit?.distance ?? Infinity)) hit = { kind: 'ground', distance: t };
  }
  function consider(kind, object, distance, top) {
    if (distance <= length && distance < (hit?.distance ?? Infinity) && y + distance * slope <= top + 1e-6) {
      hit = { kind, object, distance };
    }
  }
  for (const c of G.cars) {
    if (c === shot.car || Math.abs(c.x - x) > length + 4 || Math.abs(c.z - z) > length + 4) continue;
    consider('car', c, carContact(c, x, y, z, dx, dz, slope, length), c.y + c.hop + 2.4);
  }
  for (const p of G.peds) {
    if (p === shot.sh || p === b.pierced || p.inCar || p.inside || p.dead || p.evading) continue;
    if (Math.abs(p.x - x) > length + 2 || Math.abs(p.z - z) > length + 2) continue;
    const top = p.rag ? p.rag.cy + 0.65 : p.y + 2.6, start = entry(y, slope, top);
    if (start > length) continue;
    const t = start + rayCircle(x + start * dx, z + start * dz, dx, dz, p.x, p.z, p.rag ? 0.74 : 0.51);
    consider('ped', p, t, top);
    if (p.isPlayer && !b.whizzed && t === Infinity) {
      const pass = (p.x - x) * dx + (p.z - z) * dz;
      if (pass > 0 && pass <= Math.min(length, hit?.distance ?? length) && Math.abs((p.x - x) * dz - (p.z - z) * dx) < 1.65) {
        sfx('whiz', x + dx * pass, z + dz * pass);
        b.whizzed = true;
      }
    }
  }
  const craft = G.playerCraft;
  if (!shot.player && craft && (craft.y < 2.5 || shot.w === doorGun)) {
    const top = craft.y + 2.5, start = entry(y, slope, top);
    if (start <= length) {
      const t = start + rayCircle(x + start * dx, z + start * dz, dx, dz, craft.x, craft.z, 1.9);
      if (y + slope * t >= craft.y - 0.5) consider('craft', craft, t, top);
    }
  }
  const heli = G.heliPos;
  if (heli && !heli.down && shot.aim?.target === heli) {
    const start = Math.max(0, (heli.g.position.y - 1.4 - y) / slope);
    if (start <= length) {
      const t = start + rayCircle(x + start * dx, z + start * dz, dx, dz, heli.x, heli.z, 2.55);
      consider('heli', heli, t, heli.g.position.y + 1.4);
    }
  }
  return hit;
}

function mark(data) {
  if (G.hitMark?.t > 0 && (G.hitMark.kill || (data.car && !G.hitMark.car))) return;
  G.hitMark = { t: data.kill ? 0.3 : 0.18, ...data };
}

function hitPerson(b, p, damage) {
  const { shot, dx, dz } = b, { player, sh, w, aim } = shot;
  if (sh.isCop && p.isCop) return;
  const side = (p.x - shot.x) * dz - (p.z - shot.z) * dx;
  const limb = side < 0 ? 'L' : 'R';
  let zone = 'torso', scale = 1;
  if (!p.rag) {
    if (aim?.target === p && aim.zone === 'head' && Math.abs(side) < 0.25) { zone = 'head'; scale = 3; }
    else if (aim?.target === p && aim.zone === 'leg') { zone = 'leg' + limb; scale = 0.75; }
    else if (Math.abs(side) > 0.36) { zone = 'arm' + limb; scale = 0.72; }
  }
  const standing = !p.rag;
  p.hurt(damage * scale, shot.x, shot.z, player ? 'player' : sh.isCop ? 'cop' : null, 'bullet', zone, [dx, dz]);
  if (player) {
    mark({ kill: p.dead, head: zone === 'head' });
    if (!p.dead) sfx('confirm', undefined, undefined, 1, zone === 'head' ? 1.4 : 1);
  }
  if (p.rag) {
    const impulse = w.kick * (w.pellets > 1 ? 0.13 : 0.42) * b.energy;
    p.rag.vx += dx * impulse; p.rag.vz += dz * impulse;
    if (w.type === 3 && standing && b.travel < 9) {
      const f = 1 - b.travel / 12;
      p.launch(dx * 12 * f, 4.5 * f + 1, dz * 12 * f, side * 6);
    }
  }
  if (player && w.type === 4 && !b.pierced) { b.pierced = p; b.energy = 0.5; return true; }
}

function impact(b, hit, x, y, z) {
  const { shot, dx, dz } = b, { player, w } = shot, o = hit.object;
  const damage = w.dmg * b.energy * damageScale(w, b.travel);
  if (hit.kind === 'ground') {
    decal(x, z, 0.14, '#2a2830');
    particle(x, y, z, 0, 1.5, 0, 0.4, 0.25, '#b8ae98', { s1: 0.6, drag: 3 });
    return;
  }
  if (hit.kind === 'ped') return hitPerson(b, o, damage);
  if (hit.kind === 'craft') { hitCraft(w === doorGun ? 5 : damage * 0.35); return; }
  if (hit.kind === 'heli') {
    if (G.heliHit(x, z, damage * 0.5)) mark({ car: true });
    return;
  }
  const metal = hit.kind === 'car';
  if (metal) {
    if (player) { o.lastHitBy = 'player'; mark({ car: true }); }
    o.damage(w === doorGun ? 5 : damage * 0.34);
    const impulse = 0.014 * w.kick * b.energy / o.T.mass;
    o.vx += dx * impulse; o.vz += dz * impulse;
    o.av += ((z - o.z) * dx - (x - o.x) * dz) * impulse * 0.32;
    const { wheel, glass } = carImpact(o, x, z);
    if (wheel && player) {
      if (!(o.shotTyres & wheel)) { o.shotTyres |= wheel; o.popTyre(); }
    } else if (glass && !o.glassOut) { o.glassOut = true; o.breakGlass(); }
    if (o.driver === 'ai') {
      if (o.ai) o.ai.panic = 8;
      if (player && glass && !wheel) G.fn.carShot?.(o, damage);
    }
    if (player && o.driver) G.fn.crime?.(o.T.police ? 6 : 2, o.x, o.z, o.T.police);
    sfx(wheel ? 'impact' : 'clang', x, z, 0.9);
  } else {
    if (o.breakable && player) smashProp(o, dx * 5, dz * 5);
    else sfx('impact', x, z, 0.9);
    particle(x - dx * 0.15, y, z - dz * 0.15, -dx, 0.5, -dz, 0.6, 0.25, '#c9c2b2', { s1: 0.9, drag: 2.5 });
  }
  for (let i = 0; i < 5; i++) particle(x - dx * 0.1, y, z - dz * 0.1, -dx * 4 + (Math.random() - 0.5) * 8, Math.random() * 5, -dz * 4 + (Math.random() - 0.5) * 8, 0.25, 0.11, metal ? '#ffe08a' : '#d8cfb8', { g: 15 });
}

export function updateRounds(dt) {
  for (let i = rounds.length - 1; i >= 0; i--) {
    const b = rounds[i], { shot, dx, dz, slope } = b, { w, player } = shot;
    const horizontal = 1 / Math.hypot(1, slope), range = w.range * horizontal;
    const speed = w.speed * (player ? 1 : 0.65) * horizontal;
    let remaining = Math.min(range - b.travel, dt * speed), stopped = false;
    const start = Math.max(shot.muzzle, b.travel - speed * 0.012);
    while (remaining > 0) {
      const hit = trace(b, shot.x + dx * b.travel, shot.y + slope * b.travel, shot.z + dz * b.travel, remaining);
      const step = hit?.distance ?? remaining;
      b.travel += step;
      remaining -= step;
      const x = shot.x + dx * b.travel, z = shot.z + dz * b.travel, y = shot.y + slope * b.travel;
      if (hit) {
        if (impact(b, hit, x, y, z)) continue;
        stopped = true;
      }
      break;
    }
    if (b.travel > start) {
      tracer(shot.x + dx * start, shot.y + slope * start, shot.z + dz * start,
        shot.x + dx * b.travel, shot.y + slope * b.travel, shot.z + dz * b.travel,
        player ? w.type === 4 ? '#c3f5ff' : '#ffdf83' : '#ff7755', true);
    }
    if (stopped || b.travel >= range - 1e-6) rounds.splice(i, 1);
  }
}
