// Pieces in 3D: the same mould and the same operations as the flat physics polygons,
// replayed on a closed triangle mesh.
//
// Meshes are kept as a "soup": { d: Float64Array, n } with n vertices of 6 numbers
// (position, normal), three vertices to a triangle, wound counter-clockwise from outside.
import * as THREE from 'three';
import { bounds, inside, separation } from '../core/geom.js';
import { MOULDS, pieceDepth } from '../core/shapes.js';

const TAU = Math.PI * 2;

// ---- building fresh moulds ------------------------------------------------
class Soup {
  constructor(cap = 6144) { this.d = new Float64Array(cap * 6); this.n = 0; }
  put(p, i) {
    if ((this.n + 1) * 6 > this.d.length) { const e = new Float64Array(this.d.length * 2); e.set(this.d); this.d = e; }
    const d = this.d; let o = this.n++ * 6; i *= 6;
    d[o++] = p[i]; d[o++] = p[i + 1]; d[o++] = p[i + 2]; d[o++] = p[i + 3]; d[o++] = p[i + 4]; d[o] = p[i + 5];
  }
  tri(p, a, b, c) {
    // rows that shrink to a point leave slivers with no area; drop them
    if (same(p, a, b) || same(p, b, c) || same(p, a, c)) return;
    this.put(p, a); this.put(p, b); this.put(p, c);
  }
}
const same = (p, a, b) => { a *= 6; b *= 6; return p[a] === p[b] && p[a + 1] === p[b + 1] && p[a + 2] === p[b + 2]; };

/** Join rows of `len` points into a skin. Rows must run so that along x up points outwards. */
function skin(out, p, rows, len, flip = false) {
  for (let j = 0; j < rows - 1; j++) for (let k = 0; k < len; k++) {
    const a = j * len + k, b = j * len + (k + 1) % len, c = a + len, d = b + len;
    if (flip) { out.tri(p, a, d, b); out.tri(p, a, c, d); } else { out.tri(p, a, b, d); out.tri(p, a, d, c); }
  }
}

/** Corners of a convex polygon rounded by ellipses: per corner, a list of [x, y, dirX, dirY, coreX, coreY, rx, ry]. */
function roundCorners(poly, radii, arc) {
  const N = poly.length, edge = poly.map((p, i) => {
    const q = poly[(i + 1) % N], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const nx = (q[1] - p[1]) / l, ny = (p[0] - q[0]) / l;
    return [nx, ny, nx * p[0] + ny * p[1]];
  });
  return poly.map((_, i) => {
    const [rx, ry] = radii(i), A = edge[(i + N - 1) % N], B = edge[i];
    const da = A[2] - Math.hypot(rx * A[0], ry * A[1]), db = B[2] - Math.hypot(rx * B[0], ry * B[1]);
    const det = A[0] * B[1] - A[1] * B[0];
    const cx = (da * B[1] - db * A[1]) / det, cy = (A[0] * db - B[0] * da) / det;
    const t0 = Math.atan2(ry * A[1], rx * A[0]); let t1 = Math.atan2(ry * B[1], rx * B[0]);
    if (t1 < t0) t1 += TAU;
    return Array.from({ length: arc + 1 }, (_, k) => {
      const t = t0 + (t1 - t0) * k / arc, c = Math.cos(t), s = Math.sin(t);
      return [cx + rx * c, cy + ry * s, c, s, cx, cy, rx, ry];
    });
  });
}

