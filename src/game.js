// The match director: moves from menu to final results and keeps core, stage and UI in step.
import { Bench } from './core/bench.js';
import { Cpu, SKILL } from './core/cpu.js';
import { Hands } from './core/hands.js';
import { Lane } from './core/lane.js';
import { BUILD_TIME, LIVE_TIME, LOOK_TIME, ROUNDS, mouldToBreak, pickOrders, scoreOrder, standings } from './core/match.js';
import { ORDERS, makeSite } from './core/orders.js';
import { MOULDS, MOULD_IDS, cloneGroup, worldPolys } from './core/shapes.js';
import { rng } from './core/geom.js';
import { PLAYER } from './view/palette.js';
import { workerPortrait } from './view/workers.js';
import { DEVICES, SOLO_KEYS } from './input.js';
import { Panel } from './ui/panel.js';
import { ICON, MOULD_ICON } from './ui/icons.js';
import { Tutorial } from './tutorial.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('sf.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('sf.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
const ORD = ['', '1st', '2nd', '3rd', '4th'];
const vars = (p) => `--pc:${PLAYER[p].css};--pi:${PLAYER[p].ink}`;

export class Game {
  allOrders = ORDERS; // so playtest scripts can pick one
  constructor(stage, audio, input, root) {
    Object.assign(this, { stage, audio, input, root });
    this.seats = []; this.players = []; this.scores = []; this.broken = []; this.t = 0; this.paused = false;
    this.roster = store.get('roster', [{ kind: 'mouse' }, { kind: 'normal' }, { kind: 'normal' }, { kind: 'normal' }]);
    if (!Array.isArray(this.roster) || this.roster.length !== 4 || this.roster.some((r) => !DEVICES[r.kind] && !SKILL[r.kind] && r.kind !== 'off')) this.roster = [{ kind: 'mouse' }, { kind: 'normal' }, { kind: 'normal' }, { kind: 'normal' }];
    audio.setMuted(store.get('muted', false));
    input.on((...a) => this.onInput(...a));
    addEventListener('pointermove', (e) => this.pointer(e));
    addEventListener('pointerdown', (e) => { audio.unlock(); this.pointerDown(e); });
    addEventListener('pointerup', (e) => { const s = this.mouseSeat(); if (!s) return; if (s.hands.drag?.tray && document.elementFromPoint(e.clientX, e.clientY)?.closest('.tray')) s.hands.drag = null; s.hands.up(); });
    addEventListener('pointercancel', () => this.mouseSeat()?.hands.up());
    addEventListener('keydown', () => audio.unlock());
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { const s = this.mouseSeat(); if (s && Math.abs(e.deltaY) > 1 && performance.now() - (this.wheelAt || 0) > 110) { this.wheelAt = performance.now(); s.hands.turn(e.deltaY > 0 ? -1 : 1); } }, { passive: true });
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) { audio.play('ui'); b.blur(); this[b.dataset.go](b.dataset.v, b); } });
    this.menu();
  }

  // ==== menus ================================================================
  wipe() { this.root.innerHTML = '<div id="turnphone">Turn your phone sideways to start your shift</div>'; this.root.className = ''; this.paused = false; this.seats = []; this.monitors = []; this.verdicts = []; this.el = {}; }
  menu() {
    this.wipe(); this.paused = false; this.state = 'menu'; this.tutorial = null;
    for (const l of ['weldloop', 'wind', 'rain', 'motor']) this.audio.loop(l, false);
    this.audio.music('menu'); this.stage.showMenu();
    this.root.append(h(`<div class="screen"><div>
      <button class="btn" data-go="setup">Start a match</button><button class="btn yel" data-go="learn">Learn the job</button><button class="btn alt sm" data-go="rules">How it works</button><button class="btn alt sm" data-go="mute" id="mutebtn">${this.audio.muted ? 'Sound off' : 'Sound on'}</button></div></div>`));
  }
  mute() { this.audio.setMuted(!this.audio.muted); store.set('muted', this.audio.muted); const b = this.root.querySelector('#mutebtn'); if (b) b.textContent = this.audio.muted ? 'Sound off' : 'Sound on'; const s = this.root.querySelector('#snd'); if (s) s.innerHTML = this.audio.muted ? ICON.mute : ICON.sound; }
  closeSheet() { [...this.root.querySelectorAll('.screen.mid')].at(-1)?.remove(); }
  rules() {
    this.root.append(h(`<div class="screen mid"><div class="sheet"><h2>How it works</h2>
      <p>Everyone gets the same order and the same moulds. Build something that solves it in ${BUILD_TIME} seconds, then pull your lever. When everyone is locked in, all the shapes are tested at once.</p>
      <table><tr><th>Shapes that pass</th><td>4, 3, 2 or 1 points, in the order the levers were pulled</td></tr><tr><th>Lightest shape that passes</th><td>1 extra point</td></tr><tr><th>Shapes that fail</th><td>Nothing, so speed is a gamble</td></tr><tr><th>The winner's favourite mould</th><td>Breaks for the rest of the match</td></tr><tr><th>The fifth order</th><td>Live, no levers, double points</td></tr></table>
      <table>${['mouse', 'keysA', 'keysB', 'pad0'].map((d) => `<tr><th>${d === 'pad0' ? 'Gamepad' : DEVICES[d].name}</th><td>${DEVICES[d].help.replace(/<br>/g, ' ')}</td></tr>`).join('')}<tr><th>Mouse, playing alone</th><td><kbd>1</kbd> to <kbd>6</kbd> moulds, <kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><kbd>F</kbd><kbd>G</kbd> tools, <kbd>R</kbd> turn, <kbd>Z</kbd> undo, <kbd>X</kbd> bin</td></tr></table>
      <button class="btn" data-go="closeSheet">Got it</button></div></div>`));
  }
  kinds(i) {
    const taken = this.roster.filter((_, j) => j !== i).map((r) => r.kind);
    const human = Object.keys(DEVICES).filter((d) => !taken.includes(d) && (DEVICES[d].pad === undefined || this.input.connected(DEVICES[d].pad)));
    return [...human, 'easy', 'normal', 'hard', 'off'];
  }
  setup() {
    // a gamepad that has gone away hands its seat to a computer
    this.roster = this.roster.map((x) => (DEVICES[x.kind]?.pad !== undefined && !this.input.connected(DEVICES[x.kind].pad) ? { kind: 'normal' } : x));
    this.root.querySelector('.screen')?.remove();
    this.state = 'setup';
    const s = h(`<div class="screen mid"><div class="sheet"><h2>Who is on shift?</h2><div class="seats"></div><p class="small">Players on a keyboard or gamepad: press your grab button (<kbd>F</kbd>, <kbd>K</kbd> or <kbd>A</kbd>) to join, and again to clock in.</p><button class="btn" data-go="start">Clock in</button><button class="btn alt sm" data-go="menu">Back</button></div></div>`);
    this.root.append(s); this.drawSeats();
  }
  drawSeats() {
    const box = this.root.querySelector('.seats'); if (!box) return;
    box.innerHTML = this.roster.map((r, i) => {
      const off = r.kind === 'off', cpu = SKILL[r.kind];
      return `<div class="seat ${off ? 'off' : ''}" style="${vars(i)}"><div class="face">${workerPortrait(i, off ? 'sad' : cpu ? 'focus' : 'happy')}</div><div class="big" style="font-size:1.6em">${PLAYER[i].name}</div>
        <div class="pickrow"><button data-go="cycle" data-v="${i},-1" aria-label="Previous">‹</button><span>${off ? 'Empty' : cpu ? `Computer: ${cpu.name}` : DEVICES[r.kind].name}</span><button data-go="cycle" data-v="${i},1" aria-label="Next">›</button></div>
        <div class="keys">${off ? 'Nobody at this bench' : cpu ? { easy: 'Slow, and drops things', normal: 'Steady, with the odd mistake', hard: 'Fast and rarely wrong' }[r.kind] : DEVICES[r.kind].help}</div></div>`;
    }).join('');
  }
  cycle(v) {
    const [i, d] = v.split(',').map(Number), k = this.kinds(i);
    const cur = k.indexOf(this.roster[i].kind);
    let n = (cur + d + k.length) % k.length;
    if (k[n] === 'off' && this.roster.filter((r) => r.kind !== 'off').length <= 2) n = (n + d + k.length) % k.length;
    this.roster[i] = { kind: k[n] }; store.set('roster', this.roster); this.drawSeats();
  }
  learn() { this.wipe(); this.scores = [0]; this.broken = []; this.tutorial = new Tutorial(this, h); this.tutorial.begin(); }

  learnMore() { this.tutorial.more(); }

  // ==== a match ===============================================================
  start(seed) { // seed is only given by playtests
    this.seed = Number(seed) || (Math.random() * 1e9) | 0;
    this.rand = rng(this.seed);
    this.players = this.roster.map((r, i) => ({ i, kind: r.kind, human: !!DEVICES[r.kind], device: DEVICES[r.kind] ? r.kind : null })).filter((p) => p.kind !== 'off');
    this.scores = PLAYER.map(() => 0); this.broken = []; this.round = 0;
    this.orders = this.forceOrders || pickOrders(this.seed, !store.get('played', false));
    store.set('played', true);
    this.nextOrder();
  }
  again() { this.start(); }
  get moulds() { return MOULD_IDS.filter((m) => !this.broken.includes(m)); }

  nextOrder() {
    this.wipe();
    const order = this.order = this.orders[this.round], live = this.live = this.round === ROUNDS - 1;
    const siteSeed = Math.floor(this.rand() * 1e6) + 1;
    this.openBenches(this.players, order, siteSeed, live);
    this.hud(`Order ${this.round + 1} of ${ROUNDS}`, order.name, live ? (order.liveText || order.text) : order.text, live && order.liveTip || order.tip);
    this.state = 'look'; this.clock = LOOK_TIME; this.ready = new Set();
    this.audio.play('reveal'); this.audio.music(live ? 'final' : 'build', { intensity: 0 });
    const humans = this.seats.some((s) => s.human);
    this.el.reveal = h(`<div class="card ${live ? 'final' : ''}" id="reveal"><small>${live ? 'Final order. Live, no levers, double points' : `Order ${this.round + 1} of ${ROUNDS}`}</small><h2>${order.name}</h2><p>${live ? `${order.text}. ${order.liveText}.` : `${order.text}.`}</p><p class="tip">${live && order.liveTip || order.tip}</p>${humans ? '<button class="btn sm" data-go="readyUp">Ready</button>' : ''}</div>`);
    this.root.append(this.el.reveal); this.el.order.classList.add('hide');
  }
  /** Give every player a bench for this order, on the stage and on screen. */
  openBenches(players, order, siteSeed, live) {
    const entries = players.map((p) => ({ player: p.i, order, site: makeSite(order, siteSeed) }));
    this.stage.buildSet(entries);
    const humans = players.filter((p) => p.human);
    this.root.classList.toggle('split', humans.length > 1); this.root.classList.toggle('solo', humans.length <= 1);
    this.seats = players.map((p, k) => {
      const site = entries[k].site, seat = { ...p, player: p.i, site, view: this.stage.lanes[k], lockT: null, hold: 0 };
      if (live) seat.lane = new Lane(order, site, { live: true, seed: siteSeed });
      seat.bench = new Bench(site, { live: seat.lane });
      if (seat.lane) { seat.lane.onSplit = (g, parts) => { const i = seat.bench.groups.indexOf(g); if (i >= 0) seat.bench.groups.splice(i, 1, ...parts); }; order.start(seat.lane); }
      if (p.human) seat.hands = new Hands(seat.bench, this.moulds);
      else seat.cpu = new Cpu(seat.bench, order, this.moulds, p.kind, rng(this.rand() * 1e9));
      seat.bench.onEvent = (n, d) => this.benchEvent(seat, n, d);
      if (p.human) seat.panel = new Panel(this.root, seat, this.broken, { live, soloKeys: p.device === 'mouse' && humans.length === 1 });
      return seat;
    });
    this.monitors = this.seats.filter((s) => !s.human).map((s) => {
      const el = h(`<div class="monitor" style="${vars(s.player)}"><canvas></canvas><b>${PLAYER[s.player].name}</b></div>`);
      this.root.append(el); s.monitor = el; return s;
    });
    this.arrange();
  }
  arrange() {
    const W = innerWidth, H = innerHeight, hs = this.seats.filter((s) => s.human), cs = this.monitors || [];
    if (!this.seats.some((s) => s.panel || s.monitor)) return;
    const put = (s, x, y, w, ht) => Object.assign(s.monitor.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: ht + 'px' });
    if (hs.length <= 1) {
      hs[0]?.panel.layout({ x: 0, y: 0, w: W, h: H }, true);
      if (!hs.length) { const n = cs.length, cols = 2, rows = Math.ceil(n / 2), top = H * 0.16, w = W / cols - 14, ht = (H - top) / rows - 14; cs.forEach((s, i) => put(s, 8 + (i % 2) * (w + 10), top + ((i / 2) | 0) * (ht + 10), w, ht)); return; }
      const top = Math.max(H * 0.2, 84), ht = Math.min((H * 0.55 - (cs.length - 1) * 8) / Math.max(cs.length, 1), H * 0.18), w = Math.min(ht * 1.62, W * 0.19);
      cs.forEach((s, i) => put(s, W - w - 14, top + i * (ht + 9), w, ht));
      if (cs.length) hs[0].panel.inset.r = Math.max(hs[0].panel.inset.r, w * 0.95);
      return;
    }
    const top = Math.max(58, Math.min(H * 0.13, 120)), g = 6;
    if (hs.length === 2) {
      hs.forEach((s, i) => s.panel.layout({ x: g + i * (W / 2 - g / 2), y: top, w: W / 2 - g * 1.5, h: H - top - g }, false));
      const ht = top - 12, w = ht * 1.6; cs.forEach((s, i) => put(s, W / 2 + (i ? 1 : -1) * (Math.min(W, 1600) * 0.06) - (i ? 0 : w), 6, w, ht));
    } else {
      const w = W / 2 - g * 1.5, ht = (H - top) / 2 - g;
      [...hs, ...cs].forEach((s, i) => { const x = g + (i % 2) * (w + g), y = top + ((i / 2) | 0) * (ht + g); if (s.panel) s.panel.layout({ x, y, w, h: ht }, false); else put(s, x, y, w, ht); });
    }
  }
  hud(small, title, text, tip = '') {
    this.el.order = h(`<div class="card" id="order"><small>${small}</small><h2>${title}</h2><p>${text}</p>${tip ? `<p class="tip">${tip}</p>` : ''}</div>`);
    this.el.clock = h('<div id="clock" class="big hide"></div>');
    this.el.right = h(`<div id="right"><div style="display:flex;gap:8px;align-items:center"><div id="sys"><button class="round" data-go="mute" id="snd" aria-label="Sound">${this.audio.muted ? ICON.mute : ICON.sound}</button><button class="round" data-go="pause" aria-label="Pause">${ICON.pause}</button></div><div id="scores">${this.players.map((p) => `<div class="chip" data-p="${p.i}" style="background:${PLAYER[p.i].css};color:${PLAYER[p.i].ink}">${this.scores[p.i]}</div>`).join('')}</div></div>
      <div id="moulds">${MOULD_IDS.map((m) => `<i class="${this.broken.includes(m) ? 'off' : ''}">${MOULD_ICON[m]}</i>`).join('')}</div></div>`);
    this.root.append(this.el.order, this.el.clock, this.el.right);
    // in split screen the top strip is short, so the extras step aside
    if (this.root.classList.contains('split')) { this.el.right.querySelector('#moulds').remove(); this.el.order.querySelectorAll('p').forEach((p) => p.remove()); this.el.order.style.top = this.el.right.style.top = this.el.clock.style.top = '8px'; }
  }
  readyUp() { const hs = this.seats.filter((q) => q.human), m = hs.find((q) => q.device === 'mouse'); for (const s of m ? [m] : hs) this.setReady(s); }
  setReady(s) { if (this.state !== 'look' || !s.human || this.ready.has(s.player)) return; this.ready.add(s.player); s.panel.stamp('Ready'); this.audio.play('lock'); if (this.seats.every((q) => !q.human || this.ready.has(q.player))) this.clock = Math.min(this.clock, 0.4); }

  go() {
    this.el.reveal?.remove(); this.el.order.classList.remove('hide'); this.state = 'build'; this.clock = this.live ? LIVE_TIME : BUILD_TIME; this.elapsed = 0;
    this.el.clock.classList.remove('hide');
    this.audio.play('go'); this.flash('Build!');
    for (const s of this.seats) { s.panel?.stamp(''); (s.hands || s.cpu).active = true; s.panel?.hint(''); }
  }
  flash(text, secs = 0.9) { this.el.banner?.remove(); const b = this.el.banner = h(`<div id="banner"><div class="big">${text}</div></div>`); this.root.append(b); setTimeout(() => b.remove(), secs * 1000); }

  lock(seat) {
    if (this.live || seat.lockT !== null || this.state !== 'build') return;
    const c = seat.hands || seat.cpu;
    if (!c.lock()) return;
    seat.lockT = this.elapsed;
    this.audio.play('lever', { v: seat.human ? 1 : 0.45 });
    const w = this.stage.workers[seat.player]; w.setPose('lever'); w.setMood('happy');
    const left = Math.round(BUILD_TIME - seat.lockT), n = this.seats.filter((s) => s.lockT !== null).length;
    seat.panel?.stamp(`Locked in ${ORD[n]}<small>with ${left}s left</small>`);
    if (seat.monitor) { seat.monitor.classList.add('in'); seat.monitor.dataset.in = `Locked in, ${left}s left`; }
    if (this.tutorial) { this.tutorial.locked(); return; }
    if (this.seats.every((s) => s.lockT !== null)) this.clock = Math.min(this.clock, 1.1);
  }
  timeUp() {
    this.audio.loop('weldloop', false);
    for (const s of this.seats) { if (s.lockT === null) { (s.hands || s.cpu).lock(); s.lockT = BUILD_TIME; s.late = true; } }
    if (this.live) { this.judge(); return; }
    this.state = 'hush'; this.clock = 1.1; this.el.clock.classList.add('hide'); this.audio.play('timeup'); this.flash('Time!', 1.1);
  }

  // ==== testing ================================================================
  test() {
    const order = this.order, old = this.seats;
    this.wipe(); this.state = 'test'; this.clock = 1.4; this.testing = false; this.after = 0;
    this.seats = old.map((s) => ({ ...s, panel: null, monitor: null, hands: null, cpu: null }));
    this.stage.testSet(this.seats.map((s) => ({ player: s.player, order, site: s.site })));
    this.seats.forEach((s, k) => {
      s.view = this.stage.lanes[k]; s.mass = s.bench.mass; s.fav = s.bench.favourite;
      s.lane = new Lane(order, s.site); s.groups = s.bench.groups.map(cloneGroup);
    });
    this.hud(this.tutorial ? 'Your first order' : `Order ${this.round + 1} of ${ROUNDS}`, order.name, this.seats.length > 1 ? 'All tested at once' : 'Here it goes');
    this.el.order.classList.add('hide');
    this.el.clock.classList.remove('hide'); this.el.clock.textContent = 'Testing'; this.el.clock.style.fontSize = 'calc(var(--u)*2.4)';
    this.audio.music('test');
  }
  runTest(dt) {
    if (!this.testing) {
      if ((this.clock -= dt) > 0) return;
      this.testing = true;
      for (const s of this.seats) { s.lane.release(s.groups); this.order.start(s.lane); }
      this.audio.play(this.order.id === 'bridge' ? 'horn' : this.order.id === 'elephant' ? 'elephant' : 'go');
      this.audio.loop({ bridge: 'motor', wind: 'wind', rain: 'rain', afloat: 'rain' }[this.order.id] || 'motor', this.order.id === 'afloat' ? 0.3 : ['bridge', 'wind', 'rain'].includes(this.order.id));
    }
    for (const s of this.seats) {
      if (!s.settled || s.lane.t < s.settled + 2.5) s.lane.update(dt);
      this.laneEvents(s);
      const r = s.lane.result;
      if (r && !s.settled) {
        s.settled = s.lane.t;
        const w = this.stage.workers[s.player]; w.setMood(r.pass ? 'happy' : 'sad'); w.setPose(r.pass ? 'cheer' : 'slump');
        this.audio.play(r.pass ? 'pass' : 'fail', { v: 0.8 });
        this.verdict(s, r.pass ? 'Passed!' : r.why, r.pass ? r.why : 'no points', !r.pass);
        if (r.pass) this.burst(s, 40); else this.stage.shake = 0.5;
        if (s.lane.data.smack) this.smack(s);
      } else if (!r) this.stage.workers[s.player].setMood(s.lane.events.some((e) => e.type === 'snap') ? 'wow' : 'focus');
    }
    if (this.seats.every((s) => s.settled)) { this.after += dt; if (this.after > 1.6 && this.state === 'test') this.judge(); }
  }
  /** The wall hit it: throw the build forwards, for show. */
  smack(s) { for (const g of s.lane.groups.slice()) { const b = s.lane.bodies.get(g); if (b) { b.setLinearVelocity({ x: (Math.random() - 0.5) * 7, y: 4 + Math.random() * 3 }); b.setAngularVelocity((Math.random() - 0.5) * 12); } } this.audio.play('knock', { v: 1 }); }
  spot(s, x, y, z = 0) { const r = s.view.root.position; return [r.x + x, r.y + y, r.z + z]; }
  burst(s, n) { const [x, y, z] = this.spot(s, 0, s.site.tall || 3.2); this.stage.fx.confetti(x, y, z, n); }
  verdict(s, big, small, ko) {
    s.tag?.remove();
    s.tag = h(`<div class="verdict ${ko ? 'ko' : ''}" style="${vars(s.player)}">${big}<small>${small}</small></div>`);
    this.root.append(s.tag); this.verdicts.push(s);
  }
  laneEvents(s, near = true) {
    for (const e of s.lane.events) {
      if (e.type === 'knock') this.audio.play('knock', { v: Math.min(1, e.v / 7) * (near ? 1 : 0.3) });
      if (e.type === 'snap') { if (near) { this.audio.play('snap'); this.stage.shake = 0.6; } const [x, y, z] = this.spot(s, e.x, e.y, 0.6); if (near) { this.stage.fxLane = s.view; this.stage.fx.burst(x, y, z, PLAYER[s.player].hex, 12); } }
      if (e.type === 'horn' && near) this.audio.play('horn');
    }
    s.lane.events.length = 0;
    const ring = s.lane.data.bell?.ring || 0; if (ring > 0.3 && !(s.rang > 0.3) && near) this.audio.play('bell'); s.rang = ring;
  }

  judge() {
    if (this.tutorial) { this.tutorial.tested(this.seats[0].lane.result); return; }
    for (const l of ['wind', 'rain', 'motor', 'weldloop']) this.audio.loop(l, false);
    const res = this.results = scoreOrder(this.seats.map((s) => ({ player: s.player, pass: this.live ? s.passT !== undefined : s.lane.result.pass, time: this.live ? s.passT ?? 999 : s.lockT, mass: this.live ? s.passMass ?? 0 : s.mass })), this.live);
    this.state = 'verdict'; this.clock = 4.2; this.el.clock.textContent = this.live ? 'Shift over' : 'Results'; this.el.clock.classList.remove('hot', 'hide');
    res.forEach((r, k) => {
      const s = this.seats[k]; this.scores[r.player] += r.points;
      const left = this.live ? null : Math.max(0, Math.round(BUILD_TIME - s.lockT));
      const big = r.place ? `${ORD[r.place]} <em>+${r.points}</em>` : this.live ? 'Out of time' : s.lane.result.why;
      const small = r.place ? `${this.live ? `in ${r.time.toFixed(0)}s` : s.late ? 'at the bell' : `with ${left}s left`}${r.lightest ? `, lightest at ${r.mass.toFixed(1)} kg` : ''}` : 'no points';
      if (this.live) { s.panel?.stamp(`${big}<small>${small}</small>`); if (s.monitor) { s.monitor.classList.add('in'); s.monitor.dataset.in = r.place ? `${ORD[r.place]} +${r.points}` : 'Out of time'; } } else this.verdict(s, big, small, !r.place);
      const chip = this.root.querySelector(`.chip[data-p="${r.player}"]`);
      if (r.points && chip) setTimeout(() => { chip.textContent = this.scores[r.player]; chip.classList.add('up'); this.audio.play('point', { pitch: 1 + r.points * 0.09 }); setTimeout(() => chip.classList.remove('up'), 400); }, 400 + (r.place || 0) * 260);
    });
    if (res.some((r) => r.place === 1)) this.audio.play('cheer');
  }
  breakTime() {
    const favs = []; for (const s of this.seats) favs[s.player] = s.fav;
    const b = mouldToBreak(this.results, favs, this.broken);
    if (!b) { this.advance(); return; }
    const m = MOULDS[b.mould];
    this.wipe(); this.state = 'break'; this.clock = 5.4; this.breaking = 0.9;
    this.stage.breakSet(this.players.map((p) => p.i), b.by, b.mould, this.broken);
    this.broken = [...this.broken, b.mould];
    this.hud('', '', ''); this.el.order.remove(); this.el.clock.remove();
    this.el.head = h(`<div id="headline" class="hide">The ${m.name.toLowerCase()} mould is broken!</div>`);
    this.root.append(this.el.head, h(`<div id="caption">${b.by !== null ? `${PLAYER[b.by].name} won the order with ${m.plural}, so nobody can use them again` : `Nobody passed, so the machine jammed on ${m.plural}`}</div>`));
    this.audio.music('results');
  }
  advance() { this.round++; if (this.round >= ROUNDS) this.finale(); else this.nextOrder(); }
  finale() {
    this.wipe(); this.state = 'final';
    const none = this.scores.every((s) => !s), st = standings(this.scores).filter((e) => this.players.some((p) => p.i === e.player)).map((e, _, a) => ({ ...e, rank: 1 + a.filter((o) => o.score > e.score).length }));
    this.stage.finalSet(st); this.audio.music('results'); this.audio.play('win');
    const top = st.filter((e) => e.rank === 1).map((e) => PLAYER[e.player].name);
    this.stage.fx.confetti(0, 6, 1, 160);
    this.root.append(h(`<div id="headline" style="left:50%;translate:-50% 0;background:${PLAYER[st[0].player].css};color:${PLAYER[st[0].player].ink}">${none ? 'Nobody scored. The machines win!' : top.length > 1 ? `${top.length > 2 ? `${top.slice(0, -1).join(', ')} and ${top.at(-1)}` : top.join(' and ')} share the shift!` : `${top[0]} is worker of the day!`}</div>`),
      h(`<div class="screen"><div class="rank">${st.map((e) => `<div class="chip" style="background:${PLAYER[e.player].css};color:${PLAYER[e.player].ink}">${e.score}<small>${ORD[e.rank]} ${PLAYER[e.player].name}</small></div>`).join('')}</div><div><button class="btn" data-go="again">Play again</button><button class="btn alt sm" data-go="setup2">Change players</button><button class="btn alt sm" data-go="menu">Menu</button></div></div>`));
  }
  setup2() { this.menu(); this.setup(); }

  // ==== pausing ================================================================
  pause() {
    if (this.paused || ['menu', 'setup', 'final'].includes(this.state)) return;
    this.paused = true; for (const s of this.seats) { s.hands?.up(); s.holding = false; s.hold = 0; } for (const l of ['weldloop', 'wind', 'rain', 'motor']) this.audio.loop(l, false);
    this.root.append(h(`<div class="screen mid" id="pausebox"><div class="sheet"><h2>Tea break</h2><p>The clock is stopped.</p><button class="btn" data-go="resume">Back to work</button><button class="btn alt sm" data-go="rules">How it works</button><button class="btn alt sm" data-go="menu">Quit to menu</button></div></div>`));
  }
  resume() { this.root.querySelectorAll('.screen.mid').forEach((e) => e.remove()); this.paused = false; }

  // ==== controls ================================================================
  mouseSeat() { return this.paused ? null : this.seats.find((s) => s.device === 'mouse' && s.hands); }
  world(s) { return this.stage.unproject(s.view, s.panel.rect, s.panel.px, s.panel.py); }
  pointer(e) {
    const s = this.mouseSeat(); if (!s) return;
    s.panel.px = e.clientX; s.panel.py = e.clientY; this.touch = e.pointerType === 'touch';
    if (s.hands.active) s.hands.move(...this.world(s));
    const r = s.panel.rect;
    this.outside = e.clientX < r.x || e.clientY < r.y || e.clientX > r.x + r.w || e.clientY > r.y + r.h;
    this.overUi = this.outside || !!e.target.closest?.('button,.sheet');
  }
  pointerDown(e) {
    if (!this.paused && ['verdict', 'break'].includes(this.state) && !e.target.closest('button') && this.clock < (this.state === 'break' ? 3 : 2.6)) this.clock = 0;
    const s = this.mouseSeat(); if (!s || e.target.closest('[data-go],.sheet')) return;
    this.pointer(e);
    if (e.button === 2) { s.hands.turn(); return; }
    if (e.button) return;
    const b = e.target.closest('[data-act]');
    if (b) { if (s.panel.el.contains(b)) this.press(s, b.dataset.act, b.dataset.v); return; }
    if (!this.outside) s.hands.down();
  }
  press(s, act, v) {
    const hd = s.hands;
    if (act === 'mould') { hd.stamp(v); if (s.device === 'mouse' && hd.bench.held) hd.drag = { x: hd.x, y: hd.y, moved: false, carry: true, tray: true }; }
    if (act === 'tool') hd.setTool(v);
    if (act === 'turn') hd.turn(Number(v) || 1);
    if (act === 'undo') hd.undo();
    if (act === 'bin') hd.bin();
    if (act === 'lever') this.lock(s);
  }
  onInput(type, a, b, c) {
    if (type === 'key') {
      if (!b) return;
      if (a === 'Escape') { if (this.paused) this.resume(); else this.pause(); return; }
      const s = this.mouseSeat();
      if (s?.panel.soloKeys) {
        if (a === 'Space' || a === 'Enter') { if (this.state === 'look') this.setReady(s); return; }
        const k = SOLO_KEYS[a]; if (k && this.state === 'build') this.press(s, k[0], k[1]);
      }
      if ((a === 'Space' || a === 'Enter') && !this.paused && ['verdict', 'break'].includes(this.state) && this.clock < 3) this.clock = 0;
      return;
    }
    // type === 'act': a device, b action, c pressed
    if (b === 'pause' && c) { if (this.paused) this.resume(); else this.pause(); return; }
    if (this.state === 'setup' && c && b === 'main') { if (!this.roster.some((r) => r.kind === a)) { const i = this.roster.findIndex((r) => !DEVICES[r.kind]); if (i >= 0) { this.roster[i] = { kind: a }; this.audio.play('pass', { v: 0.6 }); this.drawSeats(); } } else this.start(); return; }
    if (this.state === 'final' && c && b === 'main') { this.again(); return; }
    const s = this.paused ? null : this.seats.find((q) => q.device === a && q.hands);
    if (!s) return;
    if (this.state === 'look') { if (c && b === 'main') this.setReady(s); return; }
    if (b === 'lever') { s.holding = c; return; }
    if (b === 'main') {
      if (!c) { s.hands.up(); return; }
      const el = document.elementsFromPoint(s.panel.px, s.panel.py).find((e) => e.closest?.('[data-act]') && s.panel.el.contains(e))?.closest('[data-act]');
      if (el) this.press(s, el.dataset.act, el.dataset.v); else s.hands.down();
      return;
    }
    if (!c) return;
    if (b === 'turn') s.hands.turn(); if (b === 'tool') s.hands.nextTool(); if (b === 'mould') s.hands.nextMould(); if (b === 'undo') s.hands.undo();
  }
  steer(dt) {
    for (const s of this.seats) {
      if (!s.hands || s.device === 'mouse') continue;
      const [x, y] = this.input.dir(s.device), r = s.panel.rect, on = x || y;
      s.speed = on ? Math.min(1, (s.speed || 0.35) + dt * 2.6) : 0;
      const v = r.w * 0.62 * s.speed * dt;
      s.panel.px = Math.max(r.x + 6, Math.min(r.x + r.w - 10, s.panel.px + x * v)); s.panel.py = Math.max(r.y + 6, Math.min(r.y + r.h - 10, s.panel.py + y * v));
      if (s.hands.active) s.hands.move(...this.world(s));
      if (s.holding && !this.live && this.state === 'build') { s.hold += dt / 0.55; if (s.hold >= 1) { s.hold = 0; s.holding = false; this.lock(s); } } else s.hold = 0;
    }
  }
  benchEvent(s, name, d) {
    const v = s.human ? 1 : 0.16, A = this.audio;
    if (s.human) { if (name === 'nope' && d?.why) s.panel?.hint(d.why); if (name === 'full') s.panel?.hint('The bench is full: 26 pieces'); if (name === 'place' && d.hangs) s.panel?.hint('Nothing is holding that up. Weld it, or it will fall'); }
    if (name === 'stretching') { if (s.human && d.s > (s.lastS || 1) + 0.12) A.play('stretch', { pitch: 0.8 + d.s * 0.16 }); if (Math.abs(d.s - (s.lastS || 1)) > 0.12) s.lastS = d.s; } else if (name === 'weldoff') { if (s.human) A.loop('weldloop', false); } else { if (name === 'stretched') s.lastS = 1; A.play({ tool: 'ui' }[name] || name, { v, pan: 0 }); }
    if (name === 'weld' && s.human) A.loop('weldloop', true);
    this.tutorial?.event(name, d, s);
  }

  /** For the hole order: how much of the outline is filled so far, worked out a few times a second. */
  fillOf(s) {
    if (this.t - (s.fillAt ?? -1) < 0.2) return s.fillText; s.fillAt = this.t;
    const m = this.order.measure(s.bench.all().flatMap((g) => worldPolys(g)), s.site.hole);
    return (s.fillText = m.out && m.fill > 0.02 ? 'Sticking out' : `${Math.round(m.fill * 100)}% of ${this.order.need * 100}%`);
  }

  // ==== every frame ==============================================================
  update(dt, draw = true) {
    this.input.poll();
    if (this.paused) dt = 0;
    this.t += dt;
    const st = this.stage;
    if (this.state === 'look') { this.clock -= dt; if (this.clock <= 0) this.go(); else { const n = Math.ceil(this.clock); if (n !== this.shown && n <= 3) this.audio.play('tick'); this.shown = n; const b = this.el.reveal.querySelector('.btn'); if (b) { const hs = this.seats.filter((q) => q.human), m = hs.find((q) => q.device === 'mouse'); b.textContent = hs.length > 1 ? `${m && this.ready.has(m.player) ? 'Waiting' : 'Ready'} (${this.ready.size} of ${hs.length}, ${n}s)` : `Ready (${n})`; } } }
    if (this.state === 'build') this.building(dt);
    else if (this.state === 'hush') { if ((this.clock -= dt) <= 0) this.test(); }
    if (this.state === 'test' || (this.state === 'verdict' && !this.live)) this.runTest(dt);
    if (this.state === 'verdict' && this.live) for (const s of this.seats) { s.lane.update(dt); s.lane.events.length = 0; }
    if (this.state === 'verdict' && (this.clock -= dt) <= 0) { if (this.live) this.advance(); else this.breakTime(); }
    if (this.state === 'break') {
      this.clock -= dt;
      if (this.breaking > 0 && (this.breaking -= dt) <= 0) { st.set.target.breakNow(); st.shake = 1; this.audio.play('break'); this.el.head.classList.remove('hide'); st.fx.confetti(-3.4, 5, 0.6, 90); const p = st.set.target.object.position; st.fx.sparks(p.x, 3, p.z + 1, 24); this.root.querySelectorAll('#moulds i')[MOULD_IDS.indexOf(this.broken.at(-1))].classList.add('off'); }
      if (this.clock <= 0) this.advance();
    }
    this.steer(dt);
    st.update(dt); if (draw) this.draw(dt);
  }
  building(dt) {
    this.elapsed += dt;
    if (!this.tutorial) this.clock -= dt;
    for (const s of this.seats) {
      s.hands?.update(dt); s.cpu?.update(dt);
      if (s.cpu?.done && s.lockT === null && !this.live) this.lock(s);
      if (s.hands?.welding || s.cpu?.weldingAt) { const j = s.hands?.welding || s.cpu.weldingAt; if (Math.random() < dt * 14 && s.human) { this.stage.fxLane = s.view; this.stage.fx.sparks(j.x, j.y, 0.7, 5); } }
      if (s.lane) {
        s.lane.busy = s.cpu ? !s.cpu.resting : !!(s.bench.held || s.hands.welding || s.bench.pull);
        s.lane.update(dt); this.laneEvents(s, s.human);
        if (s.lane.result?.pass && s.passT === undefined) {
          s.passT = this.elapsed; (s.hands || s.cpu).lock(); s.passMass = s.bench.mass; s.lockT = this.elapsed;
          const n = this.seats.filter((q) => q.passT !== undefined).length;
          this.audio.play('pass'); const w = this.stage.workers[s.player]; w.setPose('cheer'); w.setMood('happy');
          s.panel?.stamp(`${ORD[n]}!<small>${s.lane.result.why}</small>`); if (s.monitor) { s.monitor.classList.add('in'); s.monitor.dataset.in = `${ORD[n]}! ${s.lane.result.why}`; }
          if (s.human) { this.stage.fxLane = s.view; this.stage.fx.confetti(0, 4, 0, 70); }
          if (this.seats.every((q) => q.passT !== undefined)) this.clock = Math.min(this.clock, 1.5);
        }
      }
      if (s.human && s.hands.hover === null && s.bench.pull === null) s.lastS = 1;
    }
    if (this.tutorial) { this.tutorial.update(dt); return; }
    const c = Math.max(0, Math.ceil(this.clock)), total = this.live ? LIVE_TIME : BUILD_TIME;
    if (c !== this.shown) { this.shown = c; this.el.clock.textContent = `${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`; this.el.clock.classList.toggle('hot', c <= 10); if (c <= 10 && c > 0) this.audio.play('tock10'); }
    this.audio.music(this.live ? 'final' : 'build', { intensity: Math.max(0, Math.min(1, 1 - (this.clock - 12) / (total - 25))) });
    if (this.clock <= 0) this.timeUp();
  }
  draw(dt) {
    const st = this.stage;
    if (['look', 'build', 'hush'].includes(this.state) || (this.state === 'verdict' && this.live)) {
      for (const s of this.seats) st.syncLane(s.view, dt, { groups: s.bench.groups, held: s.bench.held, hands: s.hands, lane: s.lane, cursor: s.hands || s.cpu });
      if (this.monitors.length) {
        this.turn = ((this.turn || 0) + 1) % this.monitors.length;
        const all = this.first !== this.seats; this.first = this.seats; // paint every monitor once on arrival
        for (const s of all ? this.monitors : [this.monitors[this.turn]]) st.drawMonitor(s.view, s.monitor.querySelector('canvas'));
      }
      const hs = this.seats.filter((s) => s.human);
      if (hs.length !== 1) st.wipe();
      for (const s of hs) { if (s.site.hole && !s.hands.locked) s.panel.meter(this.fillOf(s)); st.drawBuild(s.view, s.panel.rect, s.panel.inset); s.panel.update(s.device === 'mouse' && (this.touch || this.overUi)); }
      this.root.classList.toggle('quiet', hs.some((s) => s.device === 'mouse') && this.state === 'build' && !this.paused && !this.overUi);
      return;
    }
    if (this.state === 'test' || this.state === 'verdict') {
      for (const s of this.seats) st.syncLane(s.view, dt, { groups: this.testing ? s.lane.groups : s.groups, lane: this.testing ? s.lane : null });
      st.drawWide(); this.root.classList.remove('quiet');
      const full = { x: 0, y: 0, w: innerWidth, h: innerHeight }, row = this.order.view === 'row', cw = this.order.cam.w;
      const used = [];
      for (const s of this.seats) if (s.tag) {
        const p = this.spot(s, row ? 0 : cw * 0.36, row ? -0.2 : (this.order.id === 'bridge' ? 3.1 : 2.2), row ? 1.8 : 0);
        let [x, y] = st.project(st.cam, full, ...p);
        const w = s.tag.offsetWidth / 2 + 8, hh = s.tag.offsetHeight;
        x = Math.max(w, Math.min(innerWidth - w, x)); y = Math.max(hh, Math.min(innerHeight - hh * 0.6, y));
        for (const u of used) if (Math.abs(u[0] - x) < u[2] + w && Math.abs(u[1] - y) < hh + 4) y = u[1] - hh - 5;
        used.push([x, y, w]);
        s.tag.style.left = x + 'px'; s.tag.style.top = y + 'px';
      }
      return;
    }
    this.root.classList.remove('quiet');
    st.drawWide();
  }
  resize() { this.stage.resize(); this.arrange(); }
}

