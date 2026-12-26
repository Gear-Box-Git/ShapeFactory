// The four factory workers: one body each, one rig, and everything they do worked out on the fly.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { C, PLAYER } from './palette.js';
import { mixHex, roundedLathe, toyMaterial } from './pieces.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k, dt) => 1 - Math.exp(-k * dt);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// ---- bodies ----------------------------------------------------------------
// front(x, y) is how far forward the body's skin is; eye = [half spacing, height, radius]; hat = [height, dome radius, brim radius]
const CONE = { r0: 0.74, y0: 0.15, r1: 0.3, y1: 1.46 };
const coneR = (y) => CONE.r0 + (CONE.r1 - CONE.r0) * (y - CONE.y0) / (CONE.y1 - CONE.y0);
const curve = (r, x) => Math.sqrt(Math.max(0.01, r * r - x * x));
const BODIES = [
  { geo: () => new RoundedBoxGeometry(1.24, 1.22, 1.04, 6, 0.17).translate(0, 0.76, 0),
    front: () => 0.52, eye: [0.215, 0.985, 0.18], mouth: 0.6, hat: [1.355, 0.5, 0.67], arm: [0.6, 0.72], foot: 0.27, mid: 0.7 },
  { geo: () => new THREE.SphereGeometry(0.71, 40, 28).translate(0, 0.83, 0),
    front: (x, y) => curve(0.71, Math.hypot(x, y - 0.83)), eye: [0.225, 0.99, 0.18], mouth: 0.6, hat: [1.3, 0.5, 0.62], arm: [0.68, 0.84], foot: 0.25, mid: 0.78 },
  { geo: () => roundedLathe(0.56, 0.15, 0.56, 1.42, 0.12, 0.1, 48, 7),
    front: (x) => curve(0.56, x), eye: [0.205, 1.02, 0.175], mouth: 0.63, hat: [1.395, 0.49, 0.63], arm: [0.55, 0.76], foot: 0.24, mid: 0.76 },
  { geo: () => roundedLathe(CONE.r0, CONE.y0, CONE.r1, CONE.y1, 0.12, 0.1, 48, 7),
    front: (x, y) => curve(coneR(y), x), eye: [0.185, 1.03, 0.165], mouth: 0.67, hat: [1.37, 0.4, 0.53], arm: [0.55, 0.72], foot: 0.27, mid: 0.66 },
];

// ---- shared shapes -----------------------------------------------------------
let kit = null;
function shapes() {
  if (kit) return kit;
  const V = (x, y) => new THREE.Vector2(x, y);
  // hard hat for a dome of radius 1 and a brim of radius 1.28, scaled to fit each head
  const hat = [V(0, -0.02), V(1.1, -0.045)];
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + i / 8 * Math.PI * 1.05; hat.push(V(1.2 + 0.075 * Math.cos(a), 0.03 + 0.075 * Math.sin(a))); }
  hat.push(V(1.1, 0.115), V(1.03, 0.15));
  for (let i = 1; i <= 16; i++) { const a = i / 16 * Math.PI / 2; hat.push(V(Math.max(0, 1.0 * Math.cos(a)), 0.15 + 0.9 * Math.sin(a))); }
  const arc = new THREE.Shape(), a0 = Math.PI * 0.22, a1 = Math.PI * 0.78, mid = 1.0, half = 0.1; // a bent bar with round ends
  arc.absarc(0, 0, mid + half, a0, a1, false); arc.absarc(Math.cos(a1) * mid, Math.sin(a1) * mid, half, a1, a1 + Math.PI, false);
  arc.absarc(0, 0, mid - half, a1, a0, true); arc.absarc(Math.cos(a0) * mid, Math.sin(a0) * mid, half, a0 + Math.PI, a0 + Math.PI * 2, false);
  const ridge = new THREE.ExtrudeGeometry(arc, { depth: 0.07, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 4, curveSegments: 12 });
  ridge.translate(0, 0, -0.035).rotateY(Math.PI / 2).scale(1, 0.92, 1).translate(0, 0.17, 0);
  const cap = (angle, r) => new THREE.SphereGeometry(r, 24, 8, 0, Math.PI * 2, 0, angle).rotateX(Math.PI / 2);
  kit = {
    hat: new THREE.LatheGeometry(hat, 40), ridge,
    ball: new THREE.SphereGeometry(1, 24, 16),
    stick: new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), // runs 0..1 along z
    brow: new THREE.CapsuleGeometry(0.034, 0.17, 5, 12).rotateZ(Math.PI / 2),
    pupil: cap(0.58, 1.025), shine: cap(0.2, 1.09), glint: cap(0.1, 1.09),
    lid: new THREE.SphereGeometry(1.07, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), // covers +y; swings forward to close
    body: [],
  };
  return kit;
}

