// Procedural pixel art: recolorable character sheets, trees, facades, ground textures.
import { THREE, mulberry32 } from './engine.js';

const OUT = [20, 15, 30];
function rgb(hex) {
  if (hex.startsWith('rgb')) return hex.match(/\d+/g).map(Number);
  const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
// darker shades lean purple (shadows lit by blue sky)
export function shade(hex, f) {
  const [r, g, b] = rgb(hex);
  const k = f < 1 ? (1 - f) : 0;
  return `rgb(${Math.min(255, r * f + k * 8) | 0},${Math.min(255, g * f) | 0},${Math.min(255, b * f + k * 40) | 0})`;
}
export function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = false; return [c, x];
}
export function tex(c, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export function outline(c, ctx, color = OUT) {
  const w = c.width, h = c.height, img = ctx.getImageData(0, 0, w, h), d = img.data;
  const a = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (a[i]) { d[i * 4 + 3] = 255; continue; }
    if ((x > 0 && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y > 0 && a[i - w]) || (y < h - 1 && a[i + w])) {
      d[i * 4] = color[0]; d[i * 4 + 1] = color[1]; d[i * 4 + 2] = color[2]; d[i * 4 + 3] = 255;
    } else d[i * 4 + 3] = 0;
  }
  ctx.putImageData(img, 0, 0);
}

// ---------- characters ----------
// Every person is one of 3 base bodies + an outfit config (one line of data).
export const CELL = 20, NF = 8;
const SKINS = ['#f1c7a5', '#e0a982', '#c68a5f', '#9c6542', '#6e4429', '#f5d5bb'];
const HAIRS = ['#2a1d16', '#5a3a22', '#a8642c', '#e8c46a', '#141414', '#b04a2a', '#cfcfcf'];
const SHIRTS = ['#e84a5f', '#2a9d8f', '#f4a261', '#e9c46a', '#ffffff', '#3a86ff', '#8338ec', '#ff006e', '#06d6a0', '#f8f4e3', '#ff7b00', '#5bc0eb', '#9bde7e', '#ffafcc'];
const PANTS = ['#2b2d42', '#3d5a80', '#6b4f3a', '#c9b79c', '#1d3557', '#495057', '#8d99ae', '#7a9e7e'];
const SHOES = ['#222222', '#eeeeee', '#6b3e26', '#cc3333'];
const HATS = ['#e63946', '#14213d', '#f1faee', '#2a9d8f', '#ffb703'];

export function randomOutfit(r = Math.random) {
  const body = r() < 0.45 ? 0 : r() < 0.7 ? 1 : 2;
  const p = (a) => a[Math.floor(r() * a.length)];
  return {
    body, skin: p(SKINS), hair: p(HAIRS), hairStyle: body === 1 ? (r() < 0.75 ? 2 : 3) : Math.floor(r() * 4),
    shirt: p(SHIRTS), sleeves: r() < 0.5, pants: p(PANTS), shorts: r() < 0.45, shoes: p(SHOES),
    hat: r() < 0.25 ? p(HATS) : null, glasses: r() < 0.25,
  };
}
export const PLAYER_OUTFIT = { body: 0, skin: '#c98d62', hair: '#1c1410', hairStyle: 1, shirt: '#f6f1e4', sleeves: false, pants: '#2f6f8f', shorts: true, shoes: '#f2f2f2', hat: '#c1121f', glasses: true };
export function copOutfit(r = Math.random) {
  return { body: r() < 0.7 ? 0 : 2, skin: SKINS[Math.floor(r() * SKINS.length)], hair: '#2a1d16', hairStyle: 1, shirt: '#24457e', sleeves: true, pants: '#141a2b', shorts: false, shoes: '#111111', hat: '#14213d', glasses: r() < 0.4 };
}

