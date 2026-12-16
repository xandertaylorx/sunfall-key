// Time-weighted navigation over streets, open lots and the island's other drivable surfaces.
import { G, clamp } from './engine.js';
import { W, nearAABBs, surfaceAt, lineOfSight } from './world.js';
import { SURF } from './vehicles.js';

const CELL = 6;
const DIRS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
const SURFACES = Object.keys(SURF);
const MAX_ESCAPE_DISTANCE = 132;

export function terrainSpeeds(car) {
  const condition = (car.hp < car.maxHp * 0.3 ? 0.65 : 1) * (1 - 0.15 * car.flats);
  return Object.fromEntries(Object.entries(SURF).map(([name, s]) => {
    // Solve for the speed where the engine balances the surface's rolling resistance.
    const top = car.T.max * s.top * condition;
    let lo = 0, hi = top;
    for (let i = 0; i < 9; i++) {
      const v = (lo + hi) * 0.5;
      if (car.T.accel * s.accel * condition * (1 - v / top) ** 0.7 > v * 0.06 + s.drag) lo = v;
      else hi = v;
    }
    const grip = s.grip * (1 - 0.2 * G.rain) * (1 - 0.14 * car.flats);
    return [name, { cruise: name === 'water' ? 0 : clamp(lo * 0.985, 3, 50), grip }];
  }));
}

export function clearCircle(x, z, radius) {
  for (const b of nearAABBs(x, z, radius)) {
    const px = clamp(x, b.minX, b.maxX), pz = clamp(z, b.minZ, b.maxZ);
    if ((px - x) ** 2 + (pz - z) ** 2 < radius * radius) return false;
  }
  return true;
}

export function clearGround(x, z, radius) {
  return surfaceAt(x, z) !== 'water' && clearCircle(x, z, radius)
    && surfaceAt(x - radius, z) !== 'water' && surfaceAt(x + radius, z) !== 'water'
    && surfaceAt(x, z - radius) !== 'water' && surfaceAt(x, z + radius) !== 'water';
}

function push(heap, entry) {
  let i = heap.push(entry) - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].f <= entry.f) break;
    heap[i] = heap[parent];
    i = parent;
  }
  heap[i] = entry;
}

function pop(heap) {
  const first = heap[0], tail = heap.pop();
  if (!heap.length) return first;
  let i = 0;
  while (i * 2 + 1 < heap.length) {
    let child = i * 2 + 1;
    if (child + 1 < heap.length && heap[child + 1].f < heap[child].f) child++;
    if (tail.f <= heap[child].f) break;
    heap[i] = heap[child];
    i = child;
  }
  heap[i] = tail;
  return first;
}

function trafficCosts(grid, car, wanted) {
  const costs = new Float32Array(grid.width * grid.height);
  const paint = (x, z, radius, weight) => {
    const minX = Math.max(0, Math.ceil((x - radius - grid.x0) / CELL));
    const maxX = Math.min(grid.width - 1, Math.floor((x + radius - grid.x0) / CELL));
    const minZ = Math.max(0, Math.ceil((z - radius - grid.z0) / CELL));
    const maxZ = Math.min(grid.height - 1, Math.floor((z + radius - grid.z0) / CELL));
    for (let iz = minZ; iz <= maxZ; iz++) for (let ix = minX; ix <= maxX; ix++) {
      const d = Math.hypot(grid.x0 + ix * CELL - x, grid.z0 + iz * CELL - z);
      if (d < radius) costs[iz * grid.width + ix] += weight * (1 - d / radius) ** 2;
    }
  };
  const officers = [];
  for (const other of G.cars) {
    if (other === car || other.sinking !== undefined) continue;
    if (other.isCopUnit && !other.wreck) {
      const unit = { x: other.x + other.vx * 0.7, z: other.z + other.vz * 0.7 };
      officers.push(unit);
      paint(unit.x, unit.z, wanted ? 37 : 24, wanted ? 2.5 : 1.2);
      paint(other.x, other.z, other.driver ? 7 : 11, 3.4);
    } else {
      const moving = other.driver && !other.wreck && other.speed > 3;
      paint(other.x, other.z, other.sleep && !other.wreck ? 5.5 : moving ? 7 : 10, moving ? 0.6 : 1.8);
      if (moving) paint(other.x + other.vx * 0.75, other.z + other.vz * 0.75, 9, 0.65);
    }
  }
  for (const p of G.peds) if (p.isCop && !p.dead && !p.inside && !p.inCar) {
    officers.push(p);
    paint(p.x, p.z, wanted ? 24 : 13, wanted ? 1.4 : 0.8);
  }
  if (wanted && G.heliPos && !G.heliPos.down) {
    const h = G.heliPos;
    paint(h.sx, h.sz, 35, 2.1);
    paint(h.x + h.vx, h.z + h.vz, 25, 0.8);
  }
  for (const s of G.strips || []) for (const o of [-5, 0, 5]) paint(s.x - s.dz * o, s.z + s.dx * o, 7, 12);
  return { costs, officers };
}

