// Cars: arcade physics, damage/fire/explosions, lane-following AI.
import { THREE, scene, G, toon, clamp, wrapAngle, particle, flash, sfx, pick, distToPlayer, decal, hitstop, slowmo, kick, shake, ring, ghostMat } from './engine.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { W, circleVsWorld, groundY, surfaceAt, shoreDist, neighbor, DIRS, axisOf, lightState, roadRoute, nearestNode, lineOfSight, dirBetween, pointInBuilding } from './world.js';
import { onRunway, takeoff, fly, RISE } from './driving.js';
import * as S from './sprites.js';

// Handling data, in the spirit of classic top-down crime games' per-car tables:
// thrust/top speed, brakes, steering lock and turn-in speed, front/rear tyre grip,
// how much the handbrake lets the tail out, and how much throttle kicks it out.
export const TYPES = {
  compact: { len: 3.9, w: 1.9, bh: 0.65, cab: { w: 1.7, h: 0.6, l: 2.0, z: -0.1 }, accel: 17, max: 28, brake: 28, lock: 0.62, turnIn: 4.5, gripF: 14.0, gripR: 15.7, hb: 0.3, power: 0.1, mass: 0.8, hp: 90, colors: ['#e63946', '#f1faee', '#a8dadc', '#ffb703', '#8ecae6', '#90be6d'], weight: 3 },
  sedan: { len: 4.6, w: 2.1, bh: 0.7, cab: { w: 1.85, h: 0.6, l: 2.3, z: -0.2 }, accel: 18, max: 33, brake: 28, lock: 0.56, turnIn: 4, gripF: 14.0, gripR: 15.7, hb: 0.3, power: 0.12, mass: 1, hp: 110, colors: ['#264653', '#e9c46a', '#f4f4f4', '#3a3a3a', '#9b2226', '#457b9d', '#6c757d'], weight: 4 },
  pickup: { len: 5.1, w: 2.2, bh: 0.85, cab: { w: 2.0, h: 0.7, l: 1.7, z: 0.5 }, bed: true, accel: 16, max: 31, brake: 24, lock: 0.52, turnIn: 3.5, gripF: 12.5, gripR: 14.0, hb: 0.28, power: 0.2, mass: 1.4, hp: 140, colors: ['#7f5539', '#bc4749', '#f2e8cf', '#386641', '#1d3557'], weight: 2 },
  van: { len: 5.0, w: 2.2, bh: 1.7, van: true, accel: 13, max: 26, brake: 22, lock: 0.5, turnIn: 3.2, gripF: 11.0, gripR: 12.3, hb: 0.35, power: 0.05, mass: 1.5, hp: 150, colors: ['#ffffff', '#e5e5e5', '#fca311', '#2a9d8f'], weight: 2 },
  sports: { len: 4.5, w: 2.1, bh: 0.5, cab: { w: 1.7, h: 0.45, l: 1.8, z: -0.4 }, accel: 32, max: 54, brake: 34, lock: 0.56, turnIn: 5.5, gripF: 18.0, gripR: 20.2, hb: 0.25, power: 0.18, mass: 0.9, hp: 100, colors: ['#d00000', '#ffba08', '#3f37c9', '#111111', '#80ffdb'], weight: 0.6 },
  beater: { name: 'Rustbucket', len: 4.1, w: 1.86, bh: 0.69, cab: { w: 1.68, h: 0.63, l: 2.18, z: -0.24 }, accel: 11.5, max: 23, brake: 22, lock: 0.61, turnIn: 3.6, gripF: 11.5, gripR: 11.9, hb: 0.24, power: 0.09, mass: 0.82, hp: 62, styling: 'rust', value: 100, colors: ['#a98b72', '#899360', '#82635f', '#b4a286'], weight: 1.5 },
  wagon: { name: 'Estate wagon', len: 4.85, w: 2.07, bh: 0.7, cab: { w: 1.83, h: 0.65, l: 3.05, z: -0.48 }, accel: 16.5, max: 31, brake: 27, lock: 0.55, turnIn: 3.7, gripF: 13.8, gripR: 15.8, hb: 0.37, power: 0.09, mass: 1.19, hp: 130, styling: 'rails', value: 390, colors: ['#627478', '#6b443f', '#dad2bf', '#293946'], weight: 2 },
  suv: { name: 'Trail SUV', len: 4.95, w: 2.24, bh: 0.91, cab: { w: 1.98, h: 0.78, l: 2.95, z: -0.42 }, accel: 17.5, max: 33, brake: 26, lock: 0.54, turnIn: 3.35, gripF: 14.8, gripR: 16.7, hb: 0.42, power: 0.1, mass: 1.56, hp: 190, styling: 'rails', value: 570, colors: ['#48624f', '#2a333e', '#c7aa76', '#bbb8b2'], weight: 1.55 },
  muscle: { name: 'V8 coupe', len: 5.05, w: 2.18, bh: 0.72, cab: { w: 1.81, h: 0.46, l: 1.82, z: -0.58 }, accel: 26, max: 49, brake: 28, lock: 0.56, turnIn: 4.15, gripF: 15, gripR: 16, hb: 0.24, power: 0.36, mass: 1.27, hp: 147, styling: 'stripe', value: 740, colors: ['#da6b2e', '#343a3d', '#647b4a', '#79233a'], weight: 0.85 },
  hatch: { name: 'Rally hatch', len: 4.04, w: 1.98, bh: 0.68, cab: { w: 1.75, h: 0.57, l: 2.36, z: -0.32 }, accel: 24, max: 43, brake: 32, lock: 0.63, turnIn: 5.7, gripF: 16.9, gripR: 18.5, hb: 0.34, power: 0.08, mass: 0.87, hp: 103, styling: 'wing', value: 660, colors: ['#66a0e7', '#e9d771', '#fcf2df', '#df4751'], weight: 1.3 },
  ev: { name: 'Tesla Model 3', len: 4.7, w: 2.04, bh: 0.61, cab: { w: 1.8, h: 0.47, l: 2.48, z: -0.23 }, accel: 29, max: 49, brake: 31, lock: 0.55, turnIn: 4.5, gripF: 16.5, gripR: 18.3, hb: 0.42, power: 0.04, mass: 1.38, hp: 137, styling: 'glass', electric: true, value: 1050, colors: ['#f2f2ee', '#97a5b5', '#25333e', '#a82438'], weight: 0.7 },
  supercar: { name: 'Lamborghini Huracán', len: 4.6, w: 2.16, bh: 0.46, cab: { w: 1.73, h: 0.37, l: 1.57, z: -0.33 }, accel: 42, max: 76, brake: 43, lock: 0.6, turnIn: 6, gripF: 22.1, gripR: 24.7, hb: 0.28, power: 0.17, mass: 0.99, hp: 118, styling: 'wedge', value: 2400, colors: ['#b6eb36', '#f5ad21', '#f7f0e9', '#813dce'], weight: 0.19 },
  racegt: { name: 'Circuit GT', len: 4.71, w: 2.12, bh: 0.49, cab: { w: 1.73, h: 0.43, l: 1.82, z: -0.16 }, accel: 35, max: 64, brake: 42, lock: 0.59, turnIn: 6.1, gripF: 22.8, gripR: 24.3, hb: 0.29, power: 0.14, mass: 1.02, hp: 132, styling: 'wing', value: 1650, colors: ['#ef5451', '#f8cf59', '#2999b6', '#f1f1e8'], weight: 0.18 },
  police: { len: 4.7, w: 2.1, bh: 0.7, cab: { w: 1.85, h: 0.6, l: 2.3, z: -0.2 }, accel: 26, max: 46, brake: 32, lock: 0.56, turnIn: 5, gripF: 17.0, gripR: 19.0, hb: 0.3, power: 0.15, mass: 1.3, hp: 170, colors: ['#f4f4f4'], weight: 0, police: true },
  swat: { len: 5.4, w: 2.4, bh: 1.9, van: true, accel: 18, max: 36, brake: 26, lock: 0.5, turnIn: 3.5, gripF: 14.0, gripR: 15.7, hb: 0.3, power: 0.05, mass: 2.2, hp: 320, colors: ['#22262e'], weight: 0, police: true },
};
const CIV = Object.keys(TYPES).filter((k) => TYPES[k].weight > 0);
export function randomType(r = Math.random) {
  const tot = CIV.reduce((s, k) => s + TYPES[k].weight, 0);
  let v = r() * tot;
  for (const k of CIV) { v -= TYPES[k].weight; if (v <= 0) return k; }
  return 'sedan';
}

