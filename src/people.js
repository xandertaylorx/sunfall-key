// People: pedestrians with real destinations, the player's body, cops on foot,
// weapons with knockback, hit zones, dismemberment and blood.
import { THREE, G, scene, toon, particle, tracer, sfx, say, clamp, pick, decal, growDecal, flash, wrapAngle, hitstop, slowmo, kick, shake, ring } from './engine.js';
import { W, circleVsWorld, groundY, pointInBuilding, blockAt, nearestBlock, walkRoute, lightState, ringParam, ringPoint, lineOfSight, smashProp, onRoad, shoreDist, isLand } from './world.js';
import { bark } from './barks.js';
import { makeOutfit, drawPed, spawnGib, bloodBurst, RED, CS } from './chars.js';

export const WEAPONS = [
  { name: 'FISTS', type: 0 },
  { name: 'PISTOL', type: 1, dmg: 30, rate: 0.2, spread: 0.02, pellets: 1, range: 55, snd: 'pistol', auto: false, kick: 4, hands: 1, mag: 12, reload: 1.1, punch: 0.3, bloom: 0.035 },
  { name: 'SMG', type: 2, dmg: 15, rate: 0.075, spread: 0.045, pellets: 1, range: 48, snd: 'smg', auto: true, kick: 2.5, hands: 2, mag: 30, reload: 1.5, punch: 0.17, bloom: 0.013 },
  { name: 'SHOTGUN', type: 3, dmg: 16, rate: 0.78, spread: 0.13, pellets: 9, range: 26, snd: 'shotgun', auto: false, kick: 7, hands: 2, mag: 6, reload: 1.9, punch: 0.95, bloom: 0.02 },
  { name: 'RIFLE', type: 4, dmg: 34, rate: 0.115, spread: 0.018, pellets: 1, range: 75, snd: 'rifle', auto: true, kick: 6, hands: 2, mag: 25, reload: 1.8, punch: 0.3, bloom: 0.02 },
  { name: 'GRENADE', type: 5, thrown: true, rate: 0.9, spread: 0, pellets: 0, range: 24, auto: false, hands: 1, mag: 1, reload: 0.5 },
];
const LIMBS = ['armL', 'armR', 'legL', 'legR'];

function newPose() { return { bob: 0, crouch: 0, legL: 0, legR: 0, kneeL: 0, kneeR: 0, legOut: 0, lean: 0, twist: 0, armL: 0, armR: 0, outL: 0.06, outR: 0.06, elbowL: 0.2, elbowR: 0.2, head: 0 }; }
const P2 = newPose();
function lerpPose(p, t, k) { for (const key in t) p[key] += (t[key] - p[key]) * k; }

export class Ped {
  constructor(outfit, x, z, o = {}) {
    this.o = outfit; this.x = x; this.z = z; this.y = groundY(x, z); this.vx = 0; this.vz = 0; this.yaw = Math.random() * 6.28;
    this.isCop = !!o.cop; this.isPlayer = !!o.player;
    this.hp = this.maxHp = o.hp || (this.isPlayer ? 100 : this.isCop ? 80 : 45);
    this.dead = false; this.state = 'walk'; this.stateT = 0;
    this.walkSpeed = 1.15 + Math.random() * 0.5; this.lane = (Math.random() * 2 - 1) * 0.85; this.phase = Math.random() * 6; this.pose = newPose();
    this.lost = {}; this.rag = null; this.rootM = new THREE.Matrix4();
    this.aim = 0; this.aiming = false; this.gunType = 0; this.gunVisible = false; this.punchT = 0; this.fireT = 1 + Math.random(); this.flinch = 0;
    this.inCar = null; this.inside = false; this.route = null; this.ri = 0; this.poi = null; this.ownCar = null;
    this.knockT = 0; this.hitCD = 0; this.pool = -1; this.poolSize = 0; this.bleed = 0;
    this.tough = !this.isCop && !this.isPlayer && Math.random() < 0.12;
    this.armed = this.tough && Math.random() < 0.4;
    this.copCar = null; this.cover = null;
    // temperament: how much it takes to rattle this person, and how they tend to react
    this.nerve = Math.random(); this.nervous = 0; this.senseT = Math.random() * 0.3; this.aimedT = 0; this.downT = 0; this.upT = 0; this.limp = 0; this.saw = null;
    G.peds.push(this);
  }

