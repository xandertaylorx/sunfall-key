// People: pedestrians with real destinations, the player's body, cops on foot,
// weapons with knockback, hit zones, dismemberment and blood.
import { THREE, G, particle, tracer, sfx, clamp, pick, decal, growDecal, flash, wrapAngle } from './engine.js';
import { W, circleVsWorld, groundY, pointInBuilding, blockAt, nearestBlock, walkRoute, lightState, ringParam, ringPoint, lineOfSight } from './world.js';
import { makeOutfit, drawPed, spawnGib, bloodBurst, RED, CS } from './chars.js';

export const WEAPONS = [
  { name: 'FISTS', type: 0 },
  { name: 'PISTOL', type: 1, dmg: 30, rate: 0.26, spread: 0.025, pellets: 1, range: 55, snd: 'pistol', auto: false, kick: 4, hands: 1, mag: 12, reload: 1.1 },
  { name: 'SMG', type: 2, dmg: 14, rate: 0.08, spread: 0.075, pellets: 1, range: 48, snd: 'smg', auto: true, kick: 2.5, hands: 2, mag: 30, reload: 1.6 },
  { name: 'SHOTGUN', type: 3, dmg: 15, rate: 0.85, spread: 0.16, pellets: 8, range: 26, snd: 'shotgun', auto: false, kick: 3.5, hands: 2, mag: 6, reload: 2.0 },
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
    this.flinch = 0.18;
    const kick = kind === 'bullet' ? 1.2 + dmg * 0.05 : kind === 'punch' ? 2.5 : 0;
    if (!wasDead && kick) { this.vx += nx * kick; this.vz += nz * kick; this.knockT = Math.max(this.knockT, kind === 'punch' ? 0.35 : 0.12); }
    const hy = this.rag ? this.rag.cy : this.y + (zone === 'head' ? 1.65 : zone.startsWith('leg') ? 0.5 : 1.15) * this.o.H * CS;
    if (kind !== 'punch') bloodBurst(this.x, hy, this.z, nx, nz, 6 + Math.min(14, dmg / 3), kind === 'blast' ? 7 : 4);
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
      if (this.tough && by === 'player') { this.state = 'fight'; this.stateT = 0; this.target = G.player; }
      else this.panic(fx, fz, true);
    }
    if (by === 'player' && !this.isPlayer && G.fn.crime) {
      const pts = this.dead && !wasDead ? (this.isCop ? 90 : 30) : wasDead ? 0 : this.isCop ? 25 : 8;
      if (pts) G.fn.crime(pts, this.x, this.z, this.isCop);
    }
    if (this.isPlayer) { G.shake = Math.max(G.shake, 0.4 + dmg * 0.02); G.hurtT = 0.35; }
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
    const back = Math.random() < 0.75;
    // face away from (or toward) the impulse and fall with it
    this.yaw = Math.atan2(back ? -nx : nx, back ? -nz : nz);
    const air = kind === 'blast' || kind === 'car';
    const k = air ? 0 : Math.min(6, 2 + dmg * 0.05);
    this.rag = {
      cy: this.y + 0.9 * this.o.H * CS, vy: air ? 0 : 0.5, pitch: 0, pv: (back ? -1 : 1) * (2 + Math.random() * 2), target: back ? -Math.PI / 2 : Math.PI / 2,
      roll: 0, rv: (Math.random() - 0.5) * 2, vx: this.vx * 0.5 + nx * k, vz: this.vz * 0.5 + nz * k, spin: 0, settled: false, twitch: 0, air: false,
    };
    this.pose.legOut = 0.1;
    if (this.isPlayer && G.fn.playerDied) G.fn.playerDied();
    if (this.ownCar) this.ownCar = null;
    if (G.fn.pedKilled) G.fn.pedKilled(this, by);
    void by;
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
    if (s < 3.5 || (this.dead && this.rag && this.rag.air)) {
      // nudge aside
      const side = ll >= 0 ? 1 : -1, hw = c.T.w / 2 + 0.4;
      this.x = c.x + fz * side * hw + fx * lf; this.z = c.z - fx * side * hw + fz * lf;
      if (this.dead && this.rag) { this.rag.vx += c.vx * 0.5; this.rag.vz += c.vz * 0.5; }
      return;
    }
    this.hitCD = 0.6;
    const dmg = s * s * 0.32 + 8;
    sfx('thud', this.x, this.z); sfx('splat', this.x, this.z);
    const by = c.driver === 'player' ? 'player' : null;
    const wasDead = this.dead;
    this.hurt(dmg, c.x, c.z, by, 'car', pick(['torso', 'legL', 'legR']), [fx, fz]);
    if (this.isPlayer && this.dead === false) { this.vx = c.vx * 0.8; this.vz = c.vz * 0.8; this.knockT = 0.6; }
    else if (this.dead) {
      const up = wasDead ? Math.min(3.5, s * 0.12) : Math.min(9, 2 + s * 0.3);
      const k = wasDead ? 0.6 : 1.05, side = ll > 0 ? 3 : -3;
      this.launch(c.vx * k + fz * side, up, c.vz * k - fx * side, (Math.random() - 0.5) * 12);
      if (wasDead && s > 14 && Math.random() < 0.5) this.dismember(pick(LIMBS), fx, fz, 80);
    }
    c.vx *= 0.94; c.vz *= 0.94;
    if (c.damage) c.damage(s * 0.4);
    if (c.ai && c.driver === 'ai') c.ai.panic = 6;
  }
  blast(x, z, f, by) {
    const dx = this.x - x, dz = this.z - z, d = Math.hypot(dx, dz) || 1;
    if (this.inside || this.inCar) return;
    this.hurt(170 * f + 10, x, z, by, 'blast', 'torso', [dx / d, dz / d]);
    if (this.dead) this.launch((dx / d) * 14 * f + this.vx, 6 + 9 * f, (dz / d) * 14 * f + this.vz, (Math.random() - 0.5) * 16);
    else { this.vx = (dx / d) * 10 * f; this.vz = (dz / d) * 10 * f; this.knockT = 0.5; }
  }

  // ---------- reactions ----------
  panic(x, z, hurt = false) {
    if (this.dead || this.isPlayer || this.isCop || this.inCar || this.inside) return;
    if (this.state === 'fight') return;
    const d = Math.hypot(this.x - x, this.z - z);
    if (this.armed && Math.random() < 0.4 && !hurt) { this.state = 'fight'; this.target = G.player; this.stateT = 0; return; }
    if (this.interiorNpc) { this.state = 'cower'; this.stateT = 1e9; this.fromX = x; this.fromZ = z; return; }
    if (!hurt && d < 9 && Math.random() < 0.35 && this.state !== 'flee') { this.state = 'cower'; this.stateT = 3 + Math.random() * 3; this.fromX = x; this.fromZ = z; return; }
    this.state = 'flee'; this.stateT = 5 + Math.random() * 5; this.fromX = x; this.fromZ = z;
    this.rag = null;
  }

  // ---------- update ----------
  update(dt) {
    if (this.inCar) { this.x = this.inCar.x; this.z = this.inCar.z; return; }
    if (this.inside) { this.stateT -= dt; if (this.stateT <= 0) this.comeOut(); return; }
    if (this.hitCD > 0) this.hitCD -= dt;
    if (this.flinch > 0) this.flinch -= dt;
    if (this.bleed > 0) this.doBleed(dt);
    if (this.dead) { this.updateRag(dt); return; }
    if (this.knockT > 0) { this.knockT -= dt; const f = Math.exp(-7 * dt); this.vx *= f; this.vz *= f; }
    else if (!this.isPlayer) {
      if (this.isCop) { if (G.fn.copThink) G.fn.copThink(this, dt); }
      else this.think(dt);
    }
    if (this.lost.legL || this.lost.legR) { this.vx *= 0.25; this.vz *= 0.25; }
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
    const P = this.pose, tw = r.twitch > 0 ? Math.sin(G.time * 60) * 0.25 : 0;
    lerpPose(P, { bob: 0, crouch: 0, legL: 0.15 + tw, legR: -0.1, kneeL: 0.3, kneeR: 0.1, legOut: 0.18, lean: 0, twist: 0, armL: -0.3 - tw, armR: 0.2, outL: 1.2, outR: 0.9, elbowL: 0.4, elbowR: 0.2, head: 0.2 }, Math.min(1, dt * 6));
    // blood pool grows under the body once it's lying still
    if (r.settled && Math.hypot(r.vx, r.vz) < 0.3) {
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
    if (this.flinch > 0) { T.lean -= 0.35; T.head -= 0.3; }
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
    if (this.interiorNpc) {
      // people inside stay put: they idle or sit, and cower if trouble starts
      if (this.state === 'walk' || this.state === 'flee') { this.state = 'cower'; this.stateT = 1e9; }
      if (this.state === 'fight') { /* fall through to the fight logic */ }
      else if (this.state === 'cower' || this.state === 'call') { this.vx = this.vz = 0; this.faceYaw = Math.atan2(this.x - (this.fromX ?? this.x), this.z - (this.fromZ ?? this.z + 1)) + Math.PI; if (this.state === 'call' && this.stateT <= 0) { this.onCall && this.onCall(); this.state = 'cower'; this.stateT = 1e9; } return; }
      else { this.vx = this.vz = 0; if (this.idleKind === 'dance') { this.faceYaw += Math.sin(G.time * 2 + this.phase) * 0.05; } return; }
    }
    switch (this.state) {
      case 'flee': {
        let dx = this.x - this.fromX, dz = this.z - this.fromZ; const d = Math.hypot(dx, dz) || 1;
        dx /= d; dz /= d;
        // prefer running along the sidewalk instead of into walls
        const wob = Math.sin(G.time * 1.7 + this.phase) * 0.5;
        const sp = 5.4 + (this.tough ? 0.5 : 0);
        this.vx = (dx + dz * wob) * sp; this.vz = (dz - dx * wob) * sp;
        if (this.stateT <= 0) { this.state = 'walk'; this.pickDest(); }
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
    const poi = this.poi;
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
    if (d > 1.3) { this.vx = (dx / d) * 4.8; this.vz = (dz / d) * 4.8; return; }
    this.vx = this.vz = 0;
    this.fireT -= dt;
    if (this.fireT <= 0) { this.fireT = 0.7 + Math.random() * 0.4; punch(this); }
  }
  remove() {
    if (this.poi) this.poi.users = Math.max(0, this.poi.users - 1);
    const k = G.peds.indexOf(this); if (k >= 0) G.peds.splice(k, 1);
  }
}
const THUG_GUN = { ...WEAPONS[1], dmg: 9, spread: 0.08 };

export function punch(p) {
  p.punchT = 0.3; p.punchHand = !p.punchHand;
  const fx = Math.sin(p.aim), fz = Math.cos(p.aim);
  sfx('punch', p.x, p.z);
  let hit = null;
  for (const o of G.peds) {
    if (o === p || o.inCar || o.inside) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
    if (d > 1.6 || (dx * fx + dz * fz) / (d || 1) < 0.4) continue;
    hit = o; break;
  }
  if (hit) {
    hit.hurt(hit.dead ? 4 : 12 + Math.random() * 6, p.x, p.z, p.isPlayer ? 'player' : null, 'punch', 'torso', [fx, fz]);
    if (hit.dead && hit.rag) { hit.rag.vx += fx * 3; hit.rag.vz += fz * 3; hit.rag.vy = 1.5; hit.rag.settled = false; hit.rag.pv = 0; }
    if (p.isPlayer && !hit.dead && !hit.isCop) {
      if (hit.tough) { hit.state = 'fight'; hit.target = p; } else hit.panic(p.x, p.z, true);
    }
    if (p.isPlayer && hit.isCop && G.fn.crime) G.fn.crime(15, hit.x, hit.z, true);
  }
  return hit;
}

export function panicAt(x, z, r, src) {
  for (const p of G.peds) if (!p.dead && !p.isCop && !p.isPlayer && !p.inCar && !p.inside && Math.hypot(p.x - x, p.z - z) < r) p.panic(x, z);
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
  const y0 = sh.y + 1.25 * CS;
  const ox = sh.x + Math.sin(ang) * 0.9, oz = sh.z + Math.cos(ang) * 0.9;
  sfx(w.snd, sh.x, sh.z);
  flash(ox, y0, oz, w.type === 3 ? 26 : 14, 14);
  for (let i = 0; i < 3; i++) particle(ox, y0, oz, Math.sin(ang) * (2 + i * 2), 0.3, Math.cos(ang) * (2 + i * 2), 0.06, 0.45 - i * 0.1, i ? '#ffd36b' : '#fffbe0', { drag: 10 });
  particle(ox, y0, oz, Math.sin(ang) * 1.2, 0.8, Math.cos(ang) * 1.2, 0.5, 0.2, '#cfcfcf', { s1: 0.7, drag: 3, c1: '#777777' });
  // ejected shell
  const ex = Math.cos(ang), ez = -Math.sin(ang);
  particle(sh.x - ex * 0.3, y0, sh.z - ez * 0.3, -ex * (2 + Math.random()) , 3 + Math.random() * 2, -ez * (2 + Math.random()), 2.5, 0.09, w.type === 3 ? '#c62828' : '#e0b040', { g: 22, bounce: 0.45 });
  if (Math.random() < 0.5) setTimeout(() => sfx('shell', sh.x, sh.z), 350);
  sh.recoil = 0.35;
  const byPlayer = sh.isPlayer;
  let any = false;
  for (let k = 0; k < w.pellets; k++) {
    const a = ang + (Math.random() - 0.5) * 2 * w.spread;
    const dx = Math.sin(a), dz = Math.cos(a);
    let hx = ox + dx * w.range, hz = oz + dz * w.range, hit = null, wall = false, dist = w.range;
    for (let t = 0.2; t < w.range; t += 0.3) {
      const x = ox + dx * t, z = oz + dz * t;
      if (pointInBuilding(x, z, y0)) { hx = x; hz = z; wall = true; dist = t; break; }
      for (const p of G.peds) {
        if (p === sh || p.inCar || p.inside) continue;
        const rr = p.rag ? 0.7 : 0.55;
        if (Math.abs(p.x - x) < rr && Math.abs(p.z - z) < rr) { if (p.dead && Math.random() < 0.6) continue; hit = p; break; }
      }
      if (!hit) for (const c of G.cars) {
        // shooting over the hood of the car you're hiding behind
        if (c === sh.inCar || (sh.cover && sh.cover.car === c && t < 6)) continue;
        const qx = x - c.x, qz = z - c.z;
        if (Math.abs(qx) > 3.5 || Math.abs(qz) > 3.5) continue;
        const fx = Math.sin(c.a), fz = Math.cos(c.a);
        if (Math.abs(qx * fx + qz * fz) < c.T.len / 2 && Math.abs(qx * fz - qz * fx) < c.T.w / 2) { hit = c; break; }
      }
      if (hit) { hx = x; hz = z; dist = t; break; }
      // police chopper (only the player shoots at it)
      if (byPlayer && G.heliHit && t > 3 && (k === 0 || w.pellets === 1) && G.heliHit(x, z, w.dmg * 0.5)) { hx = x; hz = z; dist = t; G.hitMark = { t: 0.12, car: true }; break; }
    }
    tracer(ox, y0, oz, hx, y0 - (hit ? 0.1 : 0.4), hz);
    if (wall) {
      for (let i = 0; i < 4; i++) particle(hx - dx * 0.2, y0, hz - dz * 0.2, -dx * 2 + (Math.random() - 0.5) * 4, Math.random() * 3, -dz * 2 + (Math.random() - 0.5) * 4, 0.3, 0.12, i ? '#d8cfb8' : '#fff1a0', { g: 15 });
      particle(hx - dx * 0.2, y0, hz - dz * 0.2, 0, 0.4, 0, 0.5, 0.25, '#bdb6a6', { s1: 0.6, drag: 2 });
    } else if (!hit) {
      particle(hx, 0.3, hz, 0, 1, 0, 0.4, 0.2, '#b8ae98', { s1: 0.5, drag: 3 });
    }
    if (hit instanceof Ped) {
      any = true;
      const zone = pedHitZone(hit), falloff = w.type === 3 ? clamp(1.4 - dist / w.range, 0.35, 1.3) : 1;
      const dmg = w.dmg * ZONE_MUL[zone] * falloff;
      const wasDead = hit.dead;
      hit.hurt(dmg, sh.x, sh.z, byPlayer ? 'player' : sh.isCop ? 'cop' : null, 'bullet', zone, [dx, dz]);
      if (byPlayer && !wasDead) G.hitMark = { t: 0.2, kill: hit.dead, head: zone === 'head' };
      if (w.type === 3 && dist < 8 && hit.dead && Math.random() < 0.35) hit.dismember(pick([...LIMBS, 'head']), dx, dz, 90);
      if (hit.dead && hit.rag) { const kk = w.kick * (w.type === 3 ? 0.12 : 0.3); hit.rag.vx += dx * kk; hit.rag.vz += dz * kk; }
    } else if (hit) {
      any = true;
      if (byPlayer) { hit.lastHitBy = 'player'; if (!G.hitMark || G.hitMark.t <= 0) G.hitMark = { t: 0.12, car: true }; }
      hit.damage(w.dmg * 0.3);
      hit.vx += dx * 0.15; hit.vz += dz * 0.15;
      for (let i = 0; i < 3; i++) particle(hx, y0, hz, (Math.random() - 0.5) * 6, 2 + Math.random() * 3, (Math.random() - 0.5) * 6, 0.2, 0.1, '#ffe08a', { g: 15 });
      if (hit.driver === 'player') G.player.hurt(w.dmg * 0.2, sh.x, sh.z, null, 'shrapnel');
      if (hit.driver === 'ai' && hit.ai) hit.ai.panic = 8;
      if (byPlayer && hit.driver && G.fn.crime) G.fn.crime(hit.T.police ? 6 : 2, hit.x, hit.z, hit.T.police);
    }
  }
  if (byPlayer) panicAt(sh.x, sh.z, 30);
  else if (sh.isCop || sh.armed) panicAt(sh.x, sh.z, 20);
  return any;
}

// ---------- drawing ----------
export function drawPeople(cx, cz, rx, rz) {
  for (const p of G.peds) {
    if (p.inCar || p.inside) continue;
    if (Math.abs(p.x - cx) > rx || Math.abs(p.z - cz) > rz) continue;
    drawPed(p);
  }
}
export { clamp, RED };
