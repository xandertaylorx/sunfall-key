// Core: renderer + outline post pass, smooth pixel camera, toon materials,
// instanced particles & decals, tiny synth audio.
import * as THREE from 'three';
export { THREE };

export const G = {
  time: 0, cars: [], peds: [], player: null, playerCar: null,
  keys: {}, pressed: {}, mouse: { sx: 0, sy: 0, down: false, clicked: false, aim: new THREE.Vector3() },
  tod: 16.4, night: 0, shake: 0, tint: new THREE.Color(1, 1, 1),
  state: 'title', stateT: 0, timeScale: 1, tintMats: [], arrest: 0, fn: {},
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = Math.random;
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];
export function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function playerPos() {
  const c = G.playerCar; if (c) return c;
  return G.player || { x: 0, z: 0 };
}
// where the outside world should treat the player as being (the door, while indoors)
export function anchorPos() { return G.interior ? G.interior.door : playerPos(); }
export function distToPlayer(x, z) { const p = playerPos(); return Math.hypot(x - p.x, z - p.z); }

// ---------- renderer ----------
export const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
const holder = document.getElementById('game');
holder.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd0f0);

export const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 600);
export const CAM_OFF = new THREE.Vector3(0, 100, 72);
camera.position.copy(CAM_OFF);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();
const CR = new THREE.Vector3(), CU = new THREE.Vector3(), CF = new THREE.Vector3();
camera.matrixWorld.extractBasis(CR, CU, CF);
export const CAM_UP = CU.clone();

export const VIEW_H = 27; // world units visible vertically (fixed = no zoom shimmer)
export const view = { h: VIEW_H, lowW: 320, lowH: 180, scale: 3, ox: 0, oy: 0 };
let rt = null;

const postMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2(1, 1) },
    span: { value: camera.far - camera.near }, ink: { value: new THREE.Color('#1a1226') },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 res; uniform float span; uniform vec3 ink;
    varying vec2 vUv;
    float D(vec2 o){ return texture2D(tDepth, vUv + o / res).x * span; }
    void main(){
      vec4 c = texture2D(tColor, vUv);
      float d = D(vec2(0.0));
      float e = max(max(D(vec2(1.0,0.0)) - d, D(vec2(-1.0,0.0)) - d), max(D(vec2(0.0,1.0)) - d, D(vec2(0.0,-1.0)) - d));
      float edge = step(0.42, e);
      // light rim on the top side of objects (pixel-art highlight)
      float up = D(vec2(0.0, 1.0)) - d;
      float rim = step(0.42, up) * (1.0 - edge);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 1.18);
      col += rim * col * 0.18;
      col = mix(col, ink * 0.55 + col * 0.22, edge * 0.92);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
  depthTest: false, depthWrite: false,
});
const postScene = new THREE.Scene();
const postCam = new THREE.Camera();
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

export function resize() {
  // render at roughly 600 device pixels tall, then scale up by a whole number:
  // sharp enough to read cars and faces, still chunky enough to feel pixel-made
  const dpr = window.devicePixelRatio || 1, ph = innerHeight * dpr, pw = innerWidth * dpr;
  const s = Math.max(1, Math.round(ph / 600));
  view.scale = s; view.css = s / dpr;
  view.lowW = Math.ceil(pw / s) + 2;
  view.lowH = Math.ceil(ph / s) + 2;
  renderer.setPixelRatio(1);
  renderer.setSize(view.lowW, view.lowH, false);
  const c = renderer.domElement;
  c.style.width = view.lowW * view.css + 'px';
  c.style.height = view.lowH * view.css + 'px';
  if (rt) rt.dispose();
  const dt = new THREE.DepthTexture(view.lowW, view.lowH);
  rt = new THREE.WebGLRenderTarget(view.lowW, view.lowH, { type: THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthTexture: dt });
  postMat.uniforms.res.value.set(view.lowW, view.lowH);
}