  // ---------- damage ----------
  hurt(dmg, fx, fz, by, kind = 'bullet', zone = 'torso', dir) {
    if (this.inCar || this.inside) return;
    const dx = this.x - fx, dz = this.z - fz, d = Math.hypot(dx, dz) || 1;
    const nx = dir ? dir[0] : dx / d, nz = dir ? dir[1] : dz / d;
    const wasDead = this.dead;
    // body armor soaks most of a hit until it runs out
    if (this.isPlayer && G.armor > 0 && kind !== 'bite') { const a = Math.min(G.armor, dmg * 0.75); G.armor -= a; dmg -= a; }
    this.hp -= dmg;
    this.flinch = 0.24;
    const kb = kind === 'bullet' ? 1.8 + dmg * 0.075 : kind === 'punch' ? 3.4 : 0;
    if (!wasDead && kb && !this.rag) { this.vx += nx * kb; this.vz += nz * kb; this.knockT = Math.max(this.knockT, kind === 'punch' ? 0.35 : this.isPlayer ? 0.06 : 0.16); }
    if (kind === 'bullet' || kind === 'blast') sfx('flesh', this.x, this.z, zone === 'head' ? 1.3 : 1);
    if (zone.startsWith('leg') && kind === 'bullet') this.limp = 12;
    if (!wasDead && this.hp > 0 && !this.isPlayer && Math.random() < 0.8) say(this, 'ow');
    const hy = this.rag ? this.rag.cy : this.y + (zone === 'head' ? 1.65 : zone.startsWith('leg') ? 0.5 : 1.15) * this.o.H * CS;
    if (kind !== 'punch') bloodBurst(this.x, hy, this.z, nx, nz, 9 + Math.min(18, dmg / 2.5), kind === 'blast' ? 8 : 6);
    else bloodBurst(this.x, hy, this.z, nx, nz, 2, 2);
    this.bleed = Math.min(6, this.bleed + dmg / 20);
    // dismemberment
    const sev = kind === 'blast' ? dmg : kind === 'car' ? dmg * 0.6 : kind === 'bullet' && dmg > 13 ? dmg * (zone === 'head' ? 1.8 : 1) : 0;
    if (sev > 40 && (this.dead ? Math.random() < 0.3 : this.hp <= 0 || Math.random() < 0.3)) {
      if (zone === 'head' && !this.lost.head && kind === 'bullet') this.dismember('head', nx, nz, sev);
      else if (LIMBS.includes(zone)) this.dismember(zone, nx, nz, sev);
      else if (kind !== 'bullet') { this.dismember(pick(LIMBS), nx, nz, sev); if (sev > 110) this.dismember(pick([...LIMBS, 'head']), nx, nz, sev); }
    }
    if (!wasDead && this.hp <= 0) this.die(by, nx, nz, kind, dmg);
    else if (wasDead && kind !== 'punch' && this.rag) { this.rag.twitch = 0.25; }
    else if (!this.isPlayer && !this.isCop && !wasDead) {
      this.report = 0; this.onCall = null;
      const bad = this.hp < this.maxHp * 0.45 && kind !== 'punch';
      if (bad && !this.interiorNpc && Math.random() < (zone.startsWith('leg') ? 0.9 : 0.5)) this.goDown(nx * 2.5, nz * 2.5, 30, true);
      else if (this.tough && by === 'player' && this.hp > this.maxHp * 0.35) { this.state = 'fight'; this.stateT = 0; this.target = G.player; bark(this, 'fight'); }
      else this.panic(fx, fz, true);
    }
    if (by === 'player' && !this.isPlayer && G.fn.crime) {
      const pts = this.dead && !wasDead ? (this.isCop ? 90 : 30) : wasDead ? 0 : this.isCop ? 25 : 8;
      if (pts) G.fn.crime(pts, this.x, this.z, this.isCop);
    }
    if (this.isPlayer) { shake(0.35 + dmg * 0.025); kick(nx, nz, 0.25 + dmg * 0.012); G.hurtT = 0.4; if (dmg > 4) sfx('owM', this.x, this.z, 0.8, 0.95); }
    else if (by === 'player' && !wasDead) { if (this.dead) { sfx('kill'); hitstop(zone === 'head' || kind === 'blast' ? 0.055 : 0.032); } else if (kind === 'bullet' && dmg > 25) hitstop(0.012); }
  }
  dismember(part, nx, nz, sev) {
    if (this.lost[part]) return;
    this.lost[part] = true;
    const o = this.o, H = o.H, y = this.rag ? this.rag.cy : this.y + (part === 'head' ? 1.7 : part.startsWith('leg') ? 0.5 : 1.25) * H * CS;
    const f = 4 + sev * 0.06, ux = nx * f + (Math.random() - 0.5) * 4, uz = nz * f + (Math.random() - 0.5) * 4;
    if (part === 'head') {
      spawnGib(this.x, y, this.z, ux, 5 + Math.random() * 4, uz, 0.32, 0.34, 0.32, o.skin);
      if (o.hairStyle !== 'bald') spawnGib(this.x, y + 0.2, this.z, ux * 1.1, 6, uz * 1.1, 0.34, 0.1, 0.34, o.hat ? o.hat.c : o.hair);
      for (let i = 0; i < 24; i++) particle(this.x, y, this.z, (Math.random() - 0.5) * 6 + nx * 3, 2 + Math.random() * 6, (Math.random() - 0.5) * 6 + nz * 3, 1.5, 0.08 + Math.random() * 0.14, Math.random() < 0.5 ? '#b81c1f' : '#7a0f14', { g: 22, blood: true });
      this.hp = Math.min(this.hp, -1);
    } else {
      const leg = part.startsWith('leg');
      const c = leg ? (o.skirt || o.shorts ? o.skin : o.pants) : (o.sleeves ? o.shirt : o.skin);
      spawnGib(this.x, y, this.z, ux, 4 + Math.random() * 4, uz, leg ? 0.16 : 0.13, leg ? 0.8 : 0.6, leg ? 0.17 : 0.13, c);
      bloodBurst(this.x, y, this.z, nx, nz, 14, 5);
      if (leg && !this.dead) this.hp = Math.min(this.hp, 5);
    }
    this.bleed = 8;
    sfx('splat', this.x, this.z);
  }
  die(by, nx = 0, nz = 1, kind = 'bullet', dmg = 30) {
    this.dead = true; this.state = 'dead'; this.aiming = false; this.gunVisible = false;
    if (this.isPlayer && G.fn.playerDied) G.fn.playerDied();
    if (this.ownCar) this.ownCar = null;
    if (by === 'player') this.killedByPlayer = true;
    if (G.fn.pedKilled) G.fn.pedKilled(this, by);
    if (!this.isPlayer && zoneScream(kind)) say(this, 'scream', 0.8);
    if (this.rag) { this.rag.twitch = 0.4; this.rag.vx += nx * 2; this.rag.vz += nz * 2; return; } // already on the ground
    this.makeRag(nx, nz, kind, dmg);
  }
  // knocked off their feet but alive: lie there, then get up (or crawl, if it's bad)
  goDown(vx, vz, t, wounded = false, vy = 0) {
    if (this.dead || this.inCar || this.inside) return;
    const l = Math.hypot(vx, vz) || 1;
    if (!this.rag) this.makeRag(vx / l, vz / l, vy ? 'car' : 'bullet', 10);
    const r = this.rag; r.vx = vx; r.vz = vz; if (vy) { r.vy = vy; r.air = true; r.settled = false; r.spin = (Math.random() - 0.5) * 7; r.pv = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3); }
    this.downT = Math.max(this.downT, t); this.wounded = this.wounded || wounded; this.state = wounded ? 'wounded' : 'down'; this.vx = this.vz = 0; this.knockT = 0;
    this.aiming = false; this.gunVisible = false;
  }
  updateDown(dt) {
    this.updateRag(dt); const r = this.rag; if (!r || this.dead) return;
    this.downT -= dt;
    if (this.wounded) {
      if (r.settled) {
        // drag yourself away, calling for help, until you bleed out
        r.pitch = Math.PI / 2; this.phase += dt * 4;
        if (this.crawlA === undefined) this.crawlA = Math.atan2(this.x - G.player.x, this.z - G.player.z);
        this.yaw += wrapAngle(this.crawlA - this.yaw) * Math.min(1, dt * 2);
        const sp = 0.55 * Math.max(0, Math.sin(this.phase)), q = { x: this.x + Math.sin(this.yaw) * sp * dt, z: this.z + Math.cos(this.yaw) * sp * dt }; circleVsWorld(q, 0.4); this.x = q.x; this.z = q.z;
        const P = this.pose, k = Math.sin(this.phase); P.armL = -2.4 + k * 0.7; P.armR = -2.4 - k * 0.7; P.outL = P.outR = 0.3; P.legL = k * 0.3; P.legR = -k * 0.3; P.head = -0.5;
        if (Math.random() < dt * 3) decal(this.x, this.z, 0.35, '#7a0f14', this.yaw, 1.6);
        if (Math.random() < dt * 0.25) bark(this, 'help');
      }
      this.hp -= dt * 1.1; if (this.hp <= 0) this.die(null, 0, 0, 'bleed', 1);
      return;
    }
    if (this.downT <= 0 && r.settled) { this.rag = null; this.upT = 0.55; this.state = this.isCop ? 'chase' : 'walk'; this.y = groundY(this.x, this.z); this.pose.crouch = 0.5; this.pose.lean = 0.9; if (!this.isCop && !this.isPlayer) { if (this.tough) { this.state = 'fight'; this.target = G.player; bark(this, 'fight'); } else this.panic(this.x - Math.sin(this.yaw), this.z - Math.cos(this.yaw), true); } }
  }
  makeRag(nx, nz, kind, dmg) {
    const back = Math.random() < 0.75;
    // face away from (or toward) the impulse and fall with it
    this.yaw = Math.atan2(back ? -nx : nx, back ? -nz : nz);
    const air = kind === 'blast' || kind === 'car';
    const k = air ? 0 : Math.min(8, 2 + dmg * 0.07);
    this.rag = {
      cy: this.y + 0.9 * this.o.H * CS, vy: air ? 0 : 0.5, pitch: 0, pv: (back ? -1 : 1) * (2 + Math.random() * 2), target: back ? -Math.PI / 2 : Math.PI / 2,
      roll: 0, rv: (Math.random() - 0.5) * 2, vx: this.vx * 0.5 + nx * k, vz: this.vz * 0.5 + nz * k, spin: 0, settled: false, twitch: 0, air: false,
    };
    this.pose.legOut = 0.1;
  }
  launch(vx, vy, vz, spin) {
    if (!this.rag) this.die(null, vx, vz, 'car', 50);
    const r = this.rag;
    r.vx = vx; r.vz = vz; r.vy = vy; r.spin = spin; r.settled = false; r.air = true; r.pv = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 6);
    r.target = Math.random() < 0.5 ? -Math.PI / 2 : Math.PI / 2;
    this.y = groundY(this.x, this.z);
  }
  hitByCar(c, lf, ll) {
    if (this.hitCD > 0 || this.inside) return;
    const s = c.speed;
    const fx = Math.sin(c.a), fz = Math.cos(c.a);
    if (s < 3.2 || (this.dead && this.rag && this.rag.air)) {
      // nudge aside
      const side = ll >= 0 ? 1 : -1, hw = c.T.w / 2 + 0.4;
      this.x = c.x + fz * side * hw + fx * lf; this.z = c.z - fx * side * hw + fz * lf;
      if (this.rag) { this.rag.vx += c.vx * 0.5; this.rag.vz += c.vz * 0.5; }
      else if (s > 1 && !this.isPlayer) bark(this, 'bump');
      return;
    }
    this.hitCD = 0.6;
    const dmg = this.isPlayer ? Math.min(42, s * 2.2) : s * s * 0.3 + 5, mine = c.driver === 'player', by = mine ? 'player' : null, wasDead = this.dead;
    sfx('thud', this.x, this.z, clamp(s / 12, 0.5, 1.5)); if (s > 9) { sfx('splat', this.x, this.z); sfx('bump', this.x, this.z, 0.9, 0.8); }
    this.hurt(dmg, c.x, c.z, by, 'car', pick(['torso', 'legL', 'legR']), [fx, fz]);
    // thrown off the bumper: faster means higher, and off-centre hits spin away to the side
    const side = clamp(ll / (c.T.w / 2), -1, 1) * (1.5 + s * 0.18), k = wasDead ? 0.55 : 0.75 + Math.min(0.35, s * 0.02), hi = wasDead ? Math.min(3, s * 0.12) : Math.min(10, 1.4 + s * 0.34);
    const vx = c.vx * k + fz * side, vz = c.vz * k - fx * side;
    if (this.dead) { this.launch(vx, hi, vz, (Math.random() - 0.5) * (4 + s * 0.6)); if (wasDead && s > 14 && Math.random() < 0.5) this.dismember(pick(LIMBS), fx, fz, 80); }
    else this.goDown(vx, vz, 1.2 + s * 0.12, !this.isPlayer && !this.isCop && this.hp < 14, hi * 0.7);
    if (mine) { shake(0.25 + s * 0.03); kick(fx, fz, -0.02 * s); if (s > 8) hitstop(Math.min(0.06, s * 0.0028)); if (s > 10 && Math.random() < 0.5) particle(c.x + fx * 1.6, c.y + 1.3, c.z + fz * 1.6, 0, 0.5, 0, 0.4, 0.5, '#a3191b', { s1: 0.9 }); }
    c.vx *= 0.955; c.vz *= 0.955;
    if (c.damage) c.damage(s * 0.25);
    if (c.ai && c.driver === 'ai') c.ai.panic = 6;
  }
  blast(x, z, f, by) {
    const dx = this.x - x, dz = this.z - z, d = Math.hypot(dx, dz) || 1;
    if (this.inside || this.inCar) return;
    this.hurt(170 * f + 10, x, z, by, 'blast', 'torso', [dx / d, dz / d]);
    if (this.dead) this.launch((dx / d) * 14 * f + this.vx, 6 + 9 * f, (dz / d) * 14 * f + this.vz, (Math.random() - 0.5) * 16);
    else this.goDown((dx / d) * 11 * f, (dz / d) * 11 * f, 1.4 + f, false, 3 + 5 * f);
  }

  // ---------- reactions ----------
  panic(x, z, hurt = false) {
    if (this.dead || this.isPlayer || this.isCop || this.inCar || this.inside || this.rag) return;
    if (this.state === 'fight' || (this.state === 'handsup' && !hurt)) return;
    const d = Math.hypot(this.x - x, this.z - z);
    this.fromX = x; this.fromZ = z; if (this.ally) return;
    if (this.keep && this.tough) { if (d < 40) { this.state = 'fight'; this.target = G.player; } return; }
    if (this.armed && Math.random() < 0.4 && !hurt) { this.state = 'fight'; this.target = G.player; this.stateT = 0; bark(this, 'fight'); return; }
    if (this.interiorNpc) { this.state = 'cower'; this.stateT = 1e9; return; }
    if (this.state === 'flee') { this.stateT = Math.max(this.stateT, 5); return; }
    // nobody reacts on the same frame: a jolt first, then they bolt (or freeze up)
    const first = this.state !== 'startle' && this.state !== 'cower';
    if (!hurt && first) { this.state = 'startle'; this.stateT = 0.12 + Math.random() * 0.45 + d * 0.008; this.vx = this.vz = 0; if (Math.random() < 0.35) say(this, 'scream'); return; }
    if (!hurt && d < 10 && this.nerve < 0.28 && this.state !== 'cower') { this.state = 'cower'; this.stateT = 3 + Math.random() * 5; bark(this, 'plead'); return; }
    this.state = 'flee'; this.stateT = 6 + Math.random() * 7; this.fleeT = 0; this.faceYaw = undefined;
    if (Math.random() < 0.5) { bark(this, 'panic'); say(this, 'scream', 0.9); }
  }
  // pick the clearest way out: away from the danger, not into a wall, the sea or traffic
  fleeDir() {
    const ax = this.x - this.fromX, az = this.z - this.fromZ, l = Math.hypot(ax, az) || 1; let best = -1e9, bx = ax / l, bz = az / l;
    // a doorway close by, and not past the threat, beats running
    if (!this.fleeDoor && Math.random() < 0.4) for (const q of W.doors || []) { const dx = q.x - this.x, dz = q.z - this.z, d = Math.hypot(dx, dz); if (d < 13 && (dx * ax + dz * az) / (d * l || 1) > -0.2) { this.fleeDoor = q; break; } }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + this.phase, dx = Math.sin(a), dz = Math.cos(a); let sc = ((dx * ax + dz * az) / l) * 2 + Math.random() * 0.4;
      for (const t of [1.5, 3.5, 6]) if (pointInBuilding(this.x + dx * t, this.z + dz * t)) { sc -= 4 / t; break; }
      if (!isLand(this.x + dx * 6, this.z + dz * 6)) sc -= 3;
      if (onRoad(this.x + dx * 4, this.z + dz * 4)) sc -= 0.45;
      if (this.fdx !== undefined) sc += (dx * this.fdx + dz * this.fdz) * 0.7;
      if (sc > best) { best = sc; bx = dx; bz = dz; }
    }
    this.fdx = bx; this.fdz = bz;
  }
  // throw yourself out of the way of a car
  dive(dx, dz) { this.state = 'dive'; this.stateT = 0.55; this.vx = dx * 7.5; this.vz = dz * 7.5; this.yaw = Math.atan2(dx, dz); bark(this, 'dive'); if (Math.random() < 0.6) say(this, 'hey'); }
  // what this person notices right now, checked a few times a second
  sense(dt) {
    this.senseT -= dt; if (this.senseT > 0 || this.keep) return false; const step = 0.16; this.senseT = step;
    const pl = G.player, st = this.state; if (G.state !== 'play' || st === 'fight' || st === 'flee' || st === 'dive' || st === 'startle' || st === 'toCar') return false;
    const me = G.interior ? !!this.interiorNpc : !this.interiorNpc; if (!me) return false;
    const dx = this.x - pl.x, dz = this.z - pl.z, d = Math.hypot(dx, dz);
    // a car bearing down on them
    if (!this.interiorNpc) for (const c of G.fastCars || []) {
      const sp = c.speed; if (sp < 1) continue; // the car may have stopped since the fast-car list was built
      const rx = this.x - c.x, rz = this.z - c.z, f = (rx * c.vx + rz * c.vz) / sp; if (f < 1 || f > sp * 0.85 + 2) continue;
      const lat = (rx * c.vz - rz * c.vx) / sp; if (Math.abs(lat) > c.T.w / 2 + 0.9) continue;
      if (c.id === this.dodged) continue; this.dodged = c.id; if (Math.random() > 0.55 + this.nerve * 0.35) continue;
      const s = lat >= 0 ? 1 : -1; this.dive((c.vz / sp) * s, (-c.vx / sp) * s); return true;
    }
    if (pl.dead || pl.inCar) { this.aimedT = 0; this.nervous = Math.max(0, this.nervous - step * 0.2); }
    else if (d < 15) {
      const gun = pl.aiming, da = Math.abs(wrapAngle(Math.atan2(dx, dz) - pl.aim));
      if (gun && d < 14 && da < 0.12 + 0.55 / Math.max(1, d) && lineOfSight(pl.x, pl.z, this.x, this.z)) {
        this.aimedT += step; this.fromX = pl.x; this.fromZ = pl.z;
        if (this.aimedT > 0.22 && st !== 'handsup') {
          if (this.armed || (this.tough && d < 4)) { this.state = 'fight'; this.target = pl; bark(this, 'fight'); return true; }
          this.report = 0; this.onCall = null; this.state = 'handsup'; this.stateT = 1.6; this.held = 0; bark(this, 'surrender'); if (Math.random() < 0.5) say(this, 'hey', 0.8); if (G.fn.crime && !G.interior) G.fn.crime(4, this.x, this.z); return true;
        }
        if (st === 'handsup') this.stateT = 1.6;
      } else this.aimedT = Math.max(0, this.aimedT - step * 2);
      // waving a gun about in the street wears on people's nerves
      if (gun && d < 11 && st !== 'handsup' && st !== 'cower' && !this.interiorNpc && lineOfSight(pl.x, pl.z, this.x, this.z)) {
        this.nervous += step * (1.25 - d / 11) * (1.3 - this.nerve);
        if (this.nervous > 0.9) { this.nervous = 0; this.fromX = pl.x; this.fromZ = pl.z; bark(this, 'gun'); if (this.nerve > 0.75 && G.fn.crime) G.fn.crime(6, this.x, this.z); if (this.state !== 'call') this.panic(pl.x, pl.z); return true; }
      } else this.nervous = Math.max(0, this.nervous - step * 0.15);
      // walked into them
      if (d < 1.15 && st !== 'handsup' && st !== 'cower' && G.time - (this.bumpT || -9) > 1.5) {
        const sp = Math.hypot(pl.vx, pl.vz); if (sp > 3) {
          this.bumpT = G.time; this.bumps = (this.bumps || 0) + 1;
          if (sp > 9) { this.goDown(pl.vx * 0.5, pl.vz * 0.5, 1); sfx('thud', this.x, this.z, 0.7); bark(this, 'bump', 1); if (G.fn.crime) G.fn.crime(1, this.x, this.z); return true; }
          this.vx += (dx / (d || 1)) * 3; this.vz += (dz / (d || 1)) * 3; this.knockT = 0.2; say(this, 'hey', 0.7); bark(this, this.bumps > 1 ? 'angry' : 'bump', 1);
          if (this.bumps > 1 && (this.tough || this.bumps > 3)) { this.state = this.tough ? 'fight' : 'confront'; this.target = pl; this.stateT = 4; }
          return true;
        }
      }
      if (d < 4 && !gun && st === 'walk' && Math.random() < 0.006) bark(this, 'hello');
    }
    // somebody lying in the street
    if (!this.interiorNpc && (st === 'walk' || st === 'idle' || st === 'sit' || st === 'chat')) for (const q of G.peds) {
      if (!q.rag || q === this.saw || Math.abs(q.x - this.x) > 9 || Math.abs(q.z - this.z) > 9 || (!q.dead && !q.wounded)) continue;
      if (!lineOfSight(this.x, this.z, q.x, q.z)) continue;
      this.saw = q; const r = Math.random(); this.faceYaw = Math.atan2(q.x - this.x, q.z - this.z);
      if (r < 0.4) { this.state = 'film'; this.stateT = 5 + Math.random() * 6; bark(this, 'film'); }
      else if (r < 0.6 && !q.reported && q.killedByPlayer) { q.reported = true; this.state = 'call'; this.stateT = 3.2; this.vx = this.vz = 0; this.report = 14; const X = q.x, Z = q.z; this.onCall = () => { if (!this.dead && G.fn.crimeAt) G.fn.crimeAt(14, X, Z, 'Someone found a body'); this.report = 0; }; bark(this, 'body', 1); }
      else { bark(this, 'body', 1); this.panic(q.x, q.z, Math.random() < 0.5); }
      return true;
    }
    return false;
  }

  // ---------- update ----------
  update(dt) {
    if (this.inCar) { this.x = this.inCar.x; this.z = this.inCar.z; return; }
    if (this.inside) { this.stateT -= dt; if (this.stateT <= 0) this.comeOut(); return; }
    if (this.hitCD > 0) this.hitCD -= dt;
    if (this.flinch > 0) this.flinch -= dt;
    if (this.bleed > 0) this.doBleed(dt);
    if (this.dead) { this.updateRag(dt); return; }
    if (this.limp > 0) this.limp -= dt;
    if (this.rag) { this.updateDown(dt); return; }
    if (this.upT > 0) { this.upT -= dt; this.vx = this.vz = 0; this.animate(dt); return; }
    if (this.knockT > 0) { this.knockT -= dt; const f = Math.exp(-7 * dt); this.vx *= f; this.vz *= f; }
    else if (!this.isPlayer) {
      if (this.isCop) { if (G.fn.copThink) G.fn.copThink(this, dt); }
      else this.think(dt);
    }
    if (this.lost.legL || this.lost.legR) { this.vx *= 0.25; this.vz *= 0.25; } else if (this.limp > 0 && !this.isPlayer) { const k = 0.6 + 0.2 * Math.sin(this.phase); this.vx *= k; this.vz *= k; }
    this.move(dt);
    this.animate(dt);
  }
  doBleed(dt) {
    this.bleed -= dt * (this.dead ? 0.25 : 0.8);
    if (Math.random() < dt * (3 + this.bleed * 2)) {
      const y = this.rag ? this.rag.cy : this.y + 1;
      particle(this.x + (Math.random() - 0.5) * 0.3, y, this.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6, 1, 0.1, '#9e1a1c', { g: 20, blood: true });
    }
    if (!this.dead && Math.random() < dt * 1.5) decal(this.x, this.z, 0.25 + Math.random() * 0.25, '#7a0f14');
  }
  updateRag(dt) {
    const r = this.rag; if (!r) return;
    const gy = groundY(this.x, this.z);
    const floor = gy + 0.16 * CS;
    r.vy -= 24 * dt;
    r.cy += r.vy * dt;
    if (r.air && r.cy <= floor + 0.02 && r.vy <= 0) r.air = false;
    const air = r.air;
    const fr = air ? Math.exp(-0.3 * dt) : Math.exp(-5 * dt);
    r.vx *= fr; r.vz *= fr;
    const p = { x: this.x + r.vx * dt, z: this.z + r.vz * dt };
    circleVsWorld(p, 0.4, (nx, nz) => { const vn = r.vx * nx + r.vz * nz; if (vn < 0) { r.vx -= 1.6 * vn * nx; r.vz -= 1.6 * vn * nz; if (vn < -6) { sfx('thud', this.x, this.z); decal(p.x, p.z, 0.8, '#7a0f14'); } } });
    this.x = p.x; this.z = p.z;
    this.yaw += r.spin * dt; r.spin *= Math.exp(-(air ? 0.5 : 6) * dt);
    if (air) { r.pitch += r.pv * dt; r.roll += r.rv * dt; }
    else {
      if (r.cy < floor) {
        if (r.vy < -5) { sfx('thud', this.x, this.z); decal(this.x, this.z, 0.6 + Math.random() * 0.4, '#7a0f14'); this.bleed = Math.max(this.bleed, 2); r.vy *= -0.25; r.pv *= 0.4; }
        else r.vy = 0;
        r.cy = floor;
      }
      // fall over / settle flat
      const tgt = Math.abs(wrapAngle(r.pitch - Math.PI / 2)) < Math.abs(wrapAngle(r.pitch + Math.PI / 2)) ? Math.PI / 2 : -Math.PI / 2;
      if (!r.settled) {
        if (Math.abs(r.pitch) < 1.2 && Math.abs(r.pv) < 1) r.pv += Math.sign(r.target) * 9 * dt;
        r.pitch += r.pv * dt;
        if (Math.abs(r.pitch) >= Math.PI / 2 - 0.05 || Math.abs(wrapAngle(r.pitch - tgt)) < 0.1) { r.pitch = tgt; r.pv = 0; r.settled = true; sfx('thud', this.x, this.z); }
        // body height while toppling: hips drop toward the floor
        const t = clamp(Math.abs(r.pitch) / (Math.PI / 2), 0, 1);
        r.cy = Math.max(r.cy, gy + 0.9 * this.o.H * CS * Math.cos(Math.abs(r.pitch) * 0.98) + 0.16 * CS * t);
        r.cy = Math.min(r.cy, gy + 0.9 * this.o.H * CS); r.vy = 0;
      } else { r.pitch = tgt; r.roll *= Math.exp(-4 * dt); }
    }
    if (r.twitch > 0) r.twitch -= dt;
    // pose: limbs splay
    // limbs: loose pendulums dragged around by the body's own motion, with stiff stops
    const P = this.pose, tw = r.twitch > 0 ? Math.sin(G.time * 60) * 0.3 : 0, h = Math.min(dt, 0.02);
    if (!r.L) { r.L = {}; for (const k of ['armL', 'armR', 'legL', 'legR', 'outL', 'outR', 'kneeL', 'kneeR', 'elbowL', 'elbowR', 'head', 'lean', 'twist']) r.L[k] = (Math.random() - 0.5) * 8; r.rest = { armL: -0.3 - Math.random() * 1.6, armR: 0.4 - Math.random() * 1.8, legL: Math.random() * 0.5 - 0.1, legR: -Math.random() * 0.4, outL: 0.5 + Math.random() * 0.9, outR: 0.4 + Math.random() * 0.9, kneeL: Math.random() * 1.1, kneeR: Math.random() * 0.5, elbowL: Math.random() * 1.2, elbowR: Math.random() * 0.9, head: (Math.random() - 0.5) * 0.7, lean: (Math.random() - 0.5) * 0.3, twist: (Math.random() - 0.5) * 0.5 }; }
    const sw = air ? r.pv * 1.1 + r.vy * 0.12 : 0, wob = air ? Math.sin(G.time * 13 + this.phase) * 9 : 0, stiff = air ? 14 : 46, damp = air ? 2.2 : 9;
    for (const k in r.L) {
      const drive = air ? (k === 'armL' || k === 'legR' ? -sw * 7 + wob : k === 'armR' || k === 'legL' ? -sw * 7 - wob : k[0] === 'o' ? Math.abs(r.spin) * 5 + 8 : k === 'head' ? -sw * 3 : 0) : 0;
      r.L[k] += ((r.rest[k] - P[k]) * stiff + drive - r.L[k] * damp) * h;
      const lo = k[0] === 'k' || k[0] === 'e' ? 0 : k[0] === 'o' ? -0.2 : k === 'head' || k === 'lean' || k === 'twist' ? -0.6 : -2.6, hi = k === 'head' || k === 'lean' || k === 'twist' ? 0.6 : 2.2;
      P[k] += r.L[k] * h; if (P[k] < lo) { P[k] = lo; r.L[k] *= -0.3; } else if (P[k] > hi) { P[k] = hi; r.L[k] *= -0.3; }
    }
    P.legL += tw * 0.2; P.armR -= tw * 0.2; P.bob = P.crouch = 0; P.legOut += (0.18 - P.legOut) * Math.min(1, dt * 6);
    // blood pool grows under the body once it's lying still
    if ((this.dead || this.wounded) && this.bled !== false && r.settled && Math.hypot(r.vx, r.vz) < 0.3) {
      if (this.pool < 0) { this.pool = decal(this.x, this.z, 0.3, '#6d0d11', Math.random() * 3); this.poolSize = 0.3; this.poolX = this.x; this.poolZ = this.z; }
      if (this.poolSize < 2.6 && (this.bleed > 0 || this.poolSize < 1.6)) { this.poolSize += dt * 0.35; growDecal(this.pool, this.poolSize, this.poolX, this.poolZ); }
    }
  }
  move(dt) {
    if (!this.isPlayer && !this.dead) {
      let px = 0, pz = 0;
      for (const o of G.peds) {
        if (o === this || o.inCar || o.inside || o.dead) continue;
        const ex = this.x - o.x, ez = this.z - o.z;
        if (ex > 0.9 || ex < -0.9 || ez > 0.9 || ez < -0.9) continue;
        const e = Math.hypot(ex, ez);
        if (e < 0.85) { const k = (0.85 - e) / 0.85; if (e < 1e-3) { px += Math.random() - 0.5; pz += Math.random() - 0.5; } else { px += (ex / e) * k; pz += (ez / e) * k; } }
      }
      this.x += px * 2.2 * dt; this.z += pz * 2.2 * dt;
    }
    const p = { x: this.x + this.vx * dt, z: this.z + this.vz * dt };
    circleVsWorld(p, 0.45);
    this.x = p.x; this.z = p.z;
    const gy = this.swim ? -2.05 + Math.sin(G.time * 3 + this.phase) * 0.06 : groundY(this.x, this.z); this.y += (gy - this.y) * Math.min(1, dt * 8);
  }
  animate(dt) {
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > 1 && !this.swim && (this.isPlayer || sp > 3)) { const k = Math.floor((this.phase + (sp > 3.4 ? 0 : 0.8)) / Math.PI); if (k !== this.stepK) { this.stepK = k; sfx(G.interior || this.y > 0.2 || onRoad(this.x, this.z) ? 'step' : 'stepsoft', this.x, this.z, this.isPlayer ? Math.min(1.5, 0.6 + sp * 0.09) : 0.7); } }
    // facing
    let want = this.yaw;
    if (this.aiming || this.state === 'fight' || this.punchT > 0) want = this.aim;
    else if (sp > 0.3) want = Math.atan2(this.vx, this.vz);
    else if (this.faceYaw !== undefined) want = this.faceYaw;
    this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * (this.isPlayer ? 18 : 9));
    const P = this.pose, T = P2;
    for (const k in T) T[k] = 0;
    T.outL = T.outR = 0.07; T.elbowL = T.elbowR = 0.25;
    const run = sp > 3.4, A = clamp(sp / (run ? 6 : 1.8), 0, 1) * (run ? 1.05 : 0.6);
    this.phase += dt * (run ? sp * 1.9 : sp * 3.1 + 0.001);
    const s = Math.sin(this.phase);
    if (sp > 0.15) {
      T.legL = s * A; T.legR = -s * A;
      T.kneeL = Math.max(0, Math.sin(this.phase + 1.6)) * A * 1.5 + 0.05; T.kneeR = Math.max(0, Math.sin(this.phase + 1.6 + Math.PI)) * A * 1.5 + 0.05;
      T.armL = -s * A * 0.8; T.armR = s * A * 0.8;
      T.elbowL = T.elbowR = run ? 1.3 : 0.35;
      T.bob = Math.abs(Math.cos(this.phase)) * (run ? 0.12 : 0.05);
      T.lean = run ? 0.22 : 0.03;
    } else {
      const br = Math.sin(G.time * 2 + this.phase) * 0.03;
      T.armL = br; T.armR = -br;
    }
    const st = this.state;
    if (st === 'sit') { T.legL = T.legR = -1.5; T.kneeL = T.kneeR = 1.5; T.crouch = 0.43 * this.o.H; T.armL = T.armR = -0.5; T.elbowL = T.elbowR = 0.7; T.lean = -0.08; }
    else if (st === 'cower') { T.crouch = 0.42 * this.o.H; T.legL = T.legR = -1.1; T.kneeL = T.kneeR = 2.0; T.lean = 0.55; T.armL = T.armR = -2.7; T.elbowL = T.elbowR = 2.2; T.outL = T.outR = 0.35; T.head = 0.4; T.bob = Math.sin(G.time * 30) * 0.01; }
    else if (st === 'handsup') { T.armL = T.armR = -2.75 + Math.sin(G.time * 22 + this.phase) * 0.04; T.outL = T.outR = 0.3; T.elbowL = T.elbowR = 0.35; T.lean = -0.06; }
    else if (st === 'startle') { T.crouch = 0.2 * this.o.H; T.kneeL = T.kneeR = 0.7; T.legL = T.legR = -0.4; T.lean = 0.35; T.armL = T.armR = -1.9; T.elbowL = T.elbowR = 1.9; }
    else if (st === 'film') { T.armR = -1.5; T.elbowR = 0.5; T.outR = -0.3; T.armL = -1.4; T.elbowL = 0.7; T.outL = -0.35; }
    else if (st === 'confront') { const q = Math.sin(G.time * 11 + this.phase); T.armR = -1.5 + q * 0.4; T.elbowR = 0.4; T.armL = -0.4 - q * 0.3; T.elbowL = 1.1; T.lean = 0.16; }
    else if (st === 'dive') { T.lean = 1.0; T.armL = T.armR = -2.6; T.legL = 0.5; T.legR = 0.8; T.crouch = 0.25; }
    else if (st === 'flee') { T.armL = -1.7 + s * 0.9; T.armR = -1.7 - s * 0.9; T.elbowL = T.elbowR = 1.0; }
    else if (st === 'cover' && !this.aiming) { T.crouch = 0.4 * this.o.H; T.legL = -1.3; T.kneeL = 1.6; T.legR = 0.3; T.kneeR = 1.9; T.lean = 0.35; T.armR = -0.6; T.elbowR = 0.9; }
    else if (st === 'call') { T.armR = -2.5; T.elbowR = 2.5; T.outR = -0.25; T.head = -0.1; }
    else if (st === 'chat') { T.armL = -0.5 + Math.sin(G.time * 4 + this.phase) * 0.35; T.elbowL = 1.0; T.armR = -0.2; T.elbowR = 0.6 + Math.sin(G.time * 3) * 0.3; T.head = Math.sin(G.time * 2.3 + this.phase) * 0.08; }
    else if (st === 'idle' && this.idleKind === 'wave') { T.armL = -2.8; T.outL = 0.4 + Math.sin(G.time * 9) * 0.3; T.elbowL = 0.4; }
    else if (st === 'idle' && this.idleKind === 'phone') { T.armR = -1.2; T.elbowR = 1.6; T.outR = -0.4; T.head = 0.35; }
    if (st === 'fight' && !this.aiming) { T.armL = T.armR = -1.1; T.elbowL = T.elbowR = 1.8; T.outL = T.outR = -0.2; T.lean = 0.12; }
    if (this.aiming) {
      const w = WEAPONS[this.gunType] || WEAPONS[1];
      T.armR = -Math.PI / 2 + 0.05; T.elbowR = 0.05; T.outR = -0.08; T.twist = 0;
      if (w.hands === 2) { T.armL = -1.35; T.elbowL = 0.55; T.outL = -0.55; T.twist = 0.15; }
      if (this.recoil > 0) { T.armR -= this.recoil * 0.6; this.recoil -= dt * 6; }
    }
    if (this.punchT > 0) {
      this.punchT -= dt;
      const t = this.punchT / 0.3, k = Math.sin((1 - t) * Math.PI);
      if (this.punchHand) { T.armL = -1.6 * k - 0.4; T.elbowL = 1.4 * (1 - k); T.outL = -0.25 * k; T.twist = -0.4 * k; }
      else { T.armR = -1.6 * k - 0.4; T.elbowR = 1.4 * (1 - k); T.outR = -0.25 * k; T.twist = 0.4 * k; }
      T.lean = 0.2 * k;
    }
    if (this.flinch > 0) { T.lean -= 0.45; T.head -= 0.4; T.twist += 0.35 * Math.sign(Math.sin(this.phase * 7)); T.armL -= 0.5; }
    if (this.limp > 0) T.crouch += Math.max(0, Math.sin(this.phase)) * 0.14;
    if (this.upT > 0) { T.crouch = 0.45 * (this.upT / 0.55); T.lean = 0.9 * (this.upT / 0.55); T.kneeL = 1.6; T.legL = -1.1; T.kneeR = 1.2; }
    if (this.isPlayer && G.reloadT > 0 && this.aiming) { T.armL = -1.0 + Math.sin(G.time * 13) * 0.25; T.elbowL = 1.3; T.outL = -0.6; T.armR = -1.15; T.elbowR = 0.5; }
    if (this.swim) {
      // front crawl: arms windmill, legs flutter, body leans forward
      const t = G.time * (sp > 2 ? 5 : 2.5) + this.phase;
      T.armL = -1.6 + Math.sin(t) * 1.6; T.armR = -1.6 - Math.sin(t) * 1.6; T.elbowL = T.elbowR = 0.3; T.outL = T.outR = 0.25;
      T.legL = Math.sin(t * 2) * 0.3; T.legR = -Math.sin(t * 2) * 0.3; T.kneeL = T.kneeR = 0.2; T.lean = sp > 1 ? 0.6 : 0.1; T.head = -0.2; T.bob = 0;
    }
    if (this.swim) this.aiming = false;
    this.gunVisible = !this.swim && this.aiming || (this.isCop && this.gunType > 0) || (st === 'fight' && this.armed);
    lerpPose(P, T, Math.min(1, dt * (this.punchT > 0 ? 30 : 14)));
    P.bob = T.bob;
  }

  // ---------- civilian brain ----------
  think(dt) {
    this.stateT -= dt;
    if (this.sense(dt)) return;
    if (this.state === 'handsup') { this.handsUp(dt); return; }
    if (this.interiorNpc) {
      // people inside stay put: they idle or sit, and cower if trouble starts
      if (this.state === 'walk' || this.state === 'flee') { this.state = 'cower'; this.stateT = 1e9; }
      if (this.state === 'fight') { /* fall through to the fight logic */ }
      else if (this.state === 'cower' || this.state === 'call') { this.vx = this.vz = 0; this.faceYaw = Math.atan2(this.x - (this.fromX ?? this.x), this.z - (this.fromZ ?? this.z + 1)) + Math.PI; if (this.state === 'call' && this.stateT <= 0) { this.onCall && this.onCall(); this.state = 'cower'; this.stateT = 1e9; } return; }
      else { this.vx = this.vz = 0; if (this.idleKind === 'dance') { this.faceYaw += Math.sin(G.time * 2 + this.phase) * 0.05; } return; }
    }
    switch (this.state) {
      case 'startle': this.vx *= 0.8; this.vz *= 0.8; this.faceYaw = Math.atan2(this.fromX - this.x, this.fromZ - this.z); if (this.stateT <= 0) { this.faceYaw = undefined; this.panic(this.fromX, this.fromZ); } return;
      case 'dive': { const f = Math.exp(-3.2 * dt); this.vx *= f; this.vz *= f; if (this.stateT <= 0) { this.upT = 0.4; this.state = 'confront'; this.stateT = 2.2; this.fromX = G.player.x; this.fromZ = G.player.z; if (this.nerve < 0.5) this.panic(G.player.x, G.player.z, true); else bark(this, 'angry', 1); } return; }
      case 'ride': return;
      case 'film': this.vx = this.vz = 0; if (this.stateT <= 0) { this.state = 'walk'; this.faceYaw = undefined; this.pickDest(); } return;
      case 'confront': {
        const t = G.player, tp = t.inCar || t, dx = tp.x - this.x, dz = tp.z - this.z, d = Math.hypot(dx, dz) || 1, stop = t.inCar ? 3.2 : 1.9;
        this.faceYaw = Math.atan2(dx, dz); if (d > stop && d < 16) { this.vx = (dx / d) * 3.4; this.vz = (dz / d) * 3.4; } else this.vx = this.vz = 0;
        if (Math.random() < dt * 0.7) { bark(this, 'angry'); say(this, Math.random() < 0.5 ? 'hey' : 'talk', 1.2); }
        if (this.stateT <= 0 || d > 18) { this.faceYaw = undefined; if (this.tough && d < 8) { this.state = 'fight'; this.target = t; } else if (this.ownCar) this.backToCar(); else { this.state = 'walk'; this.pickDest(); } }
        return;
      }
      case 'flee': {
        this.fleeT -= dt; if (this.fleeT <= 0) { this.fleeT = 0.45 + Math.random() * 0.3; this.fleeDir(); if (Math.random() < 0.1) say(this, 'scream', 0.7); }
        const sp = 5.2 + this.nerve * 1.6; let dx = this.fdx, dz = this.fdz;
        if (this.fleeDoor) { const q = this.fleeDoor, ex = q.x - this.x, ez = q.z - this.z, e = Math.hypot(ex, ez); if (e < 0.9) { this.fleeDoor = null; this.poi = null; this.inside = true; this.stateT = 25 + Math.random() * 20; this.hideAt = q; return; } dx = ex / e; dz = ez / e; }
        const k = Math.min(1, dt * 7); this.vx += (dx * sp - this.vx) * k; this.vz += (dz * sp - this.vz) * k;
        if (this.stateT <= 0) { this.state = 'walk'; this.fleeDoor = null; this.fdx = undefined; this.pickDest(); }
        return;
      }
      case 'cower': this.vx = this.vz = 0; this.faceYaw = Math.atan2(this.x - this.fromX, this.z - this.fromZ) + Math.PI; if (this.stateT <= 0) this.panic(this.fromX, this.fromZ, true); return;
      case 'call': this.vx = this.vz = 0; if (this.stateT <= 0) { if (this.onCall) this.onCall(); this.onCall = null; this.panic(this.x - Math.sin(this.yaw), this.z - Math.cos(this.yaw), true); } return;
      case 'fight': this.fight(dt); return;
      case 'sit': case 'idle': case 'chat':
        this.vx = this.vz = 0;
        if (this.stateT <= 0) { this.state = 'walk'; this.idleKind = null; this.faceYaw = undefined; this.pickDest(); }
        return;
      case 'wait': {
        this.vx = this.vz = 0;
        if (this.canCross(this.route[this.ri].cross) || this.stateT < -25) { this.state = 'walk'; this.crossing = true; this.ri++; }
        return;
      }
      case 'toCar': this.walkRoute(dt, () => this.enterOwnCar()); return;
      default: this.walkRoute(dt, () => this.arrive());
    }
  }
  handsUp(dt) {
    const pl = G.player; this.vx = this.vz = 0; this.faceYaw = Math.atan2(pl.x - this.x, pl.z - this.z); this.held = (this.held || 0) + dt;
    if (this.stateT <= 0 || pl.dead) { // the gun has moved off them
      if (this.interiorNpc) { this.state = 'cower'; this.stateT = 1e9; this.fromX = pl.x; this.fromZ = pl.z; } else { this.state = 'walk'; this.faceYaw = undefined; this.panic(pl.x, pl.z, true); if (this.nerve > 0.55 && G.fn.crime) G.fn.crime(8, this.x, this.z); }
    } else if (this.held > 5 && this.nerve > 0.82 && !this.interiorNpc) { this.state = 'walk'; this.panic(pl.x, pl.z, true); }
  }
  backToCar() {
    const c = this.ownCar; if (!c || c.wreck || c.driver || !G.cars.includes(c)) { this.ownCar = null; this.state = 'walk'; this.pickDest(); return; }
    this.faceYaw = undefined; const s = { x: c.x + Math.cos(c.a) * (c.T.w / 2 + 0.7), z: c.z - Math.sin(c.a) * (c.T.w / 2 + 0.7), cross: null }; this.route = [s]; this.ri = 0; this.state = 'toCar';
  }
  walkRoute(dt, done) {
    if (!this.route) { this.pickDest(); if (!this.route) { this.vx = this.vz = 0; return; } }
    let wp = this.route[this.ri];
    if (!wp) { done(); return; }
    let dx = wp.x - this.x, dz = wp.z - this.z, d = Math.hypot(dx, dz);
    if (d < 0.45) {
      if (wp.cross && !this.crossing) {
        if (!this.canCross(wp.cross)) { this.state = 'wait'; this.stateT = 0; this.faceYaw = Math.atan2(this.route[this.ri + 1].x - this.x, this.route[this.ri + 1].z - this.z); this.vx = this.vz = 0; return; }
        this.crossing = true;
      } else this.crossing = false;
      this.ri++;
      wp = this.route[this.ri];
      if (!wp) { done(); return; }
      dx = wp.x - this.x; dz = wp.z - this.z; d = Math.hypot(dx, dz) || 1;
    }
    let sp = this.walkSpeed * (this.crossing ? 1.35 : 1);
    // everyone keeps to their own line on the pavement instead of one single file
    const prev = this.route[this.ri - 1];
    if (prev && !wp.cross && !this.crossing) {
      const sx = wp.x - prev.x, sz = wp.z - prev.z, sl = Math.hypot(sx, sz) || 1;
      const ox = (-sz / sl) * this.lane, oz = (sx / sl) * this.lane;
      const ex = wp.x + ox - this.x, ez = wp.z + oz - this.z, el = Math.hypot(ex, ez);
      if (el > 0.6 && !pointInBuilding(this.x + ox * 0.2, this.z + oz * 0.2)) { dx = ex; dz = ez; d = el; }
    }
    let vx = (dx / d) * sp, vz = (dz / d) * sp;
    // keep personal space and say hi sometimes
    for (const o of G.peds) {
      if (o === this || o.inCar || o.inside || o.dead) continue;
      const ex = this.x - o.x, ez = this.z - o.z, e2 = ex * ex + ez * ez;
      if (e2 > 1.4 || e2 < 1e-4) continue;
      const e = Math.sqrt(e2);
      // sidestep to the right of the walking direction
      vx += (ex / e) * 0.9 + (dz / d) * 0.5; vz += (ez / e) * 0.9 - (dx / d) * 0.5;
      if (!o.isPlayer && !o.isCop && o.state === 'walk' && this.state === 'walk' && !this.crossing && Math.random() < 0.004 && G.time - (this.chatT || -99) > 40) {
        this.startChat(o);
        return;
      }
    }
    this.vx = vx; this.vz = vz;
  }
  startChat(o) {
    const t = 4 + Math.random() * 6;
    for (const [a, b] of [[this, o], [o, this]]) { a.state = 'chat'; a.stateT = t; a.chatT = G.time; a.faceYaw = Math.atan2(b.x - a.x, b.z - a.z); a.vx = a.vz = 0; }
  }
  canCross(cr) {
    if (!cr) return true;
    const n = cr.n, carAxis = cr.axis === 'NS' ? 'EW' : 'NS';
    if (n.light) {
      const t = (G.time + n.light.off) % 24;
      // walk phase: cars on the arm being crossed are red and won't be green for a while
      return lightState(n, carAxis) === 'R' && lightState(n, cr.axis) === 'G' && (cr.axis === 'EW' ? t < 7 : t > 12 && t < 19);
    }
    for (const c of G.cars) {
      if (c.speed < 1.5) continue;
      if (Math.abs(c.x - n.x) < 22 && Math.abs(c.z - n.z) < 22) {
        const tx = n.x - c.x, tz = n.z - c.z;
        if (tx * c.vx + tz * c.vz > 0) return false;
      }
    }
    return true;
  }
  pickDest() {
    this.crossing = false;
    const near = [];
    for (let k = 0; k < 24; k++) {
      const p = W.pois[(Math.random() * W.pois.length) | 0];
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < 18 || d > 170) continue;
      const w = p.kind === 'door' ? 1 : p.kind === 'bench' ? 0.7 : p.kind === 'beach' ? 0.9 : 0.5;
      if (Math.random() < w && p.users < (p.kind === 'door' ? (p.b && p.b.type === 'park' ? 2 : 4) : 1)) near.push(p);
      if (near.length > 3) break;
    }
    let poi = near.length ? near[(Math.random() * near.length) | 0] : null;
    if (!poi) { for (let k = 0; k < 30 && !poi; k++) { const q = W.pois[(Math.random() * W.pois.length) | 0]; if (q.users < 2 && Math.hypot(q.x - this.x, q.z - this.z) < 220) poi = q; } }
    if (!poi) poi = W.pois[(Math.random() * W.pois.length) | 0];
    this.setDest(poi);
  }
  setDest(poi) {
    if (this.poi) this.poi.users = Math.max(0, this.poi.users - 1);
    this.poi = poi; poi.users++;
    let target = poi;
    if (poi.beach) {
      const b = blockAt(poi.x, W.zs[W.NZ - 1] - W.RW / 2 - 2) || nearestBlock(poi.x, W.zs[W.NZ - 1] - 10);
      target = { b, t: ringParam(b, poi.x, b.maxZ), x: poi.x, z: poi.z };
    }
    this.route = walkRoute(this.x, this.z, target); this.ri = 0;
    this.state = this.state === 'toCar' ? 'toCar' : 'walk';
  }
  arrive() {
    const poi = this.poi; this.route = null;
    if (!poi) { this.pickDest(); return; }
    if (poi.kind === 'door' && poi.b && poi.b.type === 'park') { this.x += (Math.random() - 0.5) * 4; this.z += (Math.random() - 0.5) * 4; this.state = 'idle'; this.stateT = 6 + Math.random() * 10; this.idleKind = Math.random() < 0.3 ? 'phone' : Math.random() < 0.2 ? 'wave' : null; return; }
    if (poi.kind === 'door') {
      this.inside = true; this.stateT = 5 + Math.random() * 25; this.vx = this.vz = 0;
      return;
    }
    if (poi.kind === 'bench') { this.state = 'sit'; this.stateT = 8 + Math.random() * 20; this.x = poi.x; this.z = poi.z; this.yaw = this.faceYaw = poi.face; return; }
    if (poi.kind === 'beach') { this.state = 'sit'; this.stateT = 15 + Math.random() * 30; this.x = poi.x; this.z = poi.z; this.faceYaw = Math.PI * 0 + 0; return; }
    this.state = 'idle'; this.stateT = 5 + Math.random() * 10; this.faceYaw = poi.face; this.idleKind = Math.random() < 0.35 ? 'phone' : null;
  }
  comeOut() {
    this.inside = false;
    const poi = this.poi; if (this.hideAt) { const h = this.hideAt; this.hideAt = null; this.x = h.x; this.z = h.z; this.state = 'walk'; this.pickDest(); return; }
    if (poi) { this.x = poi.x + (Math.random() - 0.5) * 1.6; this.z = poi.z + (Math.random() - 0.5) * 1.6; this.yaw = (poi.face || 0) + Math.PI; poi.users = Math.max(0, poi.users - 1); }
    const car = this.ownCar;
    if (car && !car.wreck && !car.driver && car.ai && car.ai.mode === 'parked' && G.cars.includes(car)) {
      const fx = Math.sin(car.a), fz = Math.cos(car.a);
      // walk to the curb next to the driver's door
      const b = blockAt(car.x - fz * 3.2, car.z + fx * 3.2) || blockAt(car.x + fz * 3.2, car.z - fx * 3.2) || nearestBlock(car.x, car.z);
      const t = ringParam(b, car.x, car.z), rp = ringPoint(b, t);
      this.poi = null;
      this.route = walkRoute(this.x, this.z, { b, t, x: rp.x, z: rp.z });
      this.route.push({ x: car.x + (rp.x - car.x) * 0.45, z: car.z + (rp.z - car.z) * 0.45, cross: null });
      void fx; void fz;
      this.ri = 0; this.state = 'toCar';
    } else { this.ownCar = null; this.state = 'walk'; this.pickDest(); }
  }
  enterOwnCar() {
    const car = this.ownCar;
    if (!car || car.wreck || car.driver || !G.cars.includes(car)) { this.ownCar = null; this.state = 'walk'; this.pickDest(); return; }
    sfx('door', car.x, car.z);
    car.occ = this.o; car.driver = 'ai'; car.sleep = false;
    if (G.fn.leaveSpot) G.fn.leaveSpot(car);
    this.remove();
  }
  fight(dt) {
    const t = this.target && !this.target.dead ? this.target : null;
    if (!t || G.state !== 'play') { this.state = 'walk'; this.pickDest(); return; }
    const tp = t.inCar ? t.inCar : t;
    const dx = tp.x - this.x, dz = tp.z - this.z, d = Math.hypot(dx, dz) || 1;
    this.aim = Math.atan2(dx, dz);
    if (d > 45) { this.state = 'walk'; this.pickDest(); return; }
    if (this.armed) {
      this.gunType = 1; this.aiming = d < 22;
      if (d > 14) { this.vx = (dx / d) * 4.5; this.vz = (dz / d) * 4.5; } else { this.vx = this.vz = 0; }
      this.fireT -= dt;
      if (this.aiming && this.fireT <= 0 && lineOfSight(this.x, this.z, tp.x, tp.z)) { shoot(this, this.aim + (Math.random() - 0.5) * 0.1, THUG_GUN); this.fireT = 0.7 + Math.random() * 0.8; }
      return;
    }
    if (this.hp < this.maxHp * 0.3) { this.state = 'walk'; this.tough = false; bark(this, 'surrender', 1); this.panic(t.x, t.z, true); return; }
    if (d > 1.3) { this.vx = (dx / d) * 4.8; this.vz = (dz / d) * 4.8; return; }
    this.vx = this.vz = 0;
    this.fireT -= dt;
    if (t.rag) return;
    if (this.fireT <= 0) { this.fireT = 0.55 + Math.random() * 0.5; punch(this); if (Math.random() < 0.2) bark(this, 'fight'); }
  }
  remove() {
    if (this.poi) this.poi.users = Math.max(0, this.poi.users - 1);
    const k = G.peds.indexOf(this); if (k >= 0) G.peds.splice(k, 1);
  }
}
const zoneScream = (k) => (k === 'car' || k === 'blast' || Math.random() < 0.3) && k !== 'bleed';
const THUG_GUN = { ...WEAPONS[1], dmg: 9, spread: 0.08 };

