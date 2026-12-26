// The stage: one Three.js scene, re-dressed for each part of the match.
import * as THREE from 'three';
import { PLAYER, C } from './palette.js';
import { PieceViews, toyMaterial } from './pieces.js';
import { createWorker } from './workers.js';
import * as F from './factory.js';
import { createEffects } from './effects.js';
import { createActor, createScenery } from './scenery.js';
import { bounds } from '../core/geom.js';
import { MOULD_IDS, makeGroup, worldPolys } from '../core/shapes.js';

const FOV = 26, TAN = Math.tan((FOV / 2) * Math.PI / 180);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

export class Stage {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    F.setupRenderer(this.renderer);
    this.scene = new THREE.Scene();
    this.lights = F.setupLights(this.scene);
    this.room = F.createRoom({ width: 90, wallZ: -14 });
    this.scene.add(this.room.object);
    this.fx = createEffects(this.scene);
    this.cam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 120);
    this.workers = PLAYER.map((_, i) => { const w = createWorker(i); this.scene.add(w.object); w.object.visible = false; return w; });
    this.lanes = []; this.set = null; this.t = 0; this.shake = 0; this.mode = '';
    this.quality = 1; this.slow = 0;
    this.resize();
  }
  resize() {
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.quality);
    this.renderer.setSize(this.w, this.h, false);
  }
  /** Quietly lower the resolution on machines that cannot keep up. */
  watchSpeed(dt) {
    this.slow = this.slow * 0.97 + (dt > 0.03 ? 0.03 : 0);
    if (this.slow > 0.7 && this.quality > 0.5) { this.quality *= 0.8; this.slow = 0; if (this.quality < 0.6) this.renderer.shadowMap.enabled = false; this.resize(); }
  }

  // ---- sets ---------------------------------------------------------------
  clear() {
    for (const l of this.lanes) { this.scene.remove(l.root); l.pieces.dispose(); l.scenery.dispose?.(); for (const v of l.actors.values()) v.dispose?.(); }
    this.lanes = []; this.fxLane = null; this.fx.update(30); // sweep up old confetti
    if (this.set) { this.scene.remove(this.set.object); this.set = null; }
    for (const w of this.workers) { this.scene.add(w.object); w.object.visible = false; w.object.rotation.set(0, 0, 0); w.object.scale.setScalar(1); w.setPose('idle'); w.setMood('focus'); w.lookAt(); }
    this.room.object.position.y = 0;
  }
  showMenu() {
    this.clear(); this.mode = 'menu';
    if (this.menuSet) { this.set = this.menuSet; this.scene.add(this.set.object); this.poseMenu(); return; }
    const set = { object: new THREE.Group(), parts: [] };
    const add = (p, x, y, z, s = 1, ry = 0) => { p.object.position.set(x, y, z); p.object.scale.setScalar(s); p.object.rotation.y = ry; set.object.add(p.object); set.parts.push(p); return p; };
    set.machine = add(F.createMachine(), 0, 0, -6.6, 1.25);
    add(F.createConveyor(34), 0, 0, 5.2);
    add(F.createTitleSign(), 0, 9.7, -13.8, 1.3);
    const demo = [
      [['cube', 0, 0.26, ['sx', 2.9]], ['cube', -0.9, 0.8, ['s', 0.62]]],
      [['wedge', -0.75, 0.4], ['wedge', 0.75, 0.4], ['cube', 0, 1.05, ['sx', 2.6]]],
      [['drum', -0.95, 0.46, 'end'], ['drum', 0, 0.46, 'end'], ['drum', 0.95, 0.46, 'end'], ['drum', -0.48, 1.26, 'end'], ['drum', 0.48, 1.26, 'end']],
      [['cone', -0.8, 0.6], ['cone', 0.8, 0.6], ['cube', 0, 1.5, ['sx', 2.4]]],
    ];
    set.views = [];
    [[-8.4, -1.2, 0.16], [-3.9, 1.2, 0.05], [3.9, 1.2, -0.05], [8.4, -1.2, -0.16]].forEach(([x, z, r], i) => {
      add(F.createBench(PLAYER[i].hex, 3.6, 1.9), x, 1.2, z, 1, r);
      const holder = new THREE.Group(); holder.position.set(x, 1.2, z); holder.rotation.y = r; set.object.add(holder);
      const v = new PieceViews(holder, PLAYER[i].hex);
      v.sync(demo[i].map(([m, px, py, how]) => {
        const g = makeGroup(m, px, py);
        if (how === 'end') { g.pieces[0].variant = 'end'; g.pieces[0].rev++; }
        else if (how) { const s = how[1], t = how[0] === 's' ? s : 1 / Math.sqrt(s); g.pieces[0].ops = [{ m: [s, 0, 0, t, 0, 0], z: how[0] === 's' ? s : t }]; g.pieces[0].rev++; }
        return g;
      }));
      set.views.push(v);
    });
    this.set = this.menuSet = set; this.scene.add(set.object);
    this.poseMenu();
  }
  poseMenu() {
    [[-8.4, -1.2, 0.16], [-3.9, 1.2, 0.05], [3.9, 1.2, -0.05], [8.4, -1.2, -0.16]].forEach(([x, z, r], i) => {
      const w = this.workers[i]; w.object.visible = true; w.object.position.set(x, 0.75, z - 1.6); w.object.rotation.y = r; w.object.scale.setScalar(1.2);
      w.setMood(['happy', 'focus', 'focus', 'wow'][i]); w.setPose(['cheer', 'work', 'work', 'idle'][i]);
    });
    this.lights.cover([-13, 0, -9], [13, 9, 7]);
  }
  showSetup() { this.mode = 'menu'; }

  /** Lanes for building or testing. entries: [{player, order, site}] */
  showLanes(entries) {
    this.clear();
    for (const e of entries) {
      const root = new THREE.Group();
      const scenery = createScenery(e.order, e.site, e.player);
      root.add(scenery.object);
      const l = { ...e, root, scenery, pieces: new PieceViews(root, PLAYER[e.player].hex), actors: new Map(), floorY: scenery.object.userData.floorY ?? -0.5, tools: makeTools(PLAYER[e.player].hex) };
      root.add(l.tools.object);
      this.scene.add(root);
      this.lanes.push(l);
    }
  }
  buildSet(entries) {
    this.showLanes(entries); this.mode = 'build';
    for (const l of this.lanes) {
      const w = this.workers[l.player], cw = l.order.cam.w;
      const bench = F.createBench(PLAYER[l.player].hex, cw + 1, 4.4);
      bench.object.position.set(0, l.floorY - 0.02, 0); l.root.add(bench.object);
      l.root.add(w.object); w.object.visible = true; w.object.scale.setScalar(1.5);
      // standing behind the bench, out of the way of the build and its markers
      const spot = { bridge: [0, 0, -1.95], roll: [2.4, 0.1, -3.2], afloat: [1.8, 0.7, -3.6], pins: [-1.2, -0.5, -3], wind: [2.9, -0.4, -3.2], key: [3.7, 0, -1.7], hole: [3.5, 0, -1.8], bell: [2.9, 0, -1.9], elephant: [3.1, 0, -1.9], rain: [2.9, 0, -1.9] }[l.order.id] || [2.8, 0, -1.9];
      w.object.position.set(spot[0], spot[1] + l.floorY, spot[2]); w.object.rotation.y = -spot[0] * 0.05;
      w.setPose('work'); w.setMood('focus');
    }
  }
  testSet(entries) {
    this.showLanes(entries); this.mode = 'test';
    const o = entries[0].order, n = entries.length, row = o.view === 'row';
    const gap = row ? { rain: 5.7, key: 6.7 }[o.id] || o.cam.w * 0.86 + 0.4 : 0;
    this.lanes.forEach((l, i) => {
      const up = row ? 0 : i * 1.75;
      l.root.position.set(row ? (i - (n - 1) / 2) * gap : 0, up - l.floorY, row ? 0 : -i * 3.6);
      if (up) { const b = new THREE.Mesh(new THREE.BoxGeometry(o.cam.w + 1.4, up, 3.4), toyMaterial(C.wallDark)); b.position.set(0, l.floorY - up / 2, 0); b.receiveShadow = true; l.root.add(b); }
      const w = this.workers[l.player];
      l.root.add(w.object); w.object.visible = true;
      if (row) { w.object.position.set(-gap * 0.33, l.floorY, 2.1); w.object.scale.setScalar(0.95); w.object.rotation.y = 0.25; }
      else { w.object.position.set(o.id === 'bridge' ? -6.1 : -o.cam.w / 2 - 0.2, o.id === 'bridge' ? 2 : l.floorY + (o.id === 'afloat' ? 2.3 : o.id === 'roll' ? 3.1 : 0.5), o.id === 'bridge' ? 0.2 : -0.6); w.object.scale.setScalar(0.95); w.object.rotation.y = 0.5; }
      w.setPose('idle'); w.setMood('focus');
    });
    const W = row ? gap * n + 0.8 : o.cam.w + 2, H = row ? o.cam.h + 0.6 : 3.8 + n * 2.6;
    this.testFit = { x: 0, y: row ? o.cam.y + 0.7 : 1.7 + (n - 1) * 0.85, z: row ? 0 : -(n - 1) * 1.6, w: Math.max(W, 11), h: H };
    this.lights.cover([-W / 2 - 1, -1, row ? -4 : -n * 3.8], [W / 2 + 1, Math.max(8, n * 1.7 + 6), 4]);
  }
  /** Back of the factory: six presses in a row, a podium, and one very sad mould. */
  breakSet(players, winner, mould, broken) {
    this.clear(); this.mode = 'break';
    const set = { object: new THREE.Group(), parts: [] };
    const plinth = F.createPlinth(15.4, 2.6); plinth.object.position.set(0, 0, -4); set.object.add(plinth.object);
    set.presses = MOULD_IDS.map((m, i) => {
      const p = F.createPress(m, [PLAYER[0].hex, C.pink, C.purple, PLAYER[1].hex, PLAYER[3].hex, C.dark][i]);
      p.object.position.set((i - 2.5) * 2.46, plinth.top, -4); set.object.add(p.object); set.parts.push(p);
      if (broken.includes(m)) p.setState('broken');
      return p;
    });
    set.target = set.presses[MOULD_IDS.indexOf(mould)];
    const losers = players.filter((p) => p !== winner);
    if (winner !== null) {
      const pod = F.createPodium(undefined, 0.6); pod.object.position.set(-3.4, 0, 0.6); set.object.add(pod.object);
      const w = this.workers[winner]; w.object.visible = true; w.object.position.set(-3.4, pod.top, 0.6); w.object.rotation.y = 0.15; w.object.scale.setScalar(1.2); w.setMood('happy'); w.setPose('cheer');
    }
    losers.forEach((p, i) => { const w = this.workers[p]; w.object.visible = true; const x = winner !== null ? 0.6 + i * 2.7 : (i - (losers.length - 1) / 2) * 3; w.object.position.set(x, 0, 1); w.object.rotation.y = -0.35; w.object.scale.setScalar(1.15); w.setMood(i % 2 ? 'worried' : 'sad'); w.setPose('slump'); });
    this.set = set; this.scene.add(set.object);
    this.lights.cover([-9, 0, -7], [9, 7, 4]);
  }
  finalSet(ranks) {
    this.clear(); this.mode = 'final';
    const set = { object: new THREE.Group(), parts: [] };
    const m = F.createMachine(); m.object.position.set(0, 0, -7.2); m.object.scale.setScalar(1.05); m.setFace('happy'); set.object.add(m.object); set.parts.push(m); set.machine = m;
    const xs = [0, -3, 3, 5.8];
    ranks.forEach((r, i) => {
      const h = [2.1, 1.4, 0.9, 0.35][r.rank - 1];
      const pod = F.createPodium(PLAYER[r.player].hex, h); pod.object.position.set(xs[i], 0, i === 3 ? 0.6 : 0); set.object.add(pod.object);
      const w = this.workers[r.player]; w.object.visible = true; w.object.position.set(xs[i], pod.top, i === 3 ? 0.6 : 0); w.object.scale.setScalar(r.rank === 1 ? 1.3 : 1.1);
      w.setMood(r.rank === 1 ? 'happy' : r.rank === 2 ? 'focus' : r.rank === 3 ? 'worried' : 'sad'); w.setPose(r.rank === 1 ? 'cheer' : r.rank === 4 ? 'slump' : 'idle');
    });
    this.set = set; this.scene.add(set.object);
    this.lights.cover([-8, 0, -10], [9, 9, 4]);
  }

  // ---- per frame ------------------------------------------------------------
  update(dt) {
    this.t += dt; this.shake = Math.max(0, this.shake - dt * 2);
    for (const w of this.workers) if (w.object.visible) w.update(dt, this.t);
    this.room.update?.(dt, this.t);
    this.fx.update(dt);
    if (this.set) for (const p of this.set.parts) p.update?.(dt, this.t);
  }
  /** Bring one lane's visuals up to date with its bench or its running test. */
  syncLane(l, dt, { groups, held, hands, lane, cursor }) {
    l.scenery.update(dt, this.t, lane || null);
    l.pieces.sync(groups, { held, hover: hands?.hover });
    l.tools.update(hands, this.t);
    if (cursor) { const w = this.workers[l.player].object, k = w.scale.x; this.workers[l.player].lookAt((cursor.x - w.position.x) / k, (cursor.y - w.position.y) / k); }
    const live = lane ? lane.actors : [];
    for (const a of live) { let v = l.actors.get(a); if (!v) { v = createActor(a, l.order, l.player); l.actors.set(a, v); l.root.add(v.object); } v.update(a, dt, lane); }
    for (const [a, v] of l.actors) if (!live.includes(a)) { l.root.remove(v.object); v.dispose?.(); l.actors.delete(a); }
  }

  /** Aim a camera so that w by h world units around (x, y) fill the clear part of a rectangle. */
  aim(cam, rect, inset, fit, tilt = 0.17) {
    const W = rect.w, H = rect.h, iw = W - inset.l - inset.r, ih = H - inset.t - inset.b;
    const perPx = Math.max(fit.w / iw, fit.h / ih);
    const d = (perPx * H) / 2 / TAN;
    cam.aspect = W / H;
    const z = fit.z || 0;
    cam.position.set(fit.x, fit.y + Math.sin(tilt) * d, z + Math.cos(tilt) * d);
    cam.lookAt(fit.x, fit.y, z);
    if (this.shake) { cam.position.x += Math.sin(this.t * 71) * this.shake * 0.12; cam.position.y += Math.sin(this.t * 83) * this.shake * 0.12; }
    const ox = (inset.r - inset.l) / 2, oy = (inset.b - inset.t) / 2;
    cam.setViewOffset(W, H, ox, oy, W, H);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    return cam;
  }
  draw(cam, rect) {
    const r = this.renderer, y = this.h - rect.y - rect.h;
    r.setViewport(rect.x, y, rect.w, rect.h); r.setScissor(rect.x, y, rect.w, rect.h); r.setScissorTest(true);
    r.render(this.scene, cam);
  }
  /** One player's bench, alone in the room. */
  drawBuild(l, rect, inset) {
    for (const o of this.lanes) o.root.visible = o === l;
    this.fx.object.visible = !this.fxLane || this.fxLane === l; // sparks belong to one bench
    this.room.object.position.y = l.floorY - 1.25;
    const c = l.order.cam;
    this.lights.cover([-c.w / 2 - 1, l.floorY - 1.2, -5], [c.w / 2 + 1, c.y + c.h / 2 + 2, 3]);
    l.cam ??= new THREE.PerspectiveCamera(FOV, 1, 0.5, 120);
    this.aim(l.cam, rect, inset, { x: 0, y: c.y, w: c.w, h: c.h });
    this.draw(l.cam, rect);
  }
  /** Plain backdrop behind split-screen panels. */
  wipe() { const r = this.renderer; r.setScissorTest(false); r.setClearColor(C.wallDark, 1); const bg = this.scene.background; this.scene.background = null; r.clear(); this.scene.background = bg; }
  drawMonitor(l, canvas) {
    const w = canvas.clientWidth | 0, h = canvas.clientHeight | 0;
    if (w < 10 || h < 10) return;
    const pr = this.renderer.getPixelRatio();
    this.drawBuild(l, { x: 0, y: this.h - h, w, h }, { l: 6, r: 6, t: 6, b: 4 });
    const W = Math.round(w * pr), H = Math.round(h * pr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const src = this.renderer.domElement;
    (canvas.ctx ??= canvas.getContext('2d')).drawImage(src, 0, src.height - H, W, H, 0, 0, W, H);
  }
  drawWide() {
    for (const o of this.lanes) o.root.visible = true;
    this.fx.object.visible = true;
    const full = { x: 0, y: 0, w: this.w, h: this.h }, small = this.h < 520;
    if (this.mode === 'menu') this.aim(this.cam, full, { l: 0, r: 0, t: 0, b: 0 }, { x: Math.sin(this.t * 0.2) * 0.35, y: 4.7, z: 0, w: 22, h: 12.4 }, 0.12);
    else if (this.mode === 'test') { this.room.object.position.y = 0; this.aim(this.cam, full, { l: 10, r: 10, t: small ? 40 : 90, b: small ? 10 : 26 }, this.testFit, this.lanes[0].order.view === 'row' ? 0.12 : 0.3); }
    else if (this.mode === 'break') this.aim(this.cam, full, { l: 0, r: 0, t: 80, b: 60 }, { x: 0, y: 2.7, z: -1, w: 16, h: 6.4 }, 0.12);
    else if (this.mode === 'final') this.aim(this.cam, full, { l: 0, r: 0, t: 90, b: Math.min(170, this.h * 0.24) }, { x: 0.8, y: 3, z: 0, w: 14, h: 7 }, 0.1);
    this.draw(this.cam, full);
  }
  /** World point on the build plane under a screen position. */
  unproject(l, rect, sx, sy) {
    if (!l?.cam) return [0, 0];
    const p = V3(((sx - rect.x) / rect.w) * 2 - 1, -((sy - rect.y) / rect.h) * 2 + 1, 0.5).unproject(l.cam), o = l.cam.position;
    const k = -o.z / (p.z - o.z);
    return [o.x + (p.x - o.x) * k, o.y + (p.y - o.y) * k];
  }
  project(cam, rect, x, y, z = 0) {
    const p = V3(x, y, z).project(cam);
    return [rect.x + (p.x + 1) / 2 * rect.w, rect.y + (1 - p.y) / 2 * rect.h];
  }
}

