// Moulds, pieces and groups.
//
// A *piece* is one stamped shape: convex polygons for physics, plus a list of the
// operations done to it so the 3D view can rebuild the same shape as a mesh.
// A *group* is one or more pieces welded together. It has a position and angle,
// and becomes exactly one physics body.
import { area, affine, bounds, centroid, clip, rect, setSeparation, totalArea } from './geom.js';

export const MOULD_IDS = ['cube', 'ball', 'drum', 'wedge', 'cone', 'ring'];

const ngon = (n, r) => Array.from({ length: n }, (_, i) => {
  const a = ((i + 0.5) / n) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
});
const RING_OUT = 0.68, RING_IN = 0.31;
const ringPolys = () => {
  const n = 14, out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    out.push([[Math.cos(a) * RING_IN, Math.sin(a) * RING_IN], [Math.cos(a) * RING_OUT, Math.sin(a) * RING_OUT],
      [Math.cos(b) * RING_OUT, Math.sin(b) * RING_OUT], [Math.cos(b) * RING_IN, Math.sin(b) * RING_IN]]);
  }
  return out;
};

export const MOULDS = {
  cube: { name: 'Cube', plural: 'cubes', mass: 1, polys: () => [rect(-0.5, -0.5, 0.5, 0.5)] },
  ball: { name: 'Ball', plural: 'balls', mass: 0.85, r: 0.58, polys: () => [ngon(18, 0.58)] },
  drum: { name: 'Drum', plural: 'drums', mass: 0.95, polys: () => [rect(-0.46, -0.58, 0.46, 0.58)] },
  wedge: { name: 'Wedge', plural: 'wedges', mass: 0.6, polys: () => [[[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55]]] },
  cone: { name: 'Cone', plural: 'cones', mass: 0.5, polys: () => [[[-0.58, -0.6], [0.58, -0.6], [0.05, 0.65], [-0.05, 0.65]]] },
  ring: { name: 'Ring', plural: 'rings', mass: 0.6, r: RING_OUT, polys: ringPolys },
};
/** A drum lying down, end-on to the player: it rolls. */
const DRUM_END = { r: 0.46, polys: () => [ngon(18, 0.46)] };

let nextId = 1, revision = 1;
export const newId = () => nextId++;

export function makePiece(mould, variant = '') {
  const m = variant === 'end' ? DRUM_END : MOULDS[mould];
  const polys = m.polys();
  return {
    id: newId(), stamp: newId(), mould, variant, polys,
    mass: MOULDS[mould].mass,
    round: m.r ? { x: 0, y: 0, r: m.r } : null, // a true circle until it is bent or cut
    ops: [], rev: 0,
  };
}

export function makeGroup(mould, x = 0, y = 0) {
  const g = { id: newId(), x, y, a: 0, pieces: [makePiece(mould)], rev: 0 };
  recentre(g);
  return g;
}

export function cloneGroup(g) {
  return {
    id: g.id, x: g.x, y: g.y, a: g.a, rev: g.rev + 1,
    pieces: g.pieces.map((p) => ({ ...p, polys: p.polys.map((q) => q.map((v) => [v[0], v[1]])), round: p.round && { ...p.round }, ops: p.ops.slice() })),
  };
}

export const groupMass = (g) => g.pieces.reduce((s, p) => s + p.mass, 0);
export const localPolys = (g) => g.pieces.flatMap((p) => p.polys);
/** How thick the piece is front to back. Volume is always conserved. */
export const pieceDepth = (p) => p.ops.reduce((z, o) => (o.m ? z * o.z : z), 1);

export function worldPolys(g, x = g.x, y = g.y, a = g.a) {
  const c = Math.cos(a), s = Math.sin(a);
  return localPolys(g).map((p) => p.map(([u, v]) => [x + c * u - s * v, y + s * u + c * v]));
}

function mapPiece(p, m, z, rigid) {
  p.polys = p.polys.map((q) => affine(q, m));
  if (p.round) {
    if (rigid) { const { x, y, r } = p.round; p.round = { x: m[0] * x + m[1] * y + m[4], y: m[2] * x + m[3] * y + m[5], r }; }
    else p.round = null;
  }
  const last = p.ops[p.ops.length - 1];
  if (last && last.m) {
    const [a, b, c, d, e, f] = last.m, [A, B, C, D, E, F] = m;
    p.ops[p.ops.length - 1] = { m: [A * a + B * c, A * b + B * d, C * a + D * c, C * b + D * d, A * e + B * f + E, C * e + D * f + F], z: last.z * z };
  } else p.ops.push({ m, z });
  p.rev = ++revision; // globally unique, so undo can never show a stale mesh
}
function mapGroup(g, m, z = 1, rigid = true) {
  for (const p of g.pieces) mapPiece(p, m, z, rigid);
  g.rev++;
}