// ---- moods -------------------------------------------------------------------
// brow: angle (inner end down is +), height; lid: 0 open .. 1 shut, lidTilt like brow; eye: size; pupil: size;
// mouth: half width, curve (+ smiles), opening, x offset, tilt; lick: tongue out at the corner; look: resting gaze offset
const M = (brow, lift, lid, lidTilt, eye, pupil, w, bend, open, mx, tilt, lick, look = 0) => ({ brow, lift, lid, lidTilt, eye, pupil, w, bend, open, mx, tilt, lick, look });
const MOODS = {
  focus: M(0.42, -0.02, 0.3, 0.3, 1, 1, 0.085, 0.012, 0, -0.01, 0.1, 1),
  happy: M(-0.16, 0.055, 0, 0, 1.05, 1.08, 0.16, 0.075, 0.12, 0, 0, 0),
  sad: M(-0.44, 0.03, 0.31, -0.36, 1, 1.08, 0.105, -0.085, 0, 0, 0, 0, -0.12),
  worried: M(-0.5, 0.075, 0, 0, 1.07, 0.84, 0.115, -0.05, 0.012, 0.01, -0.06, 0),
  wow: M(-0.12, 0.1, 0, 0, 1.13, 0.86, 0.075, 0, 0.17, 0, 0, 0),
};
const KEYS = Object.keys(MOODS.focus);