/** Convex polygon pushed out to +-hz with all edges rounded by an ellipsoid (rx, ry, rz). `ease` tightens single corners. */
function prism(poly, hz, rx, ry, rz, arc = 5, ease = null) {
  const line = roundCorners(poly, (i) => (ease ? [rx * ease[i], ry * ease[i]] : [rx, ry]), arc).flat(), len = line.length;
  const rows = 2 * (arc + 1), p = new Float64Array((rows * len + 2) * 6);
  for (let j = 0; j < rows; j++) {
    const front = j > arc, f = (front ? j - arc - 1 : j - arc) / arc * Math.PI / 2;
    const c = Math.abs(f) > 1.57 ? 0 : Math.cos(f), s = Math.sin(f);
    line.forEach(([, , dx, dy, cx, cy, rx, ry], k) => p.set([cx + rx * dx * c, cy + ry * dy * c, (front ? 1 : -1) * (hz - rz) + rz * s, ...unit(dx * c / rx, dy * c / ry, s / rz)], (j * len + k) * 6));
  }
  const out = new Soup(); skin(out, p, rows, len);
  const top = (rows - 1) * len, n = poly.length, w = arc + 1;
  for (let i = 1; i < n - 1; i++) { out.tri(p, top, top + i * w, top + (i + 1) * w); out.tri(p, 0, (i + 1) * w, i * w); }
  return out;
}
const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

/** Spin a profile [r, y, nr, ny], listed bottom to top and starting and ending at r = 0. axis 'z' lays it on its side. */
function lathe(profile, seg = 36, axis = 'y') {
  const p = new Float64Array(profile.length * seg * 6);
  profile.forEach(([r, y, nr, ny], j) => {
    for (let k = 0; k < seg; k++) {
      const c = Math.cos(k / seg * TAU), s = Math.sin(k / seg * TAU);
      p.set(axis === 'y' ? [r * c, y, r * s, nr * c, ny, nr * s] : [r * c, -r * s, y, nr * c, -nr * s, ny], (j * seg + k) * 6);
    }
  });
  const out = new Soup(); skin(out, p, profile.length, seg, true);
  return out;
}
/** Profile of a drum or cone from its half widths, with rounded rims. */
function rims(b, y0, t, y1, low, high, arc = 5) {
  const c = roundCorners([[-b, y0], [b, y0], [t, y1], [-t, y1]], (i) => (i === 1 ? low : high), arc);
  const row = ([x, y, dx, dy, , , rx, ry]) => { const l = Math.hypot(dx / rx, dy / ry); return [Math.max(0, x), y, dx / rx / l, dy / ry / l]; };
  return [[0, y0, 0, -1], ...c[1].map(row), ...c[2].map(row), [0, y1, 0, 1]];
}
function torus(R, r, seg = 44, sides = 14) {
  const p = new Float64Array((sides + 1) * seg * 6);
  for (let j = 0; j <= sides; j++) for (let k = 0; k < seg; k++) {
    const a = k / seg * TAU, b = (j % sides) / sides * TAU, c = Math.cos(b), s = Math.sin(b);
    p.set([(R + r * c) * Math.cos(a), (R + r * c) * Math.sin(a), r * s, c * Math.cos(a), c * Math.sin(a), s], (j * seg + k) * 6);
  }
  const out = new Soup(); skin(out, p, sides + 1, seg);
  return out;
}

