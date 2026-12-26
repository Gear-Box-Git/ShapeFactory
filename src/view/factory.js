// The factory set: room, lights, hopper machine, conveyor, benches, presses, podium and wall sign.
//
// To stay cheap in four-way split screen, everything static in a prop is merged into one mesh that
// carries its colours per vertex and shares one material (`toy`). Vertex alpha says how metallic a
// part is (1 = plastic, 0 = bare metal). Geometry is cached by its parameters and shared between
// props, so remove a prop from the scene freely but do not dispose its geometry.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { C } from './palette.js';

const TAU = Math.PI * 2;
const MIX = [C.pink, C.white, 0xffc021, C.purple, 0xe8402f, 0x22a659, C.orange, 0x1f63e6];
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };

// ---------- shared resources ----------

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

const toy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.27, metalness: 0 });
toy.onBeforeCompile = (s) => {
  s.fragmentShader = s.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
    metalnessFactor = 1.0 - vColor.a;
    roughnessFactor = mix( roughnessFactor, 0.24, metalnessFactor );`);
};
const plain = (hex, roughness = 0.24) => cached(`mat${hex}/${roughness}`, () => new THREE.MeshStandardMaterial({ color: hex, roughness }));

function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.redraw = (...args) => { draw(g, w, h, ...args); tex.needsUpdate = true; };
  tex.redraw();
  return tex;
}

// A lit screen: black glass that still catches a highlight, plus the picture as its own light.
const screenMaterial = (map) => new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.2, emissive: 0xffffff, emissiveMap: map });

// ---------- geometry helpers ----------

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color();

/** One coloured part, ready to merge. `o`: at [x,y,z], rot [x,y,z], scale n|[x,y,z], metal 0..1. */
function part(geo, hex, o = {}) {
  const g = geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const n = g.attributes.position.count;
  if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i));
  const s = o.scale ?? 1;
  M.compose(P.set(...(o.at ?? [0, 0, 0])), Q.setFromEuler(E.set(...(o.rot ?? [0, 0, 0]))), Array.isArray(s) ? S.set(...s) : S.setScalar(s));
  g.applyMatrix4(M);
  COL.set(hex);
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([COL.r, COL.g, COL.b, 1 - (o.metal ?? 0)], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return g;
}

function mesh(geo, mat = toy, cast = true, receive = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
}

const box = (w, h, d, r = 0.08, seg = 2) => cached(`box${w}/${h}/${d}/${r}/${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)));

/**
 * Turned shape with exact normals. `pts` run from the bottom outwards and up: [radius, y, rounding].
 */
function turned(pts, seg = 32) {
  const prof = []; // r, y, nr, ny
  const dir = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y); return [x / l, y / l]; };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], d1 = i > 0 && dir(pts[i - 1], p), d2 = i < pts.length - 1 && dir(p, pts[i + 1]);
    if (!d1 || !d2) { const d = d1 || d2; prof.push([p[0], p[1], d[1], -d[0]]); continue; }
    const n1 = [d1[1], -d1[0]], n2 = [d2[1], -d2[0]], rad = p[2] ?? 0;
    if (!rad) { prof.push([p[0], p[1], ...n1], [p[0], p[1], ...n2]); continue; }
    const turn = Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]);
    const side = Math.sign(turn), L = rad * Math.tan(Math.abs(turn) / 2);
    const cx = p[0] - d1[0] * L - side * n1[0] * rad, cy = p[1] - d1[1] * L - side * n1[1] * rad;
    const steps = Math.max(2, Math.ceil(Math.abs(turn) / 0.4));
    for (let k = 0; k <= steps; k++) {
      const a = turn * k / steps, c = Math.cos(a), s = Math.sin(a), nx = n1[0] * c - n1[1] * s, ny = n1[0] * s + n1[1] * c;
      prof.push([Math.max(0, cx + side * nx * rad), cy + side * ny * rad, nx, ny]);
    }
  }
  const pos = [], nor = [], idx = [], w = seg + 1;
  for (const [r, y, nr, ny] of prof) for (let j = 0; j <= seg; j++) {
    const s = Math.sin(j / seg * TAU), c = Math.cos(j / seg * TAU);
    pos.push(r * s, y, r * c); nor.push(nr * s, ny, nr * c);
  }
  for (let i = 0; i < prof.length - 1; i++) {
    if (prof[i][0] === prof[i + 1][0] && prof[i][1] === prof[i + 1][1]) continue;
    for (let j = 0; j < seg; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
const disc = (r, h, round = 0.08, seg = 32) => cached(`disc${r}/${h}/${round}/${seg}`, () => turned([[0, 0], [r, 0, round], [r, h, round], [0, h]], seg));

function extrude(shape, depth, bevel, curveSegments = 5, bevelSegments = 2) {
  return toCreasedNormals(new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments, curveSegments,
  }).translate(0, 0, bevel - depth / 2), 0.62);
}

function pipe(points, radius, bend = 0.35) {
  const v = points.map((p) => new THREE.Vector3(...p)), path = new THREE.CurvePath();
  let from = v[0];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i].clone().add(v[i - 1].clone().sub(v[i]).setLength(bend)), b = v[i].clone().add(v[i + 1].clone().sub(v[i]).setLength(bend));
    path.add(new THREE.LineCurve3(from, a)); path.add(new THREE.QuadraticBezierCurve3(a, v[i], b));
    from = b;
  }
  path.add(new THREE.LineCurve3(from, v.at(-1)));
  return new THREE.TubeGeometry(path, 44, radius, 14);
}

