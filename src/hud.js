// HUD: stars, clock, health, minimap, weapon wheel, messages.
import { G, anchorPos, THREE, camera, view } from './engine.js';
import { gunSpread } from './ballistics.js';
import { trajectory, BLAST_RADIUS } from './grenade.js';
import { W } from './world.js';
import { wanted } from './police.js';
import { WEAPONS, ROLL_COOLDOWN } from './handling.js';
import { engineState } from './audio.js';

const $ = (id) => document.getElementById(id);
const circuitPanel = $('circuit');
const el = { armor: $('armor'), armorbar: $('armorbar'), cashdelta: $('cashdelta'), savetag: $('savetag'), stars: $('stars'), clock: $('clock'), hp: $('hp'), carhpbar: $('carhpbar'), carhp: $('carhp'), weapon: $('weapon'), cash: $('cash'), district: $('district'), speed: $('speed'), toast: $('toast'), objective: $('objective'), dialog: $('dialog'), banner: $('banner'), radio: $('radio'), rpm: $('rpm'), center: $('center'), prompt: $('prompt'), arrestbar: $('arrestbar'), arrest: $('arrest'), wheel: $('wheel') };
const last = {};
function set(k, prop, v) { if (last[k + prop] !== v) { last[k + prop] = v; if (prop === 'html') el[k].innerHTML = v; else el[k].style[prop] = v; } }

let toastT = 0, deltaT = 0, deltaSum = 0, saveT = 0;
// '+$200' / '-$50' under the cash counter; quick repeats add up
export function cashDelta(n) {
  if (deltaT <= 0) deltaSum = 0;
  deltaSum += n; deltaT = 2;
  el.cashdelta.textContent = (deltaSum >= 0 ? '+$' : '-$') + Math.abs(deltaSum);
  el.cashdelta.className = deltaSum >= 0 ? 'up' : 'down'; el.cashdelta.style.opacity = 1;
}
export function savedFlash() { el.savetag.style.opacity = 1; saveT = 1.6; }
// weapon icon, drawn in chunky pixels
const wi = $('wicon').getContext('2d');
let lastIcon = -1;
function drawIcon(w) {
  if (w === lastIcon) return; lastIcon = w;
  const c = wi; c.clearRect(0, 0, 48, 24);
  const R = (x, y, ww, hh, col) => { c.fillStyle = col; c.fillRect(x, y, ww, hh); };
  const K = '#120c1c', M = '#9aa3ad', D = '#4a4f57', Wd = '#8a5a34';
  if (w === 0) { // fist
    R(16, 6, 16, 12, K); R(17, 7, 14, 10, '#e0a878'); for (let k = 0; k < 4; k++) R(18 + k * 3, 7, 1, 5, '#b77d52'); R(14, 12, 4, 6, K); R(15, 13, 3, 4, '#e0a878');
  } else if (w === 1) { // pistol
    R(12, 6, 24, 7, K); R(13, 7, 22, 5, M); R(13, 7, 22, 1, '#d0d7de'); R(14, 12, 8, 9, K); R(15, 12, 6, 8, D); R(22, 12, 4, 4, K);
  } else if (w === 2) { // smg
    R(6, 7, 34, 7, K); R(7, 8, 32, 5, D); R(7, 8, 32, 1, M); R(39, 9, 4, 3, K); R(18, 13, 5, 9, K); R(19, 13, 3, 8, '#2a2d33'); R(10, 13, 6, 5, K); R(2, 8, 5, 4, K);
  } else if (w === 4) { // rifle
    R(2, 8, 44, 5, K); R(3, 9, 42, 3, D); R(3, 9, 42, 1, M); R(12, 5, 12, 4, K); R(13, 6, 10, 2, M); R(20, 12, 6, 9, K); R(21, 12, 4, 8, '#2a2d33'); R(0, 9, 10, 7, K); R(1, 10, 8, 5, Wd);
  } else if (w === 5) { // grenade
    R(17, 7, 14, 14, K); R(18, 8, 12, 12, '#4f6b35'); R(18, 8, 4, 12, '#6d8f4a'); R(21, 3, 7, 5, K); R(22, 4, 5, 3, M); R(27, 4, 5, 8, K); R(28, 5, 3, 6, M);
  } else { // shotgun
    R(4, 8, 40, 5, K); R(5, 9, 38, 3, M); R(5, 9, 38, 1, '#d0d7de'); R(22, 12, 12, 4, K); R(23, 12, 10, 3, Wd); R(2, 10, 10, 8, K); R(3, 11, 8, 6, Wd);
  }
}
let pauseOn = false;
export function showPause(on, statsHtml, note) {
  pauseOn = on; $('pause').style.display = on ? 'flex' : 'none';
  if (on) { $('statspanel').innerHTML = statsHtml; $('pausenote').textContent = note || ''; }
}
export function isPaused() { return pauseOn; }
export function toast(msg, t = 2.5) { el.toast.textContent = msg; el.toast.style.opacity = 1; toastT = t; }
// what you're meant to be doing, top left
let objT = '', progT = '', clockV = null;
const drawObj = () => set('objective', 'html', objT ? `<b>${objT}</b>${progT ? `<i>${progT}</i>` : ''}` : '');
export function objective(title, text) { objT = title ? `${title}<span>${text}</span>` : ''; if (!title) { progT = ''; } drawObj(); }
export function progress(text, clock) { progT = text ? text + (clock !== undefined ? `<em class="${clock < 8 ? 'low' : ''}">${Math.floor(Math.max(0, clock) / 60)}:${String(Math.floor(Math.max(0, clock) % 60)).padStart(2, '0')}</em>` : '') : ''; drawObj(); }
export function dialog(who, line, col) { el.dialog.style.opacity = who ? 1 : 0; if (who) { el.dialog.innerHTML = '<b></b><span></span>'; el.dialog.firstChild.textContent = who; el.dialog.firstChild.style.color = col; el.dialog.lastChild.textContent = line; } }
let bannerT = 0;
export function banner(t, sub, time = 2) { el.banner.innerHTML = '<b></b><span></span>'; el.banner.firstChild.textContent = t; el.banner.lastChild.textContent = sub || ''; el.banner.classList.remove('in'); void el.banner.offsetWidth; el.banner.classList.add('in'); el.banner.style.opacity = 1; bannerT = time; }
let radioT = 0;
export function radio(st) { el.radio.innerHTML = `<b>${st.name}</b>${st.sub ? `<span>${st.sub}</span>` : ''}`; el.radio.style.opacity = 1; radioT = 2.6; }
let districtT = 0;
export function district(name) { el.district.textContent = name; el.district.style.opacity = 1; districtT = 3; }
export function center(msg) { el.center.textContent = msg; el.center.style.opacity = msg ? 1 : 0; }

