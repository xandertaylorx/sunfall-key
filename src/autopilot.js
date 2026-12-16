// The car's own computer. Two jobs:
//   pilot - drives to a point. It finds the quickest route by time (not distance), then many
//           times a second imagines dozens of lines and speeds a couple of seconds ahead,
//           throws out the ones that hit something and takes the best of the rest.
//           Calm mode keeps to the rules; getaway mode uses the whole road.
//   park  - searches for a real manoeuvre into a bay (forwards, backwards, shuffles and all)
//           and drives it briskly.
import { G, clamp, wrapAngle } from './engine.js';
import { W, neighbor, nearAABBs, surfaceAt, groundY, lightState } from './world.js';
import { Car, forecastTraffic, roadAt } from './vehicles.js';
import { clearGround, findGetawayRoute, terrainSpeeds } from './getaway.js';

const H = W.RW / 2, DIR = ['E', 'W', 'N', 'S'];
const edgeKey = (a, b) => (a.id < b.id ? a.id * 1000 + b.id : b.id * 1000 + a.id);

// ---------- route: fewest seconds ----------
function delays(car, fast) {
  const m = new Map(), add = (x, z, s) => { const r = roadAt(x, z); if (!r || Math.hypot(r.x - x, r.z - z) > 5) return; const k = edgeKey(r.a, r.b); m.set(k, (m.get(k) || 0) + s); };
  for (const c of G.cars) {
    if (c === car || (c.sleep && !c.isCopUnit && !c.wreck)) continue; // parked at the kerb: not in the way
    if (c.isCopUnit && fast) add(c.x, c.z, c.driver ? 2.5 : 6); else if (c.wreck || !c.driver) add(c.x, c.z, 2); else if (c.speed < 3) add(c.x, c.z, fast ? 0.5 : 1.5);
  }
  if (fast) for (const s of G.strips || []) add(s.x, s.z, 12);
  return m;
}
function findRoute(car, dest, fast, keep) {
  const from = roadAt(car.x, car.z), to = roadAt(dest.x, dest.z); if (!from || !to) return null;
  const jam = delays(car, fast), vs = fast ? Math.min(car.T.max * 0.75, 27) : 14, fx = Math.sin(car.a), fz = Math.cos(car.a), goal = { x: to.x, z: to.z };
  const start = { x: from.x, z: from.z }, facing = (n) => { const dx = n.x - car.x, dz = n.z - car.z, d = Math.hypot(dx, dz) || 1; return d < 5 || (dx * fx + dz * fz) / d > -0.1 ? 0 : 4; };
  const cost = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) / vs;
  let best = 1e9, end = null;
  if (from.a === to.a && from.b === to.b) { best = cost(start, goal) + facing(goal); end = { s: -1 }; }
  const N = W.nodes.length * 4, dist = new Float64Array(N).fill(1e9), prev = new Int32Array(N).fill(-1), open = new Set(), node = (s) => W.nodes[s >> 2];
  // a state is "at this junction, having arrived heading that way", so turns can be priced
  const heading = (a, b) => (Math.abs(b.x - a.x) > Math.abs(b.z - a.z) ? (b.x > a.x ? 0 : 1) : b.z < a.z ? 2 : 3);
  for (const [n, o] of [[from.a, from.b], [from.b, from.a]]) { const s = n.id * 4 + heading(o, n); dist[s] = cost(start, n) + facing(n) - (keep === n ? 1.2 : 0); open.add(s); }
  while (open.size) {
    let s = -1, d = 1e9; for (const q of open) if (dist[q] < d) { d = dist[q]; s = q; }
    if (d >= best) break; open.delete(s);
    const n = node(s), h = s & 3, back = h ^ 1;
    for (const [e, o] of [[to.a, to.b], [to.b, to.a]]) if (e === n) { const t = d + cost(n, goal) + (heading(n, o) === h ? 0 : heading(n, o) === back ? 6 : 2); if (t < best) { best = t; end = { s }; } }
    for (let k = 0; k < 4; k++) {
      if (k === back) continue; const m = neighbor(n, DIR[k]); if (!m) continue;
      const q = m.id * 4 + k, c = d + cost(n, m) + (jam.get(edgeKey(n, m)) || 0) + (k === h ? 0 : fast ? 1.6 : 2.5) + (!fast && n.light ? 4 : 0);
      if (c < dist[q]) { dist[q] = c; prev[q] = s; open.add(q); }
    }
  }
  if (!end) return null;
  const nodes = []; for (let s = end.s; s >= 0; s = prev[s]) nodes.unshift(node(s));
  return { nodes, start, goal, eta: best };
}