export function findGetawayRoute(car, dest, pursuit) {
  const x0 = Math.floor(W.land.minX / CELL) * CELL, z0 = Math.floor(W.land.minZ / CELL) * CELL;
  const width = Math.ceil((W.land.maxX - x0) / CELL) + 1, height = Math.ceil((W.land.maxZ - z0) / CELL) + 1;
  const count = width * height, terrain = terrainSpeeds(car), radius = car.T.w / 2 + 0.7;
  const position = (id) => ({ x: x0 + (id % width) * CELL, z: z0 + Math.floor(id / width) * CELL });
  const { costs, officers } = trafficCosts({ x0, z0, width, height }, car, pursuit);
  const surface = new Int8Array(count).fill(-2);
  const at = (id, point) => {
    if (surface[id] === -2) surface[id] = clearGround(point.x, point.z, radius) ? SURFACES.indexOf(surfaceAt(point.x, point.z)) : -1;
    return surface[id];
  };
  const travel = (a, b, aSpeed, bSpeed) => {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const samples = Math.max(1, Math.ceil(d / 2));
    let seconds = 0;
    for (let i = 1; i < samples; i++) {
      const x = a.x + (b.x - a.x) * i / samples, z = a.z + (b.z - a.z) * i / samples;
      if (!clearGround(x, z, radius)) return Infinity;
      seconds += 1 / terrain[surfaceAt(x, z)].cruise;
    }
    return d / samples * (seconds + 0.5 / aSpeed + 0.5 / bSpeed);
  };
  const nearest = (point, range, connect) => {
    const col = clamp(Math.round((point.x - x0) / CELL), 0, width - 1);
    const row = clamp(Math.round((point.z - z0) / CELL), 0, height - 1);
    const out = [];
    for (let z = Math.max(0, row - range); z <= Math.min(height - 1, row + range); z++) {
      for (let x = Math.max(0, col - range); x <= Math.min(width - 1, col + range); x++) {
        const id = z * width + x, p = position(id), surfaceIndex = at(id, p);
        if (surfaceIndex < 0) continue;
        const d = Math.hypot(p.x - point.x, p.z - point.z), speed = terrain[SURFACES[surfaceIndex]].cruise;
        const cost = connect ? travel(point, p, speed, speed) : d;
        if (Number.isFinite(cost)) out.push({ id, p, d, cost });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  };

  const starts = nearest(car, 2, true).slice(0, 7);
  const exactGoal = dest && clearGround(dest.x, dest.z, radius);
  const endings = dest ? nearest(dest, exactGoal ? 1 : 3, exactGoal).slice(0, 6) : [];
  const exact = exactGoal && endings.length > 0;
  if (dest && endings.length === 0) endings.push(...nearest(dest, 5, false).slice(0, 5));
  if (!starts.length || (dest && !endings.length)) return null;

  const endCost = new Map(endings.map((end) => [end.id, exact ? end.cost : end.d * 0.7]));
  const h = (p) => dest ? Math.hypot(dest.x - p.x, dest.z - p.z) / terrain.road.cruise : 0;
  const times = new Float64Array(count).fill(Infinity), prev = new Int32Array(count).fill(-1), open = [];
  const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  for (const start of starts) {
    const a = start.d > 2.5 ? heading(car, start.p) : car.a;
    const turn = 1 - Math.cos(a - car.a);
    times[start.id] = start.cost + turn * (1.25 + car.speed * 0.052);
    push(open, { ...start, g: times[start.id], f: times[start.id] + h(start.p), a });
  }

  let best = -1, score = Infinity, fallback = -1, fallbackScore = Infinity;
  while (open.length) {
    const current = pop(open);
    if (current.g !== times[current.id]) continue;
    if (dest && current.f >= score + 0.5) break;
    const moved = Math.hypot(current.p.x - car.x, current.p.z - car.z);
    if (dest) {
      const finish = endCost.get(current.id);
      if (finish !== undefined && current.g + finish < score) { best = current.id; score = current.g + finish; }
    } else {
      if (moved > MAX_ESCAPE_DISTANCE) continue;
      if (moved > 24) {
        let closest = 85, covered = false, unit = null;
        for (const cop of officers) {
          const d = Math.hypot(cop.x - current.p.x, cop.z - current.p.z);
          if (d < closest) { closest = d; unit = cop; }
        }
        if (unit && moved > 70 && !lineOfSight(unit.x, unit.z, current.p.x, current.p.z)) covered = true;
        const search = G.search;
        const beyond = search ? clamp((Math.hypot(current.p.x - search.x, current.p.z - search.z) - search.r) / 25, -2, 2) : 0;
        const forward = Math.cos(heading(car, current.p) - car.a);
        const rank = current.g + costs[current.id] * 3 - moved * 0.105 - closest * 0.14 - beyond * 1.9
          - (covered ? 2.5 : 0) - forward * Math.min(2.4, car.speed * 0.067);
        if (moved > 72 && rank < score) { best = current.id; score = rank; }
        if (rank < fallbackScore) { fallback = current.id; fallbackScore = rank; }
      }
    }

    const col = current.id % width, row = Math.floor(current.id / width);
    const fromSpeed = terrain[SURFACES[at(current.id, current.p)]].cruise;
    for (const [dx, dz] of DIRS) {
      const x = col + dx, z = row + dz;
      if (x < 0 || x >= width || z < 0 || z >= height) continue;
      const id = z * width + x, p = position(id), next = at(id, p);
      if (next < 0) continue;
      const a = heading(current.p, p), turn = 1 - Math.cos(a - current.a);
      const time = current.g + travel(current.p, p, fromSpeed, terrain[SURFACES[next]].cruise)
        + (costs[current.id] + costs[id]) * 0.5 + turn * 0.82;
      if (time >= times[id]) continue;
      times[id] = time;
      prev[id] = current.id;
      push(open, { id, p, a, g: time, f: time + h(p) });
    }
  }

  if (best < 0) best = fallback;
  if (best < 0) return null;
  const points = [];
  for (let id = best; id >= 0; id = prev[id]) points.push(position(id));
  points.push({ x: car.x, z: car.z });
  points.reverse();
  if (exact) points.push({ x: dest.x, z: dest.z });
  // Cut out short grid zigzags when a single arc has equivalent travel time and exposure.
  const sampleCost = (a, b) => {
    const d = Math.hypot(a.x - b.x, a.z - b.z), speed = terrain[surfaceAt(a.x, a.z)].cruise;
    const sec = travel(a, b, speed, terrain[surfaceAt(b.x, b.z)].cruise);
    if (!Number.isFinite(sec)) return Infinity;
    const samples = Math.max(1, Math.ceil(d / 3));
    let danger = 0;
    for (let i = 0; i < samples; i++) {
      const t = (i + 0.5) / samples;
      const col = clamp(Math.round((a.x + (b.x - a.x) * t - x0) / CELL), 0, width - 1);
      const row = clamp(Math.round((a.z + (b.z - a.z) * t - z0) / CELL), 0, height - 1);
      danger += costs[row * width + col];
    }
    return sec + danger * d / (CELL * samples);
  };
  const path = [points[0]];
  let incoming = car.a;
  for (let i = 0; i < points.length - 1;) {
    const a = points[i], end = Math.min(points.length - 1, i + 8);
    let pick = i + 1, original = 0, before = incoming;
    for (let j = i + 1; j <= end; j++) {
      const b = points[j], step = heading(points[j - 1], b);
      original += sampleCost(points[j - 1], b) + 0.7 * (1 - Math.cos(step - before));
      before = step;
      const direct = heading(a, b), outgoing = j + 1 < points.length ? heading(b, points[j + 1]) : step;
      const turn = 0.7 * (1 - Math.cos(direct - incoming)) + 0.7 * (1 - Math.cos(outgoing - direct));
      const shortcut = sampleCost(a, b);
      if (Number.isFinite(shortcut) && shortcut + turn <= original + 0.14 + 0.7 * (1 - Math.cos(outgoing - step))) pick = j;
    }
    incoming = heading(a, points[pick]);
    path.push(points[pick]);
    i = pick;
  }
  return { start: path[0], nodes: path.slice(1, -1), goal: path.at(-1), terrain, continuous: !dest, grid: true };
}
