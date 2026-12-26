// All sound for The Shape Factory, synthesised with WebAudio. No files, no network.
//
// Layout: Kit (instruments) -> SOUNDS / LOOPS / TRACKS (written against a Kit) ->
// buildMixer (buses, room, compressor, limiter) -> createAudio (live) and
// renderOffline (the same code on an OfflineAudioContext, used by tests).

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- buffers

const bufferCache = new WeakMap();

function getBuffer(ctx, name) {
  let set = bufferCache.get(ctx);
  if (!set) bufferCache.set(ctx, (set = {}));
  return (set[name] ||= BUFFERS[name](ctx));
}

const BUFFERS = {
  noise(ctx) {
    const r = seeded(7), n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
    return b;
  },
  // Sparse decaying pops: weld spatter.
  crackle(ctx) { return pops(ctx, 11, 2.3, 70, 0.0012, 0.006); },
  // Denser, softer pops: raindrops on a tin roof.
  drops(ctx) { return pops(ctx, 23, 3.1, 120, 0.002, 0.005); },
  room(ctx) {
    const r = seeded(5), n = Math.floor(ctx.sampleRate * 1.1), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const x = i / n;
        lp += (r() * 2 - 1 - lp) * (0.65 - 0.5 * x);
        d[i] = lp * (1 - x) ** 3.2 * Math.min(1, i / 200);
      }
    }
    return b;
  },
};

function pops(ctx, seed, secs, perSec, dMin, dMax) {
  const r = seeded(seed), sr = ctx.sampleRate, n = Math.floor(sr * secs);
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let p = 0; p < perSec * secs; p++) {
    const at = Math.floor(r() * n), tau = (dMin + r() * (dMax - dMin)) * sr, amp = r() ** 3;
    for (let i = 0; i < tau * 5; i++) d[(at + i) % n] += (r() * 2 - 1) * amp * Math.exp(-i / tau);
  }
  return b;
}

// ---------------------------------------------------------------- Kit

// Instruments bound to an output node. Tracks the time its last note ends.
class Kit {
  constructor(ctx, out, { pitch = 1, v = 1 } = {}) {
    this.ctx = ctx;
    this.out = out;
    this.p = pitch;
    this.v = v;
    this.end = 0;
  }

  // Attack, hold, exponential decay to -40 dB over d seconds, then a short fade to silence.
  env(param, t, g, a, h, d) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(g, t + a);
    if (h) param.setValueAtTime(g, t + a + h);
    param.exponentialRampToValueAtTime(g * 0.01, t + a + h + d);
    param.linearRampToValueAtTime(0, t + a + h + d * 1.2);
    return t + a + h + d * 1.2 + 0.002;
  }

  filter(type, f, q = 0.7, dest = this.out) {
    const n = this.ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = Math.min(f, this.ctx.sampleRate * 0.45);
    n.Q.value = q;
    n.connect(dest);
    return n;
  }

  gain(g, dest = this.out) {
    const n = this.ctx.createGain();
    n.gain.value = g;
    n.connect(dest);
    return n;
  }

  // f may be a number, or a list of [timeOffset, freq] glide points.
  tone(f, t, { type = 'sine', to, gl, a = 0.003, h = 0, d = 0.2, g = 0.3, vib, trem, lp, q = 0.8, det = 0, dest } = {}) {
    const { ctx, p } = this;
    const amp = this.gain(0, dest || this.out);
    const end = this.env(amp.gain, t, g, a, h, d);
    let input = amp;
    if (lp) {
      input = this.filter('lowpass', lp[0], q, amp);
      input.frequency.setValueAtTime(lp[0], t);
      if (lp[1]) input.frequency.exponentialRampToValueAtTime(lp[1], t + (lp[2] ?? d));
    }
    if (trem) {
      const tr = this.gain(1 - trem[1] / 2, input);
      this.lfo(trem[0], trem[1] / 2, tr.gain, t, end);
      input = tr;
    }
    for (const cents of det ? [-det, det] : [0]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = cents;
      if (Array.isArray(f)) {
        o.frequency.setValueAtTime(f[0][1] * p, t);
        for (const [dt, fr] of f.slice(1)) o.frequency.exponentialRampToValueAtTime(fr * p, t + dt);
      } else {
        o.frequency.setValueAtTime(f * p, t);
        if (to) o.frequency.exponentialRampToValueAtTime(to * p, t + (gl ?? a + h + d));
      }
      if (vib) {
        const base = Array.isArray(f) ? f[0][1] : f;
        this.lfo(vib[0], base * p * vib[1], o.frequency, t + (vib[2] || 0), end);
      }
      o.connect(input);
      o.start(t);
      o.stop(end);
    }
    this.end = Math.max(this.end, end);
    return end;
  }

  lfo(rate, depth, param, t, end) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = rate;
    g.gain.value = depth;
    o.connect(g).connect(param);
    o.start(t);
    if (end) o.stop(end);
    return o;
  }

  noise(t, { type = 'bandpass', f = 1000, to, gl, q = 0.8, a = 0.002, h = 0, d = 0.1, g = 0.3, dest } = {}) {
    const amp = this.gain(0, dest || this.out);
    const end = this.env(amp.gain, t, g, a, h, d);
    const flt = this.filter(type, f, q, amp), cap = this.ctx.sampleRate * 0.45;
    flt.frequency.setValueAtTime(Math.min(f * this.p, cap), t);
    if (to) flt.frequency.exponentialRampToValueAtTime(Math.min(to * this.p, cap), t + (gl ?? a + h + d));
    const s = this.ctx.createBufferSource();
    s.buffer = getBuffer(this.ctx, 'noise');
    s.loop = true;
    s.connect(flt);
    s.start(t, Math.random() * 1.9);
    s.stop(end);
    this.end = Math.max(this.end, end);
    return end;
  }

  // --- instruments; m is a midi note

  marimba(m, t, g = 0.2) {
    const f = mtof(m), d = clamp(0.75 - (m - 48) * 0.008, 0.28, 0.75);
    this.tone(f, t, { a: 0.002, d, g });
    this.tone(f * 3.93, t, { a: 0.001, d: 0.09, g: g * 0.3 });
  }

  toy(m, t, g = 0.15, d = 0.7) {
    const f = mtof(m);
    this.tone(f, t, { type: 'triangle', a: 0.001, d, g });
    this.tone(f * 2.92, t, { a: 0.001, d: d * 0.4, g: g * 0.28 });
    this.tone(f * 5.42, t, { a: 0.001, d: 0.07, g: g * 0.2 });
  }

  glock(m, t, g = 0.1, d = 1) {
    const f = mtof(m);
    this.tone(f, t, { a: 0.001, d, g });
    this.tone(f * 2.76, t, { a: 0.001, d: d * 0.3, g: g * 0.3 });
  }

  bell(f, t, g = 0.2, d = 1.4) {
    [[1, 1, 1], [2.01, 0.5, 0.7], [2.76, 0.45, 0.5], [4.1, 0.2, 0.3], [5.43, 0.14, 0.2]].forEach(([r, a, l]) =>
      this.tone(f * r, t, { a: 0.001, d: d * l, g: g * a }));
  }

  bass(m, t, len = 0.25, g = 0.3) {
    const f = mtof(m);
    this.tone(f, t, { type: 'triangle', a: 0.004, h: len * 0.35, d: len, g });
    this.tone(f, t, { type: 'sawtooth', a: 0.003, d: len, g: g * 0.35, lp: [1100, 160, 0.12], q: 2 });
  }

  tuba(m, t, len = 0.2, g = 0.3) {
    this.tone(mtof(m), t, { type: 'sawtooth', a: 0.018, h: len * 0.5, d: len, g, lp: [650, 220, len * 1.2], q: 1.5 });
  }

  brass(m, t, len, g = 0.14, dest) {
    this.tone(mtof(m), t, { type: 'sawtooth', a: 0.025, h: len, d: 0.16, g, det: 6, lp: [900, 2800, 0.07], q: 1, vib: [5.5, 0.006, 0.15], dest });
  }

  pizz(m, t, g = 0.2) {
    this.tone(mtof(m), t, { type: 'sawtooth', a: 0.002, d: 0.22, g, lp: [2400, 300, 0.12], q: 1.2 });
  }

  wood(t, g = 0.2, f = 900) {
    this.tone(f * 1.15, t, { to: f, gl: 0.02, a: 0.001, d: 0.07, g });
    this.noise(t, { f: f * 2.1, q: 3, d: 0.025, g: g * 0.7 });
  }

  hat(t, g = 0.06, d = 0.04) { this.noise(t, { type: 'highpass', f: 8000, d, g, a: 0.001 }); }
  shaker(t, g = 0.05) { this.noise(t, { f: 6200, q: 1.2, a: 0.018, d: 0.05, g }); }

  kick(t, g = 0.35) {
    this.tone(130, t, { to: 48, gl: 0.07, a: 0.002, d: 0.17, g });
  }

  clap(t, g = 0.14) {
    for (const o of [0, 0.011, 0.023]) this.noise(t + o, { f: 1500, q: 1.1, a: 0.001, d: o > 0.02 ? 0.12 : 0.014, g });
  }

  thunk(t, g = 0.5, f = 120, d = 0.16) {
    this.tone(f * 1.9, t, { to: f, gl: 0.035, a: 0.002, d, g });
    this.noise(t, { type: 'lowpass', f: 900, to: 250, d: 0.06, g: g * 0.7 });
  }

  clank(t, g = 0.15, f = 520, d = 0.25) {
    [1, 1.51, 2.37, 3.61].forEach((r, i) => this.tone(f * r, t, { type: i ? 'sine' : 'triangle', a: 0.001, d: d / (1 + i * 0.5), g: g / (1 + i * 0.5) }));
  }
}

