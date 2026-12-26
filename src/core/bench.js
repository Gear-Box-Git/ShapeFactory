// A player's workbench: everything you can do to pieces while building.
// The same code serves people, computer opponents and the order checker.
import { bounds, insideAny, inside, separation, setSeparation } from './geom.js';
import {
  LIMITS, bakeAngle, buildMass, cloneGroup, cutGroup, deform, deformOk, favouriteMould, makeGroup, outline, turnGroup, weldGroups, worldPolys,
} from './shapes.js';

const TOUCH = 0.035;      // closer than this counts as touching
const SLOP = 0.012;       // overlap we forgive
const REACH = 0.55;       // how far a piece will jump to snap
export const WELD_TIME = 2;
export const PRESS = 0.6; // one squash takes the height to 60%

export class Bench {
  constructor(site, { live = null } = {}) {
    this.site = site;
    this.live = live;       // a running Lane when building and physics happen together
    this.groups = [];
    this.held = null;
    this.home = null;       // where the held piece came from
    this.history = [];
    this.onEvent = () => {};
  }

  // ---- looking things up -------------------------------------------------
  get mass() { return buildMass(this.all()); }
  get favourite() { return favouriteMould(this.groups); }
  all() { return this.held ? [...this.groups, this.held] : this.groups; }
  pieceCount() { return this.all().reduce((n, g) => n + g.pieces.length, 0); }
  obstacles(skip) {
    const out = this.site.solids.slice();
    for (const g of this.groups) if (g !== skip) out.push(...worldPolys(g));
    if (this.live) out.push(...this.live.blockers());
    return out;
  }
  /** The group under a point, forgiving near misses. */
  pick(x, y) {
    let best = null, d = 0.3;
    for (const g of this.groups) for (const p of worldPolys(g)) {
      const s = separation(p, [[x - 0.01, y - 0.01], [x + 0.01, y - 0.01], [x, y + 0.01]]);
      if (s < d) { d = s; best = g; }
    }
    return best;
  }

  // ---- undo --------------------------------------------------------------
  save() {
    if (this.live) return;
    this.history.push(this.groups.map(cloneGroup));
    if (this.history.length > 40) this.history.shift();
  }
  undo() {
    if (this.held) { this.cancelHold(); return true; }
    if (this.live || !this.history.length) return false;
    this.groups = this.history.pop();
    this.onEvent('undo');
    return true;
  }
  nope(why) { this.onEvent('nope', { why }); return false; }
  clear() { this.save(); if (this.live) this.groups.forEach((g) => this.live.remove(g)); this.groups = []; this.held = null; }