const _t = new THREE.Vector3();
export function updateCamera(target) {
  const asp = view.lowW / view.lowH, h = view.h;
  camera.left = -h * asp / 2; camera.right = h * asp / 2; camera.top = h / 2; camera.bottom = -h / 2;
  camera.updateProjectionMatrix();
  const ps = h / view.lowH;
  _t.copy(target);
  if (G.shake > 0.02) { _t.x += (Math.random() - 0.5) * G.shake; _t.z += (Math.random() - 0.5) * G.shake; }
  const a = _t.dot(CR), b = _t.dot(CU), c = _t.dot(CF);
  const sa = Math.round(a / ps) * ps, sb = Math.round(b / ps) * ps;
  view.ox = (a - sa) / ps; view.oy = (b - sb) / ps;
  _t.set(0, 0, 0).addScaledVector(CR, sa).addScaledVector(CU, sb).addScaledVector(CF, c);
  camera.position.copy(_t).add(CAM_OFF);
  camera.updateMatrixWorld();
  // render snapped, then slide the upscaled canvas by the leftover sub-pixel amount
  const s = view.css || view.scale;
  renderer.domElement.style.transform = `translate(${((-1 - view.ox) * s).toFixed(2)}px, ${((-1 + view.oy) * s).toFixed(2)}px)`;
}
export function decayShake(dt) { G.shake *= Math.pow(0.02, dt); }

export function render() {
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  postMat.uniforms.tColor.value = rt.texture;
  postMat.uniforms.tDepth.value = rt.depthTexture;
  renderer.render(postScene, postCam);
}

// ---------- lights ----------
export const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const SH = 72;
{ const sc = sun.shadow.camera; sc.left = -SH; sc.right = SH; sc.top = SH; sc.bottom = -SH; sc.near = 1; sc.far = 400; }
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);
export const hemi = new THREE.HemisphereLight(0xb8c4ff, 0x9a7aa8, 0.9);
scene.add(hemi);
const LX = new THREE.Vector3(), LY = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
export function placeSun(target, dir) {
  // snap the shadow camera to its texel grid so shadows don't crawl while moving
  LX.crossVectors(UPV, dir).normalize(); LY.crossVectors(dir, LX);
  const tex = (SH * 2) / 2048;
  const x = Math.round(target.dot(LX) / tex) * tex, y = Math.round(target.dot(LY) / tex) * tex, z = target.dot(dir);
  _t.set(0, 0, 0).addScaledVector(LX, x).addScaledVector(LY, y).addScaledVector(dir, z);
  sun.target.position.copy(_t);
  sun.position.copy(_t).addScaledVector(dir, 150);
}

// ---------- materials ----------
const gm = new THREE.DataTexture(new Uint8Array([80, 80, 80, 255, 165, 165, 165, 255, 255, 255, 255, 255]), 3, 1);
gm.minFilter = gm.magFilter = THREE.NearestFilter; gm.needsUpdate = true;
export function toon(color, opts = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: gm, ...opts });
}
export const BOX = new THREE.BoxGeometry(1, 1, 1);

// ---------- instanced particles ----------
const PMAX = 2500;
const pMesh = new THREE.InstancedMesh(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff }), PMAX);
pMesh.frustumCulled = false; pMesh.count = 0;
pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
pMesh.setColorAt(0, new THREE.Color());
scene.add(pMesh);
const pool = [];
for (let i = 0; i < PMAX; i++) pool.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1, s1: 0, g: 0, drag: 0, c0: new THREE.Color(), c1: new THREE.Color(), mix: false, blood: false, bounce: 0.3 });
let pIdx = 0;
export function particle(x, y, z, vx, vy, vz, life, size, color, o = {}) {
  const p = pool[pIdx]; pIdx = (pIdx + 1) % PMAX;
  p.alive = true; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
  p.life = p.max = life; p.s0 = size; p.s1 = o.s1 ?? 0; p.g = o.g ?? 0; p.drag = o.drag ?? 0;
  p.c0.set(color); p.mix = !!o.c1; if (o.c1) p.c1.set(o.c1);
  p.blood = !!o.blood; p.bounce = o.bounce ?? 0.3;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
export function updateParticles(dt) {
  let n = 0;
  const gy = G.fn.groundY || (() => 0);
  for (const p of pool) {
    if (!p.alive) continue;
    p.life -= dt;
    if (p.life <= 0) { p.alive = false; continue; }
    p.vy -= p.g * dt;
    if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vz *= d; if (!p.g) p.vy *= d; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.g) {
      const g = gy(p.x, p.z) + 0.03;
      if (p.y < g) {
        if (p.blood) { decal(p.x, p.z, 0.18 + Math.random() * 0.3, Math.random() < 0.5 ? '#7a0f14' : '#93171b'); p.alive = false; continue; }
        p.y = g; p.vy *= -p.bounce; p.vx *= 0.6; p.vz *= 0.6;
      }
    }
    const t = 1 - p.life / p.max;
    const s = Math.max(0.01, lerp(p.s0, p.s1, t));
    _m.compose(_p.set(p.x, p.y, p.z), _q, _s.set(s, s, s));
    pMesh.setMatrixAt(n, _m);
    if (p.mix) _c.copy(p.c0).lerp(p.c1, Math.min(1, t * 1.6)); else _c.copy(p.c0);
    pMesh.setColorAt(n, _c);
    n++;
  }
  pMesh.count = n;
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
}