/** The six toys, one unit big, standing on y = 0. */
function toyShape(kind) {
  return cached(`toy${kind}`, () => {
    switch (kind) {
      case 'cube': return new RoundedBoxGeometry(1, 1, 1, 3, 0.09).translate(0, 0.5, 0);
      case 'ball': return new THREE.SphereGeometry(0.5, 28, 20).translate(0, 0.5, 0);
      case 'drum': return turned([[0, 0], [0.46, 0, 0.08], [0.46, 1, 0.08], [0, 1]], 32);
      case 'cone': return turned([[0, 0], [0.5, 0, 0.06], [0.035, 1.02, 0.04], [0, 1.02]], 32);
      case 'ring': return new THREE.TorusGeometry(0.35, 0.17, 14, 32).rotateX(Math.PI / 2).translate(0, 0.17, 0);
      default: return extrude(new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(-0.5, 1)]), 0.95, 0.045);
    }
  });
}
const KINDS = ['cube', 'ball', 'drum', 'wedge', 'cone', 'ring'];
const HEIGHT = { cube: 1, ball: 1, drum: 1, wedge: 1, cone: 1.02, ring: 0.34 };

// ---------- renderer and lights ----------

let envTexture = null;
const litScenes = new Set();

/** Soft-box studio for reflections: dim teal room, bright panels overhead and at the sides. */
function makeEnvironment(renderer) {
  const s = new THREE.Scene(), geo = new THREE.SphereGeometry(20, 24, 16), p = geo.attributes.position, col = [];
  const top = new THREE.Color(0xf0f1ec), mid = new THREE.Color(0xb4c6c4), low = new THREE.Color(0x4c7a79);
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) / 20;
    COL.copy(mid).lerp(h > 0 ? top : low, smooth(Math.abs(h) * 1.6));
    col.push(COL.r, COL.g, COL.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const sky = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  s.add(new THREE.Mesh(geo, sky));
  const plane = new THREE.PlaneGeometry(1, 1), mats = [sky];
  for (const [x, y, z, w, h, power] of [[-5, 13, 6, 7, 4, 13], [7, 12, 3, 4, 4, 9], [-15, 5, 7, 2.6, 12, 15], [15, 5, 6, 2.2, 12, 12], [0, 7, 17, 12, 3, 2.5]]) {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    mat.color.setRGB(power, power * 0.98, power * 0.94);
    const m = new THREE.Mesh(plane, mat);
    m.position.set(x, y, z); m.scale.set(w, h, 1); m.lookAt(0, 0, 0);
    s.add(m); mats.push(mat);
  }
  const pmrem = new THREE.PMREMGenerator(renderer), tex = pmrem.fromScene(s, 0.015).texture;
  pmrem.dispose(); geo.dispose(); plane.dispose(); mats.forEach((m) => m.dispose());
  return tex;
}

/** Tone mapping, colour space, shadows and the reflection map. Call before or after setupLights. */
export function setupRenderer(renderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps the plastic colours saturated
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  envTexture = makeEnvironment(renderer);
  for (const s of litScenes) s.environment = envTexture;
  return envTexture;
}

/**
 * Key light with one 2048 soft shadow map, and a hemisphere fill.
 * `cover(min, max)` refits the shadow map around a world box (arrays of three).
 */
export function setupLights(scene) {
  const key = new THREE.DirectionalLight(0xfff4e4, 2.1), hemi = new THREE.HemisphereLight(0xfffdf6, 0x6fa09c, 0.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 4;
  key.shadow.normalBias = 0.035;
  key.shadow.bias = -0.0004;
  const toLight = new THREE.Vector3(-6, 15, 10.5).normalize(), view = new THREE.Matrix4(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  function cover(min, max) {
    key.target.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    key.position.copy(key.target.position).addScaledVector(toLight, 40);
    key.updateMatrixWorld(); key.target.updateMatrixWorld();
    view.lookAt(key.position, key.target.position, up).setPosition(key.position).invert();
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]).applyMatrix4(view);
      v.toArray().forEach((c, k) => { lo[k] = Math.min(lo[k], c); hi[k] = Math.max(hi[k], c); });
    }
    const c = key.shadow.camera;
    c.left = lo[0]; c.right = hi[0]; c.bottom = lo[1]; c.top = hi[1];
    c.near = Math.max(0.5, -hi[2] - 6); c.far = -lo[2] + 1;
    c.updateProjectionMatrix();
  }
  cover([-14, -2, -10], [14, 12, 6]);
  scene.add(key, key.target, hemi);
  scene.background = new THREE.Color(C.wallDark);
  scene.environment = envTexture;
  scene.environmentIntensity = 0.52;
  litScenes.add(scene);
  return { key, hemi, cover };
}

// ---------- room ----------

const TILE = 1.6;

