// The order book. Each order describes its scenery, starts its test, and judges it.
//   site(rand)        solids to build on, the zone you may build in, and what to draw
//   start(lane)       called once when the test (or the live order) begins
//   step(lane, dt)    called every physics step; calls lane.finish(pass, why)
import { Box, Circle, PrismaticJoint, Vec2, WheelJoint } from 'planck';
import { bounds, insideAny, rect, rng } from './geom.js';
import { worldPolys } from './shapes.js';


// ---- 1. Bridge the gap ----------------------------------------------------
const ROAD = 2;
function truck(lane, x) {
  const w = lane.world;
  const body = lane.box(x, ROAD + 0.72, 1.36, 0.34, 2.2, { friction: 0.3 });
  body.createFixture({ shape: Box(0.42, 0.24, Vec2(-0.22, 0.38), 0), density: 1.4, friction: 0.5 });
  body.createFixture({ shape: Box(0.2, 0.22, Vec2(0.46, 0.34), 0), density: 0.8, friction: 0.5 });
  const t = lane.actor('truck', { body, wheels: [], blocks: [0.75, 0.62] });
  for (const wx of [-0.44, 0.44]) {
    const wheel = w.createBody({ type: 'dynamic', position: Vec2(x + wx, ROAD + 0.36), angularDamping: 0.4 });
    wheel.createFixture({ shape: Circle(0.34), density: 1.6, friction: 1.5 });
    const j = w.createJoint(WheelJoint({ motorSpeed: -6.2, maxMotorTorque: 12, enableMotor: true, frequencyHz: 5, dampingRatio: 0.8 }, body, wheel, wheel.getPosition(), Vec2(0, 1)));
    t.wheels.push(lane.actor('wheel', { body: wheel, joint: j }));
  }
  return t;
}
const bridge = {
  id: 'bridge', name: 'Bridge the gap', text: 'Get the truck to the other side',
  tip: 'A slab, an arch or a row of supports. Long thin slabs snap in the middle.',
  liveText: 'Your truck sets off when you stop building',
  view: 'lanes', cam: { y: 1.9, w: 10.6, h: 5.4 }, live: true, limit: 11,
  site: () => ({
    solids: [rect(-7, 0, -2, ROAD), rect(2, 0, 7, ROAD), rect(-2.1, -0.6, 2.1, 0), rect(-2, 1.2, -1.62, 1.48), rect(1.62, 1.2, 2, 1.48)],
    zone: { x0: -3, x1: 3.2, y0: 0, y1: 5 }, ghost: null,
  }),
  start(l) { if (!l.live) l.data.truck = truck(l, -4.5); else l.data.next = 6; },
  step(l) {
    if (l.live && !l.result) {
      const d = l.data;
      if (d.truck && (d.truck.x > 5.6 || d.truck.y < 1 || l.t - d.sent > 8)) { this.removeTruck(l); d.next = l.t + 1.5; }
      if (!d.truck && l.t > d.next && !l.busy && l.groups.length && l.t > (l.lastAdd || 0) + 2.5) { d.truck = truck(l, -4.7); d.sent = l.t; l.events.push({ type: 'horn' }); }
    }
    const t = l.data.truck;
    if (!t) return;
    const flat = Math.cos(t.a) > 0.5;
    if (t.x > 2.75 && t.y > ROAD + 0.4 && flat) { l.finish(true, 'Made it across'); for (const w of t.wheels) { w.joint.setMotorSpeed(0); w.body.setAngularDamping(12); } }
    if (l.live) return;
    if (t.y < ROAD - 0.35) l.finish(false, 'Fell in');
    else if (!flat && l.t > 1) l.finish(false, 'Tipped over');
    else if (l.t > this.limit) l.finish(false, 'Got stuck');
  },
  removeTruck(l) {
    const t = l.data.truck;
    for (const a of [t, ...t.wheels]) { l.world.destroyBody(a.body); l.actors.splice(l.actors.indexOf(a), 1); }
    l.data.truck = null;
  },
};

