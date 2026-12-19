// Glue: input, player control, population around the player, day/night, main loop.
import { THREE, G, renderer, scene, camera, resize, updateCamera, view, VIEW_H, render, decayShake, updateParticles, updateTracers, updateFlash, updateRings, particle, sun, hemi, placeSun, initAudio, sfx, say, clamp, lerp, pick, playerPos } from './engine.js';
import { pilotOn, pilotOff, pilotDrive, pilotPath, planPark, drivePark } from './autopilot.js';
import { updateAudio, setVolume, vol, STATIONS } from './audio.js';
import { bark, bubble, updateBarks } from './barks.js';
import { updateJobs, jobPrompt, bizPrompt, failJob, jobEvent, jobActive, storyInfo } from './jobs.js';
import { W, buildWorld, pointInBuilding, setNight, updateWorld, neighbor, roadRoute, nearestNode, lineOfSight, groundY, shoreDist } from './world.js';
import { Car, TYPES, randomType, aiInit, placeOnEdge, aiDrive, leaveSpot, laneAt, updateDebris, removeCar, HEAD_MAT } from './vehicles.js';
import { Ped, WEAPONS, shoot, punch, panicAt, spawnPedNear, drawPeople, throwGrenade, updateGrenades } from './people.js';
import { wanted, crime, crimeAt, clearWanted, updatePolice, copThink, roadblock, resetPolice, spawnRaid } from './police.js';
import { makeOutfit, copOutfit, playerOutfit, begin as beginChars, end as endChars, updateGibs, drawGibs } from './chars.js';
import { updateStunts } from './stunts.js';
import { ramps } from './driving.js';
import { gunSpread } from './ballistics.js';
import { sight, muzzleHeight, updateRounds } from './gunfire.js';
import { trigger, ROLL_COOLDOWN } from './handling.js';
import * as HUD from './hud.js';
import { buildInterior, destroyInterior, animateInterior, shop } from './interiors.js';
import { anchorPos } from './engine.js';
import { updateSea } from './sea.js';
import { spawnCraft, nearbyCraft, boardCraft, leaveCraft, updateCraft, resetCraft } from './craft.js';
import { spawnGrid, startCircuitRace, circuitControls, circuitRivalInput, updateCircuit } from './circuit-race.js';
import { CIRCUIT_NAME, inCircuitRect } from './circuit-map.js';
import { hasSave, readSave, writeSave, applySave, clearSave, ago } from './save.js';

resize();
addEventListener('resize', resize);
buildWorld();
spawnCraft();
spawnGrid();

// ---------- parked cars ----------
function parkedCar(s, type) {
  const c = new Car(type || (Math.random() < 0.6 ? randomType() : pick(['sedan', 'compact', 'pickup'])), s.x, s.z, s.a);
  aiInit(c, 11); c.ai.mode = 'parked'; c.ai.spot = s.from ? s : null; c.sleep = true; c.sync();
  if (type === 'police') c.isCopUnit = false;
  if (s.from) s.car = c;
  return c;
}
for (const s of W.lotSpots) if (Math.random() < 0.75) parkedCar(s, s.type);
for (const s of W.spots) if (Math.random() < 0.2 && !G.cars.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 5)) parkedCar(s);

// Keep a few distinctive models findable even on a quiet traffic seed.
for (const [type, x, z] of [['supercar', W.xs[7], W.zs[2]], ['ev', W.xs[5], W.zs[3]],
  ['beater', W.xs[2], W.zs[5]], ['suv', W.xs[8], W.zs[6]], ['muscle', W.xs[3], W.zs[4]]]) {
  const s = W.spots.filter((p) => !G.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 5))
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  if (s) parkedCar(s, type);
}

// ---------- player ----------
const home = W.blocks.find((b) => b.type === 'shops' && b.cj0 === W.MAINJ - 1 && b.ci0 === 3) || W.blocks[0];
const SPAWN = { x: home.cx - 6, z: home.maxZ - 1.6 };
G.player = new Ped(playerOutfit(), SPAWN.x, SPAWN.z, { player: true, hp: 100 });
G.player.yaw = Math.PI;
G.weapon = 0;
G.ammo = [0, 48, 0, 0, 0, 0]; // reserve
G.mag = [0, 12, 0, 0, 0, 0]; G.bloom = 0; G.reloadT = 0; G.hitMark = null;
G.cash = 150; G.interior = null; G.drunk = 0;
G.owned = [true, true, false, false, false, false]; G.armor = 0; G.style = 0; G.myCars = [];
G.stats = { earned: 0, spent: 0, kills: 0, carsSold: 0, stars: 0, playT: 0 };
G.fn.wantedStars = () => wanted.stars;
// the house nearest the start is yours
{
  let best = null, bd = 1e9;
  for (const p of W.pois) if (p.it && p.it.type === 'house') { const d = Math.hypot(p.x - SPAWN.x, p.z - SPAWN.z); if (d < bd) { bd = d; best = p; } }
  if (best) { best.it.safe = true; best.it.name = 'SAFEHOUSE'; W.safehouse = best; }
}
W.doors = W.pois.filter((p) => p.it);
// ---------- money and shops ----------
function pay(n) { if (G.cash >= n) { G.cash -= n; G.stats.spent += n; HUD.cashDelta(-n); return true; } HUD.toast(`Not enough cash ($${n})`, 1.4); sfx('door'); return false; }
function earn(n) { if (n <= 0) return; G.cash += n; G.stats.earned += n; HUD.cashDelta(n); }
G.fn.earn = earn; G.fn.pay = pay; G.fn.event = jobEvent; G.fn.crimeAt = crimeAt;
function equip(w) { if (G.owned[w]) { if (w !== G.weapon) { G.weapon = w; G.reloadT = G.buffer = G.bloom = G.focus = 0; sfx('door', undefined, undefined, 0.3, 1.8); } } else HUD.toast(`You don't own a ${WEAPONS[w].name} yet. Gun shops sell them`, 1.6); }
shop.pay = pay;
shop.give = (n) => earn(n);
shop.owns = (w) => !!G.owned[w];
shop.giveWeapon = (w) => { G.owned[w] = true; G.mag[w] = WEAPONS[w].mag; G.ammo[w] += WEAPONS[w].mag * 2; sfx('reload'); };
shop.armor = () => G.armor;
shop.setArmor = (v) => { G.armor = v; };
shop.outfit = (i) => { G.style = i + 1; G.player.o = playerOutfit(G.style); };
// park one of your cars at the kerb nearest your home (used when loading a save)
shop.buyCarFree = (type, color) => {
  if (!TYPES[type]) return false;
  const h = W.safehouse || G.player; let best = null, bd = 1e9;
  for (const s of W.spots) { if (s.car && G.cars.includes(s.car)) continue; const d = Math.hypot(s.x - h.x, s.z - h.z); if (d < bd && !G.cars.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 4)) { bd = d; best = s; } }
  if (!best) return false;
  const c = new Car(type, best.x, best.z, best.a, color); aiInit(c, 11); c.ai.mode = 'parked'; c.sleep = true; c.sync(); c.mine = true; best.car = c;
  return true;
};
shop.buyCar = (type, price) => {
  if (!TYPES[type]) return false;
  const door = G.interior ? G.interior.door : G.player;
  let best = null, bd = 1e9;
  for (const s of W.spots) { if (s.car && G.cars.includes(s.car)) continue; const d = Math.hypot(s.x - door.x, s.z - door.z); if (d < bd && !G.cars.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 4)) { bd = d; best = s; } }
  if (!best || bd > 60) { HUD.toast('No room at the kerb right now', 1.4); return false; }
  if (!pay(price)) return false;
  const color = PAINT[(Math.random() * PAINT.length) | 0];
  const c = new Car(type, best.x, best.z, best.a, color); aiInit(c, 11); c.ai.mode = 'parked'; c.sleep = true; c.sync(); c.mine = true; best.car = c;
  G.myCars.push({ type, color }); if (G.myCars.length > 3) G.myCars.shift();
  G.fn.save && G.fn.save(true);
  return true;
};
shop.heal = (n) => { const p = G.player; p.hp = Math.min(p.maxHp, p.hp + n); };
shop.toast = (m, t) => HUD.toast(m, t);
shop.crime = (pts) => crime(pts, G.player.x, G.player.z, true);
shop.sleep = () => {
  const p = G.player; p.hp = p.maxHp;
  if (G.tod > 20 || G.tod < 6) G.tod = 8; else G.tod = (G.tod + 8) % 24;
  clearWanted(); resetPolice();
  HUD.toast('You slept it off. Health restored, heat gone. Game saved', 2.5); sfx('star');
  setTimeout(() => saveGame(true), 100);
};
{
  // a pink sports car waiting at the curb
  let best = null, bd = 1e9;
  for (const s of W.spots) { const d = Math.hypot(s.x - SPAWN.x - 4, s.z - SPAWN.z - 4); if (d < bd) { bd = d; best = s; } }
  for (const c of [...G.cars]) if (Math.hypot(c.x - best.x, c.z - best.z) < 6) { if (c.ai && c.ai.spot) c.ai.spot.car = null; removeCar(c); }
  const c = new Car('sports', best.x, best.z, best.a, '#ff3d8b'); aiInit(c, 11); c.ai.mode = 'parked'; c.sleep = true; c.sync();
  best.car = c;
}

