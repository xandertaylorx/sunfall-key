// The island: irregular road grid with traffic lights, districts, props, sidewalk
// network for pedestrians, points of interest, parking, and collision lookup.
import { THREE, scene, toon, BOX, mulberry32, clamp, G, sfx, particle } from './engine.js';
import { ramps, onRunway, rampHeight, RUN, RISE, HALF } from './driving.js';
import * as S from './sprites.js';
import { buildCircuit, circuitSurface } from './circuit-map.js';

export const W = { RW: 14, LANE: 2.6, PARK: 5.6, SW: 3 };
const H = W.RW / 2;
function cum(g) { const a = [0]; for (const v of g) a.push(a[a.length - 1] + v); const m = a[a.length - 1] / 2; return a.map((v) => v - m); }
W.xs = cum([56, 64, 52, 68, 60, 56, 64, 58, 62, 54]);
W.zs = cum([56, 60, 52, 64, 58, 54, 60, 56]);
W.NX = W.xs.length; W.NZ = W.zs.length; W.MAINJ = 4;
// ---------- island outline ----------
// The coast is the road grid pushed outwards by a margin that changes as you go round:
// a wide beach to the south, a long thin point with a lighthouse, a rocky cove in the
// north-west, a headland up north, and a small islet offshore you can swim to.
const GX0 = W.xs[0] - H, GX1 = W.xs[W.NX - 1] + H, GZ0 = W.zs[0] - H, GZ1 = W.zs[W.NZ - 1] + H;
W.grid = { x0: GX0, x1: GX1, z0: GZ0, z1: GZ1 };
const ARC = 40, SIDE = [16, 18, 46, 18]; // N, E, S, W base margins
const LN = GX1 - GX0, LE = GZ1 - GZ0;
const CIRCUIT_X = W.xs[6];
const U_S0 = LN + ARC + LE + ARC; // where the south side starts (from the east end)
const FEAT = [
  { u: U_S0 + 70, w: 9, amp: 92 },          // lighthouse point
  { u: U_S0 + LN + ARC + LE - 70, w: 34, amp: -9 }, // rocky cove, west side near the top
  { u: LN * 0.55, w: 40, amp: 26 },          // north headland
  { u: LN + ARC + LE * 0.25, w: 30, amp: -4 }, // marina bay
];
const smooth = (t) => t * t * (3 - 2 * t);
function marginAt(u, base, grow) {
  let m = base + 4 * Math.sin(u * 0.031 + 1) + 2.5 * Math.sin(u * 0.077 + 2) + 1.5 * Math.sin(u * 0.19);
  if (u < LN) m += 166 * (1 - smooth(clamp((Math.abs(GX0 + u - CIRCUIT_X) - 101) / 51, 0, 1)));
  for (const f of FEAT) { const d = u - f.u; m += f.amp * Math.exp(-(d * d) / (2 * f.w * f.w)); }
  return Math.max(11, m) + grow;
}
function coastPts(grow) {
  const pts = [], step = 4;
  const sides = [
    [GX0, GZ0, 1, 0, LN, 0, -1], // north, walking east, normal up (-z)
    [GX1, GZ0, 0, 1, LE, 1, 0],  // east
    [GX1, GZ1, -1, 0, LN, 0, 1], // south
    [GX0, GZ1, 0, -1, LE, -1, 0], // west
  ];
  let u = 0;
  for (let si = 0; si < 4; si++) {
    const [x0, z0, dx, dz, len, nx, nz] = sides[si];
    for (let t = 0; t < len; t += step, u += step) {
      const m = marginAt(u, SIDE[si], grow);
      pts.push([x0 + dx * t + nx * m, z0 + dz * t + nz * m]);
    }
    // rounded corner: normal swings from this side's to the next side's
    const cx = x0 + dx * len, cz = z0 + dz * len, [, , , , , nx2, nz2] = sides[(si + 1) % 4];
    const a0 = Math.atan2(nz, nx); let a1 = Math.atan2(nz2, nx2); if (a1 < a0) a1 += Math.PI * 2;
    for (let k = 0; k < 10; k++, u += ARC / 10) {
      const f = k / 10, a = a0 + (a1 - a0) * f;
      const m = marginAt(u, SIDE[si] + (SIDE[(si + 1) % 4] - SIDE[si]) * smooth(f), grow);
      pts.push([cx + Math.cos(a) * m, cz + Math.sin(a) * m]);
    }
  }
  return pts;
}
W.coast = coastPts(0);
// the islet: a round blob offshore to the north-east
W.islet = (() => { const cx = GX1 + 62, cz = GZ0 + 70, pts = []; for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2, r = 15 + 3 * Math.sin(a * 3 + 1) + 2 * Math.sin(a * 5); pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } return { cx, cz, pts }; })();
// the pier: straight out from the south beach
{
  const px = (GX0 + GX1) / 2 - 95;
  let cz = GZ1 + 40; for (const [x, z] of W.coast) if (z > GZ1 && Math.abs(x - px) < 3) cz = z;
  W.pier = { x0: px - 3.5, x1: px + 3.5, z0: cz - 6, z1: cz + 62 };
}
{
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (const [x, z] of [...W.coast, ...W.islet.pts, [W.pier.x1, W.pier.z1]]) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  W.land = { minX: a, maxX: b, minZ: c, maxZ: d };
}
W.docks = [W.pier];
export function onPier(x, z) { return W.docks.some((p) => x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1); }
W.aabbs = []; W.hash = new Map(); W.blocks = []; W.pois = []; W.spots = []; W.lotSpots = []; W.emissive = [];
W.wnodes = []; W.tlights = []; W.beach = null; W.landmarks = {};
export const DIRS = { E: [1, 0], W: [-1, 0], N: [0, -1], S: [0, 1] };
export const OPP = { E: 'W', W: 'E', N: 'S', S: 'N' };
export const axisOf = (di) => (di !== 0 ? 'EW' : 'NS');

// ---------- road nodes ----------
W.nodes = [];
for (let i = 0; i < W.NX; i++) for (let j = 0; j < W.NZ; j++) {
  W.nodes.push({ id: W.nodes.length, i, j, x: W.xs[i], z: W.zs[j], arms: { E: i < W.NX - 1, W: i > 0, N: j > 0, S: j < W.NZ - 1 }, light: null, q: {} });
}
export const node = (i, j) => (i >= 0 && j >= 0 && i < W.NX && j < W.NZ ? W.nodes[i * W.NZ + j] : null);
export function neighbor(n, d) { const [di, dj] = DIRS[d]; return n.arms[d] ? node(n.i + di, n.j + dj) : null; }
export function dirBetween(a, b) { const di = Math.sign(b.i - a.i), dj = Math.sign(b.j - a.j); return di > 0 ? 'E' : di < 0 ? 'W' : dj > 0 ? 'S' : 'N'; }

// districts (rows = z, columns = x)
const PLAN = [
  ['ind', 'ind', 'ind', 'houses', 'down', 'down', 'down', 'houses', 'houses', 'park'],
  ['ind', 'trailers', 'park', 'park', 'down', 'down', 'down', 'houses', 'houses', 'houses'],
  ['houses', 'houses', 'park', 'park', 'shops', 'down', 'shops', 'houses', 'motel', 'houses'],
  ['shops', 'shops', 'gas', 'shops', 'police', 'shops', 'shops', 'shops', 'gas', 'shops'],
  ['shops', 'motel', 'shops', 'parking', 'shops', 'hospital', 'shops', 'parking', 'shops', 'shops'],
  ['houses', 'houses', 'park', 'houses', 'houses', 'houses', 'trailers', 'houses', 'houses', 'houses'],
  ['houses', 'trailers', 'park', 'houses', 'houses', 'park', 'houses', 'houses', 'ind', 'ind'],
  ['houses', 'houses', 'houses', 'houses', 'trailers', 'houses', 'houses', 'houses', 'ind', 'ind'],
];
// cell rectangles [ci0, cj0, ci1, cj1] that become one big block (the roads inside them go away)
const MERGES = [[2, 1, 3, 2], [0, 0, 1, 0], [2, 5, 2, 6], [8, 6, 9, 7]];
for (const [a, b, c, d] of MERGES) {
  for (let i = a; i <= c; i++) for (let j = b; j <= d; j++) {
    if (i < c) { node(i + 1, j).arms.S = false; node(i + 1, j + 1).arms.N = false; }
    if (j < d) { node(i, j + 1).arms.E = false; node(i + 1, j + 1).arms.W = false; }
  }
}
for (const n of W.nodes) {
  const deg = Object.values(n.arms).filter(Boolean).length;
  n.deg = deg;
  if (deg >= 3) n.light = { off: (n.i * 7 + n.j * 11) % 24 };
}
// traffic light: 9s green, 2s yellow, 1s all red, per axis
export function lightState(n, axis, time = G.time) {
  if (!n || !n.light) return 'G';
  const t = (time + n.light.off) % 24;
  if (axis === 'EW') return t < 9 ? 'G' : t < 11 ? 'Y' : 'R';
  return t < 12 ? 'R' : t < 21 ? 'G' : t < 23 ? 'Y' : 'R';
}

// ---------- blocks ----------
W.cellBlock = [];
for (let ci = 0; ci < W.NX - 1; ci++) W.cellBlock.push(new Array(W.NZ - 1).fill(null));
function makeBlock(ci0, cj0, ci1, cj1) {
  const b = {
    id: W.blocks.length, ci0, cj0, ci1, cj1, type: PLAN[cj0][ci0],
    minX: W.xs[ci0] + H, maxX: W.xs[ci1 + 1] - H, minZ: W.zs[cj0] + H, maxZ: W.zs[cj1 + 1] - H, wn: [],
  };
  b.cx = (b.minX + b.maxX) / 2; b.cz = (b.minZ + b.maxZ) / 2;
  b.ring = { x0: b.minX + 1.5, x1: b.maxX - 1.5, z0: b.minZ + 1.5, z1: b.maxZ - 1.5 };
  b.rw = b.ring.x1 - b.ring.x0; b.rh = b.ring.z1 - b.ring.z0; b.per = 2 * (b.rw + b.rh);
  for (let i = ci0; i <= ci1; i++) for (let j = cj0; j <= cj1; j++) W.cellBlock[i][j] = b;
  W.blocks.push(b);
  return b;
}
for (const [a, b, c, d] of MERGES) makeBlock(a, b, c, d);
for (let cj = 0; cj < W.NZ - 1; cj++) for (let ci = 0; ci < W.NX - 1; ci++) if (!W.cellBlock[ci][cj]) makeBlock(ci, cj, ci, cj);

