// One player's test lane: a physics world with the order's scenery, the player's build,
// and whatever is about to be unkind to it. All lanes are stepped together.
import { Box, Circle, Polygon, Settings, Vec2, World } from 'planck';
import { area, bounds, clip, totalArea } from './geom.js';
import { cutGroup, groupMass, localPolys } from './shapes.js';

Settings.maxPolygonVertices = 24;
export const STEP = 1 / 120;
export const G = 10;

// How much bending a piece takes before it snaps. Thickness counts squared, so long and thin is weak.
const TOUGHNESS = 420;
const BUCKLE = 2600;

export class Lane {
  constructor(order, site, { live = false, seed = 1 } = {}) {
    this.order = order; this.site = site; this.live = live; this.seed = seed;
    this.world = new World({ gravity: Vec2(0, -G) });
    this.t = 0; this.acc = 0;
    this.bodies = new Map();      // group -> body
    this.groups = [];
    this.actors = [];             // things the view draws: {kind, body|x,y,a, ...}
    this.events = [];
    this.result = null;           // {pass, why}
    this.data = {};
    this.ground = this.world.createBody();
    // the lift under a raft is a moving body during the test, so it is not part of the fixed scenery
    this.statics = site.solids.filter((p) => p !== site.lift).map((p) => this.ground.createFixture({ shape: Polygon(p.map(V)), friction: site.friction ?? 0.6 }));
    this.world.on('post-solve', (c, imp) => this.recordForces(c, imp));
    this.world.on('begin-contact', (c) => this.touch(c));
  }

  // ---- bodies ------------------------------------------------------------
  add(g) {
    const body = this.world.createBody({ type: 'dynamic', position: Vec2(g.x, g.y), angle: g.a, angularDamping: 0.25, linearDamping: 0.02 });
    body.group = g;
    for (const p of g.pieces) {
      const density = p.mass / (totalArea(p.polys) || 1);
      const fix = { density, friction: this.order.grip ?? 0.6, restitution: 0.08, userData: { group: g, piece: p } };
      if (p.round && p.mould !== 'ring') body.createFixture({ ...fix, density: p.mass / (Math.PI * p.round.r ** 2), shape: Circle(Vec2(p.round.x, p.round.y), p.round.r) });
      else for (const q of p.polys) if (area(q) > 0.0012) body.createFixture({ ...fix, shape: Polygon(q.map(V)) });
    }
    body.weak = weakSpots(g);
    this.bodies.set(g, body);
    this.groups.push(g);
    this.lastAdd = this.t;
    return body;
  }
  remove(g) {
    const b = this.bodies.get(g);
    if (!b) return;
    this.world.destroyBody(b);
    this.bodies.delete(g);
    this.groups.splice(this.groups.indexOf(g), 1);
  }
  /** Always in the same order, so identical builds behave identically. */
  release(groups) { for (const g of [...groups].sort((a, b) => a.x - b.x || a.y - b.y)) this.add(g); }

