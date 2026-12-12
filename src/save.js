// Saving to the browser (localStorage). A save holds your money, guns, armor, clothes,
// the cars you bought, the time of day and some stats; you always wake up at home.
const KEY = 'sunfall-key-save-v1';

export function hasSave() { try { return !!localStorage.getItem(KEY); } catch { return false; } }
export function readSave() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
export function clearSave() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
export function writeSave(G) {
  const data = {
    v: 1, at: Date.now(),
    cash: G.cash, owned: G.owned, ammo: G.ammo, mag: G.mag, armor: Math.round(G.armor),
    hp: Math.max(30, Math.round(G.player.hp)), style: G.style, tod: G.tod, myCars: G.myCars, stats: G.stats,
  };
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
}
export function applySave(G, d) {
  if (!d || d.v !== 1) return false;
  G.cash = d.cash | 0; G.owned = d.owned || G.owned; G.ammo = d.ammo || G.ammo; G.mag = d.mag || G.mag;
  G.armor = d.armor || 0; G.style = d.style || 0; G.tod = d.tod ?? G.tod; G.myCars = d.myCars || [];
  G.stats = Object.assign(G.stats, d.stats || {});
  G.player.hp = d.hp || G.player.maxHp;
  return true;
}
export function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
}