function cellIndex(arr, v) { for (let k = arr.length - 2; k >= 0; k--) if (v >= arr[k]) return k; return -1; }
export function blockAt(x, z) {
  const ci = cellIndex(W.xs, x), cj = cellIndex(W.zs, z);
  if (ci < 0 || cj < 0 || ci >= W.NX - 1 || cj >= W.NZ - 1) return null;
  const b = W.cellBlock[ci][cj];
  return x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ ? b : null;
}
export function groundY(x, z) {
  const r = onRunway(x, z);
  return r ? rampHeight(r, x, z) : blockAt(x, z) ? 0.25 : onPier(x, z) ? 0.45 : 0;
}
// land mask lookups (filled in by shoreField)
export function isLand(x, z) {
  const M = W.mask; if (!M) return true;
  const i = Math.floor(x - M.x0), j = Math.floor(z - M.z0);
  if (i < 0 || j < 0 || i >= M.w || j >= M.h) return false;
  return M.D[j * M.w + i] === 0;
}
export function shoreDist(x, z) {
  const M = W.mask; if (!M) return 0;
  const i = Math.floor(x - M.x0), j = Math.floor(z - M.z0);
  if (i < 0 || j < 0 || i >= M.w || j >= M.h) return 99;
  return M.D[j * M.w + i];
}
// which way is land from here (for currents and for pushing things ashore)
export function toShore(x, z) {
  const e = 2, gx = shoreDist(x + e, z) - shoreDist(x - e, z), gz = shoreDist(x, z + e) - shoreDist(x, z - e), l = Math.hypot(gx, gz) || 1;
  return [-gx / l, -gz / l];
}
// what the ground is made of, for tyre grip
const GRASS = { x0: GX0 - 4, x1: GX1 + 4, z0: GZ0 - 4, z1: GZ1 + 3 };
export function surfaceAt(x, z) {
  if (onPier(x, z)) return 'wood';
  if (!isLand(x, z)) return 'water';
  const circuit = circuitSurface(W.circuit, x, z);
  if (circuit) return circuit;
  if (x > GX0 && x < GX1 && z > GZ0 && z < GZ1) { const b = blockAt(x, z); return !b ? 'road' : b.type === 'park' ? 'grass' : 'pave'; }
  if (x > GRASS.x0 && x < GRASS.x1 && z > GRASS.z0 && z < GRASS.z1) return 'grass';
  return 'sand';
}
G.fn.surfaceAt = surfaceAt; G.fn.isLand = isLand; G.fn.shoreDist = shoreDist; G.fn.toShore = toShore;
G.fn.groundY = groundY;
export function nearestBlock(x, z) {
  let best = null, bd = 1e9;
  for (const b of W.blocks) {
    const dx = Math.max(b.minX - x, 0, x - b.maxX), dz = Math.max(b.minZ - z, 0, z - b.maxZ), d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}
export function onRoad(x, z) {
  const L = W.land;
  if (x < W.xs[0] - H || x > W.xs[W.NX - 1] + H || z < W.zs[0] - H || z > W.zs[W.NZ - 1] + H) return false;
  void L; return !blockAt(x, z);
}

// ---------- sidewalk ring math ----------
export function ringParam(b, x, z) {
  const r = b.ring, w = b.rw, h = b.rh;
  const cx = clamp(x, r.x0, r.x1), cz = clamp(z, r.z0, r.z1);
  const c = [
    [Math.abs(z - r.z0) + Math.abs(x - cx), cx - r.x0],
    [Math.abs(x - r.x1) + Math.abs(z - cz), w + (cz - r.z0)],
    [Math.abs(z - r.z1) + Math.abs(x - cx), w + h + (r.x1 - cx)],
    [Math.abs(x - r.x0) + Math.abs(z - cz), 2 * w + h + (r.z1 - cz)],
  ];
  c.sort((a, b2) => a[0] - b2[0]);
  return c[0][1];
}
export function ringPoint(b, t) {
  const r = b.ring, w = b.rw, h = b.rh;
  t = ((t % b.per) + b.per) % b.per;
  if (t <= w) return { x: r.x0 + t, z: r.z0 };
  if (t <= w + h) return { x: r.x1, z: r.z0 + (t - w) };
  if (t <= 2 * w + h) return { x: r.x1 - (t - w - h), z: r.z1 };
  return { x: r.x0, z: r.z1 - (t - 2 * w - h) };
}
export const ringFwd = (b, t0, t1) => (((t1 - t0) % b.per) + b.per) % b.per;
export function ringPath(b, t0, t1) {
  const fwd = ringFwd(b, t0, t1), back = b.per - fwd, out = [];
  const corners = [0, b.rw, b.rw + b.rh, 2 * b.rw + b.rh];
  if (fwd <= back) {
    const cs = corners.map((c) => ({ c, d: ringFwd(b, t0, c) })).filter((o) => o.d > 0.01 && o.d < fwd - 0.01).sort((a, c) => a.d - c.d);
    for (const o of cs) out.push(ringPoint(b, o.c));
  } else {
    const cs = corners.map((c) => ({ c, d: ringFwd(b, c, t0) })).filter((o) => o.d > 0.01 && o.d < back - 0.01).sort((a, c) => a.d - c.d);
    for (const o of cs) out.push(ringPoint(b, o.c));
  }
  out.push(ringPoint(b, t1));
  return out;
}
function ringNeighbors(b, t) {
  const list = b.wn;
  let next = null, prev = null, dn = 1e9, dp = 1e9;
  for (const w of list) {
    const f = ringFwd(b, t, w.t), bk = ringFwd(b, w.t, t);
    if (f < dn) { dn = f; next = w; }
    if (bk < dp) { dp = bk; prev = w; }
  }
  return [[next, dn], [prev, dp]];
}

// ---------- sidewalk graph ----------
function buildWalkGraph() {
  for (const n of W.nodes) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    if (!n.deg) continue;
    const x = n.x + sx * (H + 1.5), z = n.z + sz * (H + 1.5), b = blockAt(x, z);
    if (!b) continue;
    const w = { id: W.wnodes.length, x, z, b, t: ringParam(b, x, z), links: [], n };
    n.q[sx + ',' + sz] = w; b.wn.push(w); W.wnodes.push(w);
  }
  for (const b of W.blocks) {
    b.wn.sort((a, c) => a.t - c.t);
    for (let k = 0; k < b.wn.length; k++) {
      const a = b.wn[k], c = b.wn[(k + 1) % b.wn.length];
      if (a === c) continue;
      const d = ringFwd(b, a.t, c.t);
      a.links.push({ to: c, cost: d, cross: null }); c.links.push({ to: a, cost: d, cross: null });
    }
  }
  const link = (n, q1, q2, axis) => {
    const a = n.q[q1], c = n.q[q2]; if (!a || !c || a.b === c.b) return;
    const cross = { n, axis };
    a.links.push({ to: c, cost: W.RW + 3, cross }); c.links.push({ to: a, cost: W.RW + 3, cross });
  };
  for (const n of W.nodes) {
    if (n.arms.E) link(n, '1,-1', '1,1', 'NS');
    if (n.arms.W) link(n, '-1,-1', '-1,1', 'NS');
    if (n.arms.N) link(n, '-1,-1', '1,-1', 'EW');
    if (n.arms.S) link(n, '-1,1', '1,1', 'EW');
  }
}

// Plan a walk from (x,z) to a point of interest. Returns waypoints [{x,z,cross}]
export function walkRoute(x, z, poi) {
  const sb = blockAt(x, z) || nearestBlock(x, z);
  const st = ringParam(sb, x, z), sp = ringPoint(sb, st);
  const out = [{ x: sp.x, z: sp.z, cross: null }];
  const finish = (b, t) => { for (const p of ringPath(b, t, poi.t)) out.push({ x: p.x, z: p.z, cross: null }); out.push({ x: poi.x, z: poi.z, cross: null, door: true }); return out; };
  if (sb === poi.b) return finish(sb, st);
  // dijkstra over sidewalk nodes
  const N = W.wnodes.length, dist = new Float64Array(N).fill(1e9), prev = new Array(N).fill(null), done = new Uint8Array(N);
  for (const [w, d] of ringNeighbors(sb, st)) if (w && d < dist[w.id]) { dist[w.id] = d; prev[w.id] = { from: null }; }
  const goals = new Map(); for (const [w, d] of ringNeighbors(poi.b, poi.t)) if (w) goals.set(w.id, d);
  let best = null, bestCost = 1e9;
  for (;;) {
    let u = -1, ud = 1e9;
    for (let i = 0; i < N; i++) if (!done[i] && dist[i] < ud) { ud = dist[i]; u = i; }
    if (u < 0 || ud >= bestCost) break;
    done[u] = 1;
    if (goals.has(u) && ud + goals.get(u) < bestCost) { bestCost = ud + goals.get(u); best = u; }
    for (const l of W.wnodes[u].links) {
      const nd = ud + l.cost;
      if (nd < dist[l.to.id]) { dist[l.to.id] = nd; prev[l.to.id] = { from: u, cross: l.cross }; }
    }
  }
  if (best === null) return finish(sb, st);
  const chain = [];
  for (let u = best; u !== null && u !== undefined; u = prev[u].from) chain.unshift({ w: W.wnodes[u], cross: prev[u].cross || null });
  // first node: walk along the start ring to it
  const first = chain[0].w;
  for (const p of ringPath(sb, st, first.t)) out.push({ x: p.x, z: p.z, cross: null });
  for (let k = 1; k < chain.length; k++) {
    const a = chain[k - 1].w, c = chain[k].w;
    if (chain[k].cross) { out[out.length - 1].cross = chain[k].cross; out.push({ x: c.x, z: c.z, cross: null }); }
    else for (const p of ringPath(a.b, a.t, c.t)) out.push({ x: p.x, z: p.z, cross: null });
  }
  return finish(poi.b, chain[chain.length - 1].w.t);
}

// ---------- road routing ----------
export function roadRoute(from, prev, to) {
  const N = W.nodes.length, dist = new Float64Array(N).fill(1e9), pr = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  dist[from.id] = 0;
  for (;;) {
    let u = -1, ud = 1e9;
    for (let i = 0; i < N; i++) if (!done[i] && dist[i] < ud) { ud = dist[i]; u = i; }
    if (u < 0) break;
    if (u === to.id) break;
    done[u] = 1;
    const n = W.nodes[u];
    for (const d of ['E', 'W', 'N', 'S']) {
      const m = neighbor(n, d); if (!m) continue;
      if (u === from.id && prev && m === prev) continue;
      const nd = ud + Math.hypot(m.x - n.x, m.z - n.z) + (m.light ? 6 : 0);
      if (nd < dist[m.id]) { dist[m.id] = nd; pr[m.id] = u; }
    }
  }
  if (dist[to.id] >= 1e9) return null;
  const out = []; for (let u = to.id; u >= 0; u = pr[u]) out.unshift(W.nodes[u]);
  return out;
}
export function nearestNode(x, z) {
  let best = null, bd = 1e9;
  for (const n of W.nodes) { if (!n.deg) continue; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } }
  return best;
}