function cbox(w, h, d, x, y, z, col) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const geoCache = {};
function carGeos(type) {
  if (geoCache[type]) return geoCache[type];
  const T = TYPES[type], y0 = 0.35, paint = [], trim = [];
  const glass = '#26324d';
  const shell = cbox(T.w, T.bh, T.len, 0, y0 + T.bh / 2, 0, '#ffffff');
  if (T.styling === 'wedge') {
    const p = shell.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0 && p.getY(i) > y0 + 0.1) {
      p.setXY(i, p.getX(i) * 0.87, p.getY(i) - 0.19);
    }
    shell.computeVertexNormals();
  }
  paint.push(shell);
  if (T.van) {
    trim.push(cbox(T.w - 0.2, 0.6, 0.06, 0, y0 + T.bh - 0.45, T.len / 2 + 0.01, glass));
    trim.push(cbox(T.w + 0.02, 0.45, 1.4, 0, y0 + T.bh - 0.45, 1.3, glass));
  } else {
    const c = T.cab;
    trim.push(cbox(c.w, c.h, c.l, 0, y0 + T.bh + c.h / 2, c.z, glass));
    const roof = cbox(c.w - 0.04, 0.12, c.l - 0.4, 0, y0 + T.bh + c.h + 0.06, c.z, T.electric ? '#202b3b' : '#ffffff');
    (T.electric ? trim : paint).push(roof);
  }
  const deck = y0 + T.bh;
  if (T.styling === 'rust') {
    trim.push(cbox(T.w * 0.91, 0.025, 0.98, 0, deck + 0.025, 1.39, '#614e45'));
    trim.push(cbox(0.018, 0.24, 1.45, -T.w / 2 - 0.012, y0 + 0.26, -0.33, '#8870a0'));
  } else if (T.styling === 'rails') {
    for (const x of [-0.72, 0.72]) trim.push(cbox(0.08, 0.12, 1.94, x, deck + T.cab.h + 0.15, T.cab.z, '#313437'));
  } else if (T.styling === 'stripe') {
    for (const x of [-0.16, 0.16]) trim.push(cbox(0.18, 0.02, 1.48, x, deck + 0.02, 1.54, '#eee5d2'));
    trim.push(cbox(0.6, 0.16, 0.68, 0, deck + 0.08, 1.15, '#292b30'));
  } else if (T.styling === 'wing' || T.styling === 'wedge') {
    const wingZ = -T.len / 2 + 0.32, lift = type === 'racegt' ? 0.39 : 0.2;
    for (const x of [-0.58, 0.58]) trim.push(cbox(0.12, lift, 0.18, x, deck + lift / 2, wingZ, '#242631'));
    trim.push(cbox(T.w * 0.92, 0.09, 0.39, 0, deck + lift, wingZ, '#242631'));
    if (type === 'racegt') {
      trim.push(cbox(0.34, 0.025, 1.08, 0.12, deck + 0.025, 1.48, '#f8ecd5'));
      trim.push(cbox(0.34, 0.023, 1.14, 0.12, deck + T.cab.h + 0.13, T.cab.z, '#f8ecd5'));
    }
    if (T.styling === 'wedge') for (const x of [-0.86, 0.86]) trim.push(cbox(0.27, 0.04, 0.69, x, deck + 0.02, -0.77, '#222b34'));
  }
  if (T.bed) trim.push(cbox(T.w - 0.3, 0.04, 1.9, 0, y0 + T.bh + 0.01, -T.len / 2 + 1.15, '#3a3a3a'));
  if (T.police) trim.push(cbox(T.w + 0.02, 0.32, T.len * 0.55, 0, y0 + 0.28, 0, '#16161c'));
  for (const s of [-1, 1]) {
    trim.push(cbox(0.42, 0.18, 0.06, s * (T.w / 2 - 0.35), y0 + T.bh - 0.22, T.len / 2 + 0.02, '#fff6c8'));
    trim.push(cbox(0.42, 0.16, 0.06, s * (T.w / 2 - 0.35), y0 + T.bh - 0.22, -T.len / 2 - 0.02, '#e02424'));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) trim.push(cbox(0.36, 0.7, 0.7, sx * (T.w / 2 - 0.12), 0.35, sz * (T.len / 2 - 0.85), '#1b1b1f'));
  const pg = mergeGeometries(paint), tg = mergeGeometries(trim), og = mergeGeometries([pg, tg]);
  og.computeBoundingBox();
  return (geoCache[type] = { pg, tg, og });
}
const TRIM_MAT = toon('#ffffff', { vertexColors: true });
const BUMPER_MAT = toon('#2b2a30');
const BLINK_MAT = new THREE.MeshBasicMaterial({ color: '#ffb020' });
const BRAKE_MAT = new THREE.MeshBasicMaterial({ color: '#ff3030' }), REV_MAT = new THREE.MeshBasicMaterial({ color: '#f4f4f4' });
const lampGeo = new THREE.BoxGeometry(0.5, 0.2, 0.1);
export const HEAD_MAT = new THREE.MeshBasicMaterial({ map: S.beamTex(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
// plane runs forward from the bumper: after rotateX the canvas top sits at -z, so shift it to start at 0
const headGeo = new THREE.PlaneGeometry(4.4, 9).rotateX(-Math.PI / 2).translate(0, 0, 4.5);
const LAMP_ON = new THREE.MeshBasicMaterial({ color: '#fffbe6' }), TAIL_ON = new THREE.MeshBasicMaterial({ color: '#c0182a' });
const lampGlowGeo = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2);
let GLOW_MAT = null;
const RED = new THREE.MeshBasicMaterial({ color: '#ff2030' }), BLUE = new THREE.MeshBasicMaterial({ color: '#2050ff' }), DIM = new THREE.MeshBasicMaterial({ color: '#40202a' }), DIMB = new THREE.MeshBasicMaterial({ color: '#202040' });

let nextId = 1;
const GHOST = ghostMat('#ffd23f');
const inertia = (c) => (c.T.mass * (c.T.len * c.T.len + c.T.w * c.T.w)) / 9;
export class Car {
  constructor(type, x, z, a, color) {
    this.id = nextId++; this.type = type; this.T = TYPES[type];
    this.x = x; this.z = z; this.y = groundY(x, z); this.a = a; this.vx = 0; this.vz = 0; this.av = 0; this.vy = 0; this.hop = 0;
    this.hp = this.maxHp = this.T.hp; this.driver = null; this.ai = null; this.fire = 0; this.wreck = false; this.sleep = true;
    this.cops = 0; this.siren = false; this.driverOutfit = null; this.idleT = 0; this.blockT = 0;
    const g = carGeos(type);
    this.mat = toon(color || pick(this.T.colors), { vertexColors: true });
    const grp = (this.group = new THREE.Group());
    const paint = new THREE.Mesh(g.pg, this.mat); paint.castShadow = true;
    const trim = new THREE.Mesh(g.tg, TRIM_MAT); trim.castShadow = true;
    const s = new THREE.Vector3(); g.og.boundingBox.getSize(s);
    void s;
    grp.add(paint, trim); this.paintM = paint; this.trimM = trim; this.dents = null;
    this.ghost = new THREE.Mesh(g.pg, GHOST); this.ghost.visible = false; this.ghost.renderOrder = 10; grp.add(this.ghost);
    grp.rotation.order = 'YXZ'; this.roll = this.pitch = this.rollV = this.pitchV = 0; this.flats = 0; this.shotTyres = 0; this.burnT = 0; this.wheelspin = 0;
    this.parts = [];
    for (const sz of [1, -1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(this.T.w + 0.06, 0.26, 0.32), BUMPER_MAT);
      b.position.set(0, 0.55, sz * (this.T.len / 2 + 0.1)); grp.add(b); this.parts.push(b);
    }
    this.head = new THREE.Mesh(headGeo, HEAD_MAT); this.head.position.set(0, 0.3, this.T.len / 2 + 0.1); this.head.visible = false; this.head.renderOrder = 4; grp.add(this.head);
    // emissive lamp faces that switch on at night
    this.lamps = [];
    if (!GLOW_MAT) GLOW_MAT = new THREE.MeshBasicMaterial({ map: S.glowTex(), color: '#fff3c4', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(lampGeo, LAMP_ON); f.position.set(sx * (this.T.w / 2 - 0.35), 0.35 + this.T.bh - 0.22, this.T.len / 2 + 0.06); f.visible = false; grp.add(f); this.lamps.push(f);
      const g = new THREE.Mesh(lampGlowGeo, GLOW_MAT); g.position.set(sx * (this.T.w / 2 - 0.35), 0.6, this.T.len / 2 + 0.25); g.visible = false; g.renderOrder = 4; grp.add(g); this.lamps.push(g);
    }
    if (this.T.police) {
      const cab = this.T.cab || { h: 0, z: this.T.len / 2 - 1.2 };
      const y = 0.35 + this.T.bh + cab.h + 0.2;
      this.lr = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.4), DIM); this.lr.position.set(-0.4, y, cab.z);
      this.lb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.4), DIMB); this.lb.position.set(0.4, y, cab.z);
      grp.add(this.lr, this.lb);
    }
    // brake lights glow when braking
    this.brakeL = [];
    for (const sx of [-1, 1]) { const m = new THREE.Mesh(lampGeo, BRAKE_MAT); m.position.set(sx * (this.T.w / 2 - 0.35), 0.35 + this.T.bh - 0.22, -this.T.len / 2 - 0.06); m.visible = false; grp.add(m); this.brakeL.push(m); }
    // indicator lamps on all four corners
    this.blinkers = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const m = new THREE.Mesh(lampGeo, BLINK_MAT); m.scale.set(0.6, 1, 1); m.position.set(sx * (this.T.w / 2 - 0.08), 0.35 + this.T.bh - 0.22, sz * (this.T.len / 2 + 0.04)); m.visible = false; m.userData.side = -sx; grp.add(m); this.blinkers.push(m); }
    this.signal = 0;
    this.steerA = 0; this.skidT = 0; this.braking = false; this.reversing = false;
    scene.add(grp);
    this.sync();
    G.cars.push(this);
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwdSpeed() { return this.vx * Math.sin(this.a) + this.vz * Math.cos(this.a); }
  sync() {
    if (this.resting && this.sx === this.x && this.sz === this.z) return; this.sx = this.x; this.sz = this.z;
    this.group.position.set(this.x, this.y + this.hop, this.z);
    this.group.rotation.set(this.pitch + (this.flats ? 0.02 : 0), this.a, this.roll + (this.flats ? 0.035 : 0));
  }
  // the body leans on its springs: outward in corners, nose down under braking
  suspend(dt, ax, az) {
    const fx = Math.sin(this.a), fz = Math.cos(this.a), lon = ax * fx + az * fz, lat = ax * fz - az * fx, soft = this.T.van ? 1.5 : this.type === 'sports' ? 0.6 : 1;
    const h = Math.min(dt, 0.02);
    this.rollV += ((clamp(lat * 0.0062 * soft, -0.16, 0.16) - this.roll) * 130 - this.rollV * 11) * h;
    this.pitchV += ((clamp(-lon * 0.0038 * soft, -0.1, 0.1) - this.pitch) * 130 - this.pitchV * 11) * h;
    this.roll = clamp(this.roll + this.rollV * h, -0.35, 0.35); this.pitch = clamp(this.pitch + this.pitchV * h, -0.3, 0.3);
  }

  // current maximum front-wheel angle (shrinks with speed so fast cars don't snap around)
  maxSteer() { return this.T.lock / (1 + Math.abs(this.fwdSpeed) / 16); }
  step(dt, inp) {
    if (dt <= 0 || (this.sleep && !this.driver && !this.sinking)) return;
    this.surf = surfaceAt(this.x, this.z);
    if (this.hop > 0) {
      const steering = this.jump && this.driver === 'player' ? inp.steer || 0 : 0;
      const impact = fly(this, dt, steering);
      this.collideWorld();
      this.suspend(dt, 0, 0);
      if (this.jump) {
        const nose = -Math.atan2(this.vy, Math.max(9, this.speed));
        this.pitch += (nose - this.pitch) * (1 - Math.exp(-dt * 9));
      }
      if (impact) this.land(impact);
      return;
    }
    if (this.sinking !== undefined || (this.surf === 'water' && shoreDist(this.x, this.z) >= 2)) { this.sinkStep(dt); return; }
    const x = this.x, z = this.z, ox = this.vx, oz = this.vz;
    for (let i = 0; i < 2; i++) this.stepOnce(dt / 2, inp);
    this.collideWorld();
    this.suspend(dt, (this.vx - ox) / dt, (this.vz - oz) / dt);
    const ramp = onRunway(this.x, this.z), gy = groundY(this.x, this.z);
    if (ramp && !this.hop) {
      const launch = takeoff(ramp, x, z, this);
      this.y = gy;
      const uphill = (ramp.axis === 'x' ? Math.sin(this.a) : Math.cos(this.a)) * Math.sign(ramp[ramp.axis] - this[ramp.axis]);
      this.pitch += (-0.23 * uphill - this.pitch) * Math.min(1, dt * 20);
      if (launch) {
        this.jump = { x: this.x, z: this.z, id: ramp.id, start: G.time };
        this.y = 0; this.hop = RISE; this.vy = launch;
        this.pitch = -0.22 * Math.sign(this.fwdSpeed);
        if (this.driver === 'player') sfx('swing', this.x, this.z, 1.6, 0.65);
      }
    } else this.y += (gy - this.y) * (1 - Math.exp(-dt * 15));
    if (!G.gore) this.stains = null;
    else if (this.stains && this.speed > 0.5) this.trackStains(dt);
    this.skids(dt, inp);
    this.surfaceFx(dt);
    if (!this.driver && this.speed < 0.05 && Math.abs(this.av) < 0.01 && this.hop === 0) { this.sleep = true; this.vx = this.vz = 0; this.av = 0; this.braking = false; }
  }
  land(impact) {
    const jump = this.jump;
    this.jump = null;
    this.y = groundY(this.x, this.z);
    this.pitchV += Math.min(2.2, impact * 0.14);
    if (impact < 3) return;
    sfx('bump', this.x, this.z, clamp(impact / 9, 0.4, 1.4), 0.72);
    if (!jump || this.surf === 'water') return;
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      particle(this.x + Math.cos(this.a) * s, this.y + 0.2, this.z - Math.sin(this.a) * s,
        s * 3, 1 + Math.random(), (Math.random() - 0.5) * 5, 0.55, 0.45, '#dad4c5', { s1: 1, drag: 3 });
    }
    if (this.driver === 'player') {
      shake(impact * 0.055);
      kick(Math.sin(this.a), Math.cos(this.a), impact * 0.035);
      if (!(this.hitT >= jump.start)) this.landedJump = { id: jump.id, distance: Math.hypot(this.x - jump.x, this.z - jump.z) };
    }
  }
  // bicycle model: front and rear tyres each make a sideways force from their slip
  // angle, capped by grip. Rear grip is cut by the handbrake and by throttle (power
  // oversteer), so the tail steps out and you can hold a drift with countersteer.
  stepOnce(dt, inp) {
    const T = this.T;
    let fx = Math.sin(this.a), fz = Math.cos(this.a);
    let vf = this.vx * fx + this.vz * fz, vl = this.vx * fz - this.vz * fx;
    const dead = this.wreck || this.fire > 0;
    const eff = this.hp < this.maxHp * 0.3 ? 0.65 : 1;
    const thr = dead || !this.driver ? 0 : inp.thr;
    const hb = !!inp.hb || !this.driver;
    // steering: wheels turn at a finite rate toward the target angle
    const want = dead ? 0 : (inp.steer || 0) * this.maxSteer();
    const counter = want * this.av < 0 && this.slip > 2;
    const rate = T.turnIn * (counter ? 1.85 : Math.abs(want) < Math.abs(this.steerA) ? 1.6 : 1);
    this.steerA += clamp(want - this.steerA, -rate * dt, rate * dt);
    const d = this.steerA;
    // engine, brakes, drag
    this.braking = false; this.reversing = false;
    const SF = SURF[this.surf] || SURF.road, wet = 1 - 0.2 * G.rain, rub = wet * (1 - 0.14 * this.flats);
    // Loose surfaces, wet roads and punctures all lengthen stops.
    const brake = T.brake * Math.sqrt(SF.grip) * rub;
    this.wheelspin = 0;
    if (thr > 0) {
      if (vf < -0.5) { vf = Math.min(0, vf + brake * dt); this.braking = true; }
      else {
        // full throttle from rest lights up the tyres for a moment before they hook up
        const spin = this.driver === 'player' && vf < 7 && thr > 0.8 ? (1 - vf / 7) * clamp((T.accel - 12) / 16, 0.15, 1) / rub : 0;
        this.wheelspin = Math.min(1, spin);
        const top = T.max * eff * SF.top * (1 - 0.15 * this.flats);
        vf += T.accel * eff * SF.accel * thr * (1 - spin * 0.25) * Math.max(0, 1 - vf / top) ** 0.7 * dt;
      }
    } else if (thr < 0) {
      if (vf > 0.5) { vf = Math.max(0, vf + brake * thr * dt); this.braking = true; }
      else { this.reversing = true; if (vf > -T.max * 0.3) vf -= T.accel * 0.6 * dt; }
    }
    vf -= vf * (thr === 0 ? 0.35 : 0.06) * dt + Math.sign(vf) * Math.min(Math.abs(vf), ((thr === 0 ? 1.2 : 0) + SF.drag) * dt);
    if (hb) { vf -= Math.sign(vf) * Math.min(Math.abs(vf), (this.driver ? (thr > 0 && inp.steer ? 6.5 : 9) : 12) * dt); if (this.driver) this.braking = true; }
    const L = T.len * 0.62, a = L / 2, b = L / 2;
    const sp = Math.abs(vf);
    let r = this.av;
    if ((sp < 2.5 && Math.abs(vl) < 2) || vf < -0.5) {
      // parking-lot speeds and reversing: plain kinematic steering, no tyre slip
      // (eased in, so a car knocked backwards keeps the spin the crash gave it)
      r += ((vf * Math.tan(d)) / L - r) * (1 - Math.exp(-(Math.abs(r) > 1.2 || !this.driver ? 3.5 : 22) * dt));
      vl *= Math.exp(-(sp < 2.5 ? 12 : 4) * dt);
    } else {
      const u = Math.max(sp, 2.5), sgn = Math.sign(vf) || 1;
      const af = d * sgn - Math.atan2(vl + r * a, u);
      const ar = -Math.atan2(vl - r * b, u);
      const tyre = (alpha, cap, C) => { const x = (C * alpha) / cap; const s = Math.abs(x); return cap * Math.sign(x) * (s < 1 ? s * (1.5 - 0.5 * s * s) : Math.max(0.75, 1 - (s - 1) * 0.12)); };
      const SG = SURF[this.surf] || SURF.road;
      // weight shifts forward off the throttle and on the brakes: the nose bites, the tail goes light
      const load = this.braking && !hb ? 0.13 : thr === 0 ? 0.04 : -0.04 * thr;
      let capR = T.gripR * SG.grip * rub * (1 - load) * (hb ? T.hb : 1) * (1 - T.power * SG.wheelspin * Math.max(0, thr) * Math.min(1, sp / 15));
      const capF = T.gripF * SG.grip * rub * (1 + load) * (hb ? 0.95 : 1);
      if (this.flats && sp > 5) r += Math.sin(this.id) * 0.5 * this.flats * dt;
      if (this.wreck) capR *= 0.6;
      const Ff = tyre(af, capF, 75) * sgn, Fr = tyre(ar, capR, 80) * sgn;
      const k2 = (a * a + b * b) * 0.55;
      vl += (Ff * Math.cos(d) + Fr - vf * r) * dt;
      vf += (vl * r - Ff * Math.sin(d) * sgn) * dt;
      r += ((a * Ff * Math.cos(d) - b * Fr) / k2) * dt;
      // spin assist: unless the handbrake is on, don't let the yaw rate run far past
      // what the tyres could actually hold, so a fast corner slides instead of spinning out
      const rMax = ((capF + capR) / u) * (hb ? 1.9 : 1.0) + 0.2;
      if (Math.abs(r) > rMax) r += (Math.sign(r) * rMax - r) * Math.min(1, dt * 6);
      // a little yaw stability when you let go of the stick
      if (!inp.steer && !hb) r *= Math.exp(-1.5 * dt);
      // tyres bite back: slides settle quickly unless the handbrake is holding the tail out
      if (!hb) vl *= Math.exp(-(counter ? 2.5 : 1.6) * SG.settle * rub * dt);
      // tyres scrub speed while sliding
      const slide = Math.min(1, Math.abs(vl) / 8);
      vf -= Math.sign(vf) * slide * (hb ? 2 : 3.4) * dt;
    }
    this.av = r;
    this.a += r * dt;
    fx = Math.sin(this.a); fz = Math.cos(this.a);
    this.vx = fx * vf + fz * vl; this.vz = fz * vf - fx * vl;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.slip = Math.abs(vl);
  }
  trackStains(dt) {
    const distance = this.speed * dt;
    this.printIn = (this.printIn || 0) - distance;
    const fx = Math.sin(this.a), fz = Math.cos(this.a);
    const axle = (this.T.len / 2 - 0.85) * Math.sign(this.fwdSpeed);
    for (let i = 0; i < 2; i++) {
      const wet = Math.min(1, this.stains[i] / 9);
      this.stains[i] = Math.max(0, this.stains[i] - distance * (1 + G.rain));
      if (this.printIn > 0 || !wet) continue;
      const offset = (i ? 1 : -1) * (this.T.w / 2 - 0.12);
      const x = this.x + fz * offset - fx * axle, z = this.z - fx * offset - fz * axle;
      decal(x, z, 0.12 + 0.15 * wet, wet > 0.45 ? '#721019' : '#53272b',
        Math.atan2(-this.vz, this.vx), 2.4);
    }
    if (this.printIn <= 0) this.printIn = 0.38;
    if (!this.stains[0] && !this.stains[1]) this.stains = null;
  }
  skids(dt, inp) {
    const sp = this.speed;
    if (sp < 4 && this.wheelspin < 0.25) return;
    const hard = this.slip > 3.2 || (this.braking && sp > 12 && (inp.hb || this.slip > 1.5)) || this.wheelspin > 0.25;
    if (!hard) { this.skidT = 0; return; }
    this.skidT -= dt * Math.max(sp, 5);
    if (this.skidT > 0) return;
    this.skidT = 0.55;
    const fx = Math.sin(this.a), fz = Math.cos(this.a), off = this.T.len / 2 - 0.85, half = this.T.w / 2 - 0.15;
    for (const s of [-1, 1]) {
      const x = this.x - fx * off + fz * s * half, z = this.z - fz * off - fx * s * half;
      decal(x, z, 0.32, '#1b1a20', Math.atan2(-this.vz, this.vx), 1.9);
      if (Math.random() < 0.6) particle(x, this.y + 0.2, z, this.vx * 0.12 + (Math.random() - 0.5), 0.9, this.vz * 0.12 + (Math.random() - 0.5), 1.1, 0.4, '#e6e2da', { s1: 1.9, drag: 1.6 });
      if (this.flats && Math.random() < 0.5) particle(x, this.y + 0.15, z, (Math.random() - 0.5) * 4, 2, (Math.random() - 0.5) * 4, 0.25, 0.1, '#ffd36b', { g: 14 });
    }
  }

  collideWorld() {
    const fx = Math.sin(this.a), fz = Math.cos(this.a), off = this.T.len / 2 - this.T.w / 2, r = this.T.w / 2 + 0.05;
    for (const s of [-1, 1]) {
      const p = { x: this.x + fx * off * s, z: this.z + fz * off * s }, ox = p.x, oz = p.z;
      const smash = { speed: this.speed, vx: this.vx, vz: this.vz, hit: () => { const sp = this.speed; this.vx *= 0.94; this.vz *= 0.94; sfx(sp > 12 ? 'crash' : 'bump', this.x, this.z, 0.8, 1.15); this.damage(sp * 0.1); if (this.driver === 'player') { shake(0.35 + sp * 0.02); hitstop(sp > 14 ? 0.03 : 0); } } };
      circleVsWorld(p, r, (nx, nz) => {
        this.bounce(nx, nz, p.x - nx * r - this.x, p.z - nz * r - this.z, 0.18);
      }, smash, this.y + this.hop);
      this.x += p.x - ox; this.z += p.z - oz;
    }
  }

  // an impulse from something that won't move, applied where it touched, so a clipped
  // corner spins the car and a glancing hit scrapes along the wall
  bounce(nx, nz, lx, lz, e) {
    const pvx = this.vx + lz * this.av, pvz = this.vz - lx * this.av, vn = pvx * nx + pvz * nz;
    if (vn >= 0) return;
    const m = this.T.mass, I = inertia(this), rn = lz * nx - lx * nz, j = (-(1 + e) * vn) / (1 / m + (rn * rn) / I);
    const tx = -nz, tz = nx, vt = pvx * tx + pvz * tz, rt = lz * tx - lx * tz, jt = clamp(-vt / (1 / m + (rt * rt) / I), -0.22 * j, 0.22 * j);
    const Jx = nx * j + tx * jt, Jz = nz * j + tz * jt;
    this.vx += Jx / m; this.vz += Jz / m; this.av = clamp(this.av + (lz * Jx - lx * Jz) / I, -7, 7);
    const wx = this.x + lx, wz = this.z + lz;
    if (-vn < 6 && Math.abs(vt) > 5 && Math.random() < 0.5) { particle(wx, this.y + 0.7, wz, tx * vt * 0.3 + (Math.random() - 0.5) * 3, 1 + Math.random() * 3, tz * vt * 0.3 + (Math.random() - 0.5) * 3, 0.3, 0.12, '#ffd36b', { g: 16 }); if (Math.random() < 0.15) sfx('bump', wx, wz, 0.35, 1.4); }
    this.impact(-vn, wx, wz, nx, nz);
  }

  // dust off sand and grass, rumble on the pier boards
  surfaceFx(dt) {
    const sp = this.speed, sf = this.surf;
    if (sp < 5 || (sf !== 'sand' && sf !== 'grass')) return;
    if (Math.random() > dt * sp * (sf === 'sand' ? 1.2 : 0.6)) return;
    const fx = Math.sin(this.a), fz = Math.cos(this.a), off = this.T.len / 2 - 0.6, s = Math.random() < 0.5 ? -1 : 1;
    const x = this.x - fx * off + fz * s * (this.T.w / 2 - 0.2), z = this.z - fz * off - fx * s * (this.T.w / 2 - 0.2);
    particle(x, this.y + 0.3, z, -this.vx * 0.1 + (Math.random() - 0.5) * 2, 1.2 + Math.random(), -this.vz * 0.1 + (Math.random() - 0.5) * 2, 0.9, 0.5, sf === 'sand' ? '#e8d3a2' : '#9bbd6a', { s1: 1.8, drag: 2.5 });
    if (sf === 'sand' && Math.random() < 0.3) decal(x, z, 0.4, '#c9ad78', this.a, 1.6);
  }
  // drove off the edge: the car floats a moment, tips nose-down and goes under
  sinkStep(dt) {
    if (this.sinking === undefined) {
      this.sinking = 0; this.fire = 0; this.sleep = false;
      sfx('splash', this.x, this.z);
      for (let k = 0; k < 30; k++) particle(this.x + (Math.random() - 0.5) * this.T.w, 0, this.z + (Math.random() - 0.5) * this.T.len, (Math.random() - 0.5) * 6, 4 + Math.random() * 6, (Math.random() - 0.5) * 6, 1.1, 0.35, '#e9f7ff', { g: 18, c1: '#9fd6f0' });
      if (this.ai) this.ai.dead = true;
    }
    this.sinking += dt;
    const k = Math.exp(-1.4 * dt); this.vx *= k; this.vz *= k; this.av *= k;
    this.x += this.vx * dt; this.z += this.vz * dt; this.a += this.av * dt;
    this.y = Math.max(-3, -0.25 - Math.max(0, this.sinking - 0.8) * 0.55);
    this.braking = false;
    this.sync();
    this.group.rotation.x = Math.min(0.5, this.sinking * 0.12);
    if (Math.random() < dt * 14) particle(this.x + (Math.random() - 0.5) * 2, -0.35, this.z + (Math.random() - 0.5) * 2, 0, 1.2, 0, 0.6, 0.18, '#ffffff', { g: 0, s1: 0.2 });
    if (this.driver === 'player' && this.sinking > 0.9) G.fn.bailOut && G.fn.bailOut(this);
    if (this.sinking > 7 && this.driver !== 'player') removeCar(this);
  }
  impact(force, px, pz, nx = 0, nz = 0) {
    const mine = this.driver === 'player';
    if (force < 2.5) return;
    if (force < 6) { if (G.time - (this.bumpT || 0) > 0.2) { this.bumpT = G.time; sfx('bump', px, pz, 0.35 + force * 0.08); if (mine) kick(nx, nz, force * 0.05); } return; }
    if (G.time - (this.hitT || 0) < 0.05) return; this.hitT = G.time;
    this.damage(Math.min(((force - 6) * 1.9) / this.T.mass, this.driver === 'player' ? this.maxHp * 0.35 : 999)); // no single crash writes off the player's car
    this.dent(px, pz, force);
    const big = force > 15;
    sfx(big ? 'bigcrash' : 'crash', px, pz, clamp(force / 18, 0.45, 1.3), 1.15 - Math.min(0.3, force * 0.01));
    const n = Math.min(26, force * 1.1);
    for (let i = 0; i < n; i++) particle(px, this.y + 0.7, pz, nx * 4 + this.vx * 0.25 + (Math.random() - 0.5) * 13, Math.random() * 7, nz * 4 + this.vz * 0.25 + (Math.random() - 0.5) * 13, 0.25 + Math.random() * 0.3, 0.13, '#ffe9a8', { g: 20, c1: '#ff6a00' });
    if (force > 10) {
      for (let i = 0; i < 7; i++) particle(px, this.y + 0.8, pz, this.vx * 0.4 + (Math.random() - 0.5) * 10, 3 + Math.random() * 5, this.vz * 0.4 + (Math.random() - 0.5) * 10, 2.5, 0.12 + Math.random() * 0.16, Math.random() < 0.5 ? '#3a3a42' : this.mat.color, { g: 22, bounce: 0.4 });
      particle(px, this.y + 0.5, pz, 0, 0.8, 0, 0.7, 0.7, '#b9b3aa', { s1: 1.8, drag: 2 });
      if (!this.glassOut) { this.glassOut = true; this.breakGlass(); }
    }
    this.rollV += clamp((nx * Math.cos(this.a) - nz * Math.sin(this.a)) * force * 0.16, -3, 3); this.pitchV += clamp((nx * Math.sin(this.a) + nz * Math.cos(this.a)) * force * 0.1, -2, 2);
    if (big && this.hop === 0) { this.vy = Math.min(5, force * 0.14); this.hop = 0.01; }
    if (mine) {
      shake(Math.min(2.4, force * 0.085)); kick(nx, nz, Math.min(2.2, force * 0.07)); hitstop(clamp((force - 8) * 0.006, 0, 0.11));
      if (force > 13) G.player.hurt((force - 13) * 1.5, px, pz, null, 'crash');
    }
    if (this.ai && this.driver === 'ai' && force > 9) this.ai.panic = 6;
  }
  breakGlass() {
    sfx('glass', this.x, this.z);
    for (let i = 0; i < 16; i++) particle(this.x + (Math.random() - 0.5) * 2, this.y + 1.2, this.z + (Math.random() - 0.5) * 2, this.vx * 0.4 + (Math.random() - 0.5) * 7, 1 + Math.random() * 4, this.vz * 0.4 + (Math.random() - 0.5) * 7, 1.6, 0.09, '#cfefff', { g: 20, bounce: 0.3 });
  }
  // push the bodywork in around the point of impact (each car gets its own copy of the
  // geometry the first time it is hit hard)
  dent(px, pz, force) {
    if (force < 8) return;
    if (!this.dents) { this.dents = [this.paintM, this.trimM].map((m) => { m.geometry = m.geometry.clone(); return m.geometry.attributes.position.array.slice(); }); this.ghost.geometry = this.paintM.geometry; }
    const fx = Math.sin(this.a), fz = Math.cos(this.a), dx = px - this.x, dz = pz - this.z, lx = dx * fz - dz * fx, lz = dx * fx + dz * fz, k = Math.min(0.5, (force - 5) * 0.028), l = Math.hypot(lx, lz) || 1;
    [this.paintM, this.trimM].forEach((m, gi) => {
      const pos = m.geometry.attributes.position, a = pos.array, o = this.dents[gi];
      for (let i = 0; i < a.length; i += 3) {
        const d = Math.hypot(a[i] - lx, a[i + 2] - lz); if (d > 1.9) continue;
        const f = k * (1 - d / 1.9) ** 0.7;
        a[i] = clamp(a[i] - (lx / l) * f, o[i] - 0.5, o[i] + 0.5); a[i + 2] = clamp(a[i + 2] - (lz / l) * f, o[i + 2] - 0.75, o[i + 2] + 0.75); a[i + 1] = clamp(a[i + 1] - f * 0.25, o[i + 1] - 0.22, o[i + 1]);
      }
      pos.needsUpdate = true;
    });
  }
  fixBody() { if (this.dents) [this.paintM, this.trimM].forEach((m, gi) => { m.geometry.attributes.position.array.set(this.dents[gi]); m.geometry.attributes.position.needsUpdate = true; }); this.flats = 0; this.shotTyres = 0; this.stains = null; this.glassOut = false; }
  popTyre() {
    if (this.flats >= 2 || this.wreck) return;
    this.flats++; sfx('impact', this.x, this.z, 2.2, 0.7); this.av += (Math.random() < 0.5 ? -1 : 1) * Math.min(2.2, this.speed * 0.08);
    for (let i = 0; i < 8; i++) particle(this.x, this.y + 0.3, this.z, (Math.random() - 0.5) * 8, 2 + Math.random() * 3, (Math.random() - 0.5) * 8, 1.2, 0.15, '#1b1b1f', { g: 18, bounce: 0.4 });
  }

  damage(d) {
    if (this.wreck || !(d > 0)) return;
    this.hp -= d; this.sleep = false;
    if (this.hp < this.maxHp * 0.7) this.dropPart(0);
    if (this.hp < this.maxHp * 0.45) this.dropPart(1);
    if (this.hp <= 0 && this.fire <= 0) this.fire = this.hp < -80 ? 0.15 : 3.5;
  }
  dropPart(i) {
    const p = this.parts[i]; if (!p || !p.parent) return;
    const wp = new THREE.Vector3(); p.getWorldPosition(wp);
    this.group.remove(p); p.position.copy(wp); p.rotation.y = this.a; scene.add(p);
    debris.push({ m: p, vx: this.vx * 0.6 + (Math.random() - 0.5) * 6, vy: 4 + Math.random() * 3, vz: this.vz * 0.6 + (Math.random() - 0.5) * 6, spin: (Math.random() - 0.5) * 12, life: 25 });
  }

  update(dt) {
    // parked and undisturbed: nothing to do
    if (this.sleep && !this.driver && !this.isCopUnit && !this.wreck && this.fire <= 0) { if (this.resting) return; this.resting = true; } else this.resting = false;
    if (this.T.police) {
      const on = this.siren && Math.floor(G.time * 6) % 2 === 0;
      this.lr.material = this.siren ? (on ? RED : DIM) : DIM;
      this.lb.material = this.siren ? (!on ? BLUE : DIMB) : DIMB;
    }
    this.head.visible = G.night > 0.3 && !!this.driver && !this.wreck;
    const on = this.signal && !this.wreck && Math.sin(G.time * 9 + this.id) > 0;
    for (const m of this.blinkers) m.visible = !!on && m.userData.side === this.signal;
    for (const m of this.brakeL) { m.visible = (this.braking || (G.night > 0.3 && !!this.driver)) && !this.wreck; m.material = this.braking ? BRAKE_MAT : this.reversing ? REV_MAT : TAIL_ON; }
    for (const l of this.lamps) l.visible = this.head.visible;
    this.ghost.visible = this.driver === 'player';
    if (this.wreck) {
      if (this.burnT > 0) { this.burnT -= dt; if (Math.random() < dt * 26) particle(this.x + (Math.random() - 0.5) * 2, this.y + 0.9, this.z + (Math.random() - 0.5) * 2.6, (Math.random() - 0.5), 3 + Math.random() * 2, (Math.random() - 0.5), 0.6, 0.6, '#ffd23f', { c1: '#c22d10', s1: 0.1 }); }
      if (Math.random() < dt * 4) particle(this.x, this.y + 1.2, this.z, (Math.random() - 0.5), 2.5, (Math.random() - 0.5), 2.2, 0.6, '#3a3640', { s1: 1.6 });
      return;
    }
    if (this.fire > 0) {
      this.fire -= dt;
      for (let i = 0; i < 2; i++) particle(this.x + (Math.random() - 0.5) * 1.6, this.y + 1.1, this.z + (Math.random() - 0.5) * 1.6, (Math.random() - 0.5), 4 + Math.random() * 2, (Math.random() - 0.5), 0.6, 0.55, '#ffd23f', { c1: '#e2381b', s1: 0.1 });
      if (this.fire <= 0) this.explode();
    } else if (this.hp < this.maxHp * 0.35 && Math.random() < dt * 10) {
      particle(this.x + Math.sin(this.a) * 1.6, this.y + 1.1, this.z + Math.cos(this.a) * 1.6, (Math.random() - 0.5), 2.5, (Math.random() - 0.5), 1.4, 0.4, '#5a5662', { s1: 1.2 });
    }
  }

  explode() {
    this.wreck = true; this.hp = 0; this.fire = 0; this.siren = false;
    this.mat.color.set('#2a2630'); this.dropPart(0); this.dropPart(1);
    this.vy = 9; this.hop = 0.01; this.sleep = false; this.burnT = 14; this.av += (Math.random() - 0.5) * 5; this.rollV += (Math.random() - 0.5) * 9; this.breakGlass();
    ring(this.x, this.y + 0.6, this.z, 11, 0.4); ring(this.x, this.y + 0.3, this.z, 6, 0.25, '#ffffff');
    for (let k = 0; k < 2; k++) flyWheel(this);
    for (let i = 0; i < 18; i++) particle(this.x, this.y + 1, this.z, (Math.random() - 0.5) * 26, 5 + Math.random() * 12, (Math.random() - 0.5) * 26, 2.5, 0.16 + Math.random() * 0.22, '#2a2630', { g: 22, bounce: 0.4 });
    decal(this.x, this.z, 5, '#1c181c');
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 10;
      particle(this.x, this.y + 1, this.z, Math.cos(a) * s, 2 + Math.random() * 9, Math.sin(a) * s, 0.5 + Math.random() * 0.6, 0.9 + Math.random() * 0.8, '#fff1a0', { c1: '#d63a12', s1: 0.1, drag: 2.5 });
    }
    for (let i = 0; i < 25; i++) particle(this.x + (Math.random() - 0.5) * 3, this.y + 1.5, this.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.5) * 3, 2 + Math.random() * 1.5, 1.2, '#4a4652', { s1: 2.6, drag: 1 });
    flash(this.x, 4, this.z, 90);
    sfx('boom', this.x, this.z);
    const dP = distToPlayer(this.x, this.z);
    shake(clamp(3.4 - dP / 14, 0, 3.4)); if (dP < 35) { hitstop(0.07 * (1 - dP / 35)); kick((distX(this) / (dP || 1)), (distZ(this) / (dP || 1)), 1.6 * (1 - dP / 35)); } if (dP < 14) slowmo(0.3);
    // occupants
    if (this.driver === 'player') { G.fn.exitCar && G.fn.exitCar(true); G.player.blast(this.x, this.z, 1, null); }
    else if (G.fn.ejectAll) G.fn.ejectAll(this, true);
    this.driver = null; this.ai = null;
    // blast
    for (const c of G.cars) {
      if (c === this) continue;
      const d = Math.hypot(c.x - this.x, c.z - this.z);
      if (d < 9) {
        const k = 1 - d / 9; c.sleep = false;
        c.vx += ((c.x - this.x) / (d || 1)) * 14 * k; c.vz += ((c.z - this.z) / (d || 1)) * 14 * k; c.av += (Math.random() - 0.5) * 4 * k;
        c.damage(85 * k);
      }
    }
    for (const p of G.peds) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < 8.5) p.blast(this.x, this.z, 1 - d / 8.5, this.lastHitBy || null);
      else if (d < 30) p.panic(this.x, this.z);
    }
  }

  // collisions with other cars and with people
  static collidePairs() {
    const cars = G.cars;
    // only cars that are actually moving need testing against the rest
    for (let i = 0; i < cars.length; i++) {
      const A = cars[i]; if (A.sleep) continue;
      for (let j = 0; j < cars.length; j++) {
        const B = cars[j];
        if (j === i || (!B.sleep && j < i)) continue;
        const dx = B.x - A.x, dz = B.z - A.z;
        const lim = (A.T.len + B.T.len) / 2 + 0.5;
        if (dx * dx + dz * dz > lim * lim) continue;
        if (A.y + A.hop > B.y + B.hop + B.T.bh + 0.95 || B.y + B.hop > A.y + A.hop + A.T.bh + 0.95) continue;
        collideCars(A, B);
      }
      if (!A.sleep && A.speed > 0.5) hitPeds(A);
    }
  }
}

