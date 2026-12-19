// Core: renderer + outline post pass, smooth pixel camera, toon materials,
// instanced particles & decals, impact feel (hit-stop, camera kick, shockwaves).
import * as THREE from 'three';
export { THREE };

export const G = {
  time: 0, focus: 0, gore: true, cars: [], peds: [], player: null, playerCar: null, playerCraft: null,
  keys: {}, pressed: {}, mouse: { sx: innerWidth / 2, sy: innerHeight / 2, focus: false, down: false, clicked: false, aim: new THREE.Vector3() },
  tod: 16.4, night: 0, shake: 0, tint: new THREE.Color(1, 1, 1),
  state: 'title', stateT: 0, timeScale: 1, hitstop: 0, slowT: 0, kx: 0, kz: 0, rain: 0, bloomK: 0, hurtT: 0, station: 1, tintMats: [], arrest: 0, fn: {},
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
  return G.playerCar || G.playerCraft || G.player || { x: 0, z: 0 };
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
let rt = null, rtA = null, rtB = null;

const postMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2(1, 1) },
    tBloom: { value: null }, bloom: { value: 0.5 }, hurt: { value: 0 }, time: { value: 0 }, rain: { value: 0 }, night: { value: 0 }, drift: { value: new THREE.Vector2() },
    span: { value: camera.far - camera.near }, ink: { value: new THREE.Color('#1a1226') },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tBloom; uniform vec2 res; uniform float span; uniform vec3 ink;
    uniform float bloom, hurt, time, rain, night; uniform vec2 drift;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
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
      col += texture2D(tBloom, vUv).rgb * bloom;
      // rain: two layers of slanted streaks locked to the pixel grid
      if (rain > 0.01) {
        for (int i = 0; i < 2; i++) {
          float k = float(i);
          vec2 q = floor(vUv * res) + drift * (1.0 + k * 0.4); q.x += q.y * (0.16 + k * 0.05);
          vec2 cell = vec2(floor(q.x / (7.0 + k * 4.0)), 0.0);
          float h = hash(cell + k * 17.0);
          float y = fract(q.y / (150.0 + 70.0 * k) + time * (2.6 + h * 1.2) + h * 13.0);
          float on = step(mod(q.x, 7.0 + k * 4.0), 1.0) * step(y, 0.07 + 0.04 * k) * step(hash(cell * 1.7 + k), rain * 0.75);
          col += on * vec3(0.16, 0.19, 0.24) * (0.8 - k * 0.2);
        }
        col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))) * vec3(0.86, 0.95, 1.08), rain * 0.28);
      }
      vec2 vg = vUv - 0.5; float v2 = dot(vg, vg);
      col *= 1.0 - v2 * (0.42 + night * 0.35);
      col = mix(col, vec3(0.42, 0.01, 0.02), clamp(hurt * smoothstep(0.1, 0.5, v2) * 1.5, 0.0, 0.8));
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
  depthTest: false, depthWrite: false,
});
const postScene = new THREE.Scene();
const postCam = new THREE.Camera();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat); quad.frustumCulled = false; postScene.add(quad);
// glow: keep only what is brighter than the threshold, then blur it wide at quarter size
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const brightMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, th: { value: 1 } }, vertexShader: VS, fragmentShader: 'uniform sampler2D t; uniform float th; varying vec2 vUv; void main(){ vec3 c = min(texture2D(t, vUv).rgb, vec3(4.0)); float m = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(th, th * 1.6 + 0.1, m), 1.0); }' });
const blurMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, vertexShader: VS, fragmentShader: 'uniform sampler2D t; uniform vec2 d; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb * 0.2; c += (texture2D(t, vUv + d).rgb + texture2D(t, vUv - d).rgb) * 0.17; c += (texture2D(t, vUv + d * 2.2).rgb + texture2D(t, vUv - d * 2.2).rgb) * 0.12; c += (texture2D(t, vUv + d * 3.6).rgb + texture2D(t, vUv - d * 3.6).rgb) * 0.07; c += (texture2D(t, vUv + d * 5.2).rgb + texture2D(t, vUv - d * 5.2).rgb) * 0.04; gl_FragColor = vec4(c, 1.0); }' });
function pass(mat, to) { quad.material = mat; renderer.setRenderTarget(to); renderer.render(postScene, postCam); }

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
  const dt = new THREE.DepthTexture(view.lowW, view.lowH, THREE.UnsignedInt248Type); dt.format = THREE.DepthStencilFormat;
  rt = new THREE.WebGLRenderTarget(view.lowW, view.lowH, { type: THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthTexture: dt, stencilBuffer: true });
  postMat.uniforms.res.value.set(view.lowW, view.lowH);
  for (const o of [rtA, rtB]) if (o) o.dispose();
  const bw = Math.ceil(view.lowW / 4), bh = Math.ceil(view.lowH / 4), bo = { type: THREE.HalfFloatType, depthBuffer: false };
  rtA = new THREE.WebGLRenderTarget(bw, bh, bo); rtB = new THREE.WebGLRenderTarget(bw, bh, bo);
}