  // ---- holding and placing ----------------------------------------------
  stamp(mould, x, y) {
    if (this.held) this.cancelHold(true);
    if (this.pieceCount() >= LIMITS.pieces) { this.onEvent('full'); return null; }
    this.held = makeGroup(mould, x, y);
    this.home = null;
    this.onEvent('stamp', { mould });
    this.moveHeld(x, y);
    return this.held;
  }
  grab(g, x = g.x, y = g.y) {
    if (!g || this.held || !this.groups.includes(g)) return false;
    this.home = cloneGroup(g);
    if (!this.live) this.save();
    this.groups.splice(this.groups.indexOf(g), 1);
    this.live?.remove(g);
    if (this.live) { const q = Math.PI / 4; g.a = Math.abs(g.a / q - Math.round(g.a / q)) < 0.25 ? Math.round(g.a / q) * q : g.a; }
    this.held = g;
    this.grip = [x - g.x, y - g.y];
    this.onEvent('grab');
    this.moveHeld(x, y);
    return true;
  }
  moveHeld(x, y) {
    if (!this.held) return;
    const [gx, gy] = this.grip || [0, 0];
    const s = this.snap(this.held, x - gx, y - gy);
    this.held.x = s.x; this.held.y = s.y;
    this.fit = s;
  }
  place() {
    const g = this.held;
    if (!g) return false;
    if (!this.fit?.ok) return this.nope('No room there');
    const fall = this.fall(g);
    if (!this.fit.touch || fall < 0.7) this.drop(g);
    const hangs = this.fit.touch && fall >= 0.7;
    if (!this.home && !this.live) this.save();
    this.add(g);
    this.held = null; this.home = null; this.grip = null;
    this.onEvent('place', { g, hangs });
    return true;
  }
  add(g) { this.groups.push(g); this.live?.add(g); }
  cancelHold(silent) {
    const g = this.held;
    this.held = null; this.grip = null;
    if (this.home) { this.add(this.home); if (!this.live) this.history.pop(); }
    this.home = null;
    if (g && !silent) this.onEvent('undo');
  }
  /** Throw the held piece (or the one given) back in the bin. */
  bin(g = this.held) {
    if (!g || (g !== this.held && !this.groups.includes(g))) return false;
    if (g === this.held) { this.held = null; this.home = null; this.grip = null; }
    else { this.save(); this.groups.splice(this.groups.indexOf(g), 1); this.live?.remove(g); }
    this.onEvent('bin');
    return true;
  }
  turn(dir = 1, g = this.held) {
    if (!g || (g !== this.held && !this.groups.includes(g))) return false;
    if (g === this.held) {
      const [gx, gy] = this.grip || [0, 0];
      turnGroup(g, dir);
      this.moveHeld(g.x + gx, g.y + gy);
    } else {
      this.save();
      const before = cloneGroup(g), b0 = bounds(worldPolys(g));
      turnGroup(g, dir);
      const b1 = bounds(worldPolys(g));
      g.y += b0.y0 - b1.y0; // keep its feet where they were
      if (!this.resolve(g)) return this.revert(g, before);
    }
    this.onEvent('turn');
    return true;
  }

  // ---- snapping ----------------------------------------------------------
  clampToZone(polys, x, y) {
    const b = bounds(polys), z = this.site.zone;
    return [
      b.w > z.x1 - z.x0 ? (z.x0 + z.x1 - b.x0 - b.x1) / 2 : Math.max(z.x0 - b.x0, Math.min(z.x1 - b.x1, x)),
      Math.max(z.y0 - b.y0, Math.min(z.y1 - b.y1, y)),
    ];
  }

