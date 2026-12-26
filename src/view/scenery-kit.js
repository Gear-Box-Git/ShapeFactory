// The toy box the scenery is made from. Parts are poured into one merged, vertex-coloured mesh
// per finish, so a whole cliff or truck costs one or two draw calls, and finished models are
// cached by name so every lane shares the same buffers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const DEPTH = 2.6;

const FINISH = {
  gloss: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0 }),
  matte: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }),
  metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.88 }),
  glow: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  veil: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
  air: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.6, depthWrite: false }),
  xray: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.3, depthWrite: false, depthTest: false }),
  water: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, transparent: true, opacity: 0.44, depthWrite: false }),
};
const mats = {};
export const material = (f) => (mats[f] ??= Object.assign(FINISH[f](), { name: `scenery-${f}` }));
const SOLID = new Set(['gloss', 'matte', 'metal']);
export function dress(mesh, f) {
  mesh.castShadow = SOLID.has(f); mesh.receiveShadow = SOLID.has(f);
  if (f === 'xray') mesh.renderOrder = 20;
  if (f === 'veil') mesh.renderOrder = 3;
  if (f === 'water') mesh.renderOrder = 2;
  return mesh;
}

// ---- shared base shapes --------------------------------------------------
const geos = new Map();
const shared = (key, make) => { let g = geos.get(key); if (!g) geos.set(key, g = make()); return g; };
const ballGeo = (n) => shared(`ball${n}`, () => new THREE.SphereGeometry(1, n, Math.round(n * 0.7)));
const roundCyl = (r0, r1, h, b, n) => shared(`cyl${[r0, r1, h, b, n]}`, () => {
  // from the middle of the base, round the bottom edge, up the side, round the top edge
  const P = [new THREE.Vector2(0, -h / 2), new THREE.Vector2(Math.max(0.001, r0 - b * 1.15), -h / 2)];
  for (let i = 0; i <= 4; i++) { const a = -Math.PI / 2 + (i / 4) * Math.PI / 2; P.push(new THREE.Vector2(r0 - b + Math.cos(a) * b, -h / 2 + b + Math.sin(a) * b)); }
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * Math.PI / 2; P.push(new THREE.Vector2(Math.max(0.001, r1 - b + Math.cos(a) * b), h / 2 - b + Math.sin(a) * b)); }
  P.push(new THREE.Vector2(Math.max(0.001, r1 - b * 1.15), h / 2), new THREE.Vector2(0, h / 2));
  return new THREE.LatheGeometry(P, n);
});

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(), N3 = new THREE.Matrix3(), V3 = new THREE.Vector3();