const SQ = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
/** How much to tighten each corner so that rounding a thin tip never shortens it noticeably. */
const tight = (poly, sx, sy, r) => poly.map((p, i) => {
  const a = poly[(i + poly.length - 1) % poly.length], b = poly[(i + 1) % poly.length];
  const u = [(a[0] - p[0]) * sx, (a[1] - p[1]) * sy], v = [(b[0] - p[0]) * sx, (b[1] - p[1]) * sy];
  const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)), sin = Math.sqrt(Math.max(1e-4, (1 - cos) / 2));
  return Math.max(0.1, Math.min(1, 0.045 / (1 / sin - 1) / r));
});
const cl = (r, s, max) => Math.min(max, r / s);
// Rounding is divided by how much the piece has been scaled, so a stretched slab keeps neat, even edges.
const FRESH = {
  cube: (x, y, z) => prism(SQ, 0.5, cl(0.065, x, 0.3), cl(0.065, y, 0.3), cl(0.065, z, 0.3)),
  wedge: (x, y, z) => {
    const w = MOULDS.wedge.polys()[0];
    return prism(w, 0.5, cl(0.032, x, 0.1), cl(0.032, y, 0.1), cl(0.032, z, 0.3), 5, tight(w, x, y, 0.032));
  },
  drum: (x, y, z) => { const h = cl(0.075, Math.sqrt(x * z), 0.25), v = cl(0.075, y, 0.3); return lathe(rims(0.46, -0.58, 0.46, 0.58, [h, v], [h, v]), 40); },
  end: (x, y, z) => { const h = cl(0.075, Math.sqrt(x * y), 0.25), v = cl(0.075, z, 0.3); return lathe(rims(0.46, -0.5, 0.46, 0.5, [h, v], [h, v]), 40, 'z'); },
  cone: (x, y, z) => {
    const w = Math.sqrt(x * z), k = tight(MOULDS.cone.polys()[0], x, y, 0.05)[1];
    return lathe(rims(0.58, -0.6, 0.05, 0.65, [k * cl(0.05, w, 0.12), k * cl(0.05, y, 0.12)], [0.045, 0.045]), 40);
  },
  ball: () => lathe(Array.from({ length: 21 }, (_, i) => { const a = i / 20 * Math.PI, s = i % 20 ? Math.sin(a) : 0, c = -Math.cos(a); return [0.58 * s, 0.58 * c, s, c]; }), 36),
  ring: () => torus(0.495, 0.185),
};
const fresh = new Map();
function freshSoup(kind, k) {
  const even = kind === 'ball' || kind === 'ring', key = even ? kind : `${kind}|${k}`;
  let s = fresh.get(key);
  if (!s) {
    if (fresh.size > 160) fresh.clear();
    fresh.set(key, s = FRESH[kind](...k.map((v) => Math.exp(v / 16))));
  }
  return s;
}

// ---- replaying operations -------------------------------------------------
function mapSoup(src, [a, b, c, d, e, f], z) {
  const n = src.n, s = src.d, out = { d: new Float64Array(n * 6), n }, o = out.d;
  const det = a * d - b * c, sg = det < 0 ? -1 : 1, iz = Math.abs(det) / (z || 1e-6), turn = det * z < 0;
  for (let i = 0; i < n; i++) {
    const p = i * 6, k = turn ? (i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i) * 6 : p;
    const x = s[p], y = s[p + 1], nx = s[p + 3], ny = s[p + 4];
    o[k] = a * x + b * y + e; o[k + 1] = c * x + d * y + f; o[k + 2] = z * s[p + 2];
    const u = sg * (d * nx - c * ny), v = sg * (a * ny - b * nx), w = iz * s[p + 5], l = Math.sqrt(u * u + v * v + w * w) || 1;
    o[k + 3] = u / l; o[k + 4] = v / l; o[k + 5] = w / l;
  }
  return out;
}

