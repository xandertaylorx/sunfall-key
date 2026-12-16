// Interiors: walk through a door and you're inside a furnished room, built on the fly
// out past the edge of the world and torn down again when you leave.
// Every room has a purpose: food heals, gun shops sell ammo, the clinic patches you up,
// the bank vault and shop registers can be robbed, the safehouse bed saves the day.
import { THREE, scene, G, toon, sfx } from './engine.js';
import { addAABB, removeAABB } from './world.js';
import { Ped } from './people.js';
import { makeOutfit, copOutfit } from './chars.js';
import { TYPES } from './vehicles.js';
import * as S from './sprites.js';

export const OX = 3000, OZ = 3000;
const FOOD = ['DINER', 'TACOS', 'PIZZA', 'BURGERS', 'DONUTS', 'CAFE'];
const STORE = ['MARKET', 'LIQUOR', 'GAS MART', 'PHARMACY', 'VIDEO', 'BOUTIQUE', 'SURF', 'PAWN', 'BAIT+TACKLE'];

// ---------- textures ----------
const texCache = {};
function floorTex(kind, a, b) {
  const key = kind + a + b; if (texCache[key]) return texCache[key];
  const [c, x] = S.canvas(16, 16);
  if (kind === 'tile') { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * 8, j * 8, 8, 8); } }
  else if (kind === 'wood') { for (let j = 0; j < 4; j++) { x.fillStyle = j % 2 ? a : b; x.fillRect(0, j * 4, 16, 4); x.fillStyle = S.shade(a, 0.75); x.fillRect(((j * 7) % 16), j * 4, 1, 4); x.fillRect(0, j * 4 + 3, 16, 1); } }
  else if (kind === 'carpet') { x.fillStyle = a; x.fillRect(0, 0, 16, 16); x.fillStyle = b; for (let k = 0; k < 18; k++) x.fillRect((k * 7) % 16, (k * 11) % 16, 1, 1); }
  else if (kind === 'concrete') { x.fillStyle = a; x.fillRect(0, 0, 16, 16); x.fillStyle = b; for (let k = 0; k < 10; k++) x.fillRect((k * 5) % 16, (k * 9) % 16, 2, 1); x.fillRect(0, 15, 16, 1); x.fillRect(15, 0, 1, 16); }
  else if (kind === 'marble') { x.fillStyle = a; x.fillRect(0, 0, 16, 16); x.fillStyle = b; x.fillRect(0, 0, 16, 1); x.fillRect(0, 0, 1, 16); for (let k = 0; k < 6; k++) x.fillRect(3 + k * 2, 4 + ((k * 5) % 9), 2, 1); }
  return (texCache[key] = S.tex(c, true));
}
const matCache = new Map();
const M = (c) => { let m = matCache.get(c); if (!m) matCache.set(c, (m = toon(c))); return m; };
const glowCache = new Map();
const GL = (c) => { let m = glowCache.get(c); if (!m) glowCache.set(c, (m = new THREE.MeshBasicMaterial({ color: c }))); return m; };
const BOXG = new THREE.BoxGeometry(1, 1, 1);