export function punch(p) {
  p.punchT = 0.3; p.punchHand = !p.punchHand;
  const fx = Math.sin(p.aim), fz = Math.cos(p.aim);
  p.combo = G.time - (p.lastPunch || -9) < 0.95 ? (p.combo || 0) + 1 : 0;
  let hit = null, bd = 1.9;
  for (const o of G.peds) {
    if (o === p || o.inCar || o.inside) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
    if (d > bd || (dx * fx + dz * fz) / (d || 1) < 0.35) continue;
    hit = o; bd = d - (o.dead ? 0 : 0.5);
  }
  if (!hit) { sfx('swing', p.x, p.z); p.vx += fx * 1.5; p.vz += fz * 1.5; return null; }
  const heavy = p.combo % 3 === 2; p.lastPunch = G.time;
  sfx('punch', hit.x, hit.z, heavy ? 1.3 : 1, heavy ? 0.82 : 1);
  if (p.isPlayer) { hitstop(heavy ? 0.075 : 0.035); kick(fx, fz, heavy ? 0.6 : 0.28); shake(heavy ? 0.5 : 0.2); }
  if (hit.isPlayer && !heavy && Math.random() < 0.25) return hit;
  hit.hurt(hit.dead ? 4 : (heavy ? 19 : 10) + Math.random() * 5, p.x, p.z, p.isPlayer ? 'player' : null, 'punch', heavy ? 'head' : 'torso', [fx, fz]);
  if (hit.rag) { hit.rag.vx += fx * 3; hit.rag.vz += fz * 3; hit.rag.vy = 1.5; hit.rag.settled = false; hit.rag.pv = 0; }
  else if (heavy && !hit.dead && !hit.isPlayer) { hit.goDown(fx * 6.5, fz * 6.5, 1.5, false, 2.6); hit.bled = false; }
  if (p.isPlayer && !hit.dead && !hit.isCop && !hit.rag) { if (hit.tough) { hit.state = 'fight'; hit.target = p; } else hit.panic(p.x, p.z, true); }
  if (p.isPlayer && hit.isCop && G.fn.crime) G.fn.crime(15, hit.x, hit.z, true);
  return hit;
}

