// Distances along a unit ray in the island's XZ plane. A miss is Infinity,
// including for a parallel ray outside a slab. Starting inside is a hit at 0.
export function rayBox(x, z, dx, dz, x0, x1, z0, z1) {
  let near = 0, far = Infinity;
  if (Math.abs(dx) < 1e-8) {
    if (x < x0 || x > x1) return Infinity;
  } else {
    const a = (x0 - x) / dx, b = (x1 - x) / dx;
    near = Math.max(near, Math.min(a, b));
    far = Math.max(a, b);
  }
  if (Math.abs(dz) < 1e-8) {
    if (z < z0 || z > z1) return Infinity;
  } else {
    const a = (z0 - z) / dz, b = (z1 - z) / dz;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : Infinity;
}

export function rayCircle(x, z, dx, dz, cx, cz, r) {
  const rx = cx - x, rz = cz - z;
  const along = rx * dx + rz * dz, side = rx * dz - rz * dx;
  const disc = r * r - side * side;
  if (disc < 0) return Infinity;
  const chord = Math.sqrt(disc);
  return along + chord < 0 ? Infinity : Math.max(0, along - chord);
}

export function rayCar(x, z, dx, dz, car) {
  const s = Math.sin(car.a), c = Math.cos(car.a), rx = x - car.x, rz = z - car.z;
  const hw = car.T.w / 2, hl = car.T.len / 2;
  return rayBox(rx * c - rz * s, rx * s + rz * c, dx * c - dz * s, dx * s + dz * c, -hw, hw, -hl, hl);
}

// Match the four wheels and cabin in carGeos. Return a bit for each wheel
// so a burst in the same spot can't flatten more than one tyre.
export function carImpact(car, x, z) {
  const s = Math.sin(car.a), c = Math.cos(car.a), rx = x - car.x, rz = z - car.z;
  const side = rx * c - rz * s, along = rx * s + rz * c, T = car.T;
  const wheel = Math.abs(Math.abs(side) - T.w / 2) <= 0.23 && Math.abs(Math.abs(along) - (T.len / 2 - 0.85)) < 0.42;
  const glass = T.cab ? Math.abs(along - T.cab.z) < T.cab.l / 2 : along > 0.6;
  return { wheel: wheel ? 1 << ((side > 0 ? 2 : 0) + (along > 0 ? 1 : 0)) : 0, glass };
}

// Shotgun: stratify pellets across the fan and anchor one on the barrel axis.
export function shotOffset(i, count, spread, rand = Math.random) {
  if (count === 1) return (rand() + rand() - 1) * spread;
  if (!i) return 0;
  const slot = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
  return (slot + (rand() - 0.5) * 0.8) * spread * 2 / count;
}

export function gunSpread(w, bloom, speed, driving, focus) {
  if (!w.pellets) return 0;
  const motion = driving ? 0.015 + Math.min(speed, 36) * 0.0013 : speed * 0.0036;
  const base = w.spread * (1 - focus * (w.pellets > 1 ? 0.18 : 0.65));
  return base + (bloom + motion) * (1 - focus * 0.5);
}

export function damageScale(w, distance) {
  const ratio = Math.min(1, distance / w.range);
  if (w.pellets > 1) return 1.25 - ratio;
  return 1 - Math.max(0, ratio - 0.38) * (w.type === 4 ? 0.32 : 0.8);
}
