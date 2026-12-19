// Double-sided ramps occupy the parking lane. Keep the traffic lanes clear.
export const ramps = [
  { id: 'strip', name: 'Strip launch', x: -76, z: 7.1, axis: 'x' },
  { id: 'port', name: 'Portside flyover', x: -217, z: -179.1, axis: 'x' },
  { id: 'palms', name: 'Palm Heights jump', x: 186.1, z: -88, axis: 'z' },
  { id: 'dock', name: 'Dockyards jump', x: 291.9, z: 144, axis: 'z' },
  { id: 'beach', name: 'Beach run', x: 32, z: 235.1, axis: 'x' },
];
export const RUN = 5, RISE = 1.35, HALF = 1.7;
export function onRunway(x, z, clearance = RUN) {
  for (const r of ramps) {
    const along = r.axis === 'x' ? x - r.x : z - r.z;
    const side = r.axis === 'x' ? z - r.z : x - r.x;
    if (Math.abs(along) <= clearance && Math.abs(side) <= HALF) return r;
  }
}
export function rampHeight(r, x, z) {
  return RISE * Math.max(0, 1 - Math.abs(r.axis === 'x' ? x - r.x : z - r.z) / RUN);
}

export function takeoff(r, x, z, car) {
  const axis = r.axis, v = axis === 'x' ? car.vx : car.vz;
  const before = (axis === 'x' ? x : z) - r[axis];
  if (Math.abs(v) < 11 || Math.abs(v) < 0.85 * car.speed || before * v >= 0 || (car[axis] - r[axis]) * v < 0) return 0;
  return Math.min(12, Math.abs(v) * RISE / RUN);
}

// Integrate the centre of mass independently of orientation. Turning in
// midair changes the landing angle but never redirects linear momentum.
export function fly(car, dt, steering) {
  car.x += car.vx * dt; car.z += car.vz * dt;
  car.hop += car.vy * dt - 15 * dt * dt;
  car.vy -= 30 * dt;
  car.av = car.av * Math.exp(-1.4 * dt) + steering * 1.6 * dt;
  car.a += car.av * dt;
  car.slip = car.wheelspin = 0;
  if (car.hop > 0) return 0;
  const impact = -car.vy;
  car.hop = car.vy = 0;
  return impact;
}

// A pass must cross the other driver's door with a real closing speed.
// Compare in the player's local frame, including the other car's rotation.
export function closePass(car, other, dt) {
  const x = other.x - car.x, z = other.z - car.z;
  if (Math.abs(x) > 6 || Math.abs(z) > 6) return false;
  const fx = Math.sin(car.a), fz = Math.cos(car.a);
  const closing = (car.vx - other.vx) * fx + (car.vz - other.vz) * fz;
  const along = x * fx + z * fz;
  if (closing < 9 || along > 0 || along + closing * dt <= 0) return false;
  const angle = other.a - car.a;
  const width = car.T.w + Math.abs(Math.cos(angle)) * other.T.w + Math.abs(Math.sin(angle)) * other.T.len;
  const gap = Math.abs(x * fz - z * fx) - width / 2;
  return gap > 0.04 && gap < 1.05;
}

export function newChain() {
  return { points: 0, count: 0, time: 0, drift: 0, message: '', multiplier: 1 };
}
export function addTrick(chain, name, points) {
  chain.count++;
  const multiplier = Math.min(5, 1 + Math.floor(chain.count / 2));
  chain.points += Math.round(points * multiplier);
  chain.message = name;
  chain.multiplier = multiplier;
  chain.time = 3;
}
export function settle(chain, dt, crash) {
  if (!chain.points) return null;
  chain.time -= dt;
  if (!crash && chain.time > 0) return null;
  const payout = crash ? 0 : Math.min(150, Math.ceil(chain.points / 40));
  const result = { payout, score: crash ? 0 : chain.points };
  Object.assign(chain, newChain());
  return result;
}

// Velocity at the contact point includes the body's yaw. Only velocity
// into a side panel counts, so a glancing brush isn't a head-on impact.
export function bodyContact(c, forward, lateral, vx, vz) {
  const fx = Math.sin(c.a), fz = Math.cos(c.a);
  const rx = c.vx - vx + (fz * forward - fx * lateral) * c.av;
  const rz = c.vz - vz - (fx * forward + fz * lateral) * c.av;
  const bumper = c.T.len / 2 - Math.abs(forward) < c.T.w / 2 - Math.abs(lateral);
  const sign = Math.sign(bumper ? forward : lateral) || 1;
  const nx = sign * (bumper ? fx : fz), nz = sign * (bumper ? fz : -fx);
  const closing = Math.max(0, rx * nx + rz * nz);
  const tx = rx - nx * closing, tz = rz - nz * closing;
  const tangential = Math.min(closing * 0.55, Math.hypot(tx, tz) * 0.3);
  const k = tangential / (Math.hypot(tx, tz) || 1);
  const speed = Math.hypot(closing, tangential);
  return { nx: (closing * nx + tx * k) / (speed || 1), nz: (closing * nz + tz * k) / (speed || 1), speed };
}