const tmp = new Float64Array(24);
function cutSoup(src, nx, ny, d) {
  const s = src.d, out = new Soup(src.n + 600), segs = [];
  const h = [0, 0, 0];
  // Always worked out from the kept side to the lost side, so neighbours agree to the last bit.
  const cross = (i, o, hi, ho, at) => {
    const t = hi / (hi - ho); i *= 6; o *= 6; at *= 6;
    for (let k = 0; k < 6; k++) tmp[at + k] = s[i + k] + (s[o + k] - s[i + k]) * t;
    const l = Math.hypot(tmp[at + 3], tmp[at + 4], tmp[at + 5]) || 1;
    tmp[at + 3] /= l; tmp[at + 4] /= l; tmp[at + 5] /= l;
  };
  for (let i = 0; i < src.n; i += 3) {
    let kept = 0;
    for (let k = 0; k < 3; k++) { h[k] = nx * s[(i + k) * 6] + ny * s[(i + k) * 6 + 1] - d; if (h[k] <= 0) kept++; }
    if (kept === 3) { out.put(s, i); out.put(s, i + 1); out.put(s, i + 2); continue; }
    if (!kept) continue;
    let k = 0; // the corner that is alone on its side
    while ((h[k] <= 0) !== (kept === 1)) k++;
    const q = (k + 1) % 3, r = (k + 2) % 3;
    if (kept === 1) {
      cross(i + k, i + q, h[k], h[q], 0); cross(i + k, i + r, h[k], h[r], 1);
      out.put(s, i + k); out.put(tmp, 0); out.put(tmp, 1);
      segs.push([tmp[6], tmp[7], tmp[8], tmp[0], tmp[1], tmp[2]]);
    } else {
      cross(i + q, i + k, h[q], h[k], 0); cross(i + r, i + k, h[r], h[k], 1);
      out.put(tmp, 0); out.put(s, i + q); out.put(s, i + r);
      out.put(tmp, 0); out.put(s, i + r); out.put(tmp, 1);
      segs.push([tmp[0], tmp[1], tmp[2], tmp[6], tmp[7], tmp[8]]);
    }
  }
  cap(out, segs.filter((g) => Math.abs(g[0] - g[3]) + Math.abs(g[1] - g[4]) + Math.abs(g[2] - g[5]) > 1e-9), nx, ny);
  return out;
}

/** Close the hole left by a cut: chain its edges into loops, then fill them flat. */
function cap(out, segs, nx, ny) {
  const outer = [], holes = [];
  while (segs.length) {
    const first = segs.pop(), pts = [[first[0], first[1], first[2]]];
    let x = first[3], y = first[4], z = first[5];
    for (;;) {
      let best = -1, m = 1e-7;
      const back = (x - first[0]) ** 2 + (y - first[1]) ** 2 + (z - first[2]) ** 2;
      for (let i = 0; i < segs.length; i++) {
        const g = segs[i], l = (x - g[0]) ** 2 + (y - g[1]) ** 2 + (z - g[2]) ** 2;
        if (l < m) { m = l; best = i; }
      }
      if (best < 0 || (back < 1e-7 && back <= m)) break;
      pts.push([x, y, z]);
      const g = segs[best]; segs[best] = segs[segs.length - 1]; segs.pop();
      x = g[3]; y = g[4]; z = g[5];
    }
    const flat = pts.map((p) => new THREE.Vector2(nx * p[1] - ny * p[0], p[2]));
    const A = THREE.ShapeUtils.area(flat);
    if (pts.length > 2 && Math.abs(A) > 1e-7) (A > 0 ? outer : holes).push({ pts, flat });
  }
  for (const o of outer) {
    const mine = outer.length === 1 ? holes : holes.filter((q) => within(o.flat, q.flat[0]));
    const all = [o, ...mine].flatMap((l) => l.pts), flat = [o, ...mine].flatMap((l) => l.flat);
    const v = new Float64Array(all.length * 6);
    all.forEach((p, i) => v.set([p[0], p[1], p[2], nx, ny, 0], i * 6));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(o.flat, mine.map((l) => l.flat))) {
      const A = flat[a], B = flat[b], C = flat[c];
      const up = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) >= 0;
      out.tri(v, a, up ? b : c, up ? c : b);
    }
  }
}
function within(loop, p) {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}

