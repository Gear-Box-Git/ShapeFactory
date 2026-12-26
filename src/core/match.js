// The rules of a match: which orders come up, who places where, and what breaks.
import { rng } from './geom.js';
import { MOULD_IDS } from './shapes.js';
import { LIVE_ORDERS, ORDERS } from './orders.js';

export const ROUNDS = 5, LOOK_TIME = 10, BUILD_TIME = 60, LIVE_TIME = 75;
export const PLACE_POINTS = [4, 3, 2, 1];

/** Four different orders, then a live one. The very first match opens with the bridge. */
export function pickOrders(seed, first = false) {
  const r = rng(seed * 977 + 5);
  const final = r() < 0.5 ? LIVE_ORDERS.find((o) => o.id === 'bell') : r.pick(first ? LIVE_ORDERS.filter((o) => o.id !== 'bridge') : LIVE_ORDERS);
  const pool = ORDERS.filter((o) => o !== final);
  const out = [];
  if (first) out.push(...pool.splice(pool.findIndex((o) => o.id === 'bridge'), 1));
  while (out.length < ROUNDS - 1) out.push(...pool.splice(Math.floor(r() * pool.length), 1));
  return [...out, final];
}

/**
 * Score one order. entries: [{ player, pass, time, mass }], where time is seconds since the
 * clock started: when the lever was pulled, or when a live order was finished.
 */
export function scoreOrder(entries, double = false) {
  const k = double ? 2 : 1;
  const passed = entries.filter((e) => e.pass).sort((a, b) => a.time - b.time || a.mass - b.mass);
  const light = passed.slice().sort((a, b) => a.mass - b.mass || a.time - b.time)[0];
  return entries.map((e) => {
    const place = passed.indexOf(e);
    return { ...e, place: place < 0 ? null : place + 1, lightest: e === light, points: place < 0 ? 0 : (PLACE_POINTS[place] + (e === light ? 1 : 0)) * k };
  });
}

/** The winner's favourite mould breaks. If nobody passed, the one everybody leaned on jams instead. */
export function mouldToBreak(results, favourites, broken) {
  const working = MOULD_IDS.filter((m) => !broken.includes(m));
  if (working.length <= 2) return null;
  const win = results.find((r) => r.place === 1);
  if (win && working.includes(favourites[win.player])) return { mould: favourites[win.player], by: win.player };
  const n = {};
  for (const f of favourites) if (working.includes(f)) n[f] = (n[f] || 0) + 1;
  const jam = Object.keys(n).sort((a, b) => n[b] - n[a])[0] || working[0];
  return { mould: jam, by: null };
}

export function standings(scores) {
  return scores.map((s, i) => ({ player: i, score: s })).sort((a, b) => b.score - a.score)
    .map((e, _, all) => ({ ...e, rank: 1 + all.filter((o) => o.score > e.score).length }));
}