// ---------- ground decals (blood, scorch, oil) ----------
const DMAX = 3000;
const dMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.02, 1), toon('#ffffff'), DMAX);
dMesh.receiveShadow = true; dMesh.frustumCulled = false; dMesh.count = 0;
dMesh.setColorAt(0, new THREE.Color());
scene.add(dMesh);
let dIdx = 0;
const dData = [];
export function decal(x, z, size, color, rot = Math.random() * Math.PI, stretch = 1) {
  const i = dIdx; dIdx = (dIdx + 1) % DMAX;
  dMesh.count = Math.max(dMesh.count, i + 1);
  const y = (G.fn.groundY ? G.fn.groundY(x, z) : 0) + 0.02 + (i % 13) * 0.0015;
  dData[i] = { x, y, z, rot, stretch };
  setDecal(i, size);
  dMesh.setColorAt(i, _c.set(color));
  dMesh.instanceColor.needsUpdate = true;
  return i;
}
function setDecal(i, size) {
  const d = dData[i];
  _q.setFromAxisAngle(UPV, d.rot);
  _m.compose(_p.set(d.x, d.y, d.z), _q, _s.set(size * d.stretch, 1, size));
  dMesh.setMatrixAt(i, _m);
  dMesh.instanceMatrix.needsUpdate = true;
}
export function growDecal(i, size, x, z) {
  if (!dData[i]) return;
  if (x !== undefined) { dData[i].x = x; dData[i].z = z; }
  setDecal(i, size);
}

// ---------- tracers ----------
const tracers = [];
const trMat = new THREE.LineBasicMaterial({ color: 0xfff2a0 });
for (let i = 0; i < 64; i++) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const l = new THREE.Line(g, trMat); l.visible = false; l.frustumCulled = false; scene.add(l);
  tracers.push({ l, life: 0 });
}
let trIdx = 0;
export function tracer(x0, y0, z0, x1, y1, z1) {
  const t = tracers[trIdx]; trIdx = (trIdx + 1) % tracers.length;
  const a = t.l.geometry.attributes.position.array;
  a[0] = x0; a[1] = y0; a[2] = z0; a[3] = x1; a[4] = y1; a[5] = z1;
  t.l.geometry.attributes.position.needsUpdate = true;
  t.l.visible = true; t.life = 0.05;
}
export function updateTracers(dt) { for (const t of tracers) if (t.life > 0) { t.life -= dt; if (t.life <= 0) t.l.visible = false; } }

// explosion / muzzle flash light
const flashLight = new THREE.PointLight(0xffa040, 0, 40, 1.2);
scene.add(flashLight);
export function flash(x, y, z, i = 60, dist = 40) { if (i < flashLight.intensity) return; flashLight.position.set(x, y, z); flashLight.intensity = i; flashLight.distance = dist; }
export function updateFlash(dt) { flashLight.intensity *= Math.pow(0.0005, dt); }