// ---------- collision hash ----------
const CELL = 16;
const hk = (cx, cz) => (cx + 500) * 1000 + (cz + 500);
export function addAABB(minX, maxX, minZ, maxZ, h) {
  const b = { minX, maxX, minZ, maxZ, h, _q: 0 };
  W.aabbs.push(b);
  for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
    for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
      const k = hk(cx, cz); let a = W.hash.get(k); if (!a) W.hash.set(k, (a = [])); a.push(b);
    }
  return b;
}
let qid = 0;
export function removeAABB(b) {
  const i = W.aabbs.indexOf(b); if (i >= 0) W.aabbs.splice(i, 1);
  for (let cx = Math.floor(b.minX / CELL); cx <= Math.floor(b.maxX / CELL); cx++)
    for (let cz = Math.floor(b.minZ / CELL); cz <= Math.floor(b.maxZ / CELL); cz++) {
      const a = W.hash.get(hk(cx, cz)); if (!a) continue; const k = a.indexOf(b); if (k >= 0) a.splice(k, 1);
    }
}
export function nearAABBs(x, z, r) {
  qid++; const out = [];
  const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL);
  for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
    const a = W.hash.get(hk(cx, cz)); if (!a) continue;
    for (const b of a) if (b._q !== qid) { b._q = qid; out.push(b); }
  }
  return out;
}
export function circleVsWorld(p, r, cb, smash, bottom = -Infinity) {
  for (const b of nearAABBs(p.x, p.z, r)) {
    if (b.h <= bottom) continue;
    if (b.breakable && smash && smash.speed > 3) {
      const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
      if ((p.x - cx) ** 2 + (p.z - cz) ** 2 < r * r) { smashProp(b, smash.vx, smash.vz); if (smash.hit) smash.hit(); continue; }
    }
    const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    let nx, nz, pen;
    if (d2 < 1e-8) {
      const l = p.x - b.minX, rr = b.maxX - p.x, t = p.z - b.minZ, bt = b.maxZ - p.z, m = Math.min(l, rr, t, bt);
      if (m === l) { nx = -1; nz = 0; pen = l + r; } else if (m === rr) { nx = 1; nz = 0; pen = rr + r; }
      else if (m === t) { nx = 0; nz = -1; pen = t + r; } else { nx = 0; nz = 1; pen = bt + r; }
    } else { const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; pen = r - d; }
    p.x += nx * pen; p.z += nz * pen;
    if (cb) cb(nx, nz, pen, b);
  }
  void cb;
}
export function pointInBuilding(x, z, y = 1) {
  for (const b of nearAABBs(x, z, 0.01)) if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && y < b.h) return b;
  return null;
}
export function lineOfSight(x0, z0, x1, z1, y = 1.4) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 1.5);
  for (let k = 1; k < n; k++) { const t = k / n; if (pointInBuilding(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, y)) return false; }
  return true;
}

// ---------- static instanced props ----------
const PROPS = [], ROOFS = [], POOLS = [], LAMPHEADS = [];
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
let BRK = null, AUTO_SOLID = true;
function prop(x, y, z, sx, sy, sz, color, ry = 0, rx = 0, collide = false) {
  PROPS.push([x, y + sy / 2, z, sx, sy, sz, color, ry, rx]);
  const ex = ry ? Math.max(sx, sz) / 2 : sx / 2, ez = ry ? Math.max(sx, sz) / 2 : sz / 2;
  if (BRK) { BRK.ids.push(PROPS.length - 1); BRK.minX = Math.min(BRK.minX, x - ex); BRK.maxX = Math.max(BRK.maxX, x + ex); BRK.minZ = Math.min(BRK.minZ, z - ez); BRK.maxZ = Math.max(BRK.maxZ, z + ez); BRK.h = Math.max(BRK.h, y + sy); return; }
  // anything standing on the ground that's more than shin height is solid
  if (collide || (AUTO_SOLID && y <= 0.6 && y > -0.3 && sy >= 0.45 && sx >= 0.1 && sz >= 0.1 && sx < 14 && sz < 14)) addAABB(x - ex, x + ex, z - ez, z + ez, y + sy);
}
// small things a car can plough through: they go flying instead of stopping you
function breakable(kind, fn) {
  BRK = { kind, ids: [], minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, h: 0 };
  fn();
  const b = BRK; BRK = null;
  if (b.ids.length) addAABB(b.minX, b.maxX, b.minZ, b.maxZ, b.h).breakable = b;
}
let propMesh = null;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), dmats = new Map();
W.debris = []; W.fountains = []; W.phones = []; W.anims = [];
export function smashProp(b, vx, vz) {
  removeAABB(b);
  const br = b.breakable;
  for (const id of br.ids) {
    const [x, y, z, sx, sy, sz, color, ry] = PROPS[id];
    propMesh.setMatrixAt(id, ZERO);
    let mat = dmats.get(color); if (!mat) dmats.set(color, (mat = toon(color)));
    const m = new THREE.Mesh(BOX, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; scene.add(m);
    W.debris.push({ m, vx: vx * (0.5 + Math.random() * 0.5) + (Math.random() - 0.5) * 5, vy: 3 + Math.random() * 5, vz: vz * (0.5 + Math.random() * 0.5) + (Math.random() - 0.5) * 5, sx: (Math.random() - 0.5) * 10, sz: (Math.random() - 0.5) * 10, h: Math.min(sx, sy, sz) / 2, life: 30 });
  }
  propMesh.instanceMatrix.needsUpdate = true;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  if (br.kind === 'phone') W.phones = W.phones.filter((p) => Math.hypot(p.x - cx, p.z - cz) > 1);
  if (br.kind === 'hydrant') W.fountains.push({ x: cx, z: cz, t: 10 });
  if (br.kind === 'phone' || br.kind === 'news') for (let k = 0; k < 8; k++) particle(cx, 1, cz, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, 0.6, 0.12, '#cfefff', { g: 20, bounce: 0.3 });
  sfx(br.kind === 'planter' || br.kind === 'umbrella' || br.kind === 'mail' ? 'wood' : 'clang', cx, cz); if (br.kind === 'phone') sfx('glass', cx, cz);
}
function updateDebris(dt) {
  for (let i = W.debris.length - 1; i >= 0; i--) {
    const d = W.debris[i], m = d.m;
    d.vy -= 25 * dt; m.position.x += d.vx * dt; m.position.y += d.vy * dt; m.position.z += d.vz * dt;
    if (d.vy !== 0 || d.vx !== 0) { m.rotation.x += d.sx * dt; m.rotation.z += d.sz * dt; }
    const gy = groundY(m.position.x, m.position.z) + d.h;
    if (m.position.y < gy) {
      m.position.y = gy;
      if (Math.abs(d.vy) > 2) { d.vy = -d.vy * 0.3; d.vx *= 0.6; d.vz *= 0.6; d.sx *= 0.5; d.sz *= 0.5; }
      else { d.vy = 0; d.vx *= 0.85; d.vz *= 0.85; d.sx *= 0.8; d.sz *= 0.8; if (Math.abs(d.vx) < 0.05) d.vx = d.vz = 0; }
    }
    if ((d.life -= dt) <= 0) { scene.remove(m); W.debris.splice(i, 1); }
  }
  for (let i = W.fountains.length - 1; i >= 0; i--) {
    const f = W.fountains[i]; f.t -= dt;
    for (let k = 0; k < 3; k++) particle(f.x, 0.6, f.z, (Math.random() - 0.5) * 1.6, 9 + Math.random() * 4, (Math.random() - 0.5) * 1.6, 1.1, 0.22, '#bfe8ff', { g: 18, c1: '#7cc6e8' });
    if (f.t <= 0) W.fountains.splice(i, 1);
  }
  for (const a of W.anims) a(dt);
}
function flat(x, z, sx, sz, color, y = 0.26, ry = 0) { PROPS.push([x, y, z, sx, 0.02, sz, color, ry, 0]); }
function finishInstanced(list, geo, mat, cast) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  list.forEach(([x, y, z, sx, sy, sz, color, ry, rx], i) => {
    _q.setFromEuler(_e.set(rx || 0, ry || 0, 0, 'YXZ'));
    _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
    m.setMatrixAt(i, _m); m.setColorAt(i, _c.set(color));
  });
  m.count = list.length; m.castShadow = cast; m.receiveShadow = true;
  scene.add(m); return m;
}

// trees made of boxes
function palm(x, z, r, hgt) {
  const y0 = groundY(x, z), h = hgt || 5 + r() * 2.5, seg = 7, lean = (r() - 0.5) * 0.12, ld = r() * 6.28;
  let tx = x, tz = z;
  for (let k = 0; k < seg; k++) {
    const y = y0 + (k / seg) * h;
    tx += Math.cos(ld) * lean * (k * 0.3); tz += Math.sin(ld) * lean * (k * 0.3);
    prop(tx, y, tz, 0.42 - k * 0.025, h / seg + 0.02, 0.42 - k * 0.025, k % 2 ? '#8f6c45' : '#7a5a3a');
  }
  const top = y0 + h;
  const n = 7 + ((r() * 2) | 0);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + r() * 0.3, c1 = Math.cos(a), s1 = Math.sin(a);
    const g = k % 2 ? '#3f8f3a' : '#4fa244';
    prop(tx + s1 * 0.9, top - 0.05, tz + c1 * 0.9, 0.55, 0.1, 1.9, g, a, -0.25);
    prop(tx + s1 * 2.4, top - 0.55, tz + c1 * 2.4, 0.5, 0.1, 1.6, '#2f7a36', a, 0.45);
  }
  prop(tx, top - 0.3, tz, 0.5, 0.5, 0.5, '#6b4a22');
  prop(x, y0, z, 0.01, 0.01, 0.01, '#000');
}
function bushTree(x, z, r, s = 1) {
  const y0 = groundY(x, z);
  prop(x, y0, z, 0.4 * s, 2 * s, 0.4 * s, '#6f5236');
  const greens = ['#3f8f3a', '#4fa244', '#2f7a36', '#5db04a'];
  for (let k = 0; k < 4; k++) {
    const ox = (r() - 0.5) * 1.6 * s, oz = (r() - 0.5) * 1.6 * s, sz = (1.4 + r() * 0.8) * s;
    prop(x + ox, y0 + 1.6 * s + r() * 0.8 * s, z + oz, sz, sz * 0.8, sz, greens[k], r() * 3);
  }
}
function hedge(x, z, sx, sz) { prop(x, 0.26, z, sx, 0.9, sz, '#3b7d3a'); }

// ---------- buildings ----------
function facMat(f) {
  const m = toon('#ffffff', { map: f.map, emissive: new THREE.Color('#ffffff'), emissiveMap: f.emap, emissiveIntensity: 0 });
  W.emissive.push(m); return m;
}
const R = mulberry32(2024);
function building(cx, cz, w, d, h, o) {
  const fx = S.makeFacade(d, h, o, R), fz = S.makeFacade(w, h, o, R);
  const roof = toon(o.roof || S.shade(o.wall, 0.78));
  const mx = facMat(fx), mz = facMat(fz);
  const m = new THREE.Mesh(BOX, [mx, mx, roof, roof, mz, mz]);
  m.scale.set(w, h, d); m.position.set(cx, h / 2 + 0.25, cz);
  m.castShadow = true; m.receiveShadow = true;
  scene.add(m);
  addAABB(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, h + 0.25);
  if (o.parapet !== false && !o.pitched) {
    const pc = S.shade(o.wall, 0.9), y = h + 0.25;
    prop(cx, y, cz - d / 2 + 0.15, w, 0.45, 0.3, pc); prop(cx, y, cz + d / 2 - 0.15, w, 0.45, 0.3, pc);
    prop(cx - w / 2 + 0.15, y, cz, 0.3, 0.45, d, pc); prop(cx + w / 2 - 0.15, y, cz, 0.3, 0.45, d, pc);
    if (w > 6 && d > 6) {
      prop(cx + (R() - 0.5) * w * 0.5, y, cz + (R() - 0.5) * d * 0.5, 2, 1.1, 1.6, '#a3a3b0');
      if (R() < 0.5) prop(cx + (R() - 0.5) * w * 0.5, y, cz + (R() - 0.5) * d * 0.5, 1.2, 0.8, 1.2, '#8a8a96');
    }
  }
  return m;
}
function hipRoof(cx, cz, w, d, baseY, color) {
  const rh = 1.8 + R() * 0.9;
  ROOFS.push([cx, baseY + rh / 2, cz, (w / 2 / 0.707) * 1.1, rh, (d / 2 / 0.707) * 1.1, color, Math.PI / 4, 0]);
  return rh;
}
function signBoard(x, y, z, text, bg, fg, scale = 0.17) {
  const s = S.makeSign(text, bg, fg);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w * scale, s.h * scale), new THREE.MeshBasicMaterial({ map: s.t }));
  m.position.set(x, y, z + 0.21); scene.add(m);
  prop(x, y - (s.h * scale) / 2 - 0.15, z, s.w * scale + 0.3, s.h * scale + 0.3, 0.4, '#2a2233');
  return m;
}
function addPoi(kind, x, z, face = 0, b) {
  b = b || blockAt(x, z) || nearestBlock(x, z);
  const t = ringParam(b, x, z), p = ringPoint(b, t);
  const poi = { kind, x, z, b, t, ax: p.x, az: p.z, face, users: 0 };
  W.pois.push(poi); return poi;
}
function lamp(x, z, dx, dz) {
  prop(x, 0.25, z, 0.28, 5.6, 0.28, '#3a3644');
  prop(x + dx * 0.8, 5.65, z + dz * 0.8, Math.abs(dx) * 1.6 + 0.25, 0.2, Math.abs(dz) * 1.6 + 0.25, '#3a3644');
  LAMPHEADS.push([x + dx * 1.5, 5.6, z + dz * 1.5, 0.7, 0.25, 0.7, '#fff2c0', 0, 0]);
  POOLS.push([x + dx * 2, 0.3, z + dz * 2]);
}

