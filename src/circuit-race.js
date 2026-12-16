import { THREE, G, scene, clamp, wrapAngle, sfx } from './engine.js';
import { W, surfaceAt } from './world.js';
import { Car, removeCar } from './vehicles.js';
import { driveCircuit } from './autopilot.js';
import { terrainSpeeds } from './getaway.js';
import { inCircuitRect } from './circuit-map.js';
import * as HUD from './hud.js';

const LAPS = 3;
const GRID = [
  ['racegt', '#ed574e', 0.96], ['supercar', '#b7df3e', 0.92],
  ['racegt', '#e6bb46', 0.98], ['ev', '#e8e4db', 1],
  ['racegt', '#417ed4', 0.94], ['muscle', '#ea8b46', 0.99],
];
const HOLD = { thr: 0, steer: 0, hb: true };
const GATE = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: '#ffd360', transparent: true, opacity: 0.6, depthWrite: false }));
GATE.visible = false;
scene.add(GATE);

let fleet = [], gates = [], resetIn = 0;
const turnAngle = (a, b) => wrapAngle(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz));
const cycle = (i, n) => ((i % n) + n) % n;
function formatTime(t) {
  const cs = Math.floor(t * 100);
  return Math.floor(cs / 6000) + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
}

function racingLine(car, track) {
  const base = track.pts, n = base.length, terrain = terrainSpeeds(car);
  const pts = base.map((p, i) => {
    const bend = turnAngle(base[cycle(i - 6, n)], base[cycle(i + 6, n)]);
    const apex = clamp(bend * -5.3, -3.15, 3.15);
    return { x: p.x - p.dz * apex, z: p.z + p.dx * apex };
  });
  for (let i = 0; i < n; i++) {
    const prev = pts[cycle(i - 1, n)], next = pts[(i + 1) % n], p = pts[i];
    const d = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
    p.dx = (next.x - prev.x) / d;
    p.dz = (next.z - prev.z) / d;
  }
  const grip = (car.T.gripF + car.T.gripR) * terrain.track.grip * 0.59;
  for (let i = 0; i < n; i++) {
    const curvature = Math.abs(turnAngle(pts[cycle(i - 3, n)], pts[(i + 3) % n])) / (track.step * 6);
    pts[i].v = Math.min(terrain.track.cruise, Math.sqrt(grip / Math.max(0.001, curvature)));
  }
  for (let i = n * 2 - 1; i >= 0; i--) {
    const p = pts[i % n], next = pts[(i + 1) % n], d = Math.hypot(next.x - p.x, next.z - p.z);
    p.v = Math.min(p.v, Math.sqrt(next.v ** 2 + 2 * car.T.brake * 0.71 * d));
  }
  return { pts, terrain, loop: true, step: track.step };
}

function circuitPilot(car, pace = 1, interval = 0.12, stagger = 0) {
  const line = racingLine(car, W.circuit);
  let best = 0, dist = Infinity;
  for (let i = 0; i < line.pts.length; i++) {
    const p = line.pts[i], d = Math.hypot(car.x - p.x, car.z - p.z);
    if (d < dist) { best = i; dist = d; }
  }
  const p = line.pts[best], offset = (car.z - p.z) * p.dx - (car.x - p.x) * p.dz;
  return { i: best, l: clamp(offset, -5.6, 5.6), sf: 1, line, pace, planT: stagger, planInterval: interval };
}

export function spawnGrid() {
  for (const car of fleet) if (G.cars.includes(car)) removeCar(car);
  const t = W.circuit;
  const count = Math.round(t.pts.length * t.step / 13);
  gates = Array.from({ length: count }, (_, i) => t.pts[Math.round(i * t.pts.length / count)]);
  fleet = GRID.map(([type, color], i) => {
    const p = t.pts[0], row = 7 + Math.floor(i / 2) * 6.7, side = i % 2 ? -3.25 : 3.25;
    const car = new Car(type, p.x - p.dx * row - p.dz * side, p.z - p.dz * row + p.dx * side, Math.atan2(p.dx, p.dz), color);
    car.keep = true;
    car.gridSlot = i;
    return car;
  });
}