// ---- poses -------------------------------------------------------------------
// Each writes hands [x outward, y, z], elbow lean, and body numbers. s is -1 for the left hand, 1 for the right; b is the body.
const BLANK = { y: 0, lean: 0, roll: 0, yaw: 0, sq: 0, x: 0, hat: 0, out: 1, low: 0.6 };
const POSES = {
  idle(o, t, b) {
    const w = Math.sin(t * 2.1);
    o.sq = 0.012 * w; o.roll = 0.018 * Math.sin(t * 1.05);
    for (const i of [0, 1]) o.hand[i] = [b.arm[0] + 0.2 + 0.02 * w, 0.47 + 0.03 * Math.sin(t * 2.1 - 0.7 + i * 0.5), 0.3];
  },
  work(o, t, b) {
    const f = b.front(0, 0.7);
    o.lean = 0.09 + 0.03 * Math.sin(t * 9); o.roll = 0.045 * Math.sin(t * 4.5); o.sq = 0.018 * Math.sin(t * 9);
    for (const i of [0, 1]) {
      const k = Math.sin(t * 4.5 + i * Math.PI), up = Math.max(0, k);
      o.hand[i] = [0.4 + 0.03 * k, 0.6 + 0.3 * up * up, f + 0.26 - 0.06 * up];
    }
    o.out = 1.4; o.low = 0.5;
  },
  cheer(o, t, b) {
    const p = (t * 1.75) % 1, air = clamp((p - 0.16) / 0.68, 0, 1), up = 4 * air * (1 - air);
    const land = p < 0.16 ? 1 - Math.abs(p / 0.08 - 1) : p > 0.84 ? 0.5 * smooth((p - 0.84) / 0.16) * (1 - (p - 0.84) / 0.16) * 2 : 0;
    o.y = 0.3 * up; o.sq = -0.09 * land + 0.05 * up * (1 - up) * 2; o.roll = 0.07 * Math.sin(t * 1.75 * Math.PI); o.hat = 0.05 * up; o.lean = -0.06;
    o.foot[0] = o.foot[1] = up * 0.5;
    for (const i of [0, 1]) o.hand[i] = [b.arm[0] + 0.3 + 0.07 * Math.sin(t * 11 + i * 1.4), 1.58 + 0.06 * up + 0.05 * Math.cos(t * 11 + i), 0.12];
    o.low = 0; o.out = 0.7;
  },
  slump(o, t, b) {
    const w = Math.sin(t * 1.3);
    o.lean = 0.17 + 0.012 * w; o.sq = -0.065 + 0.012 * w; o.hat = 0.13; o.roll = 0.03 * Math.sin(t * 0.6);
    for (const i of [0, 1]) o.hand[i] = [b.arm[0] + 0.1, 0.2 + 0.012 * w, 0.4 + 0.02 * Math.sin(t * 1.3 + i)];
    o.low = 0.2; o.out = 0.5;
  },
  lever(o, t, b, since) { // reach up, haul down, and lean on it
    const reach = smooth(since / 0.28), pull = smooth((since - 0.36) / 0.26), kick = pull * Math.exp(-Math.max(0, since - 0.62) * 5) * Math.cos((since - 0.62) * 17);
    o.hand[1] = [b.arm[0] + 0.3 + 0.1 * pull, 0.75 + 0.62 * reach - 0.95 * pull + 0.05 * kick, 0.42 + 0.06 * pull];
    o.hand[0] = [b.arm[0] + 0.24 - 0.06 * pull, 0.62 + 0.12 * reach - 0.1 * pull, 0.05];
    o.roll = -0.09 * reach + 0.25 * pull + 0.03 * kick; o.sq = 0.045 * reach - 0.1 * pull + 0.03 * kick; o.y = 0.07 * reach * (1 - pull); o.lean = 0.05 * pull;
    o.foot[0] = 0.35 * pull; o.yaw = 0.16 * pull; o.low = 0.3;
  },
  shiver(o, t, b) {
    const f = b.front(0, 0.62), j = Math.sin(t * 47), k = Math.sin(t * 38 + 1);
    o.x = 0.014 * j; o.roll = 0.014 * k; o.sq = -0.045 + 0.007 * k; o.lean = 0.05; o.hat = 0.02 * j;
    for (const i of [0, 1]) o.hand[i] = [0.27 + 0.012 * (i ? j : k), 0.37 + (i ? 0.07 : 0) + 0.012 * k, f + 0.12];
    o.out = 1.1; o.low = 0.35;
    o.foot[0] = 0.08 * Math.max(0, j); o.foot[1] = 0.08 * Math.max(0, -j);
  },
};
const blank = () => ({ ...BLANK, pop: 0, foot: [0, 0], hand: [[0, 0, 0], [0, 0, 0]] });
const NUM = ['y', 'lean', 'roll', 'yaw', 'sq', 'x', 'hat', 'out', 'low'];

