// Everything in a lane that moves and is not a piece. Scenery uses the same models, standing
// still, as the "waiting" versions people see while they build.
import * as THREE from 'three';
import { C, PLAYER } from './palette.js';
import { Bendy, instanced, model, node, outline } from './scenery-kit.js';

/** Where the stars wait during building, so a test can start without them jumping. */
export const WAIT = { elephant: 2.88, duck: 3.7 };
const SKIN = 0xa3bdd3, SKIN_DARK = 0x86a2bb, BLUSH = 0xff9dbb, YOLK = 0xffd02e, BEAK = 0xff8a1f;
const ease = (from, to, dt, k = 8) => from + (to - from) * (1 - Math.exp(-k * dt));

function view(object, tick, extra) {
  return {
    object,
    update(a, dt, lane) {
      object.position.set(a.x || 0, a.y || 0, 0); object.rotation.z = a.a || 0;
      tick?.(a, dt || 0, lane);
    },
    ...extra,
  };
}
/** Slide from the waiting spot to wherever the body really is over the first third of a second. */
function arriving(object, waitY) {
  let off = null, t = 0;
  return (a, dt, lane) => {
    if (!lane) return;
    if (off === null) off = lane.t < 0.1 ? waitY - a.y : 0;
    t += dt;
    object.position.y += off * Math.max(0, 1 - t / 0.35) ** 2;
  };
}

