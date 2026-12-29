'use strict';
// A fixed 20,000 of the one million practice questions (scripts/million.js):
// each must reach the right feature. Made from word lists and the public
// store, shul and item lists, never from a caller's words.
const test = require('node:test');
const assert = require('node:assert');
const { make, score } = require('../scripts/million');
const { rules } = require('../src/intent');

test('million practice questions: a fixed 20,000 reach the right feature', () => {
  const rows = make(20000, 29);
  assert.strictEqual(new Set(rows.map((r) => r[0])).size, rows.length, 'every sentence is different');
  const c = { right: 0, ask: 0, wrong: 0, slot: 0 }, bad = [];
  for (const [s, , exp] of rows) { const [k, got] = score(rules, s, exp); c[k]++; if (k === 'wrong' && bad.length < 15) bad.push(`${s} => ${JSON.stringify(got)}`); }
  const pc = (x) => (100 * x / rows.length);
  assert.ok(pc(c.right) >= 99, `right ${pc(c.right).toFixed(2)}%, wrong ${pc(c.wrong).toFixed(2)}%\n${bad.join('\n')}`);
  assert.ok(pc(c.wrong) <= 0.6, `wrong ${pc(c.wrong).toFixed(2)}%\n${bad.join('\n')}`);
});

test('million practice questions: the same sentences every run', () => {
  assert.deepStrictEqual(make(50, 29).map((r) => r[0]), make(50, 29).map((r) => r[0]));
});