// ---------------------------------------------------------------- one-shots

const N = { C4: 60, D4: 62, E4: 64, G4: 67, A4: 69, C5: 72, D5: 74, E5: 76, F5: 77, G5: 79, A5: 81, B5: 83, C6: 84, E6: 88, G6: 91, C7: 96 };

const SOUNDS = {
  ui(k, t) {
    k.tone(620, t, { to: 880, gl: 0.03, d: 0.07, g: 0.34 });
    k.wood(t, 0.2, 1300);
  },
  hover(k, t) { k.tone(1050, t, { to: 1180, a: 0.004, d: 0.045, g: 0.15 }); },
  stamp(k, t) {
    k.noise(t, { f: 700, to: 2400, a: 0.03, d: 0.03, g: 0.14 }); // plunger air
    k.thunk(t + 0.055, 0.6, 92, 0.2);
    k.clank(t + 0.055, 0.07, 610, 0.12);
    k.tone(290, t + 0.17, { to: 980, gl: 0.06, a: 0.003, d: 0.09, g: 0.42 }); // pop
    k.noise(t + 0.17, { f: 1800, q: 1.5, d: 0.025, g: 0.2 });
  },
  grab(k, t) {
    k.tone(380, t, { to: 640, gl: 0.05, a: 0.002, d: 0.08, g: 0.38 });
    k.noise(t, { f: 1500, q: 1.2, d: 0.025, g: 0.2 });
  },
  place(k, t) {
    const f = rand(420, 470);
    k.tone(f, t, { to: f * 0.88, a: 0.001, d: 0.1, g: 0.44 });
    k.tone(f * 2.6, t, { a: 0.001, d: 0.035, g: 0.18 });
    k.tone(165, t, { to: 120, a: 0.002, d: 0.1, g: 0.36 });
    k.noise(t, { f: 1300, q: 1, d: 0.02, g: 0.26 });
  },
  nope(k, t) {
    for (const [o, m] of [[0, 57], [0.12, 52]]) k.tone(mtof(m), t + o, { type: 'square', a: 0.006, h: 0.04, d: 0.09, g: 0.26, lp: [1000, 420] });
  },
  turn(k, t) {
    for (const [o, f] of [[0, 760], [0.045, 960]]) k.wood(t + o, 0.26, f);
    k.noise(t, { f: 900, to: 2200, a: 0.02, d: 0.06, g: 0.12 });
  },
  stretch(k, t) {
    const f = 190 * rand(0.985, 1.015);
    k.tone(f, t, { type: 'sawtooth', to: f * 1.16, a: 0.012, d: 0.1, g: 0.26, lp: [900, 1500], q: 5, vib: [34, 0.05] });
    k.tone(f * 2, t, { to: f * 2.4, a: 0.01, d: 0.08, g: 0.16 });
  },
  stretched(k, t) {
    k.tone([[0, 520], [0.05, 210], [0.12, 260], [0.4, 235]], t, { type: 'sawtooth', a: 0.002, d: 0.42, g: 0.3, lp: [3200, 500], q: 3, vib: [19, 0.09] });
    k.tone(235, t, { type: 'triangle', a: 0.002, d: 0.4, g: 0.26, vib: [19, 0.12] });
    k.noise(t, { f: 2400, d: 0.02, g: 0.2 });
  },
  squash(k, t) {
    k.tone([[0, 340], [0.07, 95], [0.2, 300], [0.42, 380]], t, { type: 'triangle', a: 0.003, h: 0.05, d: 0.4, g: 0.46, vib: [15, 0.13, 0.06] });
    k.tone([[0, 680], [0.07, 190], [0.2, 600], [0.42, 760]], t, { type: 'sine', a: 0.003, d: 0.38, g: 0.13, vib: [15, 0.13, 0.06] });
    k.noise(t, { type: 'lowpass', f: 700, d: 0.05, g: 0.3 });
  },
  cut(k, t) {
    k.noise(t, { type: 'bandpass', f: 2200, to: 7500, q: 1.6, a: 0.05, d: 0.09, g: 0.42 });
    k.tone(2100, t + 0.03, { to: 3700, a: 0.03, d: 0.16, g: 0.08 });
    k.thunk(t + 0.12, 0.4, 170, 0.08);
  },
  weld(k, t) {
    k.noise(t, { type: 'highpass', f: 3500, a: 0.004, h: 0.05, d: 0.1, g: 0.2 });
    k.tone(118, t, { type: 'sawtooth', a: 0.004, h: 0.05, d: 0.08, g: 0.24, lp: [1600, 700], trem: [50, 0.8] });
    for (let i = 0; i < 5; i++) k.noise(t + rand(0.01, 0.17), { f: rand(3000, 7000), q: 2, a: 0.001, d: 0.012, g: 0.34 });
  },
  welded(k, t) {
    k.noise(t, { type: 'highpass', f: 5000, to: 2500, d: 0.14, g: 0.13 });
    k.bell(mtof(N.E6), t, 0.2, 0.5);
    k.bell(mtof(93), t + 0.07, 0.24, 0.9);
  },
  undo(k, t) {
    k.tone(720, t, { type: 'triangle', to: 260, gl: 0.13, a: 0.006, d: 0.15, g: 0.38 });
    k.noise(t, { f: 2600, to: 600, a: 0.02, d: 0.12, g: 0.17 });
  },
  bin(k, t) {
    k.tone(560, t, { to: 170, gl: 0.13, a: 0.005, d: 0.14, g: 0.24 });
    k.clank(t + 0.14, 0.22, 330, 0.28);
    k.thunk(t + 0.14, 0.32, 130, 0.1);
    for (const [o, g] of [[0.23, 0.12], [0.29, 0.07]]) k.clank(t + o, g, 410, 0.1);
  },
  full(k, t) {
    for (const [o, f] of [[0, 370], [0.1, 370], [0.2, 247]]) {
      k.tone(f, t + o, { type: 'triangle', a: 0.003, h: 0.02, d: o === 0.2 ? 0.2 : 0.07, g: 0.38 });
      k.wood(t + o, 0.2, f * 2);
    }
  },
  lever(k, t) {
    for (let i = 0; i < 4; i++) k.wood(t + i * 0.035, 0.13 + i * 0.03, 520 + i * 40); // ratchet
    k.thunk(t + 0.16, 0.72, 68, 0.32);
    k.clank(t + 0.16, 0.2, 240, 0.4);
    k.bell(1175, t + 0.27, 0.27, 1.5);
    k.bell(1175, t + 0.41, 0.2, 1.5);
  },
  lock(k, t) {
    k.wood(t, 0.28, 1500);
    k.thunk(t + 0.075, 0.44, 150, 0.12);
    k.clank(t + 0.075, 0.2, 760, 0.2);
  },
  tick(k, t) { k.wood(t, 0.4, 1150); },
  tock10(k, t) {
    k.wood(t, 0.5, 1500);
    k.wood(t + 0.11, 0.3, 1120);
    k.tone(880, t, { type: 'triangle', a: 0.002, h: 0.02, d: 0.1, g: 0.3 });
    k.kick(t, 0.44);
  },
  horn(k, t) {
    for (const [o, h] of [[0, 0.07], [0.17, 0.24]])
      for (const f of [415, 523]) k.tone(f, t + o, { type: 'square', a: 0.01, h, d: 0.07, g: 0.15, lp: [1700, 1300], q: 2, det: 4 });
  },
  go(k, t) {
    for (const [o, h] of [[0, 0.07], [0.16, 0.36]]) {
      k.tone([[0, 1900], [0.03, 2350], [h + 0.1, 2300]], t + o, { a: 0.012, h, d: 0.09, g: 0.24, trem: [38, 0.75], vib: [38, 0.025] });
      k.tone(2790, t + o, { a: 0.012, h, d: 0.08, g: 0.09, trem: [38, 0.75] });
      k.noise(t + o, { f: 2500, q: 2.5, a: 0.01, h, d: 0.07, g: 0.13 });
    }
  },
  timeup(k, t) {
    for (const [f, g] of [[110, 0.2], [138.6, 0.15], [164.8, 0.15], [220, 0.1]])
      k.tone([[0, f * 0.86], [0.14, f], [1.15, f], [1.5, f * 0.85]], t, { type: 'sawtooth', a: 0.07, h: 0.95, d: 0.45, g, det: 5, lp: [500, 1500, 0.2], q: 1 });
    k.noise(t, { f: 1800, q: 0.7, a: 0.05, h: 0.9, d: 0.4, g: 0.1 });
    k.noise(t + 1.2, { type: 'highpass', f: 3500, a: 0.05, d: 0.55, g: 0.12 }); // steam
  },
  reveal(k, t) {
    for (let i = 0; i < 9; i++) k.wood(t + i * 0.045, 0.1 + i * 0.014, 600 + (i % 2) * 180);
    k.tone(1350, t + 0.08, { to: 330, gl: 0.38, a: 0.03, h: 0.22, d: 0.16, g: 0.17, vib: [9, 0.02] }); // slide whistle
    k.thunk(t + 0.48, 0.6, 105, 0.2);
    k.clank(t + 0.48, 0.09, 480, 0.18);
    [N.C5, N.E5, N.G5, N.C6].forEach((m, i) => k.toy(m + 12, t + 0.58 + i * 0.055, 0.22, 0.8));
  },
  knock(k, t) {
    const f = rand(300, 430), v = clamp(k.v);
    k.tone(f, t, { to: f * 0.85, a: 0.001, d: 0.05 + v * 0.05, g: 0.42 });
    k.tone(f * 2.71, t, { a: 0.001, d: 0.03, g: 0.06 + 0.16 * v });
    k.tone(140, t, { to: 105, a: 0.002, d: 0.07 + v * 0.05, g: 0.1 + 0.36 * v });
    k.noise(t, { f: 700 + 1500 * v, d: 0.018, g: 0.3 });
  },
  snap(k, t) {
    k.noise(t, { type: 'highpass', f: 1800, a: 0.001, d: 0.045, g: 0.6 });
    k.tone(1250, t, { type: 'triangle', to: 240, gl: 0.03, a: 0.001, d: 0.09, g: 0.5 });
    for (const [o, g] of [[0.045, 0.3], [0.085, 0.2], [0.14, 0.12]]) k.noise(t + o, { f: rand(1500, 3200), q: 2, a: 0.001, d: 0.025, g });
  },
  splash(k, t) {
    k.noise(t, { type: 'lowpass', f: 3800, to: 500, a: 0.008, d: 0.42, g: 0.36 });
    k.noise(t + 0.03, { f: 5200, to: 2200, a: 0.05, d: 0.34, g: 0.18 });
    k.tone(230, t, { to: 85, a: 0.004, d: 0.16, g: 0.36 });
    for (let i = 0; i < 6; i++) { const f = rand(420, 900); k.tone(f, t + 0.12 + i * 0.06 + rand(0, 0.03), { to: f * 1.9, a: 0.004, d: 0.055, g: 0.17 }); }
  },
  bell(k, t) { k.bell(1480, t, 0.34, 1.3); k.noise(t, { f: 5000, d: 0.012, g: 0.16 }); },
  marble(k, t) {
    let at = 0;
    [0.4, 0.26, 0.17, 0.11, 0.07].forEach((g, i) => {
      const f = rand(2050, 2250);
      k.tone(f, t + at, { a: 0.001, d: 0.06, g: g * 0.9 });
      k.tone(f * 2.43, t + at, { a: 0.001, d: 0.025, g: g * 0.4 });
      k.wood(t + at, g * 0.6, 1000);
      at += 0.12 * 0.72 ** i;
    });
  },
  pass(k, t) {
    [N.G4, N.C5, N.E5, N.G5].forEach((m, i) => { k.marimba(m, t + i * 0.075, 0.26); k.toy(m + 12, t + i * 0.075, 0.13); });
    for (const m of [N.C5, N.E5, N.G5]) k.brass(m, t + 0.34, 0.24, 0.085);
    k.bell(mtof(N.C7), t + 0.34, 0.17, 1.1);
    k.kick(t + 0.34, 0.4);
    k.clap(t + 0.34, 0.12);
  },
  fail(k, t) {
    [[0, 58, 0.17], [0.3, 57, 0.17], [0.6, 56, 0.17], [0.9, 55, 0.62]].forEach(([o, m, h], i) => {
      const f = mtof(m), last = i === 3;
      const amp = k.filter('peaking', 900, 1.2);
      amp.gain.value = 7;
      for (const type of ['sawtooth', 'square'])
        k.tone(last ? [[0, f * 1.02], [0.3, f], [0.85, f * 0.89]] : [[0, f * 0.96], [0.05, f], [h, f * 0.985]], t + o, {
          type, a: 0.03, h, d: 0.12, g: type === 'square' ? 0.07 : 0.2, lp: [450, last ? 1100 : 1700, 0.11], q: 3, vib: last ? [6, 0.035, 0.1] : undefined, dest: amp,
        });
    });
  },
  break(k, t) {
    k.tone(170, t, { to: 38, gl: 0.2, a: 0.002, d: 0.5, g: 0.66 });
    k.noise(t, { type: 'lowpass', f: 6500, to: 350, a: 0.002, d: 0.5, g: 0.55 });
    k.clank(t, 0.24, 210, 0.7);
    k.clank(t + 0.09, 0.15, 345, 0.5);
    for (let i = 0; i < 9; i++) { // chunks tumbling out
      const o = 0.14 + i * 0.065 + rand(0, 0.03), g = 0.26 * 0.84 ** i;
      k.wood(t + o, g, rand(260, 640));
      if (i % 3 === 0) k.clank(t + o, g * 0.4, rand(600, 1100), 0.12);
    }
    k.tone([[0, 300], [0.35, 780], [0.7, 640]], t + 0.35, { a: 0.02, h: 0.1, d: 0.4, g: 0.07, vib: [11, 0.08] }); // sad spring
    k.noise(t + 0.25, { type: 'highpass', f: 3800, to: 6000, a: 0.12, h: 0.35, d: 0.95, g: 0.13 }); // sizzle
    for (let i = 0; i < 12; i++) k.noise(t + 0.3 + rand(0, 1), { f: rand(3000, 7500), q: 2, a: 0.001, d: 0.012, g: 0.17 });
  },
  point(k, t) {
    k.toy(N.E5 + 7, t, 0.3, 0.3);
    k.tone(mtof(N.E5 + 7), t, { type: 'square', a: 0.002, h: 0.02, d: 0.06, g: 0.08, lp: [3000] });
    k.toy(N.E5 + 12, t + 0.055, 0.32, 0.4);
  },
  win(k, t) {
    // The menu theme's opening as a fanfare, landing on a long tonic.
    const u = 0.13;
    [[0, N.G4], [1, N.G4], [2, N.C5], [4, N.E5], [5, N.C5], [6, N.G5]].forEach(([s, m]) => {
      k.brass(m, t + s * u, u * (s === 2 || s === 6 ? 1.3 : 0.45), 0.15);
      k.brass(m - (s === 6 ? 3 : 5), t + s * u, u * 0.5, 0.06);
      k.marimba(m + 12, t + s * u, 0.13);
    });
    for (const [s, ms] of [[9, [N.F5, N.A5, 65]], [11, [N.D5, N.B5, N.G4]]]) for (const m of ms) k.brass(m, t + s * u, u, 0.09);
    const at = t + 13 * u;
    for (const m of [N.C4, N.G4, N.C5, N.E5, N.G5, N.C6]) k.brass(m, at, 0.8, 0.07);
    [0, 6, 9, 11].forEach((s) => k.kick(t + s * u, 0.34));
    for (let i = 0; i < 6; i++) k.noise(at - 0.26 + i * 0.043, { f: 2000, d: 0.04, g: 0.05 + i * 0.02 }); // snare roll
    k.kick(at, 0.5);
    k.noise(at, { type: 'highpass', f: 5000, d: 1.1, g: 0.12 }); // cymbal
    [N.C6, N.E6, N.G6, N.C7, N.G6, N.C7].forEach((m, i) => k.glock(m, at + 0.05 + i * 0.09, 0.1, 0.8));
  },
  cheer(k, t) {
    // A little crowd shouting "yaaay": detuned voices through moving formants.
    const mix = k.gain(1);
    for (const [f0, f1, q, g] of [[380, 720, 5, 1.1], [2100, 1750, 7, 0.8], [2900, 2600, 8, 0.35]]) {
      const b = k.filter('bandpass', f0, q, k.gain(g, mix));
      b.frequency.setValueAtTime(f0, t);
      b.frequency.linearRampToValueAtTime(f1, t + 0.22);
      b.frequency.linearRampToValueAtTime(f0 * 1.1, t + 1.2);
      for (let i = 0; i < 7; i++) {
        const f = [235, 270, 310, 350, 410, 470, 540][i] * rand(0.97, 1.03), o = rand(0, 0.1);
        k.tone([[0, f * 0.8], [0.2 + o, f * 1.2], [1.1, f * 0.95]], t + o, { type: 'sawtooth', a: 0.07, h: 0.55, d: 0.5, g: 0.085, vib: [rand(5, 8), 0.02], dest: b });
      }
    }
    k.noise(t, { f: 1500, q: 0.6, a: 0.12, h: 0.5, d: 0.75, g: 0.12 });
    for (let i = 0; i < 16; i++) k.noise(t + 0.2 + i * 0.07 + rand(0, 0.05), { f: rand(1100, 1900), q: 1.3, a: 0.001, d: 0.03, g: 0.16 });
  },
  elephant(k, t) {
    const mix = k.filter('peaking', 1300, 1.5);
    mix.gain.value = 9;
    const line = (m) => [[0, 290 * m], [0.12, 520 * m], [0.3, 610 * m], [0.62, 690 * m], [0.95, 430 * m]];
    k.tone(line(1), t, { type: 'sawtooth', a: 0.05, h: 0.5, d: 0.4, g: 0.17, det: 14, lp: [1400, 3000, 0.25], q: 1.5, trem: [31, 0.6], vib: [27, 0.05], dest: mix });
    k.tone(line(1.5), t, { type: 'square', a: 0.08, h: 0.4, d: 0.35, g: 0.035, lp: [2600], trem: [31, 0.6], dest: mix });
    k.noise(t, { f: 1700, to: 2600, q: 1.4, a: 0.05, h: 0.4, d: 0.4, g: 0.1 });
  },
  quack(k, t) {
    const mix = k.filter('bandpass', 1050, 2.2, k.gain(2.6));
    mix.frequency.setValueAtTime(700, t);
    mix.frequency.linearRampToValueAtTime(1300, t + 0.05);
    mix.frequency.linearRampToValueAtTime(850, t + 0.2);
    k.tone([[0, 215], [0.04, 265], [0.2, 175]], t, { type: 'sawtooth', a: 0.008, h: 0.07, d: 0.13, g: 0.36, trem: [62, 0.5], dest: mix });
    k.noise(t, { f: 1400, q: 1, a: 0.01, d: 0.12, g: 0.1, dest: mix });
  },
  click3(k, t) {
    for (let i = 0; i < 3; i++) { k.wood(t + i * 0.13, 0.36, 1300 + i * 230); k.clank(t + i * 0.13, 0.06, 1500 + i * 260, 0.06); }
    k.thunk(t + 0.42, 0.44, 170, 0.12);
    k.clank(t + 0.42, 0.13, 700, 0.3);
    k.bell(mtof(N.G6), t + 0.48, 0.15, 0.8);
  },
};