/** Wall curving into a checkered floor. Floor top is y = 0; the wall face is at z = wallZ. */
export function createRoom({ width = 60, wallZ = -9 } = {}) {
  const object = new THREE.Group(), R = 1.7, HIGH = 26, parts = [];

  // Wall with its cove, as one strip with exact normals and a painted-in light falloff.
  const prof = [];
  for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI / 2; prof.push([R - R * Math.cos(a), wallZ + R - R * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  for (const y of [2.6, 4, 6, 9, 12, 16, 20, HIGH]) prof.push([y, wallZ, 0, 1]);
  const xs = Array.from({ length: 25 }, (_, i) => (i / 24 - 0.5) * width), pos = [], nor = [], col = [], idx = [];
  const base = new THREE.Color(C.wall), dark = new THREE.Color(C.wallDark), c = new THREE.Color();
  for (const [y, z, ny, nz] of prof) for (const x of xs) {
    pos.push(x, y, z); nor.push(0, ny, nz);
    c.copy(base).lerp(dark, y < 2.6 ? 0.75 * (1 - smooth((y - 0.4) / 2.2)) : 0.55 * smooth((y - 8) / 14));
    c.multiplyScalar(1 - 0.42 * smooth((Math.abs(x) - 2) / 16));
    col.push(c.r, c.g, c.b);
  }
  const w = xs.length;
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < w - 1; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wall.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  wall.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  wall.setIndex(idx);
  object.add(mesh(wall, cached('wall', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 })), false));
  parts.push(part(new THREE.CapsuleGeometry(0.1, width, 4, 10), C.stripe, { at: [0, 2.05, wallZ + 0.05], rot: [0, 0, Math.PI / 2] }));

  // Windows: a frame of rounded bars, four pale panes.
  const W = 3.7, H = 3.4, Y = 5.9, panes = [];
  const across = box(W, 0.2, 0.26, 0.05, 1), up = box(0.2, H, 0.26, 0.05, 1), thinA = box(W - 0.2, 0.11, 0.18, 0.04, 1), thinU = box(0.11, H - 0.2, 0.18, 0.04, 1);
  for (let k = 0; 5.4 + k * 5.4 + W / 2 < width / 2; k++) for (const s of [-1, 1]) {
    const x = s * (5.4 + k * 5.4), z = wallZ + 0.08;
    for (const e of [-1, 1]) parts.push(part(across, C.frame, { at: [x, Y + e * (H / 2 - 0.1), z] }), part(up, C.frame, { at: [x + e * (W / 2 - 0.1), Y, z] }));
    parts.push(part(thinA, C.frame, { at: [x, Y, z] }), part(thinU, C.frame, { at: [x, Y, z] }));
    panes.push(new THREE.PlaneGeometry(W - 0.2, H - 0.2).translate(x, Y, wallZ + 0.04));
  }
  object.add(mesh(mergeGeometries(parts), toy, false));
  object.add(mesh(mergeGeometries(panes), cached('pane', () => new THREE.MeshBasicMaterial({ color: C.window, toneMapped: false })), false, false));

  // Floor: glossy tiles, each with its own soft sheen.
  const floorTex = canvasTexture(1024, 1024, (g, size) => {
    const n = 8, s = size / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = ((i * 7 + j * 13 + i * j * 3) % 8) / 8 * TAU, dx = Math.cos(a) * s * 0.6, dy = Math.sin(a) * s * 0.6, x = i * s, y = j * s;
      const gr = g.createLinearGradient(x + s / 2 - dx, y + s / 2 - dy, x + s / 2 + dx, y + s / 2 + dy);
      const [lo, hi] = (i + j) % 2 ? ['#4a9390', '#76b8b2'] : ['#246c6e', '#418d8b'];
      gr.addColorStop(0, lo); gr.addColorStop(1, hi);
      g.fillStyle = gr; g.fillRect(x, y, s, s);
      g.strokeStyle = 'rgba(12,70,74,.28)'; g.lineWidth = 2; g.strokeRect(x, y, s, s);
    }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  const front = 36, depth = front - (wallZ + R);
  floorTex.repeat.set(width / (TILE * 8), depth / (TILE * 8));
  const floor = mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(0, 0, front - depth / 2),
    new THREE.MeshStandardMaterial({ map: floorTex, color: 0xe4eeee, roughness: 0.3 }), false);
  object.add(floor);
  return { object, wallZ, update() {} };
}

// ---------- the hopper machine ----------

function drawFace(g, w, h, face = 'idle', blink = 0, look = 0) {
  g.fillStyle = '#0d2f36'; g.fillRect(0, 0, w, h);
  const cream = '#fff6dc', coral = '#ff8a6b', ex = w * 0.24, ey = h * 0.38;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const x = w / 2 + s * ex + look * w * 0.05;
    let ew = w * 0.2, eh = h * 0.32, y = ey;
    if (face === 'shock') { ew *= 1.2; eh *= 1.35; }
    if (face === 'think') { y -= h * 0.05; if (s < 0) eh *= 0.55; }
    if (face === 'happy' && blink < 0.5) {
      g.strokeStyle = cream; g.lineWidth = h * 0.095; g.beginPath(); g.arc(x, y + h * 0.1, ew * 0.55, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
      continue;
    }
    eh = Math.max(h * 0.05, eh * (1 - blink));
    g.fillStyle = cream; g.beginPath(); g.roundRect(x - ew / 2, y - eh / 2, ew, eh, Math.min(w * 0.03, eh / 2)); g.fill();
    if (face === 'shock') { g.fillStyle = '#0d2f36'; g.beginPath(); g.arc(x, y, w * 0.035, 0, TAU); g.fill(); }
  }
  g.strokeStyle = g.fillStyle = coral; g.lineWidth = h * 0.075;
  const mx = w / 2, my = h * 0.77;
  g.beginPath();
  if (face === 'happy') { g.arc(mx, my - h * 0.16, w * 0.17, Math.PI * 0.12, Math.PI * 0.88); g.closePath(); g.fill(); }
  else if (face === 'shock') { g.ellipse(mx, my + h * 0.03, w * 0.075, h * 0.13, 0, 0, TAU); g.fill(); }
  else if (face === 'think') { g.moveTo(mx - w * 0.1, my + h * 0.02); g.quadraticCurveTo(mx, my - h * 0.09, mx + w * 0.12, my - h * 0.03); g.stroke(); }
  else { g.moveTo(mx - w * 0.17, my); g.lineTo(mx + w * 0.17, my); g.stroke(); }
}

