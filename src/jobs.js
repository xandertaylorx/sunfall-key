// Work. A ringing payphone is a job: a ten-part story for a handful of people who want
// the island back, plus endless freelance work. Every job is a list of small stages
// (go, steal, deliver, kill, wreck, race, escape...) run by one little machine.
// Businesses can be bought too, and pay you while you're out making trouble.
import { THREE, G, scene, sfx, say, clamp, pick, playerPos } from './engine.js';
import { W, nearestNode, roadRoute, neighbor, groundY, pointInBuilding } from './world.js';
import { Car, aiInit, placeOnEdge, planTo, removeCar } from './vehicles.js';
import { Ped } from './people.js';
import { makeOutfit } from './chars.js';
import { bark } from './barks.js';
import { wanted, crimeAt, clearWanted } from './police.js';
import * as HUD from './hud.js';

G.prog = { story: 0, done: 0, biz: {}, hours: 0 };
G.blips = []; G.clock = 0;

// ---------- places ----------
const here = () => (G.interior ? G.interior.door : playerPos());
const far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
function door(name, skip) { let best = null, bd = 1e9; const h = here(); for (const d of W.doors) if (d.it.name === name && d !== skip) { const q = far(d, h); if (q < bd) { bd = q; best = d; } } return best || W.doors[0]; }
// the kerb outside a door: somewhere a car can actually stop
function kerb(p) { let best = null, bd = 1e9; for (const s of W.spots) { const d = far(s, p); if (d < bd) { bd = d; best = s; } } return best ? { x: best.x - Math.cos(best.a) * -2.4, z: best.z + Math.sin(best.a) * -2.4, spot: best } : p; }
function someDoor(min, max, from = here()) { const ok = W.doors.filter((d) => { const q = far(d, from); return q > min && q < max && d.it.type !== 'house' && !/ROOM|TRAILER/.test(d.it.name); }); return ok.length ? pick(ok) : pick(W.doors); }
function someSpot(min, max) { const h = here(), ok = W.spots.filter((s) => { const q = far(s, h); return q > min && q < max && !G.cars.some((c) => far(c, s) < 6); }); return ok.length ? pick(ok) : pick(W.spots); }
function openGround(x, z, r) { for (let k = 0; k < 20; k++) { const a = Math.random() * 6.28, q = { x: x + Math.cos(a) * r * Math.sqrt(Math.random()), z: z + Math.sin(a) * r * Math.sqrt(Math.random()) }; if (!pointInBuilding(q.x, q.z)) return q; } return { x, z }; }