function drawPerson(ctx, ox, o, back, leg, punch) {
  const P = (x, y, w, h, c, sh = true) => {
    ctx.fillStyle = c; ctx.fillRect(ox + x, y, w, h);
    if (sh && w > 2) { ctx.fillStyle = shade(c, 0.72); ctx.fillRect(ox + x + w - 1, y, 1, h); }
  };
  const bw = [6, 5, 8][o.body], cx = 10, L = cx - (bw >> 1);
  const hw = o.body === 2 ? 5 : 4, hl = cx - (hw >> 1);
  const legW = o.body === 2 ? 3 : 2;
  for (const [lx, raised] of [[cx - legW, leg === 2], [cx, leg === 1]]) {
    const n = raised ? 4 : 5;
    if (o.shorts) { P(lx, 13, legW, 2, o.pants, false); P(lx, 15, legW, n - 2, o.skin, false); }
    else P(lx, 13, legW, n, o.pants, false);
    P(lx, 13 + n, legW, 1, o.shoes, false);
  }
  P(L, 7, bw, 5, o.shirt);
  P(L, 12, bw, 1, shade(o.pants, 0.85), false);
  const arm = o.sleeves ? o.shirt : o.skin;
  const sw = leg === 1 ? 1 : 0, sw2 = leg === 2 ? 1 : 0;
  P(L - 1, 7 + sw, 1, 2, arm, false); P(L - 1, 9 + sw, 1, 2, o.skin, false);
  if (punch) { P(L + bw, 8, 4, 1, arm, false); P(L + bw + 4, 7, 1, 2, o.skin, false); }
  else { P(L + bw, 7 + sw2, 1, 2, shade(arm, 0.78), false); P(L + bw, 9 + sw2, 1, 2, shade(o.skin, 0.78), false); }
  // head
  P(hl, 3, hw, 4, o.skin);
  const hs = o.hairStyle;
  if (back) {
    if (hs > 0) { P(hl, 2, hw, 5, o.hair); if (hs === 2) P(hl, 7, hw, 3, o.hair); if (hs === 3) P(hl - 1, 1, hw + 2, 4, o.hair, false); }
  } else {
    ctx.fillStyle = '#1c1418';
    ctx.fillRect(ox + hl + 1, 4, 1, 1); ctx.fillRect(ox + hl + hw - 2, 4, 1, 1);
    if (o.glasses) { ctx.fillStyle = '#101018'; ctx.fillRect(ox + hl, 4, hw, 1); }
    if (hs === 1) P(hl, 2, hw, 1, o.hair, false), P(hl, 3, 1, 1, o.hair, false);
    else if (hs === 2) { P(hl, 2, hw, 2, o.hair, false); P(hl - 1, 3, 1, 6, o.hair, false); P(hl + hw, 3, 1, 6, shade(o.hair, 0.8), false); }
    else if (hs === 3) P(hl - 1, 1, hw + 2, 3, o.hair, false);
  }
  if (o.hat) {
    P(hl, 1, hw, 2, o.hat, false);
    if (!back) P(hl - 1, 3, hw + 2, 1, shade(o.hat, 0.7), false); else P(hl, 3, hw, 1, o.hat, false);
  }
}

export function makePersonSheet(o) {
  const [c, x] = canvas(CELL * NF, CELL);
  drawPerson(x, 0, o, false, 0); drawPerson(x, 20, o, false, 1); drawPerson(x, 40, o, false, 2);
  drawPerson(x, 60, o, true, 0); drawPerson(x, 80, o, true, 1); drawPerson(x, 100, o, true, 2);
  const [tc, tx] = canvas(CELL, CELL); drawPerson(tx, 0, o, false, 0);
  x.save(); x.translate(130, 14); x.rotate(-Math.PI / 2); x.drawImage(tc, -10, -10); x.restore();
  drawPerson(x, 140, o, false, 0, true);
  outline(c, x);
  const t = tex(c); t.repeat.set(1 / NF, 1);
  return t;
}