function gearGeometry() {
  return cached('gear', () => {
    const n = 12, s = new THREE.Shape();
    for (let i = 0; i < n; i++) for (const [f, r] of [[-0.3, 0.45], [-0.2, 0.58], [0.2, 0.58], [0.3, 0.45]]) {
      const a = (i + f) / n * TAU;
      s[i || f > -0.3 ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    s.closePath();
    return mergeGeometries([
      part(extrude(s, 0.24, 0.02, 1, 1), 0xf0b020, { metal: 0.45 }),
      part(disc(0.3, 0.32, 0.03, 24), 0xf6bd2c, { rot: [Math.PI / 2, 0, 0], at: [0, 0, -0.16], metal: 0.3 }),
      part(disc(0.16, 0.44, 0.03, 16), C.navy, { rot: [Math.PI / 2, 0, 0], at: [0, 0, -0.22] }),
    ]);
  });
}

/** The hopper machine, about 6 tall with its load. Stands on y = 0, faces +z; its pipes reach back 4.6. */
export function createMachine() {
  const object = new THREE.Group(), body = new THREE.Group();
  object.add(body);

  const foot = mesh(cached('machineFoot', () => mergeGeometries([part(disc(2.15, 0.42, 0.1, 48), C.navy), part(disc(1.85, 0.62, 0.1, 48), C.navy)])));
  object.add(foot);

  const shell = mesh(cached('machine', () => {
    const p = [
      part(turned([[0, 0.6], [1.62, 0.6, 0.18], [1.62, 3.5, 0.1], [0, 3.5]], 48), C.orange),
      part(turned([[0, 3.42], [1.82, 3.42, 0.14], [1.82, 3.8, 0.14], [0, 3.8]], 48), C.white),
      part(turned([[0.95, 3.78], [1.12, 3.78, 0.05], [2.02, 5.3], [1.92, 5.3], [0.95, 4.1], [0, 4.1]], 48), 0xdfe4ea, { metal: 0.35 }),
      part(new THREE.TorusGeometry(2.02, 0.13, 12, 48), C.stripe, { rot: [Math.PI / 2, 0, 0], at: [0, 5.3, 0] }),
      part(box(2.1, 1.5, 0.4, 0.14, 3), C.white, { at: [0, 2.0, 1.52] }),
      part(box(1.82, 1.22, 0.1, 0.05), C.screen, { at: [0, 2.0, 1.7] }),
    ];
    for (const s of [-1, 1]) {
      p.push(part(pipe([[s * 1.4, 3.0, 0], [s * 3.6, 3.0, 0], [s * 3.6, 4.55, 0], [s * 3.6, 4.55, -4.6]], 0.21, 0.3), C.stripe));
      p.push(part(disc(0.3, 0.14, 0.04, 20), C.stripe, { at: [s * 1.95, 3.0, 0], rot: [0, 0, -s * Math.PI / 2] }));
      p.push(part(pipe([[s * 1.4, 1.65, -0.3], [s * 3.1, 1.65, -0.3], [s * 3.1, 0, -0.3]], 0.13, 0.25), 0xc3ced3, { metal: 0.9 }));
    }
    return mergeGeometries(p);
  }));
  body.add(shell);

  const heap = mesh(cached('heap', () => mergeGeometries([
    ['drum', C.purple, [-1.15, -0.1, 0.05], [0.2, 0.3, 0.35], 1.0], ['cube', 0xe8402f, [-0.62, -0.12, 0.7], [0.25, 0.5, -0.25], 0.92],
    ['cube', 0x22a659, [0.02, -0.2, 0.95], [0.3, -0.45, 0.12], 0.86], ['ball', 0x1f63e6, [0.62, -0.02, 0.62], [0, 0, 0], 0.98],
    ['ball', C.pink, [1.18, -0.12, 0.1], [0, 0, 0], 0.88], ['ball', 0xffc021, [0.12, 0.28, 0], [0, 0, 0], 0.98],
    ['cone', C.orange, [0.5, 0, -0.95], [-0.5, 0, -0.3], 1], ['drum', 0x22a659, [-0.6, -0.1, -0.9], [-0.5, 0, 0.4], 0.9],
  ].map(([k, hex, at, rot, scale]) => part(toyShape(k), hex, { at, rot, scale })))));
  body.add(heap);

  const gears = [-1, 1].map((s) => { const g = mesh(gearGeometry()); g.position.set(s * 1.86, 2.95, 0.72); body.add(g); return g; });
  gears[1].rotation.z = 0.2;

  const faceTex = canvasTexture(384, 256, drawFace);
  const screen = mesh(new THREE.PlaneGeometry(1.74, 1.16), screenMaterial(faceTex), false, false);
  screen.position.set(0, 2.0, 1.753);
  body.add(screen);

  let face = 'idle', shake = 0, shakeFor = 1, spin = 0, nextBlink = 2.2, blinkT = -1, look = 0, nextLook = 3.5, drawn = '';
  function redraw() {
    const b = blinkT < 0 ? 0 : blinkT < 0.05 || blinkT > 0.13 ? 0.6 : 1, key = `${face}${b}${look}`;
    if (key !== drawn) { drawn = key; faceTex.redraw(face, b, look); }
  }
  redraw();
  return {
    object,
    setFace(f) { face = f; look = f === 'think' ? 1 : 0; blinkT = -1; nextLook = 2.5; redraw(); },
    rumble(seconds = 1) { shake = shakeFor = Math.max(shake, seconds); },
    update(dt, t) {
      if (blinkT >= 0) { blinkT += dt; if (blinkT > 0.18) blinkT = -1; }
      else if ((nextBlink -= dt) < 0) { blinkT = 0; nextBlink = 1.8 + Math.random() * 3; }
      if ((nextLook -= dt) < 0) { nextLook = 1.2 + Math.random() * 2.5; look = face === 'think' ? (look > 0 ? -1 : 1) : face === 'idle' ? Math.round(Math.random() * 2 - 1) : 0; }
      redraw();
      shake = Math.max(0, shake - dt);
      const k = shake > 0 ? Math.min(1, shake * 3, 0.35 + shake / shakeFor) : 0, breathe = Math.sin(t * 2.1) * 0.006;
      body.position.set(Math.sin(t * 61) * 0.045 * k, 0, 0);
      body.rotation.z = Math.sin(t * 47) * 0.014 * k;
      const sq = breathe + Math.sin(t * 33) * 0.022 * k;
      body.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6);
      heap.position.y = 5.16 + Math.abs(Math.sin(t * 19)) * 0.2 * k;
      heap.rotation.y = Math.sin(t * 13) * 0.08 * k;
      spin += dt * (0.7 + 6 * k);
      gears[0].rotation.z = spin; gears[1].rotation.z = 0.2 - spin;
    },
  };
}

// ---------- conveyor ----------

/** Belt along x, centred, standing on y = 0. Belt surface is at `top`. `speed` can be changed. */
export function createConveyor(width = 20) {
  const object = new THREE.Group(), TOP = 0.9, D = 1.7, GAP = 1.75;
  object.add(mesh(cached(`conveyor${width}`, () => {
    const p = [part(box(width, 0.62, D + 0.3, 0.08), C.stripe, { at: [0, TOP - 0.36, 0] })];
    for (const s of [-1, 1]) p.push(part(box(width, 0.2, 0.2, 0.07), C.stripe, { at: [0, TOP + 0.02, s * (D / 2 + 0.08)] }));
    const bolt = disc(0.12, 0.1, 0.03, 14), leg = box(0.3, TOP - 0.5, 0.3, 0.05);
    const n = Math.max(2, Math.round(width / 1.5));
    for (let i = 0; i < n; i++) p.push(part(bolt, C.navy, { at: [(i + 0.5) / n * width - width / 2, TOP - 0.36, D / 2 + 0.13], rot: [Math.PI / 2, 0, 0] }));
    const legs = Math.max(2, Math.round(width / 5));
    for (let i = 0; i < legs; i++) for (const s of [-1, 1]) p.push(part(leg, C.navy, { at: [(i + 0.5) / legs * width - width / 2, (TOP - 0.5) / 2, s * 0.7] }));
    return mergeGeometries(p);
  })));

  const beltTex = canvasTexture(128, 16, (g, w, h) => { g.fillStyle = '#1b1a33'; g.fillRect(0, 0, w, h); g.fillStyle = '#28284a'; g.fillRect(0, 0, 6, h); });
  beltTex.wrapS = THREE.RepeatWrapping; beltTex.repeat.x = width / 0.8;
  const belt = mesh(new THREE.PlaneGeometry(width, D).rotateX(-Math.PI / 2).translate(0, TOP, 0), new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.5 }), false);
  object.add(belt);

  const count = Math.max(KINDS.length, Math.round(width / GAP)), gap = width / count, riders = [];
  const order = ['cube', 'ball', 'drum', 'wedge', 'cone', 'ring'], pools = {};
  for (const k of KINDS) {
    const n = order.reduce((a, o, i) => a + (o === k ? Math.ceil((count - i) / 6) : 0), 0);
    const im = pools[k] = new THREE.InstancedMesh(toyShape(k), plain(0xffffff), n);
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    object.add(im);
  }
  const used = {};
  for (let i = 0; i < count; i++) {
    const kind = order[i % 6], slot = used[kind] = (used[kind] ?? -1) + 1;
    pools[kind].setColorAt(slot, COL.set(MIX[(i + Math.floor(i / 8) * 3) % MIX.length]));
    riders.push({ im: pools[kind], slot, i, turn: kind === 'wedge' ? 0.35 : (i * 2.4) % 1.4 - 0.7 });
  }
  const api = {
    object, top: TOP, speed: 0.8, travelled: 0,
    update(dt) {
      api.travelled += dt * api.speed;
      beltTex.offset.x = -(api.travelled / 0.8) % 1;
      for (const r of riders) {
        const u = (((r.i + 0.5) * gap + api.travelled) % width + width) % width, edge = smooth(Math.min(u, width - u) / 0.7);
        M.compose(P.set(u - width / 2, TOP, 0), Q.setFromEuler(E.set(0, r.turn, 0)), S.setScalar(Math.max(0.001, edge * 0.98)));
        r.im.setMatrixAt(r.slot, M);
      }
      for (const k of KINDS) pools[k].instanceMatrix.needsUpdate = true;
    },
  };
  api.update(0);
  return api;
}