// ---------- the people you work for ----------
const CAST = { QUILL: '#ffd23f', DEZ: '#7dff8a', NINA: '#ff7ac6', CRANE: '#7fd1ff' };
const STORY = [
  { title: 'DIAL TONE', who: 'QUILL', pay: 250, intro: ["You're the new face on Main Strip. Good. New is useful.", "Name's Marlo Quill. I connect people who need things to people who need money.", "There's a car that belongs to a friend. Go and un-steal it."],
    stages: [{ t: 'steal', car: 'sedan', color: '#e9c46a', name: 'the yellow sedan' }, { t: 'deliver', to: 'AUTO', text: 'Bring it to the garage, in one piece', clean: true }], outro: ['Not a scratch. Well. Not many.'] },
  { title: 'HOT LUNCH', who: 'DEZ', pay: 350, intro: ["Dez here, from the garage. Quill says you drive like you've got somewhere to be.", "My cousin's tacos are getting cold. They are not tacos. Don't open the bag."],
    stages: [{ t: 'drops', n: 4, time: 34, text: 'Deliver the "tacos"' }], outro: ['Four happy customers. Nobody opened the bag, right?'] },
  { title: 'CLOSING TIME', who: 'NINA', pay: 500, intro: ["Nina Vale. I own the club. For now.", "A man named Augustin Roake wants every building on this island, and his boys have been scaring my regulars.", "They drink outside on their break. Make it a long break."],
    stages: [{ t: 'kill', n: 3, at: 'BAR', text: "Deal with Roake's crew", brawl: true }], outro: ['Quietest night in a month. Drinks are on me.'] },
  { title: 'RUBBER AND ROAD', who: 'DEZ', pay: 600, intro: ["Roake's driver thinks nobody can beat him across town.", "There's a pink slip and a lot of pride on the table. Take both."],
    stages: [{ t: 'race', n: 6, rivals: 3 }], outro: ['He cried. I saw it. Beautiful.'] },
  { title: 'PAPER TRAIL', who: 'QUILL', pay: 750, intro: ["Roake's accountant moves a ledger across town in a company van.", "Stop the van. I don't care how. I care very much that it stops."],
    stages: [{ t: 'wreck', car: 'van', color: '#15151a', name: "Roake's van" }, { t: 'lose', heat: 60, text: 'Lose the police' }], outro: ["Pages everywhere. One of them has the mayor's name on it."] },
  { title: 'BLUE FRIEND', who: 'CRANE', pay: 900, intro: ["Don't hang up. Sergeant Ida Crane. Yes, that kind of sergeant.", "My own captain is on Roake's payroll. I need something from the station car park that I can't be seen taking.", "It's white, it has lights on the roof, and the evidence is in the boot."],
    stages: [{ t: 'steal', car: 'police', name: 'the marked cruiser', heat: 70 }, { t: 'lose', text: 'Shake them off' }, { t: 'deliver', to: 'WAREHOUSE', text: 'Hide the cruiser at the warehouse' }], outro: ["We never spoke. You're quite good at this."] },
  { title: 'THREE PASSENGERS', who: 'NINA', pay: 1200, intro: ['My friends are making a withdrawal. The bank does not know this yet.', 'Be outside with the engine running and four doors.'],
    stages: [{ t: 'pickup', at: 'BANK', n: 3, text: 'Pick up the crew at the bank' }, { t: 'lose', heat: 160, text: 'Lose the police', car: true }, { t: 'arrive', to: 'CLUB', text: 'Drop the crew at the club', car: true }], outro: ['They loved you. One of them was sick in your glovebox.'] },
  { title: 'EVICTION NOTICE', who: 'DEZ', pay: 1500, intro: ["They burned my sign down last night. MY sign.", "Roake's keeping three trucks at the docks for his demolition crew. Let's do some demolition."],
    stages: [{ t: 'give', w: 5, n: 6, text: 'Dez left you something' }, { t: 'trucks', n: 3, at: 'WAREHOUSE', text: "Blow up Roake's trucks" }, { t: 'lose', text: 'Get clear of the police' }], outro: ["I'm getting a bigger sign. With a rocket on it."] },
  { title: 'NO SAINTS', who: 'CRANE', pay: 2000, intro: ["The captain sold us out. Roake knows your name, your car and your lunch order.", "He's meeting the captain's fixer right now, with guards. This ends the leak."],
    stages: [{ t: 'kill', n: 1, guards: 5, at: 'OFFICES', text: 'Take out the fixer' }, { t: 'lose', heat: 180, text: 'Disappear' }], outro: ['I filed it as a boating accident. Two miles inland.'] },
  { title: 'SUNFALL', who: 'QUILL', pay: 8000, intro: ["Every deed Roake ever stole sits in one vault, at his own bank.", "We take the deeds, the island gets its buildings back, and he gets a very bad morning.", "The whole force will come. Don't stop for anyone."],
    stages: [{ t: 'vault', at: 'BANK', text: "Crack Roake's vault" }, { t: 'lose', heat: 560, text: 'Escape the island-wide manhunt' }, { t: 'arrive', to: 'CLUB', text: 'Meet the others at the club' }], outro: ['Look at that sunrise. First one in years that nobody owns.', "The phone's going to keep ringing, you know. It always does."] },
];
// freelance work, dealt at random and paid by how much of it you've done
const FREELANCE = [
  () => ({ title: 'REPO', lines: ["Payments are three months late. Bring it in.", 'They parked it like it was paid for. Fetch.'], pay: 260, stages: [{ t: 'steal', car: pick(['sports', 'pickup', 'sedan', 'van']), name: 'the marked car' }, { t: 'deliver', to: 'AUTO', text: 'Deliver it to the garage', clean: true }] }),
  () => ({ title: 'COURIER', lines: ['Boxes. Addresses. A clock. You know how this works.', "If it's ticking, that's normal."], pay: 240, stages: [{ t: 'drops', n: 3 + ((Math.random() * 3) | 0), time: 31, text: 'Make the deliveries' }] }),
  () => ({ title: 'HIT', lines: ["Somebody talked. They shouldn't be able to any more.", 'Wrong place, wrong time. Make it so.'], pay: 420, stages: [{ t: 'kill', n: 1, guards: 1 + Math.min(4, (G.prog.done / 4) | 0), text: 'Take out the target' }, { t: 'lose', heat: 30, text: 'Lose the police' }] }),
  () => ({ title: 'STREET RACE', lines: ['Three drivers, six corners, one envelope.', "No rules. There's barely a finish line."], pay: 380, stages: [{ t: 'race', n: 5 + ((Math.random() * 3) | 0), rivals: 3 }] }),
  () => ({ title: 'INSURANCE JOB', lines: ['The owner wants it totalled. With feeling.', 'It needs to look like an accident. A loud one.'], pay: 340, stages: [{ t: 'wreck', car: pick(['sedan', 'van', 'sports', 'pickup']), name: 'the target car' }] }),
  () => ({ title: 'GETAWAY', lines: ["Two people are about to leave a building quickly.", 'Engine running. Eyes forward.'], pay: 460, stages: [{ t: 'pickup', n: 2, text: 'Pick up the crew' }, { t: 'lose', heat: 70, text: 'Lose the police', car: true }, { t: 'arrive', text: 'Drop them off', car: true }] }),
];