/** Move the group's origin to its centre of mass without moving the shape. */
export function recentre(g) {
  let M = 0, X = 0, Y = 0;
  for (const p of g.pieces) { const c = centroid(p.polys); M += p.mass; X += c[0] * p.mass; Y += c[1] * p.mass; }
  X /= M; Y /= M;
  if (Math.hypot(X, Y) < 1e-9) return;
  mapGroup(g, [1, 0, 0, 1, -X, -Y]);
  const c = Math.cos(g.a), s = Math.sin(g.a);
  g.x += c * X - s * Y; g.y += s * X + c * Y;
}

/** Fold the group's angle into its geometry, so world axes and local axes agree. */
export function bakeAngle(g) {
  if (!g.a) return;
  const c = Math.cos(g.a), s = Math.sin(g.a);
  mapGroup(g, [c, -s, s, c, 0, 0]);
  g.a = 0;
}

/** Outline edges only, without the seams between a piece's own polygons: what other pieces can snap to. */
export function outline(g) {
  if (g.outRev === g.rev && g.out) return g.out;
  const edges = [];
  for (const p of g.pieces) {
    const all = p.polys.flatMap((q) => q.map((v, i) => [v, q[(i + 1) % q.length]]));
    const same = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 1e-3;
    edges.push(...(p.polys.length < 2 ? all : all.filter((e) => !all.some((f) => f !== e && same(e[0], f[1]) && same(e[1], f[0])))));
  }
  g.outRev = g.rev; g.out = edges;
  return edges;
}

export const LIMITS = { long: 4.2, thin: 0.2, depth: 0.42, deep: 3, pieces: 26 };

/** Pull along one world axis; the other two get thinner. s > 1 stretches, s < 1 squashes. */
export function deform(g, axis, s, anchor = [0, 0]) {
  bakeAngle(g);
  const t = 1 / Math.sqrt(s);
  const sx = axis === 'x' ? s : t, sy = axis === 'x' ? t : s;
  const b = bounds(localPolys(g));
  // anchor is -1..1 across the bounding box and stays put
  const ax = (b.x0 + b.x1) / 2 + anchor[0] * b.w / 2, ay = (b.y0 + b.y1) / 2 + anchor[1] * b.h / 2;
  mapGroup(g, [sx, 0, 0, sy, ax - sx * ax, ay - sy * ay], t, false);
  recentre(g);
}

export function deformOk(g, axis, s) {
  const b = bounds(localPolys(g.a ? (() => { const c = cloneGroup(g); bakeAngle(c); return c; })() : g));
  const t = 1 / Math.sqrt(s);
  const w = b.w * (axis === 'x' ? s : t), h = b.h * (axis === 'x' ? t : s);
  if (Math.max(w, h) > LIMITS.long && Math.max(w, h) > Math.max(b.w, b.h)) return false;
  if (Math.min(w, h) < LIMITS.thin && Math.min(w, h) < Math.min(b.w, b.h)) return false;
  return g.pieces.every((p) => { const z = pieceDepth(p) * t; return s < 1 ? z <= LIMITS.deep : z >= LIMITS.depth; });
}

