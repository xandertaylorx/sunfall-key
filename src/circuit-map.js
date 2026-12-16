// Ground geometry for the North Head circuit.
import { THREE, scene, toon } from './engine.js';

const LAYOUT = [
  [0, 0], [29, 0], [58, 0], [78, -18], [81, -57], [67, -80], [45, -84],
  [27, -69], [9, -65], [-3, -81], [-12, -104], [-34, -116], [-60, -111],
  [-79, -91], [-83, -62], [-82, -34], [-68, -10], [-47, 0], [-23, 0],
];
const CELL = 12;
const key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
export const CIRCUIT_NAME = 'North Head Raceway';

function pavement(points, lo, hi, y, color, split = false) {
  const xyz = [], indices = [], colors = [];
  const paint = ['#e7e2ce', '#c94742'].map((c) => new THREE.Color(c));
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const k = xyz.length / 3;
    for (const [p, offset] of [[a, lo], [a, hi], [b, lo], [b, hi]]) {
      xyz.push(p.x - p.dz * offset, y, p.z + p.dx * offset);
      if (split) colors.push(...paint[Math.floor(i / 2) % 2].toArray());
    }
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  if (split) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, toon(color, { side: THREE.DoubleSide, vertexColors: split }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function sign(x, z, w, text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 88;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#262836';
  ctx.fillRect(0, 0, 512, 88);
  ctx.fillStyle = '#f1c75f';
  ctx.fillRect(0, 78, 512, 10);
  ctx.font = 'bold 42px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff3dc';
  ctx.fillText(text, 256, 57);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 88 / 512),
    new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  board.position.set(x, 6.7, z);
  scene.add(board);
}

export function buildCircuit(cx, base, roadNorth, prop, flat, addAABB) {
  const curve = new THREE.CatmullRomCurve3(LAYOUT.map(([x, z]) => new THREE.Vector3(x + cx, 0, z + base)), true);
  const length = curve.getLength(), count = Math.ceil(length / 1.6);
  const pts = curve.getSpacedPoints(count).slice(0, -1).map((p, i) => {
    const d = curve.getTangentAt(i / count);
    return { x: p.x, z: p.z, dx: d.x, dz: d.z };
  });
  const half = 8.4, near = new Map();
  for (const p of pts) for (let x = Math.floor((p.x - 12) / CELL); x <= Math.floor((p.x + 12) / CELL); x++) {
    for (let z = Math.floor((p.z - 12) / CELL); z <= Math.floor((p.z + 12) / CELL); z++) {
      const id = x + ',' + z;
      if (!near.has(id)) near.set(id, []);
      near.get(id).push(p);
    }
  }
  const site = { x0: cx - 98, x1: cx + 98, z0: base - 132, z1: roadNorth };
  const access = { x0: cx - 7, x1: cx + 7, z0: base + 5, z1: roadNorth + 1 };
  const apron = { x0: cx - 57, x1: cx + 35, z0: base + 6, z1: base + 24 };
  const rect = (r, color, y) => flat((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, r.z1 - r.z0, color, y);
  rect(site, '#728d50', 0.008);
  rect(access, '#565660', 0.031);
  rect(apron, '#5c5d65', 0.038);
  pavement(pts, -half - 0.8, half + 0.8, 0.046, '#343541');
  pavement(pts, -half - 0.65, -half + 0.36, 0.061, '#ffffff', true);
  pavement(pts, half - 0.36, half + 0.65, 0.061, '#ffffff', true);
  pavement(pts, -half + 0.62, -half + 0.78, 0.06, '#f5e8ce');
  pavement(pts, half - 0.78, half - 0.62, 0.06, '#f5e8ce');

  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 2; j++) flat(cx + j * 0.65 - 0.33, base - 7.48 + 0.65 * i, 0.65, 0.65, (i + j) % 2 ? '#262735' : '#faf2dd', 0.075);
  }
  for (let i = 0; i < 6; i++) {
    const x = cx - 7 - Math.floor(i / 2) * 6.7, z = base + (i % 2 ? -3.25 : 3.25);
    flat(x + 2.9, z, 0.17, 3.04, '#f2e8cf', 0.074);
    for (const s of [-1, 1]) flat(x + 1.75, z + 1.45 * s, 2.4, 0.16, '#f2e8cf', 0.074);
  }
  for (const z of [base - 10.5, base + 10.5]) {
    prop(cx + 3, 0, z, 0.6, 7.1, 0.6, '#31323c');
  }
  prop(cx + 3, 6.15, base, 1.05, 1.1, 22, '#252736');
  // Pit garages. A low wall leaves the southern apron open to the access road.
  for (let i = 0; i < 4; i++) {
    const x = cx - 52 + i * 9.1;
    prop(x, 0, base + 20, 8.3, 4.6, 6.5, '#a5a6a8');
    prop(x, 4.6, base + 20, 8.8, 0.24, 7, '#363746');
    prop(x, 0.34, base + 16.67, 6.9, 3.0, 0.06, '#4e5260');
    flat(x, base + 12.45, 5.7, 0.12, '#e5b75c', 0.058);
  }
  for (let row = 0; row < 4; row++) {
    const z = base - 20 - row * 2;
    prop(cx - 25, 0, z, 37, 0.8 + row * 0.65, 2.05, row % 2 ? '#a1a4ae' : '#c6c9c8');
    for (let seat = 0; seat < 12; seat++) {
      prop(cx - 42 + seat * 3.1, 0.81 + row * 0.65, z, 1.08, 0.24, 0.72, row % 2 ? '#415782' : '#b74d4f');
    }
  }
  addAABB(cx - 43.5, cx - 6.5, base - 27, base - 19, 3.2);
  prop(cx + 19, 0, base + 19, 0.34, 6.3, 0.34, '#303346');
  prop(cx + 35, 0, base + 19, 0.34, 6.3, 0.34, '#303346');
  sign(cx + 27, base + 19, 24, 'NORTH HEAD RACEWAY');
  return { pts, half, step: length / count, site, access, apron, near, grid: { x: cx - 14, z: base } };
}

export function inCircuitRect(r, x, z) {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

export function circuitSurface(t, x, z) {
  if (!t || !inCircuitRect(t.site, x, z)) return null;
  const points = t.near.get(key(x, z));
  if (points?.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 <= (t.half + 0.65) ** 2)) return 'track';
  if (inCircuitRect(t.access, x, z) || inCircuitRect(t.apron, x, z)) return 'pave';
  return 'grass';
}