// radar: a pre-drawn map of the island, shown as a circle centred on the player
const mm = $('minimap'), mx = mm.getContext('2d');
const L = W.land, PAD = 40, PX = 1.6; // map pixels per world unit
const toM = (x, z) => [(x - L.minX + PAD) * PX, (z - L.minZ + PAD) * PX];
let bg = null;
function buildBg() {
  bg = document.createElement('canvas');
  bg.width = (L.maxX - L.minX + PAD * 2) * PX; bg.height = (L.maxZ - L.minZ + PAD * 2) * PX;
  const c = bg.getContext('2d');
  c.fillStyle = '#2b7fb0'; c.fillRect(0, 0, bg.width, bg.height);
  // shallows, then sand, following the real coastline
  const poly = (pts, grow, col) => { c.beginPath(); pts.forEach(([x, z], i) => { const [mx2, mz2] = toM(x, z); i ? c.lineTo(mx2, mz2) : c.moveTo(mx2, mz2); }); c.closePath(); c.fillStyle = col; if (grow) { c.lineWidth = grow; c.strokeStyle = col; c.lineJoin = 'round'; c.stroke(); } c.fill(); };
  for (const pts of [W.coast, W.islet.pts]) poly(pts, 14, '#3f9ac6');
  for (const pts of [W.coast, W.islet.pts]) poly(pts, 0, '#e8d6a0');
  for (const p of W.docks) {
    const [px0, pz0] = toM(p.x0, p.z0), [px1, pz1] = toM(p.x1, p.z1);
    c.fillStyle = '#a07a52'; c.fillRect(px0, pz0, px1 - px0, pz1 - pz0);
  }
  let [x0, z0] = toM(W.xs[0] - 11, W.zs[0] - 11), [x1, z1] = toM(W.xs[W.NX - 1] + 11, W.zs[W.NZ - 1] + 10);
  c.fillStyle = '#7fb06a'; c.fillRect(x0, z0, x1 - x0, z1 - z0);
  c.fillStyle = '#3b3a45';
  for (const n of W.nodes) {
    const [nx, nz] = toM(n.x - W.RW / 2, n.z - W.RW / 2); c.fillRect(nx, nz, W.RW * PX, W.RW * PX);
    for (const [d, m] of [['E', 1], ['S', 0]]) {
      if (!n.arms[d]) continue;
      const o = d === 'E' ? W.nodes[n.id + W.NZ] : W.nodes[n.id + 1];
      const [ax, az] = toM(Math.min(n.x, o.x) - W.RW / 2, Math.min(n.z, o.z) - W.RW / 2);
      c.fillRect(ax, az, (Math.abs(o.x - n.x) + W.RW) * PX, (Math.abs(o.z - n.z) + W.RW) * PX); void m;
    }
  }
  const col = { houses: '#b7d79a', shops: '#f2c18a', down: '#b9bccd', park: '#5fae5a', parking: '#9a9aa6', gas: '#ef8a7a', trailers: '#d8bf90', ind: '#a8a090', police: '#8fa8e0', hospital: '#f3f3f6', motel: '#f6c7a5' };
  for (const b of W.blocks) { const [bx, bz] = toM(b.minX, b.minZ); c.fillStyle = col[b.type] || '#ccc'; c.fillRect(bx, bz, (b.maxX - b.minX) * PX, (b.maxZ - b.minZ) * PX); }
  for (const a of W.aabbs) { if (a.h < 2.5) continue; const [ax, az] = toM(a.minX, a.minZ); c.fillStyle = '#00000022'; c.fillRect(ax, az, (a.maxX - a.minX) * PX, (a.maxZ - a.minZ) * PX); }
  const track = W.circuit;
  for (const [r, color] of [[track.site, '#83a261'], [track.access, '#55515a'], [track.apron, '#77747d']]) {
    const [x, z] = toM(r.x0, r.z0);
    c.fillStyle = color;
    c.fillRect(x, z, (r.x1 - r.x0) * PX, (r.z1 - r.z0) * PX);
  }
  c.beginPath();
  track.pts.forEach((p, i) => { const [x, z] = toM(p.x, p.z); if (i) c.lineTo(x, z); else c.moveTo(x, z); });
  c.closePath(); c.strokeStyle = '#3b3a45'; c.lineWidth = 2 * track.half * PX; c.lineJoin = 'round'; c.stroke();
  const icon = (p, t, bgc) => { if (!p) return; const [ix, iz] = toM(p.x, p.z); c.fillStyle = bgc; c.fillRect(ix - 7, iz - 7, 14, 14); c.fillStyle = '#fff'; c.font = 'bold 11px monospace'; c.textAlign = 'center'; c.fillText(t, ix, iz + 4); };
  icon(W.landmarks.police, 'P', '#24457e'); icon(W.landmarks.hospital, '+', '#e63946');
  icon(W.landmarks.lighthouse, '^', '#d62828'); icon(W.landmarks.pier, 'O', '#ff8fab'); icon(W.landmarks.islet, '?', '#2a9d8f');
  icon(W.landmarks.circuit, 'R', '#bc533d');
  // services you can walk into
  const SVC = { BOUTIQUE: ['C', '#c9184a'], SURF: ['C', '#c9184a'], GUNS: ['G', '#3a3a44'], BANK: ['$', '#2a9d8f'], CASINO: ['7', '#9d4edd'], BAR: ['B', '#7b2cbf'], CLUB: ['♪', '#f72585'], KARAOKE: ['♪', '#f72585'], AUTO: ['W', '#f77f00'], PHARMACY: ['+', '#2a9d8f'], DINER: ['F', '#e85d04'], TACOS: ['F', '#e85d04'], PIZZA: ['F', '#e85d04'], BURGERS: ['F', '#e85d04'], DONUTS: ['F', '#e85d04'], CAFE: ['F', '#e85d04'], SAFEHOUSE: ['H', '#ffb703'], 'GAS MART': ['S', '#d62828'], MARKET: ['S', '#d62828'], LIQUOR: ['S', '#d62828'] };
  for (const d of W.doors || []) { const v = SVC[d.it.name]; if (v) icon(d, v[0], v[1]); }
}
// full-screen map with waypoint
const big = $('bigmap'), bx = big.getContext('2d');
export let mapOpen = false;
let bS = 1, bOX = 0, bOY = 0;
export function showBigMap(on) { mapOpen = on; big.style.display = on ? 'block' : 'none'; if (on) drawBigMap(); }
export function bigMapToWorld(sx, sy) { return { x: (sx - bOX) / bS / PX + L.minX - PAD, z: (sy - bOY) / bS / PX + L.minZ - PAD }; }
function routeLine(c, pts, map, w) {
  if (!pts || pts.length < 2) return;
  c.lineJoin = 'round'; c.lineCap = 'round';
  for (const [col, lw] of [['#120c1c', w + 3], ['#c86cff', w]]) {
    c.strokeStyle = col; c.lineWidth = lw; c.beginPath();
    pts.forEach((p, i) => { const [x, z] = map(p.x, p.z); if (i) c.lineTo(x, z); else c.moveTo(x, z); });
    c.stroke();
  }
}
function blip(c, x, z, b, r = 6) { c.fillStyle = '#120c1c'; c.beginPath(); c.arc(x, z, r + 2, 0, 7); c.fill(); c.fillStyle = b.c; c.beginPath(); c.arc(x, z, r, 0, 7); c.fill(); if (b.t) { c.fillStyle = '#120c1c'; c.font = `bold ${r * 2}px monospace`; c.textAlign = 'center'; c.fillText(b.t, x, z + r * 0.7); } }
function pin(c, x, z, r) { c.fillStyle = '#c86cff'; c.strokeStyle = '#120c1c'; c.lineWidth = 2; c.beginPath(); c.arc(x, z - r, r, 0, Math.PI * 2); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.fillRect(x - r * 0.3, z - r * 1.3, r * 0.6, r * 0.6); }
export function drawBigMap() {
  if (!bg) buildBg();
  big.width = innerWidth; big.height = innerHeight;
  bS = Math.min((innerWidth - 60) / bg.width, (innerHeight - 110) / bg.height);
  bOX = (innerWidth - bg.width * bS) / 2; bOY = (innerHeight - bg.height * bS) / 2 + 20;
  bx.fillStyle = '#0d0a14'; bx.fillRect(0, 0, big.width, big.height);
  bx.imageSmoothingEnabled = false;
  bx.drawImage(bg, bOX, bOY, bg.width * bS, bg.height * bS);
  const map = (x, z) => { const [a, b] = toM(x, z); return [bOX + a * bS, bOY + b * bS]; };
  bx.font = 'bold 13px monospace'; bx.textAlign = 'center';
  for (const dd of G.districts || []) { const [lx, lz] = map(dd.x, dd.z); bx.fillStyle = '#120c1ccc'; bx.fillText(dd.name, lx + 1, lz + 1); bx.fillStyle = '#ffffff'; bx.fillText(dd.name, lx, lz); }
  routeLine(bx, G.gps, map, 4);
  if (G.search) { const [sx, sz] = map(G.search.x, G.search.z); bx.fillStyle = '#ff304033'; bx.strokeStyle = '#ff3040'; bx.lineWidth = 2; bx.beginPath(); bx.arc(sx, sz, G.search.r * PX * bS, 0, 7); bx.fill(); bx.stroke(); }
  for (const b of G.blips) { const [x, z] = map(b.x, b.z); blip(bx, x, z, b, 8); }
  if (G.waypoint && !G.waypoint.job) { const [wx, wz] = map(G.waypoint.x, G.waypoint.z); pin(bx, wx, wz, 9); }
  for (const craft of G.craft) if (craft !== G.playerCraft) craftBlip(bx, ...map(craft.x, craft.z), craft);
  const pl = anchorPos(), [px, pz] = map(pl.x, pl.z), a = pl.a ?? G.player.yaw;
  bx.save(); bx.translate(px, pz); bx.rotate(-a + Math.PI);
  bx.fillStyle = '#fff'; bx.strokeStyle = '#120c1c'; bx.lineWidth = 2;
  bx.beginPath(); bx.moveTo(0, -10); bx.lineTo(7, 8); bx.lineTo(0, 4); bx.lineTo(-7, 8); bx.closePath(); bx.stroke(); bx.fill(); bx.restore();
  bx.fillStyle = '#fff'; bx.font = '20px monospace'; bx.textAlign = 'center';
  bx.fillText('SUNFALL KEY', innerWidth / 2, 34);
  bx.font = '14px monospace'; bx.fillStyle = '#cfc6e6';
  bx.fillText('B  speedboat     H+  helicopter     R  raceway', innerWidth / 2, 57);
  bx.fillText('CLICK set waypoint  ·  RIGHT-CLICK clear  ·  G autodrive  ·  V fast autodrive  ·  M close', innerWidth / 2, innerHeight - 36);
  bx.fillText('G guns  F food  S store  $ bank  7 casino  W garage  H home  ! story  J job', innerWidth / 2, innerHeight - 18);
}
function craftBlip(ctx, x, z, craft) {
  const boat = craft.type === 'speedboat';
  blip(ctx, x, z, { c: boat ? '#63e1df' : '#ffcf63', t: boat ? 'B' : 'H+' }, 8);
}
function drawMinimap() {
  if (!bg) buildBg();
  const S = mm.width, R = S / 2;
  const pl = anchorPos(); const [px, pz] = toM(pl.x, pl.z);
  mx.save();
  mx.clearRect(0, 0, S, S);
  mx.beginPath(); mx.arc(R, R, R, 0, Math.PI * 2); mx.clip();
  mx.drawImage(bg, px - R, pz - R, S, S, 0, 0, S, S);
  const dot = (x, z, col, r = 2) => { const [ax, az] = toM(x, z); const dx = ax - px + R, dz = az - pz + R; if (Math.hypot(dx - R, dz - R) > R - 3) return; mx.fillStyle = col; mx.fillRect(dx - r, dz - r, r * 2, r * 2); };
  const rmap = (x, z) => { const [ax, az] = toM(x, z); return [ax - px + R, az - pz + R]; };
  routeLine(mx, G.gps, rmap, 3);
  if (G.circuitGate) blip(mx, ...rmap(G.circuitGate.x, G.circuitGate.z), { c: '#ffd360' }, 5);
  if (G.search) { const [sx, sz] = rmap(G.search.x, G.search.z); mx.fillStyle = Math.floor(G.time * 3) % 2 ? '#ff304038' : '#3060ff38'; mx.beginPath(); mx.arc(sx, sz, G.search.r * PX, 0, 7); mx.fill(); mx.strokeStyle = '#ff5060'; mx.lineWidth = 2; mx.stroke(); }
  for (const b of G.blips) { let [x, z] = rmap(b.x, b.z); const d = Math.hypot(x - R, z - R); if (d > R - 11) { if (!b.main) continue; x = R + ((x - R) / d) * (R - 11); z = R + ((z - R) / d) * (R - 11); } blip(mx, x, z, b, 5); }
  if (G.waypoint && !G.waypoint.job) {
    let [wx, wz] = rmap(G.waypoint.x, G.waypoint.z); const d = Math.hypot(wx - R, wz - R);
    if (d > R - 12) { wx = R + ((wx - R) / d) * (R - 12); wz = R + ((wz - R) / d) * (R - 12); }
    pin(mx, wx, wz + 6, 6);
  }
  for (const c of G.cars) if (c.isCopUnit && !c.wreck) dot(c.x, c.z, c.siren ? (Math.floor(G.time * 6) % 2 ? '#ff2030' : '#2050ff') : '#2050ff', 3);
  for (const p of G.peds) if (p.isCop && !p.dead) dot(p.x, p.z, '#2050ff', 2);
  // player arrow
  for (const craft of G.craft) {
    if (craft === G.playerCraft) continue;
    const [x, z] = rmap(craft.x, craft.z);
    if (Math.hypot(x - R, z - R) < R - 10) craftBlip(mx, x, z, craft);
  }
  const a = pl.a ?? G.player.yaw;
  mx.translate(R, R); mx.rotate(-a + Math.PI);
  mx.fillStyle = '#fff'; mx.strokeStyle = '#120c1c'; mx.lineWidth = 2;
  mx.beginPath(); mx.moveTo(0, -7); mx.lineTo(5, 6); mx.lineTo(0, 3); mx.lineTo(-5, 6); mx.closePath(); mx.stroke(); mx.fill();
  mx.restore();
  // wanted ring
  if (wanted.stars > 0) { mx.strokeStyle = Math.floor(G.time * 4) % 2 ? '#ff3040' : '#3060ff'; mx.lineWidth = 4; mx.beginPath(); mx.arc(R, R, R - 2, 0, Math.PI * 2); mx.stroke(); }
}