// ---------- traffic & pedestrians around the player ----------
const N_TRAFFIC = 34, N_PEDS = 60;
function spawnTraffic(rmin, rmax) {
  const pp = G.playerCar || G.player;
  for (let k = 0; k < 20; k++) {
    const n = W.nodes[(Math.random() * W.nodes.length) | 0];
    const dirs = ['E', 'W', 'N', 'S'].map((d) => neighbor(n, d)).filter(Boolean);
    if (!dirs.length) continue;
    const m = dirs[(Math.random() * dirs.length) | 0];
    const len = Math.hypot(m.x - n.x, m.z - n.z);
    const t = W.RW / 2 + 4 + Math.random() * (len - W.RW - 14);
    const p = laneAt(n, m, t);
    const d = Math.hypot(p.x - pp.x, p.z - pp.z);
    if (d < rmin || d > rmax) continue;
    if (G.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 9)) continue;
    const c = new Car(randomType(), p.x, p.z, 0);
    aiInit(c, 12.5 + Math.random() * 3); placeOnEdge(c, n, m, t);
    c.driver = 'ai'; c.occ = makeOutfit();
    const sp = 6 + Math.random() * 4; c.vx = Math.sin(c.a) * sp; c.vz = Math.cos(c.a) * sp;
    return c;
  }
  return null;
}
for (let k = 0; k < N_TRAFFIC; k++) spawnTraffic(12, 150);
for (let k = 0; k < N_PEDS; k++) {
  const p = spawnPedNear(SPAWN.x, SPAWN.z, 6, 100);
  // start some people part-way along their walk so the streets look busy right away
  if (p && p.route && Math.random() < 0.5) {
    p.ri = Math.floor(Math.random() * Math.max(1, p.route.length - 1));
    const w = p.route[p.ri];
    if (w && !pointInBuilding(w.x, w.z) && !w.cross) { p.x = w.x; p.z = w.z; } else p.ri = 0;
  }
}

// ---------- hooks used by other modules ----------
G.fn.crime = (pts, x, z, vsCop) => crime(pts, x, z, vsCop);
G.fn.toast = (m, t) => HUD.toast(m, t);
G.fn.copThink = copThink;
G.fn.leaveSpot = leaveSpot;
G.fn.exitCar = (instant) => exitCar(instant);
// point beside a car: s = -1 driver side (left), +1 passenger side
function sideOf(car, s = -1) { const fx = Math.sin(car.a), fz = Math.cos(car.a), r = car.T.w / 2 + 0.8; return { x: car.x - fz * s * r, z: car.z + fx * s * r }; }
G.fn.ejectAll = (car, dead) => {
  const list = [];
  if (car.driver === 'ai' || car.occ) list.push({ o: car.occ || makeOutfit(), cop: false });
  if (car.cops > 0 || car.driver === 'cop') for (let k = 0; k < Math.max(1, car.cops); k++) list.push({ o: copOutfit(), cop: true });
  list.forEach((e, k) => {
    const pos = sideOf(car, k % 2 ? 1 : -1);
    if (pointInBuilding(pos.x, pos.z)) { pos.x = car.x; pos.z = car.z; }
    const p = new Ped(e.o, pos.x, pos.z, { cop: e.cop });
    if (e.cop) { p.gunType = 1; p.copCar = null; }
    if (dead) { p.blast(car.x, car.z, 0.95, car.lastHitBy || null); p.bleed = 6; }
  });
  car.cops = 0; car.occ = null;
};
G.fn.carParked = (car) => {
  const s = car.ai.spot;
  const pos = sideOf(car, 1);
  const p = new Ped(car.occ || makeOutfit(), pos.x, pos.z);
  car.occ = null;
  p.ownCar = car;
  if (s && s.poi) p.setDest(s.poi); else p.pickDest();
  sfx('door', car.x, car.z);
};
// after a knock, some drivers pull over and get out to have it out with you
G.fn.fenderBender = (car, f) => { if (car.driver === 'ai' && car.ai && !car.keep && f < 17 && !wanted.stars && Math.random() < 0.5) { car.ai.rage = 1.1; sfx('horn', car.x, car.z); } };
function driverOut(car, state) {
  const pos = sideOf(car, -1); if (pointInBuilding(pos.x, pos.z)) return null;
  const q = new Ped(car.occ || makeOutfit(), pos.x, pos.z); car.occ = null; car.driver = null; car.ai.mode = 'parked'; car.ai.rage = 0; sfx('door', car.x, car.z);
  if (state === 'confront') { q.state = 'confront'; q.stateT = 4 + Math.random() * 4; q.ownCar = car; bark(q, 'angry', 1); } else q.panic(G.player.x, G.player.z, true);
  return q;
}
G.fn.carShot = (car, dmg) => {
  if (car.driver !== 'ai' || car.keep) return; const r = Math.random();
  if (r < dmg * 0.0045) { car.driver = null; car.deadOcc = car.occ || makeOutfit(); car.occ = null; if (car.ai) car.ai.mode = 'abandoned'; for (let k = 0; k < 5; k++) setTimeout(() => sfx('horn', car.x, car.z, 0.8, 0.98), k * 330); crime(30, car.x, car.z); }
  else if (r < 0.2 && car.speed < 7) driverOut(car, 'flee');
};
G.fn.playerDied = () => { if (G.state === 'play') { failJob('You were killed'); sfx('fail'); G.surrender = false; G.state = 'dead'; G.stateT = 0; HUD.center('YOU DIED'); G.timeScale = 0.5; } };
G.fn.busted = () => { if (G.state === 'play') { G.gaveUp = G.surrender; G.surrender = false; failJob('You were arrested'); G.state = 'busted'; G.stateT = 0; HUD.center('ARRESTED'); if (G.playerCar) exitCar(true); leaveCraft(true); } };

function respawn(where) {
  if (G.playerCar) exitCar(true);
  leaveCraft(true);
  for (const craft of G.craft) resetCraft(craft);
  const old = G.player;
  old.isPlayer = false; // the old body stays where it fell
  if (!old.dead) old.remove(); HUD.dialog(null); G.station = G.station || 0;
  if (G.interior) leaveInterior(true);
  G.player = new Ped(playerOutfit(), where.x, where.z, { player: true, hp: 100 });
  clearWanted(); resetPolice(); G.arrest = 0; G.timeScale = 1; G.reloadT = G.bloom = G.focus = 0; G.hitMark = G.incoming = null; clearInput(); stopAuto();
  for (const c of [...G.cars]) if (c.isCopUnit && c.ai && c.ai.mode === 'pursuit') removeCar(c);
  for (const q of [...G.peds]) if (q.isCop && !q.dead) q.remove();
  HUD.center('');
  G.state = 'play';
}

// ---------- input ----------
function clearInput() {
  G.keys = {}; G.pressed = {}; G.buffer = 0;
  G.mouse.focus = G.mouse.down = G.mouse.clicked = false;
}
addEventListener('keydown', (e) => {
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if ((HUD.isPaused() || HUD.mapOpen) && !['KeyM', 'Escape'].includes(e.code)) return;
  if (!G.keys[e.code]) G.pressed[e.code] = true;
  G.keys[e.code] = true;
  if (e.code === 'KeyM' && G.state === 'play' && !HUD.isPaused()) { closeWheel(); HUD.showBigMap(!HUD.mapOpen); clearInput(); }
  else if (e.code === 'Escape' && HUD.mapOpen) { HUD.showBigMap(false); clearInput(); }
  else if (e.code === 'Escape' && G.state !== 'title') setPause(!HUD.isPaused());
});
addEventListener('resize', () => { if (HUD.mapOpen) HUD.drawBigMap(); });
addEventListener('keyup', (e) => { G.keys[e.code] = false; if (e.code === 'Tab') closeWheel(); });
addEventListener('blur', () => { closeWheel(); clearInput(); });
addEventListener('mousemove', (e) => { G.mouse.sx = e.clientX; G.mouse.sy = e.clientY; });
G.fn.mapClose = () => { HUD.showBigMap(false); clearInput(); };
G.fn.mapPin = (point) => {
  G.waypoint = point;
  if (point) {
    if (G.autodrive === 'escape') G.autodrive = 'auto';
    sfx('star');
  } else if (G.autodrive && G.autodrive !== 'fast') {
    if (wanted.stars) G.autodrive = 'escape';
    else stopAuto();
  }
  updateGps();
};
addEventListener('mousedown', (e) => {
  if (HUD.mapOpen) return;
  if (G.state !== 'play' || HUD.isPaused() || wheelOpen) return;
  G.mouse.sx = e.clientX; G.mouse.sy = e.clientY;
  if (e.button === 2) G.mouse.focus = true;
  if (e.button === 0) { G.mouse.down = true; G.mouse.clicked = true; }
});
addEventListener('mouseup', (e) => { if (e.button === 0) G.mouse.down = false; if (e.button === 2) G.mouse.focus = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (G.state !== 'play' || HUD.isPaused() || HUD.mapOpen || wheelOpen) return;
  let w = G.weapon;
  do { w = (w + (e.deltaY > 0 ? 1 : 5)) % 6; } while (!G.owned[w] && w !== G.weapon);
  equip(w);
});
const K = (c) => !!G.keys[c];

let wheelOpen = false, wheelSel = -1;
function closeWheel() { if (!wheelOpen) return; wheelOpen = false; HUD.showWheel(false); G.timeScale = 1; if (wheelSel >= 0) equip(wheelSel); }