// ---- 2. Ring the bell -----------------------------------------------------
const BELL = 5;
const bell = {
  id: 'bell', name: 'Ring the bell', text: 'Reach the bell and stay standing',
  tip: 'Stack tall on a wide foot. The floor rumbles during the test.', liveTip: 'Stack tall on a wide foot. Anything you let go of can topple.',
  liveText: 'First tower to touch the bell wins',
  view: 'row', cam: { y: 2.9, w: 8, h: 7.4 }, live: true, limit: 6,
  site: () => ({ solids: [rect(-1.7, -0.5, 1.7, 0)], zone: { x0: -3.2, x1: 3.2, y0: 0, y1: BELL + 0.45 }, bell: BELL }),
  start(l) {
    l.data.bell = l.actor('bell', { x: 0, y: BELL + 0.45, ring: 0 });
    l.data.touch = 0;
    if (!l.live) {
      l.ground.setType('kinematic');
      l.actor('platform', { body: l.ground });
    }
  },
  step(l, dt) {
    if (!l.live) l.ground.setLinearVelocity(Vec2(l.t > 0.4 && l.t < 3.4 ? 0.62 * Math.cos((l.t - 0.4) * Math.PI * 2 * 2) : (0 - l.ground.getPosition().x) * 4, 0));
    let hit = false;
    for (const [g, b] of l.bodies) {
      for (const p of worldPolys(g, b.getPosition().x, b.getPosition().y, b.getAngle())) {
        const o = bounds([p]);
        if (o.y1 > BELL - 0.02 && o.x1 > -0.55 && o.x0 < 0.55) hit = true;
      }
    }
    const d = l.data;
    d.bell.ring = hit ? Math.min(1, d.bell.ring + dt * 6) : Math.max(0, d.bell.ring - dt * 2);
    d.touch = hit ? d.touch + dt : 0;
    if (l.live) {
      if (d.touch > 0.6) l.finish(true, 'Rang the bell');
    } else if (l.t > 4.2 && (!hit || d.touch > 0.5)) l.finish(hit, hit ? 'Rang the bell' : (l.buildBounds()?.y1 ?? 0) > 3.6 ? 'Just missed' : 'Fell short');
  },
};

// ---- 3. Fill the hole -----------------------------------------------------
const HOLES = [
  { name: 'arrow', polys: [rect(-0.62, 0, 0.62, 1.12), [[-1.6, 1.12], [1.6, 1.12], [0, 2.72]]] },
  { name: 'step', polys: [rect(-1.4, 0, 1.4, 1.15), rect(-1.4, 1.15, 0, 2.5)] },
  { name: 'mushroom', polys: [rect(-0.6, 0, 0.6, 1.1), rect(-1.6, 1.1, 1.6, 2)] },
];
const HOLE_FILL = 0.5, HOLE_TOL = 0.13;
const hole = {
  id: 'hole', name: 'Fill the hole', text: 'Fit through the gap in the moving wall',
  tip: 'Fill more than half of the outline, and stay inside the lines.',
  view: 'row', cam: { y: 1.7, w: 8, h: 5 }, limit: 6,
  variants: HOLES.length,
  site: (rand, v = Math.floor(rand() * HOLES.length)) => ({
    solids: [rect(-3.2, -0.5, 3.2, 0)], zone: { x0: -3, x1: 3, y0: 0, y1: 4.4 }, hole: HOLES[v].polys, variant: v,
  }),
  /** How much of the outline is filled, and the worst point sticking out of it. */
  measure(polys, H) {
    const b = bounds(H); let n = 0, f = 0;
    for (let x = b.x0 + 0.04; x < b.x1; x += 0.08) for (let y = 0.04; y < b.y1; y += 0.08) if (insideAny(H, x, y)) { n++; if (insideAny(polys, x, y)) f++; }
    let out = null;
    for (const p of polys) for (let i = 0; i < p.length && !out; i++) {
      const a = p[i], c = p[(i + 1) % p.length];
      for (let k = 0; k < 6; k++) { const x = a[0] + (c[0] - a[0]) * k / 6, y = a[1] + (c[1] - a[1]) * k / 6; if (!insideAny(H, x, y, HOLE_TOL) && y > 0.02) { out = [x, y]; break; } }
    }
    return { fill: f / n, out };
  },
  need: HOLE_FILL,
  start(l) { l.data.wall = l.actor('holewall', { z: -9, hole: l.site.hole }); },
  step(l) {
    const w = l.data.wall;
    w.z = -9 + Math.max(0, l.t - 1.2) * 4.6;
    if (l.result || w.z < -0.6) return;
    const polys = [...l.bodies].flatMap(([g, b]) => worldPolys(g, b.getPosition().x, b.getPosition().y, b.getAngle()));
    const m = this.measure(polys, l.site.hole);
    l.finish(!m.out && m.fill >= HOLE_FILL, m.out ? 'Hit the wall' : m.fill >= HOLE_FILL ? 'Clean through' : `Only filled ${Math.round(m.fill * 100)}%`);
    if (m.out) l.data.smack = true; // the view throws the build forwards
  },
};