export function panicAt(x, z, r, src) {
  for (const p of G.peds) if (!p.dead && !p.rag && !p.isCop && !p.isPlayer && !p.inCar && !p.inside && Math.hypot(p.x - x, p.z - z) < r) p.panic(x, z);
  for (const c of G.cars) if (c.ai && c.driver === 'ai' && Math.hypot(c.x - x, c.z - z) < r) c.ai.panic = 6;
  void src;
}

// spawn a pedestrian on a sidewalk somewhere between rmin and rmax from (cx,cz)
export function spawnPedNear(cx, cz, rmin, rmax) {
  for (let tries = 0; tries < 20; tries++) {
    const a = Math.random() * Math.PI * 2, r = rmin + Math.random() * (rmax - rmin);
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const b = blockAt(x, z) || nearestBlock(x, z);
    if (!b) continue;
    const t = ringParam(b, x, z), p = ringPoint(b, t);
    const d = Math.hypot(p.x - cx, p.z - cz);
    if (d < rmin || d > rmax + 10 || pointInBuilding(p.x, p.z)) continue;
    if (G.peds.some((q) => !q.dead && Math.abs(q.x - p.x) < 7 && Math.abs(q.z - p.z) < 7)) continue;
    const ped = new Ped(makeOutfit(), p.x, p.z);
    ped.pickDest();
    return ped;
  }
  return null;
}