// ---------- line: the route with its corners rounded off, and how fast each bit can be taken ----------
const STEP = 1.5;
function buildLine(car, r, fast) {
  const way = [r.start, ...r.nodes, r.goal].filter((p, i, a) => !i || Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z) > 0.5), raw = [way[0]], D0 = fast ? 20 : 13, marks = [];
  if (way.length < 2) way.push({ x: way[0].x + Math.sin(car.a), z: way[0].z + Math.cos(car.a) });
  for (let i = 1; i < way.length - 1; i++) {
    const p = way[i - 1], q = way[i], n = way[i + 1], l1 = Math.hypot(q.x - p.x, q.z - p.z), l2 = Math.hypot(n.x - q.x, n.z - q.z);
    const ux = (q.x - p.x) / l1, uz = (q.z - p.z) / l1, vx = (n.x - q.x) / l2, vz = (n.z - q.z) / l2;
    if (ux * vx + uz * vz > 0.95) { raw.push(q); continue; }
    let d = Math.min(D0, l1 * (i === 1 ? 0.95 : 0.5), l2 * (i === way.length - 2 ? 0.95 : 0.5));
    let curve = [q];
    while (d >= 0.5) {
      const points = [];
      for (let j = 0; j <= 10; j++) {
        const t = j / 10, u = 1 - t;
        points.push({ x: q.x + d * (vx * t * t - ux * u * u), z: q.z + d * (vz * t * t - uz * u * u) });
      }
      if (!r.grid || points.every((p) => clearGround(p.x, p.z, car.T.w / 2 + 0.55))) { curve = points; break; }
      d *= 0.55;
    }
    raw.push(...curve);
  }
  raw.push(way[way.length - 1]);
  const pts = []; let carry = 0;
  for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], b = raw[i], d = Math.hypot(b.x - a.x, b.z - a.z); if (d < 1e-3) continue; for (let s = carry; s < d; s += STEP) pts.push({ x: a.x + ((b.x - a.x) * s) / d, z: a.z + ((b.z - a.z) * s) / d, dx: (b.x - a.x) / d, dz: (b.z - a.z) / d }); carry = (carry + Math.ceil((d - carry) / STEP) * STEP) - d; if (carry < 0) carry = 0; }
  if (pts.length < 2) { const a = way[0], b = way[way.length - 1], d = Math.hypot(b.x - a.x, b.z - a.z) || 1, u = { dx: (b.x - a.x) / d, dz: (b.z - a.z) / d }; pts.length = 0; pts.push({ ...a, ...u }, { ...b, ...u }); }
  const T = car.T, brake = fast ? T.brake * 0.77 : 8, n = pts.length;
  const terrain = fast ? r.terrain || terrainSpeeds(car) : null;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 2)], b = pts[Math.min(n - 1, i + 2)];
    const k = Math.abs(wrapAngle(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz))) / (4 * STEP);
    const surface = terrain?.[surfaceAt(p.x, p.z)], top = surface ? surface.cruise : 17;
    const grip = surface ? surface.grip * 0.53 : (1 - 0.2 * G.rain) * 0.3;
    p.v = Math.min(top, k > 0.004 ? Math.sqrt((T.gripF + T.gripR) * grip / k) : top);
  }
  if (!r.continuous) pts[n - 1].v = 3;
  for (let i = n - 2; i >= 0; i--) pts[i].v = Math.min(pts[i].v, Math.sqrt(pts[i + 1].v ** 2 + 2 * brake * STEP));
  let j = 0; if (!fast) for (const q of r.nodes) { let bi = j, bd = 1e9; for (let i = j; i < n; i++) { const d = (pts[i].x - q.x) ** 2 + (pts[i].z - q.z) ** 2; if (d < bd) { bd = d; bi = i; } } j = bi; marks.push({ i: bi, n: q }); }
  return { pts, marks, terrain };
}
// index of the closest point on the line, searching near where we were
function wrapped(i, n) { return ((i % n) + n) % n; }
function pathPoint(line, i) { return line.pts[line.loop ? wrapped(i, line.pts.length) : Math.min(line.pts.length - 1, i)]; }
function locate(pts, x, z, i, back = 3, fwd = 14, loop = false) {
  let b = i, bd = 1e9;
  const start = loop ? i - back : Math.max(0, i - back), end = loop ? i + fwd : Math.min(pts.length - 1, i + fwd);
  for (let k = start; k <= end; k++) {
    const p = pts[loop ? wrapped(k, pts.length) : k], d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bd) { bd = d; b = k; }
  }
  return b;
}

