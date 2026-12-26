import { Lane, STEP } from '../src/core/lane.js';
import { makeSite, orderById } from '../src/core/orders.js';
import { Bench } from '../src/core/bench.js';
import { buildRecipe } from '../src/core/recipes.js';
import { buildMass } from '../src/core/shapes.js';

export function runTest(order, site, groups, max = 16) {
  const lane = new Lane(order, site);
  lane.release(groups);
  order.start(lane);
  let snaps = 0;
  while (!lane.result && lane.t < max) { lane.step(); if (lane.events.length) { snaps += lane.events.filter((e) => e.type === 'snap').length; lane.events.length = 0; } }
  return { ...(lane.result || { pass: false, why: 'never finished' }), snaps, lane };
}
/** Build and test a recipe. nudge shifts every piece a little, like an unsteady hand. */
export function tryRecipe(id, variant, r, nudge = 0) {
  const order = orderById(id), site = makeSite(order, 1, variant);
  const bench = new Bench(site);
  let k = 0;
  const rr = nudge ? { ...r, parts: r.parts.map((p) => ({ ...p, x: p.x + nudge * (id === 'hole' ? [1] : [1, -1, 0.5, -0.5])[k++ % (id === 'hole' ? 1 : 4)] })) } : r;
  const groups = buildRecipe(bench, rr);
  if (!groups) return { pass: false, why: 'cannot build' };
  const mass = buildMass(groups);
  return { ...runTest(order, site, groups), mass };
}