// ---------- shooting ----------
function pedHitZone(p) {
  const r = Math.random();
  if (p.rag) return r < 0.25 ? 'head' : r < 0.55 ? pick(LIMBS) : 'torso';
  return r < 0.13 ? 'head' : r < 0.4 ? pick(LIMBS) : 'torso';
}
const ZONE_MUL = { head: 3, torso: 1, armL: 0.6, armR: 0.6, legL: 0.65, legR: 0.65 };
export function shoot(sh, ang, w) {
  const y0 = sh.y + 1.25 * CS, byPlayer = sh.isPlayer, sx = Math.sin(ang), sz = Math.cos(ang);
  const ox = sh.x + sx * 0.9, oz = sh.z + sz * 0.9, big = w.type === 3 || w.type === 4;
  sfx(w.snd, sh.x, sh.z); if (w.type === 3) setTimeout(() => sfx('pump', sh.x, sh.z), 330);
  flash(ox + sx, y0, oz + sz, big ? 46 : 26, 16);
  // muzzle: a hot core, a spiky star and a curl of smoke
  particle(ox + sx * 0.5, y0, oz + sz * 0.5, sx * 3, 0, sz * 3, 0.05, big ? 0.85 : 0.6, '#fffdf0');
  for (let i = 0; i < (big ? 6 : 4); i++) { const a = ang + (Math.random() - 0.5) * 0.7, v = 9 + Math.random() * 16; particle(ox + sx * 0.5, y0, oz + sz * 0.5, Math.sin(a) * v, (Math.random() - 0.3) * 4, Math.cos(a) * v, 0.05 + Math.random() * 0.05, 0.26, '#ffd36b', { c1: '#ff7a1a', drag: 8 }); }
  for (let i = 0; i < 2; i++) particle(ox + sx * 0.7, y0, oz + sz * 0.7, sx * (2 + i * 2) + (Math.random() - 0.5), 0.8, sz * (2 + i * 2) + (Math.random() - 0.5), 0.5 + i * 0.25, 0.22, '#d8d4cc', { s1: 0.8, drag: 3.5, c1: '#8d8a88' });
  const ex = Math.cos(ang), ez = -Math.sin(ang);
  particle(sh.x - ex * 0.3, y0, sh.z - ez * 0.3, -ex * (3 + Math.random() * 1.5) , 4 + Math.random() * 2, -ez * (3 + Math.random() * 1.5), 2.5, 0.11, w.type === 3 ? '#c62828' : '#e0b040', { g: 22, bounce: 0.45 });
  if (Math.random() < 0.6) setTimeout(() => sfx('shell', sh.x, sh.z), 420);
  sh.recoil = big ? 0.7 : 0.45;
  if (byPlayer) { kick(-sx, -sz, w.punch || 0.3); shake((w.punch || 0.3) * 0.55); G.bloom = Math.min(0.16, (G.bloom || 0) + (w.bloom || 0)); if (!sh.inCar) { sh.vx -= sx * (w.punch || 0) * 2.2; sh.vz -= sz * (w.punch || 0) * 2.2; } }
  let any = false;
  // only test what is anywhere near the line of fire
  const near = (o, r) => { const dx = o.x - ox, dz = o.z - oz, f = dx * sx + dz * sz; return f > -r && f < w.range + r && Math.abs(dx * sz - dz * sx) < r + Math.max(0, f) * (Math.tan(w.spread) + 0.03); };
  const peds = G.peds.filter((p) => p !== sh && !p.inCar && !p.inside && near(p, 1.2)), cars = G.cars.filter((c) => c !== sh.inCar && near(c, 3.6));
  for (let k = 0; k < w.pellets; k++) {
    const a = ang + (Math.random() + Math.random() - 1) * 1.6 * w.spread, dx = Math.sin(a), dz = Math.cos(a);
    let hx = ox + dx * w.range, hz = oz + dz * w.range, hit = null, wall = null, dist = w.range;
    for (let t = 0.2; t < w.range; t += 0.3) {
      const x = ox + dx * t, z = oz + dz * t; wall = pointInBuilding(x, z, y0);
      if (wall) { hx = x; hz = z; dist = t; break; }
      for (const p of peds) { const rr = p.rag ? 0.75 : 0.6; if (Math.abs(p.x - x) < rr && Math.abs(p.z - z) < rr) { if (p.dead && Math.random() < 0.6) continue; hit = p; break; } }
      if (!hit) for (const c of cars) {
        // shooting over the hood of the car you're hiding behind
        if (sh.cover && sh.cover.car === c && t < 6) continue;
        const qx = x - c.x, qz = z - c.z; if (Math.abs(qx) > 3.5 || Math.abs(qz) > 3.5) continue;
        const fx = Math.sin(c.a), fz = Math.cos(c.a); if (Math.abs(qx * fx + qz * fz) < c.T.len / 2 && Math.abs(qx * fz - qz * fx) < c.T.w / 2) { hit = c; break; }
      }
      if (hit) { hx = x; hz = z; dist = t; break; }
      // police chopper (only the player shoots at it)
      if (byPlayer && G.heliHit && t > 3 && (k === 0 || w.pellets === 1) && G.heliHit(x, z, w.dmg * 0.5)) { hx = x; hz = z; dist = t; G.hitMark = { t: 0.12, car: true }; break; }
    }
    tracer(ox + dx * 0.8, y0, oz + dz * 0.8, hx, y0 - (hit ? 0.1 : 0.4), hz);
    if (wall) {
      if (wall.breakable && byPlayer) smashProp(wall, dx * 5, dz * 5);
      else if (k < 3) sfx(Math.random() < 0.3 ? 'ping' : 'impact', hx, hz, 0.9);
      for (let i = 0; i < 6; i++) particle(hx - dx * 0.25, y0, hz - dz * 0.25, -dx * 4 + (Math.random() - 0.5) * 6, Math.random() * 4, -dz * 4 + (Math.random() - 0.5) * 6, 0.35, 0.12, i < 4 ? '#d8cfb8' : '#fff1a0', { g: 15 });
      particle(hx - dx * 0.3, y0, hz - dz * 0.3, -dx, 0.5, -dz, 0.7, 0.3, '#c9c2b2', { s1: 1.1, drag: 2.5 });
    } else if (!hit) { particle(hx, 0.3, hz, 0, 1.6, 0, 0.45, 0.22, '#b8ae98', { s1: 0.7, drag: 3 }); if (k === 0) decal(hx, hz, 0.14, '#2a2830'); }
    if (hit instanceof Ped) {
      any = true;
      const zone = pedHitZone(hit), falloff = w.type === 3 ? clamp(1.4 - dist / w.range, 0.35, 1.3) : 1, wasDead = hit.dead, was = hit.rag;
      if (sh.isCop && hit.isCop) continue;
      hit.hurt(w.dmg * ZONE_MUL[zone] * falloff, sh.x, sh.z, byPlayer ? 'player' : sh.isCop ? 'cop' : null, 'bullet', zone, [dx, dz]);
      if (byPlayer && !wasDead) { G.hitMark = { t: 0.2, kill: hit.dead, head: zone === 'head' }; if (hit.dead) hit.killedByPlayer = true; }
      if (w.type === 3 && dist < 8 && hit.dead && Math.random() < 0.35) hit.dismember(pick([...LIMBS, 'head']), dx, dz, 90);
      if (hit.rag) {
        const kk = w.kick * (w.type === 3 ? 0.2 : 0.42); hit.rag.vx += dx * kk; hit.rag.vz += dz * kk;
        // a close shotgun blast takes them off their feet
        if (w.type === 3 && !was && dist < 9) { const f = 1 - dist / 12; hit.rag.vx = dx * 12 * f; hit.rag.vz = dz * 12 * f; hit.rag.vy = 4.5 * f + 1; hit.rag.air = true; hit.rag.settled = false; }
      }
    } else if (hit) {
      any = true;
      if (byPlayer) { hit.lastHitBy = 'player'; if (!G.hitMark || G.hitMark.t <= 0) G.hitMark = { t: 0.12, car: true }; }
      hit.damage(w.dmg * 0.34); hit.vx += dx * 0.18 / hit.T.mass; hit.vz += dz * 0.18 / hit.T.mass;
      if (k < 3) sfx(Math.random() < 0.5 ? 'clang' : 'ping', hx, hz, 0.9);
      for (let i = 0; i < 6; i++) particle(hx, y0 - 0.3, hz, -dx * 5 + (Math.random() - 0.5) * 8, 2 + Math.random() * 4, -dz * 5 + (Math.random() - 0.5) * 8, 0.22, 0.1, '#ffe08a', { g: 15 });
      const rnd = Math.random();
      if (rnd < (w.type === 4 ? 0.07 : 0.04) && (byPlayer || hit.driver === 'player')) hit.popTyre();
      if (!hit.glassOut && rnd > 0.75) { hit.glassOut = true; hit.breakGlass(); }
      if (hit.driver === 'player') G.player.hurt(w.dmg * 0.2, sh.x, sh.z, null, 'shrapnel');
      else if (hit.driver === 'ai') { if (hit.ai) hit.ai.panic = 8; if (byPlayer && G.fn.carShot) G.fn.carShot(hit, w.dmg); }
      if (byPlayer && hit.driver && G.fn.crime) G.fn.crime(hit.T.police ? 6 : 2, hit.x, hit.z, hit.T.police);
    }
  }
  if (byPlayer) panicAt(sh.x, sh.z, 34);
  else if (sh.isCop || sh.armed) panicAt(sh.x, sh.z, 20);
  return any;
}

