// What a person's hands are doing: one cursor, one tool, one button. Mouse, keyboard and
// gamepad all drive this same object.
import { bounds } from './geom.js';
import { worldPolys } from './shapes.js';
import { WELD_TIME } from './bench.js';

export const TOOLS = ['hand', 'stretch', 'squash', 'cut', 'weld'];
const SNAP15 = Math.PI / 12;

export class Hands {
  constructor(bench, moulds) {
    this.bench = bench; this.moulds = moulds;
    const z = bench.site.zone;
    this.x = (z.x0 + z.x1) / 2; this.y = (z.y0 + z.y1) / 2;
    this.tool = 'hand'; this.angle = Math.PI / 2; this.last = -1;
    this.hover = null; this.welding = null; this.drag = null; this.locked = false; this.active = false;
    this.emit = (n, d) => bench.onEvent(n, d);
  }
  get busy() { return !!this.welding; }

  move(x, y) {
    if (x === this.x && y === this.y && !this.fresh) return;
    this.fresh = false; this.x = x; this.y = y;
    const b = this.bench;
    if (this.drag && Math.hypot(x - this.drag.x, y - this.drag.y) > 0.25) this.drag.moved = true;
    if (b.held) b.moveHeld(x, y);
    else if (b.pull) b.stretchTo(x, y);
    this.look();
  }
  look() {
    const b = this.bench;
    this.hover = this.locked || b.held || this.welding ? null : b.pull ? b.pull.g : b.pick(this.x, this.y);
    this.joint = this.tool === 'weld' && !b.held && !this.welding ? b.joint(this.x, this.y) : null;
  }
  /** Where the blade would go right now. */
  blade() {
    if (this.tool !== 'cut' || this.bench.held || this.locked) return null;
    const d = this.drag;
    if (d?.cut && Math.hypot(this.x - d.x, this.y - d.y) > 0.35) {
      const a = Math.round(Math.atan2(this.y - d.y, this.x - d.x) / SNAP15) * SNAP15;
      return this.centre({ x: (this.x + d.x) / 2, y: (this.y + d.y) / 2, a });
    }
    return this.centre({ x: this.x, y: this.y, a: this.angle });
  }
  centre(c) {
    const g = this.bench.pick(c.x, c.y);
    c.g = g;
    if (!g) return c;
    // settle on the middle, or on a corner, when the blade is close to one
    const nx = -Math.sin(c.a), ny = Math.cos(c.a), b = bounds(worldPolys(g)), D = nx * c.x + ny * c.y;
    let best = 0.16, to = null;
    for (const p of [[(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], ...worldPolys(g).filter((q) => q.length < 6).flat()]) {
      const k = nx * p[0] + ny * p[1] - D;
      if (Math.abs(k) < best) { best = Math.abs(k); to = k; }
    }
    if (to !== null) { c.x += nx * to; c.y += ny * to; }
    return c;
  }

  stamp(mould) {
    if (this.locked || this.welding || !this.active || !this.moulds.includes(mould)) { this.emit('nope', { why: this.active && !this.moulds.includes(mould) ? 'That mould is broken' : '' }); return; }
    this.endDrag();
    this.tool = 'hand'; this.last = this.moulds.indexOf(mould);
    this.bench.stamp(mould, this.x, this.y);
    this.look();
  }
  nextMould(d = 1) { const n = this.moulds.length; this.last = (this.last + d + n) % n; this.stamp(this.moulds[this.last]); }
  setTool(t) { if (this.locked || this.welding) return; this.endDrag(); if (this.bench.held) this.bench.place(); this.tool = t; this.emit('tool'); this.look(); }
  nextTool(d = 1) { this.setTool(TOOLS[(TOOLS.indexOf(this.tool) + d + TOOLS.length) % TOOLS.length]); }

  down() {
    const b = this.bench;
    if (this.locked || this.welding || !this.active) return;
    if (b.held) { b.place(); this.look(); return; }
    const g = b.pick(this.x, this.y);
    this.drag = { x: this.x, y: this.y, moved: false };
    if (this.tool === 'hand') { if (g) { b.grab(g, this.x, this.y); this.drag.carry = true; } }
    else if (this.tool === 'stretch') { if (!b.beginStretch(g, this.x, this.y)) this.drag = null; }
    else if (this.tool === 'squash') { if (g) b.squash(g); }
    else if (this.tool === 'cut') this.drag.cut = true;
    else if (this.tool === 'weld') {
      const j = b.joint(this.x, this.y);
      if (j) { this.welding = { ...j, t: 0 }; this.emit('weld', j); } else this.emit('nope', { why: 'Nothing touches here' });
    }
    this.look();
  }
  up() {
    const d = this.drag, b = this.bench;
    if (!d) return;
    if (d.cut) { const c = this.blade(); this.drag = null; if (c?.g) b.cut(c.g, c.x, c.y, c.a); }
    else if (d.carry) { this.drag = null; if (d.moved && b.held) b.place(); }
    else this.endDrag();
    this.look();
  }
  endDrag() { this.drag = null; if (this.bench.pull) this.bench.endStretch(); }
  turn(d = 1) {
    if (this.locked || this.welding || !this.active || this.bench.pull) return;
    if (this.bench.held) this.bench.turn(d);
    else if (this.tool === 'cut') { this.angle = (this.angle + d * Math.PI / 4) % Math.PI; this.emit('turn'); }
    else if (this.hover) this.bench.turn(d, this.hover);
  }
  undo() { if (this.locked || this.welding || !this.active) return; this.endDrag(); this.bench.undo(); this.look(); }
  bin() { if (this.locked || this.welding || !this.active) return; this.endDrag(); this.bench.bin(this.bench.held || this.hover || undefined); this.look(); }

  update(dt) {
    if (this.bench.live && !this.locked) this.look(); // live pieces move on their own
    const w = this.welding;
    if (!w) return;
    w.t += dt;
    if (this.bench.live) { const j = this.bench.groups.includes(w.a) && this.bench.groups.includes(w.b) && this.bench.touching(w.a, w.b); if (!j) { this.welding = null; this.emit('nope', { why: 'They came apart' }); this.emit('weldoff'); return; } }
    if (w.t >= WELD_TIME) { this.welding = null; this.emit('weldoff'); this.bench.weld(w.a, w.b); this.look(); }
  }
  /** Pull the lever. Anything still in hand is put down first. */
  lock() {
    if (this.locked || !this.active) return false;
    this.endDrag();
    if (this.welding) { this.welding = null; this.emit('weldoff'); }
    if (this.bench.held && !this.bench.place()) this.bench.cancelHold(true);
    this.locked = true; this.hover = null; this.joint = null;
    return true;
  }
}
