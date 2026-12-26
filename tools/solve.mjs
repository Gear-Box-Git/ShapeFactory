// Proves the order book: for every order (and every version of it) find builds that use a
// single mould and pass, including with slightly shaky placement. Any order that one mould can
// solve is solvable with any set of moulds containing it, so 6/6 here covers every situation.
//   node tools/solve.mjs            search everything and write src/core/recipes.json
//   node tools/solve.mjs bridge     only report one order
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOULD_IDS, localPolys, makeGroup } from '../src/core/shapes.js';
import { ORDERS, orderById, makeSite } from '../src/core/orders.js';
import { applyOp, recipeTime } from '../src/core/recipes.js';
import { bounds, rng } from '../src/core/geom.js';
import { tryRecipe } from './lib.mjs';

const FLAT = {
  cube: [], drum: [],
  ball: [['cut', 0, -0.32, 1], ['cut', 0, 0.26, -1]],
  wedge: [['turn', 5], ['cut', 0, 0.06, -1]],
  cone: [['cut', 0, 0.05, -1]],
  ring: [['cut', 0, -0.42, 1], ['cut', 0, 0.38, -1]],
};
const HALF = { cube: [], drum: [], ball: [['cut', 0, 0, -1]], wedge: [], cone: [['cut', 0, 0.2, -1]], ring: [['cut', 0, 0, 1]] };
const shapeOf = (m, ops) => { let g = makeGroup(m, 0, 0); for (const o of ops) { g = applyOp(g, o); if (!g) return null; } return g; };
/** Ops that take a mould to roughly w by h. */
function fit(m, w, h, style = 'flat') {
  const ops = [...(style === 'flat' ? FLAT : style === 'half' ? HALF : {})[m] || []];
  const g = shapeOf(m, ops); if (!g) return null;
  const b = bounds(localPolys(g));
  const lw = Math.log(w / b.w), lh = Math.log(h / b.h);
  const s = Math.exp((4 * lw + 2 * lh) / 3), t = Math.exp((4 * lh + 2 * lw) / 3);
  if (t < 0.8) ops.push(['sq', Math.max(1, Math.round(Math.log(t) / Math.log(0.6)))]);
  if (s > 1.06) ops.push(['sx', +s.toFixed(2)]);
  if (t > 1.06) ops.push(['sy', +t.toFixed(2)]);
  const f = shapeOf(m, ops); if (!f) return null;
  const c = bounds(localPolys(f));
  return { m, ops, w: c.w, h: c.h };
}

/** Two copies that nest into a block: one as it comes, one upside down on top. */
function pair(m, w, h) {
  const a = fit(m, w, h, m === 'cone' ? 'flat' : 'raw'); if (!a) return null;
  return [a, { ...a, ops: [...a.ops, ['turn', 4]] }];
}
const flip = (p) => p && { ...p, ops: [...p.ops, ['turn', 4]] };
const roof = (m) => m === 'wedge' ? { m, ops: [['turn', 5]], w: 1.556, h: 0.778 } : null;