// ---- 4. Hold the elephant -------------------------------------------------
const LINE = 0.9;
const elephant = {
  id: 'elephant', name: 'Hold the elephant', text: 'Keep it above the line for five seconds',
  tip: 'Wide and squat wins. It shifts its weight, so spread your supports out.',
  view: 'row', cam: { y: 2.3, w: 8, h: 6.2 }, limit: 9, grip: 0.8,
  site: () => ({ solids: [rect(-3.2, -0.5, 3.2, 0)], zone: { x0: -2.6, x1: 2.6, y0: 0, y1: 2.6 }, line: LINE }),
  start(l) {
    const top = l.buildBounds()?.y1 ?? 0;
    const b = l.box(0, top + 0.5, 2.8, 0.24, 1.5, { friction: 0.9, damp: 0.5 });
    b.createFixture({ shape: Box(0.85, 0.6, Vec2(0, 0.72), 0), density: 5, friction: 0.6 });
    l.data.e = l.actor('elephant', { body: b });
  },
  step(l, dt) {
    const e = l.data.e, d = l.data;
    const low = e.y - 0.12 - Math.abs(Math.sin(e.a)) * 1.4;
    if (d.held === undefined && (l.t > 0.7)) d.held = 0;
    if (d.held !== undefined) {
      d.held += dt;
      e.body.applyTorque(Math.sin(d.held * 2.4) * 74 * Math.min(1, d.held), true);
    }
    e.lean = Math.sin((d.held || 0) * 2.4);
    if (l.t < 0.5) return;
    if (low < LINE - 0.06) l.finish(false, Math.abs(e.a) > 0.2 ? 'Tipped over' : 'Too low');
    else if (d.held >= 5) l.finish(true, 'Held the elephant');
  },
};

// ---- 5. Roll home ---------------------------------------------------------
const PAD = 2.6;
const slopeY = (x) => PAD + (x + 3.9) * -0.5;
const roll = {
  id: 'roll', name: 'Roll home', text: 'Get down the slope and stop on the target',
  tip: 'A ball rolls past and a cube stops short. Stretch or squash one into something in between.',
  view: 'lanes', cam: { y: 1.8, w: 13.4, h: 5.8 }, limit: 12, grip: 0.42,
  target: [2.45, 4.7],
  site: () => {
    const solids = [rect(-6.4, -0.5, -3.9, PAD), [[-3.9, -0.5], [1.3, -0.5], [1.3, 0], [-3.9, PAD]], rect(1.3, -0.5, 5.2, 0)];
    for (const x of [-2.6, -1.1, 0.3]) { const y = slopeY(x); solids.push([[x - 0.32, y + 0.1], [x + 0.32, y - 0.22], [x + 0.12, y + 0.06], [x - 0.12, y + 0.16]]); }
    return { solids, friction: 0.42, zone: { x0: -5.6, x1: -3.95, y0: PAD, y1: PAD + 2.4 }, target: [2.45, 4.7] };
  },
  start(l) {
    const b = l.box(-6.1, PAD + 0.62, 0.2, 1.2, 1, { type: 'kinematic', friction: 0.1 });
    l.data.push = l.actor('pusher', { body: b, h: 1.2 });
    l.data.still = 0;
  },
  step(l, dt) {
    const p = l.data.push;
    p.body.setLinearVelocity(Vec2(l.t > 0.3 && p.x < -4 ? 2.6 : 0, 0));
    if (l.t < 2) return;
    let m = 0, home = 0, past = 0, moving = false;
    for (const [, b] of l.bodies) {
      const c = b.getWorldCenter(), w = b.getMass();
      m += w; if (c.x > 2.45 && c.x < 4.7 && c.y > -0.3) home += w; if (c.x >= 4.7) past += w;
      if (b.getLinearVelocity().length() > 0.12 && c.y > -4) moving = true;
      if (Math.abs(b.getAngularVelocity()) > 0) b.setAngularVelocity(b.getAngularVelocity() * (1 - dt * (c.x > 1.3 ? 0.9 : 0)));
    }
    l.data.still = moving ? 0 : l.data.still + dt;
    if (l.data.still > 0.6 || l.t > this.limit) l.finish(home > m / 2, home > m / 2 ? 'Home' : past > m / 2 ? 'Overshot' : 'Stopped short');
  },
};

