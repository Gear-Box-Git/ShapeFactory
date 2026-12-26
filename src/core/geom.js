// Small convex-polygon toolkit. Points are [x, y]; polygons are counter-clockwise.

export function area(p) {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return s / 2;
}

export function centroid(polys) {
  let A = 0, X = 0, Y = 0;
  for (const p of polys) {
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const c = p[j][0] * p[i][1] - p[i][0] * p[j][1];
      A += c; X += (p[j][0] + p[i][0]) * c; Y += (p[j][1] + p[i][1]) * c;
    }
  }
  return A ? [X / (3 * A), Y / (3 * A)] : [0, 0];
}

export const totalArea = (polys) => polys.reduce((s, p) => s + area(p), 0);

export function bounds(polys) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of polys) for (const [x, y] of p) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/** Apply the affine map [a b; c d] p + [e f]. Keeps winding counter-clockwise. */
export function affine(poly, [a, b, c, d, e, f]) {
  const q = poly.map(([x, y]) => [a * x + b * y + e, c * x + d * y + f]);
  return a * d - b * c < 0 ? q.reverse() : q;
}

/** The part of a convex polygon where n.p <= d, or null. */
export function clip(poly, nx, ny, d) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dp = nx * p[0] + ny * p[1] - d, dq = nx * q[0] + ny * q[1] - d;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  const clean = out.filter((p, i) => {
    const q = out[(i + 1) % out.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.006;
  });
  return clean.length >= 3 && area(clean) > 0.0015 ? clean : null;
}

/** Largest separation over both polygons' edge normals. Negative means they overlap by that depth. */
export function separation(A, B) {
  let best = -1e9;
  for (let k = 0; k < 2; k++) {
    const P = k ? B : A, Q = k ? A : B;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      let nx = q[1] - p[1], ny = p[0] - q[0];
      const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      let m = 1e9;
      for (const r of Q) { const s = nx * (r[0] - p[0]) + ny * (r[1] - p[1]); if (s < m) m = s; }
      if (m > best) best = m;
    }
  }
  return best;
}

const box = (p) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const v of p) { if (v[0] < a) a = v[0]; if (v[0] > c) c = v[0]; if (v[1] < b) b = v[1]; if (v[1] > d) d = v[1]; } return [a, b, c, d]; };
export function setSeparation(As, Bs, stopBelow = -1e9) {
  let m = 1e9;
  const boxes = Bs.map(box);
  for (const a of As) { const A = box(a); for (let i = 0; i < Bs.length; i++) {
    const b = Bs[i], B = boxes[i];
    // boxes this far apart cannot beat the best so far, so skip the exact test
    const gap = Math.max(A[0] - B[2], B[0] - A[2], A[1] - B[3], B[1] - A[3]);
    if (gap > 0 && (gap >= m || gap > 0.3)) { if (gap < m) m = gap; continue; }
    const s = separation(a, b);
    if (s < m) { m = s; if (m < stopBelow) return m; }
  } }
  return m;
}

export function inside(poly, x, y, tol = 0) {
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const nx = q[1] - p[1], ny = p[0] - q[0], l = Math.hypot(nx, ny) || 1;
    if ((nx * (x - p[0]) + ny * (y - p[1])) / l > tol) return false;
  }
  return true;
}
export const insideAny = (polys, x, y, tol = 0) => polys.some((p) => inside(p, x, y, tol));

export const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Seeded random numbers, so that every bench gets exactly the same challenge. */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (a, b) => a + (b - a) * next();
  next.pick = (a) => a[Math.floor(next() * a.length)];
  return next;
}