const PASTEL = ['#f6e7c1', '#cfe8e0', '#f2c6c2', '#c9d6f0', '#f7f3e8', '#e8d5f2', '#ffe0a8', '#bfe3c0', '#ffd1b3', '#d7f0f7'];
const ROOFC = ['#b5533c', '#7a5c48', '#5f6b7a', '#c46a4a', '#8a4a3a', '#d4875a'];
const SHOPWALL = ['#f4a261', '#e76f51', '#2a9d8f', '#e9c46a', '#f1faee', '#ff99c8', '#a0c4ff', '#ffd6a5', '#caffbf', '#bdb2ff'];
const TOWER = ['#8aa4b8', '#c2b8a3', '#d9d9d9', '#7f8fa6', '#b8a089', '#a3b8a8', '#e3d5c5'];
let shopDeck = [], towerK = 0;
const TOWERNAMES = ['BANK', 'HOTEL', 'CASINO', 'OFFICES', 'CONDOS', 'BANK', 'TOWER', 'CLUB'];
function nextShopName() {
  if (!shopDeck.length) {
    shopDeck = [...SHOPNAMES, 'GUNS', 'GUNS', 'AUTO'];
    for (let i = shopDeck.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [shopDeck[i], shopDeck[j]] = [shopDeck[j], shopDeck[i]]; }
  }
  return shopDeck.pop();
}
const SHOPNAMES = ['DINER', 'BAIT+TACKLE', 'LIQUOR', 'SURF', 'PAWN', 'TACOS', 'LAUNDRY', 'BAR', 'AUTO', 'PIZZA', 'NAILS', 'ARCADE', 'GYM', 'TATTOO', 'BURGERS', 'PHARMACY', 'DONUTS', 'CAFE', 'VIDEO', 'KARAOKE', 'MARKET', 'BOUTIQUE'];
const SIGNCOL = [['#ff2e63', '#fff3b0'], ['#08d9d6', '#1a1a2e'], ['#ffde59', '#c1121f'], ['#2b2d42', '#7dff8a'], ['#5a189a', '#ffd6ff'], ['#f15bb5', '#fee440'], ['#003049', '#fcbf49']];
const CAR_COLS = ['#e63946', '#f1faee', '#264653', '#e9c46a', '#3a3a3a', '#457b9d', '#9b2226', '#8ecae6', '#ffffff', '#6c757d'];

function inner(b) { return { x0: b.minX + W.SW, x1: b.maxX - W.SW, z0: b.minZ + W.SW, z1: b.maxZ - W.SW }; }

function buildHouses(b) {
  const I = inner(b), midZ = (I.z0 + I.z1) / 2;
  for (const row of [{ front: I.z0, dir: -1 }, { front: I.z1, dir: 1 }]) {
    const depth = Math.abs(row.front - midZ);
    let x = I.x0; const lots = [];
    while (I.x1 - x >= 10) { let w = Math.min(I.x1 - x, 12 + R() * 4); if (I.x1 - (x + w) < 10) w = I.x1 - x; lots.push([x, x + w]); x += w; }
    lots.forEach(([lx0, lx1], li) => {
      const lw = lx1 - lx0;
      const hw = Math.min(lw - 4, 7 + R() * 2.5), hd = Math.min(depth - 6.5, 6.5 + R() * 2);
      const setback = 3 + R() * 1.5;
      const hz = row.front - row.dir * (setback + hd / 2);
      const left = R() < 0.5;
      const hx = left ? lx1 - 0.8 - hw / 2 : lx0 + 0.8 + hw / 2;
      const two = R() < 0.25, h = two ? 6.2 : 3.4 + R() * 0.6;
      building(hx, hz, hw, hd, h, { wall: PASTEL[(R() * PASTEL.length) | 0], win: '#5b7fa8', style: 'house', lit: 0.5, pitched: true });
      hipRoof(hx, hz, hw, hd, h + 0.25, ROOFC[(R() * ROOFC.length) | 0]);
      // driveway + car
      const dxw = left ? lx0 + 1.9 : lx1 - 1.9, L = setback + hd * 0.7;
      flat(dxw, row.front - row.dir * (L / 2), 3, L, '#c9c4b8', 0.265);
      if (R() < 0.6) W.lotSpots.push({ x: dxw, z: row.front - row.dir * (L * 0.5), a: row.dir < 0 ? 0 : Math.PI });
      // front path + door
      const dz = hz + row.dir * (hd / 2 + 0.7);
      flat(hx, (dz + row.front) / 2, 1.2, Math.abs(dz - row.front), '#d8d2c4', 0.264);
      addPoi('door', hx, dz, row.dir < 0 ? Math.PI : 0).it = { type: 'house', name: 'HOUSE' };
      prop(hx + (left ? -1.2 : 1.2), 0.25, row.front - row.dir * 0.4, 0.3, 1.1, 0.3, '#3a3a44');
      // backyard
      const backStart = hz - row.dir * (hd / 2), backLen = depth - setback - hd;
      if (backLen > 5 && R() < 0.5) {
        const pz = backStart - row.dir * (backLen / 2 + 0.3), pw = Math.min(lw - 4, 3.6), pl = Math.min(backLen - 2, 5);
        flat(hx, pz, pw + 0.8, pl + 0.8, '#e8e2d4', 0.262);
        flat(hx, pz, pw, pl, '#3fb5e0', 0.27);
      } else if (R() < 0.6) bushTree(hx + (R() - 0.5) * 3, backStart - row.dir * (backLen * 0.6), R, 0.8);
      if (li > 0) prop(lx0, 0.25, row.front - row.dir * (setback + hd * 0.5 + backLen * 0.5), 0.15, 1.0, backLen + hd * 0.4, '#e9e4d6', 0, 0, true);
      if (R() < 0.55) palm(left ? lx1 - 1.2 : lx0 + 1.2, row.front - row.dir * 1.2, R);
      else if (R() < 0.4) hedge((lx0 + lx1) / 2, row.front - row.dir * 0.6, lw - 4, 0.8);
    });
  }
}

function buildShops(b) {
  const I = inner(b);
  const front = b.cj0 === W.MAINJ - 1 ? 1 : -1;
  const zf = front > 0 ? I.z1 : I.z0;
  let x = I.x0 + 0.5;
  while (I.x1 - x > 7) {
    let w = Math.min(I.x1 - 0.5 - x, 9 + R() * 7); if (I.x1 - 0.5 - (x + w) < 7) w = I.x1 - 0.5 - x;
    const d = 11 + R() * 3, h = 4.5 + R() * 3.5;
    const bz = zf - front * d / 2, wall = SHOPWALL[(R() * SHOPWALL.length) | 0];
    building(x + w / 2, bz, w, d, h, { wall, win: '#4f7aa8', style: 'shop', stripe: R() < 0.5 ? S.shade(wall, 0.7) : null, lit: 0.6 });
    const [bg, fg] = SIGNCOL[(R() * SIGNCOL.length) | 0];
    const sname = nextShopName();
    signBoard(x + w / 2, h + 1.7, bz + d / 2 - 0.6, sname, bg, fg);
    if (front > 0) prop(x + w / 2, 2.8, zf + 1.0, w - 1, 0.3, 2.0, S.shade(wall, 0.8), 0, 0.25);
    addPoi('door', x + w / 2, zf + front * 0.8, front > 0 ? 0 : Math.PI).it = { type: 'shop', name: sname };
    x += w + 1;
  }
  // back lot
  const backZ = front > 0 ? I.z0 + 7 : I.z1 - 7;
  flat(b.cx, backZ, I.x1 - I.x0 - 2, 12, '#4a4952', 0.262);
  for (let k = -3; k <= 3; k++) {
    flat(b.cx + k * 4.6 + 2.3, backZ, 0.15, 5, '#dcd8cc', 0.27);
    if (R() < 0.45) W.lotSpots.push({ x: b.cx + k * 4.6, z: backZ, a: front > 0 ? Math.PI : 0 });
  }
  prop(I.x1 - 3, 0.25, backZ + front * 4.5, 3, 1.6, 1.6, '#3d6b45', 0, 0, true);
  // street furniture on the main street side
  const sz = front > 0 ? b.maxZ - 0.7 : b.minZ + 0.7;
  for (let k = 0; k < 2; k++) {
    const bx = b.minX + (b.maxX - b.minX) * (0.3 + k * 0.4);
    prop(bx, 0.25, sz, 2.2, 0.5, 0.6, '#7a5236');
    addPoi('bench', bx, sz - front * 0.9, front > 0 ? 0 : Math.PI);
  }
  if (R() < 0.6) {
    const bx = b.minX + 8;
    prop(bx, 0.25, sz - front * 0.2, 3.2, 0.1, 1.4, '#2a9d8f'); prop(bx, 2.5, sz - front * 0.2, 3.4, 0.15, 1.6, '#2a9d8f');
    prop(bx - 1.5, 0.25, sz - front * 0.2, 0.15, 2.4, 0.15, '#555'); prop(bx + 1.5, 0.25, sz - front * 0.2, 0.15, 2.4, 0.15, '#555');
    addPoi('bus', bx, sz - front * 0.9, front > 0 ? 0 : Math.PI);
  }
  for (let k = 0; k < 3; k++) palm(b.minX + 6 + k * ((b.maxX - b.minX - 12) / 2), front > 0 ? b.maxZ - 0.9 : b.minZ + 0.9, R, 4.5);
}