// ---------- title, pause, saving ----------
// destructive buttons need a second click within 3 seconds
function armed(b, msg) {
  if (b.dataset.armed) return true;
  const txt = b.textContent; b.dataset.armed = '1'; b.textContent = msg;
  setTimeout(() => { delete b.dataset.armed; b.textContent = txt; }, 3000);
  return false;
}
function startGame(cont) {
  if (G.state !== 'title') return;
  const t = document.getElementById('title'); t.classList.add('gone'); setTimeout(() => (t.style.display = 'none'), 750); if (document.activeElement) document.activeElement.blur();
  G.tod = startTod; view.h = VIEW_H + 6;
  document.getElementById('hud').style.display = 'block';
  clearInput(); initAudio(); G.state = 'play'; document.body.classList.add('playing');
  if (cont && applySave(G, readSave())) {
    G.player.o = playerOutfit(G.style);
    // wake up at home, with your cars parked outside
    const h = W.safehouse; if (h) { G.player.x = h.x + Math.sin(h.face) * 1.5; G.player.z = h.z + Math.cos(h.face) * 1.5; }
    const mine = [...G.myCars]; G.myCars = [];
    for (const mc of mine) { const ok = shop.buyCarFree(mc.type, mc.color); if (ok) G.myCars.push(mc); }
    HUD.toast('Welcome back. You wake up at home', 3);
  } else HUD.toast('Welcome to Sunfall Key. Follow the arrow: somebody is ringing for you', 5);
}
// The title plays over the real city: traffic, people and police carry on at sunset
// while the camera drifts along the Main Strip.
const startTod = G.tod, calm = matchMedia('(prefers-reduced-motion: reduce)').matches; G.tod = 17.6;
const tBtns = [...document.querySelectorAll('#tmenu button')];
function titlePanel(id) { for (const p of document.querySelectorAll('.tpanel')) p.classList.toggle('open', p.id === id && !p.classList.contains('open')); for (const b of tBtns) b.classList.toggle('on', !!b.dataset.panel && document.getElementById(b.dataset.panel).classList.contains('open')); }
for (const b of tBtns) {
  b.addEventListener('mouseenter', () => b.focus());
  b.addEventListener('click', () => {
    if (b.dataset.panel) titlePanel(b.dataset.panel);
    else if (b.dataset.act === 'continue') startGame(true);
    else { if (hasSave() && !armed(b, 'ERASE SAVE? PRESS AGAIN')) return; clearSave(); startGame(false); }
  });
}
addEventListener('keydown', (e) => {
  if (G.state !== 'title') return; const L = tBtns.filter((b) => !b.hidden), i = L.indexOf(document.activeElement), d = e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : e.code === 'ArrowUp' || e.code === 'KeyW' ? -1 : 0;
  if (d) L[i < 0 ? 0 : (i + d + L.length) % L.length].focus(); else if (e.code === 'Space' && i >= 0) L[i].click(); else if (e.code === 'Escape') titlePanel(null);
});
{
  const s = readSave(), btn = document.getElementById('btncontinue'), st = (s && s.stats) || {};
  btn.hidden = !s; if (s) document.getElementById('titlenote').textContent = `$${(s.cash | 0).toLocaleString('en-US')} · story ${(s.prog && s.prog.story) || 0}/${storyInfo().of} · ${Math.floor((st.playT || 0) / 60)} min · saved ${ago(s.at)}`;
  tBtns.find((b) => !b.hidden).focus();
  // a reload asked for by the pause menu skips the title screen
  const auto = sessionStorage.getItem('sunfall-autostart'); sessionStorage.removeItem('sunfall-autostart');
  if (auto) setTimeout(() => startGame(auto === 'continue'), 50);
}
function saveGame(quiet) {
  if (G.state !== 'play' || G.player.dead) return false;
  const ok = writeSave(G); if (ok) { HUD.savedFlash(); if (!quiet) HUD.toast('Game saved', 1.4); }
  return ok;
}
G.fn.save = saveGame;
function statsHtml() {
  const st = G.stats, mins = Math.floor(st.playT / 60);
  const row = (a, b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
  const guns = WEAPONS.filter((w, i) => i && G.owned[i]).map((w) => w.name).join(', ') || 'none';
  return `<h3>STATS</h3>${row('Cash', '$' + G.cash)}${row('Earned', '$' + st.earned)}${row('Spent', '$' + st.spent)}${row('Story', `${storyInfo().n} / ${storyInfo().of}`)}${row('Jobs done', G.prog.done)}${row('Businesses', Object.keys(G.prog.biz).join(', ') || 'none')}${row('Cars sold', st.carsSold)}${row('Stunt ramps', Object.keys(st.jumps || {}).length + ' / ' + ramps.length)}${row('Longest jump', Math.max(0, ...Object.values(st.jumps || {})) + ' m')}${row('Best chain', st.bestChain || 0)}${row('Highest wanted', '★'.repeat(st.stars) || '-')}${row('Guns', guns)}${row('Cars owned', G.myCars.map((c) => c.type).join(', ') || 'none')}${row('Time played', mins + ' min')}`;
}
function setPause(on) {
  if (on) closeWheel();
  const s = readSave();
  HUD.showPause(on, statsHtml(), s ? `Last save: ${ago(s.at)}` : 'No save yet');
  document.body.classList.toggle('paused', on);
  clearInput();
}
for (const b of document.querySelectorAll('#pause button')) b.addEventListener('click', () => {
  const a = b.dataset.act;
  if (a === 'resume') setPause(false);
  else if (a === 'save') { if (G.state !== 'play') { HUD.toast("Can't save right now", 1.2); return; } if (wanted.stars > 0) { HUD.toast('Lose the cops before saving', 1.6); return; } saveGame(); setPause(true); }
  else if (a === 'load') { if (!hasSave()) return; sessionStorage.setItem('sunfall-autostart', 'continue'); location.reload(); }
  else if (a === 'new') { if (!armed(b, 'ERASE SAVE? CLICK AGAIN')) return; clearSave(); sessionStorage.setItem('sunfall-autostart', 'new'); location.reload(); }
});
const sliders = [...document.querySelectorAll('input[data-vol]')];
for (const i of sliders) { const k = i.dataset.vol; i.value = vol[k] * 100; i.addEventListener('input', () => { setVolume(k, i.value / 100); for (const o of sliders) if (o.dataset.vol === k) o.value = i.value; }); i.addEventListener('mousedown', (e) => e.stopPropagation()); }
const goreOptions = document.querySelectorAll('[data-gore]');
try { G.gore = localStorage.getItem('sunfall-gore') !== 'off'; } catch { /* private mode */ }
for (const option of goreOptions) {
  option.checked = G.gore;
  option.onchange = () => {
    G.gore = option.checked;
    for (const o of goreOptions) o.checked = G.gore;
    try { localStorage.setItem('sunfall-gore', G.gore ? 'on' : 'off'); } catch { /* private mode */ }
  };
}
let autosaveT = 90;
function autosave(dt) {
  G.stats.playT += dt; G.stats.stars = Math.max(G.stats.stars, wanted.stars);
  autosaveT -= dt;
  if (autosaveT <= 0 && G.state === 'play' && !wanted.stars && !G.interior && !G.player.dead) { autosaveT = 90; saveGame(true); }
}

const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2), ndc = new THREE.Vector2();
function updateAim() {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((G.mouse.sx - r.left) / r.width) * 2 - 1, -((G.mouse.sy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  plane.constant = -(G.player.y + (WEAPONS[G.weapon].thrown ? 0 : muzzleHeight));
  ray.ray.intersectPlane(plane, G.mouse.aim);
}

// ---------- player ----------
function nearestCar(maxD) {
  let best = null, bd = maxD;
  for (const c of G.cars) { if (c.wreck || c.fire > 0) continue; const d = Math.hypot(c.x - G.player.x, c.z - G.player.z) - c.T.len * 0.3; if (d < bd) { bd = d; best = c; } }
  return best;
}
function enterCar(c) {
  const p = G.player;
  if (c.driver === 'ai') {
    const pos = sideOf(c, -1);
    const q = new Ped(c.occ || makeOutfit(), pos.x, pos.z);
    c.occ = null;
    sfx('punch', q.x, q.z, 0.7); q.goDown(-Math.cos(c.a) * -4.5, Math.sin(c.a) * -4.5, 0.7); q.bled = false;
    if (q.rag) bark(q, 'surrender'); else if (q.tough) { q.state = 'fight'; q.target = p; } else q.panic(p.x, p.z, true);
    crime(14, c.x, c.z); HUD.toast('Carjacked!', 1.5);
  } else if (c.driver === 'cop' || c.cops > 0) {
    for (let k = 0; k < Math.max(1, c.cops); k++) { const pos = sideOf(c, k ? 1 : -1); const q = new Ped(copOutfit(), pos.x, pos.z, { cop: true }); q.gunType = 1; q.hurt(4, p.x, p.z, null, 'punch'); }
    c.cops = 0; crime(70, c.x, c.z, true);
  } else if (c.T.police) crime(30, c.x, c.z, true);
  if (c.ai) { if (c.ai.spot) c.ai.spot.car = null; c.ai.spot = null; c.ai.mode = 'player'; c.ai.direct = null; }
  if (c.deadOcc) { const pos = sideOf(c, -1), q = new Ped(c.deadOcc, pos.x, pos.z); c.deadOcc = null; q.die(null, -Math.cos(c.a), Math.sin(c.a), 'bullet', 10); q.looted = true; }
  G.surrender = false; if (G.station) HUD.radio(STATIONS[G.station]);
  c.driver = 'player'; c.siren = false; c.sleep = false; c.isCopUnit = false;
  for (const q of G.peds) if (q.ownCar === c) q.ownCar = null;
  G.playerCar = c; p.inCar = c; p.aiming = false;
  sfx('door');
  startCircuitRace(c);
}
G.fn.afterExit = (c) => { stopAuto(c); if (c.park) cancelPark(c); parkMarker.visible = false; if (c.ai) c.ai.mode = 'abandoned'; };
function exitCar(instant) {
  const c = G.playerCar, p = G.player; if (!c) return;
  if (!instant && (c.speed > 8 || c.hop)) return;
  let pos = sideOf(c, -1);
  if (pointInBuilding(pos.x, pos.z)) pos = sideOf(c, 1);
  p.x = pos.x; p.z = pos.z; p.vx = c.vx * 0.3; p.vz = c.vz * 0.3; p.yaw = c.a;
  p.inCar = null; c.driver = null; G.playerCar = null; stopAuto(c); if (c.park) cancelPark(c); parkMarker.visible = false;
  if (c.ai) c.ai.mode = 'abandoned';
  sfx('door');
}
// ---------- interiors ----------
function enterInterior(poi) {
  if (G.interior) return;
  closeWheel();
  const room = buildInterior(poi);
  G.interior = room;
  const p = G.player;
  p.x = room.entryW.x; p.z = room.entryW.z; p.vx = p.vz = 0; p.yaw = Math.PI;
  camTarget.set(p.x, 0, p.z - 2);
  sfx('door');
  if (room.hot && wanted.stars > 0) room.raidT = 1.5;
  else if (wanted.stars >= 2) room.raidT = 10;
  HUD.toast(room.name, 1.4);
}
function leaveInterior(silent) {
  const room = G.interior; if (!room) return;
  destroyInterior(room);
  G.interior = null;
  const p = G.player;
  p.x = room.door.x; p.z = room.door.z; p.vx = p.vz = 0; p.yaw = room.poi.face;
  // raid cops that were inside are gone with the room
  for (const q of [...G.peds]) if (q.raid) q.remove();
  camTarget.set(p.x, 0, p.z);
  if (!silent) sfx('door');
}
function updateInterior(dt) {
  const room = G.interior; if (!room) return;
  if (room.raidT !== undefined && wanted.stars >= 1) {
    room.raidT -= dt;
    if (room.raidT <= 0) { spawnRaid(room, Math.min(4, 1 + wanted.stars)); room.raidT = 30; }
  }
}
// ---------- pickups: cash and ammo dropped by the dead ----------
const pickups = [];
const PK_GEO = new THREE.BoxGeometry(0.55, 0.12, 0.35);
const PK_MAT = { cash: new THREE.MeshBasicMaterial({ color: '#4fd16b' }), ammo: new THREE.MeshBasicMaterial({ color: '#e0b040' }), gun: new THREE.MeshBasicMaterial({ color: '#7fd1ff' }) };
function dropLoot(q) {
  q.looted = true;
  if (q.isPlayer || q.interiorNpc && Math.random() < 0.5) return;
  let kind = q.isCop || Math.random() < 0.2 ? 'ammo' : 'cash';
  if (q.isCop && q.gunType > 1 && !G.owned[q.gunType]) kind = 'gun';
  if (kind === 'cash' && Math.random() < 0.35) return;
  const m = new THREE.Mesh(PK_GEO, PK_MAT[kind]); m.position.set(q.x + 0.5, 0.5, q.z + 0.3); scene.add(m);
  pickups.push({ m, kind, x: q.x + 0.5, z: q.z + 0.3, amt: kind === 'cash' ? 5 + ((Math.random() * 55) | 0) : kind === 'gun' ? q.gunType : 1, t: 60 });
}
function updatePickups(dt) {
  for (const q of G.peds) if (q.dead && !q.looted) dropLoot(q);
  const pp = G.playerCar || G.player;
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i]; k.t -= dt;
    k.m.rotation.y += dt * 3; k.m.position.y = 0.5 + Math.sin(G.time * 4 + i) * 0.15;
    const take = G.state === 'play' && !G.playerCraft && Math.hypot(pp.x - k.x, pp.z - k.z) < (G.playerCar ? 2.2 : 1.3);
    if (take) {
      if (k.kind === 'cash') earn(k.amt);
      else if (k.kind === 'gun') { shop.giveWeapon(k.amt); HUD.toast(`Picked up a ${WEAPONS[k.amt].name}!`, 1.6); }
      else { const own = [1, 2, 3, 4].filter((w) => G.owned[w]); const w = own[(Math.random() * own.length) | 0] || 1; G.ammo[w] += [0, 12, 30, 6, 25][w]; HUD.toast(`+${WEAPONS[w].name} ammo`, 0.8); }
      sfx(k.kind === 'cash' ? 'cash' : 'reload', undefined, undefined, 0.7);
    }
    if (take || k.t <= 0) { scene.remove(k.m); pickups.splice(i, 1); }
  }
}
// ---------- garage: drive into an AUTO shop's door to repair and respray ----------
function garageNear(c) {
  for (const d of W.doors) if (d.it.name === 'AUTO' && Math.hypot(d.x - c.x, d.z - c.z) < 6) return d;
  return null;
}
// what a chop shop will pay: by model, less the damage
const CAR_VALUE = { compact: 180, sedan: 320, pickup: 300, van: 260, sports: 900, police: 0, swat: 0 };
function carValue(c) { return Math.round((c.T.value ?? CAR_VALUE[c.type] ?? 200) * (0.3 + 0.7 * Math.max(0, c.hp / c.maxHp)) / 10) * 10; }
const PAINT = ['#e63946', '#f1faee', '#1d3557', '#ffb703', '#2a9d8f', '#111111', '#ff3d8b', '#8ecae6', '#6a994e'];
// ---------- districts ----------
function districtOf(b) {
  if (!b) return null;
  const i = b.ci0, j = b.cj0;
  if (j >= 3 && j <= 4) return 'MAIN STRIP';
  if (b.type === 'park' && i === 2 && j === 1) return 'CENTRAL PARK';
  if (j <= 1 && i <= 2) return 'PORTSIDE';
  if (j <= 2 && i >= 4 && i <= 6) return 'DOWNTOWN';
  if (j <= 2 && i >= 7) return 'PALM HEIGHTS';
  if (j <= 2) return 'OLD TOWN';
  if (i >= 8) return 'DOCKYARDS';
  if (i <= 3) return 'WESTSIDE';
  return 'SOUTHSIDE';
}
function districtAt(x, z) {
  if (inCircuitRect(W.circuit.site, x, z)) return CIRCUIT_NAME.toUpperCase();
  const L = W.land;
  if (z > W.zs[W.NZ - 1] + 10 && z < L.maxZ + 20) return 'SUNSET BEACH';
  if (x > W.grid.x1 && z > W.docks[1].z0 - 18 && z < W.docks[3].z1 + 18) return 'THE MARINA';
  return districtOf(W.blocks.find((b) => x > b.minX - 8 && x < b.maxX + 8 && z > b.minZ - 8 && z < b.maxZ + 8));
}
{
  const acc = {};
  for (const b of W.blocks) { const n = districtOf(b); (acc[n] = acc[n] || []).push(b); }
  G.districts = Object.entries(acc).map(([name, bs]) => ({ name, x: bs.reduce((s, b) => s + b.cx, 0) / bs.length, z: bs.reduce((s, b) => s + b.cz, 0) / bs.length }));
  G.districts.push({ name: 'SUNSET BEACH', x: 0, z: W.beach.z1 - 7 }, { name: 'THE MARINA', x: W.docks[2].x1 + 14, z: W.docks[2].z1 },
    { name: 'NORTH HEAD', x: W.circuit.grid.x + 14, z: W.circuit.grid.z - 33 });
}
let districtT = 0, lastDistrict = null;
function updateDistrict(dt) {
  districtT -= dt; if (districtT > 0 || G.interior) return; districtT = 0.5;
  const pp = playerPos(), d = districtAt(pp.x, pp.z);
  if (d && d !== lastDistrict) { lastDistrict = d; HUD.district(d); }
}