// ---------- bench, podium, plinth ----------

/** Workbench. The cream top's upper surface is y = 0 at the origin; legs end at y = -1.2. */
export function createBench(hex, width = 4, depth = 2) {
  const object = mesh(cached(`bench${hex}/${width}/${depth}`, () => {
    const p = [part(box(width, 0.24, depth, 0.09, 3), C.cream, { at: [0, -0.12, 0] }), part(box(width - 0.16, 0.42, depth - 0.16, 0.04), hex, { at: [0, -0.43, 0] })];
    const leg = box(0.26, 0.7, 0.26, 0.05);
    for (const x of [-1, 1]) for (const z of [-1, 1]) p.push(part(leg, C.navy, { at: [x * (width / 2 - 0.32), -0.85, z * (depth / 2 - 0.3)] }));
    return mergeGeometries(p);
  }));
  return { object, update() {} };
}

/** Round podium with a white top at y = height (also returned as `top`). */
export function createPodium(hex = C.stripe, height = 0.7) {
  const object = mesh(cached(`podium${hex}/${height}`, () => mergeGeometries([
    part(turned([[0, 0], [1.55, 0, 0.1], [1.55, height - 0.03, Math.min(0.2, height / 3)], [0, height - 0.03]], 48), hex),
    part(disc(1.27, 0.09, 0.03, 48), C.white, { at: [0, height - 0.09, 0] }),
  ])));
  return { object, top: height, update() {} };
}

/** Long navy stage with a yellow band for a row of presses. Its deck is at y = `top`. */
export function createPlinth(width = 15, depth = 2.6) {
  const object = mesh(cached(`plinth${width}/${depth}`, () => mergeGeometries([
    part(box(width - 0.15, 0.6, depth - 0.15, 0.06), C.navy, { at: [0, 0.3, 0] }),
    part(box(width, 0.24, depth, 0.05), C.stripe, { at: [0, 0.42, 0] }),
    part(box(width - 0.04, 0.14, depth - 0.04, 0.05), C.navy, { at: [0, 0.6, 0] }),
  ])));
  return { object, top: 0.67, update() {} };
}

// ---------- mould press ----------

const DARK = 0x3d4a58;

