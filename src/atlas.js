// Full island chart. All navigation uses world coordinates, so the point
// under the mouse stays put through zoom and pins survive viewport changes.
import { G, anchorPos, clamp } from './engine.js';
import { W } from './world.js';
import { ramps } from './driving.js';

const canvas = document.getElementById('bigmap'), ctx = canvas.getContext('2d');
const panel = document.getElementById('routeInfo');
const categories = [
  ['*', 'All places', '#fff1cc'], ['!', 'Jobs', '#ffd457'], ['»', 'Stunt jumps', '#ff748f'],
  ['R', 'Race & rides', '#78e8ff'], ['W', 'Garages', '#ff9e5b'], ['G', 'Gun shops', '#d5b2ff'],
  ['H', 'Home & health', '#76f5ba'], ['$', 'Money', '#83d994'], ['F', 'Food & shops', '#ffca86'],
  ['♪', 'Nightlife', '#ff8bcc'], ['?', 'Landmarks', '#a9bde8'],
];
const shops = {
  AUTO: 4, GUNS: 5, SAFEHOUSE: 6, PHARMACY: 6, BANK: 7, CASINO: 7,
  DINER: 8, TACOS: 8, PIZZA: 8, BURGERS: 8, DONUTS: 8, CAFE: 8, MARKET: 8,
  'GAS MART': 8, LIQUOR: 8, SURF: 8, BOUTIQUE: 8, BAR: 9, KARAOKE: 9, CLUB: 9,
};

let background, pixel, unit, route, drawPin, scale, centre, zoom, filter, drag, hover;
let marks = [];
const buttons = categories.map(([symbol, name, colour], i) => {
  const b = document.createElement('button');
  const icon = document.createElement('b');
  icon.textContent = symbol; icon.style.background = colour;
  b.append(icon, name);
  document.getElementById('filters').append(b);
  b.onclick = () => { filter = filter === i ? 0 : i; hover = null; fit(); draw(); };
  return b;
});

function locations() {
  const list = [];
  function add(p, group, name, symbol = categories[group][0], colour = categories[group][2]) {
    if (p && (!filter || filter === group)) list.push({ x: p.x, z: p.z, group, name, symbol, colour });
  }
  for (const b of G.blips) {
    if (b.t === '$') add(b, 7, 'Your business', '$', b.c);
    else add(b, 1, b.t === '!' ? 'Story phone' : b.t === 'J' ? 'Job phone' : 'Objective', b.t || '!', b.c);
  }
  for (const r of ramps) {
    const record = G.stats.jumps?.[r.id];
    add(r, 2, r.name + (record ? ' · ' + record + ' m' : ''), '»', record ? '#86f4b2' : undefined);
  }
  const l = W.landmarks;
  add(l.circuit, 3, 'North Head Raceway');
  for (const c of G.craft) if (c !== G.playerCraft) add(c, 3, c.name, c.type === 'speedboat' ? 'B' : 'H+');
  add(l.hospital, 6, 'Hospital', '+');
  add(l.police, 10, 'Police station', 'P');
  add(l.pier, 10, 'The pier'); add(l.islet, 10, 'Offshore islet'); add(l.lighthouse, 10, 'Lighthouse');
  for (const d of W.doors) {
    const name = d.it.name;
    if (shops[name]) add(d, shops[name], name, name === 'PHARMACY' ? '+' : undefined);
  }
  return list;
}

