// Player-controlled craft use the same world coordinates and inputs as cars, with
// their own water and flight physics.
import { THREE, BOX, G, scene, toon, clamp, flash, lerp, particle, sfx, shake, wrapAngle } from './engine.js';
import { W, groundY, isLand, nearAABBs, onPier, pointInBuilding, shoreDist } from './world.js';

const WATER_Y = -0.45;
const BOAT_RANGE = 74;
const FLIGHT_RANGE = 88;
const FLIGHT_CEILING = 36;
const ROTOR_RADIUS = 4.6;
const WATER_COLOR = '#def6f3';

function box(parent, material, x, y, z, w, h, l) {
  const mesh = new THREE.Mesh(BOX, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, l);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

const HULL = [[-1.34, -3.1], [-1.4, 0.6], [-1.08, 2.3], [0, 3.65], [1.08, 2.3], [1.4, 0.6], [1.34, -3.1]];
const WATERLINE = [...HULL, [-1.37, -1.25], [1.37, -1.25], [0, -3.1]];
function hull(parent, material, y, depth, scale) {
  const shape = new THREE.Shape(HULL.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  const mesh = new THREE.Mesh(geo.rotateX(-Math.PI / 2), material);
  mesh.position.y = y;
  mesh.scale.set(scale, 1, scale);
  mesh.castShadow = true;
  parent.add(mesh);
}

function buildBoat(body) {
  const red = toon('#e44b42'), cream = toon('#fff1d0'), dark = toon('#232f40'), glass = toon('#4887a4');
  hull(body, dark, -0.54, 0.39, 0.86);
  hull(body, red, -0.15, 0.43, 1);
  hull(body, cream, 0.28, 0.09, 0.99);
  box(body, dark, 0, 0.42, -0.8, 2.05, 0.12, 3.25);
  box(body, cream, 0, 0.68, -1.65, 1.94, 0.46, 0.62);
  box(body, red, 0, 0.95, -1.88, 1.94, 0.46, 0.19);
  const windshield = box(body, glass, 0, 0.78, 1.03, 1.9, 0.75, 0.14);
  windshield.rotation.x = -0.35;
  box(body, red, 0, 0.4, 2.24, 0.35, 0.07, 1.6);
  box(body, dark, 0, 0.19, -3.25, 0.94, 0.87, 0.63);

  const pilot = new THREE.Group();
  pilot.position.set(0, 0.54, -0.56);
  pilot.visible = false;
  body.add(pilot);
  const shirt = toon('#ffffff'), skin = toon('#ffffff'), hat = toon('#ffffff');
  box(pilot, shirt, 0, 0.43, 0, 0.65, 0.63, 0.39);
  box(pilot, skin, 0, 0.97, 0, 0.48, 0.48, 0.45);
  box(pilot, hat, 0, 1.23, 0.1, 0.51, 0.12, 0.64);
  for (const side of [-1, 1]) box(pilot, skin, side * 0.32, 0.56, 0.31, 0.16, 0.16, 0.56);
  return { pilot, shirt, skin, hat };
}

function buildHelicopter(body) {
  const gold = toon('#efaa2f'), pale = toon('#ffe8b3'), dark = toon('#272d39'), glass = toon('#345971');
  box(body, dark, 0, 0.92, 0.1, 2.4, 0.44, 4.06);
  box(body, gold, 0, 1.61, -0.35, 2.56, 1.44, 3.27);
  box(body, glass, 0, 1.52, 1.48, 2.32, 1.25, 1.28).rotation.x = 0.17;
  box(body, pale, 0, 2.34, -0.4, 2.45, 0.14, 2.8);
  for (const side of [-1, 1]) {
    box(body, glass, side * 1.28, 1.85, 0.15, 0.12, 0.59, 1.42);
    box(body, dark, side * 1.48, 0.13, 0.08, 0.17, 0.24, 4.72);
    for (const z of [-1.15, 1.32]) box(body, dark, side * 1.24, 0.49, z, 0.15, 0.7, 0.21).rotation.z = side * 0.47;
  }
  box(body, gold, 0, 1.72, -3.31, 0.51, 0.5, 3.18);
  box(body, gold, 0, 2.1, -4.83, 0.22, 1.43, 0.78).rotation.x = -0.23;
  box(body, pale, 0, 1.76, -4.13, 2.2, 0.14, 0.53);
  box(body, dark, 0, 2.58, 0, 0.29, 0.46, 0.29);

  const rotor = new THREE.Group(), tail = new THREE.Group();
  rotor.position.y = 2.88;
  tail.position.set(0.18, 2.13, -4.91);
  body.add(rotor, tail);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Group();
    blade.rotation.y = i * Math.PI / 2;
    rotor.add(blade);
    box(blade, dark, 0, 0, 2.38, 0.32, 0.07, 4.4);
    box(blade, pale, 0, 0, 4.31, 0.33, 0.08, 0.5);
  }
  box(tail, dark, 0, 0, 0, 0.08, 1.72, 0.19);
  box(tail, dark, 0, 0, 0, 0.08, 0.19, 1.72);
  const disk = new THREE.Mesh(new THREE.RingGeometry(3.7, ROTOR_RADIUS, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#c4d1d4', transparent: true, opacity: 0, depthWrite: false }));
  rotor.add(disk);
  return { rotor, tail, disk };
}

function makeCraft(type, name, home, heading) {
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  scene.add(group);
  const parts = type === 'helicopter' ? buildHelicopter(body) : buildBoat(body);
  const maxHp = type === 'helicopter' ? 220 : 160;
  return {
    type, name, home, heading, group, body, ...parts, x: home.x, z: home.z, a: heading, hp: maxHp, maxHp,
    y: type === 'helicopter' ? groundY(home.x, home.z) : WATER_Y,
    vx: 0, vz: 0, vy: 0, speed: 0, throttle: 0, turn: 0, pitch: 0, roll: 0,
    spin: 0, landed: type === 'helicopter', effectT: 0, notice: '', noticeT: 0, idle: 0,
  };
}

export function spawnCraft() {
  G.craft = [
    makeCraft('speedboat', 'Speedboat', W.landmarks.speedboat, Math.PI / 2),
    makeCraft('helicopter', 'Helicopter', W.landmarks.helipad, Math.PI),
  ];
  for (const craft of G.craft) drawCraft(craft, 0);
}

function announce(craft, text) {
  craft.notice = text;
  craft.noticeT = 1.25;
}

function touchesBox(box, x, z, radius) {
  const dx = clamp(x, box.minX, box.maxX) - x, dz = clamp(z, box.minZ, box.maxZ) - z;
  return dx * dx + dz * dz < radius * radius;
}

function boatClear(x, z, a) {
  if (isLand(x, z) || onPier(x, z)) return false;
  const sin = Math.sin(a), cos = Math.cos(a);
  const boxes = nearAABBs(x, z, 4);
  for (const [u, v] of WATERLINE) {
    const px = x + u * cos + v * sin, pz = z - u * sin + v * cos;
    if (isLand(px, pz) || onPier(px, pz) || boxes.some((b) => touchesBox(b, px, pz, 0.24))) return false;
  }
  return true;
}

function helicopterClear(x, z, y) {
  return !nearAABBs(x, z, ROTOR_RADIUS).some((b) => b.h + 0.25 > y && touchesBox(b, x, z, ROTOR_RADIUS))
    && (y >= 2.3 || !G.cars.some((car) => Math.hypot(car.x - x, car.z - z) < 4.2));
}

function clearLanding(x, z) {
  const pad = 3.3, y = groundY(x, z);
  return isLand(x, z) && !onPier(x, z) && helicopterClear(x, z, y)
    && isLand(x - pad, z) && isLand(x + pad, z) && isLand(x, z - pad) && isLand(x, z + pad);
}

function moveCraft(craft, dt, range, clear) {
  const { x, z, vx, vz } = craft, nx = x + vx * dt, nz = z + vz * dt;
  if (x === nx && z === nz) return;
  const withinRange = (px, pz) => shoreDist(px, pz) <= range;
  const allowed = (px, pz) => withinRange(px, pz) && clear(px, pz);
  if (allowed(nx, nz)) { craft.x = nx; craft.z = nz; return; }

  // Keep the tangential part of the motion when brushing a dock or a building.
  if (allowed(nx, z)) craft.x = nx;
  else craft.vx *= -0.12;
  if (allowed(craft.x, nz)) craft.z = nz;
  else craft.vz *= -0.12;
  if (!withinRange(nx, nz)) {
    announce(craft, 'Open water ahead. Turn back toward the island.');
  } else if (Math.hypot(craft.vx - vx, craft.vz - vz) > 4.5 && craft.noticeT <= 0) {
    shake(clamp(Math.hypot(vx, vz) * 0.06, 0.25, 1.4));
    sfx('thud', x, z, 0.65);
    announce(craft, craft.type === 'speedboat' ? 'Shallows or dock. Reverse to clear it.' : 'Obstacle ahead. Climb or steer around it.');
    hitCraft(Math.max(0, (Math.hypot(vx, vz) - 11) * 0.8));
  }
}

function driveBoat(boat, dt, drive, steer, brake) {
  boat.throttle = lerp(boat.throttle, brake ? 0 : drive, 1 - Math.exp(-dt * 4));
  const sin = Math.sin(boat.a), cos = Math.cos(boat.a);
  const forward = boat.vx * sin + boat.vz * cos;
  const steerGain = clamp(Math.abs(forward) / 11, 0, 1);
  const reverse = forward < -0.3 || (Math.abs(forward) < 0.3 && drive < 0);
  const rudder = steer * (reverse ? -1 : 1) * (0.5 * Math.abs(boat.throttle) + 1.33 * steerGain);
  boat.turn = lerp(boat.turn, rudder, 1 - Math.exp(-dt * 7));
  const heading = wrapAngle(boat.a + boat.turn * dt);
  if (boatClear(boat.x, boat.z, heading)) boat.a = heading;

  const thrust = boat.throttle * (boat.throttle < 0 ? 12 : 21);
  const drag = brake ? 3.6 : 0.62 + Math.abs(forward) * 0.006;
  const forwardNext = clamp((forward + thrust * dt) * Math.exp(-drag * dt), -8, 28);
  const sideways = (boat.vx * cos - boat.vz * sin) * Math.exp(-(brake ? 4 : 2.15) * dt);
  boat.vx = forwardNext * sin + sideways * cos;
  boat.vz = forwardNext * cos - sideways * sin;
  moveCraft(boat, dt, BOAT_RANGE, (x, z) => boatClear(x, z, boat.a));
  boat.pitch = lerp(boat.pitch, -clamp(forwardNext / 28, 0, 1) * 0.14, dt * 4);
  boat.roll = lerp(boat.roll, clamp(-boat.turn * forwardNext * 0.008, -0.24, 0.24), dt * 4);
}

function flyHelicopter(heli, dt, drive, steer, lift) {
  heli.spin = lerp(heli.spin, 1, 1 - Math.exp(-dt * 2.4));
  const powered = heli.spin >= 0.62;
  heli.turn = lerp(heli.turn, powered ? steer * (heli.landed ? 0 : 1.8) : 0, 1 - Math.exp(-dt * 6));
  heli.a = wrapAngle(heli.a + heli.turn * dt);

  const forward = heli.landed || !powered ? 0 : drive;
  const top = forward < 0 ? 12 : 29, target = forward * top;
  const response = 1 - Math.exp(-dt * (forward ? 1.35 : 2.2));
  heli.vx = lerp(heli.vx, Math.sin(heli.a) * target, response);
  heli.vz = lerp(heli.vz, Math.cos(heli.a) * target, response);
  moveCraft(heli, dt, FLIGHT_RANGE, (x, z) => helicopterClear(x, z, heli.y));

  const goingDown = lift < 0 || heli.vy < 0;
  const landing = goingDown && heli.speed < 4 && clearLanding(heli.x, heli.z);
  const minY = landing || heli.landed ? groundY(heli.x, heli.z) : 2.4;
  heli.vy = lerp(heli.vy, powered ? lift * (lift < 0 ? 5.2 : 8.4) : 0, 1 - Math.exp(-dt * 5));
  let nextY = Math.min(FLIGHT_CEILING, heli.y + heli.vy * dt);
  if (goingDown && !heli.landed && !landing && nextY <= minY) {
    if (heli.noticeT <= 0) announce(heli, heli.speed >= 4 ? 'Ease off W and S to land.' : 'Find clear ground to land.');
    nextY = Math.min(minY, heli.y);
    heli.vy = 0;
  }
  if (nextY < heli.y && !helicopterClear(heli.x, heli.z, nextY)) {
    if (heli.noticeT <= 0) announce(heli, 'Find clear ground to land.');
    nextY = heli.y;
    heli.vy = 0;
  }
  if (nextY <= minY && (landing || heli.landed)) {
    if (!heli.landed) sfx('thud', heli.x, heli.z, 0.55);
    heli.y = minY;
    heli.vy = 0;
    heli.landed = true;
  } else {
    heli.y = nextY;
    heli.landed = false;
  }
  if (heli.y === FLIGHT_CEILING && heli.vy > 0) heli.vy = 0;
  heli.pitch = lerp(heli.pitch, forward * 0.18, dt * 5);
  heli.roll = lerp(heli.roll, clamp(-heli.turn * heli.speed * 0.008, -0.28, 0.28), dt * 4);
}

function emitEffects(craft, dt) {
  craft.effectT -= dt;
  if (craft.effectT > 0) return;
  if (craft.type === 'speedboat' && craft.speed > 3) {
    craft.effectT = 0.025 + 0.65 / (craft.speed + 6);
    const fx = Math.sin(craft.a), fz = Math.cos(craft.a), speed = craft.speed;
    const trailing = (craft.vx * fx + craft.vz * fz) >= 0 ? -3 : 2.8;
    for (const side of [-1, 1]) {
      const x = craft.x + fx * trailing + fz * side, z = craft.z + fz * trailing - fx * side;
      if (isLand(x, z) || onPier(x, z)) continue;
      particle(x, WATER_Y + 0.09, z, side * fz * 2.8, 0, -side * fx * 2.8, 0.72, 0.27 + speed * 0.019, WATER_COLOR, { s1: 0.04, drag: 1.8 });
      particle(x, WATER_Y + 0.15, z, side * fz * 2, 0.8, -side * fx * 2, 0.21, 0.08 + speed * 0.004, '#ffffff');
    }
  } else if (craft.type === 'helicopter' && craft.spin > 0.65 && craft.y < 7) {
    craft.effectT = 0.07;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      const x = craft.x + dx * 2.4, z = craft.z + dz * 2.4, land = isLand(x, z) || onPier(x, z);
      particle(x, land ? groundY(x, z) + 0.28 : WATER_Y + 0.15, z,
        dx * 5, 0.2, dz * 5, 0.48, 0.32, land ? '#ceb89a' : WATER_COLOR, { s1: 0.07, drag: 1.5 });
    }
  }
}

function drawCraft(craft, dt) {
  const boat = craft.type === 'speedboat', t = G.time;
  const bob = boat ? Math.sin(t * (2.1 + craft.speed * 0.14)) * (0.09 + craft.speed * 0.003) : 0;
  craft.group.position.set(craft.x, craft.y + bob, craft.z);
  craft.group.rotation.y = craft.a;
  craft.body.rotation.x = craft.pitch + (boat ? Math.sin(t * 2.2) * 0.028 : 0);
  craft.body.rotation.z = craft.roll + (boat ? Math.sin(t * 1.9) * 0.045 : 0);
  if (boat) craft.pilot.visible = craft === G.playerCraft && craft.hp > 0;
  else {
    craft.rotor.rotation.y += dt * craft.spin * 35;
    craft.tail.rotation.x += dt * craft.spin * 55;
    craft.disk.material.opacity = craft.spin * 0.16;
  }
}

export function nearbyCraft(player) {
  return G.craft.find((craft) => craft.speed < 2.5 && (craft.type === 'speedboat' || craft.landed)
    && Math.hypot(player.x - craft.x, player.z - craft.z) < (craft.type === 'speedboat' ? 5 : 4.4));
}

export function boardCraft(craft) {
  const player = G.player;
  G.playerCraft = craft;
  player.inCar = craft;
  player.aiming = player.swim = G.surrender = G.aimHot = false;
  player.vx = player.vz = 0;
  player.x = craft.x;
  player.z = craft.z;
  sfx('door', craft.x, craft.z);
  if (craft.type === 'helicopter') announce(craft, 'Hold SPACE to take off.');
  else {
    craft.shirt.color.copy(player.o.shirt);
    craft.skin.color.copy(player.o.skin);
    craft.hat.color.copy(player.o.hat?.c ?? player.o.hair);
  }
}

export function hitCraft(damage) {
  const craft = G.playerCraft;
  if (!craft || damage <= 0 || G.state !== 'play') return;
  craft.hp = Math.max(0, craft.hp - damage);
  if (craft.hp > 0) return;
  flash(craft.x, craft.y + 1, craft.z, 24, 32);
  shake(2);
  sfx('boom', craft.x, craft.z);
  G.player.hp = 0;
  G.player.die(null, 0, 0, 'wreck');
}

const EXIT_ANGLES = [Math.PI / 2, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, Math.PI, 0];
export function leaveCraft(force = false) {
  const craft = G.playerCraft, player = G.player;
  if (!craft) return false;
  const isBoat = craft.type === 'speedboat';
  if (!force && (isBoat ? craft.speed > 5 : !craft.landed || craft.speed > 1.5)) {
    announce(craft, isBoat ? 'Slow down to get out.' : 'Land before getting out.');
    return false;
  }

  let exit = null, water = null;
  for (const radius of [2.8, 4.2, 5.2]) {
    for (const angle of EXIT_ANGLES) {
      const a = craft.a + angle, x = craft.x + Math.sin(a) * radius, z = craft.z + Math.cos(a) * radius;
      if (pointInBuilding(x, z, 0.85)) continue;
      if (isLand(x, z) || onPier(x, z)) { exit = { x, z }; break; }
      water ??= { x, z };
    }
    if (exit) break;
  }
  if (!exit && !isBoat && !force) {
    announce(craft, 'Move to a clear spot to get out.');
    return false;
  }
  const { x, z } = exit || water || craft;
  player.x = x;
  player.z = z;
  player.y = groundY(x, z);
  player.vx = player.vz = 0;
  player.yaw = craft.a;
  player.swim = !isLand(x, z) && !onPier(x, z);
  player.inCar = null;
  G.playerCraft = null;
  sfx('door', x, z);
  return true;
}

export function resetCraft(craft) {
  Object.assign(craft, {
    x: craft.home.x, z: craft.home.z, a: craft.heading,
    y: craft.type === 'speedboat' ? WATER_Y : groundY(craft.home.x, craft.home.z),
    vx: 0, vz: 0, vy: 0, speed: 0, throttle: 0, turn: 0, pitch: 0, roll: 0, spin: 0,
    landed: craft.type === 'helicopter', effectT: 0, noticeT: 0, idle: 0, hp: craft.maxHp,
  });
}

export function updateCraft(dt, drive, steer, brake, lift) {
  for (const craft of G.craft) {
    craft.noticeT -= dt;
    const controlled = craft === G.playerCraft;
    if (controlled) {
      craft.idle = 0;
      if (craft.type === 'speedboat') driveBoat(craft, dt, drive, steer, brake);
      else flyHelicopter(craft, dt, drive, steer, lift);
    } else {
      craft.idle += dt;
      if (craft.type === 'speedboat' && craft.speed > 0.1) driveBoat(craft, dt, 0, 0, true);
      craft.spin *= Math.exp(-dt * 1.3);
      if (craft.idle > 35 && (craft.x !== craft.home.x || craft.z !== craft.home.z)) {
        const distance = Math.hypot(craft.x - G.player.x, craft.z - G.player.z);
        const stranded = craft.type === 'speedboat' && shoreDist(craft.x, craft.z) > 34 && distance > 45 && !G.player.swim;
        if (distance > 145 || stranded) resetCraft(craft);
      }
    }
    craft.speed = Math.hypot(craft.vx, craft.vz);
    if (controlled || craft.speed > 0.1 || craft.spin > 0.01) emitEffects(craft, dt);
    drawCraft(craft, dt);
  }
}