export function startCircuitRace(car) {
  if (G.trackRace || resetIn > 0 || !fleet.includes(car)) return false;
  const drivers = fleet.filter((c) => !c.wreck && G.cars.includes(c)).map((c) => ({
    car: c, gate: 0, x: c.x, z: c.z, lapStart: 0, bestLap: null, rank: 0, finished: false,
    pilot: c === car ? null : circuitPilot(c, GRID[c.gridSlot][2], 0.24, c.gridSlot * 0.045),
  }));
  const player = drivers.find((d) => d.car === car);
  if (!player || drivers.length < 2) return false;
  for (const d of drivers) if (d !== player) {
    d.car.driver = 'circuit';
    d.car.sleep = false;
  }
  G.trackRace = { drivers, player, t: 0, count: 3.25, countText: 0, finishers: 0, phase: 'grid', assist: false };
  G.trackPractice = null;
  HUD.banner('NORTH HEAD GRAND PRIX', `${LAPS} laps   ·   ${drivers.length} cars`, 2.2);
  return true;
}

function nextGate(d) { return gates[d.gate % gates.length]; }

function advanceDriver(d, t, dt) {
  if (d.finished || d.car.wreck) return null;
  const p = nextGate(d), car = d.car;
  let finish = null;
  const a = (d.x - p.x) * p.dx + (d.z - p.z) * p.dz;
  const b = (car.x - p.x) * p.dx + (car.z - p.z) * p.dz;
  if (a <= 0 && b > 0) {
    const f = -a / (b - a), x = d.x + (car.x - d.x) * f, z = d.z + (car.z - d.z) * f;
    const across = (z - p.z) * p.dx - (x - p.x) * p.dz;
    if (Math.abs(across) <= W.circuit.half + 2.4) {
      const crossed = t - dt * (1 - f);
      if (d.gate % gates.length === 0) {
        if (d.gate > 0) d.bestLap = Math.min(d.bestLap ?? Infinity, crossed - d.lapStart);
        d.lapStart = crossed;
      }
      d.gate++;
      if (d.gate > LAPS * gates.length) finish = crossed;
    }
  }
  d.x = car.x;
  d.z = car.z;
  const next = nextGate(d);
  d.rank = d.gate - Math.min(0.99, Math.hypot(car.x - next.x, car.z - next.z) / 18);
  return finish;
}

export function circuitRivalInput(car, dt) {
  const race = G.trackRace;
  const d = race?.drivers.find((driver) => driver.car === car);
  if (!d || race.phase !== 'race') return HOLD;
  return driveCircuit(car, d.pilot, dt);
}

export function circuitControls(car, dt, manual) {
  const race = G.trackRace;
  if (race?.player.car === car && race.phase !== 'result') {
    if (G.pressed.KeyV) race.assist = !race.assist;
    if (manual) race.assist = false;
    if (race.phase === 'grid') return { input: HOLD, prompt: race.assist ? 'RACE AUTODRIVE READY' : 'V  race autodrive' };
    if (race.assist && !race.player.pilot) race.player.pilot = circuitPilot(car);
    const input = race.assist ? driveCircuit(car, race.player.pilot, dt) : undefined;
    if (!race.assist) race.player.pilot = null;
    return { input, prompt: race.assist ? 'V  take the wheel' : 'V  race autodrive' };
  }
  if (race?.player.car === car && race.assist && race.phase === 'result') {
    if (manual || G.pressed.KeyV || G.pressed.KeyG) {
      race.assist = false;
      return { input: undefined, prompt: 'E  exit to reset the grid' };
    }
    const input = car.fwdSpeed > 1.3 ? { thr: -1, steer: 0, hb: false } : HOLD;
    return { input, prompt: 'E  exit to reset the grid' };
  }

  if (G.trackPractice?.car === car && (manual || G.pressed.KeyV || G.pressed.KeyG
    || car.wreck || car.fire > 0 || !inCircuitRect(W.circuit.site, car.x, car.z))) {
    G.trackPractice = null;
    return { input: undefined, prompt: 'V  race autodrive' };
  }
  if (G.pressed.KeyV && !manual && surfaceAt(car.x, car.z) === 'track') {
    G.trackPractice = { car, pilot: circuitPilot(car) };
  }
  if (G.trackPractice?.car === car) return { input: driveCircuit(car, G.trackPractice.pilot, dt), prompt: 'V  take the wheel' };
  return null;
}