// ---------- markers ----------
const ringM = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
const beamM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color('#ffd23f') } }, vertexShader: 'varying float h; void main(){ h = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform vec3 c; varying float h; void main(){ gl_FragColor = vec4(c, pow(1.0 - h, 2.0) * 0.5); }' });
const zone = new THREE.Group(); { const r = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 32).rotateX(-Math.PI / 2), ringM); r.renderOrder = 5; const b = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.6, 28, 1, true).translate(0, 1.3, 0), beamM); b.renderOrder = 5; zone.add(r, b); zone.visible = false; scene.add(zone); }
const arrowM = new THREE.MeshBasicMaterial({ color: '#ffd23f' }), arrows = Array.from({ length: 9 }, () => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 4).rotateX(Math.PI), arrowM); m.visible = false; scene.add(m); return m; });
let aI = 0;
function arrow(o, h = 3.6) { if (aI < arrows.length) { const m = arrows[aI++]; m.visible = true; m.position.set(o.x, (o.y || 0) + h + Math.sin(G.time * 5) * 0.25, o.z); m.rotation.y = G.time * 2.5; } }
function mark(x, z, r) { zone.visible = true; const k = 1 + Math.sin(G.time * 4) * 0.04; zone.position.set(x, groundY(x, z) + 0.06, z); zone.scale.set(r * k, 1, r * k); G.blips.push({ x, z, c: '#ffd23f', main: true }); }

// ---------- dialogue ----------
let talk = [];
function speak(who, lines) { for (const l of lines) talk.push([who, l]); }
let talkT = 0;
function updateTalk(dt) { talkT -= dt; if (talkT > 0) return; if (talk.length) { const [w, l] = talk.shift(); HUD.dialog(w, l, CAST[w] || '#ffffff'); talkT = 1.5 + l.length * 0.052; sfx(w === 'NINA' || w === 'CRANE' ? 'talkF' : 'talkM'); } else HUD.dialog(null); }

// ---------- phones ----------
let phones = [], ringT = 0, dealT = 0;
function nearPhones(min, max) { const h = here(); return W.phones.filter((p) => { const d = far(p, h); return d > min && d < max; }); }
function dealPhones(dt) {
  dealT -= dt; phones = phones.filter((p) => W.phones.includes(p.at) && (p.story || far(p.at, here()) < 260));
  if (dealT > 0) return; dealT = 2;
  const story = STORY[G.prog.story];
  if (story && !phones.some((p) => p.story)) { const c = nearPhones(G.prog.story || G.prog.done ? 25 : 8, 90); const at = (c.length ? c : W.phones).slice().sort((a, b) => far(a, here()) - far(b, here()))[0]; if (at) phones.push({ at, story: true }); }
  if ((G.prog.story > 0 || !story) && phones.filter((p) => !p.story).length < 3) { const c = nearPhones(40, 220).filter((p) => !phones.some((q) => q.at === p)); if (c.length) phones.push({ at: pick(c), make: pick(FREELANCE) }); }
}
// what E would do right now, if it's ours
export function jobPrompt() {
  if (G.interior || G.player.inCar || job) return null; const p = G.player;
  for (const f of phones) if (far(f.at, p) < 2.2) return { label: f.story ? 'E  answer the phone' : 'E  take a freelance job', act: () => { phones = phones.filter((q) => q !== f); if (f.story) start(STORY[G.prog.story], true); else start(f.make(), false); sfx('door', p.x, p.z); } };
  return null;
}