// Per-sound mix: g trims loudness, room is reverb send, gap the minimum seconds
// between repeats, max the simultaneous copies, duck how far the music dips.
const MIX = {
  hover: { gap: 0.05, max: 2 },
  stretch: { g: 0.85, gap: 0.045, max: 3 },
  knock: { gap: 0.035, max: 6, low: true, room: 0.08 },
  marble: { gap: 0.09, max: 3, low: true },
  place: { gap: 0.04 },
  weld: { g: 0.7, gap: 0.09, max: 3 },
  tick: { gap: 0.08 },
  point: { g: 0.7, gap: 0.04, max: 6 },
  splash: { gap: 0.12, max: 3 },
  stamp: { room: 0.14 },
  lever: { room: 0.3, duck: 0.5 },
  bell: { g: 0.65, room: 0.25 },
  welded: { g: 0.72, room: 0.2 },
  horn: { g: 0.75, room: 0.2 },
  go: { g: 0.9, room: 0.3, duck: 0.5, gap: 0.3 },
  timeup: { g: 1.15, room: 0.4, duck: 0.25, gap: 0.5, max: 1 },
  reveal: { room: 0.22, duck: 0.6 },
  pass: { room: 0.25, duck: 0.4, gap: 0.12, max: 3 },
  fail: { g: 1.15, room: 0.2, duck: 0.35, gap: 0.25, max: 2 },
  break: { g: 1.1, room: 0.35, duck: 0.3, gap: 0.3, max: 2 },
  win: { g: 1.25, room: 0.35, duck: 0.15, gap: 0.5, max: 1 },
  cheer: { g: 2.6, room: 0.35, duck: 0.7, gap: 0.25, max: 2 },
  elephant: { room: 0.3, duck: 0.7, gap: 0.3, max: 2 },
  quack: { g: 1.35, room: 0.12 },
  squash: { g: 0.75 },
  nope: { g: 0.7 },
  snap: { g: 1.3 },
  click3: { g: 0.9 },
};
const DEFAULT_MIX = { g: 1, room: 0.1, gap: 0.03, max: 4, duck: 1, low: false };
const mixOf = (name) => ({ ...DEFAULT_MIX, ...MIX[name] });