function pressScreen(state) {
  return cached(`pressScreen${state}`, () => {
    const css = state === 'ready' ? '#86f7a4' : '#ff6b6b', text = state.toUpperCase();
    const tex = canvasTexture(512, 144, (g, w, h) => {
      g.shadowBlur = 0; g.fillStyle = '#0d2f36'; g.fillRect(0, 0, w, h);
      g.font = '104px "Lilita One", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = css; g.shadowBlur = 16; g.fillStyle = css; g.fillText(text, w / 2, h / 2 + 5);
    });
    document.fonts?.load('104px "Lilita One"', text).then(() => tex.redraw(), () => {});
    return screenMaterial(tex);
  });
}

function pressBody(broken) {
  return cached(`pressBody${broken}`, () => {
    const p = [part(box(2.04, 0.6, 1.7, 0.1, 3), broken ? DARK : C.orange, { at: [0, 0.3, 0] })], col = disc(0.085, 2.5, 0.01, 14);
    for (const x of [-0.84, 0.84]) for (const z of [-0.42, 0.42]) p.push(part(col, broken ? 0x7e8b95 : 0xdde6ea, { at: [x, 0.5, z], metal: 0.8 }));
    return mergeGeometries(p);
  });
}
function pressHead(broken) {
  return cached(`pressHead${broken}`, () => mergeGeometries([
    part(box(2.2, 0.76, 1.35, 0.12, 3), broken ? DARK : C.orange),
    part(box(1.46, 0.46, 0.1, 0.05), C.dark, { at: [0, 0, 0.66] }),
    part(disc(0.19, 0.6, 0.03, 18), broken ? 0x7e8b95 : 0xdde6ea, { at: [0, -0.8, 0], metal: 0.8 }),
  ]));
}
const pressPlunger = () => cached('plunger', () => mergeGeometries([
  part(disc(0.13, 1.25, 0.02, 16), 0xc3ced3, { metal: 0.9 }), part(box(1.3, 0.16, 0.95, 0.05), C.dark),
]));

/** What each mould falls apart into, centred on the origin and one unit big. */
function chunkGeometry(mould) {
  return cached(`chunk${mould}`, () => {
    if (mould === 'ring') {
      const half = [part(new THREE.TorusGeometry(0.5, 0.22, 12, 14, Math.PI * 0.95), 0xffffff)];
      for (const [x, y, rz] of [[0.5, 0, 0], [0.5 * Math.cos(Math.PI * 0.95), 0.5 * Math.sin(Math.PI * 0.95), Math.PI * 0.95]])
        half.push(part(new THREE.SphereGeometry(0.22, 12, 8), 0xffffff, { at: [x, y, 0], rot: [0, 0, rz] }));
      return mergeGeometries(half).rotateX(Math.PI / 2);
    }
    if (mould === 'ball') return turned([[0, -0.25], [0.5, -0.25, 0.03], [0.46, 0.0, 0.2], [0.26, 0.22, 0.2], [0, 0.25]], 20);
    if (mould === 'drum') return turned([[0, -0.28], [0.5, -0.28, 0.06], [0.5, 0.28, 0.06], [0, 0.28]], 20);
    return toyShape(mould).clone().translate(0, -0.5, 0);
  });
}
// Where the pieces come to rest on the plate: x, y, z, size, and a tilt.
const REST = [
  [-0.48, 0.24, 0.12, 0.56, 0.5], [0.52, 0.22, -0.05, 0.52, -0.3], [0.02, 0.24, -0.36, 0.55, 0.9], [-0.12, 0.62, -0.05, 0.6, 0.42],
  [0.1, 0.2, 0.48, 0.4, -0.6], [0.4, 0.62, -0.2, 0.42, 1.1], [-0.82, 0.1, 0.55, 0.26, 0.3], [0.78, 0.1, 0.55, 0.24, 0.8],
];
const REST_RING = [[-0.22, 0.17, -0.2, 0.8, 0.04], [0.28, 0.2, 0.22, 0.8, 0.14]];

/**
 * One mould press, 2.2 wide and 3.6 tall, standing on y = 0. `mould` names the sample on its plate, `hex` colours it.
 * breakNow() plays the break; setState('broken') jumps to an already cold, dark wreck. stamp(onHit) presses once.
 */