function distX(c) { const p = G.playerCar || G.player; return p.x - c.x; }
function distZ(c) { const p = G.playerCar || G.player; return p.z - c.z; }
const wheelG = new THREE.BoxGeometry(0.36, 0.7, 0.7);
function flyWheel(c) {
  const m = new THREE.Mesh(wheelG, BUMPER_MAT); m.castShadow = true; m.position.set(c.x, c.y + 0.8, c.z); scene.add(m);
  debris.push({ m, vx: c.vx * 0.5 + (Math.random() - 0.5) * 18, vy: 7 + Math.random() * 6, vz: c.vz * 0.5 + (Math.random() - 0.5) * 18, spin: (Math.random() - 0.5) * 20, tumble: 9, life: 20 });
}
// Oriented boxes: find the axis they overlap least on, push apart along it, then trade
// momentum at the actual contact point. Off-centre hits turn both cars.
function corners(c, out) {
  const fx = Math.sin(c.a), fz = Math.cos(c.a), l = c.T.len / 2 + 0.1, w = c.T.w / 2;
  let i = 0; for (const a of [l, -l]) for (const b of [w, -w]) { out[i][0] = c.x + fx * a + fz * b; out[i][1] = c.z + fz * a - fx * b; i++; }
  return out;
}
const QA = [[0, 0], [0, 0], [0, 0], [0, 0]], QB = [[0, 0], [0, 0], [0, 0], [0, 0]];
const within = (c, x, z) => { const fx = Math.sin(c.a), fz = Math.cos(c.a), dx = x - c.x, dz = z - c.z; return Math.abs(dx * fx + dz * fz) <= c.T.len / 2 + 0.16 && Math.abs(dx * fz - dz * fx) <= c.T.w / 2 + 0.06; };
function collideCars(A, B) {
  corners(A, QA); corners(B, QB);
  let best = 1e9, nx = 0, nz = 0;
  for (const c of [A, B]) for (const k of [0, 1]) {
    const ax = k ? Math.cos(c.a) : Math.sin(c.a), az = k ? -Math.sin(c.a) : Math.cos(c.a);
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const q of QA) { const v = q[0] * ax + q[1] * az; if (v < a0) a0 = v; if (v > a1) a1 = v; }
    for (const q of QB) { const v = q[0] * ax + q[1] * az; if (v < b0) b0 = v; if (v > b1) b1 = v; }
    const o = Math.min(a1 - b0, b1 - a0); if (o <= 0) return;
    if (o < best) { best = o; const s = (B.x - A.x) * ax + (B.z - A.z) * az < 0 ? -1 : 1; nx = ax * s; nz = az * s; }
  }
  let cx = 0, cz = 0, n = 0;
  for (const q of QB) if (within(A, q[0], q[1])) { cx += q[0]; cz += q[1]; n++; }
  for (const q of QA) if (within(B, q[0], q[1])) { cx += q[0]; cz += q[1]; n++; }
  if (n) { cx /= n; cz /= n; } else { cx = (A.x + B.x) / 2; cz = (A.z + B.z) / 2; }
  const ma = A.T.mass * (A.wreck ? 1.4 : 1), mb = B.T.mass * (B.wreck ? 1.4 : 1), mt = ma + mb, sep = best * 0.9;
  A.x -= nx * sep * (mb / mt); A.z -= nz * sep * (mb / mt); B.x += nx * sep * (ma / mt); B.z += nz * sep * (ma / mt);
  const ax = cx - A.x, az = cz - A.z, bx = cx - B.x, bz = cz - B.z, Ia = inertia(A), Ib = inertia(B);
  const rvx = B.vx + bz * B.av - A.vx - az * A.av, rvz = B.vz - bx * B.av - A.vz + ax * A.av, rv = rvx * nx + rvz * nz;
  if (rv >= 0) return;
  const ra = az * nx - ax * nz, rb = bz * nx - bx * nz, j = (-1.22 * rv) / (1 / ma + 1 / mb + (ra * ra) / Ia + (rb * rb) / Ib);
  const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz, ta = az * tx - ax * tz, tb = bz * tx - bx * tz;
  const jt = clamp(-vt / (1 / ma + 1 / mb + (ta * ta) / Ia + (tb * tb) / Ib), -0.3 * j, 0.3 * j);
  const Jx = nx * j + tx * jt, Jz = nz * j + tz * jt;
  A.vx -= Jx / ma; A.vz -= Jz / ma; B.vx += Jx / mb; B.vz += Jz / mb;
  A.av = clamp(A.av - (az * Jx - ax * Jz) / Ia, -7, 7); B.av = clamp(B.av + (bz * Jx - bx * Jz) / Ib, -7, 7);
  A.sleep = B.sleep = false;
  const f = -rv; if (f < 2.5) return;
  const pl = A.driver === 'player' ? A : B.driver === 'player' ? B : null, other = pl === A ? B : A;
  // Damage follows change in speed. A heavy vehicle transmits more of
  // the impact to a lighter one, even after the velocities have swapped.
  const hitA = Math.min(f, j / ma * 1.28), hitB = Math.min(f, j / mb * 1.28);
  const fresh = !pl || G.time - (other.plHit || -9) > 0.5;
  A.impact(hitA, cx, cz, -nx, -nz); B.impact(hitB, cx, cz, nx, nz);
  const raceContact = other.driver === 'circuit' && Number.isInteger(pl?.gridSlot) && G.trackRace?.phase === 'race';
  if (pl && f > 4 && fresh && !raceContact) {
    other.plHit = G.time; other.lastHitBy = 'player';
    if (f > 7 && G.fn.crime) G.fn.crime(other.T.police ? 25 : other.driver ? 4 : 0, other.x, other.z);
    if (G.fn.fenderBender) G.fn.fenderBender(other, f);
  }
}
function hitPeds(c) {
  const fx = Math.sin(c.a), fz = Math.cos(c.a), hl = c.T.len / 2 + 0.35, hw = c.T.w / 2 + 0.35;
  for (const p of G.peds) {
    if (p.inCar || p.inside || c.y + c.hop > (p.rag ? p.rag.cy + 0.35 : p.y + 2.25)) continue;
    if (p.rag && p.rag.cy > c.y + c.hop + c.T.bh + 1.35) continue;
    const dx = p.x - c.x, dz = p.z - c.z;
    if (Math.abs(dx) > hl + 1 || Math.abs(dz) > hl + 1) continue;
    const lf = dx * fx + dz * fz, ll = dx * fz - dz * fx;
    if (Math.abs(lf) > hl || Math.abs(ll) > hw) continue;
    p.hitByCar(c, lf, ll);
  }
}