// ---------- looking ahead ----------
const FAST_L = [0, 1.3, -1.3, 2.6, -2.6, 4, -4, 5.6, -5.6, 7.6, -7.6, 9.2, -9.2], CALM_L = [2.6, 1.2, 4, -1, -2.6, 5.4], SPEEDS = [1, 0.72, 0.42, 0.1];
const DT = 0.12, STEPS = 19;
function obstacles(car, R, forecast = false) {
  const out = [];
  for (const o of G.cars) {
    if (o === car || o.sinking !== undefined || Math.abs(o.x - car.x) > R || Math.abs(o.z - car.z) > R) continue;
    const l = o.T.len / 2 + 0.1, r = o.T.w / 2, fx = Math.sin(o.a), fz = Math.cos(o.a), e = l - r;
    const frames = forecast ? forecastTraffic(o, FAST_DT, FAST_STEPS) : null;
    const track = frames?.map(({ x, z, a }) => ({ x, z, fx: Math.sin(a), fz: Math.cos(a), l, w: r }));
    out.push({ x: o.x, z: o.z, vx: o.sleep ? 0 : o.vx, vz: o.sleep ? 0 : o.vz, ex: fx * e, ez: fz * e, r, w: 1, reach: l,
      cop: o.isCopUnit && !o.wreck, body: { x: o.x, z: o.z, fx, fz, l, w: r }, track });
  }
  for (const p of G.peds) { if (p.inCar || p.inside || p.interiorNpc || p.dead || Math.abs(p.x - car.x) > R || Math.abs(p.z - car.z) > R) continue; out.push({ x: p.x, z: p.z, vx: p.vx || 0, vz: p.vz || 0, ex: 0, ez: 0, ped: true, r: 0.5, w: p.isCop ? 0.35 : 0.8, reach: 0.5, cop: p.isCop }); }
  for (const s of G.strips || []) if (Math.abs(s.x - car.x) < R && Math.abs(s.z - car.z) < R) out.push({ x: s.x, z: s.z, vx: 0, vz: 0, ex: -s.dz * 5.6, ez: s.dx * 5.6, r: 0.7, w: 0.5, reach: 6.4, bar: true });
  const hl = car.T.len / 2 - car.T.w / 2, fx = Math.sin(car.a), fz = Math.cos(car.a);
  for (const o of out) {
    o.g0 = gap(car.x, car.z, fx * hl, fz * hl, car.T.w / 2, o, 0);
    o.overlap = o.body && hitsBox(car.x, car.z, fx, fz, car.T.len / 2 + 0.1, car.T.w / 2, o.body);
  }
  return out;
}
// gap between our body (a capsule) and an obstacle at time t
function gap(x, z, ex, ez, r, o, t, pose) {
  const ox = pose?.x ?? o.x + o.vx * t, oz = pose?.z ?? o.z + o.vz * t;
  const a = pose ? pose.fx * (pose.l - pose.w) : o.ex, b = pose ? pose.fz * (pose.l - pose.w) : o.ez;
  let m = 1e9; const q = o.bar ? 4 : a || b ? 1 : 0;
  for (let i = -1; i <= 1; i++) { const px = x + ex * i, pz = z + ez * i; for (let j = -q; j <= q; j++) { const k = q ? j / q : 0, d = (px - ox - a * k) ** 2 + (pz - oz - b * k) ** 2; if (d < m) m = d; } }
  return Math.sqrt(m) - r - o.r;
}
function calmRollout(car, P, l, sf, obs, stopAt, abort) {
  const pts = P.line.pts, n = pts.length, T = car.T, Lb = T.len * 0.62, hl = T.len / 2 - T.w / 2, hr = T.w / 2;
  let x = car.x, z = car.z, a = car.a, v = car.vx * Math.sin(a) + car.vz * Math.cos(a), r = car.av || 0, i = P.i, J = 0;
  J += Math.abs(l - W.LANE) * 1.1 + Math.abs(l - P.l) * 0.5;
  if (l < 0) J += 6;
  const s0 = P.i;
  for (let k = 1; k <= STEPS; k++) {
    const t = k * DT, ld = 4 + Math.max(0, v) * 0.34, j = Math.min(n - 1, i + Math.round(ld / STEP)), q = pts[j], d = wrapAngle(Math.atan2(q.x - q.dz * l - x, q.z + q.dx * l - z) - a);
    let vt = pts[i].v * sf; if (Math.abs(d) > 1) vt = Math.min(vt, 5.5); if (stopAt >= 0) vt = Math.min(vt, Math.sqrt(2 * 7 * Math.max(0, (stopAt - i) * STEP)));
    v += clamp(vt - v, -T.brake * 0.75 * DT, T.accel * 0.8 * Math.max(0.1, 1 - v / T.max) * DT);
    const lim = Math.min((Math.abs(v) * Math.tan(T.lock / (1 + Math.abs(v) / 16))) / Lb, ((T.gripF + T.gripR) * 0.75) / Math.max(4, v));
    r += (clamp((2 * v * Math.sin(d)) / ld + (Math.abs(d) > 1.5 ? Math.sign(d) * lim : 0), -lim, lim) - r) * 0.6; a += r * DT;
    const fx = Math.sin(a), fz = Math.cos(a); x += fx * v * DT; z += fz * v * DT; i = locate(pts, x, z, i, 1, 5);
    let hit = 0;
    for (const o of obs) {
      const ox = o.x + o.vx * t - x, oz = o.z + o.vz * t - z, far = hl + hr + o.reach + (o.cop ? 3 : 1.2); if (Math.abs(ox) > far || Math.abs(oz) > far) continue;
      const g = gap(x, z, fx * hl, fz * hl, hr, o, t);
      // someone driving into our tail is their doing: mind it, but don't brake for it
      const behind = ox * fx + oz * fz < -1.5 && o.vx * fx + o.vz * fz > v - 2;
      if (g < Math.min(0.12, o.g0 - 0.12)) {
        if (behind) J += 1.5;
        else hit = Math.max(hit, o.w);
      } else if (g < 0.9) J += (0.9 - g) * (behind ? 0.2 : 1.6);
    }
    if (surfaceAt(x, z) !== 'road') {
      J += 4; // avoid driving on the pavement
      for (const e of [1, -1]) { const px = x + fx * hl * e, pz = z + fz * hl * e; if (surfaceAt(px, pz) === 'water') hit = 3; for (const b of nearAABBs(px, pz, hr + 0.2)) { if (b.h < 0.4) continue; const cx = clamp(px, b.minX, b.maxX) - px, cz = clamp(pz, b.minZ, b.maxZ) - pz; if (cx * cx + cz * cz < (hr + 0.15) ** 2) hit = Math.max(hit, b.breakable ? 0.35 : 1.2); } }
    }
    if (hit) { J += hit * (18 + Math.abs(v) * 2.6) * (1.25 - (0.75 * k) / STEPS); if (P.first > k) P.first = k; if (hit >= 0.5) { J += (STEPS - k) * 0.5; break; } }
    if (J - Math.min(n - s0, 64) * STEP * 1.1 > abort) break;
  }
  return J - (i - s0) * STEP * 1.1;
}
function backOut(car, obs) {
  // which way backwards is clear?
  let best = null, bj = 1e9; const T = car.T, hl = T.len / 2 - T.w / 2, hr = T.w / 2;
  for (const s of [0, 1, -1]) { let x = car.x, z = car.z, a = car.a, n = 0; for (let k = 1; k <= 9; k++) { a -= (s * 4 * 0.12) / 4.8; x -= Math.sin(a) * 0.5; z -= Math.cos(a) * 0.5; if (obs.some((o) => Math.abs(o.x - x) < 8 && Math.abs(o.z - z) < 8 && (o.x - x) * Math.sin(a) + (o.z - z) * Math.cos(a) < 1 && gap(x, z, Math.sin(a) * hl, Math.cos(a) * hl, hr, o, k * 0.12) < 0.1) || blockedAt(x - Math.sin(a) * hl, z - Math.cos(a) * hl, hr)) break; n++; } const j = -n + Math.abs(s) * 0.5; if (j < bj) { bj = j; best = { s, n }; } }
  return best;
}
function blockedAt(x, z, r) { for (const b of nearAABBs(x, z, r)) if (!b.breakable && b.h > 0.4 && Math.hypot(clamp(x, b.minX, b.maxX) - x, clamp(z, b.minZ, b.maxZ) - z) < r) return true; return false; }

// Run the same tyre model as the live car. Hard contacts reject a candidate before
// progress is scored, so clipping a car or running over a strip never buys time.
const probe = Object.create(Car.prototype);
function resetProbe(car) {
  const { x, z, a, vx, vz, av, steerA, T, id, flats, hp, maxHp } = car;
  Object.assign(probe, { x, z, a, vx, vz, av, steerA, T, id, flats, hp, maxHp, driver: 'player' });
}

