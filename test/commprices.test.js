'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cp = require('../src/commprices');
const intent = require('../src/intent');

// Made-up demo rows: no real store prices live in the repo.
const rows = [
  { item: 'Demo Grape Juice 64 Oz', price: 4.59, unit: '', store: 'DEMO KOSHER MARKET', date: '2026-12-02', paper: 'Demo Paper' },
  { item: 'Demo Grape Juice 64 Oz', price: 3.99, unit: '', store: 'DEMO KOSHER MARKET', date: '2026-12-16', paper: 'Demo Paper' },
  { item: 'Grape Juice Light', price: 5.29, unit: '', store: 'SAMPLE SUPERMARKET', date: '2026-12-09', paper: 'Demo Paper' },
  { item: 'Apple Juice', price: 1.0, unit: '', store: 'SAMPLE SUPERMARKET', date: '2026-12-09', paper: 'Demo Paper' },
];
const parts = cp.build(rows);
const store = { get: async (k) => parts[k] };

test('community prices: newest per store, cheapest first, every word must match', async () => {
  const h = await cp.find(store, 'grape juice');
  assert.deepStrictEqual(h.map((x) => [x.store, x.price]), [['DEMO KOSHER MARKET', 3.99], ['SAMPLE SUPERMARKET', 5.29]]);
  assert.strictEqual((await cp.find(store, 'orange juice')).length, 0);
  const say = cp.speak(h);
  assert.match(say, /3 dollars and 99 cents, at Demo Kosher Market, in Demo Paper on December 16/);
  assert.match(say, /Prices change, so check with the store\./);
  assert.match(cp.speak(await cp.find(store, 'apple juice')), /1 dollar, at/);
});

test('community prices: no storage or nothing stored is silent', async () => {
  assert.deepStrictEqual(await cp.find(null, 'milk'), []);
  assert.deepStrictEqual(await cp.find({ get: async () => null }, 'milk'), []);
  assert.strictEqual(cp.speak([]), '');
});

test('cheapest-store questions route to prices', () => {
  assert.deepStrictEqual(intent.rules('cheapest place to buy tuna'), { do: 'bestprice', item: 'tuna' });
  assert.deepStrictEqual(intent.rules('what does challah cost at rosemary'), { do: 'bestprice', item: 'challah' });
  assert.deepStrictEqual(intent.rules('where is grape juice cheapest'), { do: 'bestprice', item: 'grape juice' });
  assert.notStrictEqual(intent.rules('how much does it cost').item, 'it');
});

test('community prices: Yiddish spellings find the English ad words', () => {
  assert.strictEqual(cp.english('tsholnt'), 'cholent');
  assert.strictEqual(cp.english('mandlen'), 'almonds');
  assert.strictEqual(cp.english('grape juice'), 'grape juice');
});
