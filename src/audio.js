// Sound. Everything is synthesised: one-shots are rendered into buffers once at start
// (layered transients, bodies, tails), loops are pitched and filtered live, and the whole
// mix runs through a reverb send and a limiter. Positioned sounds pan, fade and get
// duller with distance.
import { G, clamp, playerPos } from './engine.js';

let ac = null, master, sfxBus, musicBus, ambBus, verb, muffle, SR = 44100;
const BUF = {};
export const vol = { sfx: 0.9, music: 0.55 };
try { Object.assign(vol, JSON.parse(localStorage.getItem('sunfall-volume') || '{}')); } catch { /* private mode */ }
export function setVolume(k, v) {
  vol[k] = clamp(v, 0, 1);
  if (ac) { sfxBus.gain.value = vol.sfx; ambBus.gain.value = vol.sfx; musicBus.gain.value = vol.music; }
  try { localStorage.setItem('sunfall-volume', JSON.stringify(vol)); } catch { /* private mode */ }
}

// ---------- tiny offline synth ----------
const TAU = Math.PI * 2, rnd = () => Math.random() * 2 - 1;
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
const sat = (x, k) => Math.tanh(x * k) / Math.tanh(k);
// state-variable filter: returns [low, band, high]
function svf() { let l = 0, b = 0; return (x, f, q) => { const g = 2 * Math.sin(Math.PI * Math.min(f, SR / 6.5) / SR); l += g * b; const h = x - l - q * b; b += g * h; return [l, b, h]; }; }
function bake(dur, fn, peak = 0.9) {
  const n = Math.floor(dur * SR), b = ac.createBuffer(1, n, SR), d = b.getChannelData(0);
  let m = 1e-6;
  for (let i = 0; i < n; i++) { const v = fn(i / SR, i, dur); d[i] = v; const a = Math.abs(v); if (a > m) m = a; }
  const fade = Math.min(n, SR * 0.01);
  for (let i = 0; i < n; i++) d[i] *= (peak / m) * (i > n - fade ? (n - i) / fade : 1);
  return b;
}
function seamless(dur, fn, peak = 0.8, x = 0.25) {
  // render a little extra and crossfade the end into the start so the loop has no click
  const long = bake(dur + x, fn, peak), s = long.getChannelData(0), n = Math.floor(dur * SR), o = s.length - n;
  const b = ac.createBuffer(1, n, SR), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = i < o ? s[i] * Math.sqrt(i / o) + s[n + i] * Math.sqrt(1 - i / o) : s[i];
  return b;
}
function gun({ dur, crack, body, bodyF, thump, thumpF, tail, tailF, drive, mech = 0, mechAt = 0.06 }) {
  const f1 = svf(), f2 = svf(), f3 = svf(), f4 = svf(), j = 0.92 + Math.random() * 0.16; let ph = 0;
  return bake(dur, (t) => {
    const w = rnd();
    const c = f1(w, 4200 * j, 0.7)[2] * env(t, 0.0004, 0.011) * crack;
    const bo = f2(w, bodyF * j * (0.25 + Math.exp(-t * 24)), 0.55)[1] * env(t, 0.001, 0.055) * body;
    ph += (TAU * thumpF * (0.35 + 1.5 * Math.exp(-t * 32))) / SR;
    const th = Math.sin(ph) * env(t, 0.001, 0.07) * thump;
    const tl = f3(rnd(), tailF * (0.3 + Math.exp(-t * 5)), 0.9)[0] * env(t, 0.012, dur * 0.22) * tail;
    const m = mech && t > mechAt ? f4(rnd(), 3600, 0.12)[1] * Math.exp(-(t - mechAt) * 190) * mech : 0;
    return sat(c + bo + th, drive) + tl + m;
  });
}
// A voice: a buzzy glottal source through three moving mouth resonances.
function voice({ dur, f0, glide, vowels, breath = 0.06, vib = 0, rough = 0 }) {
  const F = [svf(), svf(), svf()]; let ph = 0;
  return bake(dur, (t) => {
    const k = t / dur, p = Math.min(vowels.length - 1.001, k * (vowels.length - 1)), i = Math.floor(p), u = p - i;
    const a = vowels[i], b = vowels[i + 1] || a;
    const f = f0 * (1 + glide * (k - 0.3)) * (1 + vib * Math.sin(t * 38)) * (1 + rough * rnd() * 0.12);
    ph = (ph + f / SR) % 1;
    const src = (ph < 0.55 ? Math.sin((ph / 0.55) * Math.PI) ** 2 : 0) - 0.3 + rnd() * breath;
    let o = 0; for (let q = 0; q < 3; q++) o += F[q](src, a[q] + (b[q] - a[q]) * u, 0.11 + q * 0.03)[1] * [1, 0.7, 0.35][q];
    return sat(o, 1.2 + rough) * Math.min(1, t / 0.025) * Math.min(1, (dur - t) / (dur * 0.35));
  }, 0.8);
}
const AH = [750, 1200, 2600], EH = [560, 1800, 2500], OH = [480, 850, 2500], EE = [320, 2200, 3000], UH = [600, 1050, 2400];
const up = (v, k) => v.map((x) => x * k);