/** Keep only the separate lumps that lie in these polygons. */
function keepSoup(src, polys) {
  const T = src.n / 3, s = src.d, up = new Int32Array(T).map((_, i) => i), seen = new Map();
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const grid = (v) => Math.max(0, Math.min(131071, Math.round(v * 1e4) + 65536));
  for (let i = 0; i < src.n; i++) {
    const key = (grid(s[i * 6]) * 131072 + grid(s[i * 6 + 1])) * 131072 + grid(s[i * 6 + 2]);
    const t = (i / 3) | 0, o = seen.get(key);
    if (o === undefined) seen.set(key, t); else up[find(t)] = find(o);
  }
  const lumps = new Map();
  for (let t = 0; t < T; t++) {
    const r = find(t), l = lumps.get(r) || lumps.set(r, [0, 0]).get(r), o = t * 18;
    const x = (s[o] + s[o + 6] + s[o + 12]) / 3, y = (s[o + 1] + s[o + 7] + s[o + 13]) / 3;
    l[0]++; if (polys.some((p) => inside(p, x, y, 0.002))) l[1]++;
  }
  if (lumps.size < 2) return src;
  let best = null, top = -1;
  for (const [r, l] of lumps) if (l[1] / l[0] > top) { top = l[1] / l[0]; best = r; }
  const out = new Soup(src.n);
  for (let t = 0; t < T; t++) {
    const r = find(t), l = lumps.get(r);
    if (r === best || l[1] / l[0] > 0.4) { out.put(s, t * 3); out.put(s, t * 3 + 1); out.put(s, t * 3 + 2); }
  }
  return out;
}

// Results after each cut, so stretching something already cut only repeats the last step.
// Op objects are never changed once made, and each belongs to one history.
const done = new WeakMap();

function pieceSoup(piece) {
  const kind = piece.variant === 'end' ? 'end' : piece.mould;
  let A = 1, B = 0, C = 0, D = 1, Z = 1, start = 0, soup = null;
  for (const { m, z } of piece.ops) if (m) { [A, B, C, D] = [m[0] * A + m[1] * C, m[0] * B + m[1] * D, m[2] * A + m[3] * C, m[2] * B + m[3] * D]; Z *= z; }
  const k = [Math.hypot(A, C), Math.hypot(B, D), Math.abs(Z)].map((v) => Math.round(Math.log(Math.max(0.05, Math.min(20, v || 1))) * 16));
  const key = `${kind}|${k}`;
  for (let i = piece.ops.length - 1; i >= 0; i--) {
    const c = done.get(piece.ops[i]);
    if (c && c.key === key) { soup = c.soup; start = i + 1; break; }
  }
  soup ??= freshSoup(kind, k);
  for (let i = start; i < piece.ops.length; i++) {
    const op = piece.ops[i];
    if (op.m) { if (op.m.every(Number.isFinite) && Number.isFinite(op.z)) soup = mapSoup(soup, op.m, op.z); continue; }
    if (op.cut && op.cut.every(Number.isFinite)) soup = cutSoup(soup, ...op.cut);
    else if (op.keep) soup = keepSoup(soup, op.keep);
    done.set(op, { key, soup });
  }
  // Cutting a ring can shave off a crumb too small for physics to bother with. Lose it here too.
  if (piece.mould === 'ring' && soup.n && piece.ops.some((o) => o.cut) && spills(soup, piece.polys)) {
    soup = keepSoup(soup, piece.polys);
    if (spills(soup, piece.polys)) return slab(piece); // nothing but crumbs left
  }
  return soup.n ? soup : slab(piece);
}
function spills({ d, n }, polys) {
  const b = bounds(polys), e = 0.03;
  for (let i = 0; i < n; i++) { const x = d[i * 6], y = d[i * 6 + 1]; if (x < b.x0 - e || x > b.x1 + e || y < b.y0 - e || y > b.y1 + e) return true; }
  return false;
}
/** Last resort: the plain polygons, given thickness. */
function slab(piece) {
  const z = pieceDepth(piece) / 2 || 0.5, out = new Soup(600);
  for (const q of piece.polys) {
    const n = q.length, v = new Float64Array(n * 36);
    q.forEach(([x, y], i) => {
      const r = q[(i + 1) % n], l = Math.hypot(r[0] - x, r[1] - y) || 1, nx = (r[1] - y) / l, ny = (x - r[0]) / l;
      v.set([x, y, z, 0, 0, 1, x, y, -z, 0, 0, -1, x, y, z, nx, ny, 0, x, y, -z, nx, ny, 0, r[0], r[1], z, nx, ny, 0, r[0], r[1], -z, nx, ny, 0], i * 36);
      out.tri(v, i * 6 + 3, i * 6 + 5, i * 6 + 4); out.tri(v, i * 6 + 3, i * 6 + 4, i * 6 + 2);
    });
    for (let i = 1; i < n - 1; i++) { out.tri(v, 0, i * 6, i * 6 + 6); out.tri(v, 1, i * 6 + 7, i * 6 + 1); }
  }
  return out;
}