// debris
const debris = [];
export function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    if (d.life <= 0) { scene.remove(d.m); debris.splice(i, 1); continue; }
    d.vy -= 25 * dt; d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt; d.m.rotation.y += d.spin * dt; if (d.tumble) d.m.rotation.x += d.tumble * dt;
    if (d.m.position.y < 0.3) { d.m.position.y = 0.3; d.vy *= -0.3; d.vx *= 0.7; d.vz *= 0.7; d.spin *= 0.7; if (d.tumble) d.tumble *= 0.8; }
  }
}

// tyre grip, acceleration and top speed on each kind of ground
export const SURF = {
  road: { grip: 1, accel: 1, top: 1, drag: 0, settle: 1, wheelspin: 1 },
  track: { grip: 1.12, accel: 1.03, top: 1, drag: 0, settle: 1.12, wheelspin: 0.8 },
  pave: { grip: 0.95, accel: 1, top: 1, drag: 0.3, settle: 1, wheelspin: 1 },
  wood: { grip: 0.85, accel: 0.95, top: 0.85, drag: 0.6, settle: 0.9, wheelspin: 1.1 },
  grass: { grip: 0.62, accel: 0.75, top: 0.72, drag: 2.2, settle: 0.55, wheelspin: 1.5 },
  sand: { grip: 0.5, accel: 0.55, top: 0.5, drag: 5, settle: 0.45, wheelspin: 1.8 },
  water: { grip: 0.2, accel: 0.2, top: 0.2, drag: 12, settle: 0.2, wheelspin: 2 },
};
export function removeCar(c) {
  if (c.ai && c.ai.spot && c.ai.spot.car === c) c.ai.spot.car = null;
  if (c.spotRef && c.spotRef.car === c) c.spotRef.car = null;
  scene.remove(c.group); c.mat.dispose(); if (c.dents) { c.paintM.geometry.dispose(); c.trimM.geometry.dispose(); }
  const i = G.cars.indexOf(c); if (i >= 0) G.cars.splice(i, 1);
}