// ---------- explosives ----------
export function explosion(x, z, r, power, by) {
  sfx('boom', x, z, 1, 1.15); flash(x, 3, z, 110, 45); ring(x, 0.7, z, r * 1.3, 0.35); ring(x, 0.4, z, r * 0.7, 0.2, '#ffffff'); decal(x, z, 3.4, '#1c181c');
  for (let i = 0; i < 46; i++) { const a = Math.random() * 6.28, s = 4 + Math.random() * 13; particle(x, 0.8, z, Math.cos(a) * s, 2 + Math.random() * 9, Math.sin(a) * s, 0.35 + Math.random() * 0.45, 0.8 + Math.random() * 0.7, '#fff1a0', { c1: '#d63a12', s1: 0.1, drag: 3 }); }
  for (let i = 0; i < 16; i++) particle(x + (Math.random() - 0.5) * 2, 1, z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 4, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 4, 1.6 + Math.random(), 1, '#57525c', { s1: 2.4, drag: 1.2 });
  for (let i = 0; i < 16; i++) particle(x, 0.6, z, (Math.random() - 0.5) * 24, 5 + Math.random() * 11, (Math.random() - 0.5) * 24, 2, 0.16, '#3a3640', { g: 22, bounce: 0.4 });
  const me = G.playerCar || G.player, d0 = Math.hypot(me.x - x, me.z - z); shake(clamp(3.2 - d0 / 12, 0, 3.2)); if (d0 < 34) { hitstop(0.065); kick((me.x - x) / (d0 || 1), (me.z - z) / (d0 || 1), 1.2 * (1 - d0 / 34)); }
  for (const c of [...G.cars]) { const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz); if (d > r + 1.5) continue; const k = 1 - d / (r + 1.5); c.sleep = false; if (by === 'player') c.lastHitBy = 'player'; c.vx += (dx / (d || 1)) * 12 * k / c.T.mass; c.vz += (dz / (d || 1)) * 12 * k / c.T.mass; c.av += (Math.random() - 0.5) * 6 * k; if (c.hop === 0) { c.vy = 6 * k; c.hop = 0.01; } c.damage(power * k); c.dent(x, z, 20 * k); if (by === 'player' && c.T.police && G.fn.crime) G.fn.crime(30, x, z, true); }
  for (const p of [...G.peds]) { const d = Math.hypot(p.x - x, p.z - z); if (d < r && !p.dead) { p.blast(x, z, 1 - d / r, by); if (p.dead && by === 'player') p.killedByPlayer = true; } else if (d < 36) p.panic(x, z); }
  for (const b of [...W.aabbs]) if (b.breakable && Math.abs(b.minX - x) < r && Math.abs(b.minZ - z) < r) smashProp(b, (b.minX - x) * 2, (b.minZ - z) * 2);
}
const nades = [], NADE_G = new THREE.BoxGeometry(0.3, 0.36, 0.3), NADE_M = toon('#3f5a2c');
export function throwGrenade(sh, tx, tz) {
  const dx = tx - sh.x, dz = tz - sh.z, d = clamp(Math.hypot(dx, dz), 3, 24), a = Math.atan2(dx, dz), t = 0.45 + d * 0.028;
  const m = new THREE.Mesh(NADE_G, NADE_M); m.castShadow = true; m.scale.setScalar(1.25); scene.add(m);
  nades.push({ m, x: sh.x, y: sh.y + 1.9, z: sh.z, vx: (Math.sin(a) * d) / t, vz: (Math.cos(a) * d) / t, vy: 11 * t - 1.7 / t, t: 1.7, by: sh.isPlayer ? 'player' : null });
  sh.punchT = 0.3; sh.punchHand = false; sfx('swing', sh.x, sh.z, 1.3, 0.8);
}
export function updateGrenades(dt) {
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i]; n.t -= dt; n.vy -= 22 * dt; const p = { x: n.x + n.vx * dt, z: n.z + n.vz * dt }; if (n.y < 3) circleVsWorld(p, 0.2, (nx, nz) => { const v = n.vx * nx + n.vz * nz; if (v < 0) { n.vx -= 1.5 * v * nx; n.vz -= 1.5 * v * nz; sfx('clang', n.x, n.z, 0.5); } });
    n.x = p.x; n.z = p.z; n.y += n.vy * dt; const g = groundY(n.x, n.z) + 0.2; if (n.y < g) { n.y = g; if (n.vy < -2) sfx('clang', n.x, n.z, 0.4); n.vy *= -0.35; n.vx *= 0.55; n.vz *= 0.55; }
    n.m.position.set(n.x, n.y, n.z); n.m.rotation.x += n.vz * dt; n.m.rotation.z -= n.vx * dt; if (Math.random() < dt * 30) particle(n.x, n.y + 0.2, n.z, 0, 0.6, 0, 0.3, 0.1, n.t < 0.5 ? '#ff5030' : '#cccccc');
    if (!n.warn) { n.warn = true; for (const q of G.peds) if (Math.hypot(q.x - n.x - n.vx * 0.8, q.z - n.z - n.vz * 0.8) < 9 && Math.random() < 0.7) q.panic(n.x + n.vx * 0.8, n.z + n.vz * 0.8, true); }
    if (n.t <= 0) { scene.remove(n.m); nades.splice(i, 1); explosion(n.x, n.z, 7.5, 150, n.by); }
  }
}

// ---------- drawing ----------
export function drawPeople(cx, cz, rx, rz) {
  for (const p of G.peds) {
    if (p.inCar || p.inside || (p.isPlayer && G.state === 'title')) continue;
    if (Math.abs(p.x - cx) > rx || Math.abs(p.z - cz) > rz) continue;
    drawPed(p);
  }
}
export { clamp, RED };