function bakeAll() {
  const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  BUF.pistol = many(4, () => gun({ dur: 0.75, crack: 1.1, body: 1.5, bodyF: 2100, thump: 1.1, thumpF: 120, tail: 0.5, tailF: 1500, drive: 2.6, mech: 0.35, mechAt: 0.07 }));
  BUF.smg = many(5, () => gun({ dur: 0.42, crack: 1.0, body: 1.5, bodyF: 2700, thump: 0.8, thumpF: 150, tail: 0.28, tailF: 1800, drive: 2.4, mech: 0.3, mechAt: 0.035 }));
  BUF.rifle = many(4, () => gun({ dur: 0.95, crack: 1.6, body: 1.7, bodyF: 1900, thump: 1.4, thumpF: 95, tail: 0.65, tailF: 1300, drive: 3.4, mech: 0.22, mechAt: 0.05 }));
  BUF.shotgun = many(3, () => gun({ dur: 1.25, crack: 1.0, body: 2.2, bodyF: 1150, thump: 2.2, thumpF: 72, tail: 1.0, tailF: 950, drive: 3.6 }));
  BUF.pump = many(1, () => { const f = svf(); return bake(0.36, (t) => f(rnd(), t < 0.17 ? 1900 : 2700, 0.16)[1] * (Math.exp(-((t - 0.03) ** 2) / 0.0002) + 1.2 * Math.exp(-((t - 0.22) ** 2) / 0.0003))); });
  BUF.reload = many(2, () => { const f = svf(); return bake(0.4, (t) => f(rnd(), 2500, 0.14)[1] * (t > 0.02 ? Math.exp(-(t - 0.02) * 130) : 0) + f(rnd(), 1500, 0.2)[1] * (t > 0.26 ? Math.exp(-(t - 0.26) * 90) * 1.4 : 0)); });
  BUF.empty = many(1, () => { const f = svf(); return bake(0.07, (t) => f(rnd(), 3400, 0.15)[1] * Math.exp(-t * 130)); });
  BUF.boom = many(3, () => {
    const a = svf(), b = svf(), c = svf(); let ph = 0, crack = 0;
    return bake(3.4, (t) => {
      ph += (TAU * (26 + 75 * Math.exp(-t * 9))) / SR;
      if (Math.random() < 0.0016 * Math.exp(-t * 1.2)) crack = 1; crack *= 0.993;
      const w = rnd();
      return sat(a(w, 3200 * Math.exp(-t * 7) + 130, 0.8)[0] * env(t, 0.002, 0.42) * 2.6 + Math.sin(ph) * env(t, 0.002, 0.45) * 1.7, 2.6)
        + b(rnd(), 260, 0.8)[0] * env(t, 0.08, 0.95) * 1.5 + c(rnd(), 1500, 0.3)[1] * crack * 0.35 * Math.exp(-t);
    });
  });
  // metal: a pile of inharmonic partials under a crunch of noise
  const metal = (dur, n, lo, hi, dec, crunch, low) => {
    const P = many(n, () => [lo * (hi / lo) ** Math.random(), Math.random() * 6, dec * (0.4 + Math.random()), Math.random()]), f = svf(); let ph = 0, g = 1;
    return bake(dur, (t) => {
      if (Math.random() < 0.004) g = 0.35 + Math.random(); // irregular crumple
      let o = 0; for (const [fr, p, d, a] of P) o += Math.sin(TAU * fr * t + p) * a * Math.exp(-t / d);
      ph += (TAU * (45 + 70 * Math.exp(-t * 25))) / SR;
      return sat((o / n) * 2.4 + f(rnd(), 2400 * Math.exp(-t * 8) + 500, 0.5)[1] * env(t, 0.001, dur * 0.16) * crunch * g + Math.sin(ph) * env(t, 0.001, 0.09) * low, 2.1);
    });
  };
  BUF.bump = many(4, () => metal(0.3, 5, 240, 1300, 0.04, 1.3, 1.5));
  BUF.crash = many(4, () => metal(0.95, 12, 190, 3100, 0.12, 2.2, 1.8));
  BUF.bigcrash = many(3, () => metal(1.7, 18, 110, 3600, 0.24, 3.0, 2.8));
  BUF.clang = many(4, () => metal(0.35, 5, 900, 5200, 0.07, 0.6, 0));
  BUF.whiz = many(3, () => {
    const f = svf();
    return bake(0.14, t => f(rnd(), 4700 * Math.exp(-11 * t), 0.12)[1] * env(t, 0.009, 0.038));
  });
  BUF.ping = many(4, () => { const f0 = 1900 + Math.random() * 1600; return bake(0.4, (t) => Math.sin(TAU * f0 * (t - t * t * 0.7)) * Math.exp(-t * 12) + rnd() * Math.exp(-t * 110) * 0.8); });
  BUF.glass = many(3, () => { const P = many(26, () => [2400 + Math.random() * 6500, Math.random() ** 1.6 * 0.5, 20 + Math.random() * 45]), f = svf(); return bake(0.9, (t) => { let o = f(rnd(), 5200, 0.5)[2] * Math.exp(-t * 26) * 2.2; for (const [fr, s, d] of P) if (t > s) o += Math.sin(TAU * fr * t) * Math.exp(-(t - s) * d) * 0.35; return o; }); });
  BUF.wood = many(3, () => { const f = svf(); return bake(0.35, (t) => sat(f(rnd(), 650 + 900 * Math.exp(-t * 40), 0.3)[1] * env(t, 0.001, 0.05) * 3, 2)); });
  BUF.impact = many(4, () => { const f = svf(); return bake(0.2, (t) => f(rnd(), 1300 + 2600 * Math.exp(-t * 60), 0.5)[1] * Math.exp(-t * 34)); });
  BUF.flesh = many(4, () => { const f = svf(); let ph = 0; return bake(0.22, (t) => { ph += (TAU * (70 + 120 * Math.exp(-t * 40))) / SR; return sat(f(rnd(), 900 * Math.exp(-t * 18) + 180, 0.5)[0] * env(t, 0.001, 0.045) * 3 + Math.sin(ph) * Math.exp(-t * 30), 1.8); }); });
  BUF.punch = many(4, () => { const f = svf(); let ph = 0; return bake(0.24, (t) => { ph += (TAU * (58 + 130 * Math.exp(-t * 45))) / SR; return sat(Math.sin(ph) * Math.exp(-t * 24) * 1.5 + f(rnd(), 1700, 0.6)[1] * Math.exp(-t * 85) * 2.2, 2.4); }); });
  BUF.swing = many(3, () => { const f = svf(); return bake(0.22, (t) => f(rnd(), 500 + 1500 * Math.sin((t / 0.22) * Math.PI), 0.4)[1] * Math.sin((t / 0.22) * Math.PI) ** 2); });
  BUF.splat = many(3, () => { const f = svf(); let g = 0; return bake(0.4, (t) => { if (Math.random() < 0.005) g = 1; g *= 0.996; return f(rnd(), 380 + 1500 * g, 0.22)[1] * (Math.exp(-t * 15) + g * 0.4 * Math.exp(-t * 7)); }); });
  BUF.thud = many(3, () => { const f = svf(); let ph = 0; return bake(0.3, (t) => { ph += (TAU * (42 + 60 * Math.exp(-t * 30))) / SR; return Math.sin(ph) * Math.exp(-t * 15) + f(rnd(), 420, 0.7)[0] * Math.exp(-t * 22); }); });
  BUF.step = many(6, () => { const f = svf(), c = 750 + Math.random() * 700; return bake(0.1, (t) => f(rnd(), c, 0.5)[1] * env(t, 0.002, 0.018) + Math.sin(TAU * 85 * t) * Math.exp(-t * 60) * 0.5); });
  BUF.stepsoft = many(4, () => { const f = svf(); return bake(0.14, (t) => f(rnd(), 1900, 0.8)[1] * Math.sin(Math.min(1, t / 0.14) * Math.PI) ** 2); });
  BUF.shell = many(5, () => { const f0 = 3300 + Math.random() * 2400; return bake(0.3, (t) => { let o = 0; for (const s of [0, 0.085, 0.14]) if (t > s) o += (Math.sin(TAU * f0 * t) + 0.5 * Math.sin(TAU * f0 * 1.57 * t)) * Math.exp(-(t - s) * 60) * (1 - s * 4); return o; }); });
  BUF.door = many(2, () => { const f = svf(); let ph = 0; return bake(0.3, (t) => { ph += (TAU * (62 + 70 * Math.exp(-t * 40))) / SR; return sat(Math.sin(ph) * Math.exp(-t * 26) * 1.4 + f(rnd(), 900, 0.5)[1] * Math.exp(-t * 48) * 1.6 + (t > 0.05 ? f(rnd(), 2600, 0.2)[1] * Math.exp(-(t - 0.05) * 130) : 0), 1.7); }); });
  BUF.splash = many(2, () => { const f = svf(); return bake(1.3, (t) => f(rnd(), 500 + 2800 * Math.exp(-t * 4), 0.7)[1] * env(t, 0.02, 0.28)); });
  BUF.bite = many(1, () => { const f = svf(); return bake(0.35, (t) => sat(f(rnd(), 700, 0.3)[1] * env(t, 0.002, 0.06) * 4, 3)); });
  BUF.taser = many(1, () => { const f = svf(); return bake(0.9, (t) => f(rnd(), 3800, 0.3)[1] * (Math.sin(TAU * 34 * t) > 0.2 ? 1 : 0.06) * (1 - t)); });
  BUF.horn = many(3, (i) => { const a = [392, 349, 440][i], b = a * 1.26; return bake(0.42, (t) => sat(Math.sin(TAU * a * t) + 0.5 * Math.sin(TAU * a * 2 * t) + 0.35 * Math.sin(TAU * a * 3 * t) + Math.sin(TAU * b * t) + 0.5 * Math.sin(TAU * b * 2 * t), 1.5) * Math.min(1, t / 0.012) * Math.min(1, (0.42 - t) / 0.05)); });
  const bell = (notes, gap, dec) => bake(gap * notes.length + dec * 4, (t) => { let o = 0; notes.forEach((f, i) => { const u = t - i * gap; if (u > 0) o += (Math.sin(TAU * f * u) + 0.3 * Math.sin(TAU * f * 2.01 * u) * Math.exp(-u * 12)) * Math.exp(-u / dec); }); return o; });
  BUF.buy = [bell([988, 1319], 0.07, 0.13)]; BUF.cash = [bell([1175, 1568, 2093], 0.055, 0.11)]; BUF.star = [bell([233, 311], 0.1, 0.2)];
  BUF.win = [bell([523, 659, 784, 1047, 1319], 0.1, 0.32)]; BUF.fail = [bell([330, 311, 262, 196], 0.17, 0.34)]; BUF.check = [bell([880, 1175], 0.06, 0.16)]; BUF.kill = [bell([1480], 0.01, 0.035)];
  BUF.ring = [bake(1.5, (t) => (t < 0.95 ? 1 : Math.exp(-(t - 0.95) * 14)) * (Math.sin(TAU * 1250 * t) + Math.sin(TAU * 1655 * t)) * (0.55 + 0.45 * Math.sign(Math.sin(TAU * 21 * t))))];
  BUF.gull = many(3, () => { const b0 = 900 + Math.random() * 350; let ph = 0; return bake(1.5, (t) => { const k = (t * 3.1) % 1; ph += (TAU * b0 * (1 + 0.55 * Math.sin(k * Math.PI))) / SR; return (Math.sin(ph) + 0.5 * Math.sin(ph * 2) + 0.2 * Math.sin(ph * 3)) * Math.sin(k * Math.PI) ** 2 * (1 - t / 1.5); }); });
  // voices: [male], [female]
  const V = (o, k) => voice({ ...o, f0: o.f0 * k * (0.92 + Math.random() * 0.16), vowels: o.vowels.map((v) => up(v, k > 1.4 ? 1.17 : 1)) });
  for (const [s, k] of [['M', 1], ['F', 1.75]]) {
    BUF['scream' + s] = many(3, () => V({ dur: 0.75 + Math.random() * 0.4, f0: 310, glide: -0.25, vowels: [EH, AH, AH, UH], breath: 0.25, vib: 0.03, rough: 1.2 }, s === 'F' ? 1.9 : 1.15));
    BUF['ow' + s] = many(3, () => V({ dur: 0.26, f0: 165, glide: -0.5, vowels: [AH, UH], breath: 0.2, rough: 0.9 }, k));
    BUF['hey' + s] = many(3, () => V({ dur: 0.32, f0: 160, glide: 0.25, vowels: [EH, EE], breath: 0.12, rough: 0.4 }, k));
    BUF['talk' + s] = many(4, () => V({ dur: 0.4 + Math.random() * 0.3, f0: 118, glide: rnd() * 0.3, vowels: many(4, () => [AH, EH, OH, EE, UH][(Math.random() * 5) | 0]), breath: 0.07 }, k));
  }
  BUF.shout = many(3, () => V({ dur: 0.5, f0: 175, glide: -0.15, vowels: [EE, EH, OH], breath: 0.15, rough: 1 }, 1));

  // ---- loops ----
  // engine: eight exhaust pulses per loop, each cylinder a bit different, ringing in a pipe
  const engine = (uneven, ring, rasp) => {
    const n = 8, base = 50, dur = n / base, cyl = many(n, () => 1 + rnd() * uneven), f = svf(), f2 = svf();
    const total = Math.floor(dur * SR), d = new Float32Array(total); let ph = 0;
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < total; i++) {
      ph = (i / SR) * base; const c = Math.floor(ph) % n, u = ph - Math.floor(ph);
      const pulse = cyl[c] * Math.exp(-u * 7) * Math.sin(u * Math.PI * 2.4) + rnd() * rasp * Math.exp(-u * 5);
      d[i] = sat(f(pulse, ring, 0.35)[0] * 1.4 + f2(pulse, ring * 3.1, 0.25)[1] * 0.8, 1.8);
    }
    const b = ac.createBuffer(1, total, SR); b.copyToChannel(d, 0); return b;
  };
  BUF.engSmall = engine(0.12, 420, 0.12); BUF.engBig = engine(0.4, 230, 0.16); BUF.engSport = engine(0.2, 620, 0.2);
  BUF.engEV = seamless(0.5, (t) => Math.sin(TAU * 102 * t) * 0.66 + Math.sin(TAU * 204 * t) * 0.24 + Math.sin(TAU * 406 * t) * 0.1, 0.45);
  const sq = [svf(), svf(), svf()];
  BUF.skidL = seamless(1.6, (t) => { const n = rnd(), w = 1 + 0.03 * Math.sin(t * 31) + 0.02 * Math.sin(t * 53); return sq[0](n, 930 * w, 0.05)[1] + sq[1](n, 1390 * w, 0.06)[1] * 0.7 + sq[2](n, 2600, 0.6)[1] * 0.25; }, 0.7);
  const rf = svf(); BUF.roadL = seamless(2, () => rf(rnd(), 300, 0.9)[0], 0.8);
  const wf = svf(); BUF.windL = seamless(3, (t) => wf(rnd(), 620 + 220 * Math.sin(t * 2.1), 0.6)[1], 0.7);
  const sf = svf(); BUF.surfL = seamless(9, (t) => sf(rnd(), 350 + 900 * Math.max(0, Math.sin((t / 4.5) * TAU)) ** 2, 0.8)[0] * (0.25 + 0.75 * Math.max(0, Math.sin((t / 4.5) * TAU + 0.5)) ** 1.5), 0.8, 1);
  const cf = svf(); BUF.cityL = seamless(6, (t) => cf(rnd(), 170 + 40 * Math.sin(t * 1.1), 0.9)[0] + Math.sin(TAU * 62 * t) * 0.012, 0.7, 1);
  BUF.cricketL = seamless(2.4, (t) => { const k = (t * 1.25) % 1; return k < 0.34 ? Math.sin(TAU * 4300 * t) * Math.max(0, Math.sin(TAU * 31 * t)) ** 2 : 0; }, 0.5, 0.02);
  const hf = svf(); BUF.heliL = seamless(1.0, (t) => { const u = (t * 11) % 1; return sat(hf(rnd(), 180 + 900 * Math.exp(-u * 9), 0.6)[0] * (0.2 + 2.2 * Math.exp(-u * 7)), 1.6); }, 0.8, 0.0909);
  const ff = svf(); let cr = 0; BUF.fireL = seamless(3, () => { if (Math.random() < 0.0012) cr = 1; cr *= 0.994; return ff(rnd(), 420 + 2400 * cr, 0.5)[0] * (0.4 + cr * 2); }, 0.7);
  const nf = svf(); BUF.rainL = seamless(4, () => nf(rnd(), 2600, 0.9)[1], 0.6, 0.6);
  // drums for the radio
  let kp = 0; BUF.kick = bake(0.4, (t) => { kp += (TAU * (44 + 150 * Math.exp(-t * 38))) / SR; return sat(Math.sin(kp) * Math.exp(-t * 8.5) * 1.6 + rnd() * Math.exp(-t * 380) * 0.4, 1.6); });
  const s1 = svf(); BUF.snare = bake(0.32, (t) => s1(rnd(), 2100, 0.7)[2] * Math.exp(-t * 15) + Math.sin(TAU * 190 * t) * Math.exp(-t * 26) * 0.9);
  const s2 = svf(); BUF.hat = bake(0.09, (t) => s2(rnd(), 7600, 0.5)[2] * Math.exp(-t * 60));
  const s3 = svf(); BUF.ohat = bake(0.36, (t) => s3(rnd(), 7000, 0.5)[2] * Math.exp(-t * 10));
  const s4 = svf(); BUF.clap = bake(0.3, (t) => s4(rnd(), 1250, 0.3)[1] * (Math.exp(-((t * 55) % 1) * 5) * (t < 0.05 ? 1 : 0) + (t > 0.05 ? Math.exp(-(t - 0.05) * 20) : 0)));
  BUF.rim = bake(0.07, (t) => (Math.sin(TAU * 1720 * t) + Math.sin(TAU * 850 * t)) * Math.exp(-t * 95));
}