/** Slice a group with the world line n.p = d. Returns the resulting groups, or null if nothing was cut. */
export function cutGroup(g, nx, ny, d) {
  const c = Math.cos(g.a), s = Math.sin(g.a);
  const lx = c * nx + s * ny, ly = -s * nx + c * ny, ld = d - nx * g.x - ny * g.y;
  const sides = [[], []];
  let sliced = false;
  for (const p of g.pieces) {
    const A = totalArea(p.polys);
    const halves = [[lx, ly, ld], [-lx, -ly, -ld]].map(([X, Y, D]) => p.polys.map((q) => clip(q, X, Y, D)).filter(Boolean));
    const a0 = totalArea(halves[0]), a1 = totalArea(halves[1]);
    if (a0 < A * 0.02 || a1 < A * 0.02) { sides[a0 > a1 ? 0 : 1].push(p); continue; }
    sliced = true;
    halves.forEach((polys, i) => {
      const k = i ? -1 : 1;
      sides[i].push({ ...p, id: newId(), polys, round: null, mass: p.mass * (i ? a1 : a0) / (a0 + a1), ops: [...p.ops, { cut: [lx * k, ly * k, ld * k] }], rev: 0 });
    });
  }
  if (!sides[0].length || !sides[1].length || (!sliced && g.pieces.length === 1)) return null;
  const out = [];
  for (const side of sides) for (const pieces of islands(side)) {
    const n = { id: newId(), x: g.x, y: g.y, a: g.a, pieces, rev: 0 };
    n.pieces = pieces.map((p) => ({ ...p, ops: p.ops.slice() }));
    recentre(n);
    out.push(n);
  }
  return out;
}

/** Split into connected lumps (a ring cut twice, or a weld that was sliced through). */
function islands(pieces) {
  const nodes = [];
  for (const p of pieces) for (const lump of lumps(p.polys)) {
    nodes.push(lump.length === p.polys.length ? p : { ...p, id: newId(), polys: lump, mass: p.mass * totalArea(lump) / totalArea(p.polys), only: lump, ops: [...p.ops, { keep: lump }] });
  }
  const seen = new Set(), out = [];
  for (const n of nodes) {
    if (seen.has(n)) continue;
    const comp = [], q = [n]; seen.add(n);
    while (q.length) {
      const a = q.pop(); comp.push(a);
      for (const b of nodes) if (!seen.has(b) && setSeparation(a.polys, b.polys) < 0.05) { seen.add(b); q.push(b); }
    }
    out.push(comp);
  }
  return out;
}
function lumps(polys) {
  const seen = new Set(), out = [];
  for (const n of polys) {
    if (seen.has(n)) continue;
    const comp = [], q = [n]; seen.add(n);
    while (q.length) {
      const a = q.pop(); comp.push(a);
      for (const b of polys) if (!seen.has(b) && setSeparation([a], [b]) < 0.004) { seen.add(b); q.push(b); }
    }
    out.push(comp);
  }
  return out;
}

export function weldGroups(a, b) {
  bakeAngle(a); bakeAngle(b);
  const ox = b.x - a.x, oy = b.y - a.y;
  for (const p of b.pieces) mapPiece(p, [1, 0, 0, 1, ox, oy], 1, true);
  a.pieces.push(...b.pieces);
  recentre(a);
  a.rev++;
  return a;
}

/** Turn a held group by 45 degrees. A fresh drum also has an extra stop: lying down, end-on. */
export function turnGroup(g, dir = 1) {
  const p = g.pieces[0];
  const freshDrum = g.pieces.length === 1 && p.mould === 'drum' && p.ops.every((o) => o.m && Math.abs(o.m[0] * o.m[3] - o.m[1] * o.m[2] - 1) < 1e-6 && Math.abs(o.z - 1) < 1e-6);
  if (freshDrum) {
    const stop = p.variant === 'end' ? 4 : Math.round((((g.a % Math.PI) + Math.PI) % Math.PI) / (Math.PI / 4)) % 4;
    const next = (stop + dir + 5) % 5;
    g.pieces[0] = { ...makePiece('drum', next === 4 ? 'end' : ''), stamp: p.stamp, id: p.id, rev: ++revision };
    g.a = next === 4 ? 0 : next * Math.PI / 4;
    g.rev++;
    return;
  }
  g.a += dir * Math.PI / 4;
  g.a = Math.atan2(Math.sin(g.a), Math.cos(g.a));
  if (Math.abs(g.a) < 1e-9) g.a = 0;
}

/** The mould a build leans on most: by number of stamps, then by weight. */
export function favouriteMould(groups) {
  const t = {};
  const seen = new Set();
  for (const g of groups) for (const p of g.pieces) {
    const e = (t[p.mould] ??= { n: 0, w: 0 });
    if (!seen.has(p.stamp)) { seen.add(p.stamp); e.n++; }
    e.w += p.mass;
  }
  return Object.keys(t).sort((a, b) => t[b].n - t[a].n || t[b].w - t[a].w)[0] || null;
}
export const buildMass = (groups) => groups.reduce((s, g) => s + groupMass(g), 0);
export { area };
