// The fixed scenery for every order, plus waiting versions of whatever turns up later, so the
// goal can be read at a glance while building. Solid surfaces match the physics exactly.
//   createScenery(order, site, playerIndex) -> { object, update(dt, t, lane|null), dispose() }
//   createActor(actor, order, playerIndex)  -> { object, update(actor, dt, lane), dispose() }
import * as THREE from 'three';
import { C, PLAYER } from './palette.js';
import { DEPTH, dress, instanced, material, model, node, outline } from './scenery-kit.js';
import { WAIT, createActor } from './scenery-actors.js';

export { createActor };

// goal markers glow yellow, except in the yellow lane where they would vanish against the pieces
const lineFor = (p) => (PLAYER[p].id === 'yellow' ? 0x8df3ff : 0xffe45c);
const bounds = (ps) => { const x = ps.flat().map((p) => p[0]), y = ps.flat().map((p) => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };

// ---- building blocks -------------------------------------------------------
/** Cream-sand block with a green top, like the cliffs in the concept pictures. */
function cliff(k, x0, y0, x1, y1, d = DEPTH) {
  k.slab(x0 + 0.03, y0, x1 - 0.03, y1 - 0.12, d - 0.1, 0.07, 0xeccd98, 0, { f: 'matte' });
  k.slab(x0, y1 - 0.2, x1, y1, d, 0.06, C.grass);
}
/** The bench-like stage used by the side-by-side orders: cream top, player-coloured band, navy feet. */
function stage(k, x0, y0, x1, y1, hex, d = DEPTH) {
  k.slab(x0, y1 - 0.15, x1, y1, d, 0.055, C.cream);
  k.slab(x0 + 0.06, y0 + 0.08, x1 - 0.06, y1 - 0.13, d - 0.12, 0.05, hex);
  k.slab(x0 + 0.14, y0, x1 - 0.14, y0 + 0.12, d - 0.3, 0.04, C.navy);
}
/** Yellow beam on two posts, standing just behind the plane. */
function gantry(k, y, w, z = 0, hex = C.stripe) {
  k.cyl(0.115, 0.115, w * 2 + 0.5, 0.05, hex, 0, y, z, { rz: Math.PI / 2, n: 20 });
  for (const x of [-w, w]) { k.cyl(0.085, 0.085, y + 0.45, 0.02, hex, x, (y - 0.45) / 2, z, { n: 18 }).cyl(0.26, 0.3, 0.14, 0.05, C.navy, x, -0.43, z, { n: 24 }).ball(0.16, C.orange, x, y, z, { n: 18 }); }
}
const tuft = (k, x, y, z, s = 1) => { for (const [a, b, r] of [[-0.13, 0.02, 0.15], [0.1, 0.05, 0.19], [0.28, 0, 0.12]]) k.ball(r * s, 0x35a350, x + a * s, y + b * s, z, { n: 16 }); };

class Flag {
  constructor(p, x, y, z, h = 1.9) {
    this.object = model(`pole${h}`, (k) => k.cyl(0.055, 0.055, h, 0.02, C.white, 0, h / 2, 0, { n: 16 }).ball(0.085, C.stripe, 0, h + 0.03, 0, { n: 14 }));
    this.object.position.set(x, y, z);
    const g = this.geometry = new THREE.BoxGeometry(0.85, 0.52, 0.035, 10, 1, 1).toNonIndexed(); g.translate(0.47, 0, 0);
    const c = new THREE.Color(PLAYER[p].hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); this.rest = g.attributes.position.clone();
    const m = dress(new THREE.Mesh(g, material('gloss')), 'gloss'); m.position.y = h - 0.34; this.object.add(m);
  }
  update(t) {
    const p = this.geometry.attributes.position, r = this.rest;
    for (let i = 0; i < p.count; i++) { const x = r.getX(i); p.setZ(i, r.getZ(i) + Math.sin(x * 6 - t * 5) * 0.09 * x); p.setY(i, r.getY(i) + Math.sin(x * 4 - t * 5) * 0.03 * x); }
    p.needsUpdate = true; this.geometry.computeVertexNormals();
  }
  dispose() { this.geometry.dispose(); }
}

const actorIn = (lane, kind) => lane?.actors.find((a) => a.kind === kind);

/** Collects the parts of one scene: fixed models, waiting ghosts and small animations. */
class Set3D {
  constructor(order, site, p) { this.order = order; this.site = site; this.p = p; this.object = node(); this.ticks = []; this.trash = []; }
  /** Fixed, merged and cached. */
  fixed(name, build) { const m = model(`${this.order.id}:${name}:${this.site.variant ?? ''}:${this.p}`, build); this.object.add(m); return m; }
  tick(f) { this.ticks.push(f); }
  flag(x, y, z, h) { const f = new Flag(this.p, x, y, z, h); this.object.add(f.object); this.tick((dt, t) => f.update(t)); this.trash.push(f); }
  /** Actor models standing in until the lane has a real one of the given kind. extra objects hide with them. */
  waiting(kind, actors, extra = [], move) {
    const vs = actors.map((a) => [createActor(a, this.order, this.p), a]), g = node(...vs.map((v) => v[0].object), ...extra);
    this.object.add(g); this.trash.push(...vs.map((v) => v[0]));
    this.tick((dt, t, lane) => {
      g.visible = !actorIn(lane, kind);
      if (!g.visible) return;
      move?.(g, t, lane, actors);
      for (const [v, a] of vs) v.update(a, dt, null);
    });
    return g;
  }
}

// ---- the ten orders ----------------------------------------------------------
const SCENES = {
  bridge(s, site, p) {
    const [L, R, pit, bl, br] = site.solids.map((q) => bounds([q])), hex = PLAYER[p].hex;
    s.fixed('land', (k) => {
      cliff(k, L[0], pit[1], L[2], L[3]); cliff(k, R[0], pit[1], R[2], R[3]);
      k.slab(L[2] - 0.1, pit[1], R[0] + 0.1, pit[3], DEPTH - 0.1, 0.04, 0x0d3f49);
      for (const b of [bl, br]) k.slab(b[0], b[1], b[2], b[3], 1.9, 0.045, hex);
    });
    s.fixed('bits', (k) => { tuft(k, -6.2, L[3], -0.95); tuft(k, 6.1, R[3], -0.9, 1.1); tuft(k, 2.75, R[3], -1.02, 0.7); });
    s.flag(4.35, R[3], -0.95, 2);
    const y = site.solids[0].reduce((m, q) => Math.max(m, q[1]), 0);
    s.waiting('truck', [{ kind: 'truck', x: 0, y: y + 0.72 }, { kind: 'wheel', x: -0.44, y: y + 0.36 }, { kind: 'wheel', x: 0.44, y: y + 0.36 }], [], (g, t, lane) => { g.position.x = lane?.live ? -4.7 : -4.5; });
  },

  bell(s, site, p) {
    const LINE = lineFor(p);
    const B = site.bell, hex = PLAYER[p].hex;
    s.fixed('frame', (k) => {
      gantry(k, B + 1.25, 3.4);
      // a ruler to build against
      k.box(0.42, B + 0.45, 0.1, 0.05, C.white, -2.35, (B - 0.45) / 2, -0.95).box(0.7, 0.14, 0.5, 0.05, C.navy, -2.35, -0.43, -0.95);
      for (let i = 1; i <= B * 2; i++) { const big = i % 2 === 0; k.box(big ? 0.26 : 0.15, big ? 0.075 : 0.045, 0.04, 0.012, i === B * 2 ? C.coral : big ? hex : C.steel, -2.27 - (big ? 0 : -0.055), i / 2, -0.9); }
      k.dashes([-2.05, B], [-0.72, B], -0.3, LINE, { w: 0.055 }).dashes([0.72, B], [2.05, B], -0.3, LINE, { w: 0.055 });
      k.ball(0.09, C.stripe, 2.15, B, -0.3, { n: 14 });
    });
    s.waiting('platform', [{ kind: 'platform' }]);
    s.waiting('bell', [{ kind: 'bell', y: B + 0.45, ring: 0 }]);
  },

  hole(s, site, p) {
    const LINE = lineFor(p);
    const f = bounds([site.solids[0]]), hex = PLAYER[p].hex, loop = outline(site.hole);
    s.fixed('floor', (k) => {
      stage(k, ...f, hex);
      const [x0, , x1] = bounds(site.hole);      // where the outline meets the floor
      k.box(x1 - x0 + 0.3, 0.012, 1.3, 0, 0xfff0c2, 0, 0.004, 0);
    });
    const edge = (k, f2, w) => loop.forEach((a, i) => k.dashes(a, loop[(i + 1) % loop.length], 0, LINE, { w, f: f2, len: 0.2, gap: 0.12 }));
    const ghost = node(s.fixed('edge', (k) => edge(k, 'glow', 0.075)), s.fixed('see', (k) => edge(k, 'xray', 0.05)), s.fixed('fill', (k) => { for (const q of site.hole) k.extrude(q, 0.02, 0, LINE, 0, { f: 'veil' }); }));
    s.object.add(ghost);
    s.tick((dt, t, lane) => { const w = actorIn(lane, 'holewall'); ghost.visible = !w || w.z < -2.2; });
    s.waiting('holewall', [{ kind: 'holewall', z: -9, hole: site.hole }]);
  },

  elephant(s, site, p) {
    const LINE = lineFor(p);
    const f = bounds([site.solids[0]]), hex = PLAYER[p].hex, Y = site.line, W = WAIT.elephant;
    s.fixed('floor', (k) => {
      stage(k, ...f, hex); gantry(k, 5.1, 3.45, -0.05);
      for (const x of [-2.95, 2.95]) k.cyl(0.05, 0.05, Y + 0.1, 0.02, C.white, x, Y / 2, 0.92, { n: 14 }).ball(0.11, C.coral, x, Y + 0.08, 0.92, { n: 16 }).cyl(0.13, 0.15, 0.06, 0.02, C.navy, x, 0.03, 0.92, { n: 18 });
      k.dashes([-2.85, Y], [2.85, Y], 0.92, LINE, { w: 0.075, len: 0.24 });
    });
    const ropes = model('eropes', (k) => {
      for (const x of [-1.22, 1.22]) for (const z of [-0.6, 0.6]) k.tube([[x, 0.1, z], [x * 0.92, 2.05, 0]], 0.028, 0xfff4da, { seg: 2 });
      for (const x of [-1.12, 1.12]) k.torus(0.15, 0.04, C.steel, x, 2.07, 0, { ry: Math.PI / 2, f: 'metal' });
    });
    s.waiting('elephant', [{ kind: 'elephant', x: 0, y: 0, lean: 0 }], [ropes], (g, t, l, [a]) => {
      a.lean = Math.sin(t * 1.4) * 0.35;
      const q = Math.sin(t * 1.4) * 0.035; g.rotation.z = q; g.position.set(q * 2.1, W, 0);
    });
  },

  roll(s, site, p) {
    const LINE = lineFor(p);
    const [top, , flat, ...bumps] = site.solids, a = bounds([top]), c = bounds([flat]), hex = PLAYER[p].hex, [t0, t1] = site.target, m = (t0 + t1) / 2;
    s.fixed('land', (k) => {
      const X = a[0] - 0.7, line = [[X, a[3]], [a[2], a[3]], [c[0], c[3]], [c[2], c[3]]];
      k.extrude([[X + 0.04, a[1]], [c[2] - 0.04, a[1]], ...line.map(([x, y], i) => [i === 3 ? x - 0.04 : i ? x : x + 0.04, y - 0.1]).reverse()], DEPTH - 0.1, 0.04, 0xeccd98, 0, { f: 'matte' });
      k.extrude([...line.map(([x, y], i) => [x - (i === 1 || i === 2 ? 0.05 : 0), y - 0.2]), ...line.slice().reverse()], DEPTH, 0.035, C.grass);
      for (const b of bumps) k.extrude(b, 1.9, 0.02, C.stripe);
      // the drop: warning stripes along the edge
      for (let i = 0; i < 9; i++) k.box(0.2, 0.014, DEPTH / 9 - 0.01, 0, i % 2 ? C.navy : C.stripe, c[2] - 0.13, c[3] + 0.004, (i - 4) * (DEPTH - 0.08) / 9);
      // bullseye on the ground and again standing up behind, where everyone can see it
      const rings = [[0.95, C.white], [0.72, hex], [0.48, C.white], [0.24, hex]];
      rings.forEach(([r, h], i) => k.cyl(r, r, 0.012 + i * 0.004, 0.002, h, m, 0.004 + i * 0.002, 0.12, { n: 48 }));
      rings.forEach(([r, h], i) => k.cyl(r * 0.86, r * 0.86, 0.1 + i * 0.03, 0.02, h, m, 1.1, -1.08, { rx: Math.PI / 2, n: 48 }));
      for (const x of [m - 0.45, m + 0.45]) k.cyl(0.05, 0.05, 0.6, 0.01, C.white, x, 0.25, -1.1, { n: 12 });
      for (const x of [t0, t1]) { k.dashes([x, 0.03], [x, 1.5], -0.72, LINE, { w: 0.06 }); k.box(0.07, 0.02, DEPTH - 0.1, 0, 0xfff0a8, x, 0.008, 0); }
      tuft(k, -5.9, a[3], -1.02); tuft(k, 1.9, 0, -1.05, 0.85);
    });
    s.waiting('pusher', [{ kind: 'pusher', x: -6.1, y: a[3] + 0.62, h: 1.2 }]);
  },

  afloat(s, site, p) {
    const LINE = lineFor(p);
    const [L, R, bed] = site.solids.map((q) => bounds([q])), hex = PLAYER[p].hex, W = site.water, z0 = DEPTH / 2 - 0.03;
    s.fixed('pool', (k) => {
      cliff(k, L[0] - 0.5, L[1], L[2], L[3]); cliff(k, R[0], R[1], R[2] + 0.5, R[3]);
      k.slab(bed[0], bed[1], bed[2], bed[3], DEPTH, 0.04, hex).slab(bed[0], bed[3] - 0.05, bed[2], bed[3] + 0.02, DEPTH - 0.14, 0.02, 0x8edcf2);
      k.slab(bed[0], bed[3], bed[2], W - 0.02, 0.08, 0.02, 0x9be4f7, -DEPTH / 2 + 0.03);
      k.slab(bed[0], W - 0.06, bed[2], W + 0.12, 0.16, 0.06, C.cream, -DEPTH / 2 - 0.02);
      for (const [x, z, r, h] of [[-4.2, 0.8, 0.16, C.coral], [-3.95, 0.95, 0.1, C.stripe], [0.6, 0.85, 0.13, C.pink], [2.9, 0.9, 0.18, C.purple], [3.2, 1.0, 0.1, C.coral]]) k.ball(r, h, x, bed[3] + 0.03, z, { sy: 0.7, n: 16 });
      tuft(k, -6.3, L[3], -0.95);
      // home: a nest on the far dock
      k.torus(0.42, 0.13, 0xc98a3c, 6.0, R[3] + 0.09, -0.1, { rx: Math.PI / 2, f: 'matte' }).torus(0.36, 0.1, 0xe0a850, 6.0, R[3] + 0.21, -0.1, { rx: Math.PI / 2, f: 'matte' });
    });
    s.flag(5.45, R[3], -0.95, 1.7);
    const mum = model('mumduck', (k) => {
      k.ball(0.42, 0xfffdf6, 0, 0.34, 0, { sx: 0.95, sy: 0.78, sz: 1.15, n: 28 }).ball(0.17, 0xfffdf6, 0, 0.52, -0.46, { sy: 0.7, sz: 1.3, rx: 0.8, n: 18 });
      k.cyl(0.15, 0.12, 0.42, 0.05, 0xfffdf6, 0, 0.72, 0.26, { rx: 0.1, n: 20 }).ball(0.23, 0xfffdf6, 0, 1.0, 0.3, { n: 26 }).torus(0.135, 0.035, hex, 0, 0.73, 0.26, { rx: Math.PI / 2 + 0.1 });
      for (const q of [-1, 1]) k.ball(0.27, 0xf0ece0, q * 0.36, 0.4, -0.05, { sx: 0.3, sy: 0.65, sz: 1.15, n: 18 }).eye(0.075, q * 0.1, 1.06, 0.475, -0.1);
      k.ball(0.11, 0xff8a1f, 0, 0.94, 0.55, { sx: 1.05, sy: 0.36, n: 18 });
    });
    mum.position.set(6.0, R[3] + 0.1, -0.1); mum.rotation.y = -0.7; s.object.add(mum);
    s.tick((dt, t, lane) => { const won = lane?.result?.pass; mum.position.y = R[3] + 0.1 + (won ? Math.abs(Math.sin(t * 7)) * 0.22 : 0); mum.rotation.z = Math.sin(t * (won ? 9 : 1.6)) * 0.05; });

    // Water: one strip of mesh, up the front and over the top, following the physics wave.
    const N = 64, g = new THREE.BufferGeometry(), rows = 6, V = (N + 1) * rows, pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), col = new Float32Array(V * 3), idx = [];
    const tint = [0x1a8fd0, 0x36b9ea, 0xeafcff, 0xeafcff, 0x5fd3f3, 0x43c0ec].map((h) => new THREE.Color(h));
    for (let r = 0; r < rows; r++) for (let i = 0; i <= N; i++) tint[r].toArray(col, (r * (N + 1) + i) * 3);
    for (const r of [0, 1, 2, 3, 4]) for (let i = 0; i < N; i++) { const q = r * (N + 1) + i, u = q + N + 1; idx.push(q, q + 1, u, u, q + 1, u + 1); }
    const pa = new THREE.BufferAttribute(pos, 3), na = new THREE.BufferAttribute(nor, 3);
    g.setAttribute('position', pa); g.setAttribute('normal', na); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
    const water = dress(new THREE.Mesh(g, material('water')), 'water'); water.frustumCulled = false; s.object.add(water); s.trash.push(g);
    s.tick((dt, t, lane) => {
      const T = lane ? lane.t : t, amp = lane ? 0.22 * Math.min(1, lane.t / 3) : 0, calm = 0.035 * (1 - amp / 0.22);
      for (let i = 0; i <= N; i++) {
        const x = bed[0] + (bed[2] - bed[0]) * i / N, a = x * 1.6 - T * 2.6, h = W + amp * Math.sin(a) + calm * Math.sin(x * 2.1 - t * 1.7), slope = -(amp * 1.6 * Math.cos(a) + calm * 2.1 * Math.cos(x * 2.1 - t * 1.7)), l = Math.hypot(slope, 1);
        const put = (r, y, z, up) => { const q = r * (N + 1) + i; pa.setXYZ(q, x, y, z); if (up) na.setXYZ(q, slope / l, 1 / l, 0); else na.setXYZ(q, 0, 0, 1); };
        put(0, bed[3], z0, 0); put(1, h - 0.07, z0, 0); put(2, h - 0.055, z0, 0); put(3, h, z0, 1); put(4, h, z0 - 0.07, 1); put(5, h, -z0, 1);
      }
      pa.needsUpdate = na.needsUpdate = true;
    });

    const lift = bounds([site.lift]);
    s.waiting('lift', [{ kind: 'lift', x: (lift[0] + lift[2]) / 2, y: (lift[1] + lift[3]) / 2 }]);
    const drop = model(`dropline${p}`, (k) => {
      k.dashes([0, lift[3] + 0.12], [0, WAIT.duck - 0.55], 0, LINE, { w: 0.065 });
      k.extrude([[-0.16, lift[3] + 0.26], [0, lift[3] + 0.04], [0.16, lift[3] + 0.26]], 0.07, 0, LINE, 0, { f: 'glow' });
      const y = WAIT.duck; // a balloon keeps it up until it is needed
      k.tube([[0, y + 0.5, 0.1], [0.04, y + 0.75, 0.04], [0, y + 1.02, 0]], 0.014, C.white, { seg: 8 }).ball(0.4, hex, 0, y + 1.48, 0, { sy: 1.14, n: 28 }).cyl(0.075, 0.03, 0.07, 0.01, hex, 0, y + 1.0, 0, { n: 14 });
      k.ball(0.09, 0xffffff, -0.15, y + 1.66, 0.31, { n: 12, sy: 1.3, sz: 0.4, rz: 0.4 });
    });
    s.waiting('duck', [{ kind: 'duck', x: 0, y: WAIT.duck }], [drop], (gg, t, l, [a]) => { gg.position.x = site.drop; a.y = WAIT.duck + Math.sin(t * 1.8) * 0.03; });
  },

  rain(s, site, p) {
    const b = bounds([site.solids[0]]), hex = PLAYER[p].hex, r = b[2], keep = s.order.keep || 12;
    s.fixed('stand', (k) => {
      k.cyl(r, r, 0.22, 0.06, hex, 0, b[3] - 0.11, 0, { n: 48 }).cyl(r - 0.05, r - 0.05, b[3] - b[1] - 0.3, 0.05, C.white, 0, (b[3] + b[1]) / 2 - 0.02, 0, { n: 48 });
      k.cyl(r + 0.14, r + 0.1, 0.2, 0.07, C.navy, 0, b[1] + 0.1, 0, { n: 48 });
      for (const x of [-1.27, 1.27]) k.dashes([x, 0.8], [x, site.cloud - 0.25], -0.5, 0xbfeeff, { w: 0.045, len: 0.16, gap: 0.2 });
    });
    // one lamp for each marble that has to stay in
    const lamps = instanced('lamp', (k) => k.ball(0.085, 0xffffff, 0, 0, 0, { sz: 0.55, n: 14, f: 'gloss' }), keep), at = new THREE.Matrix4(), off = new THREE.Color(0x2c4a5c), on = new THREE.Color(0xffc021), full = new THREE.Color(0x3cf07f);
    for (let i = 0; i < keep; i++) { const q = ((i % (keep / 2)) - (keep / 2 - 1) / 2) * 0.27; lamps.place(i, at.makeRotationY(q).setPosition(Math.sin(q) * (r - 0.04), i < keep / 2 ? 0.13 : -0.12, Math.cos(q) * (r - 0.04))); }
    s.object.add(lamps); s.trash.push(...lamps.sets);
    let shown = -1;
    s.tick((dt, t, lane) => {
      const n = Math.min(keep, actorIn(lane, 'cloud')?.count || 0); if (n === shown) return; shown = n;
      for (const m of lamps.sets) { for (let i = 0; i < keep; i++) m.setColorAt(i, n >= keep ? full : i < n ? on : off); m.instanceColor.needsUpdate = true; }
    });
    const drops = [0, 1, 2, 3, 4].map((i) => ({ kind: 'marble', hue: i, x: (i - 2) * 0.46, y: 0 }));
    s.waiting('cloud', [{ kind: 'cloud', x: 0, y: site.cloud + 0.3 }, ...drops], [], (g, t, l, [, ...m]) => m.forEach((q, i) => { q.y = site.cloud - 0.38 - 0.11 * (i % 2) + Math.sin(t * 2.4 + i * 1.9) * 0.05; }));
  },

  key(s, site, p) {
    const LINE = lineFor(p);
    const f = bounds([site.solids[0]]), hex = PLAYER[p].hex, tol = site.tol;
    s.fixed('lock', (k) => {
      stage(k, ...f, hex);
      // frame and the block the pins hang from
      for (const x of [-2.38, 2.38]) k.box(0.36, 3.62, 0.62, 0.1, C.orange, x, 1.8, -1.05);
      k.box(5.12, 0.98, 0.62, 0.14, C.orange, 0, 3.86, -1.05);
      for (const [x] of site.notches) k.box(0.62, 0.98, 1.3, 0.12, C.orange, x, 3.86, -0.2).box(0.4, 0.06, 0.62, 0.02, C.navy, x, 3.37, 0).ball(0.1, C.stripe, x, 3.9, 0.45, { sz: 0.5, n: 16 });
      k.torus(0.3, 0.09, C.stripe, 0, 4.42, -1.05, { arc: Math.PI });
      // the vault behind the doors
      k.box(4.6, 3.4, 0.1, 0, 0x2a1250, 0, 1.6, -3.5).box(4.6, 0.05, 2.3, 0, 0x8f63ea, 0, 0, -2.35).box(4.6, 0.1, 2.3, 0, 0x3b1c70, 0, 3.35, -2.35).slab(-2.3, f[1], 2.3, -0.02, 2.3, 0.04, C.navy, -2.4);
      for (const x of [-2.33, 2.33]) k.box(0.1, 3.4, 2.3, 0, 0x3b1c70, x, 1.65, -2.35);
      for (let i = 0; i < 14; i++) k.cyl(0.22, 0.22, 0.1, 0.03, 0xffc531, Math.sin(i * 2.4) * 0.9, 0.08 + (i % 4) * 0.09, -3.1 + Math.cos(i * 3.7) * 0.2, { f: i % 2 ? 'metal' : 'gloss', rz: Math.sin(i * 5) * 0.2, n: 24 });
    });
    const star = model('kstar', (k) => {
      const pts = []; for (let i = 0; i < 10; i++) { const q = Math.PI / 2 + i * Math.PI / 5, R = i % 2 ? 0.45 : 0.88; pts.push([Math.cos(q) * R, Math.sin(q) * R]); }
      k.extrude(pts, 0.3, 0.07, 0xffc531).eye(0.12, -0.17, 0.08, 0.13).eye(0.12, 0.17, 0.08, 0.13).smile(0.13, 0.026, C.navy, 0, -0.08, 0.155);
    });
    star.position.set(0, 1.6, -3.05); s.object.add(star);
    s.tick((dt, t, lane) => {
      const o = actorIn(lane, 'door')?.open || 0; star.visible = o > 0;
      star.position.set(0, 1.6 + Math.sin(t * 3) * 0.08, -3.05 + o * 0.7); star.scale.setScalar(0.7 + 0.6 * o); star.rotation.z = Math.sin(t * 4) * 0.15 * o;
    });
    const marks = s.fixed('marks', (k) => {
      for (const [x, h] of site.notches) {
        k.box(0.86, tol * 2, 0.02, 0, LINE, x, h, 0.6, { f: 'veil' }).box(0.86, tol * 2, 0.02, 0, LINE, x, h, -0.62, { f: 'veil' });
        k.dashes([x - 0.43, h], [x + 0.43, h], 0.62, 0xffffff, { w: 0.05, len: 0.13, gap: 0.08 });
        for (const y of [h - tol, h + tol]) k.box(0.9, 0.04, 0.04, 0, LINE, x, y, 0.61, { f: 'glow' });
        for (const q of [-1, 1]) k.extrude([[x + q * 0.47, h], [x + q * 0.62, h + 0.11], [x + q * 0.62, h - 0.11]].slice()[q > 0 ? 'reverse' : 'slice'](), 0.06, 0, LINE, 0.61, { f: 'glow' });
      }
    });
    s.tick((dt, t, lane) => { marks.visible = !lane?.result?.pass; });
    s.waiting('pin', site.notches.map(([x]) => ({ kind: 'pin', x, y: 3, ok: false })), [], (g, t, l, pins) => pins.forEach((q, i) => { q.y = 3 - Math.max(0, Math.sin(t * 2 - i * 0.9)) * 0.1; }));
    s.waiting('door', [{ kind: 'door', open: 0 }]);
  },

  wind(s, site, p) {
    const LINE = lineFor(p);
    const f = bounds([site.solids[0]]), hex = PLAYER[p].hex, Y = site.tall;
    s.fixed('field', (k) => {
      cliff(k, ...f);
      k.slab(-2.6, -0.02, 2.6, 0.008, DEPTH - 0.3, 0, C.cream).box(0.1, 0.02, DEPTH - 0.3, 0, hex, -2.6, 0.004, 0).box(0.1, 0.02, DEPTH - 0.3, 0, hex, 2.6, 0.004, 0);
      for (const x of [-2.6, 2.6]) k.cyl(0.05, 0.05, Y + 0.15, 0.02, C.white, x, Y / 2, 0.95, { n: 14 }).ball(0.115, C.coral, x, Y + 0.12, 0.95, { n: 16 }).cyl(0.13, 0.15, 0.06, 0.02, C.navy, x, 0.03, 0.95, { n: 18 });
      k.dashes([-2.5, Y], [2.5, Y], 0.95, LINE, { w: 0.075, len: 0.24 });
      k.cyl(0.055, 0.055, 2.6, 0.02, C.white, 4.6, 1.3, -0.6, { n: 14 }).ball(0.09, C.stripe, 4.6, 2.62, -0.6, { n: 14 });
      tuft(k, 5.3, 0, -0.95, 1.1); tuft(k, -3.1, 0, -1.05, 0.7);
    });
    const sock = node(...[0, 1, 2, 3, 4].map((i) => { const m = model(`sock${i % 2}${i}${p}`, (k) => k.cyl(0.2 - i * 0.022, 0.178 - i * 0.022, 0.26, 0.02, i % 2 ? C.white : hex, 0, -0.13, 0, { n: 20 })); return m; }));
    for (let i = 4; i > 0; i--) { sock.children[i].position.y = -0.25; } // chain them nose to tail
    const chain = [...sock.children]; for (let i = 1; i < 5; i++) chain[i - 1].add(chain[i]);
    sock.position.set(4.66, 2.45, -0.6); s.object.add(sock);
    let w = 0;
    s.tick((dt, t, lane) => {
      const q = actorIn(lane, 'fan')?.power || 0; w += (q - w) * Math.min(1, dt * 4 + (dt ? 0 : 1));
      chain.forEach((m, i) => { m.rotation.z = (i ? 0 : 0.25 + w * 1.3) + Math.sin(t * (3 + w * 12) - i * 1.4) * (0.04 + w * 0.05); });
    });
    s.waiting('fan', [{ kind: 'fan', x: site.fan, y: 0, power: 0 }]);
  },

  pins(s, site, p) {
    const f = bounds([site.solids[0]]), hex = PLAYER[p].hex, wood = [0xf3cf8e, 0xeabf78], n = 7, at = site.pinsAt;
    s.fixed('lane', (k) => {
      const X = f[0] - 0.3, w = (DEPTH - 0.24) / n;
      for (let i = 0; i < n; i++) k.slab(X, f[3] - 0.14, f[2], f[3], w - 0.006, 0.012, wood[i % 2], (i - (n - 1) / 2) * w);
      k.slab(X + 0.05, f[1] + 0.08, f[2] - 0.05, f[3] - 0.1, DEPTH - 0.16, 0.04, hex).slab(X + 0.1, f[1], f[2] - 0.1, f[1] + 0.12, DEPTH - 0.3, 0.03, C.navy);
      for (const z of [-1, 1]) k.slab(X, f[3] - 0.24, f[2], f[3] + 0.05, 0.14, 0.05, C.white, z * (DEPTH / 2 - 0.05));
      for (const x of [-2.1, -1.2, -0.3]) for (const z of [-0.5, 0, 0.5]) k.add(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 3), z ? 0xc98a3c : hex, x + (z ? 0 : 0.25), f[3] + 0.004, z, { ry: Math.PI / 2, sz: 1.3 });
      k.slab(at[0] - 0.45, f[3] - 0.01, at[3] + 0.4, f[3] + 0.006, DEPTH - 0.4, 0, 0xfff1cf);
      // backstop hoop over the pins
      for (const z of [-1, 1]) k.cyl(0.07, 0.07, 2.1, 0.02, C.stripe, 4.75, 1.05, z * 1.12, { n: 14 });
      k.box(0.16, 0.5, 2.5, 0.07, hex, 4.75, 2.1, 0);
    });
    s.waiting('pusher', [{ kind: 'pusher', x: -5.6, y: 0.72, h: 1.4 }]);
    s.waiting('pins', at.map((x, i) => ({ kind: 'pins', x, y: 0.6, n: i + 1 })));
  },
};

export function createScenery(order, site, playerIndex = 0) {
  const p = ((playerIndex % PLAYER.length) + PLAYER.length) % PLAYER.length || 0;
  const s = new Set3D(order, site, p);
  SCENES[order.id]?.(s, site, p);
  s.object.name = `scenery-${order.id}`;
  s.object.userData.floorY = Math.min(...site.solids.flat().map((q) => q[1])); // stand the lane on the room floor here
  const update = (dt = 0, t = 0, lane = null) => { for (const f of s.ticks) f(dt, t, lane); };
  update(0, 0, null);
  return { object: s.object, update, dispose() { for (const d of s.trash) d.dispose?.(); } };
}