const T = {
  bridge(m, r) {
    const parts = [], st = r.pick(['flat', 'flat', 'raw', 'half']);
    const kind = r();
    if (m === 'wedge' && r() < 0.5) { const q = pair(m, r.range(3.5, 3.95), 0.5); return q && q[0].w < 3.98 ? { parts: [{ ...q[0], x: 0, y: 1.5 }, { ...q[1], x: 0 }], welds: [[0, 1]] } : null; }
    if (kind < 0.7) {
      const n = r.pick([0, 0, 0, 1, 2]);
      for (let i = 0; i < n; i++) { const p = fit(m, r.range(0.6, 1.2), 1.45, r.pick(['flat', 'raw'])); if (!p || p.h > 1.6) return null; parts.push({ ...p, x: n === 1 ? 0 : i ? 0.7 : -0.7 }); }
      let s = fit(m, r.range(3.5, 3.95), 0.5, st); if (!s || s.w > 3.98) return null;
      if ((m === 'cone' || m === 'wedge') && r() < 0.6) s = flip(s);
      parts.push({ ...s, x: 0, y: 1.5 });
    } else {
      const n = r.pick([3, 4, 5]);
      for (let i = 0; i < n; i++) { const p = fit(m, 3.9 / n, 1.98, st); if (!p || p.w > 4 / n || p.h > 2.12) return null; parts.push({ ...p, x: -2 + 4 * (i + 0.5) / n }); }
    }
    return { parts };
  },
  bell(m, r) {
    const parts = [], st = r.pick(['flat', 'flat', 'raw']); let y = 0;
    if (r() < 0.6) { const f = fit(m, r.range(1.3, 2.8), r.range(0.3, 0.8), st); if (!f) return null; parts.push({ ...f, x: 0 }); y = f.h; }
    const k = r.pick([1, 2, 3, 4]);
    for (let i = 0; i < k; i++) { const p = fit(m, r.range(0.6, 1.3), (5.15 - y) / k, st); if (!p) return null; parts.push({ ...p, x: 0 }); }
    return { parts, welds: r() < 0.7 ? parts.slice(1).map((_, i) => [i, i + 1]) : [] };
  },
  hole(m, r, v) {
    const q = () => r.pick(['flat', 'raw', 'half']);
    let parts;
    if (m === 'wedge' && r() < 0.85) {
      const P = (w, h, x) => { const a = pair(m, w, h); return a ? a.map((p) => [p, x]) : [[null]]; };
      if (v === 0) parts = [...P(r.range(0.9, 1.15), r.range(1.05, 1.15), 0), ...(r() < 0.3 ? [[roof(m), 0]] : [[fit(m, r.range(0.95, 1.3), r.range(1, 1.3), 'raw'), 0], [null, 0]])];
      if (v === 0 && !parts.at(-1)[0] && parts.at(-2)[0]) { const p = parts.at(-2)[0]; parts.at(-2)[1] = p.w / 2; parts.at(-1)[0] = { ...p, ops: [['turn', 2], ...p.ops] }; parts.at(-1)[1] = -p.w / 2; }
      else if (v === 1) parts = [...P(r.range(2.1, 2.75), r.range(0.8, 1.15), 0), [fit(m, r.range(0.9, 1.35), r.range(0.9, 1.3), 'raw'), -0.7]];
      else parts = [...P(r.range(0.8, 1.1), r.range(1.08, 1.16), 0), ...P(r.range(2.2, 3.1), r.range(0.5, 0.85), 0)];
      if (parts.some((p) => !p[0])) return null;
      return { parts: parts.map(([p, x]) => ({ ...p, x })), welds: parts.slice(1).map((_, i) => [i, i + 1]) };
    } else if (v === 0) parts = [[fit(m, r.range(0.9, 1.2), r.range(1.05, 1.22), q()), 0], [fit(m, r.range(1.5, 2.6), r.range(0.7, 1.3), q()), 0]];
    else if (v === 1) parts = [[fit(m, r.range(2.1, 2.75), r.range(0.9, 1.2), q()), 0], [fit(m, r.range(0.9, 1.35), r.range(0.8, 1.3), q()), -0.7]];
    else parts = [[fit(m, r.range(0.8, 1.15), r.range(1.08, 1.2), q()), 0], [fit(m, r.range(2.2, 3.15), r.range(0.5, 0.9), q()), 0]];
    if (parts.some((p) => !p[0])) return null;
    return { parts: parts.map(([p, x]) => ({ ...p, x })), welds: r() < 0.5 ? [[0, 1]] : [] };
  },
  elephant(m, r) {
    const st = r.pick(['flat', 'flat', 'raw', 'half']), k = r.pick([1, 1, 2]), d = r.range(0.6, 1.2), parts = [];
    for (let i = 0; i < k; i++) for (const x of [-d, d]) { const p = fit(m, r.range(0.7, 1.4), r.range(0.95, 1.3) / k, st); if (!p) return null; parts.push({ ...p, x }); }
    return { parts, welds: k === 2 && r() < 0.6 ? [[0, 2], [1, 3]] : [] };
  },
  roll(m, r) {
    const st = r.pick(['flat', 'raw', 'half', 'raw']);
    const p = fit(m, r.range(0.6, 1.5), r.range(0.6, 1.5), st); if (!p) return null;
    if (r() < 0.3) p.ops.push(['turn', r.pick([1, 2, 3])]);
    const parts = [{ ...p, x: r.range(-4.9, -4.5) }];
    if (r() < 0.4) { parts.push({ ...p, x: parts[0].x }); return { parts, welds: [[0, 1]] }; }
    return { parts };
  },
  afloat(m, r) {
    const b = fit(m, r.range(1.8, 3.3), r.range(0.22, 0.6), r.pick(['flat', 'raw', 'half'])); if (!b) return null;
    const parts = [{ ...b, x: -3.3 }];
    if (r() < 0.6) { for (const s of [-1, 1]) { const w = fit(m, 0.45, r.range(0.4, 0.7), 'raw'); if (!w) return null; parts.push({ ...w, x: -3.3 + s * (b.w / 2 - w.w / 2 - 0.05) }); } return { parts, welds: [[0, 1], [0, 2]] }; }
    return { parts };
  },
  rain(m, r) {
    if (r() < 0.3) { // a bowl cut from one piece, open side up
      const parts = [{ m, ops: [['sx', +r.range(1.2, 2.6).toFixed(2)], ['cut', 0, r.range(-0.05, 0.15), -1]], x: 0 }];
      return m === 'ring' ? { parts } : null;
    }
    const b = fit(m, r.range(1.5, 3.2), r.range(0.22, 0.5), r.pick(['flat', 'raw'])); if (!b) return null;
    const parts = [{ ...b, x: 0 }], k = r.pick([1, 1, 2]), welds = [], hh = r.range(0.5, 1.2);
    for (let i = 0; i < k; i++) for (const s of [-1, 1]) { const w = fit(m, r.range(0.35, 0.8), hh, r.pick(['flat', 'raw'])); if (!w) return null; parts.push({ ...w, x: s * Math.min(2.25 - w.w / 2, b.w / 2 - w.w * 0.35) }); welds.push([i ? parts.length - 3 : 0, parts.length - 1]); }
    return { parts, welds: r() < 0.7 ? welds : [] };
  },
  key(m, r, v) {
    const n = makeSite(orderById('key'), 1, v).notches;
    if (m === 'wedge') {
      const parts = [], welds = [];
      for (const [x, h] of n) { const q = pair(m, h < 0.7 ? 1.42 : r.range(0.7, 1.1), h * r.range(0.95, 1.15)); if (!q || !q[0].ops) return null; q.forEach((p) => parts.push({ ...p, x })); if (q[1] && r() < 0.4) welds.push([parts.length - 2, parts.length - 1]); }
      return parts.every((p) => p.w < 1.49) ? { parts, welds } : null;
    }
    const parts = n.map(([x, h]) => { const p = fit(m, r.range(0.6, 1.45), h * r.range(0.9, 1.15), r.pick(['flat', 'raw', 'half'])); return p && { ...p, x }; });
    return parts.every((p) => p && p.w < 1.49) ? { parts } : null;
  },
  wind(m, r) {
    const st = r.pick(['flat', 'raw', 'half']);
    if (r() < 0.45) { const b = fit(m, r.range(1.6, 3), r.range(0.3, 0.7), st); if (!b) return null; const c = fit(m, r.range(0.4, 0.9), 1.6 - b.h, st); return c && { parts: [{ ...b, x: 0 }, { ...c, x: r.pick([0, 0.4, -0.4]) }], welds: [[0, 1]] }; }
    if (m === 'cone' && r() < 0.7) { const k = r.pick([2, 3, 4]), a = fit(m, r.range(0.6, 1.2), 1.58, 'raw'); return a && { parts: Array.from({ length: k }, (_, i) => ({ ...(i % 2 ? flip(a) : a), x: (i - (k - 1) / 2) * a.w * 0.56 })), welds: Array.from({ length: k - 1 }, (_, i) => [i, i + 1]) }; }
    if (m === 'cone' && r() < 0.6) { const b = fit(m, r.range(1.8, 3), r.range(0.3, 0.7), 'raw'), c = b && fit(m, r.range(0.7, 1.1), r.range(1.3, 1.6), 'raw'); return c && { parts: [{ ...b, x: 0 }, { ...c, x: -b.w * 0.27 }, { ...c, x: b.w * 0.27 }], welds: [[0, 1], [0, 2]] }; }
    const w = r.range(0.6, 1.4), a = fit(m, w, 1.58, st); if (!a) return null;
    return r() < 0.3 ? { parts: [{ ...a, x: 0 }] } : { parts: [{ ...a, x: -a.w / 2 }, { ...a, x: a.w / 2 }], welds: [[0, 1]] };
  },
  pins(m, r) {
    const p = fit(m, r.range(0.7, 1.9), r.range(0.5, 1.6), r.pick(['flat', 'raw', 'half'])); if (!p) return null;
    if (m === 'drum' && r() < 0.5) { p.ops = [['end', 1]]; p.w = 0.92; }
    const parts = [{ ...p, x: -3.9 }], k = r.pick([0, 0, 1, 2]);
    for (let i = 0; i < k; i++) parts.push({ ...p, x: -3.9 });
    if (r() < 0.3) { const l = p.w / 2; if (l * 4 < 1.95) { parts.length = 0; parts.push({ ...p, x: -3.9 - l }, { ...p, x: -3.9 + l }); } }
    return { parts, welds: parts.slice(1).map((_, i) => [i, i + 1]) };
  },
};
const tidy = (r) => ({ parts: r.parts.map((p) => ({ m: p.m, ...(p.ops.length ? { ops: p.ops } : {}), x: +p.x.toFixed(2), ...(p.y !== undefined ? { y: p.y } : {}) })), ...(r.welds?.length ? { welds: r.welds } : {}) });