  /** Best resting place near (x, y): flush against neighbours, corners lined up, never overlapping. */
  snap(g, x, y, reach = REACH) {
    const base = worldPolys(g, 0, 0);
    const [tx, ty] = this.clampToZone(base, x, y);
    const near = [];
    const bb = bounds(base), pad = reach + 0.1;
    for (const p of this.obstacles(g)) {
      const b = bounds([p]);
      if (b.x0 < tx + bb.x1 + pad && b.x1 > tx + bb.x0 - pad && b.y0 < ty + bb.y1 + pad && b.y1 > ty + bb.y0 - pad) near.push(p);
    }
    const held = base.map((p) => p.map(([u, v]) => [u + tx, v + ty]));
    const free = !near.length || setSeparation(held, near, -SLOP) >= -SLOP;
    const cand = [];
    const push = (dx, dy, bonus) => { const l = Math.hypot(dx, dy); if (l < reach) cand.push([l - bonus, dx, dy]); };
    // snap outline to outline; near misses are found by projecting corners onto edges
    const far = reach + 0.05, lim = [tx + bb.x0 - far, ty + bb.y0 - far, tx + bb.x1 + far, ty + bb.y1 + far];
    const ca = Math.cos(g.a), sa = Math.sin(g.a);
    const H = outline(g).map((e) => e.map(([u, v]) => [tx + ca * u - sa * v, ty + sa * u + ca * v]));
    const T = this.edges(g).filter(([a, b]) => Math.max(a[0], b[0]) > lim[0] && Math.min(a[0], b[0]) < lim[2] && Math.max(a[1], b[1]) > lim[1] && Math.min(a[1], b[1]) < lim[3]);
    const HL = H.map(unit), TL = T.map(unit);
    for (let i = 0; i < H.length; i++) for (let j = 0; j < T.length; j++) {
      const [h, h2] = H[i], [t, t2] = T[j], [fx, fy, hl] = HL[i], [ex, ey, tl] = TL[j];
      push(t[0] - h[0], t[1] - h[1], T[j].piece ? 0.28 : 0.1); // corners of another piece pull hardest
      const s = (h[0] - t[0]) * ey - (h[1] - t[1]) * ex;               // distance outside edge t
      push(-s * ey, s * ex, 0);
      const q = (t[0] - h[0]) * fy - (t[1] - h[1]) * fx;
      push(q * fy, -q * fx, 0);
      if (ex * fx + ey * fy < -0.995 && tl > 0.3 && hl > 0.3) push((t[0] + t2[0] - h[0] - h2[0]) / 2, (t[1] + t2[1] - h[1] - h2[1]) / 2, 0.16); // facing edges: also try centring
    }
    cand.sort((a, b) => a[0] - b[0]);
    const z = this.site.zone;
    let tries = 0, last = null;
    for (const [, dx, dy] of cand) {
      if (last && Math.abs(last[0] - dx) < 1e-4 && Math.abs(last[1] - dy) < 1e-4) continue;
      last = [dx, dy];
      if (tx + dx + bb.x0 < z.x0 - 0.02 || tx + dx + bb.x1 > z.x1 + 0.02 || ty + dy + bb.y1 > z.y1 + 0.02) continue;
      if (++tries > 60) break;
      const moved = held.map((p) => p.map(([u, v]) => [u + dx, v + dy]));
      const sep = setSeparation(moved, near, -SLOP);
      if (sep >= -SLOP && sep < TOUCH) return { x: tx + dx, y: ty + dy, ok: true, touch: true };
    }
    if (free) return { x: tx, y: ty, ok: true, touch: false };
    if (reach < 1.5) return this.snap(g, x, y, 1.6);
    for (let up = 0.1; up < 6; up += 0.1) {                             // last resort: lift it clear
      const moved = base.map((p) => p.map(([u, v]) => [u + tx, v + ty + up]));
      if (ty + up + bb.y1 > z.y1) break;
      if (setSeparation(moved, this.obstacles(g), -SLOP) >= -SLOP) return { x: tx, y: ty + up, ok: true, touch: false };
    }
    return { x: tx, y: ty, ok: false, touch: false };
  }

  /** Outline edges of everything a piece could snap to. */
  edges(skip) {
    const out = [];
    const polys = this.live ? [...this.site.solids, ...this.live.blockers()] : this.site.solids;
    for (const p of polys) for (let i = 0; i < p.length; i++) out.push([p[i], p[(i + 1) % p.length]]);
    for (const g of this.groups) if (g !== skip) {
      const c = Math.cos(g.a), s = Math.sin(g.a);
      for (const e of outline(g)) { const w = e.map(([u, v]) => [g.x + c * u - s * v, g.y + s * u + c * v]); w.piece = true; out.push(w); }
    }
    return out;
  }
  /** How far a piece would fall if let go here. */
  fall(g) { const y = g.y; this.drop(g); const d = y - g.y; g.y = y; return d; }

  drop(g) {
    const obs = this.obstacles(g);
    const base = worldPolys(g, g.x, 0);
    const hits = (y) => setSeparation(base.map((p) => p.map(([u, v]) => [u, v + y])), obs, -0.004) < -0.004;
    let y = g.y;
    const floor = this.site.zone.y0 - 1;
    while (y > floor && !hits(y - 0.05)) y -= 0.05;
    let a = y - 0.05, b = y;
    for (let i = 0; i < 8; i++) { const m = (a + b) / 2; if (hits(m)) a = m; else b = m; }
    g.y = b;
  }

