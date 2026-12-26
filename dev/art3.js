// Scenery and actor test page. Stills only:
//   ?s=bridge,bridge@2.5,bell:1@3!   order[:variant][@seconds into the test][!no pieces][=kind to zoom in on]
//   &cols=2 &w=640 &h=400 &p=0 (player) &yaw=0.15 &recipe=cube
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Lane, STEP } from '../src/core/lane.js';
import { makeSite, orderById } from '../src/core/orders.js';
import { Bench } from '../src/core/bench.js';
import { buildRecipe } from '../src/core/recipes.js';
import RECIPES from '../src/core/recipes.json';
import { C, PLAYER } from '../src/view/palette.js';
import { createActor, createScenery } from '../src/view/scenery.js';

const q = new URLSearchParams(location.search), W = +q.get('w') || 640, H = +q.get('h') || 400, cols = +q.get('cols') || 2;
const shots = (q.get('s') || 'bridge,bridge@2.5').split(','), rows = Math.ceil(shots.length / cols);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W * cols, H * rows); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.setScissorTest(true);
const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const say = [];

shots.forEach((spec, n) => {
  const [, id, variant, time, bare, focus] = spec.match(/^(\w+)(?::(\d))?(?:@([\d.]+))?(!)?(?:=(\w+))?$/), p = (+(q.get('p') ?? n)) % 4;
  const order = orderById(id), site = makeSite(order, 1, variant ? +variant : 0), scene = new THREE.Scene();
  scene.background = new THREE.Color(C.wall); scene.environment = env; scene.environmentIntensity = 0.45;
  const floorY = Math.min(...site.solids.flat().map((v) => v[1]));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshStandardMaterial({ color: C.floorA, roughness: 0.4 })); floor.rotation.x = -Math.PI / 2; floor.position.y = floorY; floor.receiveShadow = true; scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshStandardMaterial({ color: C.wall, roughness: 0.5 })); wall.position.set(0, 10, -14); scene.add(wall);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.9); sun.position.set(-5, 11, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -5, near: 1, far: 40 }); scene.add(sun, new THREE.HemisphereLight(0xdff7ff, 0x6aa39c, 0.45));

  const view = createScenery(order, site, p); scene.add(view.object);
  let groups = [];
  if (!bare) {
    const want = `${id}:${variant || 0}:`, keys = Object.keys(RECIPES).filter((k) => k.startsWith(want)), k = keys.find((x) => x.endsWith(q.get('recipe') || '~')) || keys.find((x) => x.endsWith('cube')) || keys[0];
    if (k) groups = buildRecipe(new Bench(site), RECIPES[k][0]) || [];
  }
  let lane = null, T = 1.3 + n * 0.37;
  if (time !== undefined) {
    lane = new Lane(order, site); lane.release(groups); order.start(lane); groups = lane.groups;
    const made = new Map(), sync = (dt) => { for (const a of lane.actors) { if (!made.has(a)) { const v = createActor(a, order, p); made.set(a, v); scene.add(v.object); } made.get(a).update(a, dt, lane); } for (const [a, v] of made) if (!lane.actors.includes(a)) { scene.remove(v.object); made.delete(a); } };
    for (let i = 0, N = Math.round(time / STEP); i < N; i++) { lane.step(); if (i % 4 === 0) { T += STEP * 4; sync(STEP * 4); view.update(STEP * 4, T, lane); } }
    sync(0); say.push(`${spec}: ${JSON.stringify(lane.result)}`);
  } else for (let i = 0; i < 40; i++) view.update(1 / 30, T += 1 / 30, null);
  view.update(0, T, lane);
  const mat = new THREE.MeshStandardMaterial({ color: PLAYER[p].hex, roughness: 0.3 });
  for (const g of groups) { const o = new THREE.Group(); o.position.set(g.x, g.y, 0); o.rotation.z = g.a; for (const pc of g.pieces) for (const poly of pc.polys) { const e = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map((v) => new THREE.Vector2(...v))), { depth: 0.96, bevelEnabled: false }); e.translate(0, 0, -0.48); const m = new THREE.Mesh(e, mat); m.castShadow = m.receiveShadow = true; o.add(m); } scene.add(o); }

  const c = order.cam, cam = new THREE.PerspectiveCamera(28, W / H, 0.1, 100), yaw = +(q.get('yaw') ?? 0.12), t = Math.tan(cam.fov * Math.PI / 360);
  let tx = 0, ty = c.y, w = c.w, h = c.h;
  if (focus) { let o = null; scene.updateMatrixWorld(true); scene.traverseVisible((x) => { if (x.name === `actor-${focus}`) o ??= x; }); const b = new THREE.Box3().setFromObject(o), m = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); tx = m.x; ty = m.y; w = s.x * 1.3; h = s.y * 1.3; }
  const D = Math.max(h / 2 / t, w / 2 / t / (W / H)) + 1.2;
  cam.position.set(tx + Math.sin(yaw) * D, ty + D * 0.2, Math.cos(yaw) * D); cam.lookAt(tx, ty, 0);
  const x = (n % cols) * W, y = (rows - 1 - Math.floor(n / cols)) * H;
  renderer.setViewport(x, y, W, H); renderer.setScissor(x, y, W, H); renderer.info.autoReset = true; renderer.render(scene, cam);
  let own = 0; view.object.traverseVisible((o) => { if (o.isMesh) own++; }); say.push(`${spec}: ${own} scenery meshes, ${renderer.info.render.calls} calls, ${renderer.info.render.triangles} tris`);
});
window.report = say; document.title = 'ready';