/** In-world helpers for the tool in hand: blade line, weld glow, stretch arrows. */
function makeTools() {
  const object = new THREE.Group();
  const glow = (hex) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.95, depthTest: false });
  const blade = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.05), glow(0xffffff));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 8, 28), glow(0xffd23a));
  const arrows = [0, 1, 2, 3].map((i) => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.26, 12), glow(0xfff1a8)); m.rotation.z = -Math.PI / 2 + i * Math.PI / 2; return m; });
  for (const m of [blade, ring, ...arrows]) { m.renderOrder = 10; m.visible = false; object.add(m); }
  return {
    object,
    update(h, t) {
      const c = h?.blade?.();
      blade.visible = !!c;
      if (c) { blade.position.set(c.x, c.y, 0.75); blade.rotation.z = c.a; blade.scale.set(c.g ? 4.4 : 1.4, 1, 1); blade.material.opacity = c.g ? 0.95 : 0.45; }
      const j = h?.welding || h?.joint;
      ring.visible = !!j;
      if (j) { ring.position.set(j.x, j.y, 0.75); ring.scale.setScalar(h.welding ? 1.3 - h.welding.t * 0.4 : 1 + Math.sin(t * 8) * 0.12); }
      const g = h && !h.locked && h.tool === 'stretch' ? h.bench.pull?.g || h.hover : null;
      arrows.forEach((a, i) => {
        a.visible = !!g; if (!g) return;
        const b = boundsOf(g), k = 0.24 + Math.sin(t * 6) * 0.04;
        a.position.set([b.x1 + k, (b.x0 + b.x1) / 2, b.x0 - k, (b.x0 + b.x1) / 2][i], [(b.y0 + b.y1) / 2, b.y1 + k, (b.y0 + b.y1) / 2, b.y0 - k][i], 0.6);
      });
    },
  };
}
const boundsOf = (g) => bounds(worldPolys(g));
