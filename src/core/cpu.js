// Computer opponents. They follow recipes that are known to work, using the same bench as
// everyone else, at a human pace and with human mistakes.
import RECIPES from './recipes.json' with { type: 'json' };
import { OP_TIME, applyOp, findSpot } from './recipes.js';
import { WELD_TIME } from './bench.js';
import { makeGroup, cloneGroup } from './shapes.js';

export const SKILL = {
  easy: { name: 'Trainee', pace: 2.7, think: [9, 16], slip: 0.5 },
  normal: { name: 'Regular', pace: 2.0, think: [6, 12], slip: 0.32 },
  hard: { name: 'Expert', pace: 1.35, think: [3, 6], slip: 0.12 },
};

export class Cpu {
  constructor(bench, order, moulds, skill, rand) {
    Object.assign(this, { bench, order, moulds, rand, skill: SKILL[skill] || SKILL.normal });
    this.x = 0; this.y = 3.5; this.locked = false; this.done = false; this.active = false;
    this.plan(this.skill.think);
  }
  get resting() { return !this.steps.length; }
  plan([a, b]) {
    const v = this.bench.site.variant ?? 0;
    // choose a mould first, so opponents do not all have the same idea
    const options = this.moulds.map((m) => (RECIPES[`${this.order.id}:${v}:${m}`] || []).slice().sort((p, q) => p.t - q.t)).filter((l) => l.length);
    const quick = options.filter((l) => l[0].t * this.skill.pace < 42);
    const from = this.rand.pick(quick.length ? quick : options.sort((p, q) => p[0].t - q[0].t).slice(0, 1)) || [];
    const pick = from[Math.floor(this.rand() ** 1.5 * from.length)];
    this.wait = a + (b - a) * this.rand();
    this.steps = []; this.made = []; this.weldingAt = null;
    if (!pick) return;
    const slip = this.rand() < this.skill.slip ? Math.floor(this.rand() * pick.parts.length) : -1;
    pick.parts.forEach((p, i) => {
      this.steps.push({ do: 'stamp', m: p.m, t: OP_TIME.stamp });
      for (const o of p.ops || []) this.steps.push({ do: 'op', o, t: OP_TIME[o[0]] * (o[0] === 'sq' || o[0] === 'turn' ? o[1] : 1) });
      const off = (i === slip ? (this.rand() < 0.5 ? -1 : 1) * this.rand.range(0.35, 0.9) : 0) + this.rand.range(-0.03, 0.03);
      this.steps.push({ do: 'place', x: p.x + off, y: p.y, t: OP_TIME.place, i });
    });
    const forget = slip >= 0 && this.rand() < 0.5;
    if (!forget) for (const w of pick.welds || []) this.steps.push({ do: 'weld', w, t: (WELD_TIME + 0.8) / this.skill.pace });
  }
  update(dt) {
    if (this.locked || !this.active) return;
    this.glide(dt);
    if ((this.wait -= dt) > 0) return;
    const s = this.steps[0];
    if (!s) { this.finish(); return; }
    if (!s.began) { s.began = true; this.begin(s); this.wait = s.t * this.skill.pace * this.rand.range(0.8, 1.2); return; }
    this.steps.shift();
    this.end(s);
    this.wait = 0.1;
  }
  glide(dt) {
    const t = this.to || [this.bench.site.zone.x0 + 1, 3.4], k = 1 - Math.exp(-dt * 4);
    this.x += (t[0] - this.x) * k; this.y += (t[1] - this.y) * k;
    if (this.bench.held) { this.bench.held.x = this.x; this.bench.held.y = this.y; }
  }
  begin(s) {
    const b = this.bench, z = b.site.zone;
    if (s.do === 'stamp') this.to = [z.x0 + 0.4, z.y1 - 0.8];
    if (s.do === 'op') this.to = [(z.x0 + z.x1) / 2, z.y1 - 1];
    if (s.do === 'place' && b.held) { const c = cloneGroup(b.held); s.ok = findSpot(b, c, s.x, s.y); this.to = [c.x, c.y]; }
    if (s.do === 'weld') {
      const [p, q] = s.w.map((i) => this.made[i]);
      s.ok = p && q && p !== q && b.groups.includes(p) && b.groups.includes(q) && b.touching(p, q);
      if (!s.ok) { s.t = 0; return; }
      const j = b.joint((p.x + q.x) / 2, (p.y + q.y) / 2) || { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      this.to = [j.x, j.y]; this.weldingAt = j; b.onEvent('weld', j);
    }
  }
  end(s) {
    const b = this.bench;
    if (s.do === 'stamp') { b.held = makeGroup(s.m, this.x, this.y); b.home = null; b.onEvent('stamp', { mould: s.m }); }
    if (s.do === 'op' && b.held) {
      const g = applyOp(b.held, s.o); if (g) { g.x = this.x; g.y = this.y; b.held = g; }
      b.onEvent({ sx: 'stretched', sy: 'stretched', sq: 'squash', cut: 'cut' }[s.o[0]] || 'turn', { x: this.x, y: this.y });
    }
    if (s.do === 'place' && b.held) {
      const g = b.held; b.held = null;
      if (findSpot(b, g, s.x, s.y)) { b.add(g); this.made[s.i] = g; b.onEvent('place', { g }); }
    }
    if (s.do === 'weld') {
      this.weldingAt = null; b.onEvent('weldoff');
      const [p, q] = s.w.map((i) => this.made[i]);
      if (s.ok && b.groups.includes(p) && b.groups.includes(q) && b.touching(p, q)) { b.weld(p, q); this.made = this.made.map((m) => (m === q ? p : m)); }
    }
  }
  finish() {
    if (!this.bench.live) { this.done = true; return; } // the game pulls its lever
    // live: if it has not worked after a while, sweep the bench and have another go
    this.idle = (this.idle || 0) + 0.1; this.wait = 0.1;
    if (this.idle > ({ bridge: 11, rain: 13 }[this.order.id] || 6)) { this.idle = 0; this.bench.clear(); this.plan([1, 3]); }
  }
  /** A welded-together live piece can snap; forget parts that no longer exist. */
  lock() { this.locked = true; this.bench.held = null; this.weldingAt = null; return true; }
}