// ---------------------------------------------------------------- loops

function loopSource(k, name, dest, t, rate = 1) {
  const s = k.ctx.createBufferSource();
  s.buffer = getBuffer(k.ctx, name);
  s.loop = true;
  s.playbackRate.value = rate;
  s.connect(dest);
  s.start(t);
  return s;
}

function loopOsc(k, type, f, dest, t) {
  const o = k.ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  o.connect(dest);
  o.start(t);
  return o;
}

const LOOP_LEVEL = { weldloop: 0.5, wind: 0.8, rain: 0.7, motor: 0.5 };

// Each returns the source nodes to stop.
const LOOPS = {
  weldloop(k, t) {
    const hiss = k.gain(0.085), hum = k.gain(0.1);
    return [
      loopSource(k, 'noise', k.filter('highpass', 4200, 0.7, hiss), t),
      k.lfo(23, 0.03, hiss.gain, t),
      loopSource(k, 'crackle', k.filter('bandpass', 4200, 0.6, k.gain(0.95)), t),
      loopOsc(k, 'sawtooth', 100, k.filter('lowpass', 900, 1, hum), t),
      k.lfo(50, 0.05, hum.gain, t),
    ];
  },
  wind(k, t) {
    const g = k.gain(0.5), low = k.filter('bandpass', 420, 1.1, g), g2 = k.gain(0.09), whistle = k.filter('bandpass', 950, 9, g2);
    return [
      loopSource(k, 'noise', low, t, 0.8),
      loopSource(k, 'noise', whistle, t, 1.1),
      k.lfo(0.31, 170, low.frequency, t),
      k.lfo(0.73, 0.16, g.gain, t),
      k.lfo(0.23, 260, whistle.frequency, t),
    ];
  },
  rain(k, t) {
    return [
      loopSource(k, 'noise', k.filter('bandpass', 5200, 0.5, k.gain(0.095)), t),
      loopSource(k, 'noise', k.filter('lowpass', 480, 0.6, k.gain(0.07)), t, 0.7),
      loopSource(k, 'drops', k.filter('bandpass', 2300, 0.8, k.gain(0.75)), t),
    ];
  },
  motor(k, t) {
    const g = k.gain(0.17), lp = k.filter('lowpass', 420, 2, g);
    const saw = loopOsc(k, 'sawtooth', 62, lp, t), sq = loopOsc(k, 'square', 93.4, k.gain(0.35, lp), t);
    return [
      saw, sq,
      k.lfo(11, 0.055, g.gain, t),
      k.lfo(1.3, 1.5, saw.frequency, t),
      loopSource(k, 'noise', k.filter('bandpass', 1500, 1.5, k.gain(0.035)), t),
    ];
  },
};

