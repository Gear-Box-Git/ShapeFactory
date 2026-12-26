import '@fontsource/lilita-one/latin.css';
import '@fontsource/rubik/latin-400.css';
import '@fontsource/rubik/latin-500.css';
import '@fontsource/rubik/latin-600.css';
import '@fontsource/rubik/latin-700.css';
import './ui/style.css';
import { createAudio } from './audio.js';
import { Game } from './game.js';
import { Input } from './input.js';
import { Stage } from './view/stage.js';

const root = document.getElementById('ui');
try {
  const stage = new Stage(document.getElementById('stage'));
  const game = new Game(stage, createAudio(), new Input(), root);
  window.shapeFactory = game; // handy for playtest scripts
  addEventListener('resize', () => game.resize());
  let last = performance.now();
  const frame = (now) => {
    if (!game.manual) {
      const dt = Math.min(0.05, (now - last) / 1000);
      stage.watchSpeed((now - last) / 1000);
      game.update(dt);
    }
    last = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (e) {
  console.error(e);
  root.innerHTML = '<div class="screen mid"><div class="sheet"><h2>The machines will not start</h2><p>The Shape Factory needs WebGL. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration switched on.</p></div></div>';
}
