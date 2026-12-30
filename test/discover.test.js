'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { understanding, lists } = require('../scripts/discover');
const bar = require('./discover-baseline.json');

test('discovery: a small practice set stays near the saved bar for every topic', () => {
  const u = understanding(4000);
  for (const [t, p] of Object.entries(u.pct)) if (bar.pct[t] != null && u.pct[t] !== undefined) assert.ok(p >= bar.pct[t] - 3, `${t} ${p}% < ${bar.pct[t]}%`);
  assert.ok(Object.keys(u.pct).length >= 15);
});

test('discovery: list checks run and the store list has no seven-digit numbers', () => {
  const L = lists();
  const seven = L.find((x) => /Seven-digit/.test(x[0]));
  assert.strictEqual(seven[1], 0);
  assert.ok(L.find((x) => x[0] === 'Shuls in the list')[1] > 1000);
});

test('discovery: candle prices and a misheard Passaic are understood', () => {
  const { rules } = require('../src/intent');
  assert.strictEqual(rules('price of shabbos candles').do, 'bestprice');
  assert.strictEqual(rules('when is candle lighting').do, 'zmanim');
  assert.strictEqual(rules('arvit minyanim in pa sake').place, 'passaic');
});