/** Collects coloured parts. Positions are part centres; `o` takes rx, ry, rz, sx, sy, sz and f (finish). */
export class Kit {
  constructor() { this.bins = {}; }
  add(geo, hex, x = 0, y = 0, z = 0, o = {}) {
    const f = o.f || 'gloss', bin = (this.bins[f] ??= { p: [], n: [], c: [], i: [] });
    M.compose(P3.set(x, y, z), Q.setFromEuler(E.set(o.rx || 0, o.ry || 0, o.rz || 0)), S3.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
    N3.getNormalMatrix(M);
    const pos = geo.attributes.position, nor = geo.attributes.normal, base = bin.p.length / 3, col = new THREE.Color(hex);
    for (let i = 0; i < pos.count; i++) {
      V3.fromBufferAttribute(pos, i).applyMatrix4(M); bin.p.push(V3.x, V3.y, V3.z);
      V3.fromBufferAttribute(nor, i).applyMatrix3(N3).normalize(); bin.n.push(V3.x, V3.y, V3.z);
      bin.c.push(col.r, col.g, col.b);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) bin.i.push(base + geo.index.getX(i));
    else for (let i = 0; i < pos.count; i++) bin.i.push(base + i);
    return this;
  }
  box(w, h, d, r, hex, x, y, z, o) {
    r = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
    return this.add(r > 0 ? shared(`box${[w, h, d, r]}`, () => new RoundedBoxGeometry(w, h, d, 3, r)) : shared(`cube${[w, h, d]}`, () => new THREE.BoxGeometry(w, h, d)), hex, x, y, z, o);
  }
  /** Rounded box given by its edges in x and y, centred on z. */
  slab(x0, y0, x1, y1, d, r, hex, z = 0, o) { return this.box(x1 - x0, y1 - y0, d, r, hex, (x0 + x1) / 2, (y0 + y1) / 2, z, o); }
  ball(r, hex, x, y, z, o = {}) { return this.add(ballGeo(o.n || 24), hex, x, y, z, { ...o, sx: r * (o.sx ?? 1), sy: r * (o.sy ?? 1), sz: r * (o.sz ?? 1) }); }
  cyl(r0, r1, h, b, hex, x, y, z, o = {}) { return this.add(roundCyl(r0, r1, h, Math.min(b, h / 2, r0 || 9, r1 || 9), o.n || 28), hex, x, y, z, o); }
  torus(R, r, hex, x, y, z, o = {}) { const arc = o.arc ?? Math.PI * 2; return this.add(shared(`tor${[R, r, arc]}`, () => new THREE.TorusGeometry(R, r, 10, Math.max(10, Math.round(36 * arc / 6.28)), arc)), hex, x, y, z, o); }
  lathe(pts, hex, x, y, z, o = {}) { return this.add(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), o.n || 32), hex, x, y, z, o); }
  tube(pts, r, hex, o = {}) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', o.tension ?? 0.5);
    this.add(new THREE.TubeGeometry(c, o.seg || 16, r, 10), hex, 0, 0, 0, o);
    for (const p of [pts[0], pts[pts.length - 1]]) this.ball(r, hex, ...p, { ...o, n: 12 });
    return this;
  }
  /** Extrude an outline (list of points) to depth d, keeping the silhouette exact. */
  extrude(poly, d, bevel, hex, z = 0, o = {}) {
    const s = new THREE.Shape(poly.map((p) => new THREE.Vector2(...p)));
    for (const h of o.holes || []) s.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(...p))));
    const g = new THREE.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 20 });
    g.translate(0, 0, bevel - d / 2);
    return this.add(g, hex, 0, 0, z, o);
  }
  /** A dashed line from p to q in the lane plane. */
  dashes(p, q, z, hex, { w = 0.07, len = 0.22, gap = 0.14, d = w, f = 'glow' } = {}) {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round((L + gap) / (len + gap))), l = (L + gap) / n - gap, a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    for (let i = 0; i < n; i++) { const s = (i * (l + gap) + l / 2) / L; this.add(shared('unit', () => new THREE.BoxGeometry(1, 1, 1)), hex, p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, z, { rz: a, sx: l, sy: w, sz: d, f }); }
    return this;
  }
  /** A googly eye looking along (dx, 0, 1). */
  eye(r, x, y, z, dx = 0, dy = 0) {
    const l = Math.hypot(dx, dy, 1), X = dx / l, Y = dy / l, Z = 1 / l;
    this.ball(r, 0xffffff, x, y, z, { n: 20 });
    this.ball(r * 0.62, 0x17121f, x + X * r * 0.5, y + Y * r * 0.5, z + Z * r * 0.5, { n: 18 });
    this.ball(r * 0.2, 0xffffff, x + X * r * 0.95 - r * 0.2, y + Y * r * 0.95 + r * 0.26, z + Z * r * 0.93, { n: 10, f: 'glow' });
    return this;
  }
  /** Lines (r thick) curving up at both ends; flip for a frown. */
  smile(R, r, hex, x, y, z, flip, o = {}) {
    const a = 2.1;
    this.torus(R, r, hex, x, y, z, { ...o, arc: a, rz: (flip ? Math.PI / 2 : -Math.PI / 2) - a / 2 });
    return this;
  }
  geometries() {
    return Object.entries(this.bins).map(([f, b]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      g.setIndex(b.i);
      g.computeBoundingSphere();
      return [f, g];
    });
  }
}