// =====================================================================
// AI driving: routes on the road graph, pure-pursuit steering, IDM car
// following, traffic lights, left-turn yielding, parking errands.
// =====================================================================
const H = W.RW / 2, LANE = W.LANE;
function unit(a, b) { return [Math.sign(b.x - a.x), Math.sign(b.z - a.z)]; }
function edgeStart(a, b) { const [dx, dz] = unit(a, b); return { x: a.x + dx * (H + 0.5) - dz * LANE, z: a.z + dz * (H + 0.5) + dx * LANE }; }
function edgeStop(a, b) { const [dx, dz] = unit(a, b); return { x: b.x - dx * (H + 3.8) - dz * LANE, z: b.z - dz * (H + 3.8) + dx * LANE }; }
export function laneAt(a, b, t) { const [dx, dz] = unit(a, b); return { x: a.x + dx * t - dz * LANE, z: a.z + dz * t + dx * LANE }; }

export function aiInit(car, cruise) {
  const r = Math.random(), style = r < 0.2 ? 'calm' : r < 0.82 ? 'normal' : 'pushy';
  car.ai = { style, headway: style === 'calm' ? 1.3 : style === 'pushy' ? 0.75 : 1.0, pts: [], stops: [], k: 0, cruise: cruise * (style === 'calm' ? 0.9 : style === 'pushy' ? 1.15 : 1), mode: 'drive', edge: null, panic: 0, stuckT: 0, revT: 0, waitT: 0, overT: 0, offset: 0, replanT: 0, direct: null, goal: null, reckless: false, spot: null, errand: Math.random() < 0.45 };
}
function appendEdge(ai, a, b) {
  const s = edgeStart(a, b), e = edgeStop(a, b);
  if (ai.edge) {
    const [p] = ai.edge, D1 = unit(p, a), D2 = unit(a, b);
    const last = ai.pts[ai.pts.length - 1];
    const prevStop = ai.stops[ai.stops.length - 1];
    if (D1[0] !== D2[0] || D1[1] !== D2[1]) {
      const cross = D1[0] * D2[1] - D1[1] * D2[0];
      if (prevStop) prevStop.turn = cross < 0 ? 'L' : 'R';
      const k = (s.x - last.x) * D1[0] + (s.z - last.z) * D1[1];
      const cx = last.x + D1[0] * k, cz = last.z + D1[1] * k;
      for (const t of [0.25, 0.5, 0.75]) {
        const u = 1 - t;
        ai.pts.push({ x: u * u * last.x + 2 * u * t * cx + t * t * s.x, z: u * u * last.z + 2 * u * t * cz + t * t * s.z });
      }
    } else if (prevStop) prevStop.turn = 'S';
  }
  ai.pts.push(s, e);
  ai.stops.push({ idx: ai.pts.length - 1, n: b, axis: axisOf(unit(a, b)[0]), turn: 'S' });
  ai.edge = [a, b];
}
function trimRoute(ai) {
  // drop consumed points to keep arrays small
  if (ai.k > 12) {
    const cut = ai.k - 2;
    ai.pts.splice(0, cut); ai.k -= cut;
    ai.stops = ai.stops.filter((s) => (s.idx -= cut) >= 0);
    if (ai.parkIdx !== undefined) ai.parkIdx -= cut;
  }
}
export function placeOnEdge(car, a, b, t) {
  const p = laneAt(a, b, t);
  car.x = p.x; car.z = p.z; car.a = Math.atan2(...unit(a, b)); car.y = 0; car.sleep = false; car.sync();
  const ai = car.ai;
  ai.pts = [{ x: p.x, z: p.z }, edgeStop(a, b)]; ai.k = 0; ai.edge = [a, b];
  ai.stops = [{ idx: 1, n: b, axis: axisOf(unit(a, b)[0]), turn: 'S' }];
  ai.mode = 'drive'; ai.parkIdx = undefined;
}
export function planTo(car, target) {
  const ai = car.ai, [p, a] = ai.edge;
  const path = roadRoute(a, p, target);
  if (!path || path.length < 2) return false;
  for (let k = 1; k < path.length; k++) appendEdge(ai, path[k - 1], path[k]);
  return true;
}
function planToSpot(car, spot) {
  const ai = car.ai, [p, a] = ai.edge;
  const path = a === spot.from ? [a] : roadRoute(a, p, spot.from);
  if (!path) return false;
  const before = path.length > 1 ? path[path.length - 2] : p;
  if (before === spot.to) return false; // would need a U-turn
  for (let k = 1; k < path.length; k++) appendEdge(ai, path[k - 1], path[k]);
  // final edge: drive in, pull over into the parking lane
  const a2 = spot.from, b2 = spot.to;
  appendEdge(ai, a2, b2);
  ai.pts.pop(); ai.stops.pop(); // no stop line, we park before it
  const [dx, dz] = unit(a2, b2);
  const l1 = laneAt(a2, b2, spot.along - 9), l3 = laneAt(a2, b2, spot.along - 3.5);
  ai.pts.push(l1, { x: (l3.x + spot.x) / 2 - dx * 1.5, z: (l3.z + spot.z) / 2 - dz * 1.5 }, { x: spot.x, z: spot.z });
  ai.parkIdx = ai.pts.length - 1; ai.mode = 'toSpot'; ai.spot = spot; spot.car = car;
  return true;
}
function extendRoute(car) {
  const ai = car.ai;
  if (ai.errand && !car.isCopUnit && Math.random() < 0.7) {
    const [, a] = ai.edge;
    const cands = W.spots.filter((s) => !s.car && s.poi && Math.hypot(s.x - a.x, s.z - a.z) < 160 && Math.hypot(s.x - a.x, s.z - a.z) > 30);
    for (let tries = 0; tries < 6 && cands.length; tries++) {
      const s = cands[(Math.random() * cands.length) | 0];
      if (planToSpot(car, s)) return;
    }
  }
  for (let tries = 0; tries < 6; tries++) {
    const t = W.nodes[(Math.random() * W.nodes.length) | 0];
    if (Math.hypot(t.x - ai.edge[1].x, t.z - ai.edge[1].z) < 80) continue;
    if (planTo(car, t)) return;
  }
  // fallback: any onward edge
  const [p, a] = ai.edge;
  const opts = ['E', 'W', 'N', 'S'].map((d) => neighbor(a, d)).filter((m) => m && m !== p);
  appendEdge(ai, a, opts.length ? opts[(Math.random() * opts.length) | 0] : p);
}
// re-attach to the road network from anywhere (after a chase, push, etc.)
export function relocate(car) {
  const ai = car.ai, fx = Math.sin(car.a), fz = Math.cos(car.a);
  let best = null, bd = 1e9;
  for (const n of W.nodes) {
    const dx = n.x - car.x, dz = n.z - car.z, f = dx * fx + dz * fz, d = Math.hypot(dx, dz);
    if (f < 4 || d > 120) continue;
    const score = d - f * 0.3;
    if (score < bd) { bd = score; best = n; }
  }
  if (!best) best = nearestNode(car.x, car.z);
  const d = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 'W' : 'E') : (fz > 0 ? 'N' : 'S');
  const p = neighbor(best, d);
  ai.pts = [{ x: car.x, z: car.z }]; ai.stops = []; ai.k = 0; ai.parkIdx = undefined;
  if (p) { ai.pts.push(edgeStop(p, best)); ai.stops.push({ idx: 1, n: best, axis: axisOf(unit(p, best)[0]), turn: 'S' }); ai.edge = [p, best]; }
  else {
    const q = ['E', 'W', 'N', 'S'].map((k) => neighbor(best, k)).find(Boolean);
    ai.edge = [q, best]; ai.pts.push({ x: best.x, z: best.z });
  }
  if (ai.mode !== 'pursuit') ai.mode = 'drive';
}
export function leaveSpot(car) {
  const ai = car.ai, s = ai.spot;
  if (!s) { relocate(car); return; }
  const [dx, dz] = unit(s.from, s.to);
  const merge = laneAt(s.from, s.to, Math.min(s.along + 9, Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z) - H - 5));
  ai.pts = [{ x: car.x, z: car.z }, { x: (car.x + merge.x) / 2 + dx, z: (car.z + merge.z) / 2 + dz }, merge, edgeStop(s.from, s.to)];
  ai.stops = [{ idx: 3, n: s.to, axis: axisOf(dx), turn: 'S' }];
  ai.k = 0; ai.edge = [s.from, s.to]; ai.parkIdx = undefined;
  ai.mode = 'leaving'; s.car = null; ai.spot = null; ai.waitT = 0;
}

