// One person's controls, drawn over their part of the screen.
import { MOULDS, MOULD_IDS } from '../core/shapes.js';
import { PLAYER } from '../view/palette.js';
import { ICON, MOULD_ICON, TOOL_ICON } from './icons.js';

const TOOL_NAME = { hand: 'Move', stretch: 'Stretch', squash: 'Squash', cut: 'Cut', weld: 'Weld' };
const HINT = {
  hand: 'Pick a mould, then place it. Pieces snap together.',
  stretch: 'Drag from a shape to pull it longer.',
  squash: 'Click a shape to press it flatter.',
  cut: 'Click to slice, or drag a line at any angle.',
  weld: 'Click where two shapes touch. It takes two seconds.',
  held: 'Click to place. Turn it with the wheel, right-click or the turn button.',
  heldKeys: 'Place it, or turn it first.',
  welding: 'Welding…',
};
export class Panel {
  constructor(root, seat, broken, { live, soloKeys }) {
    this.seat = seat; this.soloKeys = soloKeys;
    const c = PLAYER[seat.player], k = (t) => (soloKeys ? `<span class="key">${t}</span>` : '');
    const el = this.el = document.createElement('div');
    el.className = 'panel'; el.style.setProperty('--pc', c.css); el.style.setProperty('--pi', c.ink);
    el.innerHTML = `<div class="who">${c.name}</div>
      <div class="tray">${MOULD_IDS.map((m, i) => `<button class="mould ${broken.includes(m) ? 'off' : ''}" data-act="mould" data-v="${m}" aria-label="${MOULDS[m].name} mould" title="${MOULDS[m].name}"><span class="ic">${MOULD_ICON[m]}</span>${k(i + 1)}</button>`).join('')}</div>
      <div class="tools">${Object.keys(TOOL_NAME).map((t, i) => `<button class="tool" data-act="tool" data-v="${t}"><span class="ic">${TOOL_ICON[t]}</span>${TOOL_NAME[t]}${k('ASDFG'[i])}</button>`).join('')}
        <button class="mini" data-act="turn" aria-label="Turn" title="Turn">${ICON.turn}</button><button class="mini" data-act="${live ? 'bin' : 'undo'}" aria-label="${live ? 'Bin' : 'Undo'}">${live ? ICON.bin : ICON.undo}</button>${live ? '' : `<button class="mini" data-act="bin" aria-label="Bin">${ICON.bin}</button>`}</div>
      ${live ? '' : '<button class="lever" data-act="lever"><b>Pull lever<br>to lock in</b></button>'}
      <div class="weight"><i>${ICON.weight}</i><span></span><em></em></div><div class="say"></div>
      <div class="cursor">${ICON.cursor}<span class="t"></span></div>`;
    root.append(el);
    this.q = (s) => el.querySelector(s);
    this.cursor = this.q('.cursor'); this.badge = this.q('.cursor .t'); this.say = this.q('.say'); this.weigh = this.q('.weight span'); this.gauge = this.q('.weight em'); this.lever = this.q('.lever');
    this.tools = [...el.querySelectorAll('.tool')];
    this.px = 0; this.py = 0; this.last = {};
  }
  layout(rect, solo) {
    this.rect = rect;
    const b = Math.max(34, Math.min(rect.h / 11.5, rect.w / 17, 74)), gap = Math.max(6, b * 0.28);
    const narrow = rect.w < b * 17;
    // the mould column folds in two when the panel is short
    const card = document.querySelector('#order')?.getBoundingClientRect();
    const top = solo ? Math.max(rect.h * 0.2, 74, (card?.bottom || 0) + 8) : 12, two = top + b * 6.9 + b * 1.9 > rect.h;
    Object.assign(this.el.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
    this.el.style.setProperty('--b', b + 'px'); this.el.style.setProperty('--gap', gap + 'px'); this.el.style.setProperty('--trayTop', top + 'px');
    this.el.classList.toggle('narrow', narrow); this.el.classList.toggle('short', rect.h < 330);
    this.q('.tray').classList.toggle('two', two);
    this.inset = { l: gap * 1.5 + b * (two ? 2.1 : 1), r: gap, t: solo ? Math.max(rect.h * 0.13, 52) : b * 0.75, b: b * 1.62 + gap };
    if (!this.placed) { this.placed = true; this.px = rect.x + rect.w / 2; this.py = rect.y + rect.h / 2; }
  }
  set(k, v, fn) { if (this.last[k] !== v) { this.last[k] = v; fn(v); } }
  update(quiet) {
    const { hands: h, bench, device } = this.seat, r = this.rect;
    this.cursor.style.transform = `translate(${this.px - r.x}px,${this.py - r.y}px)`;
    this.set('cur', !quiet && !h.locked, (v) => { this.cursor.style.display = v ? '' : 'none'; });
    this.set('tool', h.tool, (t) => { this.tools.forEach((b) => b.classList.toggle('on', b.dataset.v === t)); this.badge.innerHTML = TOOL_ICON[t]; this.badge.style.display = t === 'hand' ? 'none' : ''; });
    this.set('mass', bench.mass.toFixed(1), (m) => { this.weigh.textContent = `${m} kg`; });
    const key = h.welding ? 'welding' : bench.held ? (device === 'mouse' ? 'held' : 'heldKeys') : h.tool;
    this.set('say', this.note || (this.warn && performance.now() < this.warnTill ? this.warn : '') || (h.active ? HINT[key] : ''), (t) => { this.say.textContent = t; this.say.style.display = t ? '' : 'none'; });
    this.set('locked', h.locked, (v) => this.el.classList.toggle('locked', v));
    this.lever?.style.setProperty('--hold', this.seat.hold || 0);
  }
  /** A short remark in the hint bar, such as why a tool refused. */
  hint(text) { this.warn = text; this.warnTill = performance.now() + 2600; this.say.classList.toggle('warn', !!text); if (text) setTimeout(() => this.say.classList.remove('warn'), 2600); }
  meter(text) { this.set('meter', text, (t) => { this.gauge.textContent = t; }); }
  stamp(html) { this.q('.stampmsg')?.remove(); if (html) { const d = document.createElement('div'); d.className = 'stampmsg'; d.innerHTML = html; this.el.append(d); } this.note = html ? ' ' : ''; }
  remove() { this.el.remove(); }
}