// World-space feedback uses the same subpixel offset as the game canvas.
const overlay = $('combat'), ctx = overlay.getContext('2d'), point = new THREE.Vector3();
function screen(x, y, z) {
  point.set(x, y, z).project(camera);
  return [((1 + point.x) * view.lowW / 2 - 1 - view.ox) * view.css,
    ((1 - point.y) * view.lowH / 2 - 1 + view.oy) * view.css];
}
function combatFeedback(dt, active) {
  const p = G.player, incoming = G.incoming;
  const preview = active && WEAPONS[G.weapon].thrown && !p.inCar && !p.swim && !p.evading && !p.rag && (G.mag[G.weapon] || G.ammo[G.weapon]);
  const rolling = !p.inCar && p.rollReady > G.time;
  if (incoming && !pauseOn && !mapOpen && (incoming.t -= dt) <= 0) G.incoming = null;
  if (!active || !(preview || rolling || incoming?.t > 0)) { overlay.hidden = true; return; }
  overlay.hidden = false;
  if (overlay.width !== innerWidth || overlay.height !== innerHeight) {
    overlay.width = innerWidth; overlay.height = innerHeight;
  }
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  const [x, y] = screen(p.x, p.y + 1.1, p.z);
  if (preview) {
    const dots = trajectory(p, G.mouse.aim.x, G.mouse.aim.z);
    const end = dots[dots.length - 1], [ex, ey] = screen(end.x, end.y, end.z);
    const danger = Math.hypot(end.x - p.x, end.z - p.z) < BLAST_RADIUS;
    const color = danger ? '#ff4862' : '#ffd23f';
    for (const dot of dots) {
      const [u, v] = screen(dot.x, dot.y, dot.z), r = dot.bounce ? 4 : 2;
      ctx.fillStyle = '#120c1caa'; ctx.fillRect(u - r - 1, v - r - 1, 2 * r + 2, 2 * r + 2);
      ctx.fillStyle = dot.bounce ? color : '#fff'; ctx.fillRect(u - r, v - r, r * 2, r * 2);
    }
    ctx.beginPath(); ctx.ellipse(ex, ey, 15, 12, 0, 0, 2 * Math.PI);
    ctx.strokeStyle = '#120c1c'; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.stroke();
  }
  if (rolling) {
    ctx.fillStyle = '#120c1c'; ctx.fillRect(x - 17, y + 33, 34, 6);
    ctx.fillStyle = '#7efaff'; ctx.fillRect(x - 15, y + 35, 30 * (1 - (p.rollReady - G.time) / ROLL_COOLDOWN), 2);
  }
  if (incoming?.t > 0) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(Math.atan2((incoming.z - p.z) * 0.812, incoming.x - p.x));
    ctx.globalAlpha = Math.min(1, incoming.t * 3);
    ctx.beginPath(); ctx.moveTo(74, 0); ctx.lineTo(57, -15); ctx.lineTo(62, 0); ctx.lineTo(57, 15); ctx.closePath();
    ctx.strokeStyle = '#120c1c'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#ff3d58'; ctx.fill(); ctx.restore();
  }
}