// ---------- room building ----------
let R = Math.random;
function makeRoom(w, d, o) {
  const g = new THREE.Group(); g.position.set(OX, 0, OZ); scene.add(g);
  const room = { g, w, d, aabbs: [], spots: [], peds: [], anim: [], x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2, entry: { x: 0, z: d / 2 - 1.3 }, exit: { x: 0, z: d / 2 + 0.6 } };
  // dark void around the room
  const voidM = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), M('#120e18')); voidM.position.y = -0.05; g.add(voidM);
  const ft = floorTex(o.floor[0], o.floor[1], o.floor[2]).clone(); ft.needsUpdate = true; ft.repeat.set(w / 2, d / 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), toon('#ffffff', { map: ft })); floor.receiveShadow = true; floor.position.y = 0.01; g.add(floor);
  // walls: tall at the back and sides, cut down at the front so the camera can see in
  const wc = o.wall, H = 3.6, T = 0.4;
  box(room, 0, -d / 2 - T / 2, w + T * 2, T, H, wc);
  box(room, -w / 2 - T / 2, 0, T, d, H, wc); box(room, w / 2 + T / 2, 0, T, d, H, wc);
  const gap = 2.6, side = (w - gap) / 2;
  box(room, -w / 2 + side / 2, d / 2 + T / 2, side, T, 0.7, wc); box(room, w / 2 - side / 2, d / 2 + T / 2, side, T, 0.7, wc);
  // skirting + a strip of wall colour change for detail
  box(room, 0, -d / 2 + 0.05, w, 0.1, 0.25, S.shade(wc, 0.7), 0, false);
  box(room, 0, -d / 2 + 0.03, w, 0.06, 0.12, S.shade(wc, 1.15), 1.6, false);
  // doormat + exit glow
  flat(room, 0, d / 2 - 0.4, 2.2, 1.0, '#6b3f2a');
  const ex = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: S.glowTex(), color: '#ffe9a8', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  ex.position.set(0, 0.05, d / 2 + 0.3); g.add(ex);
  return room;
}
// a solid box; anything taller than knee height blocks movement (and bullets if above chest height)
function box(room, x, z, w, d, h, color, y = 0, solid = true, ry = 0) {
  const m = new THREE.Mesh(BOXG, typeof color === 'string' ? M(color) : color);
  m.scale.set(w, h, d); m.position.set(x, y + h / 2, z); m.rotation.y = ry; m.castShadow = h > 0.3; m.receiveShadow = true;
  room.g.add(m);
  if (solid && h + y > 0.45) {
    const hw = ry ? Math.max(w, d) / 2 : w / 2, hd = ry ? Math.max(w, d) / 2 : d / 2;
    room.aabbs.push(addAABB(OX + x - hw, OX + x + hw, OZ + z - hd, OZ + z + hd, y + h));
  }
  return m;
}
function flat(room, x, z, w, d, color, y = 0.02) { return box(room, x, z, w, d, 0.02, color, y, false); }
function glow(room, x, z, w, d, h, color, y = 0) { const m = new THREE.Mesh(BOXG, GL(color)); m.scale.set(w, h, d); m.position.set(x, y + h / 2, z); room.g.add(m); return m; }
function sign(room, x, z, text, bg, fg, y = 2.6, scale = 0.12) {
  const s = S.makeSign(text, bg, fg);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w * scale, s.h * scale), new THREE.MeshBasicMaterial({ map: s.t }));
  m.position.set(x, y, z); room.g.add(m); return m;
}
function npc(room, x, z, face, opts = {}) {
  const p = new Ped(opts.outfit || makeOutfit(), OX + x, OZ + z);
  p.interiorNpc = true; p.state = opts.pose || 'idle'; p.stateT = 1e9; p.yaw = p.faceYaw = face; p.vx = p.vz = 0;
  if (opts.pose === 'sit') { p.sitY = opts.sitY || 0; }
  if (opts.tough) { p.tough = true; p.armed = true; p.gunType = 1; }
  p.idleKind = opts.idle || null;
  room.peds.push(p); return p;
}
function spot(room, x, z, label, act) { room.spots.push({ x: OX + x, z: OZ + z, label, act }); }
function plant(room, x, z) { box(room, x, z, 0.6, 0.6, 0.5, '#8d5a3b'); box(room, x, z, 0.9, 0.9, 0.8, '#3f8f3a', 0.5, false); box(room, x, z, 0.5, 0.5, 0.4, '#5fb04f', 1.3, false); }
function chair(room, x, z, c = '#6b4a2a', ry = 0) { box(room, x, z, 0.6, 0.6, 0.45, c, 0, false); box(room, x - Math.sin(ry) * 0.27, z - Math.cos(ry) * 0.27, ry ? 0.12 : 0.6, ry ? 0.6 : 0.12, 0.6, c, 0.45, false); }
function table(room, x, z, w, d, c = '#8a5a3a') { box(room, x, z, w, d, 0.1, c, 0.75, true); box(room, x, z, 0.15, 0.15, 0.75, S.shade(c, 0.6), 0, false); }
function shelf(room, x, z, w, d, vertical) {
  box(room, x, z, w, d, 1.9, '#d9d4c8');
  const cols = ['#e63946', '#ffb703', '#219ebc', '#8ac926', '#ff99c8', '#fb8500', '#ffffff', '#6a4c93'];
  const n = Math.floor((vertical ? d : w) / 0.45);
  for (let lvl = 0; lvl < 3; lvl++) for (let k = 0; k < n; k++) {
    const t = -((vertical ? d : w) / 2) + 0.25 + k * 0.45;
    const c = cols[(R() * cols.length) | 0];
    for (const s of [-1, 1]) box(room, x + (vertical ? s * (w / 2 + 0.04) : t), z + (vertical ? t : s * (d / 2 + 0.04)), vertical ? 0.08 : 0.32, vertical ? 0.32 : 0.08, 0.34, c, 0.3 + lvl * 0.55, false);
  }
}
function fridges(room, x0, z, n) {
  for (let k = 0; k < n; k++) {
    const x = x0 + k * 1.3;
    box(room, x, z, 1.2, 0.8, 2.2, '#c9d6df');
    glow(room, x, z + 0.41, 1.0, 0.02, 1.8, '#9fe3ff', 0.2);
    for (let r = 0; r < 4; r++) box(room, x, z + 0.43, 0.9, 0.02, 0.06, ['#e63946', '#ffb703', '#8ac926', '#219ebc'][(k + r) % 4], 0.4 + r * 0.45, false);
  }
}
function counter(room, x, z, w, d, c = '#7a4f35', top = '#e8e1d0') { box(room, x, z, w, d, 1.05, c); box(room, x, z, w + 0.1, d + 0.1, 0.08, top, 1.05, false); }
function register(room, x, z) { box(room, x, z, 0.5, 0.4, 0.3, '#2b2b33', 1.13, false); glow(room, x, z + 0.1, 0.36, 0.05, 0.14, '#7dff8a', 1.3); }
function rug(room, x, z, w, d, c) { flat(room, x, z, w, d, c, 0.02); flat(room, x, z, w - 0.4, d - 0.4, S.shade(c, 1.25), 0.025); }
function lampGlow(room, x, z, c = '#ffe9b0', s = 5, op = 0.35) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: S.glowTex(), color: c, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.set(x, 0.06, z); room.g.add(m); return m;
}

// ---------- money helpers (main.js fills these in) ----------
export const shop = { pay: () => false, give: () => {}, heal: () => {}, crime: () => {}, toast: () => {}, owns: () => true, giveWeapon: () => {}, armor: () => 0, setArmor: () => {}, outfit: () => {}, buyCar: () => false };
const buy = (cost, label, fn) => () => { if (shop.pay(cost)) { fn(); sfx('star'); } };

