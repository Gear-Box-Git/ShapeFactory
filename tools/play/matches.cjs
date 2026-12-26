// Plays whole matches in a real browser without drawing, and checks the scores and the flow.
//   npm run build && NODE_PATH=$(npm root -g) node tools/play/matches.cjs [first seed] [count]
(async () => {
  const [, , from = 1, count = 3] = process.argv;
  const { b, p } = await require('./lib.cjs').open(960, 540);
  for (let s = +from; s < +from + +count; s++) {
    const r = await p.evaluate(async (seed) => {
      const g = shapeFactory, kinds = ['mouse', 'easy', 'normal', 'hard'];
      g.roster = kinds.map((_, i) => ({ kind: kinds[(i + seed) % 4] }));
      g.start(seed);
      let t = 0; const log = [];
      let was = '';
      while (g.state !== 'final' && t < 900) {
        g.update(1 / 30, false); t += 1 / 30;
        const me = g.seats.find((q) => q.human);
        // the person stamps and drops at random, then locks in
        if (g.state === 'build' && me?.hands && !me.hands.locked) {
          if (Math.random() < 0.03) { me.hands.stamp(g.moulds[(Math.random() * g.moulds.length) | 0]); me.hands.move((Math.random() - 0.5) * 6, Math.random() * 4); me.hands.down(); me.hands.up(); }
          if (Math.random() < 0.03) { me.hands.setTool(['stretch', 'squash', 'cut', 'weld', 'hand'][(Math.random() * 5) | 0]); const q = me.bench.groups[0]; if (q) { me.hands.move(q.x, q.y); me.hands.down(); me.hands.move(q.x + 1, q.y + 0.2); me.hands.up(); } }
          if (Math.random() < 0.01) me.hands.undo();
          if (g.clock < 15 && !g.live) g.lock(me);
        }
        if (g.state !== was) { was = g.state; if (was === 'verdict') log.push(`${g.order.id}:${g.results.map((x) => (x.pass ? 'P' : '-')).join('')}`); await 0; }
      }
      return { t: Math.round(t), state: g.state, scores: g.scores, broken: g.broken, log };
    }, s);
    console.log(s, JSON.stringify(r));
  }
  await b.close();
})();