// ---------------------------------------------------------------- music: notation

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const pcOf = (s) => PC[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0);

// "E5 . G5" -> 16 steps of midi or null. Eight tokens are eighths, sixteen are sixteenths.
function line(str) {
  const tok = str.trim().split(/\s+/), out = Array(16).fill(null), w = 16 / tok.length;
  tok.forEach((x, i) => { if (x !== '.') out[i * w] = pcOf(x) + 12 * (Number(x.at(-1)) + 1); });
  return out;
}

const QUAL = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], 6: [0, 4, 7, 9] };
function chord(sym) {
  const [, r, q] = sym.match(/^([A-G][#b]?)(.*)$/), root = pcOf(r);
  return { root, iv: QUAL[q] };
}

const section = (chords, tune) => ({
  bars: chords.split('|').map((b, i) => {
    const c = b.trim().split(/\s+/).map(chord);
    return { a: c[0], b: c[1] || c[0], tune: line(tune[i]) };
  }),
});

// n chord tones upwards from midi note lo.
function voicing({ root, iv }, lo, n) {
  const out = [];
  for (let m = lo; out.length < n; m++) if (iv.some((x) => (root + x) % 12 === m % 12)) out.push(m);
  return out;
}

const near = (root, lo) => lo + ((root - lo) % 12 + 12) % 12;

// The chord tone or scale note a third below, for a second voice (C major material).
function under(m) {
  const pc = m % 12, i = SCALE.indexOf(pc);
  if (i < 0) return m - 3;
  const j = (i + 5) % 7;
  return m - ((pc - SCALE[j] + 12) % 12);
}

// ---------------------------------------------------------------- music: tunes (all in C)

const THEME_A = section('C | Am | F | G | C | Am | Dm G | C', [
  'G5 . E5 G5 . E5 C5 .', 'A5 . E5 A5 . G5 E5 .', 'F5 . A5 C6 . A5 F5 .', 'G5 . . D5 G5 . B5 .',
  'C6 . G5 E5 . G5 C6 .', 'A5 . C6 A5 . G5 E5 .', 'F5 . D5 F5 . G5 B5 .', 'C6 . G5 E5 C5 . . .',
]);
const THEME_B = section('F | G | Em | Am | F | G | C | G7', [
  'A5 A5 . F5 A5 . C6 .', 'B5 B5 . G5 B5 . D6 .', 'G5 . B5 G5 . E5 . G5', 'A5 . . . E5 . A5 .',
  'A5 A5 . F5 A5 . C6 .', 'B5 . D6 B5 . G5 . D5', 'E5 . G5 C6 . G5 E5 .', 'D5 . F5 B5 . . . .',
]);
const BUILD_A = section('C | C | F | G | Am | F | Dm | G', [
  'C5 . E5 G5 . E5 G5 .', '. . E5 D5 C5 . . .', 'F5 . A5 C6 . A5 C6 .', '. . B5 A5 G5 . . .',
  'A5 . A5 G5 . E5 C5 .', 'A5 . A5 G5 . F5 . .', 'F5 E5 D5 . F5 . A5 .', 'G5 . A5 . B5 . . .',
]);
// Sparse answer over a darker loop, so a long round has somewhere to breathe.
const BUILD_C = section('Am | F | C | G | Am | F | Dm7 | G7', [
  'E5 . . . . . D5 E5', 'C5 . . . . . . .', 'E5 . . . . . D5 E5', 'G5 . . . D5 . . .',
  'A5 . . . . . G5 A5', 'C6 . . A5 . . F5 .', 'D5 . F5 . A5 . C6 .', 'B5 . . . G5 A5 B5 .',
]);
const TEST_A = section('Am | E7 | Am | E7 | Dm | Am | B7 | E7', [
  'A4 . C5 . E5 . D#5 E5', 'D5 . B4 . G#4 . . .', 'A4 . C5 . E5 . G#5 A5', 'G#5 . E5 . . . . .',
  'F5 . D5 . A4 . C#5 D5', 'E5 . C5 . A4 . . .', 'D#5 . F#5 . A5 . F#5 .', 'E5 . . . G#4 . B4 .',
]);
const RESULT_A = section('C | F | C | G | C | F | C G | C', [
  'E5 E5 . E5 . G5 C6 .', 'A5 . F5 A5 . . C6 .', 'G5 . E5 G5 . E5 C5 .', 'D5 . E5 . D5 . G4 .',
  'E5 E5 . E5 . G5 C6 .', 'A5 . C6 D6 . C6 A5 .', 'G5 . C6 . B5 . D6 .', 'C6 . G5 . C6 . . .',
]);
const RESULT_B = section('Am | Em | F | C | Am | Em | Dm | G', [
  'C6 . B5 A5 . E5 A5 .', 'B5 . A5 G5 . E5 . .', 'A5 . G5 F5 . A5 C6 .', 'G5 . . E5 . . C5 .',
  'C6 . B5 A5 . E5 A5 .', 'B5 . D6 B5 . G5 . .', 'F5 . A5 . D6 . C6 .', 'B5 . A5 . G5 . D5 .',
]);

// ---------------------------------------------------------------- music: arrangements

const layer = (i, from, full) => clamp((i - from) / (full - from));
// Accompaniment levels below this are inaudible, so skip the nodes entirely.
const when = (g, fn) => { if (g > 0.02) fn(g); };

// play() is called once per sixteenth. e: { s step 0-15, bar (in section), sec, pass,
// t, sd step seconds, c chord, next chord, tune midi|null, key, i intensity, r seeded random }
const TRACKS = {
  menu: {
    bpm: 104, push: 0.1, swing: 0.6, key: 0, g: 0.8, room: 0.22, form: [THEME_A, THEME_B, THEME_A],
    play(k, e) {
      const { s, t, key, c, next, bar, sec, pass, r } = e;
      if (s === 0) k.bass(near(c.root, 36) + key, t, 0.3, 0.3);
      if (s === 8) k.bass(near(c.root + (e.split ? 0 : 7), 34) + key, t, 0.26, 0.26);
      if (s === 14 && bar % 2) k.bass(near(next.root, 36) + key - (r() < 0.5 ? 1 : -2), t, 0.14, 0.2);
      if (s % 4 === 2) voicing(c, 57, 3).forEach((m) => k.marimba(m + key, t, s === 6 ? 0.075 : 0.06));
      if (s % 2 === 0) k.shaker(t, s % 4 === 2 ? 0.06 : 0.03);
      if (s === 4 || s === 12) k.wood(t, 0.12, s === 4 ? 780 : 1020);
      if (s === 10 && r() < 0.4) k.wood(t, 0.07, 1020);
      if (s === 0 || (s === 8 && bar % 2)) k.kick(t, 0.24);
      if (e.tune) {
        const lead = (sec + pass) % 3;
        if (lead === 1) k.toy(e.tune + key, t, 0.17);
        else k.marimba(e.tune + key, t, 0.24);
        if (lead === 2) k.glock(e.tune + key + 12, t, 0.045);
        if (sec === 1) k.marimba(under(e.tune) + key, t, 0.1);
      }
      // Little toy-piano reply in the gaps at phrase ends.
      if (bar % 4 === 3 && s >= 12 && !e.tune && s % 2 === 0) k.toy(voicing(c, 79, 4)[(s - 12) / 2 + 1] + key, t, 0.075, 0.4);
    },
  },

  build: {
    bpm: 120, push: 0.24, swing: 0.5, key: 2, g: 0.72, room: 0.14, form: [BUILD_A, THEME_B, BUILD_C, BUILD_A],
    play(k, e) { driving(k, e, 0); },
  },

  final: {
    bpm: 138, push: 0.16, swing: 0.5, key: 4, g: 0.7, room: 0.16, form: [THEME_A, BUILD_A, THEME_B],
    play(k, e) { driving(k, { ...e, i: 0.45 + 0.55 * e.i }, 1); },
  },

  test: {
    bpm: 100, push: 0.25, swing: 0.55, key: 0, g: 0.95, room: 0.3, form: [TEST_A],
    play(k, e) {
      const { s, t, key, c, bar, pass, i } = e;
      const b = near(c.root, 33) + key;
      if (s === 0 || s === 6) k.bass(b, t, 0.2, s ? 0.2 : 0.3);
      if (s === 8) k.bass(b + 7, t, 0.16, 0.22);
      if (s === 14) k.bass(b + (c.iv[1] === 3 ? 3 : 4), t, 0.14, 0.2);
      if (s === 0) k.kick(t, 0.3);
      if (s === 2) k.kick(t, 0.18); // heartbeat
      if (s % 4 === 0) k.wood(t, 0.12, s % 8 ? 760 : 1050); // clock
      if (s % 4 === 2) voicing(c, 60, 2).forEach((m) => k.pizz(m + key, t, 0.055));
      if (e.tune) { k.pizz(e.tune + key, t, 0.17); if (pass % 2) k.glock(e.tune + key + 12, t, 0.04, 0.5); else k.marimba(e.tune + key, t, 0.1); }
      // Marimba tremolo swelling towards each half cadence.
      if (bar % 4 === 3 && s >= 4) { const v = voicing(c, 64, 3); k.marimba(v[s % 2 ? 2 : 0] + key, t, 0.02 + (s - 4) * 0.008); }
      if (s % 2 === 0) k.hat(t, 0.025);
      when(layer(i, 0.3, 1), (g) => { if (s % 2) k.shaker(t, 0.05 * g); if (s % 4 === 0) k.kick(t, 0.2 * g); });
    },
  },

  results: {
    bpm: 118, push: 0.1, swing: 0.6, key: -5, g: 1, room: 0.2, form: [RESULT_A, RESULT_B, RESULT_A],
    play(k, e) {
      const { s, t, key, c, bar, sec, pass, r } = e;
      const lo = near(c.root, 38) + key;
      if (s === 0) k.tuba(lo, t, 0.17, 0.26);
      if (s === 8) k.tuba(e.split ? lo : lo - 5, t, 0.17, 0.24);
      if (s % 8 === 4) { voicing(c, 60, 3).forEach((m) => k.marimba(m + key, t, 0.085)); k.clap(t, 0.075); }
      if (s % 4 === 2) k.hat(t, 0.05, 0.05);
      if (s % 2 === 0) k.shaker(t, 0.03);
      if (s % 8 === 0) k.kick(t, 0.28);
      if (s === 14 && r() < 0.5) k.wood(t, 0.1, 1100);
      if (e.tune) {
        const lead = (sec + pass) % 3;
        if (lead === 1) k.marimba(e.tune + key + 12, t, 0.18); else k.toy(e.tune + key, t, 0.19);
        k.marimba(under(e.tune) + key, t, 0.1);
        if (lead === 2) k.glock(e.tune + key + 12, t, 0.05);
      }
      if (bar === 7 && s >= 8 && s % 2 === 0) k.glock(voicing(c, 84, 4)[(s - 8) / 2] + key, t, 0.05); // turnaround sparkle
    },
  },
};

const BASS_RIFF = { 0: 0, 3: 0, 6: 12, 8: 0, 11: 0, 14: 7 };
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];
const CLAVE = [0, 3, 6, 10, 12];

function driving(k, e, bright) {
  const { s, t, key, c, next, bar, sec, pass, i, r } = e;
  const breather = !bright && sec === 2;
  const busy = layer(i, 0.15, 0.5), full = layer(i, 0.45, 0.8), panic = layer(i, 0.75, 1);

  if (s in BASS_RIFF && !(s === 14 && bar % 2)) k.bass(near(c.root, 34) + key + BASS_RIFF[s], t, 0.17, s ? 0.22 : 0.29);
  if (s === 14 && bar % 2) k.bass(near(next.root, 36) + key - 1, t, 0.12, 0.2);

  if (s % 4 === 0) k.kick(t, breather ? 0.2 : 0.29);
  if (s % 4 === 2) k.hat(t, 0.055, 0.05);
  if (CLAVE.includes(s)) k.wood(t, 0.075, s === 0 ? 1150 : 860);
  if (s === 12 || (s === 4 && !breather)) k.clap(t, 0.055 + 0.03 * full);
  if (bar === 7 && s >= 12) k.wood(t, 0.1, 700 + (s - 12) * 130); // fill into the next section

  // Conveyor-belt ostinato.
  if (s % 2 === 0) k.marimba(voicing(c, 60, 4)[ARP[(s / 2 + (pass % 2) * 2) % 8]] + key, t, s % 4 ? 0.075 : 0.095);
  when(busy, (g) => {
    if (s % 2) { k.marimba(voicing(c, 67, 4)[ARP[(s >> 1) % 8]] + key, t, 0.05 * g); k.hat(t, 0.03 * g); }
  });

  if (e.tune) {
    const m = e.tune + key;
    if (breather) k.glock(m, t, 0.1, 1.1);
    else if ((sec + pass) % 2 && !bright) k.marimba(m, t, 0.21);
    else k.toy(m, t, 0.165);
    when(full, (g) => k.marimba(under(e.tune) + key, t, 0.1 * g));
    when(Math.max(panic, bright * 0.6), (g) => k.glock(m + 12, t, 0.055 * g));
  } else if (sec === 3 && bar % 2 && s % 4 === 2 && r() < 0.5) {
    k.toy(voicing(c, 76, 3)[Math.floor(r() * 3)] + key, t, 0.07, 0.4);
  }

  when(panic, (g) => {
    if (s % 4 === 0) k.wood(t, 0.15 * g, s % 8 ? 1300 : 1700); // clock
    k.noise(t, { f: 2300, q: 0.9, a: 0.001, d: 0.035, g: (s % 4 === 0 ? 0.06 : 0.028) * g }); // snare chatter
  });
}

// ---------------------------------------------------------------- sequencer

class Sequencer {
  constructor(ctx, dest, name, t0, intensity = 0) {
    this.track = TRACKS[name];
    this.name = name;
    this.i = intensity;
    this.kit = new Kit(ctx, dest);
    this.rng = seeded(name.length * 977 + 3);
    this.step = 0;
    this.beatAt = t0;
    this.bars = this.track.form.flatMap((sec, si) => sec.bars.map((b, bi) => ({ ...b, sec: si, bar: bi })));
  }

  // Schedule every sixteenth that starts before the horizon.
  run(until) {
    const { track } = this;
    while (this.beatAt < until) {
      const spb = 60 / (track.bpm * (1 + track.push * this.i));
      const q = this.step % 4;
      if (q === 0) this.spb = spb; // tempo changes land on beats, so swing stays even
      const frac = q <= 2 ? (q / 2) * track.swing : track.swing + (q - 2) / 2 * (1 - track.swing);
      const t = this.beatAt + frac * this.spb;
      const s = this.step % 16, n = Math.floor(this.step / 16), b = this.bars[n % this.bars.length];
      const nb = this.bars[(n + 1) % this.bars.length];
      track.play(this.kit, {
        s, t, sd: this.spb / 4, bar: b.bar, sec: b.sec, pass: Math.floor(n / this.bars.length),
        c: s < 8 ? b.a : b.b, split: b.a !== b.b, next: s < 8 && b.a !== b.b ? b.b : nb.a,
        tune: b.tune[s], key: track.key, i: this.i, r: this.rng,
      });
      this.step++;
      if (q === 3) this.beatAt += this.spb;
    }
  }

  // After a stall (hidden tab, long frame) carry on from now rather than cramming in missed notes.
  catchUp(now) {
    if (this.beatAt < now - 0.05) { this.beatAt = now + 0.03; this.step -= this.step % 4; }
  }
}

// ---------------------------------------------------------------- mixer

const MUSIC_LEVEL = 0.26;
const SFX_LEVEL = 0.85;

function buildMixer(ctx) {
  const node = (g, dest) => { const n = ctx.createGain(); n.gain.value = g; if (dest) n.connect(dest); return n; };
  const limiter = ctx.createWaveShaper();
  const curve = new Float32Array(2049), knee = 0.7, top = 0.95;
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 1024) - 1, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
  }
  limiter.curve = curve;
  limiter.connect(ctx.destination);
  const post = node(0.62, limiter); // undoes the compressor's built-in make-up gain
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -13;
  comp.knee.value = 10;
  comp.ratio.value = 3.5;
  comp.attack.value = 0.004;
  comp.release.value = 0.16;
  comp.connect(post);
  // An inaudible DC trickle keeps the compressor awake. From a cold start its detector
  // needs a moment to settle and would swallow the first click.
  if (ctx.createConstantSource) {
    const dc = ctx.createConstantSource();
    dc.offset.value = 1e-6;
    dc.connect(comp);
    dc.start();
  }
  const master = node(1, comp);
  const sfx = node(SFX_LEVEL, master), music = node(MUSIC_LEVEL, master), duck = node(1, music);
  const conv = ctx.createConvolver();
  conv.buffer = getBuffer(ctx, 'room');
  const sfxRoom = node(1, conv), musicRoom = node(1, conv);
  conv.connect(node(0.75, master));
  return { master, sfx, music, duck, sfxRoom, musicRoom };
}