const inp = { thr: 0, steer: 0, hb: false };
function lookahead(ai, car, L, out) {
  const pts = ai.pts; let k = ai.k;
  const a = pts[k], b = pts[k + 1] || a;
  const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1;
  const t = clamp(((car.x - a.x) * sx + (car.z - a.z) * sz) / l2, 0, 1);
  let px = a.x + sx * t, pz = a.z + sz * t, rem = L;
  for (; k < pts.length - 1; k++) {
    const q = pts[k + 1], d = Math.hypot(q.x - px, q.z - pz);
    if (d >= rem) { out.x = px + ((q.x - px) / d) * rem; out.z = pz + ((q.z - pz) / d) * rem; out.dx = (q.x - px) / d; out.dz = (q.z - pz) / d; return out; }
    rem -= d; px = q.x; pz = q.z;
  }
  const q = pts[pts.length - 1]; out.x = q.x; out.z = q.z; out.dx = 0; out.dz = 0; out.end = true; return out;
}
function along(ai, car, idx) {
  const pts = ai.pts, a = pts[ai.k], b = pts[ai.k + 1] || a;
  const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1;
  const t = clamp(((car.x - a.x) * sx + (car.z - a.z) * sz) / l2, 0, 1);
  let px = a.x + sx * t, pz = a.z + sz * t, d = 0;
  for (let k = ai.k + 1; k <= idx && k < pts.length; k++) { d += Math.hypot(pts[k].x - px, pts[k].z - pz); px = pts[k].x; pz = pts[k].z; }
  return d;
}