// ---------- the rooms ----------
function foodPlace(name) {
  const room = makeRoom(18, 12, { floor: ['tile', '#f1faee', '#e63946'], wall: '#f4d6a0' });
  counter(room, 0, -3.2, 12, 1.0, '#c0392b');
  register(room, 3.5, -3.2);
  for (let k = -5; k <= 5; k += 2) { box(room, k, -2.1, 0.5, 0.5, 0.75, '#2b2b33', 0, false); box(room, k, -2.1, 0.7, 0.7, 0.12, '#e63946', 0.75, false); }
  // kitchen line behind the counter
  box(room, -4, -5.4, 5, 0.9, 1.0, '#9aa5ad'); box(room, -4, -5.4, 5, 0.9, 0.06, '#d0d6da', 1.0, false);
  glow(room, -5.5, -5.4, 0.9, 0.7, 0.05, '#ff7a1a', 1.05); glow(room, -3.8, -5.4, 0.9, 0.7, 0.05, '#ff7a1a', 1.05);
  box(room, 3.5, -5.5, 2.5, 0.8, 2.0, '#c9d6df');
  sign(room, 0, -5.79, name, '#1a1a2e', '#ffde59', 2.9, 0.16);
  // booths
  for (const z of [0.6, 3.2]) for (const sx of [-1, 1]) {
    const x = sx * 6.3;
    table(room, x, z, 1.6, 1.1, '#e9e3d0');
    box(room, x, z - 1.0, 1.8, 0.6, 0.5, '#b5172e', 0, true); box(room, x, z - 1.3, 1.8, 0.2, 1.1, '#b5172e', 0, false);
    box(room, x, z + 1.0, 1.8, 0.6, 0.5, '#b5172e', 0, true); box(room, x, z + 1.3, 1.8, 0.2, 1.1, '#b5172e', 0, false);
    if (R() < 0.7) npc(room, x - 0.3, z - 0.95, 0, { pose: 'sit' });
    if (R() < 0.5) npc(room, x + 0.3, z + 0.95, Math.PI, { pose: 'sit' });
  }
  plant(room, -8.2, 5); plant(room, 8.2, 5);
  npc(room, 1, -4.2, 0); // cook / cashier
  if (R() < 0.6) npc(room, -2, -1.6, Math.PI, { pose: 'idle' });
  spot(room, 1, -2.2, () => 'E  buy a meal  $12', buy(12, 'meal', () => { shop.heal(50); shop.toast('Mmm. +50 health', 1.5); }));
  return room;
}
function store(name) {
  const pharm = name === 'PHARMACY', liquor = name === 'LIQUOR', video = name === 'VIDEO';
  const room = makeRoom(16, 12, { floor: pharm ? ['tile', '#ffffff', '#d7ecf5'] : ['tile', '#e8e4da', '#cfc8b8'], wall: pharm ? '#e0f2f1' : '#d8e2dc' });
  counter(room, 5, 3.2, 4, 1.0, '#4a6670'); register(room, 4.2, 3.2);
  box(room, 6.4, 2.8, 0.8, 0.5, 1.6, '#1d3557', 1.05, false); // cigarette / lotto rack
  for (const x of [-5, -2]) shelf(room, x, 0, 1.0, 6, true);
  shelf(room, 1.5, -1.2, 1.0, 4, true);
  if (liquor) for (let k = 0; k < 14; k++) box(room, -7.5 + k * 0.6, -5.6, 0.2, 0.2, 0.6, ['#7a4f35', '#2a9d8f', '#e9c46a', '#264653'][k % 4], 1.2, false);
  fridges(room, -6, -5.5, video ? 0 : 6);
  if (video) for (let k = 0; k < 10; k++) box(room, -7 + k * 1.4, -5.6, 1.2, 0.5, 2.0, ['#3a0ca3', '#f72585', '#4cc9f0', '#ffd60a'][k % 4]);
  sign(room, 2, -5.79, name, '#003049', '#fcbf49', 2.9, 0.15);
  plant(room, -7.4, 5);
  const clerk = npc(room, 5, 2.3, 0, { tough: R() < 0.3 });
  for (let k = 0; k < 2; k++) if (R() < 0.7) npc(room, -3.5 + k * 3, -1 + R() * 3, R() * 6);
  if (pharm) spot(room, 4, 4.3, () => 'E  buy a medkit  $40', buy(40, 'medkit', () => { shop.heal(999); shop.toast('Fully healed', 1.5); }));
  else spot(room, 4, 4.3, () => (G.weapon > 0 && !room.robbed && !clerk.dead ? 'E  ROB the register' : 'E  buy a snack  $5'), () => {
    if (G.weapon > 0 && !room.robbed && !clerk.dead) {
      room.robbed = true; const amt = 80 + ((R() * 170) | 0);
      shop.give(amt); shop.toast(`Grabbed $${amt} from the till`, 2); sfx('cash'); G.fn.event && G.fn.event('till');
      clerk.state = 'cower'; clerk.stateT = 1e9; clerk.fromX = G.player.x; clerk.fromZ = G.player.z;
      shop.crime(55);
    } else if (shop.pay(5)) { shop.heal(15); shop.toast('+15 health', 1.2); sfx('star'); }
  });
  return room;
}
function gunShop() {
  const room = makeRoom(14, 11, { floor: ['concrete', '#5b5b63', '#4a4a52'], wall: '#7a8a7a' });
  // glass display counter
  counter(room, 0, 1.6, 10, 1.0, '#3b3b44', '#9fd8ef');
  for (let k = -4; k <= 4; k += 1.4) box(room, k, 1.6, 0.9, 0.25, 0.08, '#1a1a1e', 0.95, false);
  // wall racks of guns
  for (let k = -5.5; k <= 5.5; k += 1.1) { box(room, k, -5.3, 0.9, 0.12, 0.2, '#2a2a30', 1.4, false); box(room, k, -5.3, 0.2, 0.12, 0.5, '#5a3a22', 1.0, false); box(room, k, -5.3, 0.9, 0.12, 0.2, '#2a2a30', 2.3, false); }
  box(room, 0, -5.4, 13, 0.2, 2.6, '#5b4a3a', 0.6, false);
  sign(room, 0, -5.79, 'GUNS & AMMO', '#2b2d42', '#ff2e63', 3.1, 0.15);
  // ammo crates
  for (let k = 0; k < 4; k++) box(room, -6 + k * 0.9, 4.0, 0.8, 0.6, 0.5, '#4f5d2f');
  npc(room, 0, 0.6, 0, { tough: true });
  // each weapon: buy it once, then the same spot sells its ammo
  const GUNS = [[1, 'Pistol', 150, 24, 30], [2, 'SMG', 450, 60, 60], [3, 'Shotgun', 650, 12, 50], [4, 'Rifle', 1400, 50, 90], [5, 'Grenade', 120, 2, 110]];
  GUNS.forEach(([w, nm, price, rounds, ammoCost], i) => {
    const x = -5.4 + i * 2.1;
    spot(room, x, 2.7, () => (shop.owns(w) ? `E  ${nm} ammo x${rounds}  $${ammoCost}` : `E  buy ${nm}  $${price}`), () => {
      if (shop.owns(w)) { if (shop.pay(ammoCost)) { G.ammo[w] += rounds; shop.toast(`+${rounds} ${nm} rounds`, 1.2); sfx('buy'); } }
      else if (shop.pay(price)) { shop.giveWeapon(w); shop.toast(`${nm} bought. Press ${w + 1} to equip`, 2); sfx('buy'); }
    });
  });
  spot(room, 5.4, 2.7, () => (shop.armor() >= 100 ? 'Body armor: already full' : `E  body armor  $${Math.ceil((100 - shop.armor()) * 2)}`), () => {
    const cost = Math.ceil((100 - shop.armor()) * 2); if (cost <= 0) return;
    if (shop.pay(cost)) { shop.setArmor(100); shop.toast('Armor on', 1.2); sfx('buy'); }
  });
  // vests on a rack
  for (let k = 0; k < 3; k++) box(room, 6 + k * 0.1, -2 + k * 0.9, 0.2, 0.7, 1.0, '#2f3e46', 0.9, false);
  return room;
}
function barRoom(name) {
  const club = name === 'CLUB' || name === 'KARAOKE';
  const room = makeRoom(20, 14, { floor: ['wood', '#5a3a28', '#4a2e20'], wall: '#3a2440' });
  counter(room, -5, -4.2, 9, 1.1, '#4a2e20', '#8a5a3a');
  for (let k = 0; k < 16; k++) box(room, -9.2 + k * 0.55, -6.6, 0.22, 0.22, 0.6, ['#2a9d8f', '#e9c46a', '#e76f51', '#a8dadc'][k % 4], 1.3, false);
  box(room, -5, -6.7, 9.5, 0.3, 0.08, '#6b4a2a', 1.28, false); box(room, -5, -6.7, 9.5, 0.3, 0.08, '#6b4a2a', 1.95, false);
  for (let k = -8.5; k <= -1.5; k += 1.4) { box(room, k, -3.1, 0.5, 0.5, 0.8, '#2b2b33', 0, false); }
  // dance floor with lights that cycle
  const tiles = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { const t = glow(room, 2.5 + i * 1.3, -2.8 + j * 1.3, 1.25, 1.25, 0.03, '#ff00aa'); t.material = new THREE.MeshBasicMaterial({ color: '#ff00aa' }); tiles.push(t); }
  room.anim.push((t) => tiles.forEach((m, k) => m.material.color.setHSL(((k * 0.13 + t * 0.4) % 1), 0.9, 0.35 + 0.2 * Math.sin(t * 6 + k))));
  box(room, 5, -6.3, 4, 1.2, 0.9, '#1a1a2e'); glow(room, 5, -5.69, 3.6, 0.02, 0.3, '#08d9d6', 0.5); // DJ / stage
  sign(room, 5, -6.79, club ? name : 'BAR', '#5a189a', '#ffd6ff', 3.0, 0.16);
  for (const [x, z] of [[-6, 2.5], [-2.5, 3.5], [8, 3.5]]) { table(room, x, z, 1.2, 1.2, '#4a2e20'); chair(room, x - 1, z, '#2b2b33', Math.PI / 2); chair(room, x + 1, z, '#2b2b33', -Math.PI / 2); if (R() < 0.6) npc(room, x - 1, z, Math.PI / 2, { pose: 'sit' }); }
  npc(room, -5, -5.3, 0); // bartender
  for (let k = 0; k < 2 + ((R() * 4) | 0); k++) npc(room, 3 + R() * 5, -2.4 + R() * 3.5, R() * 6, { idle: 'dance' });
  for (let k = 0; k < 2; k++) npc(room, -7 + k * 2.8, -3.1, Math.PI, { pose: 'idle' });
  lampGlow(room, 5, -1, '#ff3fd0', 9, 0.25); lampGlow(room, -5, -3.5, '#ffb347', 7, 0.3);
  spot(room, -4, -2.9, () => 'E  buy a drink  $6', buy(6, '', () => { shop.heal(10); G.drunk = 12; shop.toast('Cheers. Things look a bit wobbly…', 1.6); }));
  return room;
}
// clothes: racks, a changing booth and a mirror
const STYLES = [
  ['Beach bum', 40], ['Street', 60], ['Sharp suit', 220], ['Track suit', 80], ['Biker', 120], ['Tourist', 35],
];
function clothesRoom(name) {
  const room = makeRoom(16, 12, { floor: ['wood', '#c8a77a', '#b8976a'], wall: name === 'SURF' ? '#a8dadc' : '#f1dcd1' });
  sign(room, 0, -5.79, name, '#2b2d42', name === 'SURF' ? '#ffd23f' : '#ff8fab', 2.9, 0.15);
  const cols = ['#e63946', '#457b9d', '#2a9d8f', '#e9c46a', '#f4a261', '#8d99ae', '#ffafcc', '#1d3557'];
  for (let r = 0; r < 3; r++) {
    const z = -3 + r * 2.4;
    box(room, -4, z, 4.5, 0.1, 0.08, '#c0c0c8', 1.6, false);
    for (let k = 0; k < 9; k++) box(room, -6 + k * 0.5, z, 0.12, 0.6, 0.9, cols[(k + r * 3) % cols.length], 0.7, false);
    box(room, -6.2, z, 0.08, 0.08, 1.6, '#c0c0c8'); box(room, -1.8, z, 0.08, 0.08, 1.6, '#c0c0c8');
  }
  counter(room, 4.5, -3.8, 4, 0.9, '#6d4c41');
  npc(room, 4.5, -4.8, 0);
  // changing booth + mirror
  box(room, 5.8, 1.8, 0.1, 2.4, 2.4, '#7b2cbf'); box(room, 3.8, 1.8, 0.1, 2.4, 2.4, '#7b2cbf');
  glow(room, 4.8, 3.1, 1.4, 0.05, 2.0, '#cfefff', 0.2);
  STYLES.forEach(([nm, price], i) => {
    const x = -5.5 + (i % 3) * 2.6, z = -1.8 + Math.floor(i / 3) * 2.4;
    spot(room, x, z + 0.9, () => `E  ${nm} outfit  $${price}`, () => { if (shop.pay(price)) { shop.outfit(i); shop.toast(`Looking good. (${nm})`, 1.6); sfx('buy'); } });
  });
  return room;
}
function serviceRoom(name) {
  // laundry, nails, tattoo, gym, arcade, surf, auto: a themed room you can look around
  const room = makeRoom(15, 11, { floor: ['tile', '#efe9dd', '#d8d0c0'], wall: '#cbd5e1' });
  sign(room, 0, -5.29, name, '#2b2d42', '#7dff8a', 2.9, 0.15);
  if (name === 'LAUNDRY') { for (let k = 0; k < 8; k++) { box(room, -6 + k * 1.6, -4.4, 1.3, 1.1, 1.2, '#f4f4f4'); glow(room, -6 + k * 1.6, -3.84, 0.7, 0.02, 0.7, '#8fd3ff', 0.25); } for (let k = 0; k < 4; k++) chair(room, -4 + k * 1.2, 2.5, '#e9c46a'); }
  else if (name === 'ARCADE') { const scr = []; for (let k = 0; k < 7; k++) { box(room, -6 + k * 2, -4.3, 1.2, 1.0, 2.0, ['#3a0ca3', '#f72585', '#4361ee'][k % 3]); scr.push(glow(room, -6 + k * 2, -3.79, 0.9, 0.02, 0.6, '#7dff8a', 1.1)); } room.anim.push((t) => scr.forEach((m, k) => (m.visible = Math.sin(t * 5 + k * 1.7) > -0.6))); for (let k = 0; k < 3; k++) npc(room, -5 + k * 4, -3.3, Math.PI); }
  else if (name === 'GYM') { for (let k = 0; k < 4; k++) { box(room, -5 + k * 2.6, -3.8, 0.9, 2.0, 0.6, '#2b2b33'); box(room, -5 + k * 2.6, -4.6, 0.9, 0.4, 1.3, '#2b2b33'); } for (let k = 0; k < 3; k++) { box(room, -4 + k * 3.5, 1.5, 1.8, 0.5, 0.45, '#e63946'); box(room, -4 + k * 3.5, 1.5, 2.4, 0.08, 0.08, '#9aa5ad', 1.1, false); } npc(room, -1, 0.4, 0); npc(room, 3, -3, Math.PI); }
  else if (name === 'AUTO') {
    box(room, -3, -2, 3.2, 5, 0.25, '#e9c46a'); box(room, -3, -2, 2.4, 4.4, 1.2, '#457b9d', 1.4); for (let k = 0; k < 5; k++) box(room, 4, -4.5 + k * 0.8, 0.8, 0.8, 0.8, '#1b1b1f'); box(room, 6, 0, 1.2, 2.2, 1.6, '#c1121f'); npc(room, -0.6, -1, -Math.PI / 2);
    // the sales desk: cars delivered to the kerb outside, kept in your garage at home
    counter(room, 3, 2.6, 4, 0.8, '#3d405b');
    const LOT = [['compact', 'Compact', 900], ['pickup', 'Pickup', 1400], ['sedan', 'Sedan', 1600], ['sports', 'Sports car', 4200]];
    LOT.forEach(([type, nm, price], i) => spot(room, -5 + i * 3, 3.9, () => `E  buy ${nm}  $${price}`, () => { if (shop.buyCar(type, price)) { shop.toast(`${nm} delivered outside. It's yours now`, 2.4); sfx('buy'); } }));
    const models = [['beater', 500], ['wagon', 1800], ['hatch', 3100], ['muscle', 4700], ['ev', 6800], ['supercar', 17500]];
    models.forEach(([type, price], i) => {
      const { name: label } = TYPES[type];
      const x = i < 3 ? -6.15 : 5.05, z = -3.25 + (i % 3) * 2.0;
      flat(room, x, z, 0.68, 0.68, '#dbbe76', 0.025);
      spot(room, x, z, () => `E  buy ${label}  $${price}`, () => {
        if (shop.buyCar(type, price)) { shop.toast(`${label} delivered outside. It's yours now`, 2.4); sfx('buy'); }
      });
    });
  }
  else { for (let k = 0; k < 3; k++) { chair(room, -4 + k * 4, -2.5, '#2b2b33'); box(room, -4 + k * 4, -4.4, 1.4, 0.6, 1.0, '#e9e3d0'); box(room, -4 + k * 4, -4.75, 1.2, 0.1, 1.0, '#9fd8ef', 1.2, false); if (R() < 0.7) npc(room, -4 + k * 4, -2.5, Math.PI, { pose: 'sit' }); } counter(room, 4.5, 2.5, 3, 1.0, '#6c757d'); npc(room, 4.5, 1.6, 0); for (let k = 0; k < 3; k++) chair(room, -5 + k * 1.1, 3.5, '#a8dadc', Math.PI); }
  plant(room, 6.6, 4.4);
  return room;
}
function house(safe) {
  const room = makeRoom(18, 14, { floor: ['wood', '#c49a6c', '#b38a5c'], wall: '#efe6d8' });
  // interior partitions: bedroom + bath at the back, living room and kitchen at the front
  const wc = '#e6dccb';
  box(room, -6, -1.5, 6, 0.25, 3.0, wc); box(room, 1.8, -1.5, 3.6, 0.25, 3.0, wc); box(room, 8, -1.5, 2, 0.25, 3.0, wc);
  box(room, 1, -4.25, 0.25, 5.5, 3.0, wc);
  // bedroom (back left)
  rug(room, -4, -4.2, 4, 3, '#6a4c93');
  box(room, -5.5, -5.2, 2.6, 2.0, 0.55, '#f1faee'); box(room, -5.5, -6.1, 2.6, 0.3, 1.0, '#7a4f35'); box(room, -5.5, -5.9, 2.2, 0.5, 0.12, '#ffffff', 0.55, false); box(room, -5.5, -4.6, 2.6, 1.0, 0.1, safe ? '#e63946' : '#457b9d', 0.56, false);
  box(room, -1, -6.4, 1.8, 0.6, 2.0, '#8a5a3a'); box(room, -8.2, -3, 0.6, 0.6, 0.6, '#8a5a3a');
  // bathroom (back right)
  flat(room, 4.5, -4.3, 6.4, 5, '#cfe8f0', 0.03);
  box(room, 6.8, -5.8, 1.8, 1.0, 0.6, '#ffffff'); box(room, 3, -6.3, 0.6, 0.5, 0.5, '#ffffff'); box(room, 3, -6.55, 0.6, 0.2, 0.9, '#ffffff'); box(room, 4.6, -6.5, 1.0, 0.5, 0.8, '#ffffff');
  // living room
  rug(room, -4, 2.8, 5, 3.4, '#bc4749');
  box(room, -4, 4.6, 4, 1, 0.5, '#2a9d8f'); box(room, -4, 5.0, 4, 0.3, 1.0, '#2a9d8f');
  table(room, -4, 2.8, 2, 1, '#6b4a2a');
  box(room, -4, -0.9, 2.6, 0.5, 0.6, '#3a3a44'); const tv = glow(room, -4, -1.0, 2.0, 0.08, 1.0, '#7fc8ff', 0.7);
  room.anim.push((t) => tv.material.color.setHSL(0.55 + 0.08 * Math.sin(t * 3), 0.7, 0.55 + 0.15 * Math.sin(t * 11)));
  // kitchen
  box(room, 5, -0.6, 7, 0.8, 1.0, '#e9e3d0'); box(room, 5, -0.6, 7, 0.85, 0.06, '#5a5a66', 1.0, false);
  box(room, 8.4, 1.0, 0.8, 0.9, 2.0, '#d0d6da');
  table(room, 4.5, 3, 2, 1.3, '#c49a6c'); chair(room, 3.2, 3, '#7a4f35', Math.PI / 2); chair(room, 5.8, 3, '#7a4f35', -Math.PI / 2);
  plant(room, 8.2, 6); plant(room, -8.2, 0.5);
  lampGlow(room, -4, 2.8, '#ffe0a0', 6, 0.25);
  if (safe) {
    sign(room, -5.5, -6.79, 'HOME', '#2a9d8f', '#ffffff', 2.7, 0.14);
    spot(room, -5.5, -3.6, () => 'E  sleep (heal, morning, lose the heat)', () => { shop.sleep(); });
  } else {
    npc(room, -3.6, 4.5, Math.PI, { pose: 'sit' });
    if (R() < 0.5) npc(room, 5, 1.2, Math.PI);
  }
  return room;
}
function motelRoom() {
  const room = makeRoom(10, 11, { floor: ['carpet', '#7a5c61', '#6a4c51'], wall: '#f6c7a5' });
  box(room, -1.5, -3.5, 3, 2.4, 0.55, '#f1faee'); box(room, -1.5, -4.8, 3, 0.3, 1.1, '#8a5a3a'); box(room, -1.5, -2.9, 3, 1.2, 0.1, '#e76f51', 0.56, false);
  box(room, 2.2, -4.8, 1.2, 0.6, 0.7, '#8a5a3a'); glow(room, 2.2, -4.8, 0.35, 0.35, 0.35, '#ffe9b0', 0.7);
  box(room, 3.7, -0.5, 0.6, 2.2, 0.8, '#3a3a44'); glow(room, 3.6, -0.5, 0.08, 1.6, 0.8, '#7fc8ff', 0.85);
  box(room, -3, 1.5, 0.25, 3.4, 3.0, '#e6dccb'); flat(room, -4, 1.5, 1.8, 3.4, '#cfe8f0', 0.03); box(room, -4.2, 0.6, 0.6, 0.5, 0.5, '#ffffff');
  chair(room, 2, 2, '#e9c46a');
  spot(room, -1.5, -1.6, () => 'E  rest  $20 (full health)', buy(20, '', () => { shop.heal(999); G.tod = (G.tod + 6) % 24; shop.toast('Rested. +6 hours', 1.6); }));
  return room;
}
function trailer() {
  const room = makeRoom(12, 6, { floor: ['carpet', '#9c8b6e', '#8c7b5e'], wall: '#e9dcc0' });
  box(room, -4.5, -1.6, 2.5, 2.2, 0.5, '#d8d0c0'); box(room, 0.5, -2.5, 4, 0.7, 1.0, '#a8b0a0'); box(room, 4, -2.2, 1.8, 0.8, 0.5, '#6a994e'); box(room, 4, -2.55, 1.8, 0.2, 1.0, '#6a994e');
  table(room, 1, 0.6, 1.4, 0.9); box(room, 4, 1.4, 0.6, 0.6, 0.6, '#3a3a44'); glow(room, 4, 1.09, 0.5, 0.02, 0.35, '#7fc8ff', 0.7);
  for (let k = 0; k < 5; k++) box(room, -5 + R() * 9, -0.5 + R() * 2, 0.3, 0.3, 0.3, ['#c1121f', '#ffb703', '#8d99ae'][k % 3], 0, false);
  npc(room, 4, -1.9, 0, { pose: 'sit', tough: R() < 0.4 });
  return room;
}
function warehouse() {
  const room = makeRoom(28, 18, { floor: ['concrete', '#8d8a85', '#7d7a75'], wall: '#a3a39a' });
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) {
    const x = -10 + k * 5.5, z = -6 + r * 4.5;
    if (R() < 0.2) continue;
    box(room, x, z, 3.6, 1.6, 0.15, '#a07a52'); const n = 1 + ((R() * 3) | 0);
    for (let s = 0; s < n; s++) box(room, x + (R() - 0.5) * 0.6, z, 1.4, 1.3, 1.1, ['#b08968', '#7f5539', '#4f5d2f'][(R() * 3) | 0], 0.15 + s * 1.1, s === 0);
  }
  for (let k = 0; k < 4; k++) { box(room, 11.5, -6 + k * 3, 1.5, 2.6, 3.2, '#3d5a80'); }
  // forklift
  box(room, 7, 5, 1.6, 2.6, 1.2, '#ffb703'); box(room, 7, 3.4, 1.4, 0.15, 1.8, '#2b2b33', 0.1, false); box(room, 7, 5.6, 1.2, 1.0, 1.0, '#2b2b33', 1.2, false);
  const crate = box(room, -11, 6.5, 1.2, 1.2, 1.0, '#4f5d2f');
  glow(room, -11, 7.11, 0.6, 0.02, 0.3, '#ffe066', 0.3);
  if (R() < 0.5) npc(room, 2, 2, R() * 6, { tough: true });
  spot(room, -11, 5.4, () => (room.looted ? null : 'E  open the crate'), () => { if (room.looted) return; room.looted = true; crate.material = M('#6b6b5a'); const k = 1 + ((R() * 3) | 0); G.ammo[k] += [0, 24, 60, 10][k]; shop.give(40); shop.toast('Found ammo and $40', 1.6); sfx('star'); });
  return room;
}
function policeRoom() {
  const room = makeRoom(26, 16, { floor: ['tile', '#d8dde6', '#c4cad6'], wall: '#9fb3d1' });
  counter(room, 0, 2.6, 8, 1.1, '#24457e'); glow(room, 0, 3.17, 7.6, 0.02, 0.2, '#ffd23f', 0.5);
  sign(room, 0, -7.79, 'SUNFALL KEY POLICE', '#24457e', '#ffffff', 3.0, 0.14);
  for (let k = 0; k < 6; k++) chair(room, -10 + k * 1.1, 6, '#3a3a44', Math.PI);
  for (let k = 0; k < 3; k++) { const x = -8 + k * 5; box(room, x, -2, 2.4, 1.2, 0.8, '#6b4a2a'); box(room, x, -2.3, 0.8, 0.1, 0.5, '#2b2b33', 0.8, false); glow(room, x, -2.24, 0.7, 0.02, 0.4, '#7fc8ff', 0.85); chair(room, x, -1.1, '#2b2b33', Math.PI); }
  // cells
  for (let k = 0; k < 3; k++) {
    const x = 4.5 + k * 3.2;
    box(room, x + 1.6, -5.5, 0.2, 4.4, 3.0, '#6c757d');
    for (let b = 0; b < 8; b++) box(room, x - 1.4 + b * 0.4, -3.3, 0.08, 0.08, 2.6, '#3a3a44', 0, false);
    room.aabbs.push(addAABB(OX + x - 1.6, OX + x + 1.6, OZ - 3.4, OZ - 3.2, 2.6));
    box(room, x, -6.8, 2.2, 0.9, 0.45, '#8d99ae');
    if (R() < 0.6) npc(room, x, -6.6, 0, { pose: 'sit' });
  }
  const calm = !G.fn.wantedStars || G.fn.wantedStars() === 0;
  if (calm) {
    npc(room, 0, 1.6, 0, { outfit: copOutfit() });
    npc(room, -8, -1.1, Math.PI, { outfit: copOutfit(), pose: 'sit' });
    npc(room, 2, -1.1, Math.PI, { outfit: copOutfit(), pose: 'sit' });
  } else room.hot = true;
  return room;
}
function clinic() {
  const room = makeRoom(24, 16, { floor: ['tile', '#ffffff', '#e3eef5'], wall: '#e0f2f1' });
  counter(room, -6, 2.2, 6, 1.0, '#ffffff', '#9fd8ef'); sign(room, 0, -7.79, 'CLINIC', '#ffffff', '#1d6fd1', 3.0, 0.2);
  for (let k = 0; k < 7; k++) chair(room, -10 + k * 1.1, 5.8, '#4ea8de', Math.PI);
  for (let k = 0; k < 4; k++) {
    const x = 2 + k * 2.8;
    box(room, x, -5.5, 1.2, 2.4, 0.7, '#f4f4f4'); box(room, x, -6.4, 1.2, 0.5, 0.14, '#ffffff', 0.7, false);
    box(room, x + 1.35, -5.3, 0.08, 3.0, 2.4, '#a8dadc', 0, false);
    box(room, x - 0.8, -6.5, 0.3, 0.3, 1.6, '#9aa5ad', 0, false); glow(room, x - 0.8, -6.5, 0.4, 0.2, 0.3, '#7dff8a', 1.6);
    if (R() < 0.6) npc(room, x, -5.6, 0, { pose: 'sit' });
  }
  plant(room, -11, -7); plant(room, 11, 6.5);
  const nurse = npc(room, -6, 1.3, 0);
  for (let k = 0; k < 3; k++) if (R() < 0.7) npc(room, -9 + k * 2.2, 5.8, Math.PI, { pose: 'sit' });
  spot(room, -6, 3.3, () => (nurse.dead ? null : 'E  get treated  $50'), buy(50, '', () => { shop.heal(999); shop.toast('Patched up', 1.4); }));
  return room;
}
function bank() {
  const room = makeRoom(24, 16, { floor: ['marble', '#efe8dc', '#d8cfbf'], wall: '#c9b79c' });
  // teller line behind glass
  counter(room, -2, -2.4, 14, 1.0, '#6b4a2a', '#efe8dc');
  for (let k = -8; k <= 4; k += 3) box(room, k, -2.4, 0.08, 0.9, 1.4, '#9fd8ef', 1.05, false);
  sign(room, -2, -7.79, 'FIRST SUNFALL BANK', '#003049', '#fcbf49', 3.0, 0.15);
  // the vault door
  box(room, 8.5, -7.6, 4, 0.6, 3.4, '#5a5a66'); const vd = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.3, 16), M('#9aa5ad')); vd.rotation.x = Math.PI / 2; vd.position.set(8.5, 1.7, -7.2); room.g.add(vd);
  for (let k = 0; k < 4; k++) box(room, 8.5 + Math.cos(k * 1.57) * 0.6, -7.0, 0.15, 0.15, 0.15, '#e9c46a', 1.6 + Math.sin(k * 1.57) * 0.6, false);
  // velvet rope queue
  for (let k = 0; k < 5; k++) box(room, -6 + k * 2, 2, 0.2, 0.2, 1.0, '#e9c46a', 0, false);
  box(room, -2, 2, 8, 0.08, 0.08, '#9b2226', 0.85, false);
  for (let k = 0; k < 4; k++) npc(room, -7 + k * 3, -3.4, 0);
  const guard = npc(room, 6, 4, Math.PI, { outfit: copOutfit(), tough: true });
  for (let k = 0; k < 3; k++) if (R() < 0.7) npc(room, -6 + k * 3, 1.2, Math.PI);
  plant(room, -11, 7); plant(room, 11, 7); plant(room, -11, -7);
  spot(room, 8.5, -5.8, () => (room.robbed ? 'The vault is empty' : G.weapon > 0 ? 'E  CRACK THE VAULT' : 'You need a gun out for this'), () => {
    if (room.robbed || G.weapon === 0) return;
    room.robbed = true; shop.give(1500); shop.toast('$1500 from the vault! Get out!', 2.5);
    sfx('boom'); shop.crime(320); G.fn.event && G.fn.event('vault'); void guard;
  });
  return room;
}
function casino() {
  const room = makeRoom(26, 18, { floor: ['carpet', '#7b1e3a', '#5c1229'], wall: '#2a1a3a' });
  sign(room, 0, -8.79, 'LUCKY KEY CASINO', '#5a189a', '#fee440', 3.2, 0.17);
  const lights = [];
  for (let r = 0; r < 2; r++) for (let k = 0; k < 8; k++) {
    const x = -10 + k * 1.6, z = -6.8 + r * 2.4;
    box(room, x, z, 1.1, 0.9, 1.6, '#c9a227'); lights.push(glow(room, x, z + (r ? -0.46 : 0.46), 0.8, 0.02, 0.5, '#ff3fd0', 0.9));
    if (R() < 0.5) npc(room, x, z + (r ? -1.0 : 1.0), r ? 0 : Math.PI, { pose: 'sit' });
  }
  room.anim.push((t) => lights.forEach((m, k) => m.material.color.setHSL((t * 0.7 + k * 0.17) % 1, 1, 0.5)));
  for (const [x, z] of [[5, -4], [9.5, -4], [5, 2], [9.5, 2]]) {
    box(room, x, z, 3, 1.8, 0.85, '#1d6b3a'); box(room, x, z, 3.2, 2.0, 0.08, '#6b4a2a', 0.85, false);
    npc(room, x, z - 1.3, 0); for (const s of [-1, 1]) if (R() < 0.6) npc(room, x + s * 1.0, z + 1.3, Math.PI, { pose: 'sit' });
  }
  box(room, -6, 5, 6, 1, 1.05, '#4a2e20'); npc(room, -6, 4, 0);
  lampGlow(room, -4, -5, '#ff3fd0', 12, 0.2); lampGlow(room, 7, -1, '#ffe066', 12, 0.2);
  spot(room, -7, -4.9, () => 'E  play the slots  $10', () => {
    if (!shop.pay(10)) return;
    const r = R();
    if (r < 0.04) { shop.give(250); shop.toast('JACKPOT! +$250', 2); sfx('star'); }
    else if (r < 0.3) { shop.give(25); shop.toast('Small win: +$25', 1.2); sfx('star'); }
    else shop.toast('Nothing. Again?', 0.9);
  });
  return room;
}
function lobby(name) {
  const hotel = name === 'HOTEL' || name === 'CONDOS';
  const room = makeRoom(22, 14, { floor: ['marble', hotel ? '#e9dcc9' : '#dfe3e8', hotel ? '#d3c2a8' : '#c8ced6'], wall: hotel ? '#b08968' : '#8d99ae' });
  counter(room, 0, -3.5, 8, 1.1, hotel ? '#6b4a2a' : '#2b2d42', '#efe8dc');
  sign(room, 0, -6.79, name, '#2b2d42', '#ffd6a5', 3.0, 0.17);
  for (const x of [-8, 8]) { box(room, x, -6.6, 2.2, 0.3, 2.8, '#9aa5ad'); box(room, x, -6.5, 0.04, 0.3, 2.6, '#5a5a66', 0, false); glow(room, x + 1.3, -6.4, 0.2, 0.05, 0.2, '#ffd23f', 1.4); }
  rug(room, 0, 2.5, 8, 4, hotel ? '#9b2226' : '#264653');
  for (const sx of [-1, 1]) { box(room, sx * 3, 2.5, 1, 3, 0.5, '#e9c46a'); box(room, sx * 3.4, 2.5, 0.3, 3, 1.0, '#e9c46a'); }
  table(room, 0, 2.5, 1.6, 1.6, '#6b4a2a');
  plant(room, -10, 5.5); plant(room, 10, 5.5); plant(room, -10, -5.5); plant(room, 10, -5.5);
  npc(room, 0, -4.4, 0);
  for (let k = 0; k < 3; k++) if (R() < 0.7) npc(room, -6 + R() * 12, -1 + R() * 5, R() * 6, { idle: R() < 0.4 ? 'phone' : null });
  return room;
}

