// Blocky 3D characters drawn as one instanced mesh, with procedural animation,
// ragdoll-style falls, dismemberment and flying gibs.
import { circleVsWorld } from './world.js';
import { THREE, scene, toon, BOX, G, particle, decal, ghostMat } from './engine.js';

const MAX = 8000;
export const CS = 1.3; // characters are drawn a bit chunkier than real scale so they read well from above
export const bodyMesh = new THREE.InstancedMesh(BOX, toon('#ffffff').clone(), MAX);
Object.assign(bodyMesh.material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }); // marks visible people for the silhouette below
bodyMesh.renderOrder = 1; // after the buildings, so only people you can really see leave a mark
bodyMesh.castShadow = true; bodyMesh.receiveShadow = true; bodyMesh.frustumCulled = false;
bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
bodyMesh.setColorAt(0, new THREE.Color()); bodyMesh.count = 0;
scene.add(bodyMesh);

// the player again, drawn only where something hides them
const ghost = new THREE.InstancedMesh(BOX, ghostMat('#ffd23f', true), 64); ghost.frustumCulled = false; ghost.renderOrder = 10; ghost.count = 0; scene.add(ghost);
let gn = 0, ghostOn = false;
let n = 0;
const T = new THREE.Matrix4(), M = new THREE.Matrix4(), L = new THREE.Matrix4();
const Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SV = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const STACK = Array.from({ length: 12 }, () => new THREE.Matrix4());
export function begin() { n = 0; gn = 0; }
export function end() {
  ghost.count = gn; ghost.instanceMatrix.needsUpdate = true;
  bodyMesh.count = n; bodyMesh.instanceMatrix.needsUpdate = true;
  if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;
}
function box(F, x, y, z, sx, sy, sz, c) {
  if (n >= MAX) return;
  T.makeScale(sx, sy, sz); T.setPosition(x, y, z);
  M.multiplyMatrices(F, T);
  bodyMesh.setMatrixAt(n, M); bodyMesh.setColorAt(n, c); n++;
  if (ghostOn && gn < 64) ghost.setMatrixAt(gn++, M);
}
function child(out, parent, px, py, pz, rx = 0, ry = 0, rz = 0) {
  L.compose(V.set(px, py, pz), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), ONE);
  return out.multiplyMatrices(parent, L);
}

// ---------- outfits ----------
const C = (h) => new THREE.Color(h);
const pick = (a, r) => a[Math.floor(r() * a.length)];
const SKINS = ['#f1c7a5', '#e0a982', '#c68a5f', '#9c6542', '#6e4429', '#f5d5bb', '#d9a47c'];
const HAIRS = ['#2a1d16', '#5a3a22', '#a8642c', '#e8c46a', '#141414', '#b04a2a', '#cfcfcf', '#7a4a2a'];
const SHIRTS = ['#e84a5f', '#2a9d8f', '#f4a261', '#e9c46a', '#ffffff', '#3a86ff', '#8338ec', '#ff006e', '#06d6a0', '#f8f4e3', '#ff7b00', '#5bc0eb', '#9bde7e', '#ffafcc', '#264653', '#7f5539'];
const PANTS = ['#2b2d42', '#3d5a80', '#6b4f3a', '#c9b79c', '#1d3557', '#495057', '#8d99ae', '#7a9e7e', '#f1e3c8'];
const SHOES = ['#222222', '#eeeeee', '#6b3e26', '#cc3333', '#3a86ff'];
const HATC = ['#e63946', '#14213d', '#f1faee', '#2a9d8f', '#ffb703', '#e9d8a6'];
export const RED = C('#8f1517'), DARK = C('#1c1418'), GUN = C('#1f1c24'), WOOD = C('#6b4a2a'), GOLD = C('#ffd23f'), NADE = C('#3f5a2c');