// ---------- GPS, autodrive, auto-park ----------
G.waypoint = null; G.gps = []; G.autodrive = false;
let gpsT = 0;
function updateGps() {
  const c = G.playerCar;
  if (G.autodrive && c) {
    const path = pilotPath(c);
    G.gps = path ? [{ x: c.x, z: c.z }, ...path] : [];
    return;
  }
  if (!G.waypoint) { G.gps = []; return; }
  const pp = anchorPos(), wp = G.waypoint;
  if (G.playerCraft) { G.gps = [pp, wp]; return; }
  if (wp.job && !G.autodrive && Math.hypot(pp.x - wp.x, pp.z - wp.z) < 14) { G.gps = []; return; }
  if (!HUD.mapOpen && !G.autodrive && Math.hypot(pp.x - wp.x, pp.z - wp.z) < (c ? 8 : 2.5)) { HUD.toast('Arrived', 2); G.waypoint = null; G.gps = []; return; }
  if (!c && Math.hypot(pp.x - wp.x, pp.z - wp.z) < 50 && lineOfSight(pp.x, pp.z, wp.x, wp.z)) {
    G.gps = [pp, wp]; return;
  }
  const pts = roadRoute(nearestNode(pp.x, pp.z), null, nearestNode(wp.x, wp.z));
  G.gps = pts ? [{ x: pp.x, z: pp.z }, ...pts, { x: wp.x, z: wp.z }] : [];
}
function startAuto(fast = false) {
  const c = G.playerCar;
  if (!G.waypoint && !wanted.stars && !fast) { HUD.toast('Set a waypoint on the map (M), or press V for a fast drive', 2); return; }
  if (c.park) cancelPark(c);
  if (!c.ai) aiInit(c, 16); c.ai.mode = 'player';
  pilotOn(c);
  G.autodrive = fast ? 'fast' : G.waypoint ? 'auto' : 'escape';
  HUD.toast(wanted.stars ? 'GETAWAY AUTODRIVE' : fast ? 'FAST AUTODRIVE' : 'Autodrive on', 2.4);
  updateGps();
}
function stopAuto(car = G.playerCar) {
  if (G.autodrive) G.gps = [];
  G.autodrive = false;
  pilotOff(car);
}
// ---------- auto-park ----------
// Finds the nearest bay that is really empty, works out a manoeuvre into it (see
// autopilot.js) and drives it. Press P while still rolling, or from down the street.
function spotFree(s, c) {
  if (s.car && s.car !== c && G.cars.includes(s.car)) return false; // someone is on the way to it
  const fx = Math.sin(s.a), fz = Math.cos(s.a);
  for (const o of G.cars) {
    if (o === c || Math.abs(o.x - s.x) > 6 || Math.abs(o.z - s.z) > 6) continue;
    const dx = o.x - s.x, dz = o.z - s.z;
    if (Math.abs(dx * fx + dz * fz) < (o.T.len + c.T.len) / 2 - 0.3 && Math.abs(dx * fz - dz * fx) < (o.T.w + c.T.w) / 2 - 0.15) return false;
  }
  for (const p of G.peds) if (!p.dead && !p.inCar && !p.inside && !p.isPlayer && Math.hypot(p.x - s.x, p.z - s.z) < 1.8) return false;
  return !pointInBuilding(s.x, s.z);
}
let parkScanT = 0, parkCand = null;
function freeBays(c, r) {
  const fx = Math.sin(c.a), fz = Math.cos(c.a), out = [];
  for (const L of [W.spots, W.lotSpots]) for (const s of L) { const dx = s.x - c.x, dz = s.z - c.z, d = Math.hypot(dx, dz); if (d > r || !spotFree(s, c)) continue; out.push({ s, d: d + ((dx * fx + dz * fz) < -3 ? 9 : 0) + (s.from && Math.cos(s.a - c.a) < 0 ? 12 : 0) }); } // ahead of us and facing our way first
  return out.sort((a, b) => a.d - b.d).map((o) => o.s);
}
function findPark(c) {
  parkScanT -= 1 / 60; if (parkScanT > 0) return parkCand && spotFree(parkCand, c) ? parkCand : null;
  parkScanT = 0.25; return (parkCand = freeBays(c, 45)[0] || null);
}
// green outline showing which bay auto-park will use
const parkMarker = (() => {
  const cv = document.createElement('canvas'); cv.width = 16; cv.height = 32; const x = cv.getContext('2d');
  x.fillStyle = 'rgba(93,255,138,0.18)'; x.fillRect(0, 0, 16, 32); x.fillStyle = 'rgba(93,255,138,1)';
  x.fillRect(0, 0, 16, 2); x.fillRect(0, 30, 16, 2); x.fillRect(0, 0, 2, 32); x.fillRect(14, 0, 2, 32);
  x.fillRect(6, 3, 4, 2); x.fillRect(5, 5, 6, 1); // little arrow showing which way the nose goes
  const t = new THREE.CanvasTexture(cv); t.magFilter = t.minFilter = THREE.NearestFilter;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.renderOrder = 6; m.visible = false; scene.add(m); return m;
})();
function showMarker(s, c) {
  if (!s) { parkMarker.visible = false; return; }
  parkMarker.visible = true; parkMarker.position.set(s.x, groundY(s.x, s.z) + 0.05, s.z); parkMarker.rotation.y = s.a + Math.PI;
  parkMarker.scale.set(c.T.w + 0.5, 1, c.T.len + 0.6);
  parkMarker.material.opacity = 0.6 + 0.4 * Math.sin(G.time * 6);
}
const parkIn = { thr: 0, steer: 0, hb: false };
function startPark(c, s) { stopAuto(); c.park = { phase: 'brake', spot: s, wait: 0, t: 0, tries: 0 }; if (s.from) s.car = c; parkCand = null; }
function cancelPark(c, msg) { if (c.park && c.park.spot.car === c) c.park.spot.car = null; c.park = null; pilotOff(c); if (msg) HUD.toast(msg, 1.4); }
function takeBay(c, s) { const P = c.park; if (P.spot.car === c) P.spot.car = null; P.spot = s; if (s.from) s.car = c; }
// runs the whole job: brake, plan, (drive closer if need be), manoeuvre in. True while it has the wheel
function updatePark(c, dt) {
  const P = c.park; P.t += dt;
  if (P.t > 25) { cancelPark(c, "Couldn't park here"); return false; }
  if (P.phase === 'brake') {
    if (c.speed > 1.2) { parkIn.thr = c.fwdSpeed > 0 ? -1 : 1; parkIn.steer = 0; parkIn.hb = true; c.step(dt, parkIn); return true; }
    // try the closest few bays and take whichever is quickest to get into
    let best = null, n = 0; for (const s of freeBays(c, 17)) { if (n++ > 3 || (best && n > 2)) break; const plan = planPark(c, s); if (plan && (!best || plan.cost < best.plan.cost)) best = { s, plan }; }
    if (best) { takeBay(c, best.s); Object.assign(P, { phase: 'go', legs: best.plan.legs, goal: best.plan.goal, li: 0, s: 0, v: 0, wait: 0 }); return true; }
    const far = freeBays(c, 60).filter((s) => s.from && Math.hypot(s.x - c.x, s.z - c.z) > 9)[P.tries]; if (!far || P.tries++ > 2) { cancelPark(c, 'No way into a bay from here'); return false; }
    takeBay(c, far); P.phase = 'near'; pilotOn(c); return true;
  }
  if (P.phase === 'near') { // too far off: drive up alongside first
    const s = P.spot, d = Math.hypot(s.x - c.x, s.z - c.z); if (!spotFree(s, c)) { P.phase = 'brake'; return true; }
    const i = pilotDrive(c, { x: s.x + Math.sin(s.a) * 5, z: s.z + Math.cos(s.a) * 5 }, dt, true); if (i) { if (d < 14) i.thr = Math.min(i.thr, c.speed > 9 ? -1 : 0.5); c.step(dt, i); } if (d < 8.5 || c.pilot.arrived) { pilotOff(c); P.phase = 'brake'; } return true;
  }
  const r = drivePark(c, P, dt);
  if (r === 'wait') { P.wait += dt; if (P.wait > 2) { P.phase = 'brake'; P.wait = 0; } } else P.wait = 0;
  if (r === 'done') { c.x = P.goal.x; c.z = P.goal.z; c.a = P.goal.a; c.spotRef = P.spot; c.park = null; HUD.toast('Parked', 1.2); sfx('door'); return false; }
  return true;
}
const pin = { thr: 0, steer: 0, hb: false };
function throttle() { return Number(K('KeyW') || K('ArrowUp')) - Number(K('KeyS') || K('ArrowDown')); }
function steering() { return Number(K('KeyA') || K('ArrowLeft')) - Number(K('KeyD') || K('ArrowRight')); }
function playerControl(dt) {
  const p = G.player;
  G.promptText = '';
  if (G.pressed.KeyQ && p.inCar) { G.station = ((G.station || 0) + 1) % STATIONS.length; HUD.radio(STATIONS[G.station]); sfx('empty'); }
  G.aimHot = G.headAim = false;
  const w = WEAPONS[G.weapon];
  const focused = G.mouse.focus && w.pellets && !p.inCar && !p.rag && !p.swim && !p.evading && !wheelOpen;
  G.focus = p.inCar ? 0 : lerp(G.focus, focused ? 1 : 0, 1 - Math.exp(-dt * 16));
  G.bloom = Math.max(0, G.bloom - dt * (w.recovery || 0.3) * (w.auto && G.mouse.down ? 1 : 1.8));
  if (p.evading && p.swim) p.evading = false;
  if (p.evading) { updateRoll(dt, p); return; }
  // you patch yourself up a little, but only enough to limp on
  if (p.hp < 45 && !p.dead && G.time - (G.lastHurt || 0) > 7) p.hp = Math.min(45, p.hp + dt * 4);
  if (p.rag || p.upT > 0) { G.surrender = false; G.mouse.clicked = false; return; }
  const craft = G.playerCraft;
  if (craft) {
    if (G.pressed.KeyE && leaveCraft()) { updateGps(); return; }
    if (G.pressed.KeyT) G.tod = (G.tod + 2) % 24;
    const controls = craft.type === 'speedboat' ? 'W/S  throttle & reverse   A/D  steer   SPACE  brake   E  exit'
      : 'W/S  fly   A/D  turn   SPACE  climb   SHIFT  descend   E  exit';
    G.promptText = craft.noticeT > 0 ? craft.notice : controls;
    gpsT -= dt; if (gpsT <= 0) { gpsT = 0.5; updateGps(); }
    return;
  }
  if (G.pressed.KeyX && !G.playerCar && wanted.stars > 0) { G.surrender = !G.surrender; if (G.surrender) { equip(0); bubble(p, 'Okay! I give up!', 'scared'); } }
  if (G.surrender) {
    if (K('KeyW') || K('KeyA') || K('KeyS') || K('KeyD') || G.mouse.clicked || !wanted.stars) { G.surrender = false; p.state = 'walk'; } else { p.state = 'handsup'; p.vx = p.vz = 0; p.aiming = false; G.promptText = 'Hands up. Move to change your mind'; return; }
  } else if (p.state === 'handsup') p.state = 'walk';
  if (G.interior) animateInterior(G.interior, G.time);
  // what E would do right now: interact inside, enter a door, or use a car
  let door = null, ispot = null, ride = null, parkedCraft = null;
  if (G.interior) {
    let bd = 1.9;
    for (const sp of G.interior.spots) { const d = Math.hypot(sp.x - p.x, sp.z - p.z); if (d < bd && sp.label()) { bd = d; ispot = sp; } }
    if (Math.hypot(p.x - G.interior.exitW.x, p.z - G.interior.exitW.z) < 1.0 || p.z > G.interior.exitW.z + 0.3) { leaveInterior(); return; }
  } else if (!G.playerCar) {
    let bd = 2.0;
    for (const d0 of W.doors) { const d = Math.hypot(d0.x - p.x, d0.z - p.z); if (d < bd) { bd = d; door = d0; } }
    ride = nearestCar(3.4);
    parkedCraft = nearbyCraft(p);
    if (door && ride && Math.hypot(ride.x - p.x, ride.z - p.z) - ride.T.len * 0.3 < bd) door = null;
  }
  // someone standing there with their hands up, or a phone that wants answering
  const held = !G.playerCar && G.weapon > 0 && G.peds.find((q) => q.state === 'handsup' && !q.isPlayer && !q.robbed && Math.hypot(q.x - p.x, q.z - p.z) < 2.6);
  const call = jobPrompt();
  if (G.pressed.KeyE && call) { call.act(); G.pressed.KeyE = false; }
  else if (G.pressed.KeyE && held) { held.robbed = true; const n = 8 + ((Math.random() * 70) | 0); earn(n); sfx('cash'); bark(held, 'surrender', 1); crime(10, held.x, held.z); G.pressed.KeyE = false; }
  if (G.pressed.KeyE) {
    if (ispot) ispot.act();
    else if (door) { enterInterior(door); return; }
    else if (G.playerCar) exitCar(false);
    else if (parkedCraft) { closeWheel(); boardCraft(parkedCraft); updateGps(); return; }
    else if (ride) enterCar(ride);
  }
  if (call) G.promptText = call.label;
  else if (held) G.promptText = 'E  rob them';
  else if (ispot) G.promptText = ispot.label();
  else if (door) G.promptText = `E  enter ${door.it.name}${bizPrompt(door)}`;
  if (G.pressed.Digit1) equip(0); if (G.pressed.Digit2) equip(1); if (G.pressed.Digit3) equip(2); if (G.pressed.Digit4) equip(3); if (G.pressed.Digit5) equip(4); if (G.pressed.Digit6) equip(5);
  if (G.pressed.Tab && K('Tab') && !wheelOpen) { wheelOpen = true; G.mouse.down = G.mouse.focus = false; HUD.showWheel(true); G.timeScale = 0.2; }
  if (wheelOpen) {
    wheelSel = HUD.wheelPick(G.mouse.sx - innerWidth / 2, G.mouse.sy - innerHeight / 2);
    HUD.drawWheel(wheelSel < 0 ? G.weapon : wheelSel);
  }
  if (G.pressed.KeyH && G.playerCar) { sfx('horn'); panicAt(G.playerCar.x, G.playerCar.z, 10); }
  if (G.pressed.KeyT) G.tod = (G.tod + 2) % 24;

  gpsT -= dt; if (gpsT <= 0) { gpsT = 0.5; updateGps(); }
  if (G.playerCar) {
    const c = G.playerCar;
    pin.thr = throttle();
    pin.steer = steering();
    pin.hb = K('Space');
    const manual = pin.thr || pin.steer || pin.hb;
    const track = circuitControls(c, dt, manual);
    if (track) {
      if (c.park) cancelPark(c);
      if (G.autodrive || c.pilot) stopAuto(c);
      if (track.input !== null) {
        const input = track.input || pin;
        pin.thr = input.thr;
        c.step(dt, input);
      }
      parkMarker.visible = false;
      G.promptText = track.prompt;
      p.x = c.x; p.z = c.z; p.vx = p.vz = 0;
      return;
    }
    if (c.spotRef && Math.hypot(c.x - c.spotRef.x, c.z - c.spotRef.z) > 4) { if (c.spotRef.car === c) c.spotRef.car = null; c.spotRef = null; }
    if (G.pressed.KeyG || G.pressed.KeyV) {
      const fast = !!G.pressed.KeyV;
      if (G.autodrive && (!fast || G.autodrive === 'fast')) { stopAuto(); HUD.toast('Autodrive off', 1.2); }
      else startAuto(fast);
    }
    if (c.park && manual) cancelPark(c, 'Auto-park cancelled');
    if (G.autodrive && (manual || c.wreck)) { stopAuto(); HUD.toast('Autodrive off', 1.2); }
    let input = pin, parking = false, cand = null;
    if (c.park) { parking = updatePark(c, dt); showMarker(c.park ? c.park.spot : null, c); }
    else if (G.autodrive) {
      const destination = G.autodrive === 'escape' ? null : G.waypoint;
      if (c.fire > 0) { stopAuto(); HUD.toast('The car is on fire: get out!', 2.5); }
      else if (!destination && !wanted.stars && G.autodrive !== 'fast') {
        const escaped = c.pilot.fast;
        stopAuto();
        if (escaped) { input = pin; pin.thr = c.speed > 1.5 ? -Math.sign(c.fwdSpeed) : 0; pin.hb = c.speed < 1.5; HUD.toast('Lost the cops. Take the wheel', 2); }
      }
      else {
        const run = wanted.stars > 0 || G.autodrive === 'fast';
        if (c.pilot.fast === false && run && wanted.stars) HUD.toast('Police behind you. Getaway autodrive active', 2);
        input = pilotDrive(c, destination, dt, run, wanted.stars > 0);
        if (input) pin.thr = input.thr;
        else parking = true;
        if (c.pilot.arrived && destination) { stopAuto(); if (!destination.job) { HUD.toast('Arrived', 2); G.waypoint = null; } }
        if (G.autodrive) G.promptText = G.autodrive === 'fast' ? 'V / G  stop fast autodrive' : 'G  stop autodrive';
      }
    } else if (c.speed < 4 && garageNear(c)) {
      const val = carValue(c);
      G.promptText = c.mine ? 'F  repair & respray  $100' : `F  repair & respray  $100     H  sell car  $${val}`;
      if (G.pressed.KeyH && !c.mine && val > 0) {
        if (c.T.police) { HUD.toast("The garage won't touch a cop car", 1.6); }
        else { exitCar(true); earn(val); G.stats.carsSold++; HUD.toast(`Sold for $${val}. No questions asked`, 2); sfx('buy'); for (const s of W.spots) if (s.car === c) s.car = null; removeCar(c); return; }
      }
      if (G.pressed.KeyF && pay(100)) { c.hp = c.maxHp; c.fire = 0; c.fixBody(); sfx('buy'); c.mat.color.set(PAINT[(Math.random() * PAINT.length) | 0]); if (wanted.stars > 0 && wanted.stars < 3 && !wanted.seen) { clearWanted(); HUD.toast('Fixed, new paint, and the cops lost track of you', 2.4); } else HUD.toast('Good as new', 1.4); sfx('star'); }
    } else if (c.speed < 16 && !c.spotRef) {
      cand = findPark(c);
      if (cand) { if (c.speed < 8) G.promptText = 'P  auto-park'; if (G.pressed.KeyP && !c.hop) { startPark(c, cand); parking = updatePark(c, dt); } }
    }
    if (!c.park) showMarker(cand && c.speed < 8 ? cand : null, c);
    if (!G.promptText && !G.autodrive && !c.park) {
      if (wanted.stars) G.promptText = 'G  getaway autodrive';
      else if (G.waypoint) G.promptText = 'G  autodrive   V  fast autodrive';
    }
    if (!parking) c.step(dt, input);
    p.x = c.x; p.z = c.z; p.y = c.y + c.hop; p.vx = p.vz = 0;
    attacks(dt, p);
    return;
  }
  let mx = 0, mz = 0;
  if (K('KeyW') || K('ArrowUp')) mz -= 1; if (K('KeyS') || K('ArrowDown')) mz += 1;
  if (K('KeyA') || K('ArrowLeft')) mx -= 1; if (K('KeyD') || K('ArrowRight')) mx += 1;
  const run = K('ShiftLeft') || K('ShiftRight'), l = Math.hypot(mx, mz);
  if (G.pressed.Space && !G.pressed.KeyE && l && !wheelOpen && !p.swim && p.knockT <= 0 && !(p.rollReady > G.time)) {
    p.evading = true; p.rollPhase = 0; p.rollYaw = Math.atan2(mx, mz); p.rollReady = G.time + ROLL_COOLDOWN;
    p.aiming = false; p.punchT = p.recoil = 0; G.buffer = G.reloadT = 0;
    sfx('swing', p.x, p.z, 0.8, 0.65);
    updateRoll(dt, p);
    return;
  }
  const sp = p.swim ? (run ? 4.6 : 3.4) : lerp(run ? 11 : 6.2, 3.8, G.focus);
  if (p.knockT <= 0) {
    const tx = l ? (mx / l) * sp : 0, tz = l ? (mz / l) * sp : 0;
    const reversing = tx * p.vx + tz * p.vz < 0;
    const k = 1 - Math.exp(-dt * (p.swim ? 10 : !l ? 30 : reversing ? 26 : run ? 14 : 20));
    p.vx += (tx - p.vx) * k; p.vz += (tz - p.vz) * k;
  }
  p.aim = Math.atan2(G.mouse.aim.x - p.x, G.mouse.aim.z - p.z);
  p.gunType = G.weapon; p.aiming = G.weapon > 0 && !p.swim;
  if (!G.promptText && parkedCraft) G.promptText = 'E  board ' + parkedCraft.name;
  if (p.swim) return;
  if (ride && !G.promptText) {
    const name = ride.T.name ? ' ' + ride.T.name : '';
    G.promptText = Number.isInteger(ride.gridSlot) && !G.trackRace ? 'E  race in ' + (ride.T.name || 'this car') : ride.driver ? 'E  steal' + (name || ' car') : 'E  get in' + name;
  }
  attacks(dt, p);
}
function updateRoll(dt, p) {
  p.rollPhase = Math.min(1, p.rollPhase + dt / 0.34);
  const speed = 6 + 10 * Math.sin(Math.PI * p.rollPhase);
  p.vx = Math.sin(p.rollYaw) * speed; p.vz = Math.cos(p.rollYaw) * speed;
  p.evading = p.rollPhase < 1;
  p.cool = Math.max(0, (p.cool || 0) - dt);
  if (!p.evading) sfx('stepsoft', p.x, p.z, 1.5, 0.8);
}