// crosshair that opens up with spread and movement, plus hit markers
const xh = $('xhair'), xc = xh.getContext('2d');
let open = 0;
function drawCrosshair(dt) {
  const S = xh.width, C = S / 2;
  xh.style.left = G.mouse.sx - C + 'px'; xh.style.top = G.mouse.sy - C + 'px';
  xc.clearRect(0, 0, S, S);
  const active = G.state === 'play' && !mapOpen && !pauseOn && !G.playerCraft && el.wheel.style.display !== 'block';
  combatFeedback(dt, active);
  if (!active) return;
  const w = WEAPONS[G.weapon], p = G.player, c = G.playerCar;
  const spread = gunSpread(w, G.bloom, c ? c.speed : Math.hypot(p.vx, p.vz), !!c, G.focus);
  const want = Math.min(34, 5 - G.focus * 2 + spread * 135);
  open += (want - open) * (1 - Math.exp(-dt * (want > open ? 42 : 21)));
  const ln = 6, col = G.reloadT > 0 || G.headAim ? '#ffd23f' : G.aimHot ? '#ff5a5a' : G.focus > 0.7 ? '#7efaff' : '#ffffff';
  for (const [col2, lw] of [['#120c1c', 4], [col, 2]]) {
    xc.strokeStyle = col2; xc.lineWidth = lw; xc.beginPath();
    xc.moveTo(C - open - ln, C); xc.lineTo(C - open, C); xc.moveTo(C + open, C); xc.lineTo(C + open + ln, C);
    xc.moveTo(C, C - open - ln); xc.lineTo(C, C - open); xc.moveTo(C, C + open); xc.lineTo(C, C + open + ln);
    xc.stroke();
  }
  xc.fillStyle = '#120c1c'; xc.fillRect(C - 2, C - 2, 4, 4);
  xc.fillStyle = col; xc.fillRect(C - 1, C - 1, 2, 2);
  if (G.reloadT > 0 && w.reload) {
    xc.strokeStyle = '#ffd23f'; xc.lineWidth = 3; xc.beginPath(); xc.arc(C, C, open + ln + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - G.reloadT / w.reload)); xc.stroke();
  }
  const hm = G.hitMark;
  if (hm && hm.t > 0) {
    hm.t -= dt;
    const pop = Math.max(0, hm.t - (hm.kill ? 0.19 : 0.07)) * 36;
    const r0 = 6 + pop, r1 = (hm.kill ? 15 : 12) + pop;
    xc.save(); xc.globalAlpha = Math.min(1, hm.t * 12);
    xc.strokeStyle = hm.head ? '#ffd23f' : hm.kill ? '#ff3b3b' : hm.car ? '#bbbbbb' : '#ffffff'; xc.lineWidth = hm.head ? 3 : 2;
    xc.beginPath();
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { xc.moveTo(C + sx * r0, C + sz * r0); xc.lineTo(C + sx * r1, C + sz * r1); }
    const color = xc.strokeStyle;
    xc.strokeStyle = '#120c1c'; xc.lineWidth += 2; xc.stroke();
    xc.strokeStyle = color; xc.lineWidth -= 2; xc.stroke(); xc.restore();
  }
}