function fit() {
  const l = W.land;
  zoom = 1;
  centre = { x: (l.minX + l.maxX) / 2, z: (l.minZ + l.maxZ) / 2 };
}
function project(x, z) {
  return [canvas.width / 2 + (x - centre.x) * scale, canvas.height / 2 - 12 + (z - centre.z) * scale];
}
function world(x, y) {
  return { x: centre.x + (x - canvas.width / 2) / scale, z: centre.z + (y + 12 - canvas.height / 2) / scale };
}
function label(text, x, y, color = '#fff9df', size = 12) {
  ctx.font = '900 ' + size + 'px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#111327dd'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
}
function draw() {
  if (!background) return;
  const width = canvas.parentElement.clientWidth, height = canvas.parentElement.clientHeight;
  if (width !== canvas.width || height !== canvas.height) { canvas.width = width; canvas.height = height; }
  scale = Math.max(0.1, Math.min((width - 36) / background.width, (height - 48) / background.height)) * unit * zoom;
  const l = W.land, pl = anchorPos();
  centre.x = clamp(centre.x, l.minX, l.maxX); centre.z = clamp(centre.z, l.minZ, l.maxZ);
  const [ox, oy] = project(0, 0), [px, py] = pixel(0, 0), factor = scale / unit;
  const ocean = ctx.createLinearGradient(0, 0, 0, height);
  ocean.addColorStop(0, '#10304a'); ocean.addColorStop(1, '#176178');
  ctx.fillStyle = ocean; ctx.fillRect(0, 0, width, height);
  const step = 100 * scale;
  ctx.fillStyle = '#8eced51a';
  for (let x = ox % step; x < width; x += step) ctx.fillRect(x, 0, 1, height);
  for (let y = oy % step; y < height; y += step) ctx.fillRect(0, y, width, 1);
  ctx.imageSmoothingEnabled = zoom < 2;
  ctx.drawImage(background, ox - px * factor, oy - py * factor, background.width * factor, background.height * factor);
  if (G.search) {
    ctx.fillStyle = '#ff304033'; ctx.strokeStyle = '#ff415f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(...project(G.search.x, G.search.z), G.search.r * scale, 0, 7); ctx.fill(); ctx.stroke();
  }
  route(ctx, G.gps, project, 4);
  marks = [];
  const [cx, cy] = project(pl.x, pl.z);
  for (const m of locations()) {
    const [u, v] = project(m.x, m.z);
    if (u < 0 || u > width || v < 0 || v > height - 35) continue;
    if (!filter && ![1, 2].includes(m.group) && Math.hypot(cx - u, cy - v) < 19) continue;
    if (marks.some(q => Math.hypot(q.u - u, q.v - v) < 20)) continue;
    if (!filter && m.group === 8 && zoom < 1.5) continue;
    marks.push({ ...m, u, v });
  }
  const labels = [];
  for (const d of G.districts) {
    const [x, y] = project(d.x, d.z), half = d.name.length * 3.7 + 4;
    for (const offset of [0, -18, 18, -34, 34]) {
      const v = y + offset;
      if (Math.abs(cx - x) < half + 10 && Math.abs(cy - v) < 16) continue;
      if (marks.some(m => Math.abs(m.u - x) < half + 9 && Math.abs(m.v - v) < 17)) continue;
      if (labels.some(m => Math.abs(m.x - x) < half + m.half && Math.abs(m.v - v) < 16)) continue;
      label(d.name, x, v, '#fff9df', 12); labels.push({ x, v, half }); break;
    }
  }
  for (const m of marks) {
    const r = hover?.name === m.name && hover.x === m.x && hover.z === m.z ? 12 : 9;
    ctx.fillStyle = '#111327'; ctx.beginPath(); ctx.arc(m.u, m.v, r + 2, 0, 7); ctx.fill();
    ctx.fillStyle = m.colour; ctx.beginPath(); ctx.arc(m.u, m.v, r, 0, 7); ctx.fill();
    ctx.fillStyle = '#111327'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 ' + (m.symbol.length > 1 ? 11 : 15) + 'px monospace';
    ctx.fillText(m.symbol, m.u, m.v + 0.5);
  }
  const wp = G.waypoint;
  if (wp && !wp.job) drawPin(ctx, ...project(wp.x, wp.z), 10);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI - (pl.a ?? G.player.yaw));
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#120c1c'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 5); ctx.lineTo(-8, 9); ctx.closePath();
  ctx.stroke(); ctx.fill(); ctx.restore();
  if (hover) {
    const half = hover.name.length * 4.1 + 10;
    label(hover.name.toUpperCase(), clamp(hover.u, half, width - half), hover.v < 50 ? hover.v + 28 : hover.v - 26, '#fff4b2', 13);
  }
  label('N', 30, 22); label('▲', 30, 40, '#ffd457', 17);
  const bar = scale > 2 ? 25 : 100;
  ctx.fillStyle = '#fff'; ctx.fillRect(18, height - 58, bar * scale, 2);
  label(bar + ' m', 18 + bar * scale / 2, height - 70);
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === filter)));
  const target = hover || wp;
  const small = document.createElement('small'), span = document.createElement('span');
  small.textContent = hover ? 'CLICK TO PIN' : wp ? 'DESTINATION' : 'STUNT RAMPS';
  span.textContent = target ? Math.round(Math.hypot(pl.x - target.x, pl.z - target.z)) + ' m away' : filter === 2 ? 'Hit the arrows at speed and land 6 m or more' : 'Land a jump to mark it';
  panel.replaceChildren(small, target ? target.name || (target.job ? 'Objective' : 'Waypoint') : Object.keys(G.stats.jumps || {}).length + ' / ' + ramps.length + ' cleared', span);
}