function buildDowntown(b) {
  const I = inner(b), w = I.x1 - I.x0, d = I.z1 - I.z0;
  const cols = 2, rows = d > 70 ? 2 : 1;
  const tw = (w - 8) / cols;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const td = rows === 2 ? (d - 14) / 2 - 2 : d * 0.62;
    const bx = I.x0 + 3 + tw / 2 + c * (tw + 2), bz = I.z0 + 2 + td / 2 + r * (td + 12);
    const h = 12 + R() * 16, ww = tw - R() * 4;
    building(bx, bz, ww, td, h, { wall: TOWER[(R() * TOWER.length) | 0], win: '#3f5f88', style: 'tower', lit: 0.55 });
    let tname = 'OFFICES';
    if (R() < 0.75) { const [bg, fg] = SIGNCOL[(R() * SIGNCOL.length) | 0]; tname = TOWERNAMES[towerK++ % TOWERNAMES.length]; signBoard(bx, h + 2.6, bz + td / 2 - 1, tname, bg, fg, 0.24); }
    addPoi('door', bx, bz + td / 2 + 0.8, 0).it = { type: 'tower', name: tname };
    flat(bx, bz + td / 2 + 2, 6, 3, '#d9d3c5', 0.264);
  }
  // plaza with fountain
  const fz = rows === 2 ? I.z0 + d / 2 + 1 : I.z1 - 6;
  flat(b.cx, fz, 18, 8, '#d9d3c5', 0.263);
  prop(b.cx, 0.25, fz, 5, 0.6, 5, '#bdb6a6'); flat(b.cx, fz, 4.2, 4.2, '#5ec8ee', 0.86); prop(b.cx, 0.8, fz, 0.6, 1.6, 0.6, '#cfc8b8');
  for (const sx of [-1, 1]) { prop(b.cx + sx * 6, 0.25, fz, 2.2, 0.5, 0.6, '#7a5236'); addPoi('bench', b.cx + sx * 6, fz + 0.9, 0); bushTree(b.cx + sx * 9, fz - 2.5, R, 0.8); }
}

function buildPark(b) {
  const I = inner(b);
  flat(b.cx, b.cz, I.x1 - I.x0, 2.4, '#e0cf9a', 0.264);
  flat(b.cx, b.cz, 2.4, I.z1 - I.z0, '#e0cf9a', 0.264);
  const px = b.cx + (I.x1 - I.x0) * 0.22, pz = b.cz - (I.z1 - I.z0) * 0.22;
  const pond = new THREE.Mesh(new THREE.CircleGeometry(8, 9).rotateX(-Math.PI / 2), toon('#3b9ad0'));
  pond.position.set(px, 0.275, pz); pond.scale.set(1.3, 1, 0.9); scene.add(pond);
  const pondEdge = new THREE.Mesh(new THREE.CircleGeometry(9, 9).rotateX(-Math.PI / 2), toon('#c9b98a'));
  pondEdge.position.set(px, 0.268, pz); pondEdge.scale.set(1.3, 1, 0.9); scene.add(pondEdge);
  // playground
  const gx = b.cx - (I.x1 - I.x0) * 0.25, gz = b.cz + (I.z1 - I.z0) * 0.25;
  flat(gx, gz, 10, 8, '#e6c27a', 0.265);
  prop(gx - 2, 0.25, gz, 0.2, 2.6, 0.2, '#e63946'); prop(gx + 2, 0.25, gz, 0.2, 2.6, 0.2, '#e63946'); prop(gx, 2.75, gz, 4.2, 0.2, 0.2, '#e63946');
  prop(gx + 3, 0.25, gz + 2.5, 1.2, 1.8, 3, '#3a86ff'); prop(gx - 3, 0.25, gz - 2, 2.4, 0.6, 2.4, '#ffbe0b');
  for (let k = 0; k < 4; k++) {
    const bx = b.cx + (k < 2 ? -1 : 1) * (6 + (k % 2) * 10), bz = b.cz + 2.2;
    prop(bx, 0.25, bz, 2.2, 0.5, 0.6, '#7a5236'); addPoi('bench', bx, bz + 0.9, 0);
  }
  const n = Math.floor(((I.x1 - I.x0) * (I.z1 - I.z0)) / 110);
  for (let k = 0; k < n; k++) {
    const x = I.x0 + 2 + R() * (I.x1 - I.x0 - 4), z = I.z0 + 2 + R() * (I.z1 - I.z0 - 4);
    if (Math.abs(x - b.cx) < 2.5 || Math.abs(z - b.cz) < 2.5) continue;
    if (Math.hypot((x - px) / 1.3, (z - pz) / 0.9) < 10.5 || (Math.abs(x - gx) < 7 && Math.abs(z - gz) < 6)) continue;
    if (R() < 0.45) palm(x, z, R); else bushTree(x, z, R, 0.9 + R() * 0.4);
  }
  addPoi('door', b.cx, b.cz + 2, 0); // the park itself is a destination
}

function buildIndustrial(b) {
  const I = inner(b), w = I.x1 - I.x0, d = I.z1 - I.z0;
  flat(b.cx, b.cz, w, d, '#8d8a85', 0.262);
  const n = d > 70 ? 3 : 2;
  for (let k = 0; k < n; k++) {
    const wd = (d - 10) / n - 4, bz = I.z0 + 4 + wd / 2 + k * (wd + 4 + 10 / n);
    const ww = w * 0.58, bx = I.x0 + 2 + ww / 2;
    building(bx, bz, ww, wd, 6 + R() * 3, { wall: ['#b8b0a2', '#9fa8b0', '#c4a77d', '#a3b18a'][(R() * 4) | 0], win: '#4f6a88', style: 'warehouse' });
    addPoi('door', bx, bz + wd / 2 + 0.8, 0).it = { type: 'warehouse', name: 'WAREHOUSE' };
  }
  const cx0 = I.x0 + w * 0.66;
  const ccol = ['#c1121f', '#1d3557', '#e9c46a', '#2a9d8f', '#f4a261', '#6a4c93'];
  for (let k = 0; k < 7; k++) {
    const x = cx0 + 3 + (k % 2) * 6, z = I.z0 + 6 + Math.floor(k / 2) * 7;
    if (z > I.z1 - 4) break;
    const stack = 1 + ((R() * 2) | 0);
    for (let s = 0; s < stack; s++) prop(x, 0.26 + s * 2.6, z, 2.5, 2.6, 6, ccol[(R() * ccol.length) | 0], 0, 0, s === 0);
  }
  for (const zz of [I.z0, I.z1]) prop(b.cx, 0.25, zz, w, 1.6, 0.12, '#9aa0a6', 0, 0, false);
  W.lotSpots.push({ x: I.x1 - 4, z: I.z1 - 5, a: 0, type: 'van' }, { x: I.x1 - 8, z: I.z1 - 5, a: 0, type: 'pickup' });
}

function buildTrailers(b) {
  const I = inner(b);
  flat(b.cx, b.cz, I.x1 - I.x0, I.z1 - I.z0, '#c8a77a', 0.262);
  const cols = ['#f8f4e3', '#cfe8e0', '#f2e6d0', '#e0eef8', '#f6e7c1'];
  for (let z = I.z0 + 6; z < I.z1 - 5; z += 12) for (let x = I.x0 + 3; x < I.x1 - 5; x += 9.5) {
    if (R() < 0.12) continue;
    building(x + 1.7, z, 3.4, 9, 2.8, { wall: cols[(R() * cols.length) | 0], win: '#4f7aa8', style: 'house', stripe: R() < 0.6 ? '#2a9d8f' : '#c1121f', lit: 0.4 });
    addPoi('door', x + 3.9, z, Math.PI / 2).it = { type: 'trailer', name: 'TRAILER' };
    if (R() < 0.4) W.lotSpots.push({ x: x + 6.2, z, a: 0 });
    if (R() < 0.4) { prop(x + 4.6, 0.25, z + 3, 0.5, 0.5, 0.5, '#ff595e'); prop(x + 5.4, 0.25, z + 3, 0.5, 0.5, 0.5, '#1982c4'); }
    if (R() < 0.3) bushTree(x + 5, z - 4, R, 0.7);
  }
}

function buildSpecial(b) {
  const I = inner(b);
  if (b.type === 'gas') {
    flat(b.cx, b.cz, I.x1 - I.x0, I.z1 - I.z0, '#5a5962', 0.262);
    prop(b.cx - 3, 4.6, b.cz + 2, 18, 0.7, 12, '#f1faee');
    prop(b.cx - 3, 5.3, b.cz + 8.05, 18, 0.6, 0.1, '#e63946');
    for (const [px, pz] of [[-11, -3], [5, -3], [-11, 7], [5, 7]]) prop(b.cx + px, 0.25, b.cz + pz, 0.7, 4.4, 0.7, '#d9d9d9', 0, 0, true);
    for (const px of [-6, 0]) prop(b.cx + px, 0.25, b.cz + 2, 1, 1.8, 1.6, '#e63946', 0, 0, true);
    building(b.cx, I.z0 + 5, 16, 8, 4.2, { wall: '#f1faee', win: '#4f7aa8', style: 'shop', stripe: '#e63946' });
    addPoi('door', b.cx, I.z0 + 9.8, 0).it = { type: 'shop', name: 'GAS MART' };
    signBoard(I.x1 - 3, 8.4, I.z1 - 2, 'GAS 4.99', '#e63946', '#ffffff', 0.22);
    prop(I.x1 - 3, 0.25, I.z1 - 2.4, 0.5, 7, 0.5, '#555');
    W.lotSpots.push({ x: b.cx - 3, z: b.cz - 0.5, a: Math.PI / 2 });
  } else if (b.type === 'police') {
    flat(b.cx, b.cz, I.x1 - I.x0, I.z1 - I.z0, '#5a5962', 0.262);
    building(b.cx, I.z0 + 9, I.x1 - I.x0 - 8, 16, 7.5, { wall: '#dfe6ee', win: '#3f5f88', style: 'tower', stripe: '#24457e' });
    signBoard(b.cx, 10.6, I.z0 + 16.4, 'POLICE', '#24457e', '#ffffff', 0.26);
    addPoi('door', b.cx, I.z0 + 17.8, 0).it = { type: 'police', name: 'POLICE' };
    for (let k = 0; k < 4; k++) W.lotSpots.push({ x: I.x0 + 6 + k * 5, z: I.z1 - 6, a: Math.PI, type: 'police' });
    prop(I.x1 - 4, 0.25, I.z1 - 4, 0.2, 8, 0.2, '#ccc'); prop(I.x1 - 3.3, 6.6, I.z1 - 4, 1.4, 0.9, 0.05, '#2a6fdb');
    W.landmarks.police = { x: b.cx, z: b.maxZ - 1.5 };
  } else if (b.type === 'hospital') {
    flat(b.cx, b.cz, I.x1 - I.x0, I.z1 - I.z0, '#d9d3c5', 0.262);
    building(b.cx, I.z0 + 11, I.x1 - I.x0 - 6, 20, 11, { wall: '#f5f7fa', win: '#5b8fb8', style: 'tower', stripe: '#3a86ff' });
    signBoard(b.cx, 14, I.z0 + 20.5, 'CLINIC', '#ffffff', '#1d6fd1', 0.28);
    addPoi('door', b.cx, I.z0 + 21.8, 0).it = { type: 'clinic', name: 'CLINIC' };
    prop(b.cx + 8, 11.25, I.z0 + 11, 5, 0.1, 5, '#2b2b33'); prop(b.cx + 8, 11.36, I.z0 + 11, 3.4, 0.05, 0.6, '#f1faee'); prop(b.cx + 8, 11.36, I.z0 + 11, 0.6, 0.05, 3.4, '#f1faee');
    W.lotSpots.push({ x: b.cx - 8, z: I.z1 - 5, a: Math.PI, type: 'van' });
    W.landmarks.hospital = { x: b.cx, z: b.maxZ - 1.5 };
  } else if (b.type === 'motel') {
    flat(b.cx, b.cz, I.x1 - I.x0, I.z1 - I.z0, '#4a4952', 0.262);
    building(b.cx, I.z0 + 5, I.x1 - I.x0 - 4, 8, 6.4, { wall: '#ffd6a5', win: '#4f7aa8', style: 'house', stripe: '#e76f51', lit: 0.5 });
    building(I.x0 + 5, b.cz + 4, 8, I.z1 - I.z0 - 18, 6.4, { wall: '#ffd6a5', win: '#4f7aa8', style: 'house', stripe: '#e76f51', lit: 0.5 });
    flat(b.cx + 6, b.cz + 6, 8, 5, '#e8e2d4', 0.264); flat(b.cx + 6, b.cz + 6, 6.6, 3.8, '#3fb5e0', 0.27);
    signBoard(I.x1 - 4, 9, I.z1 - 2, 'MOTEL', '#f15bb5', '#fee440', 0.26);
    prop(I.x1 - 4, 0.25, I.z1 - 2.4, 0.4, 7.5, 0.4, '#555');
    for (let k = 0; k < 4; k++) addPoi('door', I.x0 + 12 + k * 7, I.z0 + 9.8, 0).it = { type: 'motel', name: 'MOTEL ROOM ' + (k + 1) };
    for (let k = 0; k < 3; k++) W.lotSpots.push({ x: I.x0 + 14 + k * 6, z: I.z0 + 13, a: Math.PI });
  } else if (b.type === 'parking') {
    flat(b.cx, b.cz, I.x1 - I.x0, I.z1 - I.z0, '#4a4952', 0.262);
    for (let row = -1; row <= 1; row += 2) for (let k = -4; k <= 4; k++) {
      flat(b.cx + k * 4.6 + 2.3, b.cz + row * 8, 0.15, 5, '#dcd8cc', 0.27);
      if (R() < 0.6) W.lotSpots.push({ x: b.cx + k * 4.6, z: b.cz + row * 8, a: row > 0 ? 0 : Math.PI });
    }
    prop(I.x1 - 3, 0.25, b.cz, 3, 2.8, 3, '#e9c46a', 0, 0, true);
    signBoard(I.x1 - 3, 4.6, b.cz + 1.6, 'PARK', '#3a86ff', '#ffffff');
    addPoi('door', I.x1 - 3, b.cz + 2.2, 0);
  }
}