// weapon wheel
const wc = el.wheel.getContext('2d');
export function showWheel(on) { el.wheel.style.display = on ? 'block' : 'none'; }
export function wheelPick(dx, dy) {
  if (Math.hypot(dx, dy) < 20) return -1;
  const a = Math.atan2(dx, -dy); // 0 = up, clockwise
  return ((Math.round(a / (Math.PI / 3)) % 6) + 6) % 6;
}
export function drawWheel(sel) {
  const s = 180, c = s / 2; wc.clearRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) {
    const a0 = -Math.PI / 2 + (i - 0.5) * (Math.PI / 3), a1 = a0 + Math.PI / 3;
    wc.beginPath(); wc.moveTo(c, c); wc.arc(c, c, 84, a0, a1); wc.closePath();
    wc.fillStyle = i === sel ? '#ffd23fdd' : '#120c1ccc'; wc.fill(); wc.strokeStyle = '#120c1c'; wc.lineWidth = 3; wc.stroke();
    const am = (a0 + a1) / 2; const tx = c + Math.cos(am) * 56, ty = c + Math.sin(am) * 56;
    wc.fillStyle = i === sel ? '#120c1c' : '#fff'; wc.font = 'bold 10px monospace'; wc.textAlign = 'center';
    if (!G.owned[i]) { wc.fillStyle = '#6b6580'; wc.fillText(WEAPONS[i].name, tx, ty); wc.fillText('LOCKED', tx, ty + 11); continue; }
    wc.fillText(WEAPONS[i].name, tx, ty);
    if (i > 0) wc.fillText(G.mag[i] + G.ammo[i] + '', tx, ty + 11);
  }
  wc.beginPath(); wc.arc(c, c, 22, 0, Math.PI * 2); wc.fillStyle = '#120c1c'; wc.fill();
}