export function makeOutfit(r = Math.random) {
  const fem = r() < 0.5;
  const bt = r();
  const [H, w, d] = bt < 0.5 ? [1, 1, 1] : bt < 0.72 ? [0.96, 0.86, 0.9] : bt < 0.88 ? [1.0, 1.3, 1.25] : [1.07, 0.95, 0.95];
  const hairStyle = fem ? pick(['long', 'long', 'bun', 'short', 'afro', 'pony'], r) : pick(['short', 'short', 'bald', 'mohawk', 'afro', 'short', 'buzz'], r);
  const shirtH = pick(SHIRTS, r);
  return {
    fem, H, w, d, skin: C(pick(SKINS, r)), hair: C(pick(HAIRS, r)), hairStyle,
    shirt: C(shirtH), stripe: r() < 0.3 ? C(pick(SHIRTS, r)) : null, sleeves: r() < 0.45,
    pants: C(pick(PANTS, r)), shorts: r() < 0.45, skirt: fem && r() < 0.3 ? C(pick(SHIRTS, r)) : null,
    shoes: C(pick(SHOES, r)),
    hat: r() < 0.22 ? { type: pick(['cap', 'cap', 'sun', 'beanie'], r), c: C(pick(HATC, r)) } : null,
    glasses: r() < 0.25, beard: !fem && r() < 0.25, badge: false,
  };
}
export function copOutfit(r = Math.random) {
  const o = makeOutfit(r);
  Object.assign(o, { shirt: C('#24457e'), stripe: null, sleeves: true, pants: C('#141a2b'), shorts: false, skirt: null, shoes: C('#111111'), hat: { type: 'cap', c: C('#14213d') }, badge: true, hairStyle: 'short' });
  return o;
}
// the player's looks: 0 = default, 1..6 = the clothes shop styles (index + 1)
const PSTYLE = [
  {},
  { shirt: '#ffd23f', stripe: '#ff595e', sleeves: false, pants: '#1982c4', shorts: true, shoes: '#f2f2f2', hat: ['sun', '#f4e1b0'], glasses: true },
  { shirt: '#22223b', stripe: null, sleeves: true, pants: '#4a4e69', shorts: false, shoes: '#f2f2f2', hat: ['beanie', '#9a031e'], glasses: false },
  { shirt: '#2b2d42', stripe: '#edf2f4', sleeves: true, pants: '#2b2d42', shorts: false, shoes: '#111111', hat: null, glasses: true },
  { shirt: '#2a9d8f', stripe: '#ffffff', sleeves: true, pants: '#2a9d8f', shorts: false, shoes: '#ffffff', hat: null, glasses: false },
  { shirt: '#1b1b1f', stripe: null, sleeves: false, pants: '#3d3d46', shorts: false, shoes: '#3b2a1a', hat: ['cap', '#1b1b1f'], glasses: true },
  { shirt: '#ff99c8', stripe: '#8ac926', sleeves: false, pants: '#e9c46a', shorts: true, shoes: '#c9a227', hat: ['sun', '#ffffff'], glasses: true },
];
export function playerOutfit(style = 0) {
  const o = { H: 1.02, w: 1.05, d: 1, skin: C('#c98d62'), hair: C('#1c1410'), hairStyle: 'short', shirt: C('#f6f1e4'), stripe: C('#2f6f8f'), sleeves: false, pants: C('#2f6f8f'), shorts: true, skirt: null, shoes: C('#f2f2f2'), hat: { type: 'cap', c: C('#c1121f') }, glasses: true, beard: true, badge: false };
  const st = PSTYLE[style] || {};
  for (const k of ['shirt', 'pants', 'shoes']) if (st[k]) o[k] = C(st[k]);
  if ('stripe' in st) o.stripe = st.stripe ? C(st.stripe) : null;
  for (const k of ['sleeves', 'shorts', 'glasses']) if (k in st) o[k] = st[k];
  if ('hat' in st) o.hat = st.hat ? { type: st.hat[0], c: C(st.hat[1]) } : null;
  return o;
}