  actor(kind, props = {}) {
    const a = { kind, x: 0, y: 0, a: 0, ...props };
    if (a.body) { a.body.actor = a; sync(a, a.body); }
    this.actors.push(a);
    return a;
  }
  box(x, y, w, h, mass, opt = {}) {
    const b = this.world.createBody({ type: opt.type || 'dynamic', position: Vec2(x, y), angularDamping: opt.damp ?? 0.1, bullet: !!opt.bullet });
    b.createFixture({ shape: Box(w / 2, h / 2), density: mass / (w * h), friction: opt.friction ?? 0.6, restitution: opt.bounce ?? 0 });
    return b;
  }
  /** Scenery bodies that pieces should not be placed inside while building live. */
  blockers() {
    const out = [];
    for (const a of this.actors) if (a.blocks && a.body) {
      const [w, h] = a.blocks;
      out.push([[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => { const p = a.body.getWorldPoint(Vec2(x, y)); return [p.x, p.y]; }));
    }
    return out;
  }

  // ---- stepping ----------------------------------------------------------
  update(dt) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) { this.acc -= STEP; this.step(); }
  }
  step() {
    for (const b of this.bodies.values()) b.loads = null;
    this.t += STEP;
    this.order.step(this, STEP);
    this.world.step(STEP, 10, 6);
    for (const [g, b] of this.bodies) { const p = b.getPosition(); g.x = p.x; g.y = p.y; g.a = b.getAngle(); }
    for (const a of this.actors) if (a.body) sync(a, a.body);
    this.strain();
    if (this.live) for (const g of this.groups.slice()) if (g.y < -5) { this.remove(g); this.onSplit?.(g, []); }
  }
  finish(pass, why) { if (!this.result) { this.result = { pass, why, t: this.t }; this.events.push({ type: pass ? 'pass' : 'fail', why }); } }

  // ---- strength ----------------------------------------------------------
  recordForces(c, imp) {
    const A = c.getFixtureA().getBody(), B = c.getFixtureB().getBody();
    const a = A.weak, b = B.weak;
    if (!a && !b) return;
    const m = c.getWorldManifold(null);
    if (!m) return;
    const n = m.normal;
    for (let i = 0; i < m.pointCount; i++) {
      const N = imp.normalImpulses[i] / STEP, T = imp.tangentImpulses[i] / STEP;
      const fx = n.x * N + n.y * T, fy = n.y * N - n.x * T;
      const p = m.points[i];
      if (a) (A.loads ??= []).push([p.x, p.y, -fx, -fy]);
      if (b) (B.loads ??= []).push([p.x, p.y, fx, fy]);
    }
  }
  strain() {
    let snap = null;
    for (const [g, b] of this.bodies) {
      if (!b.weak) continue;
      let load = 0, spot = null;
      for (const w of b.weak) {
        const c = b.getWorldPoint(Vec2(w.x, w.y)), d = b.getWorldVector(Vec2(w.dx, w.dy));
        let M1 = 0, M2 = 0, P1 = 0, P2 = 0;
        for (const [x, y, fx, fy] of b.loads || []) {
          const rx = x - c.x, ry = y - c.y, along = rx * d.x + ry * d.y;
          const m = rx * fy - ry * fx, push = -(fx * d.x + fy * d.y);
          if (along > 0) { M1 += m; P1 += push; } else { M2 += m; P2 -= push; }
        }
        // bending here, as felt from both ends; the smaller ignores plain acceleration
        const bend = M1 * M2 < 0 ? Math.min(Math.abs(M1), Math.abs(M2)) : 0;
        const squeeze = Math.max(0, Math.min(P1, P2));
        const l = Math.max(bend / w.bend, squeeze / w.buckle);
        if (l > load) { load = l; spot = [c, d]; }
      }
      g.strain = (g.strain || 0) * 0.93 + load * 0.07;
      if (g.strain > 1 && !snap && spot) snap = [g, b, ...spot];
    }
    if (snap) this.snapInTwo(...snap);
  }
  snapInTwo(g, b, c, d) {
    const parts = cutGroup(g, d.x, d.y, d.x * c.x + d.y * c.y);
    if (!parts) { b.weak = null; return; }
    const v = b.getLinearVelocity().clone(), w = b.getAngularVelocity();
    this.remove(g);
    for (const p of parts) { const nb = this.add(p); nb.setLinearVelocity(v); nb.setAngularVelocity(w); }
    this.events.push({ type: 'snap', x: c.x, y: c.y });
    this.onSplit?.(g, parts);
  }

  touch(c) {
    const A = c.getFixtureA().getBody(), B = c.getFixtureB().getBody();
    this.order.contact?.(this, A, B);
    const v = Vec2.sub(A.getLinearVelocity(), B.getLinearVelocity()).length();
    if (v > 1.6) this.events.push({ type: 'knock', v });
  }

  // ---- helpers for orders --------------------------------------------------
  worldPolysOf(b, g) { return localPolys(g).map((p) => p.map(([x, y]) => { const q = b.getWorldPoint(Vec2(x, y)); return [q.x, q.y]; })); }
  buildBounds() { const all = []; for (const [g, b] of this.bodies) all.push(...this.worldPolysOf(b, g)); return all.length ? bounds(all) : null; }
  totalMass() { return this.groups.reduce((s, g) => s + groupMass(g), 0); }
  /** Upward push on everything below the water line. */
  float(level, x0, x1, current, wave = () => 0) {
    const push = (b, polys, depth) => {
      for (const p of polys) {
        const cx = p.reduce((s, v) => s + v[0], 0) / p.length;
        const y = level + wave(cx);
        const wet = clip(p, 0, 1, y);
        if (!wet) continue;
        const A = area(wet); let X = 0, Y = 0;
        for (let i = 0, j = wet.length - 1; i < wet.length; j = i++) { const k = wet[j][0] * wet[i][1] - wet[i][0] * wet[j][1]; X += (wet[j][0] + wet[i][0]) * k; Y += (wet[j][1] + wet[i][1]) * k; }
        X /= 6 * A; Y /= 6 * A;
        if (X < x0 || X > x1) continue;
        const at = Vec2(X, Y), v = b.getLinearVelocityFromWorldPoint(at);
        const f = A * depth;
        b.applyForce(Vec2(-(v.x - current) * f * 3.2, f * 2.1 * G - v.y * f * 9), at, true);
      }
    };
    for (const [g, b] of this.bodies) for (const f of fixtures(b)) {
      const { piece } = f.getUserData(), sh = f.getShape();
      const pts = sh.getType() === 'circle' ? circlePts(sh) : sh.m_vertices;
      push(b, [pts.map((v) => { const q = b.getWorldPoint(Vec2(v.x, v.y)); return [q.x, q.y]; })], piece.mass / (totalArea(piece.polys) || 1));
    }
    return push;
  }
}