function endRace(race, result) {
  for (const d of race.drivers) if (d !== race.player && d.car.driver === 'circuit') d.car.driver = null;
  GATE.visible = false;
  G.circuitGate = null;
  race.phase = 'result';
  race.result = result;
  race.resultT = 7;
  if (result === 'finished') {
    const place = race.player.finished;
    const reward = [0, 650, 350, 200][place] || 100;
    G.fn.earn(reward);
    HUD.banner(place === 1 ? 'RACE WINNER' : `FINISHED ${place} / ${race.drivers.length}`, `${formatTime(race.t)}   ·   +$${reward}`, 4);
    sfx(place === 1 ? 'win' : 'check');
  } else HUD.banner('RACE ENDED', result, 2.5);
}

export function updateCircuit(dt) {
  if (G.trackPractice && G.trackPractice.car !== G.playerCar) G.trackPractice = null;
  const race = G.trackRace;
  if (!race) {
    if (resetIn > 0 && (resetIn -= dt) <= 0) { resetIn = 0; spawnGrid(); }
    else if (resetIn <= 0 && !fleet.includes(G.playerCar) && fleet.some((c) => c.wreck || c.sinking !== undefined)
      && Math.hypot(G.player.x - W.circuit.grid.x, G.player.z - W.circuit.grid.z) > 60) spawnGrid();
    return;
  }
  if (race.phase === 'result') {
    race.resultT -= dt;
    if (race.resultT <= 0) G.circuitHud = null;
    if (!fleet.includes(G.playerCar)) { G.trackRace = null; G.circuitHud = null; resetIn = 2; }
    return;
  }
  const car = race.player.car;
  if (G.state !== 'play' || car.wreck || car.fire > 0 || car.sinking !== undefined || G.playerCar !== car) {
    endRace(race, 'You left the race');
    G.circuitHud = null;
    return;
  }
  if (race.phase === 'grid') {
    race.count -= dt;
    const number = Math.max(0, Math.ceil(race.count));
    if (number !== race.countText) {
      race.countText = number;
      if (number <= 3) sfx('check', undefined, undefined, 1, number === 0 ? 1.3 : 0.72);
    }
    if (number === 0) { race.phase = 'race'; HUD.banner('GO!', '', 0.85); }
    else G.circuitHud = { title: 'NORTH HEAD GRAND PRIX', detail: `STARTS IN ${Math.min(3, number)}` };
    return;
  }
  race.t += dt;
  race.offSite = inCircuitRect(W.circuit.site, car.x, car.z) ? 0 : (race.offSite || 0) + dt;
  if (race.offSite > 4) { endRace(race, 'You left the circuit'); G.circuitHud = null; return; }
  const finishes = [];
  for (const d of race.drivers) {
    const time = advanceDriver(d, race.t, dt);
    if (time !== null) finishes.push({ d, time });
  }
  for (const { d, time } of finishes.sort((a, b) => a.time - b.time)) {
    d.finished = ++race.finishers;
    if (d === race.player) race.t = time;
  }
  const player = race.player;
  const place = player.finished || 1 + race.drivers.filter((d) => d !== player && (d.finished || d.rank > player.rank)).length;
  const lap = Math.min(LAPS, 1 + Math.floor(Math.max(0, player.gate - 1) / gates.length));
  G.circuitHud = {
    title: `LAP ${lap} / ${LAPS}   ·   POS ${place} / ${race.drivers.length}`,
    detail: `${formatTime(race.t)}${player.bestLap ? '   ·   BEST ' + formatTime(player.bestLap) : ''}`,
  };
  if (player.finished) { endRace(race, 'finished'); return; }
  const gate = nextGate(player);
  G.circuitGate = gate;
  GATE.visible = true;
  GATE.position.set(gate.x, 0.093, gate.z);
  GATE.rotation.y = Math.atan2(gate.dx, gate.dz);
  GATE.scale.set(W.circuit.half * 1.84, 1, 0.48);
}