function fill(geo, soup) {
  const { d, n } = soup, had = geo.attributes.position;
  const reuse = had && had.count === n;
  const P = reuse ? had.array : new Float32Array(n * 3), N = reuse ? geo.attributes.normal.array : new Float32Array(n * 3);
  for (let i = 0, o = 0, q = 0; i < n; i++, o += 6, q += 3) {
    P[q] = d[o]; P[q + 1] = d[o + 1]; P[q + 2] = d[o + 2]; N[q] = d[o + 3]; N[q + 1] = d[o + 4]; N[q + 2] = d[o + 5];
  }
  if (reuse) { had.needsUpdate = true; geo.attributes.normal.needsUpdate = true; }
  else { geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); }
  geo.computeBoundingSphere(); geo.computeBoundingBox();
  return geo;
}

/** The piece as a mesh in its group's frame. A new geometry every call; the caller disposes it. */
export const pieceGeometry = (piece) => fill(new THREE.BufferGeometry(), pieceSoup(piece));

/** Rounded solids for other toys. Polygon counter-clockwise; radii in units. */
export const roundedPrism = (poly, depth, r = 0.05, arc = 5) => fill(new THREE.BufferGeometry(), prism(poly, depth / 2, r, r, r, arc));
export const roundedLathe = (rBottom, y0, rTop, y1, r0 = 0.06, r1 = r0, seg = 40, arc = 5) =>
  fill(new THREE.BufferGeometry(), lathe(rims(rBottom, y0, rTop, y1, [r0, r0], [r1, r1], arc), seg));

// ---- plastic --------------------------------------------------------------
const plastics = new Map();
/** Shared glossy plastic. Do not change or dispose what this returns: ask for another one instead. `emissive` is a colour. */
export function toyMaterial(hex, { rough = 0.3, metal = 0, emissive = 0, opacity = 1 } = {}) {
  const key = `${hex}|${rough}|${metal}|${emissive}|${opacity}`;
  let m = plastics.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal, emissive, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    plastics.set(key, m);
  }
  return m;
}
const c1 = new THREE.Color(), c2 = new THREE.Color();
/** Blend two colours the way they look on screen. */
export function mixHex(a, b, t) {
  c1.setHex(a, THREE.LinearSRGBColorSpace).lerp(c2.setHex(b, THREE.LinearSRGBColorSpace), t);
  return c1.getHex(THREE.LinearSRGBColorSpace);
}

// ---- every piece in a scene -----------------------------------------------
const LIFT = 0.28, HOT_STEPS = 12;
const beadShape = new THREE.IcosahedronGeometry(1, 2);
const has = (set, g) => !!set && (set === g || set === g.id || (Array.isArray(set) ? set.includes(g) || set.includes(g.id) : set instanceof Set && (set.has(g) || set.has(g.id))));

export class PieceViews {
  constructor(parent, hex) {
    this.object = new THREE.Group(); this.object.name = 'pieces';
    parent.add(this.object);
    this.hex = hex;
    this.meshes = new Map(); // piece id -> mesh
    this.welds = new Map();  // group id -> beads
    this.beadMat = toyMaterial(mixHex(hex, 0xfff3c4, 0.72), { rough: 0.25, emissive: mixHex(0, 0xffb040, 0.22) });
  }

