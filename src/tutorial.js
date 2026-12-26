// The first shift: one guided bridge, then a quick go with the other tools.
import { bounds, rng } from './core/geom.js';
import { worldPolys } from './core/shapes.js';
import { orderById } from './core/orders.js';

const wide = (b) => b.groups.some((g) => bounds(worldPolys(g)).w > 3.3);
const upTop = (b) => b.groups.some((g) => { const q = bounds(worldPolys(g)); return q.w > 3.3 && q.y0 > 1.3 && q.y0 < 1.65 && Math.abs((q.x0 + q.x1) / 2) < 0.4; });
const BRIDGE = [
  { title: 'Get the truck across', text: 'Click the cube mould to stamp a cube.', point: '[data-v=cube]', on: 'stamp' },
  { title: 'Put it in the gap', text: 'Move it over the gap and click. Pieces drop and snap into place.', on: 'place' },
  { title: 'Make it longer', text: 'Choose Stretch.', point: '[data-v=stretch]', when: (t) => t.hands.tool === 'stretch' },
  { title: 'Pull!', text: 'Press on the cube and drag sideways until it fills the gap.', when: (t) => wide(t.bench) && !t.bench.pull },
  { title: 'Lift it up', text: 'Choose Move, pick up your slab and rest it on the two ledges at the top.', point: '[data-v=hand]', when: (t) => upTop(t.bench) },
  { title: 'Lock it in', text: 'Pull the lever. In a match, the first to lock in scores most, if it works.', point: '.lever', on: 'locked' },
];
const SHOP = [
  { title: 'Three more tools', text: 'Stamp any two shapes and place them side by side, touching.', when: (t) => t.bench.groups.length >= 2 && !!t.anyJoint() },
  { title: 'Squash', text: 'Choose Squash and click a shape. It gets flatter and wider.', point: '[data-v=squash]', on: 'squash' },
  { title: 'Cut', text: 'Choose Cut and click a shape to slice it. Drag a line for any angle. This is how you replace a broken mould.', point: '[data-v=cut]', on: 'cut' },
  { title: 'Weld', text: 'Choose Weld and click where two shapes touch. It takes two seconds and holds for good.', point: '[data-v=weld]', on: 'welded' },
];

export class Tutorial {
  constructor(game, h) { this.game = game; this.h = h; }
  /** If someone has worked themselves into a corner, say how to get out. */
  stuck() { const g = this.bench.groups; return this.steps === BRIDGE && this.i > 1 && this.i < 5 && !this.bench.held && !this.bench.pull && (!g.length || g.every((q) => { const b = bounds(worldPolys(q)); return b.h > 1.4 || b.w < 0.95; })); }
  begin() { this.room('bridge', BRIDGE); }
  room(id, steps) {
    const g = this.game;
    g.wipe(); g.rand = rng(3); g.live = false; g.broken = []; g.order = orderById(id);
    const p = { i: 0, kind: 'mouse', human: true, device: 'mouse' };
    g.players = [p];
    g.openBenches([p], g.order, 1, false);
    g.hud('', '', ''); g.el.order.remove(); g.el.right.querySelector('#moulds').remove(); g.el.right.querySelector('#scores').remove();
    g.state = 'build'; g.elapsed = 0; g.clock = 60;
    this.seat = g.seats[0]; this.hands = this.seat.hands; this.bench = this.seat.bench; this.hands.active = true;
    if (id !== 'bridge') this.seat.panel.lever.remove();
    this.steps = steps; this.i = -1; this.next();
    g.audio.music('build', { intensity: 0.1 });
  }
  next() {
    this.i++; this.seen = null; this.pulse(null);
    const s = this.steps[this.i];
    if (!s) { this.wrap(); return; }
    this.coach(s.title, s.text, this.i, this.steps.length);
    if (s.point) this.pulse(s.point);
    const lever = this.seat.panel.lever; if (lever) lever.style.display = s.on === 'locked' ? '' : 'none';
    if (this.i) this.game.audio.play('point', { pitch: 1 + this.i * 0.08 });
  }
  pulse(sel) { const r = this.game.root; r.querySelectorAll('.pulse').forEach((e) => e.classList.remove('pulse')); if (sel) r.querySelector('.panel ' + sel)?.classList.add('pulse'); }
  coach(title, text, i, n, buttons = '<button class="btn alt sm" data-go="menu">Skip</button>') {
    this.game.root.querySelector('#coach')?.remove();
    this.game.root.append(this.h(`<div class="card" id="coach"><h3>${title}</h3><p>${text}</p>${n ? `<div class="dots">${Array.from({ length: n }, (_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>` : ''}${i === 0 || !n ? buttons : ''}</div>`));
  }
  anyJoint() { const g = this.bench.groups; for (const a of g) for (const b of g) if (a !== b && this.bench.touching(a, b)) return true; return false; }
  event(name) { if (this.steps?.[this.i]?.on === name) this.seen = name; }
  locked() { this.testing = 1.2; this.pulse(null); this.game.root.querySelector('#coach')?.remove(); }
  update(dt) {
    if (this.testing) { if ((this.testing -= dt) <= 0) { this.testing = 0; this.game.test(); } return; }
    const s = this.steps[this.i];
    const stuck = !!this.stuck();
    if (stuck !== this.was) { this.was = stuck; const p = this.game.root.querySelector('#coach p'); if (p) p.textContent = stuck ? 'That one will not reach. Press undo, or bin it and stamp a fresh cube.' : s.text; }
    if (s && (this.seen || s.when?.(this))) this.next();
  }
  tested(r) {
    const g = this.game; g.state = 'verdict'; g.clock = 1e9; g.audio.loop('motor', false);
    if (r.pass) this.coach('That is one order done!', 'You are already an engineer.', 0, 0, '<button class="btn sm" data-go="learnMore">Next: more tools</button><button class="btn alt sm" data-go="menu">Skip</button>');
    else this.coach(`${r.why}. It happens!`, 'A good slab fills the whole gap and rests on both ledges.', 0, 0, '<button class="btn sm" data-go="learn">Try again</button><button class="btn alt sm" data-go="menu">Skip</button>');
    g.el.clock.classList.add('hide');
  }
  more() { this.room('elephant', SHOP); }
  wrap() {
    this.game.audio.play('win'); this.hands.active = false;
    this.coach('You are ready for the floor', 'In a match, the mould the winner used most breaks for everyone. The fifth order is live: no levers, double points.', 0, 0, '<button class="btn sm" data-go="setup2">Start a match</button><button class="btn alt sm" data-go="menu">Menu</button>');
  }
}