// ---- 6. Stay afloat -------------------------------------------------------
const WATER = 1.2, DROP = -2.85;
const afloat = {
  id: 'afloat', name: 'Stay afloat', text: 'Carry the duckling across and keep it dry',
  tip: 'Flat floats. Little walls stop the duckling sliding off.',
  view: 'lanes', cam: { y: 2, w: 12.2, h: 6.2 }, limit: 13, grip: 0.7,
  site: () => ({
    solids: [rect(-6.4, -0.8, -5.2, WATER + 0.25), rect(5.2, -0.8, 6.4, WATER + 0.25), rect(-5.2, -0.8, 5.2, -0.5)],
    lift: rect(-5.1, WATER - 0.35, -1.5, WATER - 0.15), zone: { x0: -5.1, x1: -1.5, y0: WATER - 0.15, y1: 4.2 }, water: WATER, drop: DROP,
  }),
  start(l) {
    const top = l.buildBounds()?.y1 ?? WATER;
    const b = l.world.createBody({ type: 'dynamic', position: Vec2(DROP, Math.max(top, WATER) + 0.75), angularDamping: 2 });
    b.createFixture({ shape: Box(0.3, 0.2, Vec2(0, -0.12), 0), density: 2.2, friction: 0.6 });
    b.createFixture({ shape: Circle(Vec2(0.08, 0.28), 0.2), density: 0.2, friction: 0.5 });
    l.data.duck = l.actor('duck', { body: b });
    l.data.liftY = 0;
    l.data.lift = l.box(-3.3, WATER - 0.25, 3.6, 0.2, 1, { type: 'kinematic' });
    l.actor('lift', { body: l.data.lift });
  },
  step(l) {
    const d = l.data, k = d.duck;
    d.lift.setLinearVelocity(Vec2(0, l.t > 1 && l.t < 3 ? -0.7 : 0));
    const wave = (x) => 0.22 * Math.sin(x * 1.6 - l.t * 2.6) * Math.min(1, l.t / 3);
    const push = l.float(WATER, -5.2, 5.2, l.t > 2 ? 1.35 : 0, wave);
    const p = k.body.getPosition();
    push(k.body, [rect(p.x - 0.3, p.y - 0.32, p.x + 0.3, p.y + 0.1)], 0.6);
    d.wet = p.y - 0.3 < WATER + wave(p.x) - 0.04 ? (d.wet || 0) + 1 : 0;
    if (l.t > 0.8 && d.wet > 14) l.finish(false, 'Got a dunking');
    else if (p.x > 3.5) l.finish(true, 'Dry as a bone');
    else if (l.t > this.limit) l.finish(false, 'Never arrived');
  },
};