function attacks(dt, p) {
  const w = WEAPONS[G.weapon], c = G.playerCar;
  const enabled = !wheelOpen && !HUD.mapOpen && (!c || !!w.pellets);
  const aim = enabled && w.pellets ? sight(p, G.mouse.aim, w) : null;
  G.aimHot = !!aim; G.headAim = aim?.zone === 'head';
  const action = trigger(G, p, w, dt, enabled);
  if (!action) return;
  if (action === 'reload' || action === 'shell') { sfx('reload', undefined, undefined, 1, w.shellLoad ? 1.35 : 1); return; }
  if (action === 'ready') { sfx('pump', undefined, undefined, 0.6, 1.4); return; }
  if (action === 'empty') { sfx('empty'); HUD.toast(w.thrown ? 'No grenades left' : 'Out of ammo', 1); return; }
  if (action === 'punch') {
    const hit = punch(p);
    if (hit && !hit.isCop && !hit.dead) crime(3, hit.x, hit.z);
  } else if (action === 'throw') {
    throwGrenade(p, G.mouse.aim.x, G.mouse.aim.z); wanted.shotT = G.time; crime(6, p.x, p.z);
  } else {
    p.aim = aim?.angle ?? Math.atan2(G.mouse.aim.x - p.x, G.mouse.aim.z - p.z);
    const spread = gunSpread(w, G.bloom, c ? c.speed : Math.hypot(p.vx, p.vz), !!c, G.focus);
    shoot(p, p.aim, { ...w, spread }, aim);
    wanted.shotT = G.time;
    crime(wanted.points < 12 ? 12 - wanted.points : 1, p.x, p.z);
    if (G.reloadT) sfx('reload');
    else if (G.mag[G.weapon] <= 3) sfx('empty', undefined, undefined, 1.2, 1.5);
  }
}

