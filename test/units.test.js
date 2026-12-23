'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { packOf, compareOffers, productChoices, priceWords, mixedSizes } = require('../src/shop/units');
const { money } = require('../src/shop/plan');

test('pack sizes: boxes, rolls, cans, pack of N; a count inside a box is not a count of boxes', () => {
  assert.deepEqual(packOf('Kleenex Trusted Care Facial Tissues, 8 Boxes, 120 Tissues per Box'), { n: 8, unit: 'box' });
  assert.deepEqual(packOf('Kleenex Facial Tissue, 36 Boxes/Case, 125 Tissues/Box'), { n: 36, unit: 'box' });
  assert.deepEqual(packOf('Charmin Ultra Soft Toilet Paper 18 Mega Rolls'), { n: 18, unit: 'roll' });
  assert.deepEqual(packOf('Coca-Cola 12 fl oz cans, 12 pack'), { n: 12, unit: 'can' });
  assert.equal(packOf('Kleenex 144 ct tissues').n, 1);
  assert.equal(packOf('Sony WF-1000XM5 Wireless Earbuds').n, 1);
});

test('one box and a case of 36 are compared per box, the case first when it is cheaper per box', () => {
  const rows = [
    { r: 'amazon', p: 499, t: 'Kleenex Ultra Soft Facial Tissue, 1 Box, 65 Tissues' },
    { r: 'staples', p: 4999, t: 'Kleenex Ultra Soft Facial Tissue, 36 Boxes/Case, 65 Tissues per box' },
  ];
  const o = compareOffers(rows);
  assert.equal(o[0].r, 'staples');
  assert.ok(mixedSizes(o));
  assert.equal(priceWords(o[0], money, true), '49 dollars and 99 cents for 36 boxes, about 1 dollar and 39 cents a box');
  assert.equal(priceWords(o[1], money, true), '4 dollars and 99 cents for 1 box');
});

test('different earbuds are not compared as one item: each product with its own stores', () => {
  const ear = [
    { r: 'walmart', p: 1900, t: 'onn. Wireless Earbuds Bluetooth', b: 'onn.' },
    { r: 'amazon', p: 4900, t: 'JBL Vibe Beam True Wireless Earbuds', b: 'JBL' },
    { r: 'target', p: 7999, t: 'Apple AirPods 4', b: 'Apple' },
    { r: 'target', p: 4999, t: 'JBL Vibe Beam True Wireless Earbuds Black', b: 'JBL' },
    { r: 'bestbuy', p: 4499, t: 'JBL - Vibe Beam True Wireless Earbuds - Black', b: 'JBL' },
  ];
  const best = compareOffers(ear);
  assert.deepEqual(best.map((x) => x.r), ['walmart']);
  const all = productChoices(ear).map((p) => p.offers.map((x) => `${x.r}:${x.p}`));
  assert.deepEqual(all, [['walmart:1900'], ['bestbuy:4499', 'amazon:4900', 'target:4999'], ['target:7999']]);
});