export function createPress(mould, hex) {
  const object = new THREE.Group(), HEAD_Y = 3.24, PLUNGE_Y = 2.3;
  const body = mesh(pressBody(false)), head = new THREE.Group(), top = mesh(pressHead(false));
  const screen = mesh(cached('pressScreenPlane', () => new THREE.PlaneGeometry(1.36, 0.38)), pressScreen('ready'), false, false);
  const plunger = mesh(pressPlunger()), sample = mesh(toyShape(mould), plain(hex));
  screen.position.z = 0.713;
  head.position.y = HEAD_Y;
  sample.position.y = 0.6;
  head.add(top, screen, plunger);
  object.add(body, head, sample);

  let state = 'ready', breakT = -1, stampT = -1, hit = null, chunks = null, chunkMat = null, puffs = null;
  const sink = mould === 'ball' || mould === 'cone' ? 0.72 : mould === 'drum' ? 0.82 : 1; // squatter pieces pile lower
  const rest = mould === 'ring' ? REST_RING : REST.map(([x, y, z, s, a]) => [x, y * sink, z, s, a]), cool = new THREE.Color(0x2c3540), warm = new THREE.Color(hex);

  function look(broken) {
    body.geometry = pressBody(broken); top.geometry = pressHead(broken);
    screen.material = pressScreen(broken ? 'broken' : 'ready');
    sample.visible = !broken;
    if (chunks) chunks.visible = broken;
  }
  function placeChunks(t) {
    if (!chunks) {
      chunkMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32 });
      chunks = new THREE.InstancedMesh(chunkGeometry(mould), chunkMat, rest.length);
      chunks.castShadow = chunks.receiveShadow = true; chunks.frustumCulled = false;
      object.add(chunks);
    }
    rest.forEach(([x, y, z, s, tilt], i) => {
      const u = clamp01(t / (0.5 + i * 0.05)), hop = 4 * u * (1 - u) * (0.7 + (i % 3) * 0.3), after = clamp01((t - 0.5 - i * 0.05) / 0.22), h = hop + 4 * after * (1 - after) * 0.1;
      M.compose(P.set(x * u, 0.6 + 0.5 + (y - 0.5) * u + h, z * u), Q.setFromEuler(E.set((1 - u) * (5 + i) + (mould === 'ring' ? 0 : tilt * 0.4), i * 1.3 + (1 - u) * 4, tilt)), S.setScalar(s));
      chunks.setMatrixAt(i, M);
    });
    chunks.instanceMatrix.needsUpdate = true;
    chunks.visible = true;
  }
  function smoke(t) {
    const n = 26, LIFE = 2.6;
    if (!puffs) {
      puffs = new THREE.InstancedMesh(cached('puff', () => new THREE.SphereGeometry(0.5, 14, 10)), plain(0xe9eaec, 0.75), n);
      puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      puffs.castShadow = true; puffs.frustumCulled = false;
      object.add(puffs);
    }
    let live = false;
    for (let i = 0; i < n; i++) {
      const start = i < 10 ? i * 0.03 : 0.3 + (i - 10) * 0.16, u = (t - start) / LIFE, on = u > 0 && u < 1;
      live ||= u < 1;
      const a = i * 2.4, r = 0.15 + ((i * 37) % 10) * 0.045, rise = Math.pow(clamp01(u), 0.7), spread = 0.6 + rise * 1.3;
      const s = on ? (0.42 + ((i * 53) % 10) * 0.055) * Math.min(1, u * 7) * (1 + rise * 0.6) * (1 - smooth((u - 0.6) / 0.4)) : 0;
      M.compose(P.set(Math.cos(a) * r * spread - 0.25 + rise * 0.35, HEAD_Y + 0.35 + rise * 2.9, Math.sin(a) * r * spread), Q.identity(), S.setScalar(Math.max(s, 0.0001)));
      puffs.setMatrixAt(i, M);
    }
    puffs.instanceMatrix.needsUpdate = true;
    puffs.visible = live;
  }
  function tilt(k) { head.rotation.z = -0.13 * k; head.position.set(0.02 * k, HEAD_Y - 0.03 * k, 0); body.rotation.z = -0.018 * k; }
  function drop(y) { plunger.position.y = PLUNGE_Y - HEAD_Y - y; }
  drop(0);

  return {
    object,
    get state() { return state; },
    setState(next) {
      if (next === state) return;
      state = next; breakT = stampT = -1; drop(0);
      if (puffs) puffs.visible = false;
      body.position.x = 0;
      if (next === 'broken') { placeChunks(9); chunkMat.color.copy(cool); tilt(0.35); drop(0.1); } else { tilt(0); sample.scale.set(1, 1, 1); }
      look(next === 'broken');
    },
    breakNow() {
      if (state === 'broken') return;
      state = 'broken'; breakT = 0; stampT = -1;
      placeChunks(0); chunkMat.color.copy(warm); look(true);
    },
    stamp(onHit = null) { if (state === 'ready') { stampT = 0; hit = onHit; } },
    update(dt, t) {
      if (stampT >= 0) {
        stampT += dt;
        const reach = PLUNGE_Y - 0.08 - 0.6 - HEIGHT[mould] * 0.82, T = stampT;
        const y = T < 0.16 ? -0.08 * smooth(T / 0.16) : T < 0.3 ? -0.08 + (reach + 0.08) * ((T - 0.16) / 0.14) ** 2 : T < 0.48 ? reach : reach * (1 - smooth((T - 0.48) / 0.45));
        drop(y);
        if (T >= 0.3 && hit) { const f = hit; hit = null; f(); }
        const wob = T < 0.3 ? 0 : T < 0.48 ? 0.18 : 0.18 * Math.exp(-(T - 0.48) * 7) * Math.cos((T - 0.48) * 22);
        const sq = T >= 0.3 && T < 0.48 ? 0.18 * smooth((T - 0.3) / 0.04) : wob;
        sample.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
        head.position.y = HEAD_Y + (T > 0.3 && T < 0.6 ? Math.sin((T - 0.3) * 50) * 0.025 * (0.6 - T) / 0.3 : 0);
        if (T > 1.3) { stampT = -1; drop(0); sample.scale.set(1, 1, 1); head.position.y = HEAD_Y; if (hit) hit = null; }
      }
      if (breakT >= 0) {
        breakT += dt;
        const T = breakT;
        placeChunks(T); smoke(T);
        tilt(1 - Math.exp(-T * 6) * Math.cos(T * 15));
        body.position.x = head.position.x = T < 0.5 ? Math.sin(T * 80) * 0.05 * (1 - T * 2) : 0;
        drop(0.1 * smooth(T * 4));
        if (T > 7.2) breakT = -1;
      }
    },
  };
}

// ---------- wall sign ----------