// Start a one-shot on the mixer; returns its voice.
function startSound(ctx, mix, name, t, { v = 1, pitch = 1, pan = 0 } = {}) {
  const m = mixOf(name), out = ctx.createGain();
  out.gain.value = m.g * v;
  let tail = out;
  if (pan && ctx.createStereoPanner) {
    tail = ctx.createStereoPanner();
    tail.pan.value = clamp(pan, -1, 1);
    out.connect(tail);
  }
  const send = ctx.createGain();
  send.gain.value = m.room;
  tail.connect(mix.sfx);
  tail.connect(send).connect(mix.sfxRoom);
  const kit = new Kit(ctx, out, { pitch, v });
  SOUNDS[name](kit, t);
  if (m.duck < 1) {
    const g = mix.duck.gain, hold = t + (kit.end - t) * 0.7;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
    g.setTargetAtTime(m.duck, t, 0.03);
    g.setTargetAtTime(1, hold, 0.25);
  }
  return { name, out, tail, send, t, end: kit.end, low: m.low };
}

function startLoop(ctx, mix, name, t, level = 1) {
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(level * LOOP_LEVEL[name], t + 0.12);
  out.connect(mix.sfx);
  const sources = LOOPS[name](new Kit(ctx, out), t);
  return { out, sources };
}