// ---------- population upkeep ----------
let upkeepT = 0;
function upkeep() {
  const pp = anchorPos();
  for (const q of [...G.peds]) {
    if (q.isPlayer || q.interiorNpc || q.raid || q.keep) continue;
    const d = Math.hypot(q.x - pp.x, q.z - pp.z);
    if (q.dead) { q.deadT = (q.deadT || 0) + 1; if ((q.deadT > 90 && d > 50) || d > 160) q.remove(); continue; }
    if (!q.isCop && d > 135 && !(q.ownCar && q.inside && d < 200)) q.remove();
  }
  const civ = G.peds.filter((q) => !q.isCop && !q.isPlayer && !q.dead && Math.hypot(q.x - pp.x, q.z - pp.z) < 110).length;
  for (let k = civ; k < N_PEDS && k < civ + 4; k++) spawnPedNear(pp.x, pp.z, 48, 100);
  let traffic = 0;
  for (const c of [...G.cars]) {
    const d = Math.hypot(c.x - pp.x, c.z - pp.z); if (c.keep) continue;
    if (c.driver === 'ai') { if (d > 190) removeCar(c); else if (d < 150) traffic++; }
    else if (c.wreck) { c.removeT = (c.removeT || 0) + 1; if (c.removeT > 60 && d > 90) removeCar(c); }
    else if (c.ai && c.ai.mode === 'abandoned' && d > 200) removeCar(c);
  }
  for (let k = traffic; k < N_TRAFFIC && k < traffic + 3; k++) spawnTraffic(70, 150);
}

