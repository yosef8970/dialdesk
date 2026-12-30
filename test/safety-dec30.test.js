'use strict';
// A store order without an answer, one limit for all calls, and the
// website's wrong-PIN lock. Fakes only: nothing is bought, nothing rings.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createShop } = require('../src/shop/shop');
const { createMemoryStore } = require('../src/shop/store');
const { createWebApp } = require('../src/app');
const calls = require('../src/alertcalls');
const reminders = require('../src/reminders');

const ADDR = { first: 'Dovid', last: 'Testman', line1: '1 Main St', city: 'Brooklyn', state: 'NY', zip: '11230', phone: '7185550100' };
function shopWith(createOrder) {
  const store = createMemoryStore({ list: { address: ADDR, items: [{ id: 'a1', name: 'paper towels', qty: 1, skip: false, store: null }] } });
  const zinc = { practice: false, search: async () => [{ retailer: 'walmart', price: 2000, title: 'paper towels', url: 'https://walmart.com/1' }], createOrder, wallet: async () => ({ spendable: 90000, fee: 100, invoice: false, practice: false }), getOrder: async () => ({ status: 'order_placed' }) };
  return { store, shop: createShop({ store, zinc }) };
}

for (const [what, err] of [['a timeout', () => new DOMException('x', 'AbortError')], ['a server error', () => Object.assign(new Error('x'), { kind: 'zinc', status: 502 })], ['a store hiccup that looks like a refusal', () => Object.assign(new Error('x'), { kind: 'store', status: 429 })]]) {
  test(`order: after ${what}, it counts, and the same items are never sent again`, async () => {
    let sent = 0;
    const { shop, store } = shopWith(async () => { sent++; throw err(); });
    const p = await shop.plan();
    const r = await shop.placeOrder(p.total, 'call1');
    assert.equal(r.ok, false); assert.equal(r.why, 'unsure');
    assert.equal((await shop.spent()).orders, p.total);
    assert.equal((await shop.placeOrder((await shop.plan()).total, 'call2')).why, 'unsure');
    assert.equal(sent, 1);
    assert.equal((await shop.orders())[0].unsure, true);
    // Taken off and added again: the owner checked, and it may be ordered.
    const l = await shop.getList(); l.items = []; await shop.saveList(l);
    await shop.addItem('paper towels', 1);
    await shop.placeOrder((await shop.plan()).total, 'call3');
    assert.equal(sent, 2);
    assert.equal((await store.get('orders')).length, 2);
  });
}

test('order: a clear refusal costs nothing and may be tried again; a good order is recorded once', async () => {
  let no = true;
  const { shop, store } = shopWith(async () => { if (no) throw Object.assign(new Error('x'), { kind: 'zinc', status: 402, code: 'insufficient_funds' }); return { id: 'ord-1' }; });
  const p = await shop.plan();
  assert.equal((await shop.placeOrder(p.total, 'k')).why, 'insufficient_funds');
  assert.equal((await shop.spent()).orders, 0);
  assert.deepEqual(await store.get('orders'), []);
  no = false;
  assert.equal((await shop.placeOrder(p.total, 'k')).ok, true);
  assert.equal((await shop.spent()).orders, p.total);
  const h = await store.get('orders');
  assert.equal(h.length, 1); assert.equal(h[0].id, 'ord-1'); assert.equal(h[0].unsure, undefined);
  assert.equal((await shop.getList()).items.length, 0);
});

test('order: it is written down before it is sent', async () => {
  let seen;
  const x = shopWith(async () => { seen = await x.store.get('orders'); return { id: 'ord-1' }; });
  await x.shop.placeOrder((await x.shop.plan()).total, 'k');
  assert.equal(seen.length, 1); assert.equal(seen[0].unsure, true);
});

test('calls: 20 a month for every kind together; nothing rings when the count cannot be read', async () => {
  const t = Date.parse('2026-12-22T15:00:00Z');
  const store = createMemoryStore({ 'alertcalls:2026-12': 5, 'remcalls:2026-12': 14 });
  assert.equal(await calls.take(store, t), true);
  assert.equal(await calls.take(store, t), false);
  assert.equal(await calls.take(store, t, { reminder: true, max: 20 }), false);
  assert.equal((await calls.usedAll(store, t)).all, 20);
  assert.equal(await calls.take({ get: async () => { throw new Error('x'); } }, t), false);
  assert.ok(Math.max(...reminders.MAXES) <= calls.MAX_ALL);
  // An older saved choice of 60 or 100 comes down to 20.
  assert.equal((await reminders.settings(createMemoryStore({ remset: { on: true, max: 100 } }))).max, 20);
});

test('website: a stranger\'s wrong PINs lock only the stranger; many strangers never lock out a known owner', async () => {
  const PIN = '48291573'; let t = Date.parse('2026-12-22T15:00:00Z');
  const store = createMemoryStore();
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_PIN_HASH: require('../src/session').hashPin(PIN) }, { store, now: () => t, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  const go = (visitor, pin) => web.handle({ params: { a: 'login', pin }, cookie: '', posted: true, visitor });
  for (let i = 0; i < 5; i++) await go('bad0', '11111111');
  assert.match((await go('bad0', PIN)).body, /Too many tries\. Wait 15 minutes/);
  assert.ok((await go('owner', PIN)).setCookie, 'the owner still signs in');
  for (let v = 1; v < 4; v++) for (let i = 0; i < 5; i++) await go('bad' + v, '11111111');
  assert.match((await go('new', PIN)).body, /Wait an hour/, 'guessing from many addresses stops');
  assert.ok((await go('owner', PIN)).setCookie);
  t += 3600001;
  assert.ok((await go('new', PIN)).setCookie);
  assert.ok(![...store.m.keys()].some((k) => /bad0|owner/.test(k)), 'only a keyed hash is kept');
});