const models = new Map();
export function modelParts(key, build) {
  let m = models.get(key);
  if (!m) { const k = new Kit(); build(k); models.set(key, m = k.geometries()); }
  return m;
}
/** A cached model as a fresh group (geometry and materials are shared between copies). */
export function model(key, build) {
  const g = new THREE.Group();
  for (const [f, geo] of modelParts(key, build)) g.add(dress(new THREE.Mesh(geo, material(f)), f));
  return g;
}
export function instanced(key, build, n) {
  const g = new THREE.Group();
  g.sets = modelParts(key, build).map(([f, geo]) => { const m = dress(new THREE.InstancedMesh(geo, material(f), n), f); m.frustumCulled = false; g.add(m); return m; });
  g.place = (i, m) => { for (const s of g.sets) { s.setMatrixAt(i, m); s.instanceMatrix.needsUpdate = true; } };
  return g;
}
export const node = (...kids) => { const g = new THREE.Group(); if (kids.length) g.add(...kids); return g; };

/** Outline of a union of touching, anticlockwise convex polygons. */
export function outline(polys) {
  const pts = polys.flat(), same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5, segs = [];
  for (const p of polys) p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    const on = pts.map((q) => [(q[0] - a[0]) * ux + (q[1] - a[1]) * uy, (q[0] - a[0]) * uy - (q[1] - a[1]) * ux]).filter(([s, d]) => Math.abs(d) < 1e-5 && s > 1e-5 && s < L - 1e-5).map((e) => e[0]).sort((m, n) => m - n);
    let last = a;
    for (const s of [...on, L]) { const q = [a[0] + ux * s, a[1] + uy * s]; if (!same(last, q)) segs.push([last, q]); last = q; }
  });
  const keep = segs.filter(([a, b]) => !segs.some(([c, d]) => same(a, d) && same(b, c)));
  const loop = [keep[0][0]];
  for (let end = keep[0][1], n = 0; !same(end, loop[0]) && n < 200; n++) { loop.push(end); end = keep.find(([a]) => same(a, end))[1]; }
  return loop.filter((b, i) => { const a = loop[(i || loop.length) - 1], c = loop[(i + 1) % loop.length]; return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > 1e-6; });
}

/** A soft tapering tube that is bent every frame (trunks, windsocks, streamers). Lies in its own y-z plane. */
export class Bendy {
  constructor(rings, seg, radius, colour) {
    this.rings = rings; this.seg = seg; this.radius = radius;
    const n = rings * (seg + 1), g = this.geometry = new THREE.BufferGeometry(), c = new Float32Array(n * 3), idx = [];
    this.p = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.n = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0, k = 0; i < rings; i++) { const col = new THREE.Color(colour(i / (rings - 1))); for (let j = 0; j <= seg; j++) { c[k++] = col.r; c[k++] = col.g; c[k++] = col.b; } }
    for (let i = 0; i < rings - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    g.setAttribute('position', this.p); g.setAttribute('normal', this.n); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setIndex(idx);
    this.mesh = dress(new THREE.Mesh(g, material('gloss')), 'gloss');
    this.mesh.frustumCulled = false;
  }
  /** angle(s) is the direction along the tube, 0 = +z, positive = up. */
  bend(length, angle) {
    let y = 0, z = 0; const { rings, seg, p, n, radius } = this, h = length / (rings - 1);
    for (let i = 0, k = 0; i < rings; i++) {
      const s = i / (rings - 1), a = angle(s), r = radius(s), cy = Math.cos(a), sy = Math.sin(a);
      for (let j = 0; j <= seg; j++, k++) {
        const t = (j / seg) * Math.PI * 2, u = Math.cos(t), v = Math.sin(t);
        p.setXYZ(k, u * r, y + v * r * cy, z - v * r * sy); n.setXYZ(k, u, v * cy, -v * sy);
      }
      y += Math.sin(a) * h; z += Math.cos(a) * h;
    }
    p.needsUpdate = n.needsUpdate = true;
  }
}
