// Test page for pieces.js and workers.js. ?view=raw | ops | overlay | states | moods | poses | close | portraits ; &who=0..3
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MOULD_IDS, cutGroup, deform, makeGroup, turnGroup, weldGroups, worldPolys } from '../src/core/shapes.js';
import { C, PLAYER } from '../src/view/palette.js';
import { PieceViews, toyMaterial } from '../src/view/pieces.js';
import { createWorker, workerPortrait } from '../src/view/workers.js';

const q = new URLSearchParams(location.search), view = q.get('view') || 'raw';
const W = 1400, H = 800;
const MOODS = ['focus', 'happy', 'sad', 'worried', 'wow'], POSES = ['idle', 'work', 'cheer', 'slump', 'lever', 'shiver'];
if (view === 'portraits') {
  document.getElementById('svg').innerHTML = [0, 1, 2, 3].flatMap((i) => MOODS.map((m) => workerPortrait(i, m))).join('');
  window.ready = true;
} else {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(W, H); document.body.append(renderer.domElement);
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(C.wall);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.42;
  const sun = new THREE.DirectionalLight(0xfff4e2, 1.7); sun.position.set(-5, 11, 9); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 8, bottom: -8, far: 40 }); sun.shadow.radius = 4; sun.shadow.normalBias = 0.03;
  scene.add(sun, new THREE.HemisphereLight(0xdff6ff, 0x4f9e9b, 0.5));
  let cam = new THREE.PerspectiveCamera(28, W / H, 0.1, 100);
  const aim = (x, y, z, tx, ty) => { cam.position.set(x, y, z); cam.lookAt(tx, ty, 0); };
  const floor = (y) => { const f = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), toyMaterial(C.floorA, { rough: 0.5 })); f.rotation.x = -Math.PI / 2; f.position.y = y; f.receiveShadow = true; scene.add(f); };
  const cols = [0xf06ba5, C.white, PLAYER[2].hex, C.purple, PLAYER[0].hex, PLAYER[3].hex, PLAYER[1].hex];
  const at = (g, x, y) => { g.x = x; g.y = y; return g; };
  const half = (g, a, d = 0, side = 0) => cutGroup(g, Math.cos(a), Math.sin(a), Math.cos(a) * g.x + Math.sin(a) * g.y + d)[side];
  const show = (hex, ...a) => { const v = new PieceViews(scene, hex); v.sync(...a); return v; };

  if (view === 'raw') {
    floor(-0.68); aim(0, 2.6, 11.5, 0, 0.1);
    [...MOULD_IDS, 'end'].forEach((m, i) => { const g = makeGroup(m === 'end' ? 'drum' : m); if (m === 'end') turnGroup(g, -1); show(cols[i], [at(g, (i - 3) * 1.5, 0)]); });
  }
  if (view === 'ops' || view === 'overlay') {
    aim(0, view === 'overlay' ? 0 : 1.6, 23, 0, 0);
    const flat = view === 'overlay';
    let far = null;
    if (flat) { far = new THREE.OrthographicCamera(-9.6, 9.6, 5.5, -5.5, 0.1, 60); far.position.z = 30; }
    [...MOULD_IDS, 'end'].forEach((m, i) => {
      const mk = () => { const g = makeGroup(m === 'end' ? 'drum' : m); if (m === 'end') turnGroup(g, -1); return g; };
      const x = (i - 3) * 2.6, all = [];
      const a = mk(); deform(a, 'x', 2.1); all.push(at(a, x, 4.4));
      const b = mk(); deform(b, 'y', 0.6); deform(b, 'y', 0.6); all.push(at(b, x, 3.1));
      const parts = cutGroup(mk(), Math.sin(0.5), Math.cos(0.5), 0.08); parts.forEach((p, k) => { p.x += x + (k ? -0.12 : 0.12) * -1; p.y += 1.3 + (k ? 0.18 : -0.18) * -1; all.push(p); });
      const c = mk(); c.a = Math.PI / 4; deform(c, 'x', 1.9); all.push(at(c, x, -0.7));
      let d = mk(); deform(d, 'y', 1.5); d = half(d, 0.05, 0.05); d = half(d, Math.PI / 2, 0.2); d.a = -0.4; all.push(at(d, x, -2.5));
      let e = mk(); e = half(e, 1.2, 0); deform(e, 'x', 2.4); all.push(at(e, x, -4.3));
      show(cols[i], all);
      if (flat) for (const g of all) for (const p of worldPolys(g)) scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(p.map(([u, v]) => new THREE.Vector3(u, v, 5))), new THREE.LineBasicMaterial({ color: 0x000000 })));
    });
    if (far) cam = far;
  }
  if (view === 'states') {
    floor(-0.7); aim(0, 3, 12.5, 0, 0.7);
    const hex = PLAYER[1].hex, slab = (x) => { const g = makeGroup('cube'); deform(g, 'y', 0.6); deform(g, 'y', 0.6); return at(g, x, 0); };
    const s = [0, 0.7, 0.85, 1].map((v, i) => Object.assign(slab(-4.6 + i * 2.4), { y: 2.6, strain: v })); show(hex, s);
    const h = [slab(-4.6), slab(-2.2), slab(0.2)]; h.forEach((g) => { g.y = 1.6; }); show(hex, h, { held: h[0], hover: h[1], highlight: [h[2]] });
    const arch = weldGroups(weldGroups(at(makeGroup('cube'), -4.2, -0.2), at(makeGroup('cube'), -3.2, -0.2)), at(makeGroup('drum'), -3.7, 0.88));
    const l = makeGroup('cone'), r = makeGroup('cone'); at(l, 0, 0); at(r, 1.4, 0); const top = makeGroup('cube'); deform(top, 'x', 2.6); at(top, 0.7, 1.0);
    const bl = [at(makeGroup('ball'), 3, -0.1), at(makeGroup('ball'), 4.16, -0.1)], w1 = at(makeGroup('wedge'), 4, 1.6);
    show(PLAYER[2].hex, [arch]); show(PLAYER[3].hex, [weldGroups(weldGroups(l, top), r)]); show(PLAYER[0].hex, [weldGroups(...bl), w1]);
  }
  const place = (i, x, y, mood, pose, look, time = 1.1) => { const w = createWorker(i); w.object.position.set(x, 0, y); w.setMood(mood); w.setPose(pose); if (look) w.lookAt(...look); scene.add(w.object); for (let k = 0; k < time * 60; k++) w.update(1 / 60, k / 60); return w; };
  if (view === 'moods' || view === 'poses') {
    // one row per pair of workers, set back on steps
    const list = view === 'moods' ? MOODS : POSES, first = Number(q.get('who') || 0);
    aim(0, 3.1, 14.6, 0, 1.75); floor(0);
    const step = new THREE.Mesh(new THREE.BoxGeometry(30, 2.5, 4), toyMaterial(C.grass)); step.position.set(0, 1.25, -4); step.receiveShadow = true; scene.add(step);
    [0, 1].forEach((row) => list.forEach((m, k) => {
      const x = (k - (list.length - 1) / 2) * 2.25;
      const w = place(first + row, row ? x * 1.1 : x, 0, view === 'moods' ? m : { idle: 'happy', work: 'focus', cheer: 'wow', slump: 'sad', lever: 'focus', shiver: 'worried' }[m], view === 'moods' ? 'idle' : m, view === 'moods' && m !== 'focus' ? [0, 1] : null, Number(q.get('time') || 1.1));
      if (row) w.object.position.set(x * 1.1, 2.5, -2.9);
    }));
  }
  if (view === 'close') {
    aim(0, 2.1, 9.6, 0, 1.02); floor(0);
    place(0, -2.95, 0, 'wow', 'cheer'); place(1, -0.95, 0, 'focus', 'work', [0, 0.2]); place(2, 1, 0, 'sad', 'idle', [-1.5, 0.6]); place(3, 2.95, 0, 'focus', 'idle', [-1, 0.5]).object.rotation.y = -0.5;
  }
  renderer.render(scene, cam);
  document.title = `${view} ${renderer.info.render.calls} calls ${renderer.info.render.triangles} tris`; console.log(document.title);
  window.ready = true;
}