  /** After a change of shape, make room if it now overlaps something. */
  resolve(g) {
    const obs = this.obstacles(g);
    const z = this.site.zone, b = bounds(worldPolys(g));
    const inZone = b.x0 >= z.x0 - 0.02 && b.x1 <= z.x1 + 0.02 && b.y1 <= z.y1 + 0.02;
    if (!inZone || setSeparation(worldPolys(g), obs, -SLOP) < -SLOP) {
      const s = this.snap(g, g.x, g.y);
      if (!s.ok) return false;
      g.x = s.x; g.y = s.y;
    }
    if (this.fall(g) < 0.7) this.drop(g);
    this.changed(g);
    return true;
  }
  revert(g, before) { this.copyInto(g, before); this.history.pop(); return this.nope('No room to do that here'); }
  changed(g) { if (this.live && g !== this.held) { this.live.remove(g); this.live.add(g); } }

  // ---- stretch -----------------------------------------------------------
  beginStretch(g, x, y) {
    if (!g) return false;
    this.save();
    this.pull = { g, base: cloneGroup(g), x, y, axis: null, s: 1 };
    if (this.live) { this.live.remove(g); bakeAngle(this.pull.base); }
    return true;
  }
  stretchTo(x, y) {
    const P = this.pull;
    if (!P) return;
    const dx = x - P.x, dy = y - P.y;
    if (!P.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 0.18) { P.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; }
    if (!P.axis) return;
    const b = bounds(worldPolys(P.base));
    const pull = P.axis === 'x' ? Math.abs(dx) * 2 : Math.abs(dy);
    const want = 1 + pull / (P.axis === 'x' ? b.w : b.h);
    const dir = Math.sign(P.axis === 'x' ? dx : dy);
    const r = this.fitStretch(P.base, P.axis, want, dir);
    this.copyInto(P.g, r.g);
    P.s = r.s;
    this.onEvent('stretching', { s: r.s, max: r.stopped });
  }
  endStretch() {
    const P = this.pull; this.pull = null;
    if (!P) return false;
    if (P.s < 1.02) { this.copyInto(P.g, P.base); this.history.pop(); this.live?.add(P.g); if (P.axis) this.nope('That is as thin as it goes'); return false; }
    this.live?.add(P.g);
    this.onEvent('stretched');
    return true;
  }
  /** Grow as far as asked, stopping neatly when both ends meet something. */
  fitStretch(base, axis, want, dir = 1) {
    const obs = this.obstacles(this.pull?.g ?? base);
    const z = this.site.zone;
    let good = { g: base, s: 1 }, stopped = false;
    const L = axis === 'x' ? bounds(worldPolys(base)).w : bounds(worldPolys(base)).h;
    const step = 0.04 / L;
    const slides = axis === 'x' ? [0, 0.5, -0.5, 0.25, -0.25] : [0];
    for (let s = Math.min(want, 1 + step); ; s = Math.min(want, s + step)) {
      let ok = null;
      if (deformOk(base, axis, s)) {
        for (const k of slides) {
          const c = cloneGroup(base);
          deform(c, axis, s, axis === 'x' ? [0, -1] : [0, dir < 0 ? 1 : -1]);
          // slide relative to the last good spot, so it creeps away from a wall
          if (axis === 'x') c.x += (good.shift || 0) + k * (s - good.s) * L;
          const p = worldPolys(c), b = bounds(p);
          if (b.x0 < z.x0 - 0.02 || b.x1 > z.x1 + 0.02 || b.y1 > z.y1 + 0.02) continue;
          if (setSeparation(p, obs, -SLOP) < -SLOP) continue;
          ok = { g: c, s, shift: (good.shift || 0) + k * (s - good.s) * L }; break;
        }
      }
      if (!ok) {
        stopped = true;
        // ease back from whatever stopped it, so a slab is a snug fit and not a wedge under pressure
        const back = good.s - 0.05 / L;
        if (back > 1 && deformOk(base, axis, s)) { const c = cloneGroup(base); deform(c, axis, back, axis === 'x' ? [0, -1] : [0, dir < 0 ? 1 : -1]); if (axis === 'x') c.x += good.shift || 0; good = { g: c, s: back }; }
        break;
      }
      good = ok;
      if (s >= want) break;
    }
    return { ...good, stopped };
  }
  copyInto(g, from) {
    const c = cloneGroup(from);
    g.x = c.x; g.y = c.y; g.a = c.a; g.pieces = c.pieces; g.rev++;
    for (const p of g.pieces) p.rev = ++revs;
  }