  look(g, held, hover, lit) {
    const hot = Math.max(0, Math.min(1, ((g.strain || 0) - 0.55) / 0.45));
    let hex = this.hex, glow = 0;
    if (held) { hex = mixHex(hex, 0xffffff, 0.16); glow = mixHex(0, this.hex, 0.16); }
    if (hover) glow = mixHex(0, this.hex, 0.3);
    if (lit) { hex = mixHex(hex, 0xffffff, 0.12); glow = mixHex(0, mixHex(this.hex, 0xffffff, 0.3), 0.42); }
    if (hot > 0) {
      const k = Math.ceil(hot * HOT_STEPS) / HOT_STEPS;
      hex = k < 0.5 ? mixHex(hex, 0xff8a3c, k * 1.5) : mixHex(mixHex(hex, 0xff8a3c, 0.75), 0xfff4e0, k * 2 - 1); // through orange to white
      glow = mixHex(glow, mixHex(0xff4a08, 0xffd9a0, k), k * 0.8);
    }
    return toyMaterial(hex, { emissive: glow });
  }

  /** Show exactly these groups. held, hover and highlight are a group, its id, or (highlight) a list of either. */
  sync(groups, { held = null, hover = null, highlight = null } = {}) {
    const live = new Set(), joined = new Set();
    const show = (g) => {
      const up = has(held, g), mat = this.look(g, up, has(hover, g), has(highlight, g));
      let z = up ? LIFT : 0;
      for (const p of g.pieces) {
        live.add(p.id);
        let m = this.meshes.get(p.id);
        if (!m) {
          m = new THREE.Mesh(pieceGeometry(p), mat);
          m.castShadow = m.receiveShadow = true; m.userData.rev = p.rev; m.position.z = z;
          this.meshes.set(p.id, m); this.object.add(m);
        } else if (m.userData.rev !== p.rev) {
          const soup = pieceSoup(p);
          if (m.geometry.attributes.position.count !== soup.n) { m.geometry.dispose(); m.geometry = new THREE.BufferGeometry(); }
          fill(m.geometry, soup); m.userData.rev = p.rev;
        }
        z = m.position.z + (z - m.position.z) * (Math.abs(z - m.position.z) < 0.004 ? 1 : 0.4);
        m.material = mat; m.userData.group = g;
        m.position.set(g.x, g.y, z); m.rotation.z = g.a;
      }
      if (g.pieces.length > 1) { joined.add(g.id); this.weld(g, z); }
    };
    for (const g of groups) show(g);
    if (held && held.pieces && !groups.includes(held)) show(held);
    for (const [id, m] of this.meshes) if (!live.has(id)) { m.geometry.dispose(); m.removeFromParent(); this.meshes.delete(id); }
    for (const [id, w] of this.welds) if (!joined.has(id)) this.unweld(id, w);
  }

  weld(g, z) {
    const key = g.pieces.map((p) => `${p.id}.${p.rev}`).join();
    let w = this.welds.get(g.id);
    if (!w || w.key !== key) {
      if (w) this.unweld(g.id, w);
      const at = weldBeads(g.pieces, g.pieces.map((p) => this.meshes.get(p.id).geometry));
      const mesh = at.length ? new THREE.InstancedMesh(beadShape, this.beadMat, at.length) : null;
      const M = new THREE.Matrix4();
      at.forEach(([x, y, bz, r], i) => mesh.setMatrixAt(i, M.makeScale(r, r, r).setPosition(x, y, bz)));
      if (mesh) { mesh.castShadow = false; mesh.receiveShadow = true; this.object.add(mesh); }
      this.welds.set(g.id, w = { key, mesh });
    }
    if (w.mesh) { w.mesh.position.set(g.x, g.y, z); w.mesh.rotation.z = g.a; }
  }
  unweld(id, w) { if (w.mesh) { w.mesh.removeFromParent(); w.mesh.dispose(); } this.welds.delete(id); }