function fastClear(car, obs, time, margin, step = 0) {
  const fx = Math.sin(car.a), fz = Math.cos(car.a), hl = car.T.len * 0.5 - car.T.w * 0.5;
  const radius = car.T.w * 0.5 + margin, ex = fx * hl, ez = fz * hl;
  if (!clearGround(car.x + ex, car.z + ez, radius) || !clearGround(car.x - ex, car.z - ez, radius)) return Infinity;
  let cost = 0;
  for (const o of obs) {
    const pose = step > 0 ? o.track?.[step] : null;
    const ox = (pose?.x ?? o.x + o.vx * time) - car.x, oz = (pose?.z ?? o.z + o.vz * time) - car.z;
    const range = hl + radius + o.reach + (o.cop ? 7 : 1.6);
    if (Math.abs(ox) > range || Math.abs(oz) > range) continue;
    const g = gap(car.x, car.z, ex, ez, car.T.w * 0.5, o, time, pose);
    if (o.body && g < 1.3) {
      const box = pose || { ...o.body, x: ox + car.x, z: oz + car.z };
      const pad = Math.min(margin, 0.19), l = car.T.len / 2 + 0.1;
      if (hitsBox(car.x, car.z, fx, fz, l + pad, car.T.w / 2 + pad, box)) {
        const leaving = g > o.g0 + 0.015;
        if (!leaving || (!o.overlap && hitsBox(car.x, car.z, fx, fz, l, car.T.w / 2, box))) return Infinity;
      }
    } else if (!o.body && g < Math.min(margin, o.g0 - 0.06)) return Infinity;
    if (o.cop && g < 6) cost += (6 - Math.max(0, g)) * (ox * fx + oz * fz > 0 ? 0.09 : 0.035);
    else if (g < 0.95) cost += (0.95 - Math.max(0, g)) * 0.11;
  }
  return cost;
}

function fastInput(car, line, i, offset, speed, input) {
  const v = car.fwdSpeed, ld = 3.2 + Math.max(0, v) * 0.29;
  const q = pathPoint(line, i + Math.round(ld / (line.step || STEP)));
  const dx = q.x - q.dz * offset - car.x, dz = q.z + q.dx * offset - car.z;
  const angle = wrapAngle(Math.atan2(dx, dz) - car.a);
  const curvature = 2 * Math.sin(angle) / Math.max(3, Math.hypot(dx, dz));
  const terrain = line.terrain[surfaceAt(car.x, car.z)];
  const corner = Math.sqrt((car.T.gripF + car.T.gripR) * terrain.grip * 0.68 / Math.max(0.015, Math.abs(curvature)));
  let target = Math.min(pathPoint(line, i).v, terrain.cruise, corner) * speed;
  if (Math.abs(angle) > 1.35) target = Math.min(target, 8.5 * Math.sqrt(terrain.grip));
  const diff = target - v;
  input.steer = Math.abs(angle) > 1.45 ? Math.sign(angle) : clamp(Math.atan(car.T.len * 0.62 * curvature) / car.maxSteer(), -1, 1);
  if (target < 0.2) input.thr = Math.abs(v) > 0.7 ? -Math.sign(v) : 0;
  else if (diff >= 0) input.thr = clamp(0.2 + diff * 0.59, 0, 1);
  else input.thr = diff > -0.7 ? 0.13 : clamp((diff + 0.7) * 0.46, -1, 0);
  input.hb = target < 0.2 && Math.abs(v) < 1.4;
  return input;
}

const trial = { thr: 0, steer: 0, hb: false }, FAST_DT = 0.09, FAST_STEPS = 25;
const PACES = [1, 0.87, 0.69, 0.48, 0.25, 0];

function fastRollout(p, start, offset, speed, obs, from, to) {
  const { x, z, a, vx, vz, av, steerA } = start;
  Object.assign(probe, { x, z, a, vx, vz, av, steerA });
  let i = start.i, cost = start.cost + Math.abs(offset - start.offset) * 0.12;
  for (let step = from + 1; step <= to; step++) {
    fastInput(probe, p.line, i, offset, speed * (p.pace ?? 1), trial);
    for (let j = 0; j < 3; j++) {
      probe.surf = surfaceAt(probe.x, probe.z);
      probe.stepOnce(FAST_DT / 3, trial);
    }
    const risk = fastClear(probe, obs, step * FAST_DT, 0.12 + probe.speed * 0.004, step);
    if (!Number.isFinite(risk)) return null;
    i = locate(p.line.pts, probe.x, probe.z, i, 2, 5, p.line.loop);
    cost += risk + Math.abs(probe.slip) * 0.018 + Math.abs(offset) * (p.line.loop ? 0.045 : 0.012);
  }
  const point = pathPoint(p.line, i), step = p.line.step || STEP;
  const forward = (probe.x - point.x) * point.dx + (probe.z - point.z) * point.dz;
  const progress = (i - p.i) * step + clamp(forward, -step, step);
  return {
    x: probe.x, z: probe.z, a: probe.a, vx: probe.vx, vz: probe.vz, av: probe.av, steerA: probe.steerA,
    i, cost, offset, score: cost - progress - Math.max(0, probe.fwdSpeed) * 0.36,
    first: start.first || { offset, speed },
  };
}

function stopFast(car) {
  out.thr = Math.abs(car.fwdSpeed) > 0.7 ? -Math.sign(car.fwdSpeed) : 0;
  out.steer = 0;
  out.hb = car.speed < 3;
  return out;
}

function guardFast(car, input, dt) {
  const obstaclesNear = obstacles(car, 12 + car.speed * dt);
  const canMove = (pedals) => {
    resetProbe(car);
    probe.surf = surfaceAt(car.x, car.z);
    probe.stepOnce(dt / 2, pedals);
    probe.stepOnce(dt / 2, pedals);
    return Number.isFinite(fastClear(probe, obstaclesNear, dt, 0.055));
  };
  if (canMove(input)) return input;
  if (canMove(stopFast(car))) return out;
  // Last-resort interlock for a sudden obstruction inside the braking distance.
  car.vx = car.vz = car.av = 0;
  car.braking = true;
  return null;
}

function driveFast(car, p, dt) {
  if (p.planT <= 0) {
    p.planT = p.planInterval ?? 0.12;
    const obs = obstacles(car, 27 + car.speed * 2.7, true);
    const plan = planFast(car, p, obs);
    p.l = plan?.offset ?? 0;
    p.sf = plan?.speed ?? 0;
  }
  if (p.sf > 0) fastInput(car, p.line, p.i, p.l, p.sf * (p.pace ?? 1), out);
  else stopFast(car);
  return guardFast(car, out, dt);
}