  // ---- squash ------------------------------------------------------------
  squash(g) {
    if (!g || !deformOk(g, 'y', PRESS)) return this.nope('That is as flat as it goes');
    this.save();
    const L = bounds(worldPolys(g)).w, obs = this.obstacles(g);
    const base = cloneGroup(g);
    deform(g, 'y', PRESS, [0, -1]);
    const x = g.x, grow = L * (1 / Math.sqrt(PRESS) - 1) / 2;
    for (const k of [0, 1, -1]) { g.x = x + k * grow; if (setSeparation(worldPolys(g), obs, -SLOP) >= -SLOP) break; g.x = x; }
    if (!this.resolve(g)) return this.revert(g, base);
    this.onEvent('squash', { g, base });
    return true;
  }

  // ---- cut ---------------------------------------------------------------
  /** Slice through (x, y) at the given angle, measured from horizontal. */
  cut(g, x, y, angle) {
    if (!g) return null;
    if (this.pieceCount() >= LIMITS.pieces) { this.onEvent('full'); return null; }
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    const parts = cutGroup(g, nx, ny, nx * x + ny * y);
    if (!parts) { this.nope('Nothing to cut there'); return null; }
    if (this.pieceCount() - g.pieces.length + parts.reduce((n, p) => n + p.pieces.length, 0) > LIMITS.pieces) { this.onEvent('full'); return null; }
    this.save();
    this.groups.splice(this.groups.indexOf(g), 1);
    this.live?.remove(g);
    for (const p of parts) this.add(p);
    this.onEvent('cut', { x, y, angle });
    return parts;
  }

  // ---- weld --------------------------------------------------------------
  /** The joint nearest to a point: two touching groups and where they meet. */
  joint(x, y) {
    let best = null, d = 1.1;
    const W = this.groups.map((g) => worldPolys(g)), B = W.map((w) => bounds(w));
    for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) {
      if (!close(B[i], B[j], 0.06)) continue;
      for (const p of W[i]) for (const q of W[j]) {
        if (!close(bounds([p]), bounds([q]), 0.06) || separation(p, q) > TOUCH + 0.015) continue;
        const pts = [...p.filter((v) => inside(q, v[0], v[1], 0.06)), ...q.filter((v) => inside(p, v[0], v[1], 0.06))];
        if (!pts.length) continue;
        const cx = pts.reduce((s, v) => s + v[0], 0) / pts.length, cy = pts.reduce((s, v) => s + v[1], 0) / pts.length;
        const l = Math.hypot(cx - x, cy - y);
        if (l < d) { d = l; best = { a: this.groups[i], b: this.groups[j], x: cx, y: cy }; }
      }
    }
    return best;
  }
  touching(a, b) { return setSeparation(worldPolys(a), worldPolys(b)) < 0.06; }
  weld(a, b) {
    if (!this.groups.includes(a) || !this.groups.includes(b) || a === b) return false;
    this.save();
    this.live?.remove(a); this.live?.remove(b);
    this.groups.splice(this.groups.indexOf(b), 1);
    weldGroups(a, b);
    this.live?.add(a);
    this.onEvent('welded', { g: a });
    return true;
  }
  contains(g, x, y) { return insideAny(worldPolys(g), x, y, 0.02); }
}
let revs = 1e6;
const close = (a, b, d) => a.x0 < b.x1 + d && b.x0 < a.x1 + d && a.y0 < b.y1 + d && b.y0 < a.y1 + d;
const unit = ([a, b]) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l, l]; };