// ---------- audio ----------
let ac = null, master, noiseBuf, sirenOsc, sirenGain, engOsc, engGain, engFilter;
export function initAudio() {
  if (ac) return;
  ac = new (window.AudioContext || window['webkitAudioContext'])();
  master = ac.createGain(); master.gain.value = 0.3; master.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  sirenOsc = ac.createOscillator(); sirenOsc.type = 'triangle';
  sirenGain = ac.createGain(); sirenGain.gain.value = 0;
  sirenOsc.connect(sirenGain).connect(master); sirenOsc.start();
  engOsc = ac.createOscillator(); engOsc.type = 'sawtooth';
  engFilter = ac.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 380;
  engGain = ac.createGain(); engGain.gain.value = 0;
  engOsc.connect(engFilter).connect(engGain).connect(master); engOsc.start();
}
function noise(dur, vol, freq, type = 'lowpass') {
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = ac.createGain(); const t = ac.currentTime;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(freq, dur, vol, type = 'square', slide) {
  const o = ac.createOscillator(); o.type = type; const g = ac.createGain(); const t = ac.currentTime;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
export function sfx(name, x, z) {
  if (!ac) return;
  const v = x === undefined ? 1 : clamp(1 - distToPlayer(x, z) / 90, 0, 1);
  if (v <= 0.02) return;
  switch (name) {
    case 'pistol': noise(0.14, 0.7 * v, 2600); tone(160, 0.07, 0.25 * v, 'square', 60); break;
    case 'smg': noise(0.07, 0.45 * v, 3200); tone(120, 0.04, 0.12 * v, 'square', 70); break;
    case 'shotgun': noise(0.35, 0.95 * v, 1400); tone(100, 0.15, 0.35 * v, 'square', 40); break;
    case 'boom': noise(1.4, 1.2 * v, 500); tone(70, 0.7, 0.6 * v, 'sawtooth', 25); break;
    case 'crash': noise(0.22, 0.55 * v, 1100, 'bandpass'); break;
    case 'punch': noise(0.07, 0.5 * v, 700); tone(90, 0.05, 0.2 * v, 'sine', 50); break;
    case 'splat': noise(0.18, 0.4 * v, 500, 'bandpass'); break;
    case 'thud': tone(80, 0.12, 0.35 * v, 'sine', 40); break;
    case 'horn': tone(392, 0.3, 0.16 * v); tone(494, 0.3, 0.12 * v); break;
    case 'door': tone(220, 0.06, 0.15 * v, 'square', 120); break;
    case 'skid': noise(0.25, 0.18 * v, 900, 'bandpass'); break;
    case 'shell': tone(2600 + Math.random() * 800, 0.03, 0.05 * v, 'triangle'); break;
    case 'splash': noise(0.6, 0.6 * v, 900, 'lowpass'); noise(0.25, 0.3 * v, 2400, 'bandpass'); break;
    case 'bite': noise(0.12, 0.8 * v, 600); tone(60, 0.2, 0.4 * v, 'sawtooth', 30); break;
    case 'buy': tone(988, 0.08, 0.14, 'square'); setTimeout(() => ac && tone(1319, 0.12, 0.14, 'square'), 70); break;
    case 'star': tone(880, 0.12, 0.15, 'square'); setTimeout(() => ac && tone(1320, 0.18, 0.15, 'square'), 90); break;
  }
}
export function setSiren(vol) {
  if (!ac) return;
  sirenGain.gain.setTargetAtTime(vol * 0.14, ac.currentTime, 0.1);
  sirenOsc.frequency.setTargetAtTime(760 + 260 * Math.sin(G.time * 4.2), ac.currentTime, 0.02);
}
export function setEngine(on, speed) {
  if (!ac) return;
  engGain.gain.setTargetAtTime(on ? 0.06 : 0, ac.currentTime, 0.1);
  engOsc.frequency.setTargetAtTime(45 + Math.abs(speed) * 4.5, ac.currentTime, 0.05);
}

// compatibility for modules not yet migrated to the post-process outline
export const amb = hemi;
export const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x140f1e, side: THREE.BackSide });
export function addOutline() { return null; }
