'use strict';
// Owner 1a (Dec 24): store orders are paid from the Zinc balance. The phone
// says the balance before an order, refuses plainly when it is too low (no
// order is sent that would fail), and answers "what's my Zinc balance".
// Synthetic Zinc only; nothing real is bought.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { createShop } = require('../src/shop/shop');
const { createMemoryStore } = require('../src/shop/store');
const { rules } = require('../src/intent');

const ADDR = { first: 'Dovid', last: 'Testman', line1: '1 Main St', city: 'Brooklyn', state: 'NY', zip: '11230', phone: '7185550100' };
const LIST = { address: ADDR, items: [{ id: 'a1', name: 'grape juice', qty: 1, skip: false, store: null }] };
const LIVE = { ZINC_API_KEY: 'zn_live_fake', ACCOUNT_SID: 'ACfake', DIALDESK_CONNECT: 'on' };

async function withServer(fn, env = LIVE, wallet) {
  const srv = await startServer(env);
  if (wallet !== undefined) srv.calls.zincWallet = wallet;
  await srv.store.set('list', LIST);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) { const c = new Call(srv); c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN); return c; }

test('"what is my zinc balance" is the Zinc wallet, never the bank', () => {
  for (const w of ['what is my zinc balance', "what's my Zinc balance", 'how much money is left in zinc', 'zinc balance']) assert.equal(rules(w).do, 'zinc', w);
  assert.equal(rules('what is my balance').do, 'balance');
});

test('the order screen says the Zinc balance; a balance too low stops before any order', { timeout: 120000 }, async () => {
  await withServer(async (srv) => {
    const c = await login(srv);
    await c.press('3'); await c.press('2'); await c.press('4');
    const r = await c.press('1');
    assert.match(r.text, /Your Zinc balance is 42 dollars and 10 cents\. Place the order: 1 item, total/);
  });
  await withServer(async (srv) => {
    const c = await login(srv);
    await c.press('3'); await c.press('2'); await c.press('4');
    const r = await c.press('1');
    assert.match(r.text, /^Your Zinc balance is 1 dollar\b.*, and this order needs about .*Top up Zinc on the shopping page of your website\. Nothing was ordered\./);
    assert.equal(srv.calls.zincOrders, undefined, 'no order is sent that would fail');
  }, LIVE, 100);
});

test('the balance by voice from the welcome, and in Shopping, stores and settings, key 2', { timeout: 120000 }, async () => {
  await withServer(async (srv) => {
    let c = await login(srv);
    let r = await c.sayWords('what is my zinc balance', 0.7);
    assert.match(r.text, /^(I heard: what is my zinc balance\. )?Your Zinc balance is 42 dollars and 10 cents\. Each order also has Zinc's fee of 1 dollar\./);
    assert.doesNotMatch(r.text, /bank/i);
    c = await login(srv);
    await c.press('3'); await c.press('4');
    r = await c.press('2');
    assert.match(r.text, /^Your Zinc balance is 42 dollars and 10 cents\./);
  });
  // A practice key says so, instead of a misleading zero.
  await withServer(async (srv) => {
    const c = await login(srv);
    const r = await c.sayWords('what is my zinc balance', 0.7);
    assert.match(r.text, /Zinc is in practice mode, so nothing is really bought\. The practice wallet has 0 dollars\. Real orders need the live Zinc key on your website\./);
  }, { ...LIVE, ZINC_API_KEY: 'zn_test_fake' });
});

test('placeOrder itself refuses when the balance cannot pay (max price plus the fee)', async () => {
  let ordered = 0;
  const zinc = { practice: false, search: async () => [{ retailer: 'walmart', price: 2000, title: 'paper towels', url: 'https://walmart.com/1' }], createOrder: async () => { ordered++; return { id: 'x' }; }, wallet: async () => ({ spendable: 2100, fee: 100, invoice: false, practice: false }) };
  const shop = createShop({ store: createMemoryStore({ list: { ...LIST, items: [{ id: 'a1', name: 'paper towels', qty: 1, skip: false, store: null }] } }), zinc });
  const p = await shop.plan();
  const f = await shop.fundsFor(p);
  assert.equal(f.ok, false);
  assert.ok(f.need > 2100);
  const r = await shop.placeOrder(p.total, 'k');
  assert.equal(r.why, 'low-balance');
  assert.equal(ordered, 0);
});