export function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  ac = new (window.AudioContext || window['webkitAudioContext'])(); SR = ac.sampleRate;
  master = ac.createGain(); master.gain.value = 0.85;
  const lim = ac.createDynamicsCompressor(); lim.threshold.value = -14; lim.knee.value = 8; lim.ratio.value = 7; lim.attack.value = 0.002; lim.release.value = 0.16;
  master.connect(lim).connect(ac.destination);
  muffle = ac.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = 0.3; muffle.connect(master);
  sfxBus = ac.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(muffle);
  ambBus = ac.createGain(); ambBus.gain.value = vol.sfx; ambBus.connect(muffle);
  musicBus = ac.createGain(); musicBus.gain.value = vol.music; musicBus.connect(master);
  // street reverb: a few hard slaps off the buildings, then a dark tail
  const ir = ac.createBuffer(2, SR * 2.1, SR);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c); let lp = 0;
    for (let i = 0; i < d.length; i++) { const t = i / SR; lp += (rnd() - lp) * (0.1 + 0.55 * Math.exp(-t * 5)); d[i] = lp * Math.exp(-t * 3.1) * Math.min(1, t * 30); }
    for (const [t, g] of [[0.043, 0.7], [0.071, 0.5], [0.113, 0.42], [0.187, 0.28]]) { const s = Math.floor((t + c * 0.006 + Math.random() * 0.004) * SR); for (let k = 0; k < 90; k++) d[s + k] += rnd() * g * Math.exp(-k / 25); }
  }
  verb = ac.createConvolver(); verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.55; verb.connect(vg).connect(sfxBus);
  bakeAll();
  startLoops();
  setInterval(radioTick, 90);
}
export const audioReady = () => !!ac;
export const __buffers = BUF; // for inspecting levels from the console