// ---- 7. Catch the rain ----------------------------------------------------
const RAIN = 30, KEEP = 12;
const rain = {
  id: 'rain', name: 'Catch the rain', text: `Hold on to ${KEEP} falling marbles`,
  tip: 'It needs a bowl, and nobody has a bowl mould. Build walls, or stretch a ring and cut it in half.',
  liveText: `First to hold ${KEEP} marbles at once wins`,
  view: 'row', cam: { y: 2.5, w: 8, h: 6.8 }, live: true, limit: 9, grip: 0.7, keep: KEEP,
  site: () => ({ solids: [rect(-1.1, -0.5, 1.1, 0.5)], zone: { x0: -2.3, x1: 2.3, y0: 0.5, y1: 3.6 }, cloud: 4.6 }),
  start(l) { l.data = { marbles: [], n: 0, next: l.live ? 4 : 1, rand: rng(77), hold: 0 }; l.data.cloud = l.actor('cloud', { x: 0, y: 4.9, count: 0 }); },
  step(l, dt) {
    const d = l.data;
    if (l.t > d.next && (l.live || d.n < RAIN)) {
      d.n++; d.next = l.t + (l.live ? 0.28 : 0.13);
      const b = l.world.createBody({ type: 'dynamic', position: Vec2(d.rand.range(-1.15, 1.15), 4.5), bullet: true });
      b.createFixture({ shape: Circle(0.12), density: 1.6, friction: 0.25, restitution: 0.18 });
      d.marbles.push(l.actor('marble', { body: b, hue: d.n % 5 }));
    }
    let kept = 0;
    for (let i = d.marbles.length - 1; i >= 0; i--) {
      const m = d.marbles[i], p = m.body.getPosition();
      // live: marbles that land on the bare stand pop, or they would act as ball bearings under the build
      if (l.live && p.y < 0.66 && p.y > 0.4) m.low = (m.low || 0) + dt; else m.low = 0;
      if (p.y < -2.5 || m.low > 0.35) { l.world.destroyBody(m.body); d.marbles.splice(i, 1); l.actors.splice(l.actors.indexOf(m), 1); continue; }
      if (p.y > 0.7 && m.body.getLinearVelocity().length() < 1.2) kept++;
    }
    d.cloud.count = kept;
    if (l.live) { d.hold = kept >= KEEP ? d.hold + dt : 0; if (d.hold > 0.5) l.finish(true, `Held ${kept}`); }
    else if (d.n >= RAIN && l.t > d.next + 2.2 && ((d.hold = kept >= KEEP ? d.hold + dt : 0) > 0.6 || l.t > d.next + 4)) l.finish(kept >= KEEP, kept >= KEEP ? `Held ${kept}` : `Only ${kept} held`);
  },
};

// ---- 8. Unlock the door ---------------------------------------------------
const KEYS = [[0.55, 1.35, 0.55], [1.35, 0.55, 1.0], [0.55, 0.95, 1.4]];
const PINS = [-1.5, 0, 1.5], KEY_TOL = 0.24;
const key = {
  id: 'key', name: 'Unlock the door', text: 'Make a key that lifts all three pins to their marks',
  tip: 'Match the height of each notch. Close is good enough.',
  view: 'row', cam: { y: 1.7, w: 8, h: 5.4 }, limit: 5, grip: 0.9,
  variants: KEYS.length,
  site: (rand, v = Math.floor(rand() * KEYS.length)) => ({
    solids: [rect(-2.6, -0.5, 2.6, 0)], zone: { x0: -2.4, x1: 2.4, y0: 0, y1: 2.6 }, notches: KEYS[v].map((h, i) => [PINS[i], h]), tol: KEY_TOL, variant: v,
  }),
  start(l) {
    l.data.pins = l.site.notches.map(([x, h]) => {
      const b = l.world.createBody({ type: 'dynamic', position: Vec2(x, 3), fixedRotation: true });
      b.createFixture({ shape: Box(0.14, 0.6, Vec2(0, 0.6), 0), density: 1.2, friction: 0.05 });
      l.world.createJoint(PrismaticJoint({ enableLimit: true, lowerTranslation: -2.98, upperTranslation: 0.1 }, l.ground, b, Vec2(x, 3), Vec2(0, 1)));
      return l.actor('pin', { body: b, h, ok: false });
    });
    l.data.door = l.actor('door', { open: 0 });
  },
  step(l, dt) {
    const d = l.data;
    for (const p of d.pins) p.ok = Math.abs(p.y - p.h) < KEY_TOL;
    if (l.t > 2.6 && !l.result) { const n = d.pins.filter((p) => p.ok).length; l.finish(n === 3, n === 3 ? 'Click! Open' : `${n} of 3 pins lined up`); }
    if (l.result?.pass) d.door.open = Math.min(1, d.door.open + dt);
  },
};