// ---------- weather ----------
let wantRain = 0, rainT = 200 + Math.random() * 200;
function updateWeather(dt) {
  rainT -= dt; if (rainT <= 0) { wantRain = wantRain ? 0 : Math.random() < 0.5 ? 0.6 + Math.random() * 0.4 : 0; rainT = wantRain ? 80 + Math.random() * 90 : 150 + Math.random() * 240; }
  G.rain += clamp(wantRain - G.rain, -dt * 0.08, dt * 0.08);
  if (G.rain > 0.05 && !G.interior) for (let k = 0; k < 4; k++) if (Math.random() < G.rain * dt * 60) { const x = camTarget.x + (Math.random() - 0.5) * 60, z = camTarget.z + (Math.random() - 0.5) * 44; particle(x, groundY(x, z) + 0.08, z, 0, 1.5, 0, 0.16, 0.1, '#cfe4f2', { g: 9 }); }
}
G.fn.setRain = (v) => { wantRain = v; rainT = 120; };

// ---------- day / night ----------
const KEYS = [
  [0, '#0b0e2a', '#6070c0', 0.3, '#3a3a78', 0.55, 1],
  [5, '#0b0e2a', '#6070c0', 0.3, '#3a3a78', 0.55, 1],
  [6.4, '#f0a080', '#ffb08a', 0.9, '#8a6aa8', 0.7, 0.45],
  [8, '#8fd0f0', '#fff4dc', 1.7, '#a6a8e0', 0.85, 0],
  [17, '#8fd0f0', '#fff4dc', 1.7, '#a6a8e0', 0.85, 0],
  [18.6, '#ff9060', '#ffa060', 1.3, '#9a6a9a', 0.75, 0.15],
  [19.6, '#563a7a', '#c070a0', 0.6, '#5a4a8a', 0.6, 0.65],
  [21, '#0b0e2a', '#6070c0', 0.3, '#3a3a78', 0.55, 1],
  [24, '#0b0e2a', '#6070c0', 0.3, '#3a3a78', 0.55, 1],
];
const cA = new THREE.Color(), cB = new THREE.Color();
function lerpKey(idx, t) {
  let k = 0; while (KEYS[k + 1][0] < G.tod) k++;
  const a = KEYS[k], b = KEYS[k + 1], f = (G.tod - a[0]) / (b[0] - a[0]);
  if (typeof a[idx] === 'number') return lerp(a[idx], b[idx], f);
  return t.copy(cA.set(a[idx])).lerp(cB.set(b[idx]), f);
}
const RAIN_SUN = new THREE.Color('#b9c6d8'), RAIN_SKY = new THREE.Color('#55606e');
const tmpC = new THREE.Color(), tmpS = new THREE.Color(), tmpA = new THREE.Color(), sunDir = new THREE.Vector3();
function updateLighting(dt, target) {
  G.tod = (G.tod + dt * (24 / 1200)) % 24; // 20 minute day
  scene.background = lerpKey(1, tmpC);
  sun.color.copy(lerpKey(2, tmpS)); sun.intensity = lerpKey(3);
  hemi.color.copy(lerpKey(4, tmpA)); hemi.intensity = lerpKey(5);
  G.night = lerpKey(6);
  if (G.tod > 5.6 && G.tod < 18.9) {
    const th = ((G.tod - 5.6) / 13.3) * Math.PI;
    sunDir.set(Math.cos(th) * 0.8, Math.max(0.35, Math.sin(th)), 0.55);
  } else sunDir.set(-0.35, 0.85, 0.4);
  if (G.rain > 0) { const r = G.rain; sun.intensity *= 1 - 0.62 * r; hemi.intensity *= 1 - 0.12 * r; sun.color.lerp(RAIN_SUN, r * 0.7); scene.background.lerp(RAIN_SKY, r * 0.7); }
  if (G.interior) {
    // indoors: steady warm light from above, regardless of the time of day
    scene.background = tmpC.set('#120e18');
    sun.color.set('#fff1dc'); sun.intensity = 1.25; hemi.color.set('#fff6ea'); hemi.intensity = 1.35;
    sunDir.set(0.3, 1, 0.5);
  }
  sunDir.normalize();
  placeSun(target, sunDir);
  setNight(G.night);
  HEAD_MAT.opacity = G.night * 0.16; // faint visible beam; the spotlights do the real lighting
  updateHeadlights(target);
}
// ---------- real headlights ----------
// A fixed pool of spotlights is handed each frame to the cars nearest the camera with
// their lights on (yours first), so the road, walls and people ahead actually light up.
const HL_N = 6, HL = [];
for (let i = 0; i < HL_N; i++) {
  const l = new THREE.SpotLight('#fff1d6', 0, 30, 0.4, 0.75, 1.0);
  l.castShadow = false; scene.add(l); scene.add(l.target); HL.push(l);
}
function updateHeadlights(target) {
  const on = G.night > 0.15 && !G.interior;
  let used = 0;
  if (on) {
    const cand = [];
    for (const c of G.cars) {
      if (!c.head || !c.head.visible || c.sinking !== undefined) continue;
      const d = Math.hypot(c.x - target.x, c.z - target.z);
      if (d < 40) cand.push([c === G.playerCar ? -1 : d, c]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, c] of cand) {
      if (used >= HL_N) break;
      const l = HL[used++], fx = Math.sin(c.a), fz = Math.cos(c.a), mine = c === G.playerCar;
      // the light sits up and back inside the car so the throw is even, not a hot spot at the bumper
      l.position.set(c.x + fx * (c.T.len / 2 - 1.6), c.y + 2.4, c.z + fz * (c.T.len / 2 - 1.6));
      l.target.position.set(c.x + fx * 17, 0, c.z + fz * 17);
      l.target.updateMatrixWorld();
      l.intensity = G.night * (mine ? 120 : 80) * (c.wreck ? 0 : 1);
      l.distance = mine ? 34 : 26;
    }
  }
  for (let i = used; i < HL_N; i++) HL[i].intensity = 0;
}