// Outlines of the letters we need, taken from Lilita One (SIL Open Font License): [advance, path], 1000 per em.
const GLYPH = {
  T: [502, 'M351 16Q351 -4 252 -4Q153 -4 153 16L153 518L33 518Q16 518 9 564Q6 586 6 609Q6 632 9 654Q16 700 33 700L468 700Q485 700 492 654Q495 632 495 609Q495 586 492 564Q485 518 468 518L351 518L351 16Z'],
  H: [644, 'M594 17Q594 0 493 0Q392 0 392 17L392 247L252 247L252 17Q252 0 151 0Q50 0 50 17L50 680Q50 701 151 701Q252 701 252 680L252 445L392 445L392 678Q392 692 442 698Q468 700 493 700L544 698Q594 692 594 678L594 17Z'],
  E: [493, 'M375 422Q394 422 394 352Q394 331 390 303Q385 274 373 274L246 274L246 174L430 174Q447 174 453 130Q456 111 456 90Q456 68 450 34Q444 0 430 0L88 0Q50 0 50 31L50 674Q50 700 73 700L431 700Q452 700 452 612Q452 523 431 523L246 523L246 422L375 422Z'],
  S: [531, 'M76 244Q95 229 142 203Q188 177 231 177Q273 177 273 210Q273 225 261 237Q249 248 217 263Q185 278 169 287Q153 295 127 315Q100 334 86 355Q46 412 46 500Q46 588 112 649Q177 709 283 709Q355 709 416 694Q477 678 479 653Q479 650 479 647Q479 612 457 559Q435 505 426 499Q362 532 312 532Q261 532 261 496Q261 474 298 457Q306 453 321 446Q336 439 356 430Q375 420 398 406Q420 391 446 367Q499 317 499 235Q499 128 440 60Q381 -8 258 -10Q198 -10 150 0Q101 10 65 39Q29 68 29 109Q29 150 44 191Q59 231 76 244Z'],
  A: [655, 'M520 -2Q433 -2 426 26L393 155L234 155L205 31Q199 0 109 0Q61 0 38 6Q15 11 15 14L192 691Q192 699 329 699Q466 699 466 691L639 13Q639 6 593 2Q547 -2 520 -2ZM259 282L364 282L319 489L313 489L259 282Z'],
  P: [570, 'M137 -2Q46 -2 46 18L46 666Q46 700 77 700L253 700Q401 700 467 639Q532 578 532 462Q532 366 470 286Q439 246 379 222Q319 198 239 198L239 19Q239 7 202 3Q164 -2 137 -2ZM239 526L239 368L252 368Q287 368 311 390Q335 412 335 452Q335 492 319 509Q302 526 260 526L239 526Z'],
  F: [472, 'M424 700Q441 700 441 612Q441 523 424 523L241 523L241 409L363 409Q380 409 380 332Q380 254 364 254L241 254L241 13Q241 -1 204 -5Q166 -10 141 -10L94 -8Q45 -2 45 12L45 674Q45 690 52 695Q58 700 71 700L424 700Z'],
  C: [561, 'M449 495Q444 495 438 501Q431 506 408 513Q384 519 367 519Q309 519 274 478Q238 437 238 353Q238 268 275 227Q311 186 367 186Q390 186 419 193Q447 199 459 211Q461 213 467 213Q473 213 490 191Q506 168 520 132Q534 95 534 75Q534 36 474 13Q414 -10 332 -10Q200 -10 115 83Q30 176 30 346Q30 515 118 612Q205 709 336 709Q409 709 465 689Q520 668 520 633Q520 598 494 547Q467 495 449 495Z'],
  O: [696, 'M348 -10Q207 -10 119 82Q30 174 30 351Q30 527 120 618Q209 709 351 709Q492 709 579 620Q666 530 666 349Q666 167 577 79Q488 -10 348 -10ZM348 517Q300 517 268 473Q235 429 235 350Q235 270 266 228Q297 185 348 185Q398 185 430 228Q461 271 461 351Q461 431 429 474Q396 517 348 517Z'],
  R: [590, 'M241 14Q241 -2 146 -2Q50 -2 50 13L50 665Q50 700 87 700L278 700Q541 700 541 495Q541 433 517 383Q493 332 449 302L575 92Q567 68 523 37Q463 -6 424 -6Q385 -6 366 22L272 241L241 241L241 14ZM241 523L241 373L246 373Q341 373 341 452Q341 488 323 506Q304 523 262 523L241 523Z'],
  Y: [615, 'M398 667Q411 702 526 702Q555 702 595 698Q634 694 631 688L423 270L423 26Q423 9 368 2Q340 -2 313 -2Q286 -2 259 1Q204 8 204 26L204 264L-11 686Q-15 692 30 698Q75 703 106 703Q229 703 241 667L314 463L398 667Z'],
};
function letterShape(path) {
  const loops = path.split('Z').filter(Boolean).map((loop, i) => {
    const s = i ? new THREE.Path() : new THREE.Shape();
    for (const [, op, args] of loop.matchAll(/([MLQ])([^MLQ]*)/g)) {
      const n = args.trim().split(/\s+/).map(Number);
      if (op === 'M') s.moveTo(...n); else if (op === 'L') s.lineTo(...n); else s.quadraticCurveTo(...n);
    }
    return s;
  });
  loops[0].holes = loops.slice(1);
  return loops[0];
}

/** "THE SHAPE FACTORY" in raised white letters, centred on the origin, about 13.5 wide. Put it 0.1 in front of the wall. */
export function createTitleSign(capHeight = 1.15) {
  const object = new THREE.Group();
  const geo = cached(`sign${capHeight}`, () => {
    const parts = [], k = capHeight / 700, space = 210, track = 24;
    let x = 0;
    for (const ch of 'THE SHAPE FACTORY') {
      if (ch === ' ') { x += space; continue; }
      const [adv, path] = GLYPH[ch];
      const g = new THREE.ExtrudeGeometry(letterShape(path), { depth: 160, curveSegments: 3, bevelEnabled: true, bevelSize: 10, bevelThickness: 14, bevelOffset: -10, bevelSegments: 2 });
      parts.push(part(toCreasedNormals(g.translate(x, -350, 0).scale(k, k, k), 0.6), C.white));
      x += adv + track;
    }
    return mergeGeometries(parts).translate(-(x - track) * k / 2, 0, 0.07);
  });
  object.add(mesh(geo));
  const glow = cached('signGlow', () => new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: canvasTexture(128, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gr.addColorStop(0, '#174a48'); gr.addColorStop(0.5, '#0a2322'); gr.addColorStop(1, '#000');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }),
  }));
  const halo = mesh(new THREE.PlaneGeometry(capHeight * 11, capHeight * 4.6), glow, false, false);
  object.add(halo);
  return { object, update() {} };
}