// ---------- the job machine ----------
let job = null;
export const jobActive = () => !!job;
function start(def, story) {
  job = { def, story, i: -1, s: null, keep: [], cars: [], car: null, crew: 0, best: 1 };
  HUD.banner(def.title, story ? `for ${def.who}` : 'freelance', 2.6); sfx('check'); talk = [];
  if (story) speak(def.who, def.intro); else speak('VOICE', [pick(def.lines)]);
  next();
}
function next() {
  job.i++; const d = job.def.stages[job.i];
  if (!d) { finish(); return; }
  job.s = { ...d, time: d.time && d.t !== 'drops' ? d.time : 0, el: 0 }; HUD.progress(null); BEGIN[d.t] && BEGIN[d.t](job.s, job);
  if (d.heat) { const p = here(); crimeAt(d.heat, p.x, p.z); }
}
function cleanup() {
  for (const p of job.keep) { p.keep = false; p.target = false; } for (const c of job.cars) { c.keep = false; if (c.ai && c.racer) { c.ai.panic = 0; c.ai.reckless = false; c.ai.cruise = 13; } }
  zone.visible = false; HUD.objective(null); if (G.waypoint && G.waypoint.job) { G.waypoint = null; G.gps = []; } job = null; dealT = 1;
}
function finish() {
  const { def, story } = job, bonus = job.clean ? 1 + 0.4 * clamp(job.best, 0, 1) : 1;
  const pay = Math.round((def.pay * (story ? 1 : 1 + Math.min(2.5, G.prog.done * 0.06)) * bonus) / 10) * 10;
  G.prog.done++; if (story) { G.prog.story++; speak(def.who, def.outro); }
  G.fn.earn(pay); HUD.banner('JOB DONE', `+$${pay}${bonus > 1.25 ? '  clean delivery bonus' : ''}`, 3.2); sfx('win'); cleanup();
  if (!wanted.stars && G.fn.save) setTimeout(() => G.fn.save(true), 600);
  if (story && G.prog.story === STORY.length) setTimeout(() => HUD.banner('SUNFALL KEY', 'the island is yours. thanks for playing', 6), 3600);
}
export function failJob(why) { if (!job) return; HUD.banner('JOB FAILED', why, 2.8); sfx('fail'); talk = []; HUD.dialog(null); cleanup(); }
export function jobEvent(name) { if (job && job.s && job.s.t === 'vault' && name === 'vault') next(); }

function spawnCar(type, s, color) { const c = new Car(type, s.x, s.z, s.a, color); aiInit(c, 11); c.ai.mode = 'parked'; c.sleep = true; c.sync(); if (s.from) s.car = c; c.keep = true; job.cars.push(c); return c; }
function thug(x, z, o = {}) { const p = new Ped(makeOutfit(), x, z, { hp: o.hp || 70 }); p.keep = true; p.tough = true; p.armed = !!o.armed; p.state = 'idle'; p.stateT = 1e9; p.yaw = p.faceYaw = Math.random() * 6; p.o.shirt.set('#1b1b22'); p.o.pants.set('#2a2a33'); p.o.stripe = null; p.o.glasses = true; job.keep.push(p); return p; }
const alive = (l) => l.filter((p) => !p.dead);