// ---------- impact feel ----------
// freeze the world for a few hundredths of a second so a hit lands
export function hitstop(t) { G.hitstop = Math.max(G.hitstop, t); }
// short slow motion for the big moments
export function slowmo(t) { G.slowT = Math.max(G.slowT, t); }
// shove the camera in a direction; a spring pulls it back
const kickV = { x: 0, z: 0 };
export function kick(dx, dz, f) { kickV.x += dx * f * 22; kickV.z += dz * f * 22; }
export function shake(v) { G.shake = Math.max(G.shake, v); }

const _t = new THREE.Vector3();
export function updateCamera(target) {
  const asp = view.lowW / view.lowH, h = view.h;
  camera.left = -h * asp / 2; camera.right = h * asp / 2; camera.top = h / 2; camera.bottom = -h / 2;
  camera.updateProjectionMatrix();
  const ps = h / view.lowH;
  _t.copy(target);
  // layered sines instead of raw noise: reads as a jolt, not as static
  if (G.shake > 0.01) { const q = performance.now() / 1000, k = Math.min(G.shake, 4) * 0.5; _t.x += (Math.sin(q * 71) + Math.sin(q * 113 + 2)) * 0.5 * k; _t.z += (Math.sin(q * 83 + 1) + Math.sin(q * 127 + 4)) * 0.5 * k; }
  _t.x += G.kx; _t.z += G.kz;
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
export function decayShake(dt) {
  G.shake *= Math.pow(0.008, dt);
  // Exact damped spring step: a shot has the same kick at 30 and 144 Hz.
  const omega = Math.sqrt(420 - 15 ** 2), decay = Math.exp(-15 * dt);
  const sin = decay * Math.sin(omega * dt) / omega, cos = decay * Math.cos(omega * dt);
  const x = G.kx, z = G.kz;
  G.kx = x * (cos + 15 * sin) + kickV.x * sin;
  G.kz = z * (cos + 15 * sin) + kickV.z * sin;
  kickV.x = kickV.x * (cos - 15 * sin) - 420 * x * sin;
  kickV.z = kickV.z * (cos - 15 * sin) - 420 * z * sin;
}

export function render() {
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.info.autoReset = false;
  brightMat.uniforms.t.value = rt.texture; brightMat.uniforms.th.value = lerp(1.35, 0.5, G.night); pass(brightMat, rtA);
  for (const r of [1, 2]) {
    blurMat.uniforms.t.value = rtA.texture; blurMat.uniforms.d.value.set(r / rtA.width, 0); pass(blurMat, rtB);
    blurMat.uniforms.t.value = rtB.texture; blurMat.uniforms.d.value.set(0, r / rtA.height); pass(blurMat, rtA);
  }
  const u = postMat.uniforms;
  u.tColor.value = rt.texture; u.tDepth.value = rt.depthTexture; u.tBloom.value = rtA.texture;
  u.bloom.value = lerp(0.3, 0.6, G.night); u.night.value = G.night; u.time.value = (performance.now() / 1000) % 1000; u.rain.value = G.interior ? 0 : G.rain;
  u.hurt.value = G.player ? clamp((G.hurtT || 0) * 1.8, 0, 0.8) + clamp(0.42 - Math.max(0, G.player.hp) / 100, 0, 0.42) * (0.8 + 0.25 * Math.sin(performance.now() / 190)) : 0;
  pass(postMat, null); quad.material = postMat;
}

// drawn only where something solid stands in front of the body: a dithered outline so
// you never lose yourself behind an awning, a palm or a tower
// with stencil on, it skips any pixel where a person is already visible; otherwise a small
// depth margin keeps it from drawing over its own body
export function ghostMat(color, stencil = false) {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, stencilWrite: stencil, stencilFunc: stencil ? THREE.NotEqualStencilFunc : THREE.AlwaysStencilFunc, stencilRef: 1 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n gl_Position.z -= ' + (stencil ? '0.05' : '2.6') + ' * 2.0 / 599.0;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'void main() {\n if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard;');
  };
  return m;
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
        if (p.blood) {
          const speed = Math.hypot(p.vx, p.vz);
          if (G.gore) decal(p.x, p.z, 0.09 + Math.random() * 0.19, Math.random() < 0.5 ? '#7a0f14' : '#93171b',
            Math.atan2(-p.vz, p.vx), 1 + Math.min(1.7, speed * 0.2));
          p.alive = false; continue;
        }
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
  const id = dIdx++, i = id % DMAX;
  dMesh.count = Math.max(dMesh.count, i + 1);
  const y = (G.fn.groundY ? G.fn.groundY(x, z) : 0) + 0.02 + (i % 13) * 0.0015;
  dData[i] = { id, x, y, z, rot, stretch };
  setDecal(i, size);
  dMesh.setColorAt(i, _c.set(color));
  dMesh.instanceColor.needsUpdate = true;
  return id;
}
function setDecal(i, size) {
  const d = dData[i];
  _q.setFromAxisAngle(UPV, d.rot);
  _m.compose(_p.set(d.x, d.y, d.z), _q, _s.set(size * d.stretch, 1, size));
  dMesh.setMatrixAt(i, _m);
  dMesh.instanceMatrix.needsUpdate = true;
}
export function growDecal(id, size, x, z) {
  // A long-lived pool must never resize a tyre mark that reused its slot.
  const i = id % DMAX;
  if (dData[i]?.id !== id) return;
  if (x !== undefined) { dData[i].x = x; dData[i].z = z; }
  setDecal(i, size);
}