// ---------- one-shots ----------
// name: [buffer, volume, reach in metres, reverb send, pitch spread]
const MAP = {
  whiz: ['whiz', 0.31, 8, 0.1, 0.15],
  pistol: ['pistol', 0.8, 120, 0.5, 0.05], smg: ['smg', 0.62, 110, 0.35, 0.06], rifle: ['rifle', 0.95, 150, 0.6, 0.04], shotgun: ['shotgun', 1.1, 140, 0.65, 0.04],
  boom: ['boom', 1.5, 260, 0.7, 0.1], crash: ['crash', 0.85, 90, 0.3, 0.12], bigcrash: ['bigcrash', 1.15, 130, 0.45, 0.1], bump: ['bump', 0.5, 60, 0.12, 0.2], clang: ['clang', 0.4, 60, 0.2, 0.2], ping: ['ping', 0.4, 60, 0.25, 0.2], glass: ['glass', 0.55, 70, 0.22, 0.12], wood: ['wood', 0.6, 60, 0.2, 0.2],
  impact: ['impact', 0.4, 55, 0.15, 0.2], flesh: ['flesh', 0.62, 50, 0.08, 0.15], punch: ['punch', 0.85, 45, 0.1, 0.12], swing: ['swing', 0.35, 25, 0.02, 0.15], splat: ['splat', 0.5, 45, 0.08, 0.2], thud: ['thud', 0.6, 50, 0.1, 0.15],
  step: ['step', 0.16, 18, 0.03, 0.2], stepsoft: ['stepsoft', 0.12, 16, 0, 0.2], shell: ['shell', 0.12, 18, 0.05, 0.15], door: ['door', 0.5, 40, 0.1, 0.08], pump: ['pump', 0.4, 25, 0.05, 0.05], reload: ['reload', 0.4, 25, 0.05, 0.06], empty: ['empty', 0.4, 15, 0, 0.05],
  splash: ['splash', 0.7, 70, 0.15, 0.1], bite: ['bite', 0.9, 40, 0.05, 0.1], taser: ['taser', 0.45, 40, 0.1, 0.04], horn: ['horn', 0.3, 90, 0.25, 0.04], ring: ['ring', 0.22, 45, 0.12, 0], gull: ['gull', 0.12, 90, 0.5, 0.15],
  buy: ['buy', 0.3], cash: ['cash', 0.3], star: ['star', 0.4], win: ['win', 0.45], fail: ['fail', 0.45], check: ['check', 0.35], kill: ['kill', 0.16], confirm: ['kill', 0.085, 10, 0, 0.02],
  shout: ['shout', 0.5, 60, 0.25, 0.1], skid: null,
};
for (const s of ['M', 'F']) { MAP['scream' + s] = ['scream' + s, 0.5, 70, 0.3, 0.12]; MAP['ow' + s] = ['ow' + s, 0.45, 45, 0.12, 0.12]; MAP['hey' + s] = ['hey' + s, 0.4, 45, 0.15, 0.12]; MAP['talk' + s] = ['talk' + s, 0.2, 18, 0.05, 0.1]; }
let voices = 0; const lastAt = {};
export function sfx(name, x, z, gain = 1, rate = 1) {
  if (!ac) return;
  const m = MAP[name]; if (!m) return;
  const [bn, v, reach = 60, send = 0, spread = 0] = m, now = ac.currentTime;
  // the same sound twice in one frame is just louder mud
  if (now - (lastAt[name] || -1) < 0.018) return;
  let g = v * gain, pan = 0, cut = 20000;
  if (x !== undefined) {
    const p = playerPos(), dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d > reach) return;
    g *= (1 - d / reach) ** 1.6; pan = clamp(dx / 26, -0.8, 0.8); cut = 600 + 19000 * Math.exp(-d / 34);
  }
  if (g < 0.006 || (voices > 42 && g < 0.25)) return;
  lastAt[name] = now;
  const list = BUF[bn], s = ac.createBufferSource(); s.buffer = list[(Math.random() * list.length) | 0];
  s.playbackRate.value = rate * (1 + rnd() * spread) * (0.45 + 0.55 * Math.min(1, G.timeScale));
  const a = ac.createGain(); a.gain.value = g;
  let tail = s;
  if (cut < 16000) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.2; tail.connect(f); tail = f; }
  tail.connect(a);
  if (pan) { const pn = ac.createStereoPanner(); pn.pan.value = pan; a.connect(pn).connect(sfxBus); } else a.connect(sfxBus);
  if (send) { const r = ac.createGain(); r.gain.value = send * (G.interior ? 0.35 : 1); a.connect(r).connect(verb); }
  voices++; s.onended = () => { voices--; a.disconnect(); };
  s.start();
}
// a person makes a noise: kind is scream | ow | hey | talk
export function say(p, kind, gain = 1) { if (!p.vPitch) p.vPitch = 0.88 + Math.random() * 0.28; sfx(kind + (p.o && p.o.fem ? 'F' : 'M'), p.x, p.z, gain, p.vPitch); }

