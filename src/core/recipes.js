// A recipe is a list of steps a computer opponent (or the order checker) carries out with the
// same tools people have:
//   { parts: [{ m: mould, ops: [[tool, ...]], x, y? }], welds: [[i, j]] }
// ops: ['turn', k] ['sx', s] ['sy', s] ['sq', presses] ['cut', degrees, offset, keep]
import { bounds, centroid } from './geom.js';
import { PRESS, WELD_TIME } from './bench.js';
import { bakeAngle, cutGroup, deform, deformOk, makeGroup, turnGroup, worldPolys } from './shapes.js';

/** Apply one op to a loose piece. Returns the (possibly new) group, or null if the tool refused. */
export function applyOp(g, op) {
  const [t, a, b, c] = op;
  if (t === 'turn') { for (let i = 0; i < a; i++) turnGroup(g, 1); return g; }
  if (t === 'end') { for (let i = 0; i < 4; i++) turnGroup(g, 1); return g; } // drum lying down
  if (t === 'sx' || t === 'sy') { bakeAngle(g); const ax = t[1]; if (!deformOk(g, ax, a)) return null; deform(g, ax, a, [0, 0]); return g; }
  if (t === 'sq') { for (let i = 0; i < a; i++) { if (!deformOk(g, 'y', PRESS)) return i ? g : null; deform(g, 'y', PRESS, [0, 0]); } return g; }
  if (t === 'cut') {
    const an = a * Math.PI / 180, nx = -Math.sin(an), ny = Math.cos(an);
    const q = bounds(worldPolys(g)), cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2;
    const parts = cutGroup(g, nx, ny, nx * cx + ny * cy + b);
    if (!parts) return null;
    const side = (h) => { const m = centroid(worldPolys(h)); return nx * (m[0] - cx) + ny * (m[1] - cy) - b; };
    return parts.filter((h) => side(h) * c > 0).sort((h, k) => Math.abs(side(k)) - Math.abs(side(h)))[0] || null;
  }
  return null;
}

/** Move a loose group to where it would come to rest: at x, and y if given, otherwise let down from above. */
export function findSpot(bench, g, x, y) {
  const b = bounds(worldPolys(g, 0, 0));
  g.x = x - (b.x0 + b.x1) / 2;
  if (y === undefined) {
    g.y = bench.site.zone.y1 - b.y1;
    bench.drop(g);
    return bounds(worldPolys(g)).y1 <= bench.site.zone.y1 + 0.02;
  }
  g.y = y - b.y0;
  const s = bench.snap(g, g.x, g.y, 0.3);
  if (!s.ok) return false;
  g.x = s.x; g.y = s.y;
  if (!s.touch) bench.drop(g);
  return true;
}
export function placeAt(bench, g, x, y) { if (!findSpot(bench, g, x, y)) return false; bench.add(g); return true; }

export function buildRecipe(bench, r) {
  const made = [];
  for (const part of r.parts) {
    let g = makeGroup(part.m, 0, 0);
    for (const op of part.ops || []) { g = applyOp(g, op); if (!g) return null; }
    if (!placeAt(bench, g, part.x, part.y)) return null;
    made.push(g);
  }
  for (const [i, j] of r.welds || []) {
    if (made[i] === made[j]) continue;
    if (!bench.touching(made[i], made[j])) return null;
    const a = made[i], b = made[j];
    bench.weld(a, b);
    for (let k = 0; k < made.length; k++) if (made[k] === b) made[k] = a;
  }
  return bench.groups;
}

/** Seconds a practised person needs: used to rank recipes and pace the computer players. */
export const OP_TIME = { stamp: 1.6, place: 1.4, turn: 0.4, end: 1.2, sx: 1.9, sy: 1.9, sq: 0.9, cut: 2.4 };
export function recipeTime(r) {
  let t = 2;
  for (const p of r.parts) {
    t += OP_TIME.stamp + OP_TIME.place;
    for (const o of p.ops || []) t += OP_TIME[o[0]] * (o[0] === 'sq' || o[0] === 'turn' ? o[1] : 1);
  }
  return t + (r.welds?.length || 0) * (WELD_TIME + 1);
}
