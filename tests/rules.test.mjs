import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickOrders, scoreOrder, mouldToBreak, ROUNDS } from '../src/core/match.js';
import { MOULD_IDS, makeGroup, cutGroup, deform, groupMass, turnGroup, weldGroups } from '../src/core/shapes.js';
import { Bench } from '../src/core/bench.js';
import { ORDERS, makeSite, orderById } from '../src/core/orders.js';
import { tryRecipe, runTest } from '../tools/lib.mjs';

const RECIPES = JSON.parse(readFileSync(new URL('../src/core/recipes.json', import.meta.url)));

test('every order can be solved with any single mould', () => {
  for (const o of ORDERS) for (let v = 0; v < (o.variants || 1); v++) for (const m of MOULD_IDS) {
    const r = RECIPES[`${o.id}:${v}:${m}`]?.[0];
    assert.ok(r, `${o.id}:${v}:${m} has no recipe`);
    const t = tryRecipe(o.id, v, r);
    assert.ok(t.pass, `${o.id}:${v}:${m} failed: ${t.why}`);
  }
});
test('an empty bench never passes', () => {
  for (const o of ORDERS) assert.equal(runTest(o, makeSite(o, 1), []).pass, false, o.id);
});
test('places go by lever time, failures score nothing, the lightest pass earns one more', () => {
  const e = [{ player: 0, pass: true, time: 20, mass: 2 }, { player: 1, pass: false, time: 5, mass: 1 }, { player: 2, pass: true, time: 30, mass: 1 }, { player: 3, pass: true, time: 40, mass: 3 }];
  assert.deepEqual(scoreOrder(e).map((r) => r.points), [4, 0, 4, 2]);
  assert.deepEqual(scoreOrder(e, true).map((r) => r.points), [8, 0, 8, 4]);
});
test('six moulds become two by the last order', () => {
  let broken = [];
  for (let i = 0; i < ROUNDS - 1; i++) broken.push(mouldToBreak([{ player: 0, place: null }], [MOULD_IDS[i]], broken).mould);
  assert.equal(new Set(broken).size, 4);
  assert.equal(mouldToBreak([], [], broken), null);
});
test('matches have five different orders ending on a live one', () => {
  for (let s = 1; s < 60; s++) { const o = pickOrders(s, s % 2 === 0); assert.equal(new Set(o).size, 5); assert.ok(o[4].live); if (s % 2 === 0) assert.equal(o[0].id, 'bridge'); }
});
test('tools conserve weight', () => {
  for (const m of MOULD_IDS) {
    const g = makeGroup(m, 0, 0), w = groupMass(g);
    deform(g, 'x', 2); turnGroup(g); deform(g, 'y', 0.6);
    assert.ok(Math.abs(groupMass(g) - w) < 1e-9);
    const parts = cutGroup(g, 0, 1, g.y);
    assert.ok(parts.length >= 2);
    assert.ok(Math.abs(parts.reduce((s, p) => s + groupMass(p), 0) - w) < 1e-6);
    assert.ok(Math.abs(groupMass(weldGroups(parts[0], parts[1])) - groupMass(parts[0])) < 1e-9);
  }
});
test('stretching a cube in the gap fills it, and undo brings it back', () => {
  const b = new Bench(makeSite(orderById('bridge'), 1));
  b.stamp('cube', -0.9, 1); b.place();
  const g = b.groups[0];
  b.beginStretch(g, g.x, g.y); b.stretchTo(g.x + 3, g.y); b.endStretch();
  assert.ok(Math.abs(g.x) < 0.1, `centred, at ${g.x}`);
  assert.ok(b.undo()); assert.equal(b.groups.length, 1);
  assert.ok(b.undo()); assert.equal(b.groups.length, 0);
});