// ---------- loops ----------
const LP = {};
function loop(buf, bus, lp = 0) {
  const s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
  const g = ac.createGain(); g.gain.value = 0; const pan = ac.createStereoPanner(); let f = null;
  if (lp) { f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.8; s.connect(f).connect(g); } else s.connect(g);
  g.connect(pan).connect(bus); s.start(0, Math.random() * buf.duration);
  return { s, g, f, pan, set(v, rate, cut, pn, k = 0.06) { const t = ac.currentTime; g.gain.setTargetAtTime(v, t, k); if (rate) s.playbackRate.setTargetAtTime(rate, t, k * 0.7); if (cut && f) f.frequency.setTargetAtTime(cut, t, k); if (pn !== undefined) pan.pan.setTargetAtTime(pn, t, k); } };
}
const ENG = { van: 'engBig', pickup: 'engBig', sports: 'engSport', police: 'engBig', swat: 'engBig', suv: 'engBig', muscle: 'engBig', ev: 'engEV', supercar: 'engSport', racegt: 'engSport', hatch: 'engSport' };
function startLoops() {
  LP.eng = {}; for (const k of ['engSmall', 'engBig', 'engSport', 'engEV']) LP.eng[k] = loop(BUF[k], sfxBus, 600);
  LP.traffic = Array.from({ length: 4 }, (_, i) => loop(BUF[i % 2 ? 'engBig' : 'engSmall'], sfxBus, 500));
  LP.skid = loop(BUF.skidL, sfxBus); LP.road = loop(BUF.roadL, sfxBus); LP.wind = loop(BUF.windL, sfxBus);
  LP.surf = loop(BUF.surfL, ambBus); LP.city = loop(BUF.cityL, ambBus); LP.cricket = loop(BUF.cricketL, ambBus); LP.rain = loop(BUF.rainL, ambBus);
  LP.heli = loop(BUF.heliL, sfxBus, 4000); LP.fire = loop(BUF.fireL, sfxBus);
  LP.outboard = loop(BUF.engBig, sfxBus, 1600);
  LP.wake = loop(BUF.surfL, sfxBus, 2500);
  LP.rotor = loop(BUF.heliL, sfxBus, 2800);
  LP.sirens = [0, 1].map(() => {
    const o = ac.createOscillator(); o.type = 'sawtooth'; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1150; f.Q.value = 0.8;
    const g = ac.createGain(); g.gain.value = 0; const p = ac.createStereoPanner(), r = ac.createGain(); r.gain.value = 0.35;
    o.connect(f).connect(g).connect(p).connect(sfxBus); g.connect(r).connect(verb); o.start(); return { o, g, p, ph: Math.random() * 9 };
  });
}
// ---------- per-frame mixing ----------
const eng = { gear: 1, rpm: 0.2, shift: 0, load: 0 };
export const engineState = eng;
let gullT = 4;
export function updateAudio(dt, w) {
  if (!ac) return;
  const on = G.state !== 'title' && !w.paused, c = on ? G.playerCar : null, me = playerPos();
  muffle.frequency.setTargetAtTime(w.paused ? 500 : G.interior ? 4200 : G.state === 'dead' ? 700 : 20000, ac.currentTime, 0.12);
  // your engine: real gears, so the note climbs, drops and climbs again
  if (c && !c.wreck) {
    const top = c.T.max, v = Math.abs(c.fwdSpeed), n = 5;
    const bounds = (c.T.electric ? [0, 1.05] : [0, 0.16, 0.33, 0.53, 0.76, 1.05]).map((k) => k * top);
    if (c.T.electric) { eng.gear = 1; eng.shift = 0; }
    else if (eng.gear < n && v > bounds[eng.gear] * 0.98) { eng.gear++; eng.shift = 0.16; } else if (eng.gear > 1 && v < bounds[eng.gear - 1] * 0.82) { eng.gear--; eng.shift = 0.08; }
    const lo = bounds[eng.gear - 1] * 0.55, hi = bounds[eng.gear];
    const thr = w.throttle || 0, spin = c.wheelspin || 0;
    let want = 0.2 + 0.8 * clamp((v - lo) / (hi - lo), 0, 1); if (v < 2) want = thr ? 0.5 : 0.17;
    want = Math.min(1.1, want + spin * 0.35);
    if (eng.shift > 0) { eng.shift -= dt; want *= 0.8; }
    eng.rpm += (want - eng.rpm) * Math.min(1, dt * 9); eng.load += ((eng.shift > 0 ? 0.1 : Math.abs(thr)) - eng.load) * Math.min(1, dt * 10);
    const kind = ENG[c.type] || 'engSmall', sick = c.hp < c.maxHp * 0.35 ? 1 + Math.sin(G.time * 47) * 0.04 : 1;
    const level = c.T.electric ? 0.025 + eng.load * 0.11 + v / top * 0.1 : 0.17 + eng.load * 0.2 + eng.rpm * 0.06;
    const speed = c.T.electric ? 0.45 + v / top * 3.4 : (0.55 + eng.rpm * (kind === 'engSport' ? 2.7 : 2.0)) * sick;
    for (const k in LP.eng) LP.eng[k].set(k === kind ? level : 0, speed, 260 + eng.rpm * 1500 + eng.load * 2300);
    const grind = c.surf === 'sand' || c.surf === 'grass';
    LP.skid.set(grind || c.hop > 0 ? 0 : clamp(((c.slip || 0) - 2.2) / 9, 0, 1) * 0.34 + spin * 0.12, 0.82 + clamp(v / 55, 0, 0.4));
    LP.road.set(c.hop > 0 ? 0 : clamp(v / 45, 0, 1) * (grind ? 0.5 : 0.24), 0.7 + v / 50); LP.wind.set(clamp((v - 14) / 40, 0, 1) * 0.16, 0.8 + v / 80);
  } else { for (const k in LP.eng) LP.eng[k].set(0); LP.skid.set(0); LP.road.set(0); LP.wind.set(0); eng.gear = 1; eng.rpm = 0.2; }
  // the four closest engines that aren't yours, with a little doppler
  const near = on && !G.interior ? G.cars.filter((o) => o !== c && o.driver && !o.wreck && Math.abs(o.x - me.x) < 34 && Math.abs(o.z - me.z) < 34).map((o) => [Math.hypot(o.x - me.x, o.z - me.z), o]).sort((a, b) => a[0] - b[0]) : [];
  LP.traffic.forEach((l, i) => {
    if (!near[i] || near[i][0] > 34) { l.set(0); return; }
    const [d, o] = near[i], sp = o.speed, toward = -((o.x - me.x) * (o.vx - (me.vx || 0)) + (o.z - me.z) * (o.vz - (me.vz || 0))) / (d || 1);
    l.set((1 - d / 34) ** 1.8 * (0.07 + sp * 0.006), (0.6 + Math.min(1.3, ((sp * 0.11) % 1.1) + sp * 0.02)) * (1 + clamp(toward / 240, -0.12, 0.12)), 400 + sp * 40, clamp((o.x - me.x) / 22, -0.8, 0.8));
  });
  // sirens: wail far off, yelp when they're on top of you
  const si = on ? (G.sirens || []).map((o) => [Math.hypot(o.x - me.x, o.z - me.z), o]).sort((a, b) => a[0] - b[0]) : [];
  LP.sirens.forEach((s, i) => {
    const t = ac.currentTime, q = si[i]; if (!q || q[0] > 130) { s.g.gain.setTargetAtTime(0, t, 0.15); return; }
    s.ph += dt * (q[0] < 22 ? 3.4 : 0.34) * (i ? 1.09 : 1);
    const k = s.ph % 1, shape = q[0] < 22 ? 1 - Math.abs(k * 2 - 1) : 0.5 - 0.5 * Math.cos(k * TAU);
    s.o.frequency.setTargetAtTime(620 + shape * 820, t, 0.012);
    s.g.gain.setTargetAtTime((1 - q[0] / 130) ** 2 * (i ? 0.08 : 0.15), t, 0.1); s.p.pan.setTargetAtTime(clamp((q[1].x - me.x) / 30, -0.8, 0.8), t, 0.08);
  });
  const h = on && w.heli, hd = h ? Math.hypot(h.x - me.x, h.z - me.z) : 999;
  LP.heli.set(hd < 120 ? (1 - hd / 120) ** 1.5 * 0.4 : 0, 1, 900 + 5000 * Math.exp(-hd / 30), h ? clamp((h.x - me.x) / 35, -0.7, 0.7) : 0);
  const craft = on ? G.playerCraft : null;
  const boat = craft?.type === 'speedboat' ? craft : null, heli = craft?.type === 'helicopter' ? craft : null;
  const revs = boat ? Math.abs(boat.throttle) : 0, wake = boat ? clamp(boat.speed / 26, 0, 1) : 0;
  LP.outboard.set(boat ? 0.09 + revs * 0.19 : 0, 0.65 + revs * 1.1 + wake * 0.52, 700 + revs * 1750);
  LP.wake.set(wake * 0.34, 0.9 + wake * 0.65, 700 + wake * 1800);
  const spin = heli?.spin || 0, load = heli ? Math.max(0, heli.vy / 8.4) : 0;
  LP.rotor.set(spin * (0.29 + load * 0.08), 0.35 + spin * 0.66 + load * 0.06, 1000 + spin * 2300);
  let fd = 99; if (on) for (const o of G.cars) if (o.fire > 0 || o.burnT > 0) fd = Math.min(fd, Math.hypot(o.x - me.x, o.z - me.z));
  LP.fire.set(fd < 28 ? (1 - fd / 28) ** 1.4 * 0.35 : 0);
  // the island itself
  const out = on && !G.interior ? 1 : 0.15, shore = clamp(1 - w.shore / 70, 0, 1);
  LP.surf.set(out * (0.02 + shore * shore * 0.34)); LP.city.set(out * 0.16 * (1 - shore * 0.6)); LP.cricket.set(out * clamp(G.night - 0.5, 0, 0.5) * 0.06); LP.rain.set(out * (w.rain || 0) * 0.22);
  gullT -= dt; if (gullT < 0) { gullT = 5 + Math.random() * 14; if (out === 1 && G.night < 0.5 && shore > 0.15) sfx('gull', me.x + rnd() * 40, me.z + rnd() * 40); }
  const want = (c || craft) && G.station ? 1 : 0; radioGain += (want - radioGain) * Math.min(1, dt * 5);
  if (rBus) rBus.gain.setTargetAtTime(radioGain * 0.5, ac.currentTime, 0.05);
}

