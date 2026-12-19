import { G, sfx } from './engine.js';
import { ramps, closePass, newChain, addTrick, settle } from './driving.js';

const chain = newChain(), passed = new WeakMap();
let car = null, messageUntil = 0;

function score(name, points) {
  addTrick(chain, name, points);
  sfx('check', undefined, undefined, 0.55, 0.85 + chain.multiplier * 0.12);
}

export function updateStunts(dt) {
  const c = G.playerCar, landing = c?.landedJump;
  if (landing) c.landedJump = null;
  const manual = c && !G.autodrive && !c.park && !G.trackRace && !c.wreck && !c.fire && c.sinking === undefined && G.state === 'play';
  if (!manual || c !== car) {
    car = manual ? c : null;
    Object.assign(chain, newChain());
    messageUntil = 0;
    G.stunt = null;
    if (!manual) return;
  }
  const crashed = c.hitT >= G.time - dt || c.pedHit >= G.time - dt;
  if (!crashed && landing && landing.distance >= 6) {
    const records = G.stats.jumps ??= {};
    const distance = Math.round(landing.distance);
    const first = !records[landing.id];
    records[landing.id] = Math.max(records[landing.id] || 0, distance);
    score(first ? 'JUMP ' + Object.keys(records).length + '/' + ramps.length + ' · ' + distance + ' M' : 'AIR · ' + distance + ' M',
      100 + distance * 10 + (first ? 400 : 0));
  }
  if (!crashed && !c.hop && c.speed > 10 && c.fwdSpeed > 5) {
    if (c.slip > 3.4 && Math.abs(c.av) > 0.35 && c.slip / c.speed > 0.16) {
      chain.drift += dt;
      if (chain.drift >= 0.45) { score('DRIFT', 70 + c.slip * 4); chain.drift -= 0.45; }
    } else chain.drift = 0;
    if (c.speed > 16) for (const o of G.cars) {
      if (!o.driver || o === c || o.wreck || o.hop || passed.get(o) > G.time) continue;
      if (closePass(c, o, dt)) {
        passed.set(o, G.time + 8);
        score('CLOSE CALL', 160);
      }
    }
  } else chain.drift = 0;

  const result = settle(chain, c.jump && !crashed ? 0 : dt, crashed);
  if (result) {
    if (result.payout) {
      G.stats.bestChain = Math.max(G.stats.bestChain || 0, result.score);
      G.fn.earn(result.payout);
      sfx('cash');
    }
    G.stunt = { title: result.payout ? 'BANKED' : 'CHAIN LOST', value: result.payout ? '+$' + result.payout : '', lost: !result.payout };
    messageUntil = G.time + 1.25;
  } else if (c.jump) {
    G.stunt = { title: 'AIRBORNE', value: Math.round(Math.hypot(c.x - c.jump.x, c.z - c.jump.z)) + ' M' };
  } else if (chain.points) {
    G.stunt = { title: chain.message, value: chain.points + ' ×' + chain.multiplier, time: chain.time / 3 };
  } else if (G.time > messageUntil) G.stunt = null;
}
