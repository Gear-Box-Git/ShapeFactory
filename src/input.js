// Keyboards and gamepads, turned into the same few actions everyone has.
export const DEVICES = {
  mouse: { name: 'Mouse or touch' },
  keysA: { name: 'Keyboard left', move: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], act: { KeyF: 'main', KeyG: 'turn', KeyR: 'tool', KeyT: 'mould', KeyQ: 'undo', KeyE: 'lever' },
    help: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move <kbd>F</kbd> grab, use<br><kbd>T</kbd> mould <kbd>R</kbd> tool <kbd>G</kbd> turn<br><kbd>Q</kbd> undo, hold <kbd>E</kbd> lever' },
  keysB: { name: 'Keyboard right', move: ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'], act: { KeyK: 'main', KeyL: 'turn', KeyO: 'tool', KeyP: 'mould', KeyI: 'undo', KeyU: 'lever' },
    help: 'Arrows move <kbd>K</kbd> grab, use<br><kbd>P</kbd> mould <kbd>O</kbd> tool <kbd>L</kbd> turn<br><kbd>I</kbd> undo, hold <kbd>U</kbd> lever' },
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`pad${i}`, { name: `Gamepad ${i + 1}`, pad: i, help: 'Stick moves <kbd>A</kbd> grab, use<br><kbd>Y</kbd> mould <kbd>X</kbd> tool <kbd>B</kbd> turn<br><kbd>LB</kbd> undo, hold <kbd>RT</kbd> lever' }])),
};
const MOUSE_HELP = 'Click or drag. Wheel or right-click turns';
DEVICES.mouse.help = MOUSE_HELP;
const PAD_ACT = { 0: 'main', 1: 'turn', 2: 'tool', 3: 'mould', 4: 'undo', 5: 'turn', 7: 'lever', 9: 'pause' };

/** Extra shortcuts when the mouse player has the keyboard to themselves. */
export const SOLO_KEYS = {
  Digit1: ['mould', 'cube'], Digit2: ['mould', 'ball'], Digit3: ['mould', 'drum'], Digit4: ['mould', 'wedge'], Digit5: ['mould', 'cone'], Digit6: ['mould', 'ring'],
  KeyA: ['tool', 'hand'], KeyS: ['tool', 'stretch'], KeyD: ['tool', 'squash'], KeyF: ['tool', 'cut'], KeyG: ['tool', 'weld'],
  KeyR: ['turn'], KeyE: ['turn'], KeyQ: ['turn', -1], KeyZ: ['undo'], KeyX: ['bin'], Delete: ['bin'], Backspace: ['bin'],
};

/** Gamepads can be blocked in embedded pages, and then asking for them throws. */
const gamepads = () => { try { return navigator.getGamepads?.() || []; } catch { return []; } };

export class Input {
  constructor() {
    this.keys = new Set(); this.pads = {}; this.handlers = [];
    addEventListener('keydown', (e) => {
      if (/^(Arrow|Space|Tab|Backspace)/.test(e.code) && !/INPUT|BUTTON/.test(e.target.tagName)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code); this.fire('key', e.code, true);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.fire('key', e.code, false); });
    addEventListener('blur', () => { for (const k of this.keys) this.fire('key', k, false); this.keys.clear(); });
  }
  on(fn) { this.handlers.push(fn); }
  fire(...a) {
    for (const h of this.handlers) h(...a);
    if (a[0] !== 'key') return;
    for (const id of ['keysA', 'keysB']) { const act = DEVICES[id].act[a[1]]; if (act) for (const h of this.handlers) h('act', id, act, a[2]); }
  }
  connected(i) { return !!gamepads()[i]; }
  poll() {
    for (const p of gamepads()) {
      if (!p) continue;
      const was = this.pads[p.index] || [];
      const now = p.buttons.map((b) => b.pressed);
      now.forEach((v, i) => { if (v !== !!was[i] && PAD_ACT[i]) for (const h of this.handlers) h('act', `pad${p.index}`, PAD_ACT[i], v); });
      this.pads[p.index] = now;
    }
  }
  /** Direction held on a device, as [x right, y down]. */
  dir(device) {
    const d = DEVICES[device];
    if (d.move) { const k = (c) => (this.keys.has(c) ? 1 : 0); let x = k(d.move[3]) - k(d.move[1]), y = k(d.move[2]) - k(d.move[0]); if (x && y) { x *= 0.71; y *= 0.71; } return [x, y]; }
    if (d.pad !== undefined) {
      const p = gamepads()[d.pad]; if (!p) return [0, 0];
      const b = (i) => (p.buttons[i]?.pressed ? 1 : 0), z = (v) => (Math.abs(v) < 0.18 ? 0 : v * Math.abs(v));
      return [z(p.axes[0] || 0) + b(15) - b(14), z(p.axes[1] || 0) + b(13) - b(12)];
    }
    return [0, 0];
  }
}