function zoomAt(x, y, amount) {
  const before = world(x, y), old = zoom;
  zoom = clamp(zoom * amount, 1, 6);
  centre.x += (before.x - centre.x) * (1 - old / zoom);
  centre.z += (before.z - centre.z) * (1 - old / zoom);
  if (zoom === 1) fit();
  hover = null; draw();
}
const nearest = (x, y) => marks.find(m => Math.hypot(m.u - x, m.v - y) <= 12);
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  zoomAt(e.offsetX, e.offsetY, Math.exp(-clamp(e.deltaY, -160, 160) * 0.003));
}, { passive: false });
canvas.onpointerdown = e => {
  if (e.button === 2) { G.fn.mapPin(null); hover = null; draw(); return; }
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.offsetX, y: e.offsetY, start: { ...centre }, moved: false };
};
canvas.onpointermove = e => {
  const x = e.offsetX, y = e.offsetY;
  if (drag) {
    const dx = x - drag.x, dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true; hover = null; canvas.style.cursor = 'grabbing';
    centre = { x: drag.start.x - dx / scale, z: drag.start.z - dy / scale };
    draw();
  } else {
    const next = nearest(x, y);
    if (!next && !hover || next && next.u === hover?.u && next.v === hover?.v) return;
    hover = next; canvas.style.cursor = hover ? 'pointer' : 'crosshair'; draw();
  }
};
canvas.onpointerup = e => {
  if (!drag || e.button !== 0) return;
  if (!drag.moved) {
    const x = e.offsetX, y = e.offsetY, m = nearest(x, y);
    G.fn.mapPin(m ? { x: m.x, z: m.z, name: m.name } : world(x, y));
  }
  drag = hover = null; canvas.style.cursor = 'crosshair'; draw();
};
canvas.onpointercancel = () => { drag = null; canvas.style.cursor = 'crosshair'; };
canvas.onpointerleave = () => { if (!drag && hover) { hover = null; draw(); } };
for (const button of document.querySelectorAll('[data-map]')) button.onclick = () => {
  const action = button.dataset.map;
  hover = null;
  if (action === 'close') { G.fn.mapClose(); return; }
  if (action === 'fit') fit();
  else if (action === 'me') { const p = anchorPos(); centre = { x: p.x, z: p.z }; zoom = 3; }
  else { zoomAt(canvas.width / 2, canvas.height / 2 - 12, action === 'in' ? 1.5 : 1 / 1.5); return; }
  draw();
};
export const atlas = {
  open(bg, toPixel, px, drawRoute, pin) {
    background = bg; pixel = toPixel; unit = px; route = drawRoute; drawPin = pin;
    filter = 0; fit(); draw();
  },
  close() { drag = hover = background = null; canvas.style.cursor = 'crosshair'; },
  draw,
};