const make = {
  // ---- bridge ------------------------------------------------------------
  truck(a, order, p) {
    const col = PLAYER[p], body = model(`truck${p}`, (k) => {
      k.box(1.42, 0.17, 0.62, 0.06, C.navy, 0, -0.07, 0);
      for (const x of [-0.44, 0.44]) k.cyl(0.06, 0.06, 0.86, 0.02, C.dark, x, -0.34, 0, { rx: Math.PI / 2, n: 12 });
      k.box(0.96, 0.7, 1.02, 0.09, C.orange, -0.24, 0.37, 0);
      k.box(0.98, 0.09, 1.045, 0.04, col.hex, -0.24, 0.17, 0);
      k.box(0.42, 0.62, 0.94, 0.11, C.white, 0.5, 0.3, 0);
      k.box(0.13, 0.27, 0.8, 0.05, C.navy, 0.665, 0.41, 0);                  // windscreen
      k.box(0.2, 0.2, 0.955, 0.03, C.navy, 0.565, 0.43, 0);                  // side windows
      k.box(0.09, 0.022, 0.96, 0.01, C.steel, 0.42, 0.2, 0);                 // door handle
      k.box(0.12, 0.1, 0.9, 0.045, C.orange, 0.7, -0.04, 0);                 // bumper
      for (const z of [-0.3, 0.3]) k.ball(0.075, 0xfff3b0, 0.7, 0.13, z, { sx: 0.6, n: 14 }).ball(0.05, 0xfff8d8, 0.735, 0.13, z, { sx: 0.5, n: 10, f: 'glow' });
      k.cyl(0.075, 0.06, 0.1, 0.03, col.hex, 0.46, 0.66, 0, { n: 16 });      // roof light
      k.cyl(0.035, 0.035, 0.42, 0.015, C.steel, 0.24, 0.52, -0.36, { f: 'metal', n: 12 });
      for (const z of [-0.36, 0.36]) k.box(0.03, 0.08, 0.12, 0.01, C.coral, -0.725, 0.12, z);
    });
    const puffs = [0, 1, 2].map(() => model('puff', (k) => k.ball(0.09, 0xffffff, 0, 0, 0, { n: 12, f: 'matte' })));
    const inner = node(body), root = node(inner, ...puffs);
    let t = 0, last = null, go = 0;
    return view(root, (b, dt) => {
      t += dt;
      const v = last === null || !dt ? 0 : Math.abs(b.x - last) / dt; last = b.x;
      go = ease(go, Math.min(1, v), dt);
      inner.position.y = Math.sin(t * 34) * 0.006; inner.rotation.z = Math.sin(t * 9) * 0.006 * (1 + go);
      puffs.forEach((q, i) => {
        const s = (t * 1.5 + i / 3) % 1;
        q.visible = go > 0.15; q.position.set(-0.78 - s * 0.55 * go, 0.05 + s * 0.35, -0.3); q.scale.setScalar(0.5 + s * 0.9 * (1 - s * s) + 0.001);
      });
    });
  },
  wheel() {
    return view(model('wheel', (k) => {
      for (const z of [-0.4, 0.4]) {
        const s = Math.sign(z);
        k.cyl(0.34, 0.34, 0.24, 0.085, C.navy, 0, 0, z, { rx: Math.PI / 2, n: 32 });
        k.cyl(0.17, 0.17, 0.06, 0.03, C.white, 0, 0, z + s * 0.11, { rx: Math.PI / 2, n: 24 });
        for (let i = 0; i < 5; i++) { const q = i * Math.PI * 0.4; k.ball(0.022, C.steel, Math.cos(q) * 0.105, Math.sin(q) * 0.105, z + s * 0.142, { n: 8 }); }
        k.ball(0.045, C.orange, 0, 0, z + s * 0.14, { sz: 0.5, n: 12 });
      }
    }));
  },

  // ---- bell --------------------------------------------------------------
  bell() {
    const TOP = 0.8; // pivot on the beam, above the actor's own position
    const swing = model('bell', (k) => {
      const gold = 0xe9a11c, f = 'metal';
      k.cyl(0.035, 0.035, 0.46, 0.01, C.white, 0, -0.2, 0, { n: 12 });
      k.lathe([[0, -0.36], [0.13, -0.37], [0.21, -0.42], [0.26, -0.52], [0.3, -0.7], [0.36, -0.9], [0.46, -1.07], [0.53, -1.13], [0.55, -1.17], [0.53, -1.215], [0.47, -1.21], [0.42, -1.14], [0.3, -0.95], [0.2, -0.6], [0, -0.5]].reverse(), gold, 0, 0, 0, { f, n: 40 });
      k.torus(0.325, 0.022, 0xffc84a, 0, -0.8, 0, { rx: Math.PI / 2, f });
      k.torus(0.52, 0.035, 0xffc84a, 0, -1.16, 0, { rx: Math.PI / 2, f });
    });
    const clap = model('clapper', (k) => k.cyl(0.03, 0.03, 0.6, 0.01, C.navy, 0, -0.3, 0, { n: 10 }).ball(0.125, C.navy, 0, -0.62, 0));
    clap.position.y = -0.55; swing.add(clap); swing.position.y = TOP;
    const flash = model('flash', (k) => { for (let i = 0; i < 7; i++) { const q = -0.12 + (i / 6) * (Math.PI + 0.24); k.box(0.3, 0.085, 0.085, 0.03, C.coral, Math.cos(q) * 1.02, Math.sin(q) * 1.02, 0, { rz: q, f: 'glow' }); } });
    flash.position.y = 0.02;
    let t = 0;
    return view(node(swing, flash), (b, dt) => {
      t += dt;
      const r = b.ring || 0;
      swing.rotation.z = Math.sin(t * 13) * 0.3 * r + Math.sin(t * 1.7) * 0.025;
      clap.rotation.z = -Math.sin(t * 13 - 0.9) * 0.55 * r;
      flash.visible = r > 0.05; flash.scale.setScalar(0.8 + 0.2 * r + 0.07 * Math.sin(t * 20));
    });
  },
  platform(a, order, p) {
    return view(model(`platform${p}`, (k) => {
      k.cyl(1.7, 1.7, 0.2, 0.06, PLAYER[p].hex, 0, -0.1, 0, { n: 56 });
      k.cyl(1.78, 1.74, 0.34, 0.08, C.navy, 0, -0.33, 0, { n: 56 });
    }));
  },

  // ---- hole --------------------------------------------------------------
  holewall(a, order, p) {
    const H = a.hole || [], key = `holewall${p}${JSON.stringify(H)}`;
    const wall = model(key, (k) => {
      const W = 3.5, TOP = 4.3, loop = H.length ? outline(H) : [], hex = PLAYER[p].hex;
      // the hole reaches the floor, so the wall's own outline steps up and around it
      const i = loop.findIndex((q, n) => q[1] < 1e-5 && loop[(n + 1) % loop.length][1] < 1e-5);
      const gap = []; for (let n = 0; n < loop.length; n++) gap.push(loop[(i - n + loop.length) % loop.length]);
      const face = (w, top) => [[-w, 0.015], ...gap.map(([x, y]) => [x, Math.max(y, 0.015)]), [w, 0.015], [w, top], [-w, top]];
      k.extrude(face(W, TOP), 0.3, 0.05, C.cream, -0.15);
      for (const x of [-W, W]) k.box(0.2, TOP + 0.1, 0.46, 0.09, hex, x, TOP / 2 + 0.03, -0.15);
      k.box(W * 2 + 0.2, 0.26, 0.46, 0.09, hex, 0, TOP, -0.15);
      gap.forEach((q, n) => { // a bright rim round the hole
        const r = gap[n + 1]; if (!r) return;
        const L = Math.hypot(r[0] - q[0], r[1] - q[1]), rz = Math.atan2(r[1] - q[1], r[0] - q[0]);
        k.box(L + 0.1, 0.1, 0.1, 0.04, C.stripe, (q[0] + r[0]) / 2 + Math.cos(rz + Math.PI / 2) * 0.05, Math.max(0.06, (q[1] + r[1]) / 2 + Math.sin(rz + Math.PI / 2) * 0.05), 0.0, { rz });
      });
      for (const x of [-W + 0.02, W - 0.02]) { k.box(0.36, 0.3, 0.9, 0.08, C.navy, x, -0.12, -0.15); for (const z of [-0.45, 0.15]) k.cyl(0.17, 0.17, 0.2, 0.05, C.navy, x, -0.32, z, { rz: Math.PI / 2, n: 20 }); }
      // it is rather pleased with itself
      for (const s of [-1, 1]) { k.eye(0.25, s * 0.36 - 2.35, 3.42, 0.02, 0.35, -0.3); k.box(0.44, 0.09, 0.1, 0.04, C.navy, s * 0.36 - 2.35, 3.76, 0.12, { rz: s * 0.3 }); }
      k.smile(0.26, 0.04, C.navy, -2.35, 3.14, 0.04);
    });
    return view(wall, (b, dt, lane) => {
      let z = b.z ?? -9;
      if (lane?.data?.smack) z = Math.min(z, -0.35);        // stopped dead by a build that sticks out
      const past = Math.max(0, z - 1.1);                    // once through, it sinks out of the way
      wall.position.set(0, -Math.min(6, past * 2.2), Math.min(z, 2.6)); wall.visible = past < 2.2;
    });
  },

  // ---- elephant ----------------------------------------------------------
  elephant(a, order, p) {
    const col = PLAYER[p];
    const board = model(`eboard${p}`, (k) => {
      k.box(2.8, 0.24, 1.7, 0.08, col.hex, 0, 0, 0);
      for (const x of [-1.05, -0.35, 0.35, 1.05]) k.ball(0.065, 0xffe08a, x, 0, 0.85, { sz: 0.6, n: 14 });
    });
    const torso = model(`etorso${p}`, (k) => {
      k.ball(0.55, SKIN, 0, 0.8, -0.08, { sx: 0.98, sy: 0.93, sz: 1.2, n: 32 });
      const wrap = (z0, z1, up, hex) => { // a blanket: a band that follows the body, just proud of it
        const at = (z, d) => [0.55 * Math.sqrt(1 - (z / 0.66) ** 2) + d, z], P = [at(z0, -0.05)];
        for (let i = 0; i <= 10; i++) P.push(at(z0 + (z1 - z0) * i / 10, up));
        k.lathe([...P, at(z1, -0.05)], hex, 0, 0.8, -0.08, { rx: Math.PI / 2, sx: 0.98, sz: 0.93, n: 40 });
      };
      wrap(-0.36, 0.24, 0.022, C.stripe); wrap(-0.29, 0.17, 0.04, col.hex);
    });
    const leg = (k) => { k.cyl(0.19, 0.17, 0.56, 0.06, SKIN, 0, 0.28, 0, { n: 24 }); for (const q of [-0.5, 0, 0.5]) k.ball(0.052, C.white, Math.sin(q) * 0.17, 0.05, Math.cos(q) * 0.17, { n: 10, sy: 0.9 }); };
    const legs = [[-0.27, 0.33], [0.27, 0.33], [-0.27, -0.42], [0.27, -0.42]].map(([x, z]) => { const l = model('eleg', leg); l.position.set(x, 0, z); return l; });
    const skull = model(`ehead${p}`, (k) => {
      k.ball(0.47, SKIN, 0, 0, 0, { sy: 0.96, sz: 0.93, n: 32 });
      for (const s of [-1, 1]) k.ball(0.09, BLUSH, s * 0.31, -0.13, 0.315, { sz: 0.35, sy: 0.75, ry: s * 0.75, n: 14 });
      k.torus(0.13, 0.026, 0x5c3247, 0.0, -0.19, 0.335, { arc: 2.6, rz: -Math.PI / 2 - 1.3, sx: 1.7 });
      k.cyl(0.19, 0.012, 0.42, 0.012, col.hex, 0.03, 0.6, -0.02, { rz: -0.12, n: 24 });     // party hat
      k.torus(0.185, 0.035, C.stripe, 0.005, 0.41, -0.02, { rx: Math.PI / 2, ry: 0.12 }).ball(0.075, C.white, 0.055, 0.82, -0.02, { n: 14 });
    });
    const eyes = model('eeyes', (k) => { k.eye(0.125, -0.18, 0, 0, -0.06, 0.03).eye(0.125, 0.18, 0, 0, 0.0, 0.03); });
    eyes.position.set(0, 0.1, 0.37);
    const brows = model('ebrows', (k) => { for (const s of [-1, 1]) k.box(0.18, 0.045, 0.05, 0.02, SKIN_DARK, s * 0.18, 0, 0, { rz: s * -0.38 }); });
    brows.position.set(0, 0.28, 0.42);
    const ears = [-1, 1].map((s) => {
      const e = model(`eear${s}`, (k) => {
        k.ball(0.4, SKIN, s * 0.3, -0.02, 0, { sx: 0.92, sy: 1.08, sz: 0.17, n: 28 });
        k.ball(0.3, BLUSH, s * 0.31, -0.03, 0.045, { sx: 0.92, sy: 1.06, sz: 0.14, n: 24 });
      });
      e.position.set(s * 0.33, 0.08, -0.05); return e;
    });
    const trunk = new Bendy(16, 14, (s) => (s > 0.99 ? 0.001 : 0.135 - 0.06 * s + (s > 0.88 ? 0.012 : 0)), (s) => (s > 0.95 ? BLUSH : SKIN));
    trunk.mesh.position.set(0, -0.09, 0.36); trunk.mesh.rotation.y = 0.5;
    const head = node(skull, eyes, brows, ...ears, trunk.mesh); head.position.set(0, 1.02, 0.55);
    const tail = model('etail', (k) => k.tube([[0, 0, 0], [0, -0.05, -0.14], [0, -0.22, -0.2], [0, -0.36, -0.17]], 0.028, SKIN).ball(0.065, SKIN_DARK, 0, -0.4, -0.16, { sy: 1.4, n: 12 }));
    tail.position.set(0, 0.9, -0.7);
    const beast = node(torso, head, tail, ...legs); beast.rotation.y = 0.95; beast.position.set(-0.14, 0, -0.06);
    const sway = node(beast); sway.matrixAutoUpdate = false;                                // sheared, so the feet stay planted
    const root = node(board, sway);
    const arrive = arriving(root, WAIT.elephant);
    let t = Math.random() * 9, lean = 0, joy = 0, woe = 0;
    return view(root, (b, dt, lane) => {
      arrive(b, dt, lane);
      t += dt;
      lean = b.lean ?? 0;
      joy = ease(joy, lane?.result?.pass || !lane ? 1 : 0, dt, 5); woe = ease(woe, lane?.result && !lane.result.pass ? 1 : Math.min(1, Math.abs(b.a || 0) * 3), dt, 6);
      const bob = Math.abs(Math.sin(t * 3)) * 0.035 * joy;
      sway.matrix.set(1, lean * 0.24, 0, -lean * 0.02, 0, 1 + Math.sin(t * 2.2) * 0.012, 0, 0.12 + bob, 0, 0, 1, 0, 0, 0, 0, 1);
      legs.forEach((l, i) => { const side = (i % 2 ? 1 : -1) * lean; l.position.y = Math.max(0, -side - 0.35) * 0.2; });
      head.rotation.set(Math.sin(t * 1.3) * 0.05 + woe * 0.12, -0.42 + Math.sin(t * 0.7) * 0.12, -lean * 0.16 + Math.sin(t * 3) * 0.05 * joy);
      const flap = Math.sin(t * (3 + joy * 3)) * (0.13 + joy * 0.14);
      ears.forEach((e, i) => { const s = i ? 1 : -1; e.rotation.y = s * (-0.35 + flap + woe * -0.1); e.rotation.z = -s * woe * 0.35; });
      tail.rotation.set(0, 0, Math.sin(t * 5) * 0.4);
      eyes.scale.y = t % 3.7 < 0.12 ? 0.12 : 1;
      brows.visible = woe > 0.3;
      const curl = 0.35 + joy * 0.65 - woe * 0.5, wag = Math.sin(t * 2.4) * 0.18;
      trunk.bend(0.86, (s) => -0.75 + (3.1 * curl + wag) * s ** 1.4 + wag * 0.4);
    }, { dispose: () => trunk.geometry.dispose() });
  },

  // ---- roll, pins --------------------------------------------------------
  pusher(a, order, p) {
    const h = a.h || 1.2, home = a.x;
    const plate = model(`pusher${p}:${h}`, (k) => {
      k.box(0.2, h, 1.9, 0.07, C.orange, 0, 0, 0);
      k.box(0.215, 0.13, 1.92, 0.04, C.navy, 0, h / 2 - 0.2, 0).box(0.215, 0.13, 1.92, 0.04, C.navy, 0, -h / 2 + 0.2, 0);
      k.cyl(0.24, 0.24, 0.12, 0.04, C.navy, -0.14, 0, 0, { rz: Math.PI / 2 });
    });
    const rod = model('rod', (k) => { k.cyl(0.085, 0.085, 1, 0.01, 0xb8c8d0, -0.5, 0, 0, { rz: Math.PI / 2, f: 'metal' }); });
    const spring = model('spring', (k) => { const P = []; for (let i = 0; i <= 90; i++) { const q = i * 0.45; P.push([-i / 90, Math.cos(q) * 0.2, Math.sin(q) * 0.2]); } k.tube(P, 0.03, C.stripe, { seg: 160, f: 'gloss' }); });
    const base = model(`pushbase${p}:${h}`, (k) => {
      k.box(0.52, h + 0.02, 1.5, 0.12, PLAYER[p].hex, 0, 0, 0).box(0.62, 0.16, 1.7, 0.05, C.navy, 0, -h / 2 + 0.08, 0);
      k.ball(0.09, C.ready, 0, h / 2, 0.45, { n: 14, f: 'glow' }).box(0.54, 0.1, 1.52, 0.04, C.white, 0, h / 2 - 0.26, 0);
    });
    const root = node(plate, rod, spring, base);
    return view(root, (b) => {
      const back = b.x - home + 0.44, len = Math.max(0.05, back - 0.36);
      base.position.x = -back - 0.1; rod.position.x = spring.position.x = -0.14; rod.scale.x = spring.scale.x = len + 0.1;
    });
  },
  pins(a, order, p) {
    const n = a.n || 1, rows = instanced(`pin${p}`, (k) => {
      k.lathe([[0, -0.6], [0.095, -0.6], [0.12, -0.58], [0.16, -0.42], [0.185, -0.24], [0.17, -0.02], [0.115, 0.17], [0.085, 0.27], [0.09, 0.36], [0.125, 0.46], [0.118, 0.53], [0.075, 0.585], [0, 0.6]], 0xfdf8ee, 0, 0, 0, { n: 28 });
      k.torus(0.1, 0.026, PLAYER[p].hex, 0, 0.215, 0, { rx: Math.PI / 2 }).torus(0.117, 0.024, PLAYER[p].hex, 0, 0.145, 0, { rx: Math.PI / 2 });
      for (const s of [-1, 1]) k.ball(0.024, C.navy, s * 0.05, 0.455, 0.112, { n: 10, sy: 1.3 });
      k.smile(0.032, 0.009, C.navy, 0, 0.42, 0.117);
    }, n);
    const at = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const odd = Array.from({ length: n }, (_, i) => Math.sin(i * 12.9 + n * 4.1));
    let t = 0;
    return view(rows, (b, dt) => {
      t += dt;
      const f = Math.min(1, Math.abs(Math.sin(b.a || 0)) + (Math.cos(b.a || 0) < 0 ? 1 : 0));   // how far over: neighbours tumble a little differently
      odd.forEach((r, i) => rows.place(i, at.compose(v.set(0, 0, (i - (n - 1) / 2) * 0.62 + r * 0.1 * f), q.setFromEuler(e.set(0, r * 0.45 * f, r * 0.12 * f + Math.sin(t * 3 + i * 2 + n) * 0.008)), one)));
    }, { dispose: () => rows.sets.forEach((s) => s.dispose()) });
  },

  // ---- afloat ------------------------------------------------------------
  duck(a, order, p) {
    const col = PLAYER[p];
    const body = model('dbody', (k) => {
      k.ball(0.33, YOLK, 0, -0.08, -0.02, { sx: 0.98, sy: 0.78, sz: 1.16, n: 28 });
      k.ball(0.14, YOLK, 0, 0.07, -0.36, { sx: 0.85, sy: 0.7, sz: 1.3, rx: 0.75, n: 18 });
      for (const s of [-1, 1]) k.box(0.15, 0.05, 0.2, 0.024, BEAK, s * 0.12, -0.31, 0.14);
    });
    const wings = [-1, 1].map((s) => { const w = model(`dwing${s}`, (k) => k.ball(0.2, 0xffbf1a, s * 0.03, -0.06, -0.07, { sx: 0.38, sy: 0.72, sz: 1.1, n: 18 })); w.position.set(s * 0.29, 0, 0.02); return w; });
    const head = node(model(`dhead${p}`, (k) => {
      k.ball(0.245, YOLK, 0, 0, 0, { n: 28 });
      for (const s of [-1, 1]) k.ball(0.05, 0xff9d5c, s * 0.165, -0.065, 0.158, { sz: 0.4, sy: 0.75, ry: s * 0.75, n: 12 });
      k.cyl(0.15, 0.165, 0.1, 0.03, C.white, 0, 0.215, -0.02, { rx: -0.12, n: 24 }).cyl(0.175, 0.14, 0.055, 0.02, col.hex, 0, 0.175, -0.02, { rx: -0.12, n: 24 }).ball(0.04, col.hex, 0, 0.28, -0.03, { n: 12 });
    }));
    const eyes = model('deyes', (k) => k.eye(0.08, -0.1, 0, 0, -0.1).eye(0.08, 0.1, 0, 0, 0.0)); eyes.position.set(0, 0.055, 0.185);
    const bill = model('dbill', (k) => k.ball(0.1, BEAK, 0, 0, 0.04, { sx: 1.05, sy: 0.36, sz: 1.0, n: 18 })), jaw = model('djaw', (k) => k.ball(0.08, 0xe8641a, 0, 0, 0.04, { sx: 1, sy: 0.3, sz: 0.9, n: 16 }));
    bill.position.set(0, -0.045, 0.2); jaw.position.set(0, -0.07, 0.19);
    const sad = model('dsad', (k) => { for (const s of [-1, 1]) { k.box(0.12, 0.032, 0.04, 0.014, 0xb86a00, s * 0.1, 0.165, 0.235, { rz: s * -0.45 }); k.ball(0.036, 0x7fd8ff, s * 0.15, -0.06, 0.225, { sy: 1.5, n: 10 }); } });
    const wetness = model('dwet', (k) => { for (const [x, y, z] of [[0.2, 0.14, 0.12], [-0.21, 0.08, 0.1], [0.05, -0.05, 0.36], [-0.12, -0.2, 0.32], [0.24, -0.15, 0.22]]) k.ball(0.042, 0x7fd8ff, x, y, z, { sy: 1.5, n: 10 }); });
    head.add(eyes, bill, jaw, sad); head.position.set(0, 0.29, 0.13);
    const chick = node(body, ...wings, head, wetness); chick.rotation.y = 0.85;
    const root = node(chick), arrive = arriving(root, WAIT.duck);
    let up = 0, t = Math.random() * 9, wob = 0, last = a.a || 0;
    return view(root, (b, dt, lane) => {
      arrive(b, dt, lane);
      t += dt;
      const soaked = !!lane?.result && !lane.result.pass, wary = !soaked && (lane?.data?.wet || 0) > 2, glad = !lane || lane.result?.pass;
      // a rubber duck cannot stay under: once it has had its dunking it bobs up, bedraggled
      const top = (lane?.site?.water ?? -99) + 0.08 + Math.sin(t * 3) * 0.05;
      up = ease(up, soaked && b.y < top && Math.abs(b.x) < 5 ? 1 : 0, dt, 4); root.position.y += Math.max(0, top - b.y) * up; root.rotation.z *= 1 - up;
      wob = Math.min(1, ease(wob, 0, dt, 2) + Math.abs((b.a || 0) - last) * 4); last = b.a || 0;
      chick.rotation.z = Math.sin(t * 7) * (0.03 + wob * 0.12); chick.position.y = glad ? Math.abs(Math.sin(t * 5)) * 0.05 : 0;
      chick.scale.set(1.08, 1.08 * (1 + Math.sin(t * 5) * 0.015) * (soaked ? 0.93 : 1), 1.08);
      head.rotation.set(soaked ? 0.22 : Math.sin(t * 2) * 0.05, -0.3 + Math.sin(t * 0.9) * 0.25, Math.sin(t * 1.7) * 0.08);
      const beat = glad || wary ? Math.sin(t * 16) * 0.35 + 0.45 : wob * 0.6 + 0.06;
      wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * beat; });
      jaw.rotation.x = soaked ? 0.1 : Math.max(0, Math.sin(t * 4)) * 0.35 + (wary ? 0.35 : 0.05);
      eyes.scale.y = t % 3.1 < 0.11 ? 0.12 : wary ? 1.15 : 1;
      sad.visible = wetness.visible = soaked;
    });
  },
  lift() {
    const deck = model('lift', (k) => {
      k.box(3.6, 0.2, 2.1, 0.05, C.stripe, 0, 0, 0);
      for (let i = 0; i < 8; i++) k.box(0.16, 0.205, 0.03, 0, C.navy, -1.54 + i * 0.44, 0, 1.045, { rz: -0.6, sy: 0.92 });
    });
    const legs = model('liftlegs', (k) => { for (const x of [-1.3, 1.3]) for (const z of [-0.7, 0.7]) k.cyl(0.09, 0.09, 1, 0.01, 0xb8c8d0, x, -0.5, z, { f: 'metal', n: 16 }); });
    return view(node(deck, legs), (b) => { legs.scale.y = Math.max(0.02, b.y + 0.5); });
  },

  // ---- rain --------------------------------------------------------------
  cloud() {
    const puff = model('cloud', (k) => {
      for (const [x, y, z, r] of [[0, 0.1, 0, 0.62], [-0.68, -0.02, 0.05, 0.47], [0.68, -0.02, 0.05, 0.48], [-0.32, 0.32, -0.12, 0.47], [0.38, 0.33, -0.12, 0.44], [-1.14, -0.12, 0, 0.31], [1.15, -0.12, 0, 0.32], [-0.3, -0.12, 0.25, 0.4], [0.32, -0.12, 0.25, 0.4]]) k.ball(r, 0xffffff, x, y, z, { n: 26, f: 'matte' });
      for (const s of [-1, 1]) { k.eye(0.115, s * 0.23, 0.08, 0.6, 0, -0.35); k.ball(0.09, BLUSH, s * 0.47, -0.08, 0.57, { sz: 0.4, sy: 0.7, n: 14 }); }
      k.smile(0.11, 0.024, C.navy, 0, -0.04, 0.645);
    });
    let t = 0;
    return view(node(puff), (b, dt, lane) => {
      t += dt;
      const busy = lane && !lane.result ? 1 : 0;
      puff.position.set(0, 0.1 + Math.sin(t * 1.6) * 0.05, 0); puff.scale.set(1 + Math.sin(t * 9) * 0.012 * busy, 1 - Math.sin(t * 9) * 0.018 * busy, 1);
    });
  },
  marble(a) {
    const hex = [0xff4fa0, 0x25b9ff, 0x9b5cff, 0xff8a1f, 0x3ddc84][(a.hue || 0) % 5];
    const m = model(`marble${hex}`, (k) => k.ball(0.12, hex, 0, 0, 0, { n: 16 }).torus(0.107, 0.017, 0xffffff, 0, 0, 0, { rx: 1.1, ry: 0.4 }));
    const z = ((Math.sin((a.x || 0) * 91.7) * 43.1) % 1) * 0.16;
    return view(m, () => { m.position.z = z; });
  },

  // ---- key ---------------------------------------------------------------
  pin(a, order, p) {
    const shape = (hex) => (k) => {
      k.extrude([[-0.14, 0.13], [-0.05, 0], [0.05, 0], [0.14, 0.13], [0.14, 1.2], [-0.14, 1.2]], 0.5, 0.03, hex, 0);
      k.box(0.3, 0.09, 0.52, 0.02, C.white, 0, 0.42, 0);
    };
    const gold = model('kpin', shape(C.stripe)), green = model('kpinok', shape(0x2fd36b));
    const rod = model('kspring', (k) => { const P = []; for (let i = 0; i <= 70; i++) { const q = i * 0.55; P.push([Math.cos(q) * 0.09, i / 70, Math.sin(q) * 0.09]); } k.tube(P, 0.018, 0xc3d0d8, { seg: 150, f: 'metal' }); });
    rod.position.y = 1.2;
    let pop = 0;
    return view(node(gold, green, rod), (b, dt) => {
      green.visible = !!b.ok; gold.visible = !b.ok;
      pop = ease(pop, b.ok ? 1 : 0, dt, 10); green.scale.x = green.scale.z = 1 + pop * 0.12;
      const len = 3.45 - (b.y + 1.2); rod.visible = len > 0.02; rod.scale.y = Math.max(0.02, len);
    });
  },
  door(a, order, p) {
    const leaves = [-1, 1].map((s) => {
      const d = model(`door${s}${p}`, (k) => {
        k.box(2.18, 3.3, 0.2, 0.06, 0x5a35b5, -s * 1.09, 1.65, 0);
        k.box(1.8, 2.92, 0.1, 0.05, 0x6b45cc, -s * 1.09, 1.65, 0.08);
        for (const y of [0.55, 2.75]) k.box(0.34, 0.16, 0.1, 0.04, C.gold, -s * 0.17, y, 0.12, { f: 'metal' });
        k.torus(0.13, 0.035, C.gold, -s * 1.92, 1.2, 0.16, { f: 'metal' });
      });
      d.position.set(s * 2.2, 0, -1.15); return d;
    });
    return view(node(...leaves), (b) => {
      const o = b.open || 0, e = o * o * (3 - 2 * o);
      leaves[0].rotation.y = e * 1.62; leaves[1].rotation.y = -e * 1.62;
    });
  },

  // ---- wind --------------------------------------------------------------
  fan(a, order, p) {
    const col = PLAYER[p], Y = 1.95, R = 1.42;
    const stand = model(`fanstand${p}`, (k) => {
      k.cyl(0.95, 0.85, 0.22, 0.07, C.navy, 0, 0.11, 0, { n: 40 }).cyl(0.7, 0.55, 0.14, 0.05, col.hex, 0, 0.28, 0, { n: 36 });
      k.box(0.36, 1.5, 0.3, 0.1, C.orange, -0.16, 1.05, -0.18);
      k.cyl(0.09, 0.09, 0.06, 0.02, C.ready, 0.42, 0.37, 0.4, { n: 14, f: 'glow' });
    });
    const cage = model('fancage', (k) => {
      k.torus(R, 0.11, C.stripe, 0, 0, 0.1).torus(R, 0.11, C.stripe, 0, 0, -0.2).torus(R * 0.62, 0.022, C.white, 0, 0, 0.27).torus(R * 0.32, 0.022, C.white, 0, 0, 0.31);
      for (let i = 0; i < 12; i++) { const q = i * Math.PI / 6, A = [Math.cos(q), Math.sin(q)]; k.tube([[A[0] * 0.2, A[1] * 0.2, 0.31], [A[0] * R * 0.6, A[1] * R * 0.6, 0.27], [A[0] * R, A[1] * R, 0.14]], 0.02, C.white, { seg: 6 }); }
      k.cyl(0.36, 0.42, 0.55, 0.1, C.orange, 0, 0, -0.42, { rx: Math.PI / 2 });
      k.cyl(0.2, 0.2, 0.08, 0.03, C.white, 0, 0, 0.33, { rx: Math.PI / 2 });
    });
    const blades = model(`fanblades${p}`, (k) => {
      for (let i = 0; i < 5; i++) { const q = i * Math.PI * 0.4; k.ball(0.56, i % 5 === 0 ? C.white : col.hex, Math.cos(q) * 0.7, Math.sin(q) * 0.7, 0, { sx: 1.06, sy: 0.55, sz: 0.09, rz: q + 0.25, rx: 0, n: 22 }); }
      k.ball(0.23, C.navy, 0, 0, 0.05, { sz: 0.7 });
    });
    const headg = node(cage, blades); headg.position.y = Y; headg.rotation.y = 0.8;
    // ribbons tied to the cage, and streaks of air
    const ribbons = [[1.0, 1.0, C.coral], [1.42, 0, C.pink], [1.0, -1.0, 0x35c5ff]].map(([x, y, hex]) => {
      const r = new Bendy(12, 6, (s) => 0.045 * (1 - s * 0.6), () => hex); r.mesh.scale.x = 2.2; r.mesh.rotation.y = 0.75; r.mesh.position.set(x, y, 0.16); headg.add(r.mesh); return r;
    });
    const N = 16, air = instanced('streak', (k) => k.box(1, 0.035, 0.035, 0.015, 0xffffff, 0, 0, 0, { f: 'air' }), N);
    const at = new THREE.Matrix4();
    let t = 0, spin = 0, run = 0;
    return view(node(stand, headg, air), (b, dt) => {
      t += dt; const w = b.power || 0;
      spin -= dt * w * 22; run += dt * (4 + w * 7);
      blades.rotation.z = spin;
      headg.position.x = Math.sin(t * 60) * 0.008 * w;
      ribbons.forEach((r, i) => r.bend(0.95, (s) => -1.45 * (1 - Math.min(1, w * 1.4)) + Math.sin(t * (5 + 12 * w) - s * 6 + i) * (0.12 + 0.35 * w) * s));
      air.visible = w > 0.02;
      if (air.visible) for (let i = 0; i < N; i++) {
        const s = (run / 9 + i * 0.618) % 1, y = 0.25 + ((i * 0.377) % 1) * 3.3, L = (0.5 + (i % 4) * 0.25) * w * Math.sin(s * Math.PI);
        at.makeScale(Math.max(0.001, L), 1.4, 1.4).setPosition(1.1 + s * 8.4, y + Math.sin(s * 9 + i) * 0.08, ((i % 5) - 2) * 0.4); air.place(i, at);
      }
    }, { dispose: () => { ribbons.forEach((r) => r.geometry.dispose()); air.sets.forEach((s) => s.dispose()); } });
  },
};

export function createActor(actor, order, playerIndex = 0) {
  const p = ((playerIndex % PLAYER.length) + PLAYER.length) % PLAYER.length || 0;
  const v = Object.hasOwn(make, actor?.kind) ? make[actor.kind](actor, order, p) : { object: new THREE.Group(), update() {} };
  v.object.name = `actor-${actor?.kind}`;
  v.dispose ??= () => {};
  v.update(actor || {}, 0, null);
  return v;
}