// ---------- loop ----------
const camTarget = new THREE.Vector3(SPAWN.x, 0, SPAWN.z);
const look = new THREE.Vector3(); let titleT = 8, startT = 0;
let lastT = performance.now();
const STEP = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  const fdt = clamp((now - lastT) / 1000, 0, 0.1); lastT = now;
  if (HUD.mapOpen) { updateAudio(fdt, audioWorld()); return; }
  updateAim();
  if (G.state === 'title') { const n = Math.max(1, Math.ceil(fdt / STEP)); for (let i = 0; i < n; i++) tick(fdt / n); decayShake(fdt); }
  else if (!HUD.isPaused()) {
    // variable step split into <=1/60s pieces: no judder on 120Hz screens
    const frozen = Math.min(G.hitstop, fdt);
    G.hitstop -= frozen;
    if (frozen === fdt) { decayShake(fdt); updateAudio(fdt, audioWorld()); draw(fdt); return; }
    if (G.slowT > 0) G.slowT -= fdt;
    const total = (fdt - frozen) * G.timeScale * (G.slowT > 0 ? 0.35 : 1), n = Math.max(1, Math.ceil(total / STEP));
    for (let i = 0; i < n; i++) tick(total / n);
    decayShake(fdt);
  }
  updateAudio(fdt, audioWorld());
  draw(fdt);
}
const aw = {};
function audioWorld() { const a = anchorPos(); aw.paused = HUD.isPaused() || HUD.mapOpen; aw.throttle = pin.thr; aw.heli = G.heliPos; aw.shore = shoreDist(a.x, a.z); aw.rain = G.rain; return aw; }
function draw(fdt) {
  const c = G.playerCar || G.playerCraft;
  const fx = c ? c.x : G.player.x, fz = c ? c.z : G.player.z;
  // pull the camera back and look further ahead the faster you drive
  const sp = c ? c.speed : 0;
  const altitude = G.playerCraft?.type === 'helicopter' ? G.playerCraft.y : 0;
  const title = G.state === 'title', wantH = VIEW_H + (title ? 9 : clamp((sp - 8) * 0.42, 0, 17) + altitude * 0.46);
  const focus = !c && !title && !calm ? G.focus : 0;
  view.h += (wantH - view.h) * (1 - Math.exp(-fdt * (wantH > view.h ? 1.2 : 0.8)));
  if (G.hurtT > 0) G.hurtT -= fdt;
  if (c) {
    // Look through a bend without whipping the view around during a spin.
    const turn = G.playerCar && !c.hop ? clamp(c.av * 0.15, -0.24, 0.24) : 0;
    look.set(clamp((c.vx + c.vz * turn) * 0.44, -15, 15), 0, clamp((c.vz - c.vx * turn) * 0.44, -10, 10));
  }
  else {
    const lead = G.weapon ? 0.18 + focus * 0.15 : 0.08;
    look.set(clamp((G.mouse.aim.x - fx) * lead, -6, 6), 0, clamp((G.mouse.aim.z - fz) * lead, -4.5, 4.5));
  }
  if (title) { const d = districtAt(camTarget.x, camTarget.z), el = document.getElementById('tplace'); if (d && el.textContent !== d) el.textContent = d; titleT += calm ? 0 : fdt; camTarget.set(SPAWN.x - 14 + Math.sin(titleT * 0.045) * 46, 0, SPAWN.z + 7 + Math.sin(titleT * 0.071) * 5); view.h = wantH; }
  else {
    startT = Math.min(1, startT + fdt / 1.6); const k = 1 - Math.exp(-fdt * (1.5 + 4.5 * startT)); // a slow swoop down to the player when the game begins
    camTarget.x += (fx + look.x - camTarget.x) * k;
    camTarget.y += (altitude * 0.7 + (c?.jump ? c.hop * 0.45 : 0) - camTarget.y) * k;
    camTarget.z += (fz + look.z - camTarget.z) * k;
  }
  if (G.drunk > 0) { const k2 = Math.min(1, G.drunk / 4) * 1.2; camTarget.x += Math.sin(G.time * 1.3) * k2 * 0.05; camTarget.z += Math.cos(G.time * 0.9) * k2 * 0.05; }
  updateCamera(camTarget);
  // only cars near the view stay in the scene graph; the other few hundred cost nothing
  for (const o of G.cars) { const v = Math.abs(o.x - camTarget.x) < 66 && Math.abs(o.z - camTarget.z) < 58; if (v !== !!o.group.parent) { if (v) scene.add(o.group); else scene.remove(o.group); } }
  updateLighting(G.state === 'title' ? 0 : fdt * G.timeScale, camTarget);
  beginChars(); drawPeople(camTarget.x, camTarget.z, 40, 34); drawGibs(); endChars();
  if (G.state !== 'title') HUD.updateHUD(fdt);
  updateBarks(HUD.isPaused() ? 0 : fdt);
  render();
}
function tick(dt) {
  G.time += dt;
  if (G.state === 'play') playerControl(dt);
  else if (G.state === 'title') { G.pressed = {}; G.mouse.clicked = false; }
  else {
    G.stateT += dt;
    if (G.stateT > 4) {
      if (G.state === 'dead') { respawn(W.landmarks.hospital || SPAWN); const bill = Math.min(G.cash, 100); G.cash -= bill; if (bill) HUD.toast(`Hospital bill: $${bill}`, 2.5); }
      else { respawn(W.landmarks.police || SPAWN); G.ammo = G.ammo.map((a) => Math.floor(a / 2)); G.reloadT = 0; const fine = Math.floor(G.cash * (G.gaveUp ? 0.1 : 0.25)); G.cash -= fine; HUD.toast(`Fined $${fine}. Half your ammo was taken.`, 2.5); }
    }
    G.pressed = {}; G.mouse.clicked = false;
  }
  // anything moving fast near the player, for people to jump out of the way of
  const me = anchorPos(); G.fastCars = G.cars.filter((c) => !c.sleep && c.speed > 8 && Math.abs(c.x - me.x) < 45 && Math.abs(c.z - me.z) < 45);
  for (const car of G.cars) if (car.ai && car.ai.rage > 0 && car.driver === 'ai') { car.ai.rage -= dt; car.vx *= 1 - dt * 3; car.vz *= 1 - dt * 3; if (car.ai.rage <= 0 && car.speed < 5) driverOut(car, 'confront'); }
  for (const car of G.cars) {
    if (car.sleep && !car.driver) continue;
    if (car.driver === 'circuit') { const input = circuitRivalInput(car, dt); if (input) car.step(dt, input); }
    else if ((car.driver === 'ai' || car.driver === 'cop') && car.ai && car.ai.mode !== 'parked') car.step(dt, aiDrive(car, dt));
    else if (car.driver !== 'player') car.step(dt, pin0);
  }
  Car.collidePairs();
  updateStunts(dt);
  for (const car of [...G.cars]) { car.update(dt); car.sync(); }
  const piloting = G.state === 'play' && !!G.playerCraft;
  const space = piloting && K('Space'), shift = piloting && (K('ShiftLeft') || K('ShiftRight'));
  updateCraft(dt, piloting ? throttle() : 0, piloting ? steering() : 0, space, Number(space) - Number(shift));
  for (const p of [...G.peds]) p.update(dt);
  if (G.state !== 'title') updateCircuit(dt);
  updatePolice(dt); updateGrenades(dt); updateRings(dt); if (G.state !== 'title') { updateWeather(dt); updateJobs(dt); }
  updateInterior(dt); updatePickups(dt); if (G.state !== 'title') { updateDistrict(dt); updateSea(dt); autosave(dt); }
  if (G.drunk > 0) G.drunk -= dt;
  updateWorld(dt);
  updateTracers(dt); updateRounds(dt); updateParticles(dt); updateFlash(dt); updateDebris(dt); updateGibs(dt);
  upkeepT -= dt; if (upkeepT <= 0) { upkeepT = 1; upkeep(); }
  G.pressed = {}; G.mouse.clicked = false;
}
const pin0 = { thr: 0, steer: 0, hb: true };
requestAnimationFrame(frame);
window.G = G; // handy for debugging in the console
window.W = W;
window.__police = { wanted, roadblock };
window.__tick = (n = 1) => { for (let i = 0; i < n; i++) tick(STEP); };
window.__draw = () => draw(1 / 60);