function planFast(car, p, obs) {
  resetProbe(car);
  const { x, z, a, vx, vz, av, steerA } = car;
  const seed = { x, z, a, vx, vz, av, steerA, i: p.i, cost: 0, offset: p.l };
  const linePoint = pathPoint(p.line, p.i);
  const lane = clamp((z - linePoint.z) * linePoint.dx - (x - linePoint.x) * linePoint.dz, -9.2, 9.2);
  const straight = fastRollout(p, seed, p.l, 1, obs, 0, FAST_STEPS);
  // A clear line at full throttle needs no search. Recenter only if it is just as quick.
  const center = p.l ? fastRollout(p, seed, 0, 1, obs, 0, FAST_STEPS) : straight;
  const direct = center && (!straight || center.score < straight.score + 0.15) ? center : straight;
  if (direct && direct.cost < 0.85 && direct.score < -car.speed * 1.5 - 4) return direct.first;

  // Search time slices, so the car can accelerate through one opening and pick a
  // different lane for the next instead of requiring one clear lane the whole way.
  const laneOptions = p.line.loop ? [0, -2.6, 2.6, -4.5, 4.5, -6, 6] : FAST_L;
  const offsets = [...new Set([p.l, Math.round(lane * 2) / 2, ...laneOptions])];
  let pool = [seed], from = 0;
  for (const to of [7, 15, FAST_STEPS]) {
    const options = new Map();
    for (const start of pool) {
      const lanes = from ? [...new Set([start.offset, ...(p.line.loop ? laneOptions : [0, -2.6, 2.6, -5.6, 5.6, -9.2, 9.2])])] : offsets;
      for (const offset of lanes) for (const speed of PACES) {
        const next = fastRollout(p, start, offset, speed, obs, from, to);
        if (!next) continue;
        const key = `${offset},${Math.round(Math.hypot(next.vx, next.vz) / 6)}`;
        if (!options.has(key) || next.score < options.get(key).score) options.set(key, next);
      }
    }
    if (!options.size) return direct?.first || null;
    pool = [...options.values()].sort((a, b) => a.score - b.score).slice(0, 7);
    from = to;
  }
  return direct && direct.score < pool[0].score ? direct.first : pool[0].first;
}

export function driveCircuit(car, p, dt) {
  car.signal = 0;
  p.planT -= dt;
  p.i = locate(p.line.pts, car.x, car.z, p.i, 5, 18, true);
  p.stuck = car.speed < 1.3 ? (p.stuck || 0) + dt : 0;
  if (p.stuck > 1.6 && !p.reverse) {
    const back = backOut(car, obstacles(car, 15));
    if (back.n > 3) { p.reverse = 0.7; p.reverseSteer = back.s; }
    p.stuck = 0;
  }
  if (p.reverse > 0) {
    p.reverse -= dt;
    out.thr = car.fwdSpeed > -4 ? -0.6 : 0;
    out.steer = p.reverseSteer;
    out.hb = false;
    p.planT = 0;
    return guardFast(car, out, dt);
  }
  return driveFast(car, p, dt);
}