// ---- a mouth that can take any shape ------------------------------------------
const MU = 22, MV = 10;
function mouthGeometry() {
  const g = new THREE.BufferGeometry(), idx = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((MU + 1) * MV * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((MU + 1) * MV * 3), 3));
  for (let i = 0; i < MU; i++) for (let j = 0; j < MV; j++) { const a = i * MV + j, b = i * MV + (j + 1) % MV; idx.push(a, a + MV, b + MV, a, b + MV, b); }
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0.5), 0.8);
  return g;
}
function shapeMouth(g, m, b) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, th = 0.024, L = m.w + th, grin = clamp(m.bend / 0.06, 0, 1); // a grin hangs from its top lip
  const c = Math.cos(m.tilt), s = Math.sin(m.tilt);
  let o = 0;
  for (let i = 0; i <= MU; i++) {
    const u = -Math.cos(i / MU * Math.PI), x = u * L, k = Math.sqrt(Math.max(0, 1 - u * u));
    const over = Math.max(0, Math.abs(x) - m.w) / th, r = Math.sqrt(Math.max(0, 1 - over * over));
    const hh = th * r + m.open * 0.5 * k, q = x / Math.max(0.05, m.w);
    const cy = m.bend * (Math.min(1.1, q * q) - 0.5) - grin * m.open * (0.5 * k - 0.25);
    const px = m.mx + x * c - cy * s, py = b.mouth + x * s + cy * c;
    for (let j = 0; j < MV; j++, o += 3) {
      const a = j / MV * Math.PI * 2, dy = Math.sin(a), dz = Math.cos(a), y = py + dy * hh;
      P[o] = px - s * dy * hh; P[o + 1] = y; P[o + 2] = b.front(px, y) + dz * 0.03 * Math.min(1, r + k) + 0.004;
      const l = Math.hypot(dy, dz * 1.6, u * 0.5); N[o] = u * 0.5 / l; N[o + 1] = dy / l; N[o + 2] = dz * 1.6 / l;
    }
  }
  g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
}

const S = new THREE.Vector3(), H = new THREE.Vector3(), E = new THREE.Vector3(), D = new THREE.Vector3(), O = new THREE.Vector3();
const REACH = 0.47; // half an arm