// sidewalk clutter: bins, newspaper boxes, mailboxes, planters, phone booths, bike racks
function streetFurniture(b) {
  const kinds = b.type === 'houses' ? ['mail', 'mail', 'bin', 'planter'] : b.type === 'park' ? ['bin', 'planter'] : ['bin', 'news', 'planter', 'phone', 'bikes', 'news', 'bin'];
  const sides = [[b.minX, b.maxX, b.minZ + 0.75, 0], [b.minX, b.maxX, b.maxZ - 0.75, 0], [b.minZ, b.maxZ, b.minX + 0.75, 1], [b.minZ, b.maxZ, b.maxX - 0.75, 1]];
  for (const [u0, u1, w, vert] of sides) {
    for (let u = u0 + 9 + R() * 6; u < u1 - 8; u += 8 + R() * 10) {
      const x = vert ? w : u, z = vert ? u : w, k = kinds[(R() * kinds.length) | 0];
      if (pointInBuilding(x, z)) continue;
      breakable(k, () => {
      if (k === 'bin') { prop(x, 0.25, z, 0.6, 0.9, 0.6, '#3d5a40'); prop(x, 1.15, z, 0.66, 0.08, 0.66, '#2f4632'); }
      else if (k === 'news') { prop(x, 0.25, z, 0.5, 1.0, 0.45, ['#d62828', '#1d4ed8', '#f4d35e'][(R() * 3) | 0]); }
      else if (k === 'mail') { prop(x, 0.25, z, 0.12, 1.0, 0.12, '#6b4a2a'); prop(x, 1.25, z, 0.35, 0.3, 0.55, ['#2a2a2a', '#d62828', '#f1faee'][(R() * 3) | 0]); }
      else if (k === 'planter') { prop(x, 0.25, z, 1.1, 0.5, 1.1, '#9c8f7a'); prop(x, 0.75, z, 0.9, 0.5, 0.9, '#4f9a44'); }
      else if (k === 'phone') { W.phones.push({ x, z, vert }); prop(x, 0.25, z, 0.9, 2.2, 0.9, '#2b6cb0'); prop(x, 2.45, z, 1.0, 0.15, 1.0, '#1e3a5f'); }
      else if (k === 'bikes') { for (let q = -1; q <= 1; q++) prop(x + (vert ? 0 : q * 0.6), 0.25, z + (vert ? q * 0.6 : 0), vert ? 1.5 : 0.08, 0.7, vert ? 0.08 : 1.5, ['#e63946', '#3a86ff', '#ffbe0b'][q + 1]); }
      });
    }
  }
  // manhole covers and cracks on the road next to the block
  for (let k = 0; k < 2; k++) flat(b.minX + R() * (b.maxX - b.minX), b.minZ - 3 - R() * 6, 0.9, 0.9, '#4a4852', 0.015);
}