// ---------- drawing ----------
const WEAPON_LEN = [0, 0.34, 0.52, 0.85, 0.95, 0.2];
export function drawPed(p) {
  ghostOn = !!p.isPlayer; drawBody(p); ghostOn = false;
}
function drawBody(p) {
  const o = p.o, Hs = o.H, w = o.w, dd = o.d;
  const root = STACK[0];
  const pose = p.pose;
  if (p.rag) {
    const r = p.rag;
    L.compose(V.set(p.x, r.cy, p.z), Q.setFromEuler(E.set(r.pitch, p.yaw, r.roll, 'YXZ')), ONE);
    root.multiplyMatrices(L, T.makeTranslation(0, -0.9 * Hs * CS, 0));
    root.multiply(T.makeScale(CS, CS, CS));
  } else if (p.evading) {
    // Rotate the tucked body around its hips, lowering the pivot in mid-roll.
    const u = p.rollPhase, pivot = 0.86 * Hs * CS;
    const lift = pivot - 0.42 * Math.sin(Math.PI * u);
    L.compose(V.set(p.x, p.y + lift, p.z), Q.setFromEuler(E.set(u * 2 * Math.PI, p.rollYaw, 0, 'YXZ')), ONE);
    root.multiplyMatrices(L, T.makeTranslation(0, -pivot, 0));
    root.multiply(T.makeScale(CS, CS, CS));
  } else {
    L.compose(V.set(p.x, p.y + (pose.bob - pose.crouch) * CS, p.z), Q.setFromEuler(E.set(0, p.yaw, 0, 'YXZ')), SV.set(CS, CS, CS));
    root.copy(L);
  }
  p.rootM.copy(root);
  const hipY = 0.86 * Hs;
  const lost = G.gore ? p.lost : {};
  // legs
  for (const s of [1, -1]) {
    const key = s > 0 ? 'legL' : 'legR';
    const hip = child(STACK[1], root, s * 0.1 * w, hipY, 0, s > 0 ? pose.legL : pose.legR, 0, s * (pose.legOut - pose.strafe));
    if (lost[key]) { box(hip, 0, -0.03, 0, 0.15 * w, 0.06, 0.17 * dd, RED); continue; }
    const legC = o.skirt ? o.skin : o.pants;
    box(hip, 0, -0.21 * Hs, 0, 0.15 * w, 0.42 * Hs, 0.17 * dd, legC);
    const knee = child(STACK[2], hip, 0, -0.42 * Hs, 0, s > 0 ? pose.kneeL : pose.kneeR);
    box(knee, 0, -0.2 * Hs, 0, 0.14 * w, 0.4 * Hs, 0.15 * dd, o.shorts || o.skirt ? o.skin : o.pants);
    box(knee, 0, -0.41 * Hs, 0.05, 0.15 * w, 0.09, 0.27, o.shoes);
  }
  box(root, 0, hipY + 0.04, 0, 0.36 * w, 0.18, 0.23 * dd, o.pants);
  if (o.skirt) box(root, 0, hipY - 0.1, 0, 0.42 * w, 0.3, 0.29 * dd, o.skirt);
  // torso
  const waist = child(STACK[3], root, 0, hipY + 0.1, 0, pose.lean, pose.twist, 0);
  box(waist, 0, 0.25 * Hs, 0, 0.42 * w, 0.5 * Hs, 0.25 * dd, o.shirt);
  if (o.stripe) box(waist, 0, 0.3 * Hs, 0, 0.43 * w, 0.08, 0.26 * dd, o.stripe);
  if (o.badge) { box(waist, 0.11 * w, 0.37 * Hs, 0.13 * dd, 0.07, 0.07, 0.02, GOLD); box(waist, 0, 0.02, 0, 0.43 * w, 0.06, 0.26 * dd, DARK); }
  // arms
  for (const s of [1, -1]) {
    const key = s > 0 ? 'armL' : 'armR';
    const sh = child(STACK[4], waist, s * (0.21 * w + 0.07), 0.46 * Hs, 0, s > 0 ? pose.armL : pose.armR, 0, s * (s > 0 ? pose.outL : pose.outR));
    if (lost[key]) { box(sh, 0, -0.03, 0, 0.12, 0.06, 0.13, RED); continue; }
    box(sh, 0, -0.14 * Hs, 0, 0.12, 0.28 * Hs, 0.13, o.sleeves ? o.shirt : o.skin);
    const el = child(STACK[5], sh, 0, -0.28 * Hs, 0, -(s > 0 ? pose.elbowL : pose.elbowR));
    box(el, 0, -0.13 * Hs, 0, 0.11, 0.26 * Hs, 0.12, o.skin);
    box(el, 0, -0.3 * Hs, 0, 0.12, 0.1, 0.12, o.skin);
    if (s < 0 && (p.state === 'film' || p.state === 'call' || p.idleKind === 'phone')) box(el, 0, -0.38 * Hs, 0.05, 0.1, 0.18, 0.04, DARK);
    if (s < 0 && p.gunVisible) {
      const len = WEAPON_LEN[p.gunType] || 0.3;
      box(el, 0, -0.3 * Hs - len / 2 + 0.06, 0.03, 0.08, len, 0.12, GUN);
      if (p.gunType === 5) box(el, 0, -0.36 * Hs, 0.03, 0.18, 0.2, 0.18, NADE);
      if (p.gunType === 4) box(el, 0, -0.3 * Hs - 0.18, 0.14, 0.07, 0.12, 0.2, DARK);
      if (p.gunType === 3 || p.gunType === 4) box(el, 0, -0.3 * Hs + 0.02, -0.05, 0.08, 0.16, 0.08, WOOD);
    }
  }
  // head
  if (lost.head) { box(waist, 0, 0.53 * Hs, 0, 0.16, 0.07, 0.16, RED); return; }
  const hd = child(STACK[6], waist, 0, 0.52 * Hs, 0, pose.head, 0, 0);
  box(hd, 0, 0.18, 0, 0.32, 0.34, 0.32, o.skin);
  if (!p.dead) { box(hd, 0.075, 0.2, 0.162, 0.07, 0.07, 0.02, DARK); box(hd, -0.075, 0.2, 0.162, 0.07, 0.07, 0.02, DARK); }
  if (o.glasses) box(hd, 0, 0.2, 0.165, 0.3, 0.08, 0.03, DARK);
  if (o.beard) box(hd, 0, 0.07, 0.13, 0.3, 0.13, 0.1, o.hair);
  switch (o.hairStyle) {
    case 'short': box(hd, 0, 0.37, -0.01, 0.34, 0.08, 0.34, o.hair); box(hd, 0, 0.25, -0.15, 0.34, 0.2, 0.06, o.hair); break;
    case 'buzz': box(hd, 0, 0.355, 0, 0.33, 0.04, 0.33, o.hair); break;
    case 'long': box(hd, 0, 0.37, -0.01, 0.34, 0.08, 0.34, o.hair); box(hd, 0, 0.13, -0.16, 0.36, 0.48, 0.08, o.hair); box(hd, 0.17, 0.22, -0.02, 0.05, 0.3, 0.28, o.hair); box(hd, -0.17, 0.22, -0.02, 0.05, 0.3, 0.28, o.hair); break;
    case 'bun': box(hd, 0, 0.37, -0.01, 0.34, 0.08, 0.34, o.hair); box(hd, 0, 0.45, -0.12, 0.15, 0.15, 0.15, o.hair); break;
    case 'pony': box(hd, 0, 0.37, -0.01, 0.34, 0.08, 0.34, o.hair); box(hd, 0, 0.18, -0.22, 0.1, 0.32, 0.1, o.hair); break;
    case 'mohawk': box(hd, 0, 0.42, 0, 0.08, 0.14, 0.32, o.hair); break;
    case 'afro': box(hd, 0, 0.33, -0.02, 0.44, 0.28, 0.44, o.hair); break;
  }
  if (o.hat) {
    if (o.hat.type === 'cap') { box(hd, 0, 0.39, 0, 0.36, 0.1, 0.36, o.hat.c); box(hd, 0, 0.35, 0.22, 0.3, 0.04, 0.16, o.hat.c); }
    else if (o.hat.type === 'sun') { box(hd, 0, 0.37, 0, 0.62, 0.04, 0.62, o.hat.c); box(hd, 0, 0.43, 0, 0.34, 0.12, 0.34, o.hat.c); }
    else box(hd, 0, 0.4, 0, 0.36, 0.14, 0.36, o.hat.c);
  }
}