// ---------- driving ----------
// returns what to do with the pedals and wheel, or null when it moved the car itself (mid turnaround)
const out = { thr: 0, steer: 0, hb: false };
export function pilotOn(car) { car.pilot = { line: null, i: 0, l: 0, sf: 1, routeT: 0, planT: 0, revT: 0, revS: 0, fast: null, arrived: false, first: 99 }; return car.pilot; }
export function pilotOff(car) { if (car?.pilot) { car.pilot = null; car.signal = 0; } }
// the rest of the line, for the GPS
export function pilotPath(car) { const P = car.pilot; return P && P.line ? P.line.pts.filter((_, i) => i >= P.i && (i - P.i) % 4 === 0) : null; }
const here2 = (P) => P.line.pts[Math.min(P.line.pts.length - 1, P.i + 2)];
export function pilotDrive(car, dest, dt, fast, pursuit = false) {
  const P = car.pilot || pilotOn(car), fx = Math.sin(car.a), fz = Math.cos(car.a), v = car.vx * fx + car.vz * fz;
  out.hb = false; P.routeT -= dt; P.planT -= dt;
  car.signal = 0;
  const moved = !!dest !== !!P.dest || (dest && Math.hypot(dest.x - P.dest.x, dest.z - P.dest.z) > 4);
  if (P.line) P.i = locate(P.line.pts, car.x, car.z, P.i);
  const here = P.line && P.line.pts[P.i], lost = !here || Math.hypot(here.x - car.x, here.z - car.z) > 12;
  const shortEscape = !dest && here && P.line.pts.length - P.i < 14;
  const retry = (lost || shortEscape) && !P.noRoute && P.routeT < 1.3;
  if (!P.turn && (P.routeT <= 0 || moved || P.fast !== fast || retry)) {
    P.routeT = fast ? (dest ? 1.8 : 2.4) : 2.5;
    P.dest = dest ? { x: dest.x, z: dest.z } : null;
    const next = P.line && P.line.marks.find((m) => m.i > P.i);
    const r = fast ? findGetawayRoute(car, dest, pursuit) || (dest && findRoute(car, dest, true, next?.n)) : findRoute(car, dest, false, next?.n);
    P.noRoute = !r;
    if (!r) {
      if (lost || P.fast !== fast) P.line = null;
    } else {
      const id = r.nodes.map((n) => n.id).join();
      const left = P.line ? P.line.marks.filter((m) => m.i > P.i).map((m) => m.n.id).join() : '';
      if (!P.line || lost || moved || P.fast !== fast || fast || id !== left) {
        P.line = buildLine(car, r, fast);
        P.i = locate(P.line.pts, car.x, car.z, 0, 0, 12);
        P.planT = 0;
        P.ending = false;
      }
    }
    P.fast = fast;
  }
  if (!P.line) return fast ? guardFast(car, stopFast(car), dt) : stopFast(car);
  const pts = P.line.pts, n = pts.length, left = (n - 1 - P.i) * STEP;
  if (dest && left < (fast ? 2.5 : 5)) P.ending = true;
  if (left > 12) P.ending = false;
  if (P.ending) { if (car.speed < 1.2) P.arrived = true; return fast ? guardFast(car, stopFast(car), dt) : stopFast(car); }
  if (!fast) for (const mark of P.line.marks) {
    if (mark.i <= P.i) continue;
    if ((mark.i - P.i) * STEP < 35) {
      const a = pts[Math.max(0, mark.i - 13)], b = pts[Math.min(n - 1, mark.i + 13)];
      const cross = a.dx * b.dz - a.dz * b.dx;
      car.signal = Math.abs(cross) > 0.42 ? Math.sign(cross) : 0;
    }
    break;
  }
  // facing the wrong way: stop and do the tidiest turnaround the street allows
  if (P.turn) {
    const r = drivePark(car, P.turn, dt, fast); P.turn.t += dt; if (r === 'wait') P.turn.w += dt;
    if (r === 'done') { car.vx = Math.sin(car.a) * P.turn.endV; car.vz = Math.cos(car.a) * P.turn.endV; } if (r === 'done' || P.turn.w > (fast ? 0.35 : 1) || P.turn.t > 7) { P.turn = null; P.planT = 0; P.turnCD = 1.5; } return null;
  }
  P.turnCD = (P.turnCD || 0) - dt;
  if (Math.abs(wrapAngle(Math.atan2(here2(P).dx, here2(P).dz) - car.a)) > 1.9 && P.turnCD <= 0) {
    if (car.speed > 1.5) return fast ? guardFast(car, stopFast(car), dt) : stopFast(car);
    let best = null; for (const [m, l] of [[5, 2.6], [5, 0], [8, 0], [4, -2.6]]) { const q = P.line.pts[Math.min(P.line.pts.length - 1, P.i + m)], t = searchPark(car, { x: q.x - q.dz * l, z: q.z + q.dx * l, a: Math.atan2(q.dx, q.dz) }, 0.12, 900, 8); if (t && (!best || t.cost < best.cost)) best = t; if (best && best.cost < 16) break; }
    if (best) { P.turn = { ...best, li: 0, s: 0, v: 0, t: 0, w: 0, endV: best.legs[best.legs.length - 1].rev ? 0 : 8 }; return pilotDrive(car, dest, dt, fast, pursuit); } P.turnCD = 1.5;
  }
  if (P.revT > 0) { P.revT -= dt; out.thr = fast ? (v > -4 ? -0.58 : 0) : -1; out.steer = P.revS; return fast ? guardFast(car, out, dt) : out; }
  if (fast) {
    if (!P.mark || Math.hypot(car.x - P.mark.x, car.z - P.mark.z) > 4) { P.mark = { x: car.x, z: car.z }; P.markT = 0; }
    if ((P.markT += dt) > 1.7 && car.speed < 1.5) {
      P.markT = 0;
      let plan = null;
      for (const step of [7, 11, 16]) {
        const q = pts[Math.min(n - 1, P.i + step)];
        plan = searchPark(car, { x: q.x, z: q.z, a: Math.atan2(q.dx, q.dz) }, 0.18, 800, 5);
        if (plan) break;
      }
      if (plan) P.turn = { ...plan, li: 0, s: 0, v: 0, t: 0, w: 0, endV: 0 };
      else {
        const back = backOut(car, obstacles(car, 18));
        if (back.n > 3) { P.revT = 0.35 + back.n * 0.07; P.revS = back.s; }
        P.routeT = 0;
      }
    }
    return driveFast(car, P, dt);
  }
  // red light ahead? only when we're behaving
  let stopAt = -1;
  for (const m of P.line.marks) {
    const at = m.i - Math.round((H + 2.5 + car.T.len / 2) / STEP); if (m.i <= P.i) continue; const d = (at - P.i) * STEP; if (d > 45) break; if (d < -2) continue;
    const u = pts[Math.max(0, at)], st = lightState(m.n, Math.abs(u.dx) > Math.abs(u.dz) ? 'EW' : 'NS'); if (st === 'R' || (st === 'Y' && d > (v * v) / 16)) stopAt = at; break;
  }
  if (P.planT <= 0) {
    P.planT = 0.066; const obs = obstacles(car, 18 + Math.abs(v) * 2.4); let bj = 1e9, bl = P.l, bs = 1; P.first = 99; let bf = 99;
    for (const l of CALM_L) {
      if (l < 0 && stopAt >= 0) continue;
      for (const s of SPEEDS) { P.first = 99; const j = calmRollout(car, P, l, s, obs, stopAt, bj); if (j < bj) { bj = j; bl = l; bs = s; bf = P.first; } if (P.first > STEPS && s === 1) break; }
    }
    P.l = bl; P.sf = bs; P.first = bf; P.obs = obs;
  }
  const ld = 4 + Math.max(0, v) * 0.34, q = pts[Math.min(n - 1, P.i + Math.round(ld / STEP))], tx = q.x - q.dz * P.l, tz = q.z + q.dx * P.l, d = wrapAngle(Math.atan2(tx - car.x, tz - car.z) - car.a);
  let vt = pts[P.i].v * P.sf; if (Math.abs(d) > 1) vt = Math.min(vt, 5.5); if (stopAt >= 0) vt = Math.min(vt, Math.sqrt(2 * 7 * Math.max(0, (stopAt - P.i) * STEP)));
  out.steer = Math.abs(d) > 1.5 ? Math.sign(d) : clamp(Math.atan((2 * car.T.len * 0.62 * Math.sin(d)) / ld) / car.maxSteer(), -1, 1);
  out.thr = v < vt ? clamp((vt - v) * 0.6, 0.15, 1) : v > vt + 0.4 ? clamp((vt - v) * 0.3, -1, 0) : 0;
  if (vt < 0.3) { out.thr = v > 0.5 ? -1 : 0; out.hb = v < 1; }
  // wedged: find which way out is clear and take it
  const held = stopAt >= 0 && (stopAt - P.i) * STEP < 30; P.markT = (P.markT || 0) + dt;
  if (!P.mark || held || Math.hypot(car.x - P.mark.x, car.z - P.mark.z) > 4) { P.mark = { x: car.x, z: car.z }; P.markT = 0; if (car.speed > 9) P.jams = 0; }
  if (P.markT > 3) {
    P.mark = null; P.jams = (P.jams || 0) + 1; let way = null; const far = Math.hypot(here2(P).x - car.x, here2(P).z - car.z) > 8;
    if (P.jams % 3 !== 0) for (const [m, l] of [[8, 0], [8, 5], [8, -5], [11, 8.5], [11, -8.5]]) { const g = pts[Math.min(n - 1, P.i + m)], t = searchPark(car, { x: g.x - g.dz * l, z: g.z + g.dx * l, a: Math.atan2(g.dx, g.dz) }, 0.06, far ? 1600 : 500, 9); if (t && (!way || t.cost < way.cost)) way = t; if (way && (far || way.cost < 18)) break; }
    if (way) P.turn = { ...way, li: 0, s: 0, v: 0, t: 0, w: 0, endV: way.legs[way.legs.length - 1].rev ? 0 : 9 };
    else { const b = backOut(car, P.obs || []); if (b.n > 2 && P.jams % 2) { P.revS = b.s || -Math.sign(d) * 0.6; P.revT = 0.35 + b.n * 0.07; } P.planT = 0; }
  }
  return out;
}