// ---------- coast, beach, marina ----------
function shapeOf(pts) { const s = new THREE.Shape(); s.moveTo(pts[0][0], -pts[0][1]); for (const [x, z] of pts.slice(1)) s.lineTo(x, -z); return s; }
function coastShape(grow) {
  const isl = W.islet.pts.map(([x, z]) => { const dx = x - W.islet.cx, dz = z - W.islet.cz, l = Math.hypot(dx, dz); return [x + (dx / l) * grow, z + (dz / l) * grow]; });
  return new THREE.ShapeGeometry([shapeOf(coastPts(grow)), shapeOf(isl)]).rotateX(-Math.PI / 2);
}
// distance-to-shore field (1 texel per world unit) so the water shader knows how deep it is
function shoreField() {
  const L = W.land, M = 110;
  const x0 = L.minX - M, z0 = L.minZ - M, w = Math.ceil(L.maxX - L.minX + M * 2), h = Math.ceil(L.maxZ - L.minZ + M * 2);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff';
  for (const poly of [W.coast, W.islet.pts]) { cx.beginPath(); poly.forEach(([x, z], i) => (i ? cx.lineTo(x - x0, z - z0) : cx.moveTo(x - x0, z - z0))); cx.closePath(); cx.fill(); }

  const img = cx.getImageData(0, 0, w, h).data, D = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) D[i] = img[i * 4] > 127 ? 0 : 1e9;
  const s2 = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let d = D[i];
    if (x) d = Math.min(d, D[i - 1] + 1); if (y) d = Math.min(d, D[i - w] + 1);
    if (x && y) d = Math.min(d, D[i - w - 1] + s2); if (y && x < w - 1) d = Math.min(d, D[i - w + 1] + s2);
    D[i] = d;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let d = D[i];
    if (x < w - 1) d = Math.min(d, D[i + 1] + 1); if (y < h - 1) d = Math.min(d, D[i + w] + 1);
    if (x < w - 1 && y < h - 1) d = Math.min(d, D[i + w + 1] + s2); if (y < h - 1 && x) d = Math.min(d, D[i + w - 1] + s2);
    D[i] = d;
  }
  W.mask = { D, x0, z0, w, h };
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = Math.min(255, D[i] * 4); out[i * 4] = v; out[i * 4 + 3] = 255; }
  // far field beyond the texture reads as 'very far' in the shader
  const t = new THREE.DataTexture(out, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.flipY = false; t.needsUpdate = true;
  return { t, rect: new THREE.Vector4(x0, z0, w, h) };
}
const WATER_VS = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WATER_FS = `
uniform float uT, uNight; uniform sampler2D uDist; uniform vec4 uRect; uniform vec3 uSky;
varying vec3 vW;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
void main(){
  vec2 p = floor(vW.xz * 2.0) / 2.0;            // half-unit pixels, matches the art
  vec2 uv = (p - uRect.xy) / uRect.zw;
  float d = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? 200.0 : texture2D(uDist, uv).r * 63.75;
  if (d > 63.0 && uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) d = 63.0 + 0.0;
  float n = vnoise(p * 0.08 + vec2(uT * 0.05, uT * 0.03));
  float dd = d + (n - 0.5) * 3.0;
  // colour by depth, in hard bands
  vec3 c;
  if (dd < 3.0) c = vec3(0.47, 0.86, 0.84);
  else if (dd < 9.0) c = vec3(0.30, 0.74, 0.80);
  else if (dd < 22.0) c = vec3(0.19, 0.58, 0.76);
  else if (dd < 42.0) c = vec3(0.13, 0.45, 0.68);
  else c = vec3(0.10, 0.36, 0.60);
  // sand visible through the shallows
  if (dd < 1.6) c = mix(c, vec3(0.86, 0.80, 0.58), 0.45);
  // swells rolling in toward the beach
  float sw = sin(dd * 0.75 - uT * 1.7 + n * 3.0);
  if (dd < 18.0 && sw > 0.92) c = mix(c, vec3(0.80, 0.95, 0.97), 0.55 * (1.0 - dd / 18.0));
  // shore foam that laps in and out
  float lap = 1.3 + 0.9 * sin(uT * 1.2 + p.x * 0.11 + p.y * 0.07) + n;
  if (d < lap) c = vec3(0.96, 0.99, 1.0);
  else if (d < lap + 0.6 && hash(p + floor(uT * 3.0)) > 0.5) c = mix(c, vec3(0.93, 0.98, 1.0), 0.7);
  // open water: drifting ripple dashes and sun glints
  vec2 q = vec2(p.x * 0.5 + uT * 0.35, p.y * 1.0 + uT * 0.12);
  float h = hash(floor(q));
  if (dd > 6.0 && h > 0.965 && fract(q.x) < 0.75) c = mix(c, vec3(0.62, 0.85, 0.95), 0.6);
  if (dd > 10.0 && h > 0.996 && sin(uT * 4.0 + h * 90.0) > 0.6) c = vec3(1.0, 0.98, 0.88);
  // sea mist rolls in far from shore: the edge of the world
  float mist = smoothstep(38.0, 85.0, d + n * 6.0);
  c = mix(c, vec3(0.80, 0.88, 0.92), mist * 0.85);
  // night: darker, a little sky colour, moonlit glints stay
  c = mix(c, c * 0.32 + uSky * 0.25, uNight);
  gl_FragColor = vec4(lin(c), 1.0);
  #include <colorspace_fragment>
}`;
function buildCoast() {
  const sf = shoreField();
  W.waterMat = new THREE.ShaderMaterial({ vertexShader: WATER_VS, fragmentShader: WATER_FS, uniforms: { uT: { value: 0 }, uNight: { value: 0 }, uDist: { value: sf.t }, uRect: { value: sf.rect }, uSky: { value: new THREE.Color('#1a2a5a') } } });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), W.waterMat);
  water.position.y = -0.45; scene.add(water);
  // wet sand strip just above the waterline
  const wet = new THREE.Mesh(coastShape(0.6), toon('#c9b07a')); wet.position.y = -0.06; wet.receiveShadow = true; scene.add(wet);
  const st = S.sandTex(); st.repeat.set(60, 60);
  const sand = new THREE.Mesh(coastShape(0), toon('#ffffff', { map: st })); sand.position.y = -0.03; sand.receiveShadow = true; scene.add(sand);
  // grass inside the ring road
  const gt = S.grassTex(); gt.repeat.set(70, 60);
  const gx0 = W.xs[0] - H - 4, gx1 = W.xs[W.NX - 1] + H + 4, gz0 = W.zs[0] - H - 4, gz1 = W.zs[W.NZ - 1] + H + 3;
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(gx1 - gx0, gz1 - gz0).rotateX(-Math.PI / 2), toon('#ffffff', { map: gt }));
  grass.position.set((gx0 + gx1) / 2, -0.02, (gz0 + gz1) / 2); grass.receiveShadow = true; scene.add(grass);
  // coast helpers: where the shoreline is along a line
  const coastZ = (x) => { let z = GZ1 + 30; for (const [px, pz] of W.coast) if (pz > GZ1 && Math.abs(px - x) < 2.5) z = pz; return z; };
  const coastX = (z) => { let x = GX1 + 18; for (const [px, pz] of W.coast) if (px > GX1 && Math.abs(pz - z) < 2.5) x = px; return x; };
  const inward = (x, z, k) => { const dx = (GX0 + GX1) / 2 - x, dz = (GZ0 + GZ1) / 2 - z, l = Math.hypot(dx, dz); return [x + (dx / l) * k, z + (dz / l) * k]; };
  const free = (x, z) => isLand(x, z) && !(x > GX0 - 3 && x < GX1 + 3 && z > GZ0 - 3 && z < GZ1 + 3) && !onPier(x, z) && Math.abs(x - (W.pier.x0 + W.pier.x1) / 2) > 7;
  // boardwalk along the top of the beach
  const bz0 = GZ1 + 1;
  flat((GX0 + GX1) / 2, bz0 + 2.2, GX1 - GX0 + 20, 3.4, '#a07a52', 0.05);
  for (let x = GX0 - 8; x < GX1 + 8; x += 3.4) flat(x, bz0 + 2.2, 0.12, 3.4, '#86603e', 0.065);
  W.beach = { x0: GX0 + 6, x1: GX1 - 6, z0: bz0 + 6, z1: GZ1 + 40 };
  const pad = W.landmarks.helipad = { x: -22, z: bz0 + 18 };
  flat(pad.x, pad.z, 15, 15, '#4e555a', 0.03);
  for (const side of [-1, 1]) {
    flat(pad.x + side * 6.8, pad.z, 0.25, 13.8, '#ffe08a', 0.043);
    flat(pad.x, pad.z + side * 6.8, 13.8, 0.25, '#ffe08a', 0.043);
    flat(pad.x + side * 1.35, pad.z, 0.5, 4.2, '#fff4d6', 0.043);
  }
  flat(pad.x, pad.z, 2.7, 0.5, '#fff4d6', 0.043);
  // umbrellas and towels across the sand
  const umb = ['#ff595e', '#ffca3a', '#1982c4', '#8ac926', '#ff99c8', '#ffffff'];
  for (let x = GX0 + 8; x < GX1 - 8; x += 9 + R() * 8) {
    const cz = coastZ(x); if (cz - bz0 < 20) continue;
    const z = bz0 + 8 + R() * Math.max(2, cz - bz0 - 18), c = umb[(R() * umb.length) | 0];
    if (!free(x, z) || (Math.abs(x - pad.x) < 11 && Math.abs(z - pad.z) < 11)) continue;
    breakable('umbrella', () => { prop(x, 0, z, 0.15, 3.2, 0.15, '#eeeeee'); prop(x, 3.2, z, 3.6, 0.25, 3.6, c); prop(x, 3.45, z, 2.2, 0.25, 2.2, c); });
    flat(x + 1.6, z + 1.2, 1.2, 2.6, umb[(R() * umb.length) | 0], 0.02, R());
    W.pois.push({ kind: 'beach', x: x + 1.6, z: z + 1.2, b: null, beach: true, users: 0 });
  }
  // lifeguard tower
  {
    const lx = (GX0 + GX1) / 2 + 40, lz = bz0 + 16;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) prop(lx + sx * 1.1, 0, lz + sz * 1.1, 0.25, 3.2, 0.25, '#f1faee');
    prop(lx, 3.2, lz, 3.2, 2, 3.2, '#e63946'); prop(lx, 5.2, lz, 3.8, 0.4, 3.8, '#f1faee');
    addAABB(lx - 1.3, lx + 1.3, lz - 1.3, lz + 1.3, 5.6);
  }
  // palms ringing the island, rocks in the cove
  for (let k = 0; k < W.coast.length; k += 3) {
    const [x, z] = W.coast[k];
    if (R() < 0.45) { const [ix, iz] = inward(x, z, 5 + R() * 9); if (free(ix, iz)) palm(ix, iz, R); }
  }
  const covePt = W.coast[Math.floor(W.coast.length * 0.93)];
  for (let k = 0; k < W.coast.length; k++) {
    const [x, z] = W.coast[k];
    if (Math.hypot(x - covePt[0], z - covePt[1]) < 60 && R() < 0.35) { const [ox, oz] = inward(x, z, -1 - R() * 4); prop(ox, -0.6, oz, 1.5 + R() * 2.5, 1.3 + R() * 1.2, 1.5 + R() * 2.5, R() < 0.5 ? '#8d8a85' : '#77736e', R() * 3, 0, true); }
  }
  // --- lighthouse point: find the tip of the long thin peninsula
  {
    let tip = W.coast[0];
    for (const p of W.coast) if (p[1] > tip[1]) tip = p;
    const [lx, lz] = inward(tip[0], tip[1], 11);
    const cols = ['#f1faee', '#d62828'];
    for (let k = 0; k < 6; k++) prop(lx, k * 1.6, lz, 3.4 - k * 0.22, 1.6, 3.4 - k * 0.22, cols[k % 2]);
    prop(lx, 9.6, lz, 2.8, 1.4, 2.8, '#ffe066'); prop(lx, 11, lz, 3.2, 0.4, 3.2, '#2b2d42');
    addAABB(lx - 1.8, lx + 1.8, lz - 1.8, lz + 1.8, 12);
    building(lx - 7, lz - 4, 5, 4, 3, { wall: '#f1faee', win: '#4f7aa8', style: 'house', lit: 0.4 });
    hipRoof(lx - 7, lz - 4, 5, 4, 3.25, '#d62828');
    // the lamp: a slow sweeping beam that shows at night
    const beamM = new THREE.MeshBasicMaterial({ map: S.beamTex(), color: '#fff6c8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(10, 60).rotateX(-Math.PI / 2).translate(0, 0, 30), beamM);
    beam.position.set(lx, 10.4, lz); scene.add(beam);
    W.anims.push((dt) => { beam.rotation.y += dt * 0.6; beamM.opacity = (G.night || 0) * 0.55; });
    W.landmarks.lighthouse = { x: lx, z: lz + 3 };
  }
  // --- the pier, with a big wheel at the end
  {
    const P = W.pier, cx = (P.x0 + P.x1) / 2;
    prop(cx, 0.25, (P.z0 + P.z1) / 2, P.x1 - P.x0, 0.2, P.z1 - P.z0, '#a07a52');
    for (let z = P.z0 + 1; z < P.z1; z += 1.4) flat(cx, z, P.x1 - P.x0 - 0.2, 0.08, '#86603e', 0.46);
    for (let z = P.z0 + 6; z < P.z1; z += 5) for (const sx of [-1, 1]) prop(cx + sx * 3.2, -1.5, z, 0.5, 1.9, 0.5, '#6b4a2a');
    // railings: solid, so you need a run-up to go through... you can't
    for (const sx of [-1, 1]) { prop(cx + sx * 3.4, 0.45, (P.z0 + 10 + P.z1) / 2, 0.15, 0.9, P.z1 - P.z0 - 10, '#f1faee'); addAABB(cx + sx * 3.4 - 0.15, cx + sx * 3.4 + 0.15, P.z0 + 5, P.z1, 1.4); }
    addAABB(P.x0, P.x1, P.z1 - 0.3, P.z1 + 0.3, 1.4);
    // stalls
    for (let k = 0; k < 3; k++) { const z = P.z0 + 14 + k * 9, sx = k % 2 ? 1 : -1; prop(cx + sx * 2.3, 0.45, z, 1.8, 2.0, 2.4, ['#ff595e', '#1982c4', '#ffca3a'][k]); prop(cx + sx * 2.3, 2.45, z, 2.2, 0.3, 2.8, '#f1faee'); }
    // the wheel
    const wheel = new THREE.Group(); wheel.position.set(cx, 10, P.z1 - 6); scene.add(wheel);
    const rimM = toon('#f1faee'), carM = [toon('#ff595e'), toon('#1982c4'), toon('#ffca3a'), toon('#8ac926')];
    const ring = new THREE.Group(); wheel.add(ring);
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; const sp = new THREE.Mesh(BOX, rimM); sp.scale.set(0.25, 0.25, 4.1); sp.position.set(0, Math.sin(a) * 8, Math.cos(a) * 8); sp.rotation.x = -a; ring.add(sp); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; const sp = new THREE.Mesh(BOX, rimM); sp.scale.set(0.15, 0.15, 8); sp.position.set(0, Math.sin(a) * 4, Math.cos(a) * 4); sp.rotation.x = -a; ring.add(sp); }
    const cars = [];
    for (let k = 0; k < 8; k++) { const c = new THREE.Mesh(BOX, carM[k % 4]); c.scale.set(1.4, 1.2, 1.2); c.castShadow = true; ring.add(c); cars.push([c, (k / 8) * Math.PI * 2]); }
    for (const sz of [-1, 1]) { const leg = new THREE.Mesh(BOX, rimM); leg.scale.set(0.4, 11, 0.4); leg.position.set(0, -5, sz * 3); leg.rotation.x = sz * 0.3; wheel.add(leg); }
    wheel.rotation.y = Math.PI / 2;
    let wa = 0;
    W.anims.push((dt) => { wa += dt * 0.15; ring.rotation.x = wa; for (const [c, a] of cars) { c.position.set(0, Math.sin(a) * 8, Math.cos(a) * 8); c.rotation.x = -wa; } });
    addAABB(cx - 1, cx + 1, P.z1 - 9.5, P.z1 - 2.5, 20);
    W.landmarks.pier = { x: cx, z: P.z0 + 4 };
  }
  // --- the islet: palms, a wrecked boat and something worth swimming for
  {
    const I = W.islet;
    for (let k = 0; k < 6; k++) { const a = R() * 6.28, r = 4 + R() * 7; palm(I.cx + Math.cos(a) * r, I.cz + Math.sin(a) * r, R); }
    prop(I.cx + 5, 0, I.cz + 6, 2.6, 1.0, 6, '#7a5c3a', 0.6, 0.2, true);
    W.landmarks.islet = { x: I.cx, z: I.cz };
  }
  // --- marina on the east side
  for (let k = 0; k < 3; k++) {
    const z = W.zs[2] + k * 26, mx = coastX(z) - 4;
    W.docks.push({ x0: mx, x1: mx + 30, z0: z - 1.5, z1: z + 1.5 });
    prop(mx + 15, 0.15, z, 30, 0.3, 3, '#a07a52');
    for (let p = 1; p < 30; p++) flat(mx + p, z, 0.055, 2.9, '#8b6545', 0.458);
    for (let p = 0; p < 6; p++) prop(mx + 3 + p * 5, -1.2, z + 1.4, 0.4, 1.8, 0.4, '#6b4a2a');
    for (const side of [-1, 1]) if (R() < 0.8) {
      const bx = mx + 11 + R() * 14, bz = z + side * 5;
      const angle = Math.PI / 2 + (R() - 0.5) * 0.1, color = ['#1d3557', '#e63946', '#2a9d8f'][(R() * 3) | 0];
      if (k === 0 && side === 1) continue;
      prop(bx, -0.6, bz, 7, 1.2, 2.6, '#f1faee', angle);
      prop(bx + 0.5, 0.6, bz, 2.6, 1.1, 1.8, color, Math.PI / 2);
      addAABB(bx - 3.5, bx + 3.5, bz - 1.35, bz + 1.35, 1.7);
    }
    if (k === 0) W.landmarks.speedboat = { x: mx + 16, z: z + 4.1 };
  }
}