export function createWorker(playerIndex) {
  const i0 = ((playerIndex % 4) + 4) % 4, b = BODIES[i0], pl = PLAYER[i0], G = shapes();
  const skin = toyMaterial(pl.hex, { rough: 0.27 }), white = toyMaterial(C.white, { rough: 0.32 }), bright = toyMaterial(0xffffff, { rough: 0.16 });
  const navy = toyMaterial(C.navy, { rough: 0.24 }), black = toyMaterial(0x0b0913, { rough: 0.12 }), pink = toyMaterial(C.pink, { rough: 0.35 });
  const browMat = toyMaterial(mixHex(pl.dark, C.navy, i0 === 2 ? 0.05 : 0.22), { rough: 0.4 }), armMat = toyMaterial(mixHex(pl.hex, pl.dark, 0.35), { rough: 0.3 });
  const shine = toyMaterial(0xffffff, { rough: 0.4, emissive: 0xffffff });
  const object = new THREE.Group(); object.name = `worker-${pl.id}`;
  const add = (parent, geo, mat, shadow = false) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = shadow; parent.add(m); return m; };
  const node = (parent) => { const n = new THREE.Group(); parent.add(n); return n; };

  const feet = [-1, 1].map((s) => { const f = add(object, G.ball, navy, true); f.scale.set(0.205, 0.135, 0.275); f.rotation.y = s * 0.16; return f; });
  const torso = node(object);
  add(torso, G.body[i0] ??= b.geo(), skin, true);

  const hat = node(torso); hat.position.y = b.hat[0];
  { const [, d, r] = b.hat, h = node(hat); h.scale.set(r / 1.275, d * 0.98, r / 1.275); add(h, G.hat, white, true); add(h, G.ridge, skin, true); }

  const eyes = [-1, 1].map((s) => {
    const [ex, ey, r] = b.eye, e = node(torso);
    const n = (b.front(s * ex - 0.02, ey) - b.front(s * ex + 0.02, ey)) / 0.04, up = (b.front(s * ex, ey - 0.02) - b.front(s * ex, ey + 0.02)) / 0.04;
    e.position.set(s * ex, ey, b.front(s * ex, ey) - 0.02);
    e.rotation.set(-Math.atan(up) * 0.7, Math.atan(n) * 0.72, 0, 'YXZ');
    const ball = node(e); add(ball, G.ball, bright);
    const gaze = node(ball); add(gaze, G.pupil, black);
    const hl = node(ball); add(hl, G.shine, shine).rotation.set(-0.27, 0.24, 0); add(hl, G.glint, shine).rotation.set(0.28, -0.26, 0);
    const lidTurn = node(ball), lid = add(lidTurn, G.lid, skin);
    const brow = add(torso, G.brow, browMat);
    return { s, e, ball, gaze, hl, lidTurn, lid, brow, r };
  });
  const mouthGeo = mouthGeometry(), mouth = add(torso, mouthGeo, navy);
  const tongue = add(torso, G.ball, pink);

  const arms = [-1, 1].map((s) => {
    const upper = add(torso, G.stick, armMat, true), lower = add(torso, G.stick, armMat, true);
    const shoulder = add(torso, G.ball, armMat), elbow = add(torso, G.ball, armMat, true), hand = add(torso, G.ball, white, true);
    shoulder.position.set(s * b.arm[0], b.arm[1], 0.03); shoulder.scale.setScalar(0.085); elbow.scale.setScalar(0.056); hand.scale.setScalar(0.15);
    return { s, upper, lower, elbow, hand, shoulder };
  });
  const bone = (m, a, c) => { D.subVectors(c, a); const l = D.length() || 1e-3; m.position.copy(a); m.scale.set(0.054, 0.054, l); m.quaternion.setFromUnitVectors(FWD, D.divideScalar(l)); };

  let mood = 'happy', pose = 'idle', since = 0, clock = i0 * 1.7, look = null, blink = 1.2 + i0 * 0.83, shut = 0, tw = 0, drift = [0, 0], fresh = true;
  const face = { ...MOODS.happy }, gaze = [0, 0], w = { idle: 1 }, body = blank();
  let shaped = '';

  function update(dt = 0, t = null) {
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    clock += dt; since += dt;
    const time = Number.isFinite(t) ? t + i0 * 1.7 : clock;

    // pose: every pose still fading is worked out, then mixed
    let sum = 0;
    for (const p in POSES) { w[p] = (w[p] || 0) + ((p === pose ? 1 : 0) - (w[p] || 0)) * ease(p === pose ? 11 : 8, dt); if (w[p] < 0.004 && p !== pose) w[p] = 0; sum += w[p]; }
    for (const k of NUM) body[k] = 0;
    body.foot.fill(0); for (const h of body.hand) h.fill(0);
    for (const p in POSES) if (w[p]) {
      const o = blank(); POSES[p](o, time, b, since); const k = w[p] / (sum || 1);
      for (const n of NUM) body[n] += o[n] * k;
      for (const i of [0, 1]) { body.foot[i] += o.foot[i] * k; for (let q = 0; q < 3; q++) body.hand[i][q] += o.hand[i][q] * k; }
    }

    // mood
    const goal = MOODS[mood], f = ease(13, dt);
    for (const k of KEYS) face[k] += (goal[k] - face[k]) * f;

    // where to look
    tw -= dt;
    if (tw < 0) { tw = 0.9 + ((clock * 7.13) % 1) * 2.2; const a = (clock * 3.77) % 1, c = (clock * 5.31) % 1; drift = a < 0.35 ? [0, 0] : [(a - 0.67) * 1.1, (c - 0.55) * 0.5]; }
    const at = look ? [clamp(Math.atan2(look[0], 1.3), -0.5, 0.5), clamp(Math.atan2(look[1] - b.eye[1], 1.3), -0.46, 0.4)]
      : mood === 'focus' ? [drift[0] * 0.5, -0.26 + drift[1] * 0.4] : drift;
    const g = ease(12, dt);
    gaze[0] += (at[0] - gaze[0]) * g; gaze[1] += (at[1] - gaze[1]) * g;

    // blinking, sometimes twice
    blink -= dt;
    if (blink < 0) { blink = (clock * 9.7) % 1 < 0.18 ? 0.26 : 1.9 + ((clock * 4.7) % 1) * 3.4; shut = 0.15; }
    shut = Math.max(0, shut - dt);
    const wink = shut > 0 ? Math.sin(clamp(1 - shut / 0.15, 0, 1) * Math.PI) : 0;

    // body
    const sq = body.sq;
    torso.position.set(body.x, body.y, 0);
    torso.rotation.set(body.lean, body.yaw + gaze[0] * 0.22, -body.roll);
    torso.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6);
    hat.rotation.set(-0.05 + body.hat, 0, body.roll * 0.4 + (i0 % 2 ? 0.045 : -0.045));
    body.pop = clamp((face.lift - 0.055) / 0.045, 0, 1) * 0.06; // surprise lifts the hat
    hat.position.y = b.hat[0] + body.pop + (Math.abs(body.hat) + Math.abs(body.roll) * 0.4) * (i0 ? 0.1 : 0.42) + body.y * 0.09;
    feet.forEach((m, i) => { const k = body.foot[i]; m.position.set((i ? 1 : -1) * b.foot, 0.13 + k * 0.42, 0.1 - k * 0.05); m.rotation.x = k * 0.5; });

    // face
    for (const q of eyes) {
      const r = q.r * face.eye;
      q.ball.scale.set(r, r * 1.14, r * 0.52);
      const yaw = gaze[0] - q.s * 0.07, pitch = -(gaze[1] + face.look);
      const proud = Math.max(1, Math.sqrt(1.05 - (face.pupil * 0.562) ** 2) / 0.857); // a small pupil must still clear the eyeball
      q.gaze.rotation.set(pitch, yaw, 0); q.gaze.children[0].scale.set(face.pupil, face.pupil, proud); q.hl.scale.setScalar(proud);
      q.hl.rotation.set(pitch * 0.9, yaw * 0.9, 0);
      const lid = Math.max(face.lid, wink);
      q.lidTurn.rotation.z = q.s * face.lidTilt * (1 - wink); q.lid.rotation.x = -1.65 + lid * 3.3; q.lid.visible = lid > 0.02;
      const by = Math.min(b.hat[0] - 0.105 + body.pop, b.eye[1] + r * 1.1 + 0.035 + face.lift - wink * 0.03), bx = q.s * (b.eye[0] + 0.012);
      q.brow.position.set(bx, by, b.front(bx, Math.min(by, 1.25)) + 0.08);
      q.brow.rotation.set(0, q.e.rotation.y, q.s * face.brow);
    }
    const shake = w.shiver > 0.01 ? w.shiver * Math.sin(time * 50) * 0.012 : 0;
    const now = face.w.toFixed(3) + face.bend.toFixed(3) + face.open.toFixed(3) + face.mx.toFixed(3) + face.tilt.toFixed(3) + shake.toFixed(3);
    if (now !== shaped || fresh) { shaped = now; shapeMouth(mouthGeo, shake ? { ...face, bend: face.bend + shake } : face, b); fresh = false; }
    const lick = face.lick, op = clamp(face.open / 0.12, 0, 1.3), size = Math.max(lick, Math.min(1, op));
    tongue.visible = size > 0.08;
    if (tongue.visible) {
      const k = lick / (lick + op + 1e-6), low = face.open * 0.24 + clamp(face.bend / 0.06, 0, 1) * (face.bend * 0.5 + face.open * 0.26);
      const tx = face.mx + k * (face.w + 0.012), ty = b.mouth - (1 - k) * low + k * (0.012 - 0.012 * Math.sin(time * 3));
      const wide = 0.05 * k + (1 - k) * Math.max(0.04, face.w * 0.62), high = 0.046 * k + (1 - k) * face.open * 0.24;
      tongue.scale.set(wide * size, high * size, 0.05 * k + 0.022 * (1 - k));
      tongue.position.set(tx, ty, b.front(tx, ty) + 0.022 + 0.008 * k);
      tongue.rotation.z = face.tilt * k;
    }

    // arms: shoulder and hand are given, the elbow finds its own place
    arms.forEach((a, i) => {
      const [hx, hy, hz] = body.hand[i];
      S.copy(a.shoulder.position); H.set(a.s * hx, hy, hz);
      D.subVectors(H, S); let d = D.length() || 1e-3;
      if (d > REACH * 2) { H.copy(S).addScaledVector(D, REACH * 2 / d); d = REACH * 2; }
      D.normalize(); O.set(a.s * body.out, -body.low, 0.15); O.addScaledVector(D, -O.dot(D));
      if (O.lengthSq() < 1e-4) O.set(0, 0, 1); O.normalize();
      E.addVectors(S, H).multiplyScalar(0.5).addScaledVector(O, Math.min(0.11, Math.sqrt(Math.max(0, REACH * REACH - d * d / 4))));
      bone(a.upper, S, E); bone(a.lower, E, H); a.elbow.position.copy(E); a.hand.position.copy(H);
    });
  }
  update(0);
  return {
    object, hands: arms.map((a) => a.hand), hat,
    /** focus, happy, sad, worried or wow */
    setMood(m) { if (MOODS[m]) mood = m; },
    /** idle, work, cheer, slump, lever (pulls once each time it is chosen) or shiver */
    setPose(p) { if (POSES[p] && p !== pose) { pose = p; since = 0; } },
    /** Look at a point beside the worker, in its own units. No arguments: glance about. */
    lookAt(x, y) { look = Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null; },
    update,
    dispose() { mouthGeo.dispose(); object.removeFromParent(); },
  };
}
const FWD = new THREE.Vector3(0, 0, 1);