// ---------- gibs ----------
const gibs = [];
export function spawnGib(x, y, z, vx, vy, vz, sx, sy, sz, color) {
  if (!G.gore) return;
  gibs.push({ x, y, z, vx, vy, vz, rx: 0, ry: Math.random() * 6, rz: 0, wx: (Math.random() - 0.5) * 18, wz: (Math.random() - 0.5) * 18, sx, sy, sz, color, life: 40, bleed: 2.5, landed: false });
  if (gibs.length > 120) gibs.shift();
}
export function updateGibs(dt) {
  if (!G.gore) { gibs.length = 0; return; }
  const gy = G.fn.groundY || (() => 0);
  for (let i = gibs.length - 1; i >= 0; i--) {
    const g = gibs[i];
    g.life -= dt; if (g.life <= 0) { gibs.splice(i, 1); continue; }
    g.vy -= 25 * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
    if (!g.landed || Math.abs(g.vx) + Math.abs(g.vz) > 0.3) {
      circleVsWorld(g, 0.14, (nx, nz) => {
        const bounce = Math.min(0, g.vx * nx + g.vz * nz) * 1.4;
        g.vx -= nx * bounce; g.vz -= nz * bounce;
      }, null, g.y - 0.1);
    }
    g.rx += g.wx * dt; g.rz += g.wz * dt;
    const floor = gy(g.x, g.z) + Math.min(g.sx, g.sy, g.sz) / 2;
    if (g.y < floor) {
      g.y = floor;
      if (!g.landed || Math.abs(g.vy) > 3) decal(g.x, g.z, 0.5 + Math.random() * 0.5, '#7a0f14');
      g.landed = true;
      g.vy *= -0.3; g.vx *= 0.55; g.vz *= 0.55; g.wx *= 0.5; g.wz *= 0.5;
      if (Math.abs(g.vy) < 1) { g.vy = 0; g.rx = Math.round(g.rx / (Math.PI / 2)) * (Math.PI / 2); g.rz = Math.round(g.rz / (Math.PI / 2)) * (Math.PI / 2); }
    }
    if (g.bleed > 0) {
      g.bleed -= dt;
      if (Math.random() < dt * 20) particle(g.x, g.y, g.z, (Math.random() - 0.5), 0.5, (Math.random() - 0.5), 0.8, 0.12, '#a3191b', { g: 20, blood: true });
    }
  }
}
export function drawGibs() {
  if (!G.gore) return;
  for (const g of gibs) {
    L.compose(V.set(g.x, g.y, g.z), Q.setFromEuler(E.set(g.rx, g.ry, g.rz)), SV.set(g.sx, g.sy, g.sz));
    if (n < MAX) { bodyMesh.setMatrixAt(n, L); bodyMesh.setColorAt(n, g.color); n++; }
  }
}
export function bloodBurst(x, y, z, dx, dz, count, force = 4) {
  if (!G.gore) count = Math.min(count, 3);
  for (let i = 0; i < count; i++) {
    const s = force * (i % 4 === 0 ? -0.3 : 0.3 + Math.random() * 0.95);
    particle(x, y, z, dx * s + (Math.random() - 0.5) * 3, 1 + Math.random() * 3, dz * s + (Math.random() - 0.5) * 3, 1.2, 0.1 + Math.random() * 0.12, Math.random() < 0.5 ? '#a3191b' : '#7a0f14', { g: 22, blood: true });
  }
  for (let i = 0; i < 3; i++) particle(x, y, z, dx * 1.5 + (Math.random() - 0.5), Math.random(), dz * 1.5 + (Math.random() - 0.5), 0.25, 0.3, '#c0282b', { s1: 0.6, drag: 4 });
}

