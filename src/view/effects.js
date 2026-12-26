// Particles: confetti, smoke, sparks, bursts and splashes. Every kind is one InstancedMesh drawn only
// while something in it is alive, and nothing is allocated after createEffects().
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { C } from './palette.js';

const PARTY = [0xe8402f, 0x1f63e6, 0xffc021, 0x22a659, C.pink, C.coral, C.white].map((h) => new THREE.Color(h));
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), V = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), COL = new THREE.Color(), WHITE = new THREE.Color(C.white);
const rand = (a, b) => a + Math.random() * (b - a);

// Layout of one particle in the pool's flat array.
const N = 17, VX = 3, RX = 6, WX = 9, AGE = 12, LIFE = 13, SIZE = 14, SEED = 15, FLOOR = 16;

class Pool {
  constructor(parent, cap, geo, mat, step, shadow = false) {
    this.cap = cap; this.live = 0; this.step = step;
    this.data = new Float32Array(cap * N);
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.castShadow = shadow;
    parent.add(this.mesh);
  }
  /** Returns the particle's offset. When full, the last one is recycled. */
  add(x, y, z, vx, vy, vz, life, size, color) {
    const i = this.live < this.cap ? this.live++ : this.cap - 1, o = i * N, d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + VX] = vx; d[o + VX + 1] = vy; d[o + VX + 2] = vz;
    for (let k = 0; k < 3; k++) { d[o + RX + k] = rand(0, 6.28); d[o + WX + k] = rand(-7, 7); }
    d[o + AGE] = 0; d[o + LIFE] = life; d[o + SIZE] = size; d[o + SEED] = Math.random(); d[o + FLOOR] = -1e6;
    color.toArray(this.mesh.instanceColor.array, i * 3);
    this.mesh.instanceColor.needsUpdate = true;
    return o;
  }
  update(dt) {
    const d = this.data, col = this.mesh.instanceColor;
    for (let i = 0; i < this.live;) {
      const o = i * N;
      if ((d[o + AGE] += dt) >= d[o + LIFE]) {
        const last = --this.live;
        d.copyWithin(o, last * N, last * N + N);
        col.array.copyWithin(i * 3, last * 3, last * 3 + 3);
        col.needsUpdate = true;
        continue;
      }
      this.step(d, o, dt);
      M.toArray(this.mesh.instanceMatrix.array, i * 16);
      i++;
    }
    this.mesh.count = this.live;
    this.mesh.visible = this.live > 0;
    if (this.live) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function move(d, o, dt, gravity, drag) {
  const k = Math.exp(-drag * dt);
  d[o + VX] *= k; d[o + VX + 1] = d[o + VX + 1] * k - gravity * dt; d[o + VX + 2] *= k;
  d[o] += d[o + VX] * dt; d[o + 1] += d[o + VX + 1] * dt; d[o + 2] += d[o + VX + 2] * dt;
}
function tumble(d, o, dt) {
  d[o + RX] += d[o + WX] * dt; d[o + RX + 1] += d[o + WX + 1] * dt; d[o + RX + 2] += d[o + WX + 2] * dt;
}
const pose = (d, o, sx, sy, sz) => M.compose(P.set(d[o], d[o + 1], d[o + 2]), Q.setFromEuler(E.set(d[o + RX], d[o + RX + 1], d[o + RX + 2])), S.set(sx, sy, sz));
const ending = (u, from) => (u < from ? 1 : Math.max(0.001, 1 - (u - from) / (1 - from)));

function confettiStep(d, o, dt) {
  const t = d[o + AGE], floor = d[o + FLOOR];
  move(d, o, dt, 5.2, 1.7);
  if (d[o + 1] < floor) { d[o + 1] = floor; d[o + VX] = d[o + VX + 1] = d[o + VX + 2] = 0; d[o + RX] = d[o + RX + 2] = 0; d[o + WX] = d[o + WX + 1] = d[o + WX + 2] = 0; }
  else { tumble(d, o, dt); d[o] += Math.sin(t * 5 + d[o + SEED] * 6.28) * dt * 0.5; }
  const s = d[o + SIZE] * ending(t / d[o + LIFE], 0.85), long = d[o + SEED] > 0.8 ? 1.9 : 1;
  pose(d, o, s * long, s, s * (long > 1 ? 0.75 : 1));
}
function smokeStep(d, o, dt) {
  move(d, o, dt, -0.7, 1.5);
  const u = d[o + AGE] / d[o + LIFE], s = d[o + SIZE] * Math.min(1, u * 8) * (1 + u * 0.8) * ending(u, 0.55);
  pose(d, o, s, s, s);
}
function sparkStep(d, o, dt) {
  move(d, o, dt, 9, 0.8);
  V.set(d[o + VX], d[o + VX + 1], d[o + VX + 2]);
  const v = V.length() || 1, s = d[o + SIZE] * ending(d[o + AGE] / d[o + LIFE], 0.3);
  M.compose(P.set(d[o], d[o + 1], d[o + 2]), Q.setFromUnitVectors(X, V.divideScalar(v)), S.set(s * (1 + v * 0.35), s, s));
}
// The rays that fly out round a hit, as in the bell picture.
function rayStep(d, o, dt) {
  move(d, o, dt, 0, 5);
  const s = d[o + SIZE] * ending(d[o + AGE] / d[o + LIFE], 0.45);
  M.compose(P.set(d[o], d[o + 1], d[o + 2]), Q.setFromAxisAngle(V.set(0, 0, 1), Math.atan2(d[o + VX + 1], d[o + VX])), S.set(s * 3.2, s, s));
}
function chunkStep(d, o, dt) {
  move(d, o, dt, 12, 0.3); tumble(d, o, dt);
  const s = d[o + SIZE] * ending(d[o + AGE] / d[o + LIFE], 0.6);
  pose(d, o, s, s, s);
}
function dropStep(d, o, dt) {
  move(d, o, dt, 11, 0.2);
  const s = d[o + SIZE] * ending(d[o + AGE] / d[o + LIFE], 0.5), k = 1 + Math.min(0.6, Math.abs(d[o + VX + 1]) * 0.08);
  M.compose(P.set(d[o], d[o + 1], d[o + 2]), Q.identity(), S.set(s, s * k, s));
}
function rippleStep(d, o) {
  const u = d[o + AGE] / d[o + LIFE], s = d[o + SIZE] * (0.25 + 1.2 * Math.sqrt(Math.max(0, u)));
  M.compose(P.set(d[o], d[o + 1], d[o + 2]), Q.identity(), S.set(s, Math.max(0.001, 1 - u), s));
}

/**
 * Particle effects in `parent`'s space. `floor` is the height confetti settles at (change it any time;
 * pieces launched from below it just keep falling).
 */
export function createEffects(parent) {
  const object = new THREE.Group();
  parent?.add(object);
  const std = (roughness, extra) => new THREE.MeshStandardMaterial({ roughness, ...extra }), ball = new THREE.SphereGeometry(0.5, 14, 10);
  const pools = {
    confetti: new Pool(object, 500, new THREE.BoxGeometry(1, 0.07, 1), std(0.45), confettiStep),
    smoke: new Pool(object, 160, ball, std(0.8), smokeStep, true),
    sparks: new Pool(object, 200, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), sparkStep),
    rays: new Pool(object, 80, new RoundedBoxGeometry(1, 1, 0.6, 1, 0.12), new THREE.MeshBasicMaterial({ toneMapped: false }), rayStep),
    chunks: new Pool(object, 200, new RoundedBoxGeometry(1, 1, 1, 1, 0.14), std(0.32), chunkStep, true),
    drops: new Pool(object, 160, ball, std(0.12), dropStep),
    ripples: new Pool(object, 12, new THREE.TorusGeometry(1, 0.07, 8, 32).rotateX(Math.PI / 2), std(0.15), rippleStep),
  };
  const list = Object.values(pools);
  const api = {
    object, floor: 0.02,
    /** Paper thrown up and out of a point. */
    confetti(x, y, z, n = 80) {
      for (let i = 0; i < n; i++) {
        const a = rand(0, 6.28), out = rand(0.5, 6);
        const o = pools.confetti.add(x, y, z, Math.cos(a) * out, rand(3, 11), Math.sin(a) * out * 0.6, rand(2.6, 4.6), rand(0.09, 0.155), PARTY[(Math.random() * PARTY.length) | 0]);
        if (y > api.floor) pools.confetti.data[o + FLOOR] = api.floor;
      }
    },
    /** Fat toy smoke balls that rise and shrink away. */
    smoke(x, y, z, n = 14) {
      for (let i = 0; i < n; i++) {
        const g = rand(0.62, 0.92);
        pools.smoke.add(x + rand(-0.35, 0.35), y + rand(-0.1, 0.3), z + rand(-0.3, 0.3), rand(-0.9, 0.9), rand(0.8, 3.4), rand(-0.6, 0.6), rand(1.1, 2.4), rand(0.35, 0.85), COL.setRGB(g, g, g * 1.02));
      }
    },
    sparks(x, y, z, n = 18) {
      for (let i = 0; i < n; i++) {
        const a = rand(0, 6.28), v = rand(2, 7);
        pools.sparks.add(x, y, z, Math.cos(a) * v, Math.sin(a) * v * 0.7 + 2.5, rand(-1.5, 3), rand(0.25, 0.7), rand(0.045, 0.085), COL.set(i % 3 ? 0xffd23c : 0xfff6d0));
      }
    },
    /** A pop: chunks of `hex` plus coral rays round the point, facing the camera. */
    burst(x, y, z, hex = C.coral, n = 16) {
      COL.set(hex);
      for (let i = 0; i < n; i++) {
        const a = rand(0, 6.28), v = rand(1.5, 6);
        pools.chunks.add(x, y, z, Math.cos(a) * v, Math.sin(a) * v + 2.5, rand(-1, 3), rand(0.6, 1.2), rand(0.1, 0.26), COL);
      }
      COL.set(C.coral);
      const rays = Math.min(12, Math.max(6, n >> 1));
      for (let i = 0; i < rays; i++) {
        const a = (i + 0.5) / rays * 6.283, c = Math.cos(a), s = Math.sin(a);
        pools.rays.add(x + c * 0.5, y + s * 0.5, z + 0.3, c * 6.5, s * 6.5, 0, rand(0.42, 0.55), 0.1, COL);
      }
    },
    splash(x, y, z) {
      for (let i = 0; i < 26; i++) {
        const a = i / 26 * 6.283 * 3, out = rand(0.6, 2.4);
        pools.drops.add(x + Math.cos(a) * 0.2, y, z + Math.sin(a) * 0.2, Math.cos(a) * out, rand(2.5, 6.8), Math.sin(a) * out * 0.7, rand(0.6, 1.15), rand(0.1, 0.26), i % 4 ? COL.set(0x4fc3ee) : WHITE);
      }
      pools.ripples.add(x, y + 0.03, z, 0, 0, 0, 0.8, 0.9, WHITE);
      pools.ripples.add(x, y + 0.02, z, 0, 0, 0, 1.15, 1.35, COL.set(0x8fdcf5));
    },
    update(dt) { for (const p of list) if (p.live || p.mesh.visible) p.update(dt); },
  };
  return api;
}