// ---------- vegetation ----------
export function makePalm(seed) {
  const r = mulberry32(seed);
  const [c, x] = canvas(40, 58);
  const bend = (r() - 0.5) * 10;
  let topX = 20, topY = 18;
  for (let y = 57; y >= 18; y--) {
    const t = (57 - y) / 39; const tx = Math.round(20 + Math.sin(t * 1.5) * bend);
    x.fillStyle = (y % 4 < 2) ? '#8f6c45' : '#73553a'; x.fillRect(tx - 1, y, 3, 1);
    x.fillStyle = '#56402a'; x.fillRect(tx + 1, y, 1, 1);
    topX = tx;
  }
  const fronds = 7;
  for (let k = 0; k < fronds; k++) {
    const ang = (k / fronds) * Math.PI * 2 + r() * 0.4;
    const len = 12 + r() * 6;
    for (let s = 0; s < len; s++) {
      const px = Math.round(topX + Math.cos(ang) * s);
      const py = Math.round(topY - 1 + Math.sin(ang) * s * 0.45 + Math.pow(s / len, 2) * 8);
      x.fillStyle = '#3f8f3a'; x.fillRect(px, py, 2, 2);
      x.fillStyle = '#2b6b34'; x.fillRect(px, py + 2, 2, 1);
      if (s % 3 === 1) { x.fillStyle = '#5db04a'; x.fillRect(px, py - 1, 1, 1); }
    }
  }
  x.fillStyle = '#6b4a22'; x.fillRect(topX - 1, topY + 1, 2, 2); x.fillRect(topX + 1, topY + 2, 2, 2);
  outline(c, x);
  return tex(c);
}
export function makeBushTree(seed) {
  const r = mulberry32(seed);
  const [c, x] = canvas(36, 40);
  x.fillStyle = '#6f5236'; x.fillRect(16, 22, 4, 18); x.fillStyle = '#56402a'; x.fillRect(19, 22, 1, 18);
  const greens = ['#2f7a3a', '#3f8f3a', '#56a84a'];
  for (let i = 0; i < 14; i++) {
    const bx = 18 + (r() - 0.5) * 18, by = 15 + (r() - 0.5) * 14, br = 4 + r() * 4;
    for (let k = 0; k < 3; k++) {
      x.fillStyle = greens[k]; x.beginPath();
      x.arc(Math.round(bx - k), Math.round(by - k), br - k * 1.3, 0, Math.PI * 2); x.fill();
    }
  }
  outline(c, x);
  return tex(c);
}

// ---------- buildings ----------
export function makeFacade(lenU, hU, o, rng) {
  const PPU = 4;
  const w = Math.max(8, Math.round(lenU * PPU)), h = Math.max(8, Math.round(hU * PPU));
  const [c, x] = canvas(w, h); const [ec, ex] = canvas(w, h);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, w, h);
  x.fillStyle = o.wall; x.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 10; i++) { x.fillStyle = shade(o.wall, 0.9 + rng() * 0.15); x.fillRect((rng() * w) | 0, (rng() * h) | 0, 1, 1); }
  if (o.stripe) { x.fillStyle = o.stripe; x.fillRect(0, (h * 0.45) | 0, w, 2); }
  x.fillStyle = shade(o.wall, 0.68); x.fillRect(0, 0, w, 2); x.fillRect(0, h - 2, w, 2);
  const fp = o.style === 'tower' ? 12 : 13;
  const floors = Math.max(1, Math.floor((h - 2) / fp));
  const win = (wx, wy, ww, wh) => {
    x.fillStyle = shade(o.wall, 0.6); x.fillRect(wx - 1, wy + wh, ww + 2, 1);
    x.fillStyle = o.win; x.fillRect(wx, wy, ww, wh);
    x.fillStyle = shade(o.win, 1.45); x.fillRect(wx, wy, 1, Math.min(3, wh)); x.fillRect(wx + 1, wy, 1, 1);
    if (rng() < (o.lit ?? 0.45)) { ex.fillStyle = rng() < 0.8 ? '#ffcf70' : '#9fd8ff'; ex.fillRect(wx, wy, ww, wh); }
  };
  if (o.style === 'warehouse') {
    for (let k = 1; k < w; k += 3) { x.fillStyle = shade(o.wall, 0.82); x.fillRect(k, 2, 1, h - 4); }
    const doors = Math.max(1, Math.floor(w / 28));
    for (let k = 0; k < doors; k++) {
      const dx = (((k + 0.5) * w) / doors - 8) | 0, dh = Math.min(h - 6, 18);
      x.fillStyle = '#6c6f78'; x.fillRect(dx, h - 2 - dh, 16, dh);
      x.fillStyle = '#585b63'; for (let y = h - 2 - dh; y < h - 2; y += 2) x.fillRect(dx, y, 16, 1);
    }
    for (let k = 6; k < w - 6; k += 12) { x.fillStyle = o.win; x.fillRect(k, 4, 6, 3); if (rng() < 0.3) { ex.fillStyle = '#ffcf70'; ex.fillRect(k, 4, 6, 3); } }
    return { map: tex(c), emap: tex(ec) };
  }
  for (let f = 0; f < floors; f++) {
    const y0 = h - (f + 1) * fp + 3;
    if (o.style === 'shop' && f === 0) {
      x.fillStyle = shade(o.wall, 0.55); x.fillRect(2, y0 - 1, w - 4, 10);
      x.fillStyle = o.win; x.fillRect(3, y0, w - 6, 8);
      x.fillStyle = shade(o.win, 1.45); for (let k = 4; k < w - 6; k += 7) x.fillRect(k, y0 + 1, 1, 3);
      ex.fillStyle = '#ffd890'; ex.fillRect(3, y0, w - 6, 8);
      const dx = (w / 2) | 0; x.fillStyle = '#2a2230'; x.fillRect(dx - 2, y0 + 1, 4, 8);
    } else if (o.style === 'house' && f === 0) {
      const dx = 3 + ((rng() * (w - 10)) | 0); x.fillStyle = shade(o.wall, 0.45); x.fillRect(dx, y0, 3, 8);
      for (let k = 3; k < w - 6; k += 9) if (Math.abs(k - dx) > 5) win(k, y0 + 1, 4, 5);
    } else {
      const ww = 4, wh = o.style === 'tower' ? 7 : 6, gap = o.style === 'tower' ? 6 : 9;
      const count = Math.max(1, Math.floor((w - 4) / gap));
      const start = ((w - count * gap) / 2 + (gap - ww) / 2) | 0;
      for (let k = 0; k < count; k++) win(start + k * gap, y0, ww, wh);
    }
  }
  return { map: tex(c), emap: tex(ec) };
}