const BEGIN = {
  steal(s, j) {
    let sp = someSpot(60, 170); if (s.car === 'police') { const st = W.landmarks.police || here(); let b = null, bd = 1e9; for (const q of W.spots) { const d = far(q, st); if (d < bd && !G.cars.some((c) => far(c, q) < 5)) { bd = d; b = q; } } sp = b || sp; }
    s.obj = j.car = spawnCar(s.car, sp, s.color); s.text = `Steal ${s.name}`;
  },
  deliver(s, j) { const d = door(s.to), k = kerb(d); s.x = k.x; s.z = k.z; j.clean = s.clean; },
  arrive(s) { const d = s.to ? door(s.to) : someDoor(90, 220), k = kerb(d); s.x = k.x; s.z = k.z; },
  drops(s) { s.left = s.n; s.clock = 0; BEGIN.drop(s); },
  drop(s) { const k = kerb(someDoor(70, 150)); s.x = k.x; s.z = k.z; s.clock = Math.max(s.clock, 0) + (s.time * 0.55 + far(here(), k) * 0.135) * (G.playerCar ? 1 : 1.25); },
  kill(s, j) {
    const d = s.at ? door(s.at) : someDoor(70, 170); s.x = d.x; s.z = d.z; s.marks = []; s.guardsL = [];
    for (let k = 0; k < s.n; k++) { const q = openGround(d.x, d.z + 1, 4); const p = thug(q.x, q.z, { armed: !s.brawl && s.n > 1, hp: s.brawl ? 55 : 80 }); p.target = true; s.marks.push(p); }
    for (let k = 0; k < (s.guards || 0); k++) { const q = openGround(d.x, d.z + 1, 7); s.guardsL.push(thug(q.x, q.z, { armed: true })); }
    if (s.brawl && G.owned[1] === undefined) G.owned[1] = true; void j;
  },
  wreck(s, j) {
    const n = nearestNode(here().x + (Math.random() - 0.5) * 220, here().z + (Math.random() - 0.5) * 220), m = ['E', 'W', 'N', 'S'].map((d) => neighbor(n, d)).find(Boolean);
    const c = new Car(s.car, n.x, n.z, 0, s.color); aiInit(c, 13); placeOnEdge(c, n, m, 14); c.driver = 'ai'; c.occ = makeOutfit(); c.keep = true; c.ai.errand = false; c.hp = c.maxHp = c.maxHp * 1.35; job.cars.push(c); s.obj = c; s.text = `Destroy ${s.name}`; void j;
  },
  trucks(s) { const d = door(s.at); s.x = d.x; s.z = d.z; const L = W.spots.filter((q) => !G.cars.some((c) => far(c, q) < 5)).sort((a, b) => far(a, d) - far(b, d)); s.objs = [0, 2, 5].slice(0, s.n).map((k) => spawnCar('van', L[k] || L[0], '#ff7b00')); for (let k = 0; k < 4; k++) { const o = s.objs[k % s.objs.length], q = openGround(o.x, o.z, 5); thug(q.x, q.z, { armed: k % 2 === 0 }); } },
  give(s) { G.owned[s.w] = true; G.ammo[s.w] += s.n - 1; G.mag[s.w] = 1; HUD.toast(`Grenades x${s.n}. Press ${s.w + 1}`, 3); sfx('reload'); s.wait = 0.3; },
  pickup(s) { const d = s.at ? door(s.at) : someDoor(80, 180), k = kerb(d); s.x = k.x; s.z = k.z; s.door = d; s.crew = []; },
  vault(s) { const d = door(s.at); s.x = d.x; s.z = d.z; },
  race(s, j) {
    // a chain of junctions, then everyone lines up one block short of the first
    const st = nearestNode(here().x, here().z); let a = st, prev = null; s.cps = []; s.k = 0;
    for (let g = 0; g < 60 && s.cps.length < s.n; g++) { const t = pick(W.nodes), d = far(t, a); if (d < 70 || d > 190 || !t.deg || (prev && far(t, prev) < 60)) continue; const r = roadRoute(a, null, t); if (!r) continue; s.cps.push(t); prev = a; a = t; }
    const r0 = roadRoute(st, null, s.cps[0]), b = r0[1] || ['E', 'W', 'N', 'S'].map((d) => neighbor(st, d)).find(Boolean); s.riv = [];
    for (let k = 0; k < s.rivals; k++) {
      const c = new Car(pick(['sports', 'sedan', 'compact']), st.x, st.z, 0, pick(['#8338ec', '#06d6a0', '#fb5607', '#3a86ff'])); aiInit(c, 24 + k * 1.6 + Math.min(4, G.prog.done * 0.2)); placeOnEdge(c, st, b, 16 + k * 6.5); c.ai.errand = false; c.ai.reckless = true; c.ai.panic = 1e9; c.driver = null; c.occ = makeOutfit(); c.keep = true; c.racer = true; c.cp = 0;
      for (const cp of s.cps) planTo(c, cp); c.sleep = true; job.cars.push(c); s.riv.push(c);
    }
    s.x = st.x; s.z = st.z; const p = { x: st.x + Math.sign(b.x - st.x) * 9, z: st.z + Math.sign(b.z - st.z) * 9 }; s.x = p.x; s.z = p.z; s.phase = 'line'; s.text = 'Get a car to the start line'; void j;
  },
};
const inZone = (s, r, stop) => { const p = here(); return !G.playerCraft && far(p, s) < r && (!stop || !G.playerCar || G.playerCar.speed < 2.5); };
const RUN = {
  steal(s) { const c = s.obj; arrow(c); G.blips.push({ x: c.x, z: c.z, c: '#ffd23f', main: true }); if (c.wreck) return 'The car was wrecked'; if (G.playerCar === c) { c.keep = true; next(); } },
  deliver(s, j) { const c = j.car; if (c.wreck || c.sinking !== undefined) return 'The car was destroyed'; if (G.playerCar !== c) { arrow(c); G.blips.push({ x: c.x, z: c.z, c: '#ffd23f', main: true }); s.say = 'Get back in the car'; return; } s.say = null; mark(s.x, s.z, 4.2); if (wanted.stars) { s.say = 'Lose the police first'; return; } if (inZone(s, 5.5, true)) { j.best = c.hp / c.maxHp; G.fn.exitCar(true); c.keep = false; setTimeout(() => G.cars.includes(c) && G.playerCar !== c && removeCar(c), 1500); next(); } },
  arrive(s, j) { if (s.car && !G.playerCar) { s.say = 'Get back in the car'; const c = j.car; if (c) { if (c.wreck) return 'You lost the car'; arrow(c); G.blips.push({ x: c.x, z: c.z, c: '#ffd23f', main: true }); } return; } s.say = null; mark(s.x, s.z, 4.2); if (wanted.stars && !s.hot) { s.say = 'Lose the police first'; return; } if (inZone(s, 5.5, true)) { if (j.crew) { const c = G.playerCar; for (let k = 0; k < j.crew; k++) { const p = new Ped(makeOutfit(), c.x + Math.cos(c.a) * (k % 2 ? 2 : -2), c.z - Math.sin(c.a) * (k % 2 ? 2 : -2)); p.pickDest(); bark(p, 'thanks', 1); } sfx('door', c.x, c.z); } next(); } },
  drops(s, j, dt) { s.clock -= dt; mark(s.x, s.z, 4); HUD.progress(`${s.n - s.left} / ${s.n}`, s.clock); if (s.clock <= 0) return 'Too slow'; if (inZone(s, 5.5, true)) { s.left--; sfx('check'); G.fn.earn(20); if (s.left <= 0) { HUD.progress(null); next(); } else BEGIN.drop(s); } },
  kill(s) {
    const L = alive(s.marks); if (!L.length) { HUD.progress(null); next(); return; } if (s.marks.length > 1) HUD.progress(`${s.marks.length - L.length} / ${s.marks.length}`);
    const p = here(), all = [...L, ...alive(s.guardsL)], hot = all.some((q) => q.hp < q.maxHp) || [...s.marks, ...s.guardsL].some((q) => q.dead) || all.some((q) => far(q, p) < (G.player.aiming ? 13 : 5.5) && !G.playerCar);
    if (hot && !s.hot) { s.hot = true; bark(all[0], 'fight', 1); }
    if (s.hot) { for (const q of alive(s.guardsL)) if (q.state !== 'fight' && !q.rag && !(q.upT > 0)) { q.state = 'fight'; q.target = G.player; }
      for (const q of L) { if (q.rag || q.upT > 0) continue; if (s.brawl || s.marks.length > 1) { if (q.state !== 'fight') { q.state = 'fight'; q.target = G.player; } } else if (q.state !== 'flee') { q.tough = false; q.state = 'walk'; q.fromX = p.x; q.fromZ = p.z; q.panic(p.x, p.z, true); q.stateT = 60; q.fleeDoor = null; } else { q.stateT = 60; q.fromX = p.x; q.fromZ = p.z; q.fleeDoor = null; } if (far(q, p) > 130) return 'The target got away'; } }
    for (const q of L) { arrow(q, 3.3); G.blips.push({ x: q.x, z: q.z, c: '#ff4050', main: q === L[0] }); }
  },
  wreck(s) { const c = s.obj; arrow(c); G.blips.push({ x: c.x, z: c.z, c: '#ff4050', main: true }); if (c.hp < c.maxHp * 0.98 && c.ai) { c.ai.panic = 5; c.ai.cruise = 24; c.ai.reckless = true; } if (c.wreck || c.fire > 0 || c.sinking !== undefined || !G.cars.includes(c)) { c.keep = false; next(); } else HUD.progress(`${Math.max(0, Math.round((c.hp / c.maxHp) * 100))}% left`); },
  trucks(s) { const L = s.objs.filter((c) => !c.wreck && c.fire <= 0 && G.cars.includes(c)); HUD.progress(`${s.n - L.length} / ${s.n}`); for (const c of L) { arrow(c); G.blips.push({ x: c.x, z: c.z, c: '#ff4050', main: c === L[0] }); } if (far(here(), s) < 22) for (const p of job.keep) if (!p.dead && p.state === 'idle' && far(p, here()) < 13 && G.player.aiming) { p.state = 'fight'; p.target = G.player; } if (!L.length) { HUD.progress(null); next(); } },
  give(s, j, dt) { if ((s.wait -= dt) < 0) next(); },
  lose(s, j) { if (s.car && !G.playerCar && j.car && j.car.wreck) return 'You lost the car'; if (G.playerCar && s.car) j.car = G.playerCar; if (!wanted.stars && s.el > 2) next(); },
  pickup(s, j, dt) {
    mark(s.x, s.z, 4.6); const c = G.playerCar;
    if (!s.out) { if (!c) { s.say = 'Bring a car with room for passengers'; return; } s.say = null; if (inZone(s, 6, true)) { s.out = true; s.say = 'Hold it here'; j.car = c; for (let k = 0; k < s.n; k++) { const p = new Ped(makeOutfit(), s.door.x + (k - 1) * 0.8, s.door.z); p.ally = p.keep = true; p.o.hat = null; p.o.shirt.set('#1d1d24'); p.o.sleeves = true; p.state = 'idle'; p.stateT = 1e9; s.crew.push(p); j.keep.push(p); } sfx('glass', s.door.x, s.door.z); } return; }
    if (!c) return 'The crew had no ride';
    for (const p of [...s.crew]) { if (p.dead) return 'One of the crew was killed'; if (p.rag) continue; const d = far(p, c); if (d < c.T.len / 2 + 1.1) { p.remove(); s.crew.splice(s.crew.indexOf(p), 1); j.crew++; sfx('door', c.x, c.z); } else { p.state = 'ride'; p.faceYaw = undefined; p.vx = ((c.x - p.x) / d) * 6.5; p.vz = ((c.z - p.z) / d) * 6.5; } }
    if (!s.crew.length) next(); void dt;
  },
  vault(s) { if (!G.interior) mark(s.x, s.z, 1.6); if (!G.weapon && !G.owned[1]) s.say = 'You need a gun for this'; },
  race(s, j, dt) {
    const c = G.playerCar;
    if (s.phase === 'line') { mark(s.x, s.z, 4); if (c && inZone(s, 5, true)) { s.phase = 'count'; s.cd = 3.2; s.last = 4; } return; }
    if (s.phase === 'count') { if (c) { c.vx *= 0.8; c.vz *= 0.8; } s.cd -= dt; const n = Math.ceil(s.cd); if (n !== s.last) { s.last = n; if (n > 0) { HUD.banner(String(n), '', 0.9); sfx('check', undefined, undefined, 1, 0.7); } else { HUD.banner('GO!', '', 0.9); sfx('check', undefined, undefined, 1.3, 1.3); s.phase = 'go'; s.text = 'Win the race'; for (const r of s.riv) { r.driver = 'ai'; r.sleep = false; } } } return; }
    for (const r of s.riv) { if (r.wreck) continue; const t = s.cps[r.cp]; if (t && far(r, t) < 17) r.cp++; r.prog = r.cp * 1000 - (s.cps[r.cp] ? far(r, s.cps[r.cp]) : 0); G.blips.push({ x: r.x, z: r.z, c: '#7fd1ff' }); r.ai && (r.ai.panic = 1e9, r.ai.cruise = clamp(26 + (s.mine - r.prog) * 0.035, 19, 36)); }
    const t = s.cps[s.k], p = here(); s.mine = s.k * 1000 - far(p, t); mark(t.x, t.z, 7); if (s.cps[s.k + 1]) G.blips.push({ x: s.cps[s.k + 1].x, z: s.cps[s.k + 1].z, c: '#fff6c8' });
    const pos = 1 + s.riv.filter((r) => !r.wreck && r.prog > s.mine).length; HUD.progress(`${['', '1st', '2nd', '3rd', '4th'][pos]}   ${s.k} / ${s.cps.length}`);
    if (s.riv.some((r) => r.cp >= s.cps.length)) return 'You were beaten to the line';
    if (far(p, t) < 11 && c) { s.k++; sfx('check'); if (s.k >= s.cps.length) { HUD.progress(null); next(); } }
  },
};