// ---------- radio: four little generative stations ----------
export const STATIONS = [
  { name: 'RADIO OFF' },
  { name: 'SOLAR 101', sub: 'neon synthwave', bpm: 104 },
  { name: 'LOW TIDE', sub: 'slow dub', bpm: 72 },
  { name: 'CINDERBLOCK', sub: 'island hip hop', bpm: 88 },
  { name: 'VOLTAGE', sub: 'late night techno', bpm: 128 },
];
let radioGain = 0, rBus = null, rDelay = null, step = 0, nextT = 0, curSt = -1, song = null;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const rp = (a) => a[(Math.random() * a.length) | 0];
function newSong(st) {
  const root = 33 + ((Math.random() * 8) | 0);
  const progs = { 1: [[0, 8, 3, 10], [0, 5, 8, 7], [0, 3, 10, 5]], 2: [[0, 5, 0, 7], [0, 10, 5, 0]], 3: [[0, 0, 8, 7], [0, 3, 0, 10]], 4: [[0, 0, 0, 0], [0, 0, 3, 10]] }[st];
  const scale = [0, 3, 5, 7, 10, 12, 15];
  return { root, prog: rp(progs), scale, hook: Array.from({ length: 16 }, () => (Math.random() < 0.42 ? rp(scale) : null)), hook2: Array.from({ length: 16 }, () => (Math.random() < 0.3 ? rp(scale) : null)), bars: 32 + ((Math.random() * 3) | 0) * 8, swing: st === 3 ? 0.2 : st === 2 ? 0.14 : 0 };
}
function hit(buf, t, g, rate = 1) { const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; const a = ac.createGain(); a.gain.value = g; s.connect(a).connect(rBus); s.start(t); }
function note(n, t, len, g, type, cut, o = {}) {
  const a = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q || 1;
  f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(Math.max(80, cut * (o.sweep || 0.4)), t + len);
  a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(g, t + (o.att || 0.006)); a.gain.setValueAtTime(g, t + len * 0.6); a.gain.linearRampToValueAtTime(0.0001, t + len);
  for (const det of o.wide ? [-9, 8] : [0]) { const s = ac.createOscillator(); s.type = type; s.frequency.value = hz(n); s.detune.value = det; s.connect(f); s.start(t); s.stop(t + len + 0.02); }
  f.connect(a).connect(rBus); if (o.echo) { const e = ac.createGain(); e.gain.value = o.echo; a.connect(e).connect(rDelay); }
}
function radioTick() {
  if (!ac) return;
  if (!rBus) {
    rBus = ac.createGain(); rBus.gain.value = 0; rBus.connect(musicBus);
    rDelay = ac.createDelay(1.5); rDelay.delayTime.value = 0.4; const fb = ac.createGain(); fb.gain.value = 0.42; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900; rDelay.connect(lp).connect(fb).connect(rDelay); lp.connect(rBus);
  }
  const st = G.station || 0; if (!st || radioGain < 0.01 || ac.state !== 'running') { curSt = -1; return; }
  const beat = 60 / STATIONS[st].bpm, s16 = beat / 4;
  if (st !== curSt) { curSt = st; song = newSong(st); step = 0; nextT = ac.currentTime + 0.06; rDelay.delayTime.value = beat * 0.75; }
  while (nextT < ac.currentTime + 0.28) {
    const s = step % 16, bar = Math.floor(step / 16), t = nextT + (s % 2 ? song.swing * s16 : 0), ch = song.root + song.prog[bar % 4], sec = Math.floor(bar / 8) % 4, fill = bar % 8 === 7 && s > 11;
    if (st === 1) {
      if (s % 4 === 0) hit(BUF.kick, t, 0.75); if (s % 8 === 4) { hit(BUF.snare, t, 0.5); hit(BUF.clap, t, 0.25); } if (s % 2 === 0) hit(BUF.hat, t, s % 4 === 2 ? 0.22 : 0.1); if (fill) hit(BUF.snare, t, 0.3, 0.7 + (s - 12) * 0.1);
      if (s % 2 === 0) note(ch + (s % 8 === 6 ? 12 : 0), t, s16 * 1.8, 0.24, 'sawtooth', 900, { q: 4 });
      if (s === 0) for (const i of [24, 27 + (song.prog[bar % 4] ? 1 : 0), 31]) note(ch + i, t, beat * 4, 0.045, 'sawtooth', 1500, { att: 0.2, wide: true, sweep: 0.7 });
      const h = sec % 2 ? song.hook2[s] : song.hook[s]; if (h !== null && sec > 0) note(song.root + 36 + h, t, s16 * 2.4, 0.085, 'square', 2600, { echo: 0.45 });
    } else if (st === 2) {
      if (s === 8) { hit(BUF.kick, t, 0.85); hit(BUF.rim, t, 0.35); } if (s === 0 && bar % 2) hit(BUF.kick, t, 0.4); if (s % 2 === 0) hit(BUF.hat, t, s % 4 === 2 ? 0.2 : 0.09); if (fill) hit(BUF.snare, t, 0.2, 1.2);
      if (s === 4 || s === 12) for (const i of [24, 27, 31]) note(ch + i, t, s16 * 0.9, 0.075, 'square', 1500, { echo: s === 12 && bar % 2 ? 0.8 : 0.12 });
      const b = [0, null, null, 0, null, null, 7, null, 12, null, null, 7, null, 5, null, null][s]; if (b !== null) note(ch + b, t, s16 * 2.3, 0.42, 'triangle', 420);
      const h = song.hook[s]; if (h !== null && sec === 2 && s % 2 === 0) note(song.root + 36 + h, t, s16 * 3, 0.07, 'sine', 3000, { echo: 0.7 });
    } else if (st === 3) {
      if ([0, 7, 10].includes(s) || (s === 3 && bar % 2)) hit(BUF.kick, t, 0.85); if (s % 8 === 4) { hit(BUF.snare, t, 0.6, 0.9); hit(BUF.clap, t, 0.3); } if (s % 2 === 0 || (bar % 4 === 3 && s > 9)) hit(BUF.hat, t, 0.16); if (s === 14) hit(BUF.ohat, t, 0.12);
      if ([0, 3, 7, 10].includes(s)) note(ch, t, s16 * 3, 0.45, 'sine', 600); if (s === 0 || s === 6) for (const i of [24, 27, 31, 34]) note(ch + i, t, beat * 1.4, 0.042, 'triangle', 1700, { echo: 0.1 });
      const h = song.hook[s]; if (h !== null && sec !== 1) note(song.root + 36 + h, t, s16 * 1.6, 0.06, 'triangle', 3600, { echo: 0.25 });
    } else {
      if (s % 4 === 0 && !(sec === 2 && bar % 8 > 5)) hit(BUF.kick, t, 0.9); if (s % 4 === 2) hit(BUF.ohat, t, 0.2); hit(BUF.hat, t, 0.07); if (s % 8 === 4 && sec > 0) hit(BUF.clap, t, 0.4);
      const h = song.hook[s]; if (h !== null) note(song.root + 12 + (h % 12), t, s16 * 1.3, 0.2, 'sawtooth', 500 + 1900 * (0.5 + 0.5 * Math.sin(step / 41)), { q: 11, echo: 0.15 });
      if (s % 4 === 2) note(song.root, t, s16 * 1.5, 0.3, 'sawtooth', 300); if (sec === 3 && s === 0) for (const i of [24, 27, 34]) note(ch + i, t, beat * 2, 0.04, 'sawtooth', 1800, { wide: true, echo: 0.3 });
    }
    step++; nextT += s16; if (step >= song.bars * 16) { song = newSong(st); step = 0; }
    if (nextT < ac.currentTime - 0.5) nextT = ac.currentTime + 0.05; // tab was asleep
  }
}