export function makeSign(text, bg, fg) {
  const w = text.length * 6 + 6, h = 11;
  const [c, x] = canvas(w, h);
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = shade(bg, 0.6); x.fillRect(0, h - 1, w, 1);
  x.fillStyle = fg; x.font = 'bold 9px monospace'; x.textBaseline = 'top';
  x.fillText(text, 3, 1);
  // threshold so letters are crisp pixels
  const img = x.getImageData(0, 0, w, h), d = img.data, [br, bgc, bb] = rgb(bg), [fr, fgc, fb] = rgb(fg);
  for (let i = 0; i < d.length; i += 4) {
    const df = Math.abs(d[i] - fr) + Math.abs(d[i + 1] - fgc) + Math.abs(d[i + 2] - fb);
    const db = Math.abs(d[i] - br) + Math.abs(d[i + 1] - bgc) + Math.abs(d[i + 2] - bb);
    if (df < db) { d[i] = fr; d[i + 1] = fgc; d[i + 2] = fb; }
  }
  x.putImageData(img, 0, 0);
  return { t: tex(c), w, h };
}

// ---------- ground ----------
function noiseTex(size, base, shades, density, seed) {
  const r = mulberry32(seed);
  const [c, x] = canvas(size, size);
  x.fillStyle = base; x.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * density; i++) { x.fillStyle = shades[(r() * shades.length) | 0]; x.fillRect((r() * size) | 0, (r() * size) | 0, 1, 1); }
  return [c, x, r];
}
export function grassTex() { const [c] = noiseTex(32, '#6fae4a', ['#62a043', '#7dbb55', '#5a9640', '#86c45e'], 0.35, 3); return tex(c, true); }
export function sandTex() { const [c] = noiseTex(32, '#ead7a4', ['#e0cb93', '#f2e2b6', '#d8c088'], 0.3, 5); return tex(c, true); }
export function dirtTex() { const [c] = noiseTex(32, '#c8a77a', ['#b8966a', '#d4b68a', '#a88a60'], 0.35, 6); return tex(c, true); }
export function concreteTex() {
  const [c, x] = noiseTex(12, '#c4bfb2', ['#bab5a8', '#cdc8bb'], 0.3, 7);
  x.fillStyle = '#a9a396'; x.fillRect(0, 0, 12, 1); x.fillRect(0, 0, 1, 12);
  return tex(c, true);
}
export function lotTex() {
  const [c, x] = noiseTex(32, '#4a4952', ['#43424b', '#52515a', '#3e3d46'], 0.3, 8);
  x.fillStyle = '#dcd8cc'; x.fillRect(0, 0, 1, 20); x.fillRect(16, 0, 1, 20);
  return tex(c, true);
}
export function waterTex() {
  const [c, x] = noiseTex(64, '#2e86b5', ['#2a7cab', '#3392c2'], 0.2, 9);
  const r = mulberry32(11);
  for (let i = 0; i < 26; i++) { const wx = (r() * 64) | 0, wy = (r() * 64) | 0; x.fillStyle = '#7cc6e8'; x.fillRect(wx, wy, 3, 1); x.fillStyle = '#5ab0da'; x.fillRect(wx + 3, wy, 2, 1); }
  return tex(c, true);
}
export function roadTex(lenU, widthU) {
  const w = lenU * 4, h = widthU * 4;
  const [c, x] = noiseTex(1, '#3b3a45', [], 0, 1); c.width = w; c.height = h;
  const r = mulberry32(12);
  x.fillStyle = '#3b3a45'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h * 0.25; i++) { x.fillStyle = r() < 0.5 ? '#35343f' : '#42414c'; x.fillRect((r() * w) | 0, (r() * h) | 0, 1, 1); }
  x.fillStyle = '#e8c547'; x.fillRect(0, h / 2 - 1, w, 1); x.fillRect(0, h / 2 + 1, w, 1);
  x.fillStyle = '#bdb8ac';
  for (let i = 0; i < w; i += 30) { x.fillRect(i, 11, 14, 1); x.fillRect(i, h - 12, 14, 1); }
  x.fillStyle = '#2e2d37'; x.fillRect(0, 0, w, 2); x.fillRect(0, h - 2, w, 2);
  for (let i = 0; i < 6; i++) { x.fillStyle = 'rgba(20,18,26,0.35)'; x.fillRect((r() * w) | 0, ((r() * 0.6 + 0.2) * h) | 0, 3 + ((r() * 5) | 0), 2); }
  return tex(c);
}
export function crossTex(sizeU) {
  const s = sizeU * 4;
  const [c, x] = noiseTex(s, '#3b3a45', ['#35343f', '#42414c'], 0.25, 13);
  x.fillStyle = 'rgba(20,18,26,0.3)'; x.fillRect(s / 2 - 3, s / 2 - 3, 6, 6);
  return tex(c);
}