let mmT = 0;
export function updateHUD(dt) {
  const display = G.circuitHud;
  circuitPanel.hidden = !display;
  if (display) {
    if (circuitPanel.firstElementChild.textContent !== display.title) circuitPanel.firstElementChild.textContent = display.title;
    if (circuitPanel.lastElementChild.textContent !== display.detail) circuitPanel.lastElementChild.textContent = display.detail;
  }
  el.objective.classList.toggle('below-circuit', !!display);
  let s = '';
  for (let i = 1; i <= 6; i++) s += `<span class="${i <= wanted.stars ? 'on' : 'off'}">★</span>`;
  set('stars', 'html', s);
  el.stars.classList.toggle('blink', wanted.blink);
  const h = Math.floor(G.tod), m = Math.floor((G.tod % 1) * 60);
  set('clock', 'html', `${String(h).padStart(2, '0')}:${String(m - (m % 5)).padStart(2, '0')}`);
  const hp = Math.max(0, G.player.hp);
  set('hp', 'width', hp + '%'); set('hp', 'background', hp > 50 ? '#4cd964' : hp > 25 ? '#ffcc00' : '#ff3b30');
  set('armor', 'width', Math.max(0, G.armor || 0) + '%'); set('armorbar', 'opacity', G.armor > 0 ? '1' : '0.35');
  const car = G.playerCar;
  const craft = G.playerCraft;
  const ride = car || craft;
  set('carhpbar', 'display', ride ? 'block' : 'none');
  if (ride) set('carhp', 'width', Math.max(0, (ride.hp / ride.maxHp) * 100) + '%');
  set('rpm', 'display', car ? 'block' : 'none'); if (car) { el.rpm.firstElementChild.style.width = Math.round(Math.min(1, engineState.rpm) * 100) + '%'; el.rpm.dataset.g = car.reversing ? 'R' : car.T.electric ? 'D' : engineState.gear; el.rpm.classList.toggle('red', engineState.rpm > 0.93); }
  const speed = craft?.type === 'speedboat' ? `${Math.round(craft.speed * 2.27)}<small> KT</small>`
    : craft ? `${Math.round(craft.speed * 4.2)}<small> KM/H · ${craft.landed ? 'LANDED' : 'ALT ' + Math.round(craft.y) + ' M'}</small>`
      : car ? `${Math.round(car.speed * 4.2)}<small> KM/H${car.T.name ? ' · ' + car.T.name : ''}</small>` : '';
  set('speed', 'html', speed);
  $('weaponcard').style.display = craft ? 'none' : '';
  el.prompt.classList.toggle('craft-controls', !!craft);
  const w = WEAPONS[G.weapon];
  set('weapon', 'html', G.weapon ? `${w.name}<br><span class="ammo">${G.reloadT > 0 && !w.shellLoad ? 'RELOAD' : G.mag[G.weapon] + '<span style="color:#fff;font-size:15px"> / ' + G.ammo[G.weapon] + '</span>'}</span>` : w.name);
  drawIcon(G.weapon);
  drawCrosshair(dt);
  set('cash', 'html', '$' + String(G.cash).padStart(7, '0').replace(/^0+(?=\d)/, (z) => '<span style="opacity:.35">' + z + '</span>'));
  if (deltaT > 0) { deltaT -= dt; if (deltaT <= 0) el.cashdelta.style.opacity = 0; }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) el.banner.style.opacity = 0; }
  if (radioT > 0) { radioT -= dt; if (radioT <= 0) el.radio.style.opacity = 0; }
  if (saveT > 0) { saveT -= dt; if (saveT <= 0) el.savetag.style.opacity = 0; }
  if (districtT > 0) { districtT -= dt; if (districtT <= 0) el.district.style.opacity = 0; }
  set('arrestbar', 'display', G.arrest > 0.05 ? 'block' : 'none');
  set('arrest', 'width', Math.min(100, (G.arrest / 1.8) * 100) + '%');
  set('prompt', 'html', G.promptText || '');
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) el.toast.style.opacity = 0; }
  mmT -= dt; if (mmT <= 0) { mmT = 0.05; drawMinimap(); }
}
