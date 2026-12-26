// Test page for factory.js and effects.js. ?shot=hero|break|fx|faces, &t=seconds to step before the still, &live to animate,
// &face=happy and &rumble for the machine, &wreck to break every press.
import '@fontsource/lilita-one';
import * as THREE from 'three';
import * as F from '../src/view/factory.js';
import { createEffects } from '../src/view/effects.js';
import { PLAYER, C } from '../src/view/palette.js';

const q = new URLSearchParams(location.search), shot = q.get('shot') ?? 'hero';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);
F.setupRenderer(renderer);
const scene = new THREE.Scene();
F.setupLights(scene);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 120), things = [];
const put = (o, x = 0, y = 0, z = 0, ry = 0) => { o.object.position.set(x, y, z); o.object.rotation.y = ry; scene.add(o.object); things.push(o); return o; };
const fx = createEffects(scene), later = [];
things.push(fx);
put(F.createRoom());

if (shot === 'hero' || shot === 'faces') {
  camera.position.set(0, 8.2, 21); camera.lookAt(0, 3.9, -3);
  put(F.createTitleSign(), 0, 9.35, -8.9);
  const m = put(F.createMachine(), 0, 0, -4);
  if (q.get('face')) m.setFace(q.get('face'));
  if (q.has('rumble')) m.rumble(9);
  [[-6.1, -0.6, 0.18], [-2.3, 0.6, 0.06], [2.3, 0.6, -0.06], [6.1, -0.6, -0.18]].forEach(([x, z, r], i) => put(F.createBench(PLAYER[i].hex, 3.2, 1.6), x, 1.2, z, r));
  put(F.createConveyor(26), 0, 0, 4.4);
  if (shot === 'faces') { camera.position.set(0, 4.5, 6); camera.lookAt(0, 3, -4); }
} else if (shot === 'break') {
  camera.position.set(0, 5.4, 15); camera.lookAt(0, 2.9, -3);
  const plinth = put(F.createPlinth(15), 0, 0, -4.6);
  const row = [['cube', 0xe8402f], ['ball', C.pink], ['drum', C.purple], ['wedge', 0x1f63e6], ['cone', 0x22a659], ['ring', C.stripe]]
    .map(([k, hex], i) => put(F.createPress(k, hex), -6.1 + i * 2.44, plinth.top, -4.6));
  row[5].setState('broken');
  later.push([0.05, () => { row[0].breakNow(); fx.confetti(-3.4, 3, 0, 120); fx.sparks(-6, 3.6, -3.7); }], [0.1, () => row[2].stamp()]);
  if (q.has('wreck')) later.push([0.2, () => row.forEach((p) => { p.setState('ready'); p.breakNow(); })]);
  put(F.createPodium(PLAYER[2].hex, 0.8), -3.1, 0, 0.6);
} else {
  camera.position.set(0, 4, 13); camera.lookAt(0, 2.6, 0);
  later.push([0, () => fx.smoke(-4.5, 1.5, 0, 20)], [0.2, () => { fx.confetti(-1.8, 1, 0, 80); fx.splash(1.4, 0.4, 0); fx.burst(4.2, 3, 0, 0x1f63e6, 18); fx.sparks(4.2, 1, 0, 20); }]);
}

let t = 0;
function step(dt) {
  while (later[0] && t >= later[0][0]) later.shift()[1]();
  for (const o of things) o.update(dt, t);
  t += dt;
}
await document.fonts.load('40px "Lilita One"');
await new Promise((r) => setTimeout(r, 50));
for (let k = Math.round((+q.get('t') || 0.5) * 60); k > 0; k--) step(1 / 60);
renderer.render(scene, camera);
window.stats = { ...renderer.info.render, tris: things.map((o) => { let n = 0; o.object.traverse((m) => { if (m.geometry) n += m.geometry.index?.count / 3 * (m.count ?? 1) || m.geometry.attributes.position.count / 3 * (m.count ?? 1); }); return n; }).join(' ') };
document.title = 'ready';
if (q.has('live')) { let last = performance.now(); renderer.setAnimationLoop((now) => { step(Math.min(0.05, (now - last) / 1000)); last = now; renderer.render(scene, camera); }); }