  dispose() {
    for (const m of this.meshes.values()) m.geometry.dispose();
    for (const [id, w] of this.welds) this.unweld(id, w);
    this.meshes.clear(); this.object.removeFromParent();
  }
}

/** Where beads go: along the front of each seam, and over its ends. Returns [x, y, z, radius]. */
function weldBeads(pieces, geos) {
  const out = [], box = pieces.map((p) => bounds(p.polys)), GAP = 0.078, MAX = 260;
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    const a = box[i], b = box[j], T = 0.05;
    if (a.x0 > b.x1 + T || b.x0 > a.x1 + T || a.y0 > b.y1 + T || b.y0 > a.y1 + T) continue;
    const pts = [];
    for (const p of pieces[i].polys) for (const q of pieces[j].polys) {
      if (separation(p, q) > T) continue;
      for (const v of p) if (inside(q, v[0], v[1], T)) pts.push(v);
      for (const v of q) if (inside(p, v[0], v[1], T)) pts.push(v);
    }
    if (!pts.length) continue;
    let A = pts[0], B = pts[0], far = -1; // the two ends of the seam
    for (const p of pts) for (const q of pts) { const l = Math.hypot(p[0] - q[0], p[1] - q[1]); if (l > far) { far = l; A = p; B = q; } }
    const ux = far > 1e-6 ? (B[0] - A[0]) / far : 0, uy = far > 1e-6 ? (B[1] - A[1]) / far : 0;
    const steps = Math.max(0, Math.round((far - 0.06) / GAP));
    const edge = [];
    for (let k = 0; k <= steps; k++) {
      const s = steps ? 0.03 + (far - 0.06) * k / steps : far / 2, x = A[0] + ux * s, y = A[1] + uy * s;
      const z = Math.min(frontAt(geos[i], x, y), frontAt(geos[j], x, y));
      if (k === 0 || k === steps) edge.push([x, y, z]);
      if (z > 0) out.push([x, y, z - 0.008, 0.036 + 0.008 * ((k * 7 + i) % 3) / 2]);
    }
    for (const [k, [x, y, z]] of edge.entries()) {
      const o = steps ? (k ? 0.022 : -0.022) : 0, n = Math.floor(z * 2 / GAP);
      for (let q = 1; q < n; q++) out.push([x + ux * o, y + uy * o, z - q * GAP, 0.036 + 0.008 * (q % 3) / 2]);
    }
    if (out.length > MAX) return out.slice(0, MAX);
  }
  return out;
}
/** Height of the front surface near a point of the silhouette. */
function frontAt(geo, x, y) {
  const p = geo.attributes.position.array, R = 0.055;
  let z = 0;
  for (let i = 0; i < p.length; i += 9) {
    const x0 = Math.min(p[i], p[i + 3], p[i + 6]), x1 = Math.max(p[i], p[i + 3], p[i + 6]);
    if (x < x0 - R || x > x1 + R) continue;
    const y0 = Math.min(p[i + 1], p[i + 4], p[i + 7]), y1 = Math.max(p[i + 1], p[i + 4], p[i + 7]);
    if (y < y0 - R || y > y1 + R) continue;
    // nearest point of the triangle, in the plane, by clamped corner weights
    const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], det = ax * by - ay * bx;
    if (Math.abs(det) < 1e-9) continue;
    let u = ((x - p[i]) * by - (y - p[i + 1]) * bx) / det, v = (ax * (y - p[i + 1]) - ay * (x - p[i])) / det;
    u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1, v)); if (u + v > 1) { const l = u + v; u /= l; v /= l; }
    if (Math.hypot(p[i] + ax * u + bx * v - x, p[i + 1] + ay * u + by * v - y) > R) continue;
    z = Math.max(z, p[i + 2] + (p[i + 5] - p[i + 2]) * u + (p[i + 8] - p[i + 2]) * v);
  }
  return z;
}