// ---------- enter / leave ----------
export function buildInterior(poi) {
  const it = poi.it, name = it.name;
  let seed = Math.floor(poi.x * 13.7 + poi.z * 7.3) | 0;
  R = () => { seed = (seed * 1664525 + 1013904223) | 0; return ((seed >>> 8) & 0xffff) / 65536; };
  let room;
  if (it.type === 'house') room = house(!!it.safe);
  else if (it.type === 'motel') room = motelRoom();
  else if (it.type === 'trailer') room = trailer();
  else if (it.type === 'warehouse') room = warehouse();
  else if (it.type === 'police') room = policeRoom();
  else if (it.type === 'clinic') room = clinic();
  else if (it.type === 'tower') room = name === 'BANK' ? bank() : name === 'CASINO' ? casino() : name === 'CLUB' ? barRoom('CLUB') : lobby(name);
  else if (FOOD.includes(name)) room = foodPlace(name);
  else if (name === 'BOUTIQUE' || name === 'SURF') room = clothesRoom(name);
  else if (STORE.includes(name)) room = store(name);
  else if (name === 'GUNS') room = gunShop();
  else if (name === 'BAR' || name === 'KARAOKE') room = barRoom(name);
  else room = serviceRoom(name);
  R = Math.random;
  room.poi = poi; room.name = name;
  room.door = { x: poi.x + Math.sin(poi.face) * 0.6, z: poi.z + Math.cos(poi.face) * 0.6 };
  room.entryW = { x: OX + room.entry.x, z: OZ + room.entry.z };
  room.exitW = { x: OX + room.exit.x, z: OZ + room.exit.z };
  return room;
}
export function destroyInterior(room) {
  for (const b of room.aabbs) removeAABB(b);
  for (const p of room.peds) if (G.peds.includes(p)) p.remove();
  for (const p of [...G.peds]) if (!p.isPlayer && Math.abs(p.x - OX) < 100 && Math.abs(p.z - OZ) < 100) p.remove();
  scene.remove(room.g);
  room.g.traverse((o) => { if (o.geometry && o.geometry !== BOXG) o.geometry.dispose(); });
}
export function animateInterior(room, t) { for (const f of room.anim) f(t); }
