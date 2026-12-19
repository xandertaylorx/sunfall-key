export const WEAPONS = [
  { name: 'FISTS', type: 0 },
  { name: 'PISTOL', type: 1, dmg: 30, rate: 0.18, speed: 180, spread: 0.011, pellets: 1, range: 55, snd: 'pistol', auto: false, kick: 4, hands: 1, mag: 12, reload: 1.1, punch: 0.3, bloom: 0.033, maxBloom: 0.075, recovery: 0.21 },
  { name: 'SMG', type: 2, dmg: 15, rate: 0.075, speed: 155, spread: 0.028, pellets: 1, range: 48, snd: 'smg', auto: true, kick: 2.5, hands: 2, mag: 30, reload: 1.5, punch: 0.17, bloom: 0.019, maxBloom: 0.105, recovery: 0.12 },
  { name: 'SHOTGUN', type: 3, dmg: 16, rate: 0.72, speed: 135, spread: 0.145, pellets: 9, range: 26, snd: 'shotgun', auto: false, kick: 7, hands: 2, mag: 6, reload: 0.46, shellLoad: true, punch: 0.95, bloom: 0.055, maxBloom: 0.06, recovery: 0.18 },
  { name: 'RIFLE', type: 4, dmg: 34, rate: 0.115, speed: 285, spread: 0.007, pellets: 1, range: 75, snd: 'rifle', auto: true, kick: 6, hands: 2, mag: 25, reload: 1.8, punch: 0.3, bloom: 0.022, maxBloom: 0.072, recovery: 0.14 },
  { name: 'GRENADE', type: 5, thrown: true, rate: 0.9, spread: 0, pellets: 0, range: 24, auto: false, hands: 1, mag: 1, reload: 0.5 },
];

export const ROLL_COOLDOWN = 1.1;

// One buffered press survives the end of recovery or a reload. Holding an
// automatic keeps fractional cooldown time, even when the frame rate varies.
export function trigger(g, p, w, dt, enabled) {
  const i = w.type;
  p.cool = (p.cool || 0) - dt;
  g.buffer = enabled ? (g.mouse.clicked ? 0.12 : Math.max(0, (g.buffer || 0) - dt)) : 0;
  const fire = g.buffer > 0 || (enabled && w.auto && g.mouse.down);
  let loaded = false;
  if (g.reloadT > 0) {
    g.reloadT = Math.max(0, g.reloadT - dt);
    if (g.reloadT === 0) {
      const take = Math.min(w.shellLoad ? 1 : w.mag - g.mag[i], g.ammo[i]);
      g.mag[i] += take;
      g.ammo[i] -= take;
      loaded = true;
      if (w.shellLoad && g.mag[i] < w.mag && g.ammo[i]) g.reloadT = w.reload;
    }
    if (fire && p.cool <= 1e-8 && w.shellLoad && g.mag[i]) g.reloadT = 0;
    if (g.reloadT > 0) return loaded ? 'shell' : null;
  }
  if (!fire && enabled && g.pressed.KeyR && w.pellets && g.mag[i] < w.mag && g.ammo[i]) {
    g.reloadT = w.reload;
    return 'reload';
  }
  if (!fire || p.cool > 1e-8) return loaded ? 'ready' : null;
  g.buffer = 0;
  if (!i) { p.cool = 0.38; return 'punch'; }
  if (!g.mag[i]) {
    if (!g.ammo[i]) { p.cool = 0.5; return 'empty'; }
    if (!w.thrown) { g.reloadT = w.reload; return 'reload'; }
    g.mag[i]++; g.ammo[i]--;
  }
  const carry = w.auto && !g.mouse.clicked && !loaded ? Math.max(-dt, p.cool) : 0;
  p.cool = w.rate * (p.inCar ? 1.3 : 1) + carry;
  g.mag[i]--;
  if (!g.mag[i] && g.ammo[i]) {
    if (w.thrown) { g.ammo[i]--; g.mag[i]++; }
    else g.reloadT = w.reload;
  }
  return w.thrown ? 'throw' : 'fire';
}