// ---------- businesses ----------
export const BIZ = { LAUNDRY: 900, ARCADE: 1600, DINER: 2400, BAR: 3600, AUTO: 5200, CLUB: 9500, CASINO: 26000 };
const due = (n) => Math.floor(Math.min(24, G.clock - G.prog.biz[n]) * BIZ[n] * 0.0075);
export function bizPrompt(d) {
  const n = d.it.name; if (!BIZ[n] || job) return '';
  if (G.prog.biz[n] === undefined) { if (G.pressed.KeyB && G.fn.pay(BIZ[n])) { G.prog.biz[n] = G.clock; HUD.banner(`${n} IS YOURS`, `earns up to $${Math.round(24 * BIZ[n] * 0.0075)} a day. Come by to collect`, 3.5); sfx('win'); G.fn.save(true); } return `     B  buy this business  $${BIZ[n]}`; }
  const v = due(n); if (v > 0 && G.pressed.KeyB) { G.prog.biz[n] = G.clock; G.fn.earn(v); sfx('cash'); } return v > 0 ? `     B  collect  $${v}` : '     (yours)';
}

// ---------- every tick ----------
let lastPhone = null;
export function updateJobs(dt) {
  G.clock += (dt * 24) / 1200; G.blips.length = 0; aI = 0; for (const a of arrows) a.visible = false; zone.visible = false; updateTalk(dt);
  for (const n in G.prog.biz) { const d = W.doors.find((q) => q.it.name === n); if (d) G.blips.push({ x: d.x, z: d.z, c: '#7dff8a', t: '$' }); }
  if (G.state !== 'play') return;
  if (!job) {
    if (!wanted.stars) {
      dealPhones(dt); ringT -= dt; const p = here(); let close = null, cd = 45; for (const f of phones) { const d = far(f.at, p); G.blips.push({ x: f.at.x, z: f.at.z, c: f.story ? '#ffd23f' : '#5be0ff', t: f.story ? '!' : 'J', main: f.story }); if (d < 60 && !G.interior) arrow({ x: f.at.x, z: f.at.z, y: 0 }, 3.8); if (d < cd) { cd = d; close = f; } }
      if (close && ringT <= 0 && !G.interior) { ringT = 2.6; sfx('ring', close.at.x, close.at.z); } if (close && close !== lastPhone && cd < 30) { lastPhone = close; if (!G.prog.done) HUD.toast('A payphone is ringing. Follow the arrow and press E', 4); }
    }
    route(); return;
  }
  const s = job.s; s.el += dt;
  if (G.pressed.KeyK) { failJob('You walked away'); return; }
  const why = RUN[s.t] && RUN[s.t](s, job, dt); if (why) { failJob(why); return; }
  if (job && job.s) HUD.objective(job.def.title, job.s.say || job.s.text || ''); route();
}
// keep the GPS line pointed at whatever matters now
function route() {
  const b = job && G.blips.find((q) => q.main); if (!b) { if (G.waypoint && G.waypoint.job) { G.waypoint = null; G.gps = []; } return; }
  if (!G.waypoint || G.waypoint.job) { if (G.waypoint) { G.waypoint.x = b.x; G.waypoint.z = b.z; } else G.waypoint = { x: b.x, z: b.z, job: true }; }
}
export const storyInfo = () => ({ n: G.prog.story, of: STORY.length, next: STORY[G.prog.story] ? STORY[G.prog.story].title : 'finished' });
void say; void clearWanted;
window.__jobs = { STORY, FREELANCE, start, get job() { return job; } }; // for testing from the console