// ---- 9. Beat the wind -----------------------------------------------------
const TALL = 1.5;
const wind = {
  id: 'wind', name: 'Beat the wind', text: 'Stay put and still reach the line',
  tip: 'Heavy and wide at the bottom, and weld it. Rings let most of the wind through.',
  view: 'lanes', cam: { y: 1.9, w: 11.6, h: 5.4 }, limit: 8, grip: 0.75,
  site: () => ({ solids: [rect(-6, -0.5, 6, 0)], friction: 0.75, zone: { x0: -1.8, x1: 1.8, y0: 0, y1: 3.8 }, tall: TALL, fan: -4.6 }),
  start(l) { l.data.fan = l.actor('fan', { x: -4.6, y: 0, power: 0 }); },
  step(l, dt) {
    const t = l.t - 0.6;
    const q = t < 0 || t > 6 ? 0 : Math.min(1, t / 2.5) * (0.86 + 0.14 * Math.sin(t * 5));
    l.data.fan.power = q;
    if (q > 0) for (let y = 0.06; y < 4; y += 0.12) {
      let hit = null;
      l.world.rayCast(Vec2(-3.8, y), Vec2(5.5, y), (f, p, n, frac) => { if (!f.getBody().isDynamic()) return -1; hit = [f, p.clone()]; return frac; });
      if (hit) {
        const [f, p] = hit, v = f.getBody().getLinearVelocity().x;
        const holes = f.getUserData()?.piece?.mould === 'ring' ? 0.4 : 1;
        f.getBody().applyForce(Vec2(0.12 * 7.2 * q * holes * Math.max(0, 1 - v / 6), 0), p, true);
      }
    }
    if (l.t < 0.6) l.data.h0 = l.buildBounds()?.y1 ?? 0;
    if (l.t > 7) {
      const b = l.buildBounds();
      let near = 0; for (const [, o] of l.bodies) if (Math.abs(o.getWorldCenter().x) < 2.6) near += o.getMass();
      const stay = b && near > l.totalMass() * 0.6, up = b && b.y1 >= TALL - 0.04;
      l.finish(!!(stay && up), stay && up ? 'Still standing' : l.data.h0 < TALL - 0.04 ? 'Too short' : stay ? 'Knocked flat' : 'Blown away');
    }
  },
};

// ---- 10. Knock them down --------------------------------------------------
export const PIN = { mass: 2, speed: 6.5, first: 1.25, gap: 0.95 };
const pins = {
  id: 'pins', name: 'Knock them down', text: 'One push. Topple all ten pins',
  tip: 'Round shapes roll right through. Anything else needs more weight or height.',
  view: 'lanes', cam: { y: 1.6, w: 13, h: 5.2 }, limit: 8, grip: 0.35,
  site: () => ({ solids: [rect(-6.4, -0.5, 5.2, 0)], friction: 0.35, zone: { x0: -4.9, x1: -2.9, y0: 0, y1: 2.4 }, pinsAt: [0, 1, 2, 3].map((i) => PIN.first + i * PIN.gap) }),
  start(l) {
    const b = l.box(-5.6, 0.72, 0.24, 1.4, 1, { type: 'kinematic', friction: 0.1 });
    l.data.push = l.actor('pusher', { body: b, h: 1.4 });
    l.data.rows = l.site.pinsAt.map((x, i) => {
      const n = i + 1, p = l.world.createBody({ type: 'dynamic', position: Vec2(x, 0.6), angularDamping: 0.3 });
      p.createFixture({ shape: Box(0.15, 0.6), density: n * PIN.mass, friction: 0.5, restitution: 0.1 });
      return l.actor('pins', { body: p, n, x0: x });
    });
  },
  step(l) {
    const p = l.data.push;
    p.body.setLinearVelocity(Vec2(l.t > 0.6 && p.x < -3 ? PIN.speed : 0, 0));
    const down = l.data.rows.reduce((s, r) => s + (Math.cos(r.a) < 0.75 || r.y < -0.2 ? r.n : 0), 0);
    l.data.down = down;
    if (down === 10) l.finish(true, 'All ten!');
    else if (l.t > 6.5) l.finish(false, down ? `Only ${down} down` : l.data.rows.some((r) => Math.abs(r.a) > 0.03 || Math.abs(r.x - r.x0) > 0.03) ? 'Not enough push' : 'Never reached them');
  },
};

export const ORDERS = [bridge, bell, hole, elephant, roll, afloat, rain, key, wind, pins];
export const orderById = (id) => ORDERS.find((o) => o.id === id);
export const LIVE_ORDERS = ORDERS.filter((o) => o.live);
export function makeSite(order, seed, variant) { const s = order.site(rng(seed), variant); if (s.lift) s.solids = [...s.solids, s.lift]; return s; }