// Fast autodrive can see the route each traffic driver is following. Predict
// when they will occupy a gap, including a turn or a stop at the lights.
export function forecastTraffic(car, dt, steps) {
  const ai = car.ai;
  if (!car.driver || car.sleep || car.wreck || !ai || ai.direct || ai.revT > 0
    || ai.mode === 'pursuit' || car.racer || ai.pts.length < 2 || car.fwdSpeed < -0.5) return null;
  const origin = lookahead(ai, car, 0, {});
  if (origin.end || Math.hypot(origin.x - car.x, origin.z - car.z) > 6) return null;

  const stop = ai.stops.find((s) => s.idx > ai.k && s.n.light);
  const stopAt = stop ? along(ai, car, stop.idx) - car.T.len * 0.5 + 0.6 : Infinity;
  const offset = ai.offset || 0;
  const dx = car.x - origin.x - origin.dz * offset, dz = car.z - origin.z + origin.dx * offset;
  let v = Math.max(0, car.fwdSpeed), distance = 0;
  const samples = [{ x: car.x, z: car.z, a: car.a }];
  for (let i = 1; i <= steps; i++) {
    const t = i * dt;
    const ahead = lookahead(ai, car, distance + 11 + v * 0.4, {});
    const near = lookahead(ai, car, distance, {});
    const turn = Math.abs(wrapAngle(Math.atan2(ahead.x - near.x, ahead.z - near.z) - Math.atan2(near.dx, near.dz)));
    let target = Math.max(0, ai.cruise);
    if (turn > 0.3) target = Math.min(target, Math.max(7, 14 - turn * 7));
    if (ai.mode === 'toSpot') target = Math.min(target, 6);
    if (car.braking && t < 0.55) target = Math.min(target, Math.max(0, car.fwdSpeed - 3.5 * t));
    if (stop && stopAt >= distance && !ai.panic && !ai.reckless && lightState(stop.n, stop.axis, G.time + t) !== 'G') {
      target = Math.min(target, Math.sqrt(12 * (stopAt - distance)));
    }
    const nextSpeed = v + clamp(target - v, -12 * dt, 4 * dt);
    distance += (v + nextSpeed) * 0.5 * dt;
    v = nextSpeed;
    const p = lookahead(ai, car, distance, {});
    const keep = Math.exp(-t * 2.4);
    const a = p.end ? samples[i - 1].a : Math.atan2(p.dx, p.dz);
    samples.push({ x: p.x + p.dz * offset + dx * keep, z: p.z - p.dx * offset + dz * keep, a: a + wrapAngle(car.a - a) * keep });
  }
  return samples;
}
const LA = {}, LB = {}, LC = {};

// ---------- fast driving: police pursuit and street racing ----------
// nearest stretch of road to a point
export function roadAt(x, z) {
  let best = null, bd = 1e9;
  for (const a of W.nodes) for (const k of ['E', 'S']) {
    const b = neighbor(a, k); if (!b) continue;
    const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez, t = clamp(((x - a.x) * ex + (z - a.z) * ez) / l2, 0, 1), qx = a.x + ex * t, qz = a.z + ez * t, d = (x - qx) ** 2 + (z - qz) ** 2;
    if (d < bd) { bd = d; best = { a, b, x: qx, z: qz }; }
  }
  return best;
}
// shortest way from this car to a point, counting the cost of turning round
function planChase(car, tx, tz) {
  const ai = car.ai, from = roadAt(car.x, car.z), to = roadAt(tx, tz); if (!from || !to) return;
  const same = (p, q) => (p.a === q.a && p.b === q.b), fx = Math.sin(car.a), fz = Math.cos(car.a), end = { x: to.x, z: to.z };
  let best = same(from, to) ? [end] : null, bc = best ? 0 : 1e9;
  if (!best) for (const s of [from.a, from.b]) {
    const sx = s.x - car.x, sz = s.z - car.z, sd = Math.hypot(sx, sz), turn = sd > 4 && (sx * fx + sz * fz) / sd < 0.2 ? 28 : 0;
    for (const e of [to.a, to.b]) {
      const path = s === e ? [s] : roadRoute(s, null, e); if (!path) continue;
      let c = sd + turn + Math.hypot(e.x - to.x, e.z - to.z); for (let k = 1; k < path.length; k++) c += Math.hypot(path[k].x - path[k - 1].x, path[k].z - path[k - 1].z);
      if (c < bc) { bc = c; best = [...path, end]; }
    }
  }
  if (!best) return;
  ai.pts = [{ x: car.x, z: car.z }, ...best.map((n) => ({ x: n.x, z: n.z }))]; ai.stops = []; ai.k = 0; ai.parkIdx = undefined;
}
const FAN = [0, 0.1, -0.1, 0.22, -0.22, 0.38, -0.38, 0.6, -0.6, 0.9, -0.9];
function chaseDrive(car, dt) {
  const ai = car.ai, pts = ai.pts, fx = Math.sin(car.a), fz = Math.cos(car.a), v = car.vx * fx + car.vz * fz;
  while (ai.k < pts.length - 2) { // a waypoint counts as passed a little early, which cuts the corner like a driver would
    const b = pts[ai.k + 1], a = pts[ai.k], sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz;
    if (l2 < 0.01 || ((car.x - a.x) * sx + (car.z - a.z) * sz) / l2 >= 1 || Math.hypot(b.x - car.x, b.z - car.z) < 5) ai.k++; else break;
  }
  if (car.racer) { trimRoute(ai); if (along(ai, car, ai.pts.length - 1) < 45) extendRoute(car); }
  car.signal = 0; inp.hb = false;
  if (ai.cruise < 1 && !car.racer) { inp.steer = 0; inp.thr = v > 0.6 ? -1 : v < -0.6 ? 0.6 : 0; inp.hb = Math.abs(v) < 1.2; return inp; }
  let tx, tz; if (ai.direct) { tx = ai.direct.x; tz = ai.direct.z; } else { const la = lookahead(ai, car, 7 + Math.max(0, v) * 0.5, LA); tx = la.x; tz = la.z; }
  const base = Math.atan2(tx - car.x, tz - car.z), td = Math.hypot(tx - car.x, tz - car.z);
  // look along a fan of headings and take the clearest one that still goes the right way
  const L = Math.min(9 + Math.max(0, v) * 0.95, Math.max(8, ai.direct ? td : 99)), near = [];
  for (const o of G.cars) { if (o === car || o.sinking !== undefined || (o.driver === 'player' && ai.direct)) continue; const dx = o.x - car.x, dz = o.z - car.z; if (Math.abs(dx) < L + 5 && Math.abs(dz) < L + 5) near.push(o); }
  let bo = 0, bs = -1e9, bclear = L, blead = 0;
  for (const off of FAN) {
    const h = base + off, hx = Math.sin(h), hz = Math.cos(h); let clear = L, lead = 0;
    for (const o of near) {
      const t = Math.min(1.1, Math.hypot(o.x - car.x, o.z - car.z) / Math.max(7, v)), dx = o.x + o.vx * t - car.x, dz = o.z + o.vz * t - car.z, f = dx * hx + dz * hz; if (f < 0.5) continue;
      const al = Math.abs(Math.sin(o.a) * hx + Math.cos(o.a) * hz), half = (o.T.w * al + o.T.len * (1 - al)) / 2, long = (o.T.len * al + o.T.w * (1 - al)) / 2;
      if (Math.abs(dx * hz - dz * hx) > half + car.T.w / 2 + 0.3) continue;
      const g = f - long - car.T.len / 2; if (g < clear) { clear = Math.max(0, g); lead = Math.max(0, o.vx * hx + o.vz * hz); }
    }
    for (let d = 3; d < clear; d += 2.2) { const b = pointInBuilding(car.x + hx * d, car.z + hz * d); if ((b && !b.breakable) || surfaceAt(car.x + hx * d, car.z + hz * d) === 'water') { clear = d - 2; lead = 0; break; } }
    const sc = (clear / L) * 2.2 - Math.abs(off) * 1.25 - Math.abs(wrapAngle(h - car.a)) * 0.12 - (off === ai.fan ? 0 : 0.08);
    if (sc > bs) { bs = sc; bo = off; bclear = clear; blead = lead; }
  }
  ai.fan = bo; const diff = wrapAngle(base + bo - car.a);
  // speed: ease off for the next corner and for anything still in the way, but never sit and wait
  let v0 = Math.max(4, ai.cruise);
  if (!ai.direct) { const far = lookahead(ai, car, 12 + Math.max(0, v) * 0.85, LB), ang = Math.abs(wrapAngle(Math.atan2(far.x - car.x, far.z - car.z) - car.a)); if (ang > 0.22) v0 = Math.min(v0, Math.max(12, 30 - ang * 15)); }
  if (Math.abs(diff) > 0.7) v0 = Math.min(v0, 11);
  if (bclear < L) v0 = Math.min(v0, Math.max(3.5, blead + Math.sqrt(16 * Math.max(0, bclear - 1.5))));
  if (ai.revT > 0) { ai.revT -= dt; inp.thr = -0.9; inp.steer = -Math.sign(diff || ai.revS || 1); return inp; }
  inp.steer = clamp(Math.atan((2 * car.T.len * 0.62 * Math.sin(diff)) / clamp(td, 3, 9 + Math.max(0, v) * 0.25)) / car.maxSteer(), -1, 1);
  if (Math.abs(diff) > 1.6) { // it's behind us: handbrake round, or back up for room
    inp.steer = Math.sign(diff); if (v > 9) { inp.hb = true; inp.thr = 0; return inp; } if (bclear < 5 && v < 3) { ai.revT = 0.9; }
  }
  inp.thr = v < v0 ? clamp((v0 - v) * 0.35, 0.25, 1) : clamp((v0 - v) * 0.16, -1, 0);
  if (Math.abs(v) < 0.9) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt * 2);
  if (ai.stuckT > 0.9) { ai.stuckT = 0; ai.revT = 0.7 + Math.random() * 0.6; ai.revS = Math.random() < 0.5 ? -1 : 1; ai.jams = (ai.jams || 0) + 1; } else if (v > 8) ai.jams = 0;
  return inp;
}