// ---------- tracers ----------
// each round is a bright bar that streaks along its path, not an instant line
const tracers = [], trG = new THREE.BoxGeometry(0.1, 0.1, 1), trV = new THREE.Vector3(), trW = new THREE.Vector3();
for (let i = 0; i < 64; i++) { const l = new THREE.Mesh(trG, new THREE.MeshBasicMaterial({ color: '#fff2b0', transparent: true })); l.visible = false; l.frustumCulled = false; scene.add(l); tracers.push({ l, life: 0, max: 1, a: new THREE.Vector3(), b: new THREE.Vector3() }); }
let trIdx = 0;
export function tracer(x0, y0, z0, x1, y1, z1, color = '#fff2b0', swept = false) {
  const t = tracers[trIdx]; trIdx = (trIdx + 1) % tracers.length; t.a.set(x0, y0, z0); t.b.set(x1, y1, z1);
  t.l.material.color.set(color).multiplyScalar(1.8); t.l.visible = true; t.swept = swept; t.life = t.max = swept ? 0.026 : 0.035 + t.a.distanceTo(t.b) * 0.0011; placeTracer(t);
}
function placeTracer(t) { const k = 1 - Math.max(0, t.life) / t.max, h = t.swept ? 1 : Math.min(1, k * 1.6 + 0.45), q = t.swept ? k : Math.max(0, h - 0.62); trV.lerpVectors(t.a, t.b, q); trW.lerpVectors(t.a, t.b, h); t.l.position.copy(trV).add(trW).multiplyScalar(0.5); t.l.lookAt(trW); t.l.scale.set(1, 1, Math.max(0.2, trV.distanceTo(trW))); t.l.material.opacity = 1 - k * 0.6; }
export function updateTracers(dt) { for (const t of tracers) if (t.life > 0) { t.life -= dt; placeTracer(t); if (t.life <= 0) t.l.visible = false; } }

// ---------- shockwave rings ----------
const rings = Array.from({ length: 8 }, () => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.visible = false; m.renderOrder = 6; scene.add(m); return { m, t: 0, d: 1, r: 1 };
});
let ringI = 0;
export function ring(x, y, z, r, d = 0.35, color = '#ffd9a0') { const o = rings[ringI++ % rings.length]; o.m.position.set(x, y, z); o.m.material.color.set(color); o.t = o.d = d; o.r = r; o.m.visible = true; }
export function updateRings(dt) { for (const o of rings) if (o.t > 0) { o.t -= dt; const k = 1 - Math.max(0, o.t) / o.d, s = o.r * (1 - (1 - k) ** 3); o.m.scale.set(s, 1, s); o.m.material.opacity = (1 - k) ** 1.5 * 0.8; if (o.t <= 0) o.m.visible = false; } }

// explosion / muzzle flash light
const flashLight = new THREE.PointLight(0xffa040, 0, 40, 1.2);
scene.add(flashLight);
export function flash(x, y, z, i = 60, dist = 40) { if (i < flashLight.intensity) return; flashLight.position.set(x, y, z); flashLight.intensity = i; flashLight.distance = dist; }
export function updateFlash(dt) { flashLight.intensity *= Math.pow(0.0005, dt); }

// ---------- audio lives in audio.js ----------
export { initAudio, sfx, say } from './audio.js';

// compatibility for modules not yet migrated to the post-process outline
export const amb = hemi;
export const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x140f1e, side: THREE.BackSide });
export function addOutline() { return null; }