// ---- flat portraits for menus --------------------------------------------------
const FLAT = [
  { body: (c) => `<rect x="19" y="33" width="62" height="54" rx="11" fill="${c}"/>`, eye: [11, 56], hat: [38, 32], mouth: 75 },
  { body: (c) => `<circle cx="50" cy="58" r="32" fill="${c}"/>`, eye: [11, 56], hat: [37, 31], mouth: 76 },
  { body: (c) => `<path d="M21 36h58v41c0 7-13 11-29 11s-29-4-29-11z" fill="${c}"/>`, eye: [11, 56], hat: [38, 34], mouth: 75 },
  { body: (c) => `<path d="M34 34h32l17 45c2 6-12 10-33 10s-35-4-33-10z" fill="${c}"/>`, eye: [10, 56], hat: [36, 28], mouth: 76 },
];
/** The same worker as a small flat picture (an <svg> string), for menus and score cards. */
export function workerPortrait(playerIndex, mood = 'focus') {
  const i = ((playerIndex % 4) + 4) % 4, F = FLAT[i], pl = PLAYER[i], m = MOODS[mood] || MOODS.focus;
  const hx = (n) => `#${n.toString(16).padStart(6, '0')}`, navy = hx(C.navy), brow = hx(mixHex(pl.dark, C.navy, i === 2 ? 0.1 : 0.35)), arm = hx(mixHex(pl.hex, pl.dark, 0.35));
  const [ex, ey] = F.eye, [hy, hw] = F.hat, r = 8.2 * m.eye, id = `w${i}${mood}${++uid}`;
  const down = mood === 'focus' ? 2 : mood === 'sad' ? 1.4 : 0, pr = 4.5 * m.pupil, n = (v) => +v.toFixed(2);
  const eye = (s) => {
    const x = 50 + s * ex, px = x - s * 0.9, py = ey + down, a = -s * m.brow * 50, top = ey - r * 1.12, by = Math.max(hy + 6.2, top + 0.4 - m.lift * 28);
    const lid = m.lid > 0.05 ? `<g clip-path="url(#${id}${s})"><rect x="${n(x - 14)}" y="${n(top - 12)}" width="28" height="${n(12 + r * 2.24 * (m.lid - 0.04))}" fill="${pl.css}" transform="rotate(${n(-s * m.lidTilt * 57)} ${x} ${ey})"/></g>` : '';
    return `<clipPath id="${id}${s}"><ellipse cx="${x}" cy="${ey}" rx="${n(r + 0.4)}" ry="${n(r * 1.12 + 0.4)}"/></clipPath><ellipse cx="${x}" cy="${ey}" rx="${n(r)}" ry="${n(r * 1.12)}" fill="#fff"/>`
      + `<circle cx="${n(px)}" cy="${n(py)}" r="${n(pr)}" fill="${navy}"/><circle cx="${n(px + 1.5)}" cy="${n(py - 1.7)}" r="1.5" fill="#fff"/>${lid}`
      + `<rect x="${n(x - 6.5)}" y="${n(by - 1.6)}" width="13" height="3.2" rx="1.6" fill="${brow}" transform="rotate(${n(a)} ${x} ${n(by)})"/>`;
  };
  const y = F.mouth, line = (d) => `<path d="${d}" fill="none" stroke="${navy}" stroke-width="2.6" stroke-linecap="round"/>`;
  const mouth = {
    focus: `${line(`M44.5 ${y}Q50 ${y + 1} 55 ${y - 1}`)}<circle cx="56" cy="${y}" r="2.7" fill="${hx(C.pink)}"/>`,
    happy: `<clipPath id="${id}m"><path d="M41 ${y - 3}Q50 ${y - 0.5} 59 ${y - 3}Q58 ${y + 7} 50 ${y + 7}T41 ${y - 3}z"/></clipPath><path d="M41 ${y - 3}Q50 ${y - 0.5} 59 ${y - 3}Q58 ${y + 7} 50 ${y + 7}Q42 ${y + 7} 41 ${y - 3}z" fill="${navy}" stroke="${navy}" stroke-width="1.6" stroke-linejoin="round"/><ellipse cx="50" cy="${y + 4.6}" rx="4.6" ry="2.4" fill="${hx(C.pink)}"/>`,
    sad: line(`M44 ${y + 3}Q50 ${y - 5} 56 ${y + 3}`),
    worried: line(`M43 ${y + 1.5}Q46.5 ${y - 3} 50 ${y}T57 ${y - 0.5}`),
    wow: `<ellipse cx="50" cy="${y + 0.5}" rx="5.4" ry="6.4" fill="${navy}"/><ellipse cx="50" cy="${y + 3.8}" rx="3.4" ry="2" fill="${hx(C.pink)}"/>`,
  }[MOODS[mood] ? mood : 'focus'];
  const up = mood === 'wow' || mood === 'happy';
  const hand = (s) => { const x = 50 + s * (up ? 42 : 40), hyy = up ? 40 : 76; return `<path d="M${50 + s * 27} 63L${x} ${hyy}" stroke="${arm}" stroke-width="5" stroke-linecap="round"/><circle cx="${x}" cy="${hyy}" r="6.4" fill="#f7f4ec"/>`; };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${pl.name} worker">`
    + `<ellipse cx="38" cy="90" rx="10" ry="6" fill="${navy}"/><ellipse cx="62" cy="90" rx="10" ry="6" fill="${navy}"/>${hand(-1)}${hand(1)}${F.body(pl.css)}`
    + `${eye(-1)}${eye(1)}${mouth}`
    + `<path d="M${50 - hw * 0.8} ${hy - 1}C${50 - hw * 0.8} ${hy - 32} ${50 + hw * 0.8} ${hy - 32} ${50 + hw * 0.8} ${hy - 1}z" fill="#f7f4ec"/><path d="M${50 + hw * 0.3} ${hy - 1}C${50 + hw * 0.45} ${hy - 12} ${50 + hw * 0.3} ${hy - 20} ${50 + hw * 0.1} ${hy - 24}C${50 + hw * 0.55} ${hy - 23} ${50 + hw * 0.8} ${hy - 12} ${50 + hw * 0.8} ${hy - 1}z" fill="#ddd8ca"/>`
    + `<rect x="${50 - hw}" y="${hy - 4}" width="${hw * 2}" height="6.4" rx="3.2" fill="#fffdf6"/><rect x="${50 - hw}" y="${hy - 0.4}" width="${hw * 2}" height="2.8" rx="1.4" fill="#ddd8ca"/><rect x="46.2" y="${hy - 29}" width="7.6" height="16" rx="3.8" fill="${pl.css}"/></svg>`;
}
let uid = 0;