export function aiDrive(car, dt) {
  if (car.ai.mode === 'pursuit' || (car.racer && car.ai.mode === 'drive')) return chaseDrive(car, dt);
  const ai = car.ai, pts = ai.pts;
  const fx = Math.sin(car.a), fz = Math.cos(car.a), v = car.vx * fx + car.vz * fz;
  // progress along the polyline
  while (ai.k < pts.length - 2) {
    const a = pts[ai.k], b = pts[ai.k + 1];
    const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz;
    if (l2 < 0.01 || ((car.x - a.x) * sx + (car.z - a.z) * sz) / l2 >= 1) ai.k++; else break;
  }
  trimRoute(ai);
  if (ai.panic > 0) ai.panic -= dt;
  if (ai.overT > 0) { ai.overT -= dt; if (ai.overT <= 0) { ai.overT = 0; ai.offset = 0; } }
  if (ai.nudgeT > 0) ai.nudgeT -= dt;

  // steering target
  let tx, tz;
  if (ai.direct) { tx = ai.direct.x; tz = ai.direct.z; }
  else {
    const la = lookahead(ai, car, 3.2 + Math.abs(v) * 0.32, LA);
    tx = la.x; tz = la.z;
    if (ai.offset) { tx += la.dz * ai.offset; tz += -la.dx * ai.offset; }
  }
  const diff = wrapAngle(Math.atan2(tx - car.x, tz - car.z) - car.a);

  // desired speed
  const panic = ai.panic > 0;
  let v0 = panic ? Math.max(ai.cruise, 20) : ai.cruise;
  if (!ai.direct) {
    const far = lookahead(ai, car, 13 + Math.abs(v) * 0.4, LB);
    const ang = Math.abs(wrapAngle(Math.atan2(far.x - car.x, far.z - car.z) - car.a));
    if (ang > 0.3) v0 = Math.min(v0, panic ? 13 : Math.max(7, 14 - ang * 7));
  }
  let gap = 1e9, lv = 0;
  if (ai.mode === 'toSpot') {
    const d = along(ai, car, ai.parkIdx);
    v0 = Math.min(v0, 2.5 + d * 0.3, 6);
    if (d < 1.2 && Math.abs(v) < 1.6) { parkNow(car); inp.thr = 0; inp.steer = 0; inp.hb = true; return inp; }
  }
  if (ai.mode === 'auto') {
    const left = along(ai, car, pts.length - 1);
    v0 = Math.min(v0, 3 + left * 0.6);
    if (left < 2.5) { ai.arrived = true; inp.thr = Math.abs(v) > 0.5 ? -1 : 0; inp.steer = 0; inp.hb = Math.abs(v) < 1; return inp; }
  }
  if (!ai.direct && (ai.mode === 'drive' || ai.mode === 'pursuit' || ai.mode === 'leaving') && along(ai, car, pts.length - 1) < 45) {
    if (ai.mode === 'pursuit') ai.replanT = 0; else { if (ai.mode === 'leaving') ai.mode = 'drive'; extendRoute(car); }
  }
  // indicators: flash toward the next turn
  car.signal = ai.mode === 'toSpot' ? 1 : 0;
  for (const s of ai.stops) { if (s.idx <= ai.k) continue; const d = along(ai, car, s.idx); if (d < 38 && ai.mode !== 'toSpot') car.signal = s.turn === 'L' ? -1 : s.turn === 'R' ? 1 : 0; break; }
  // traffic lights & yielding
  const chasing = ai.mode === 'pursuit';
  if (!panic && !ai.reckless && !ai.direct && !chasing) {
    for (const s of ai.stops) {
      if (s.idx <= ai.k) continue;
      const d = along(ai, car, s.idx);
      if (d > 45) break;
      const st = lightState(s.n, s.axis);
      const stopGap = d - car.T.len / 2 + 0.6;
      const amberOk = ai.style === 'pushy' ? d < (v * v) / 6 + 6 : d < (v * v) / 12 + 2;
      if (st === 'R' || (st === 'Y' && !amberOk)) { if (stopGap > -1) { gap = Math.min(gap, Math.max(0.1, stopGap)); lv = 0; } }
      else if (s.turn === 'L' && d < 22 && d > -1 && oncoming(car, fx, fz)) { gap = Math.min(gap, Math.max(0.1, stopGap)); lv = 0; }
      else if (stopGap > 0.5 && d < 18 && exitBlocked(car, ai, s)) { gap = Math.min(gap, stopGap); lv = 0; }
      break;
    }
  }
  // leader car / people in the way
  if (!ai.reckless) {
    const look = 8 + Math.max(0, v) * 1.6;
    let block = null;
    for (const o of G.cars) {
      if (o === car || (ai.nudgeT > 0 && o.driver)) continue;
      const dx = o.x - car.x, dz = o.z - car.z;
      if (Math.abs(dx) > look + 6 || Math.abs(dz) > look + 6) continue;
      const f = dx * fx + dz * fz; if (f <= 0) continue;
      const lat = dx * fz - dz * fx;
      // give extra room to cars that are pulling in or out of a parking bay
      const reach = (o.T.w + car.T.w) / 2 + 0.25 + (o.ai && (o.ai.mode === 'toSpot' || o.ai.mode === 'leaving') ? 0.9 : 0);
      if (Math.abs(lat - (ai.offset ? ai.offset * Math.min(1, f / 6) : 0)) > reach) continue;
      // parked cars only count if they're actually on our path (not just ahead while turning)
      if (!ai.direct && !o.driver && o.speed < 0.5) { const q = lookahead(ai, car, f, LC); if (Math.hypot(o.x - q.x - (ai.offset ? q.dz * ai.offset : 0), o.z - q.z + (ai.offset ? q.dx * ai.offset : 0)) > reach) continue; }
      const g = f - (o.T.len + car.T.len) / 2;
      if (g < gap) {
        const same = Math.sin(o.a) * fx + Math.cos(o.a) * fz;
        // ignore cars crossing well ahead in the intersection unless very close
        if (same < 0.3 && same > -0.3 && g > 6 && o.speed > 2) continue;
        // a car coming toward us closes the gap twice as fast: brake for that too
        gap = g; lv = Math.max(-12, o.vx * fx + o.vz * fz); block = o;
      }
    }
    for (const p of G.peds) {
      if (p.inCar || p.inside || p.dead) continue;
      const dx = p.x - car.x, dz = p.z - car.z, f = dx * fx + dz * fz;
      if (f <= 0 || f > look) continue;
      if (Math.abs(dx * fz - dz * fx) > car.T.w / 2 + 0.8) continue;
      const g = f - car.T.len / 2 - 0.8;
      if (g < gap) { gap = g; lv = 0; block = p.isPlayer ? 'player' : null; }
    }
    // sirens on: go around whoever is in the way
    if (chasing && block && block.T && gap < 9 && !ai.overT) { ai.waitT += dt * 2; if (ai.waitT > 1.2) { ai.offset = W.LANE * 2; ai.overT = 2.5; ai.waitT = 0; } }
    // stuck behind something that will never move: overtake
    else if (block && block !== 'player' && block.T && block.speed < 0.3 && (!block.driver || block.wreck || (block.ai && block.ai.mode === 'parked')) && gap < 7) {
      ai.waitT += dt;
      if (ai.waitT > 2.5 && !ai.overT) { ai.offset = W.LANE * 2; ai.overT = 5; ai.waitT = 0; }
    } else if (block === 'player' && v < 0.5) {
      ai.waitT += dt; if (ai.waitT > 2 && Math.random() < dt * 0.8) sfx('horn', car.x, car.z);
    } else if (block && block.T && v < 0.5 && gap < 4) {
      // jammed nose-to-nose with another driver: honk, then creep through
      ai.jamT = (ai.jamT || 0) + dt;
      if (ai.jamT > 3 && Math.random() < dt * 0.5) sfx('horn', car.x, car.z);
      if (ai.jamT > 7) { ai.nudgeT = 2.5; ai.jamT = 0; }
    } else { ai.waitT = Math.max(0, ai.waitT - dt); ai.jamT = Math.max(0, (ai.jamT || 0) - dt); }
    if (ai.nudgeT > 0) v0 = Math.min(v0, 4);
  }
  if (ai.mode === 'leaving' && ai.k === 0) {
    // wait for a gap in traffic before pulling out
    for (const o of G.cars) {
      if (o === car || !o.driver) continue;
      const dx = o.x - car.x, dz = o.z - car.z, f = dx * fx + dz * fz;
      if (f < 0 && f > -18 && Math.abs(dx * fz - dz * fx) < 5 && o.speed > 2) { gap = 0.1; lv = 0; break; }
    }
  }

  // pull over for a cruiser with its siren on coming up behind
  if (!chasing && car.driver === 'ai' && G.sirens && G.sirens.length) {
    for (const o of G.sirens) {
      const dx = o.x - car.x, dz = o.z - car.z, f = dx * fx + dz * fz;
      if (f < 2 && f > -42 && Math.abs(dx * fz - dz * fx) < 8) { v0 = Math.min(v0, f > -14 ? 1.5 : 6); if (!ai.overT) { ai.offset = -2.1; ai.overT = 1.5; } break; }
    }
  }
  // reverse out when physically stuck
  if (ai.revT > 0) { ai.revT -= dt; inp.thr = -0.8; inp.steer = -clamp(diff * 2, -1, 1); inp.hb = false; return inp; }

  // IDM acceleration
  const amax = car.T.accel * (ai.style === 'pushy' ? 0.5 : 0.42) + (panic ? 4 : 0), bc = 5;
  let acc;
  if (ai.direct) acc = amax * (1 - Math.pow(Math.max(0, v) / v0, 4));
  else {
    const sStar = 2.0 + Math.max(0, v) * (ai.headway || 1) + (Math.max(0, v) * (v - lv)) / (2 * Math.sqrt(amax * bc));
    acc = amax * (1 - Math.pow(Math.max(0, v) / Math.max(0.1, v0), 4) - (gap < 1e8 ? Math.pow(Math.max(0, sStar) / Math.max(0.1, gap), 2) : 0));
  }
  // pure pursuit: wheel angle that puts the car on an arc through the target point
  const ld = Math.max(2.5, Math.hypot(tx - car.x, tz - car.z)), Lb = car.T.len * 0.62;
  inp.steer = clamp(Math.atan((2 * Lb * Math.sin(diff)) / ld) / car.maxSteer(), -1, 1);
  inp.hb = false;
  if (acc >= 0) inp.thr = clamp(acc / (car.T.accel * 0.5), 0, 1);
  else inp.thr = v > 0.4 ? clamp(acc / 30, -1, 0) : 0;
  if (v < 0.4 && acc < 0) inp.hb = true;
  // stuck detection
  const wants = acc > 0.5 && gap > 6;
  if (wants && Math.abs(v) < 0.6) ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt * 0.5);
  if (ai.stuckT > 2.5) { ai.stuckT = 0; ai.revT = 1.1; }
  return inp;
}
// don't enter the junction if there's no room on the far side
function exitBlocked(car, ai, s) {
  const n = s.n, pts = ai.pts;
  let ex = null;
  for (let j = s.idx + 1; j < pts.length; j++) if (Math.hypot(pts[j].x - n.x, pts[j].z - n.z) > W.RW / 2 + 0.3) { ex = pts[j]; break; }
  if (!ex) return false;
  for (const o of G.cars) {
    if (o === car || o.speed > 2) continue;
    if (Math.hypot(o.x - ex.x, o.z - ex.z) < 3.2 + o.T.len / 2) return true;
  }
  return false;
}
function oncoming(car, fx, fz) {
  for (const o of G.cars) {
    if (o === car || o.speed < 1.5) continue;
    const dx = o.x - car.x, dz = o.z - car.z, f = dx * fx + dz * fz;
    if (f < 2 || f > 34) continue;
    const lat = dx * fz - dz * fx; // positive = to our right
    if (lat > 0.5 || lat < -9) continue;
    const same = Math.sin(o.a) * fx + Math.cos(o.a) * fz;
    if (same < -0.7) return true;
  }
  return false;
}
function parkNow(car) {
  const ai = car.ai, s = ai.spot;
  ai.mode = 'parked'; car.vx = car.vz = 0; car.av = 0;
  if (s) car.a = s.a;
  car.driver = null; car.sleep = true;
  if (G.fn.carParked) G.fn.carParked(car);
}
export function setPursuit(car, on) {
  const ai = car.ai;
  if (on) { ai.mode = 'pursuit'; ai.replanT = 0; }
  else if (ai.mode === 'pursuit') { ai.mode = 'drive'; ai.direct = null; ai.reckless = false; relocate(car); }
}
// called by police every tick for chasing cars
export function pursue(car, tx, tz, dt, opts) {
  const ai = car.ai;
  const d = Math.hypot(tx - car.x, tz - car.z);
  ai.replanT -= dt;
  const los = d < 36 && lineOfSight(car.x, car.z, tx, tz, 1.0);
  if (los) { ai.direct = { x: tx, z: tz }; }
  else {
    if (ai.direct) { ai.direct = null; ai.replanT = 0; }
    if (ai.replanT <= 0) { ai.replanT = 0.8 + Math.random() * 0.4; planChase(car, tx, tz); }
  }
  ai.reckless = opts.reckless; ai.cruise = opts.speed;
}