const V = (p) => Vec2(p[0], p[1]);
const sync = (a, b) => { const p = b.getPosition(); a.x = p.x; a.y = p.y; a.a = b.getAngle(); };
const circlePts = (s) => Array.from({ length: 16 }, (_, i) => ({ x: s.m_p.x + Math.cos(i * Math.PI / 8) * s.m_radius, y: s.m_p.y + Math.sin(i * Math.PI / 8) * s.m_radius }));
export function* fixtures(b) { for (let f = b.getFixtureList(); f; f = f.getNext()) yield f; }

/** Places along a long shape where it could snap, and how much bending and squeezing each takes. */
export function weakSpots(g) {
  const polys = localPolys(g);
  let best = null;
  for (const ang of [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4]) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const b = bounds(polys.map((p) => p.map(([x, y]) => [c * x + s * y, -s * x + c * y])));
    if (!best || b.w > best.b.w + 0.05) best = { b, c, s };
  }
  const { b, c, s } = best, out = [];
  for (const f of [0.3, 0.4, 0.5, 0.6, 0.7]) {
    const mid = b.x0 + b.w * f;
    // thickness of material at this cut, front to back included
    let lo = 1e9, hi = -1e9, solid = 0, depth = 0;
    for (const p of g.pieces) {
      const z = p.mass / (totalArea(p.polys) || 1) / DENSITY[p.mould];
      for (const q of p.polys) {
        const slab = clip(clip(q, c, s, mid + 0.02) || [], -c, -s, -(mid - 0.02));
        if (!slab) continue;
        const v = slab.map(([x, y]) => -s * x + c * y), a = Math.min(...v), e = Math.max(...v);
        lo = Math.min(lo, a); hi = Math.max(hi, e); solid += e - a; depth += (e - a) * z;
      }
    }
    const t = hi - lo;
    if (t <= 0 || b.w / t < 2.2) continue; // stubby here: it will not snap
    depth /= solid || 1;
    const m = (lo + hi) / 2, fill = Math.min(1, solid / t);
    out.push({ x: c * mid - s * m, y: s * mid + c * m, dx: c, dy: s, bend: TOUGHNESS * t * t * depth * fill, buckle: BUCKLE * t ** 3 * depth / b.w ** 2, t });
  }
  return out.length ? out : null;
}
const DENSITY = { cube: 1, ball: 0.804, drum: 0.89, wedge: 1, cone: 0.63, ring: 0.52 };