// ---------- parking ----------
const KMAX = 1 / 4.1;
function parkWorld(c, gx, gz, R) {
  const boxes = [];
  for (const o of G.cars) if (o !== c && Math.hypot(o.x - gx, o.z - gz) < R + 4 && (o.speed < 1 || !o.driver)) boxes.push({ x: o.x, z: o.z, fx: Math.sin(o.a), fz: Math.cos(o.a), l: o.T.len / 2, w: o.T.w / 2 });
  for (const b of nearAABBs(gx, gz, R + 4)) if (b.h > 0.35) boxes.push({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, fx: 0, fz: 1, l: (b.maxZ - b.minZ) / 2, w: (b.maxX - b.minX) / 2 });
  return boxes;
}
function hitsBox(x, z, fx, fz, l, w, b) {
  const dx = b.x - x, dz = b.z - z, c = Math.abs(fx * b.fx + fz * b.fz), s = Math.abs(fx * b.fz - fz * b.fx);
  return Math.abs(dx * fx + dz * fz) < l + b.l * c + b.w * s && Math.abs(dx * fz - dz * fx) < w + b.l * s + b.w * c && Math.abs(dx * b.fx + dz * b.fz) < b.l + l * c + w * s && Math.abs(dx * b.fz - dz * b.fx) < b.w + l * s + w * c;
}
const clearAt = (S, x, z, a) => { const fx = Math.sin(a), fz = Math.cos(a); for (const b of S.boxes) if (Math.abs(b.x - x) < b.l + b.w + 4 && Math.abs(b.z - z) < b.l + b.w + 4 && hitsBox(x, z, fx, fz, S.l, S.w, b)) return false; return surfaceAt(x, z) !== 'water'; };
// one smooth sweep from pose to pose, if a real car could do it and nothing is in the way
function sweep(S, x, z, a, g, rev) {
  const s = rev ? -1 : 1, D = Math.hypot(g.x - x, g.z - z);
  for (const f of [0.45, 0.6, 0.33]) {
    const k = Math.max(0.8, D * f) * s, x1 = x + Math.sin(a) * k, z1 = z + Math.cos(a) * k, x2 = g.x - Math.sin(g.a) * k, z2 = g.z - Math.cos(g.a) * k, pts = [], n = Math.max(6, Math.ceil(D / 0.35)); let ok = true, ph = a, len = 0;
    for (let i = 1; i <= n && ok; i++) {
      const t = i / n, u = 1 - t, px = u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * g.x, pz = u * u * u * z + 3 * u * u * t * z1 + 3 * u * t * t * z2 + t * t * t * g.z;
      const q = pts.length ? pts[pts.length - 1] : { x, z }, ds = Math.hypot(px - q.x, pz - q.z); if (ds < 1e-4) continue;
      // heading from the curve's own tangent, so the last point lands exactly square
      const ex = 3 * u * u * (x1 - x) + 6 * u * t * (x2 - x1) + 3 * t * t * (g.x - x2), ez = 3 * u * u * (z1 - z) + 6 * u * t * (z2 - z1) + 3 * t * t * (g.z - z2), h = Math.atan2(ex * s, ez * s), dh = wrapAngle(h - ph);
      if (Math.abs(dh) / ds > KMAX * 1.12 || !clearAt(S, px, pz, h)) { ok = false; break; }
      pts.push({ x: px, z: pz, h, k: dh / ds }); ph = h; len += ds;
    }
    if (ok && Math.abs(wrapAngle(ph - g.a)) < 0.12) return { pts, len, rev };
  }
  return null;
}
// search outwards over short arcs until one clean sweep finishes the job
function searchPark(c, g, pad, budget, endV = 0) {
  const S = { boxes: parkWorld(c, g.x, g.z, 24), l: c.T.len / 2 + pad, w: c.T.w / 2 + pad };
  if (!clearAt(S, g.x, g.z, g.a)) return null;
  const key = (x, z, a, r) => `${Math.round(x / 0.6)},${Math.round(z / 0.6)},${((Math.round(a / 0.2618) % 24) + 24) % 24},${r}`, heap = [], seen = new Map();
  const push = (n) => { let i = heap.push(n) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p].f <= n.f) break; heap[i] = heap[p]; i = p; } heap[i] = n; };
  const pop = () => { const top = heap[0], e = heap.pop(); if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1].f < heap[k].f) k++; if (heap[k].f >= e.f) break; heap[i] = heap[k]; i = k; } heap[i] = e; } return top; };
  const h = (x, z, a) => Math.hypot(g.x - x, g.z - z) + Math.abs(wrapAngle(g.a - a)) * 1.6;
  push({ x: c.x, z: c.z, a: c.a, g: 0, f: h(c.x, c.z, c.a), rev: -1, p: null, pts: [] });
  let best = null, n = 0;
  while (heap.length && n++ < budget) {
    const q = pop(); if (best && q.f >= best.cost) break; const id = key(q.x, q.z, q.a, q.rev); if (seen.has(id) && seen.get(id) <= q.g) continue; seen.set(id, q.g);
    const d = Math.hypot(g.x - q.x, g.z - q.z);
    if (d < 15 && (n < 40 || n % 3 === 0)) for (const rev of [0, 1]) { const e = sweep(S, q.x, q.z, q.a, g, !!rev); if (e) { const cost = q.g + e.len * (rev ? 1.25 : 1) + (q.rev >= 0 && q.rev !== rev ? 2.5 : 0); if (!best || cost < best.cost) best = { cost, q, e }; } }
    for (const rev of [0, 1]) for (const k of [0, KMAX, -KMAX, KMAX / 2, -KMAX / 2]) {
      let { x, z, a } = q; const s = rev ? -1 : 1, pts = []; let ok = true;
      for (let i = 0; i < 4; i++) { a += k * 0.3 * s; x += Math.sin(a) * 0.3 * s; z += Math.cos(a) * 0.3 * s; pts.push({ x, z, h: a, k }); if (i % 2 && !clearAt(S, x, z, a)) { ok = false; break; } }
      if (!ok || Math.hypot(x - g.x, z - g.z) > 24) continue;
      const cost = q.g + 1.2 * (rev ? 1.25 : 1) * (surfaceAt(x, z) === 'road' || g.lot ? 1 : 2) + (q.rev >= 0 && q.rev !== rev ? 2.5 : 0) + Math.abs(k) * 0.6; push({ x, z, a, g: cost, f: cost + h(x, z, a) * 1.15, rev, p: q, pts });
    }
  }
  if (!best) return null;
  const parts = [{ rev: best.e.rev ? 1 : 0, pts: best.e.pts }]; for (let q = best.q; q.p; q = q.p) parts.unshift({ rev: q.rev, pts: q.pts });
  const legs = []; let last = { x: c.x, z: c.z, h: c.a, k: 0 };
  for (const p of parts) { let L = legs[legs.length - 1]; if (!L || L.rev !== p.rev) { L = { rev: p.rev, pts: [{ ...last }], s: [0] }; legs.push(L); } for (const q of p.pts) { const e = L.pts[L.pts.length - 1]; L.s.push(L.s[L.s.length - 1] + Math.hypot(q.x - e.x, q.z - e.z)); L.pts.push(q); last = q; } }
  // quickest speed at every point: tight bits slower, and stopped wherever the gear changes
  for (const L of legs) { const top = L.rev ? 7.5 : 10.5, m = L.pts.length; L.v = L.pts.map((p) => Math.min(top, Math.sqrt(15 / Math.max(0.05, Math.abs(p.k))))); L.v[m - 1] = L === legs[legs.length - 1] && !L.rev ? endV : 0; for (let i = m - 2; i >= 0; i--) L.v[i] = Math.min(L.v[i], Math.sqrt(L.v[i + 1] ** 2 + 2 * 15 * (L.s[i + 1] - L.s[i]))); L.len = L.s[m - 1]; }
  return { legs, cost: best.cost, n };
}
export function planPark(c, s) {
  const goals = [{ x: s.x, z: s.z, a: s.a, lot: !s.from }]; if (!s.from) goals.push({ x: s.x, z: s.z, a: s.a + Math.PI, lot: true }); // in a car park, nose in or nose out will do
  for (const pad of [0.16, 0.05]) { let b = null; for (const g of goals) { const p = searchPark(c, g, pad, 2600); if (p && (!b || p.cost < b.cost)) b = { ...p, goal: g }; } if (b) return b; }
  return null;
}
// moves the car along the plan. Returns 'go', 'wait' or 'done'
export function drivePark(c, P, dt, strict = false) {
  const L = P.legs[P.li], at = (s) => { let i = 1; while (i < L.s.length - 1 && L.s[i] < s) i++; const a = L.pts[i - 1], b = L.pts[i], t = clamp((s - L.s[i - 1]) / Math.max(1e-4, L.s[i] - L.s[i - 1]), 0, 1); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + wrapAngle(b.h - a.h) * t, v: Math.max(L.v[i - 1], L.v[i]) + (L.v[i] < L.v[i - 1] ? (L.v[i] - L.v[i - 1]) * t : 0), k: b.k }; };
  const now = at(P.s), next = at(Math.min(L.len, P.s + 1 + P.v * 0.45)); let wait = false;
  for (const o of G.cars) if (o !== c && o.driver && o.speed > 1) { const x = o.x + o.vx * 0.3, z = o.z + o.vz * 0.3; if (Math.hypot(x - next.x, z - next.z) < (c.T.len + o.T.w) / 2 + 0.2) wait = true; }
  for (const q of G.peds) if (!q.dead && !q.inCar && !q.inside && !q.isPlayer && Math.hypot(q.x - next.x, q.z - next.z) < 1.7) wait = true;
  P.v = wait ? Math.max(0, P.v - 22 * dt) : Math.min(now.v + 0.35, P.v + 12 * dt);
  const ox = c.x, oz = c.z, oa = c.a, s = Math.min(L.len, P.s + P.v * dt), q = at(s);
  if (strict) {
    const pose = { x: q.x, z: q.z, a: q.h, T: c.T };
    if (!Number.isFinite(fastClear(pose, obstacles(c, 14), dt, 0.08))) {
      P.v = c.vx = c.vz = c.av = 0;
      c.braking = true;
      return 'wait';
    }
  }
  P.s = s;
  c.x = q.x; c.z = q.z; c.a = q.h; c.y += (groundY(c.x, c.z) - c.y) * Math.min(1, dt * 10);
  c.vx = (c.x - ox) / dt; c.vz = (c.z - oz) / dt; c.av = wrapAngle(c.a - oa) / dt; c.steerA = Math.atan(q.k * c.T.len * 0.62) * (L.rev ? -1 : 1); c.braking = now.v < P.v + 0.3 && L.len - P.s < 2; c.reversing = !!L.rev;
  if (L.len - P.s < 0.02) { P.li++; P.s = 0; P.v = 0; if (P.li >= P.legs.length) { c.vx = c.vz = c.av = 0; c.steerA = 0; return 'done'; } }
  return wait && P.v < 0.1 ? 'wait' : 'go';
}