// ---------- roads ----------
function buildRoads() {
  const roadMats = new Map();
  const rmat = (len) => { const k = Math.round(len); if (!roadMats.has(k)) roadMats.set(k, toon('#ffffff', { map: S.roadTex(k, W.RW) })); return roadMats.get(k); };
  const xmat = toon('#ffffff', { map: S.crossTex(W.RW) });
  const plane = (x, z, w, d, m, ry = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m); p.position.set(x, 0.01, z); p.rotation.y = ry; p.receiveShadow = true; scene.add(p); };
  for (const n of W.nodes) {
    if (!n.deg) continue;
    plane(n.x, n.z, W.RW, W.RW, xmat);
    for (const d of ['E', 'S']) {
      const m = neighbor(n, d); if (!m) continue;
      const len = Math.hypot(m.x - n.x, m.z - n.z) - W.RW;
      plane((n.x + m.x) / 2, (n.z + m.z) / 2, len, W.RW, rmat(len), d === 'S' ? Math.PI / 2 : 0);
    }
    // crosswalks, stop lines, signals
    for (const d of ['E', 'W', 'N', 'S']) {
      if (!n.arms[d]) continue;
      const [di, dj] = DIRS[d];
      const cxw = n.x + di * (H + 1.5), czw = n.z + dj * (H + 1.5);
      if (n.light || n.deg >= 3) for (let k = -H + 0.9; k <= H - 0.9; k += 1.4) {
        if (di) PROPS.push([cxw, 0.02, n.z + k, 2.4, 0.02, 0.7, '#e7e3d8', 0, 0]);
        else PROPS.push([n.x + k, 0.02, czw, 0.7, 0.02, 2.4, '#e7e3d8', 0, 0]);
      }
      if (!n.light) continue;
      // approaching traffic travels opposite to the arm; its lane is on its right
      const Dx = -di, Dz = -dj, rx = -Dz, rz = Dx;
      const sx = n.x + di * (H + 3.1) + rx * (H / 2), sz = n.z + dj * (H + 3.1) + rz * (H / 2);
      PROPS.push([sx, 0.02, sz, di ? 0.4 : H - 0.6, 0.02, di ? H - 0.6 : 0.4, '#f2efe6', 0, 0]);
      const px = n.x + di * (H + 0.8) + rx * (H + 0.9), pz = n.z + dj * (H + 0.8) + rz * (H + 0.9);
      prop(px, 0.25, pz, 0.25, 4.2, 0.25, '#2b2933');
      prop(px - rx * 1.4, 4.2, pz - rz * 1.4, Math.abs(rx) * 2.8 + 0.2, 0.2, Math.abs(rz) * 2.8 + 0.2, '#2b2933');
      const hx = px - rx * 2.6, hz = pz - rz * 2.6;
      prop(hx, 3.7, hz, 0.6, 0.9, 0.6, '#1c1b22');
      W.tlights.push({ n, axis: axisOf(Dx), x: hx, y: 4.62, z: hz });
    }
  }
}

// ---------- street parking ----------
function buildSpots() {
  for (const n of W.nodes) for (const d of ['E', 'S']) {
    const m = neighbor(n, d); if (!m) continue;
    const len = Math.hypot(m.x - n.x, m.z - n.z);
    for (const [a, b2] of [[n, m], [m, n]]) {
      const Dx = Math.sign(b2.x - a.x), Dz = Math.sign(b2.z - a.z), rx = -Dz, rz = Dx;
      for (let t = H + 12; t < len - H - 10; t += 7) {
        if (onRunway(a.x + Dx * t + rx * W.PARK, a.z + Dz * t + rz * W.PARK, 40)) continue;
        W.spots.push({ x: a.x + Dx * t + rx * W.PARK, z: a.z + Dz * t + rz * W.PARK, a: Math.atan2(Dx, Dz), from: a, to: b2, along: t, car: null, poi: null });
        // painted bay: a line at each end of the spot and a short curb-side tick
        for (const e of [-3.5, 3.5]) {
          const cx = a.x + Dx * (t + e) + rx * (W.PARK - 0.1), cz = a.z + Dz * (t + e) + rz * (W.PARK - 0.1);
          PROPS.push([cx, 0.02, cz, Dx ? 0.14 : 2.4, 0.02, Dx ? 2.4 : 0.14, '#e9e5da', 0, 0]);
        }
      }
    }
  }
  for (const s of W.spots) {
    let best = null, bd = 30 * 30;
    for (const p of W.pois) { if (p.kind !== 'door') continue; const d = (p.x - s.x) ** 2 + (p.z - s.z) ** 2; if (d < bd) { bd = d; best = p; } }
    s.poi = best;
  }
}

// ---------- lamps / lights materials ----------
let poolMesh, headMesh, bulbMesh;
const poolMat = new THREE.MeshBasicMaterial({ map: S.glowTex(), color: '#ffd9a0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
const headMat = new THREE.MeshBasicMaterial({ color: '#cfc7a0' });
export function setNight(n) {
  poolMat.opacity = n * 0.17;
  headMat.color.set(n > 0.3 ? '#fff2c0' : '#cfc7a0');
  for (const m of W.emissive) m.emissiveIntensity = n * 0.75;
}
const LC = { G: new THREE.Color('#3dff6a'), Y: new THREE.Color('#ffd23f'), R: new THREE.Color('#ff3030') };
let lightT = 0;
export function updateWorld(dt) {
  updateDebris(dt);
  lightT -= dt;
  if (lightT <= 0 && bulbMesh) {
    lightT = 0.1;
    W.tlights.forEach((l, i) => bulbMesh.setColorAt(i, LC[lightState(l.n, l.axis)]));
    bulbMesh.instanceColor.needsUpdate = true;
  }
  if (W.waterMat) { W.waterMat.uniforms.uT.value = G.time; W.waterMat.uniforms.uNight.value = G.night || 0; }
  for (const b of W.boats || []) { b.m.position.y = b.y + Math.sin(G.time * 1.3 + b.ph) * 0.12; b.m.rotation.z = Math.sin(G.time * 0.9 + b.ph) * 0.04; }
}

// Painted steel launch ramps, with approach stripes facing both directions.
function buildRamps() {
  const slope = Math.atan2(RISE, RUN), length = Math.hypot(RISE, RUN);
  for (const r of ramps) for (const dir of [-1, 1]) {
    const yaw = (r.axis === 'x' ? Math.PI / 2 : 0) + (dir < 0 ? Math.PI : 0);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    function beam(side, along, w, h, depth, colour, lift = 0) {
      const y = RISE * (1 - along / RUN) + lift;
      PROPS.push([r.x - fx * along + fz * side, y, r.z - fz * along - fx * side, w, h, depth, colour, yaw, -slope]);
    }
    beam(0, RUN / 2, 2 * HALF, 0.18, length, '#283043', -0.05);
    for (const side of [-1, 1]) {
      beam(side * (HALF - 0.12), RUN / 2, 0.24, 0.12, length, '#ff6443', 0.04);
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i < 6; i++) beam(side * (i + 0.5) * 0.2, 0.55 + j * 1.55 + i * 0.12, 0.21, 0.04, 0.48, '#ffe35b', 0.06);
        flat(r.x - fx * (RUN + 2 + j * 1.6) + fz * side, r.z - fz * (RUN + 2 + j * 1.6) - fx * side, 0.55, 0.7, '#ffe35b', 0.048, yaw);
      }
    }
    for (let k = 0; k < 10; k++) {
      const d = (k + 0.5) * RUN / 10, h = RISE * (1 - d / RUN);
      PROPS.push([r.x - fx * d, h / 2 - 0.08, r.z - fz * d, HALF * 2 - 0.1, h, RUN / 10, '#343345', yaw, 0]);
    }
  }
}

// ---------- build ----------
export function buildWorld() {
  buildCoast();
  buildRoads();
  W.circuit = buildCircuit(CIRCUIT_X, GZ0 - 29, GZ0, prop, flat, addAABB);
  W.landmarks.circuit = W.circuit.grid;
  const ct = S.concreteTex(); ct.repeat.set(30, 30);
  const slabMat = toon('#ffffff', { map: ct });
  for (const b of W.blocks) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const slab = new THREE.Mesh(BOX, slabMat);
    slab.scale.set(w, 0.25, d); slab.position.set(b.cx, 0.125, b.cz); slab.receiveShadow = true; scene.add(slab);
    const t = b.type;
    if (t === 'houses') buildHouses(b);
    else if (t === 'shops') buildShops(b);
    else if (t === 'down') buildDowntown(b);
    else if (t === 'park') buildPark(b);
    else if (t === 'ind') buildIndustrial(b);
    else if (t === 'trailers') buildTrailers(b);
    else buildSpecial(b);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lamp(b.cx + sx * (w / 2 - 0.7), b.cz + sz * (d / 2 - 0.7), sx, 0);
    for (let x = b.minX + 14; x < b.maxX - 10; x += 22) { lamp(x, b.minZ + 0.7, 0, -1); lamp(x, b.maxZ - 0.7, 0, 1); }
    streetFurniture(b);
    // hydrants & bins
    breakable('hydrant', () => { prop(b.minX + 4, 0.25, b.maxZ - 0.6, 0.35, 0.7, 0.35, '#e63946'); prop(b.minX + 4, 0.75, b.maxZ - 0.6, 0.5, 0.12, 0.2, '#c1121f'); });
    breakable('bin', () => prop(b.maxX - 5, 0.25, b.minZ + 0.6, 0.6, 0.9, 0.6, '#3a5a40'));
  }
  buildWalkGraph();
  buildSpots();
  buildRamps();
  propMesh = finishInstanced(PROPS, BOX, toon('#ffffff'), true);
  finishInstanced(ROOFS, new THREE.ConeGeometry(1, 1, 4, 1), toon('#ffffff', { flatShading: true }), true);
  headMesh = finishInstanced(LAMPHEADS, BOX, headMat, false);
  poolMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(7.5, 7.5).rotateX(-Math.PI / 2), poolMat, POOLS.length);
  POOLS.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); poolMesh.setMatrixAt(i, _m); });
  scene.add(poolMesh);
  bulbMesh = finishInstanced(W.tlights.map((l) => [l.x, l.y, l.z, 0.45, 0.15, 0.45, '#ff3030', 0, 0]), BOX, new THREE.MeshBasicMaterial({ color: '#ffffff' }), false);
  void headMesh;
}