// ---------- decals ----------
export function blobTex() {
  const [c, x] = canvas(16, 16); x.fillStyle = 'rgba(20,10,40,0.45)';
  x.beginPath(); x.ellipse(8, 8, 7, 7, 0, 0, Math.PI * 2); x.fill(); return tex(c);
}
export function glowTex() {
  // smooth radial falloff (no hard rings), filtered so it stays soft at high resolution
  const [c, x] = canvas(64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(255,255,255,0.15)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = tex(c); t.magFilter = t.minFilter = THREE.LinearFilter; return t;
}
export function bloodTex() {
  const [c, x] = canvas(16, 16); const r = mulberry32(14);
  for (let i = 0; i < 9; i++) { x.fillStyle = i % 2 ? '#8c1c1c' : '#a52424'; x.beginPath(); x.arc(8 + (r() - 0.5) * 7, 8 + (r() - 0.5) * 7, 1.5 + r() * 2.5, 0, Math.PI * 2); x.fill(); }
  return tex(c);
}
// headlight throw: two narrow cones that merge into one soft pool ahead of the car.
// Canvas top = at the bumper, bottom = far ahead.
export function beamTex() {
  const W = 64, Hh = 128, [c, x] = canvas(W, Hh);
  const img = x.createImageData(W, Hh);
  for (let py = 0; py < Hh; py++) {
    const t = py / Hh;
    for (let px = 0; px < W; px++) {
      let v = 0;
      for (const lx of [22, 42]) {
        const hw = 2 + t * 22, lat = Math.abs(px + 0.5 - lx) / hw;
        if (lat < 1) v = Math.max(v, (1 - lat) * (1 - lat));
      }
      // fade in just past the bumper, fade out smoothly toward the end
      v *= Math.min(1, t / 0.08) * Math.pow(1 - t, 2.2);
      const k = (py * W + px) * 4;
      img.data[k] = 255; img.data[k + 1] = 240; img.data[k + 2] = 205; img.data[k + 3] = Math.min(1, v) * 255;
    }
  }
  x.putImageData(img, 0, 0);
  const t = tex(c); t.magFilter = t.minFilter = THREE.LinearFilter; return t;
}