function startTrack(ctx, mix, name, t, intensity) {
  const tr = TRACKS[name], out = ctx.createGain(), send = ctx.createGain();
  out.gain.value = tr.g;
  send.gain.value = tr.room * MUSIC_LEVEL;
  out.connect(mix.duck);
  out.connect(send).connect(mix.musicRoom);
  return { out, send, seq: new Sequencer(ctx, out, name, t, intensity) };
}

// ---------------------------------------------------------------- live engine

const MAX_VOICES = 26;
const LOOKAHEAD = 0.28; // seconds scheduled ahead, enough to ride out a slow frame

export function createAudio() {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  let ctx = null, mix = null, timer = 0, unlockedAt = -Infinity;
  let muted = false, musicVol = 1, sfxVol = 1;
  let track = null, wantTrack = null, intensity = 0;
  let voices = [];
  const lastPlay = new Map(), loops = new Map(), wantLoops = new Map();

  const clock = () => (globalThis.performance ? performance.now() : Date.now());
  const hidden = () => typeof document !== 'undefined' && document.hidden;
  const ramp = (param, x, tau = 0.03) => {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(x, t, tau);
  };
  const applyVolumes = () => {
    if (!mix) return;
    ramp(mix.master.gain, muted ? 0 : 1);
    ramp(mix.sfx.gain, SFX_LEVEL * sfxVol);
    ramp(mix.sfxRoom.gain, sfxVol);
    ramp(mix.music.gain, MUSIC_LEVEL * musicVol, 0.08);
    ramp(mix.musicRoom.gain, musicVol, 0.08);
  };
  const guard = (fn) => { try { return fn(); } catch (err) { console.warn('audio:', err); } };

  // Resume is asynchronous, so sounds from the unlocking click itself are let through.
  const ready = () => ctx && (ctx.state === 'running' || (!hidden() && clock() - unlockedAt < 400));

  const dropVoice = (o) => { o.out.disconnect(); o.tail.disconnect(); o.send.disconnect(); };
  const reap = (t) => {
    voices = voices.filter((o) => { if (o.end > t) return true; dropVoice(o); return false; });
  };

  function unlock() {
    if (!Ctx) return;
    guard(() => {
      if (!ctx) {
        ctx = new Ctx({ latencyHint: 'interactive' });
        mix = buildMixer(ctx);
        mix.master.gain.value = muted ? 0 : 1;
        applyVolumes();
        timer = setInterval(pump, 60);
        timer.unref?.();
        if (typeof document !== 'undefined')
          document.addEventListener('visibilitychange', () => {
            if (hidden()) ctx.suspend()?.catch(() => {});
            else ctx.resume()?.catch(() => {});
          });
        for (const [name, level] of wantLoops) beginLoop(name, level);
        beginTrack();
      }
      if (ctx.state !== 'running') {
        unlockedAt = clock();
        ctx.resume()?.catch(() => {});
      }
    });
  }

  function pump() {
    if (!ctx) return;
    guard(() => {
      const t = ctx.currentTime;
      reap(t);
      if (track && ctx.state === 'running') {
        track.seq.i += clamp(intensity - track.seq.i, -0.05, 0.05); // ease layers in
        track.seq.catchUp(t);
        track.seq.run(t + LOOKAHEAD);
      }
    });
  }

  function play(name, opts) {
    if (!ready() || muted || !SOUNDS[name]) return;
    guard(() => {
      const { v = 1, pitch = 1, pan = 0 } = opts || {};
      if (!(v > 0.01) || !(pitch > 0) || !Number.isFinite(v + pitch + pan)) return;
      const t = ctx.currentTime, m = mixOf(name), last = lastPlay.get(name), vol = Math.min(v, 1.5);
      // A much louder repeat still gets through, so a big impact is never lost behind a small one.
      if (last && t - last.t < m.gap && !(vol > last.v * 1.6)) return;
      reap(t);
      const same = voices.filter((o) => o.name === name);
      if (same.length >= m.max) {
        if (m.low && vol < 0.5) return;
        steal(same[0], t);
      }
      if (voices.length >= MAX_VOICES) {
        const victim = voices.find((o) => o.low) || (m.low ? null : voices[0]);
        if (!victim) return;
        steal(victim, t);
      }
      lastPlay.set(name, { t, v: vol });
      voices.push(startSound(ctx, mix, name, t + 0.004, { v: vol, pitch: clamp(pitch, 0.25, 4), pan }));
    });
  }

  function steal(o, t) {
    o.out.gain.setTargetAtTime(0, t, 0.008);
    voices.splice(voices.indexOf(o), 1);
    setTimeout(() => dropVoice(o), 80);
  }

  function beginLoop(name, level) {
    loops.set(name, startLoop(ctx, mix, name, ctx.currentTime, level));
  }

  // on may also be a level from 0 to 1.
  function loop(name, on) {
    if (!LOOPS[name]) return;
    const level = clamp(Number(on) || 0);
    if (level) wantLoops.set(name, level); else wantLoops.delete(name);
    if (!ctx) return;
    guard(() => {
      const cur = loops.get(name);
      if (level && cur) ramp(cur.out.gain, level * LOOP_LEVEL[name], 0.05);
      else if (level) beginLoop(name, level);
      else if (cur) {
        loops.delete(name);
        ramp(cur.out.gain, 0, 0.05);
        for (const s of cur.sources) s.stop(ctx.currentTime + 0.35);
        setTimeout(() => cur.out.disconnect(), 500);
      }
    });
  }

  function beginTrack() {
    if (!wantTrack) return;
    track = startTrack(ctx, mix, wantTrack, ctx.currentTime + 0.08, intensity);
    pump();
  }

  function music(name, opts) {
    const want = TRACKS[name] ? name : null, given = opts?.intensity;
    if (Number.isFinite(given)) intensity = clamp(given);
    else if (want !== wantTrack) intensity = 0;
    if (want === wantTrack) return;
    wantTrack = want;
    if (!ctx) return;
    guard(() => {
      if (track) {
        const old = track;
        track = null;
        ramp(old.out.gain, 0, 0.07);
        setTimeout(() => { old.out.disconnect(); old.send.disconnect(); }, 700);
      }
      beginTrack();
    });
  }

  return {
    unlock, play, loop, music,
    setMuted(b) { muted = !!b; applyVolumes(); },
    get muted() { return muted; },
    setMusicVolume(x) { musicVol = clamp(Number(x) || 0); applyVolumes(); },
    setSfxVolume(x) { sfxVol = clamp(Number(x) || 0); applyVolumes(); },
  };
}

// ---------------------------------------------------------------- tooling

export const SOUND_NAMES = Object.keys(SOUNDS);
export const LOOP_NAMES = Object.keys(LOOPS);
export const TRACK_NAMES = Object.keys(TRACKS);

// Render one thing through the full mixer, faster than real time. Resolves to an AudioBuffer
// that opens with `lead` seconds of silence while the compressor settles.
export function renderOffline({ sound, loop, track, intensity = 0, seconds = 3, lead = 0.5, opts, sampleRate = 44100 }) {
  const ctx = new OfflineAudioContext(2, Math.ceil((lead + seconds) * sampleRate), sampleRate);
  const mix = buildMixer(ctx);
  if (track) {
    // Schedule a second at a time, as live play does; all at once makes rendering crawl.
    const { seq } = startTrack(ctx, mix, track, lead + 0.02, intensity);
    seq.run(1.2);
    for (let at = 1; at < lead + seconds; at++) ctx.suspend(at).then(() => { seq.run(at + 1.2); ctx.resume(); });
  }
  if (loop) startLoop(ctx, mix, loop, lead);
  if (sound) for (const name of [].concat(sound)) startSound(ctx, mix, name, lead, opts);
  return ctx.startRendering();
}
