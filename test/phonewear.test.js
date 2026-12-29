'use strict';
// Clothing in My phone: read live from the owner's website, filtered twice.
const test = require('node:test');
const assert = require('node:assert/strict');
const { signed } = require('./phonesite');
const W = require('../src/dtw');
const P = (n, more = {}) => ({ n, w: 'girls', c: 'skirt', st: 'Gap', p: 20, pw: 40, col: 'navy', cn: 'Navy', sz: ['S (5/6)', 'M (7/8)', 'L (10/12)'], szo: ['L (10/12)'], ln: 2, fab: '100% cotton', tg: ['school'], rt: 4.5, rc: 120, sh: 7.5, fs: 50, imgv: 'auto-checked: garment only, no person', img: 'https://pics.example/a.jpg', url: 'https://www.gap.com/p/1', seen: '2027-01-03T10:00:00Z', ...more });
const ROWS = {
  'a-skirt': P('Pleated <b>Navy</b> Skirt'), 'a-top': P('Cotton Crew Sweater', { c: 'top', col: 'white', cn: 'White', sl: 4, nk: 2, ln: undefined }),
  'a-less': P('Pleated Navy School Skirt', { p: 9, st: 'Uniqlo', url: 'https://evil.example/x' }), 'a-short': P('Short Skirt', { ln: 0 }), 'a-slit': P('Side Slit Skirt'), 'a-none': P('Sleeveless Dress', { c: 'dress', sl: 0, nk: 2 }),
  'a-pants': P('Girls Chinos', { c: 'pants' }), 'a-nopic': P('Skirt with no photo', { imgv: '' }), 'a-off': P('Skirt from a store that is off', { st: 'Shut' }), 'a-boys': P('Boys Oxford Shirt', { w: 'boys', c: 'shirt', p: 12, pw: null, ln: undefined }), 'a-ask': P('Knit Skirt', { ln: null, col: 'black' }), 'a-bad': P('Bikini'), 'a-odd': { n: 5 }, 'b/../x': P('Odd id'),
};
const site = (rows = ROWS, floor) => ({ 'dressthemwell.com': (u) => { const c = u.searchParams.get('c'); return { rows: c === 'products' ? Object.entries(rows).map(([id, d]) => ({ id, d })) : c === 'stores' ? [['Gap', 'gap.com'], ['Uniqlo', 'uniqlo.com'], ['Shut', 'shut.example']].map(([name, h], i) => ({ id: String(i), d: { name, on: i < 2, url: 'https://www.' + h, fsNoMember: i === 1 } })) : [{ id: 'site', d: { floor } }] }; } });

test('sizes: many names for one size', () => {
  const z = (s) => W.sizesOf(s).join(' ');
  assert.equal(z('L (10/12)'), 'L 10 12'); assert.equal(z('7-8Y(130)'), '7 8'); assert.equal(z('Age12-18M(80)'), '12-18M'); assert.equal(z('12 months'), '12M'); assert.equal(z('3 YRS'), '3 3T'); assert.equal(z('3/4T'), '3T 4T'); assert.equal(z('2XL'), 'XXL'); assert.equal(z('6X/7'), '6X 7'); assert.equal(z('ONE SIZE'), 'One size'); assert.equal(z('<b>'), '');
});
test('only what the website shows, and nothing that is short of its minimum', async () => {
  const s = await signed({ route: site() });
  const b = await s.go({ v: 'wear', s: 'list' });
  assert.match(b, /Pleated &lt;b&gt;Navy/); assert.match(b, /Oxford/); assert.match(b, /Knit Skirt/);
  for (const x of ['Short Skirt', 'Slit', 'Sleeveless', 'Chinos', 'no photo', 'that is off', 'Bikini', 'Odd id', 'pics.example', 'undefined', 'NaN']) assert.ok(!b.includes(x), x);
  assert.doesNotMatch(await s.go({ v: 'wear', s: 'list', q: 'navy skirts size 7 under $10' }), /&lt;b&gt;/);
  assert.match(await s.go({ v: 'wear', s: 'list', q: 'navy skirts size 7 under $10' }), /1 style</);
  assert.match(await s.go({ v: 'wear', s: 'list', q: 'skirt', z: '10' }), /Nothing fits/, 'a sold out size does not fit');
  assert.match(await s.go({ v: 'wear', s: 'list', q: 'lingerie' }), /cannot be searched|Nothing fits/);
});
test('one piece, its outfit, the list, the family and the standard', async () => {
  const s = await signed({ route: site() });
  const o = await s.go({ v: 'wear', s: 'one', i: 'a-skirt' });
  assert.match(o, /Goes with it[\s\S]*Cotton Crew/); assert.match(o, /for less[\s\S]*School Skirt/); assert.match(o, /https:\/\/www\.gap\.com\/p\/1/); assert.doesNotMatch(o, /href="https:\/\/www\.gap/); assert.doesNotMatch(await s.go({ v: 'wear', s: 'one', i: 'a-less' }), /evil/);
  assert.match(await s.go({ v: 'wear', a: 'phwear', do: 'fam', n: 'Leah <i>', w: 'girls', z: '7', b: '15' }), /Leah &lt;i/);
  assert.match(await s.go({ v: 'wear', a: 'phwear', do: 'fam', n: 'Dov', w: 'boys', z: 'huge' }), /not understood/);
  const who = (await s.store.get('ph-wear')).fam[0].id;
  assert.match(await s.go({ v: 'wear', s: 'list', f: who }), /For Leah/); assert.doesNotMatch(await s.go({ v: 'wear', s: 'list', f: who }), /Oxford/);
  assert.match(await s.go({ v: 'wear', s: 'one', a: 'phwear', do: 'save', i: 'a-skirt', z: 'M (7/8)', who }), /Saved to Leah/);
  const l = await s.go({ v: 'wear', s: 'saved' });
  assert.match(l, /\$27\.50/); assert.match(l, /\$30\.00 more makes it free/); assert.match(l, /Leah/);
  assert.match(await s.go({ v: 'wear', a: 'phwear', do: 'std', sl: '4', ln: '3', nk: '2', un: 'on' }), /Saved\. Only/);
  assert.doesNotMatch(await s.go({ v: 'wear', s: 'list' }), /Knit Skirt|Pleated/); assert.match(await s.go({ v: 'wear', s: 'one', i: 'a-skirt' }), /does not fit your standard/);
  assert.ok(s.asked.every((u) => u.hostname !== 'dressthemwell.com' || !/leah/i.test(u.href)));
  assert.equal(s.asked.filter((u) => u.hostname === 'dressthemwell.com').length, 3, 'one reading serves every screen');
});
test('the website is off, or its minimum is higher', async () => {
  const s = await signed({});
  assert.match(await s.go({ v: 'wear' }), /not answering/); assert.match(await s.go({ v: 'wear', s: 'fam' }), /Add someone/);
  assert.doesNotMatch(await (await signed({ route: site(ROWS, { sl: 1, ln: 3, nk: 1 }) })).go({ v: 'wear', s: 'list' }), /Pleated/);
  const t = await signed({ route: site() }); await t.go({ v: 'wear' }); t.now.t += 3600000 * 0.4;
  assert.match(await t.go({ v: 'shop' }), /Dress Them Well/);
});