export function solveOne(id, v, m, tries = 700, want = 3) {
  const r = rng(7 + v * 31 + MOULD_IDS.indexOf(m) * 101), found = []; let n = 0, single = 0;
  const why = {};
  for (; n < tries && found.length < want * 4; n++) {
    const raw = T[id](m, r, v); if (!raw) continue;
    const c = tidy(raw), o = tryRecipe(id, v, c);
    if (!o.pass) { const y = o.why.replace(/\d+/, 'N'); why[y] = (why[y] || 0) + 1; continue; }
    if (!(id === 'hole' ? [0.04, -0.04] : [0.04, -0.04, 0.09]).every((d) => tryRecipe(id, v, c, d).pass)) { why.shaky = (why.shaky || 0) + 1; continue; }
    found.push({ ...c, t: +recipeTime(c).toFixed(1), w: +o.mass.toFixed(2) });
  }
  found.sort((a, b) => a.t - b.t);
  return { found: found.slice(0, want), n, hits: found.length, why, single };
}

const me = fileURLToPath(import.meta.url);
if (process.argv[1] === me) {
  const [, , id, flag] = process.argv;
  if (id) {
    const o = orderById(id), out = {};
    for (let v = 0; v < (o.variants || 1); v++) for (const m of MOULD_IDS) {
      const s = solveOne(id, v, m); out[`${id}:${v}:${m}`] = s.found;
      console.error(`${id}:${v} ${m.padEnd(6)} ${s.found.length ? 'ok  ' : 'NONE'} hit ${s.hits}/${s.n}  fastest ${s.found[0]?.t ?? '-'}s ${s.found[0]?.parts.length ?? '-'}pc ${s.found[0]?.w ?? ''}kg  ${JSON.stringify(s.why)}`);
    }
    if (flag === '--json') console.log(JSON.stringify(out));
  } else {
    const all = {}, queue = ORDERS.map((o) => o.id);
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (queue.length) {
        const q = queue.shift();
        await new Promise((ok, no) => execFile(process.execPath, [me, q, '--json'], { maxBuffer: 1e8 }, (e, so, se) => { if (e) return no(e); process.stderr.write(se); Object.assign(all, JSON.parse(so)); ok(); }));
      }
    }));
    const keys = Object.keys(all).sort(), missing = keys.filter((k) => !all[k].length);
    writeFileSync(new URL('../src/core/recipes.json', import.meta.url), '{\n' + keys.map((k) => ` ${JSON.stringify(k)}: ${JSON.stringify(all[k])}`).join(',\n') + '\n}\n');
    console.error(missing.length ? `UNSOLVED: ${missing.join(', ')}` : `All ${keys.length} order and mould pairs solved.`);
  }
}
