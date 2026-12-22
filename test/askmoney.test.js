'use strict';
// Questions about your money in your own words (December 22). Claude only
// plans the search; the counting is done here, so every number is exact.
const test = require('node:test');
const assert = require('node:assert/strict');
const ask = require('../src/connectors/plaid/askmoney');
const { startServer, Call, PIN } = require('./sim');
const plaidLib = require('../src/connectors/plaid');
const money = require('../src/connectors/plaid/money');

const today = '2026-12-22';
let n = 0;
const tx = (d, c, k, name, m4 = '4321', fl = 'c', bank = 'Chase') => [d, c, k, name, m4, fl, `id${n++}`, bank];
const txs = [
  tx('2026-12-21', 4510, 'g', 'Evergreen Kosher Market'),
  tx('2026-12-18', 2390, 'g', 'Evergreen Kosher Market'),
  tx('2026-12-17', 4210, 's', 'Amazon'),
  tx('2026-12-15', 6120, 'g', 'Evergreen Kosher Market'),
  tx('2026-12-14', 1800, 'r', 'Pizza Den'),
  tx('2026-12-10', -1500, 'g', 'Evergreen Kosher Market'),
  tx('2026-12-09', 2999, 's', 'Amazon Marketplace'),
  tx('2026-12-07', 55000, 'x', 'Payment Thank You'),
  tx('2026-12-07', 9840, 'g', 'Evergreen Kosher Market'),
  tx('2026-12-01', -180000, 'i', 'Acme Payroll', '5678', '', 'Santander Bank'),
  tx('2026-11-20', 7700, 'g', 'Evergreen Kosher Market'),
  tx('2026-11-03', 1999, 's', 'Amazon'),
].sort((a, b) => (a[0] < b[0] ? 1 : -1));
const nums = [
  { type: 'depository', sub: 'checking', m4: '5678', av: 900, cur: 900, usd: 1, bk: 'Santander Bank' },
  { type: 'depository', sub: 'cd', m4: '2222', av: null, cur: 10000, usd: 1, bk: 'Santander Bank' },
  { type: 'credit', sub: 'credit card', m4: '4321', av: 3800, cur: 1200, usd: 1, bk: 'Chase' },
];
const ctx = ask.context(txs, nums, today);
const Q = (q) => ({ op: 'spent', stores: [], categories: [], accounts: [], from: null, to: null, label: '', ...q });
const say = (queries, cannot = null) => ask.answer(ask.clean({ cannot, queries }, ctx), { txs, nums, today });

test('the facts Claude gets: store names, categories, accounts by last 4 digits, the dates covered', () => {
  assert.match(ctx.text, /Today is Tuesday, December 22, 2026-12-22\./);
  assert.match(ctx.text, /Saved charges cover 2026-11-03 to 2026-12-22\./);
  assert.match(ctx.text, /a1: Santander Bank chk ending 5678\na2: Santander Bank cd ending 2222\na3: Chase card ending 4321/);
  assert.match(ctx.text, /Evergreen Kosher Market\nAmazon/);
  assert.doesNotMatch(ctx.text, /access|token|password/i);
});

test('how much did I spend at Evergreen last week: exact, with each charge', () => {
  const a = say([Q({ stores: ['Evergreen Kosher Market'], from: '2026-12-13', to: '2026-12-19', label: 'at Evergreen last week' })]);
  assert.equal(a, 'At Evergreen last week (Sunday, December 13 to Saturday, December 19), you spent 85 dollars and 10 cents in 2 charges. Evergreen Kosher Market, 23 dollars and 90 cents, Friday, December 18, on your card ending in 4 3 2 1. Evergreen Kosher Market, 61 dollars and 20 cents, Tuesday, December 15, on your card ending in 4 3 2 1.');
});

test('a refund comes off; card payments and pay are never spending', () => {
  const a = say([Q({ stores: ['Evergreen Kosher Market'], from: '2026-12-01', to: '2026-12-22', label: 'at Evergreen this month' })]);
  assert.match(a, /you spent 213 dollars and 60 cents in 5 charges\./);
  const all = say([Q({ from: '2026-12-01', to: '2026-12-22', label: 'this month' })]);
  assert.match(all, /you spent 303 dollars and 69 cents in 8 charges\./);
});

test('when was my last Amazon order: both Amazon names, newest first', () => {
  const a = say([Q({ op: 'last', stores: ['Amazon', 'Amazon Marketplace'], label: 'at Amazon' })]);
  assert.equal(a, 'The last one at Amazon: Amazon, 42 dollars and 10 cents, Thursday, December 17, on your card ending in 4 3 2 1.');
});

test('food this month: groceries, restaurants and coffee together; top stores; by month', () => {
  assert.match(say([Q({ categories: ['g', 'r', 'cf'], from: '2026-12-01', to: '2026-12-22', label: 'on food this month' })]), /^On food this month \(Tuesday, December 1 to today\), you spent 231 dollars and 60 cents in 6 charges\.$/);
  assert.match(say([Q({ op: 'top_stores', from: '2026-12-01', to: '2026-12-31', label: 'in December' })]), /^Where you spent the most in December \(Tuesday, December 1 to Thursday, December 31\): Evergreen Kosher Market, 213 dollars and 60 cents\. Amazon Marketplace|Evergreen Kosher Market, 213 dollars and 60 cents\. Amazon, 42 dollars and 10 cents\./);
  assert.match(say([Q({ op: 'per_month', stores: ['Evergreen Kosher Market'], label: 'at Evergreen' })]), /At Evergreen, by month: November, 77 dollars\. December, 213 dollars and 60 cents\./);
});

test('a store that is not there is said, never replaced by every store', () => {
  const a = say([Q({ stores: ['Evergreen Pharmacy'], from: '2026-12-01', to: '2026-12-22', label: 'at Evergreen Pharmacy' })]);
  assert.equal(a, 'I found no store called Evergreen Pharmacy in your bank activity.');
});

test('balances: one bank by an account id; dates before the saved charges are said', () => {
  assert.match(say([Q({ op: 'balance', accounts: ['a1', 'a2'] })]), /^At Santander Bank you have 2 accounts\./);
  assert.match(say([Q({ op: 'spent', stores: ['Amazon'], from: '2026-09-01', to: '2026-09-30', label: 'at Amazon in September' })]), /I only have your bank activity from Tuesday, November 3 on/);
  assert.equal(say([], 'That is not about your accounts.'), 'That is not about your accounts.');
});

test('by phone: money menu 9, say the question, hear the exact answer; 5 repeats it', async () => {
  const MK = 'ef'.repeat(32);
  const NOW = Date.parse('2026-12-22T17:00:00Z');
  const fake = async (url, init = {}) => {
    const p = new URL(String(url)).pathname;
    const body = JSON.parse(init.body || '{}');
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (p === '/item/public_token/exchange') return ok({ access_token: `access-${body.public_token}`, item_id: 'item-1' });
    if (p === '/accounts/get') return ok({ accounts: [{ account_id: 'k1', mask: '4321', type: 'credit', subtype: 'credit card', balances: { available: 3800, current: 1200 } }] });
    if (p === '/transactions/sync') return ok({ added: [{ account_id: 'k1', transaction_id: 't1', date: '2026-12-18', amount: 23.9, merchant_name: 'Evergreen Kosher Market', personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_GROCERIES' } }, { account_id: 'k1', transaction_id: 't2', date: '2026-12-15', amount: 61.2, merchant_name: 'Evergreen Kosher Market', personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_GROCERIES' } }], modified: [], removed: [], next_cursor: 'c1', has_more: false });
    return { ok: false, status: 400, json: async () => ({ error_code: 'NOT_ALLOWED' }) };
  };
  const srv = await startServer({ PLAID_CLIENT_ID: 'c', PLAID_SECRET: 's', DIALDESK_MASTER_KEY: MK }, { now: () => NOW, wrapFetch: (inner) => async (u, i) => (/plaid\.com/.test(String(u)) ? fake(u, i) : inner(u, i)) });
  try {
    const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fake });
    await plaidLib.addBank({ plaid, store: srv.store, publicToken: 'chase', name: 'Chase', now: () => NOW });
    srv.calls.moneyPlan = { cannot: null, queries: [{ op: 'spent', stores: ['Evergreen Kosher Market'], categories: [], accounts: [], from: '2026-12-13', to: '2026-12-19', label: 'at Evergreen last week' }] };
    const c = new Call(srv);
    c.classic = false;
    c.autoStepUp = true;
    await c.dial();
    await c.press(PIN);
    await c.press('7');
    let r = await c.press('1');
    if (/One moment/.test(r.text)) r = await c.post(c.next, {});
    assert.match(r.text, /or 9 to ask a question\./);
    r = await c.press('9');
    assert.match(r.text, /Ask your question about your money after the tone/);
    r = await c.sayWords('how much did I spend in ever green last week');
    assert.match(r.text, /^One moment, I am looking\. At Evergreen last week \(Sunday, December 13 to Saturday, December 19\), you spent 85 dollars and 10 cents in 2 charges\./);
    const sent = JSON.stringify(srv.calls.moneyAsks[0]);
    assert.match(sent, /how much did I spend in ever green last week/);
    assert.doesNotMatch(sent, /access-chase|fake-key/, 'no bank token goes to Claude');
    r = await c.press('5');
    assert.match(r.text, /you spent 85 dollars and 10 cents/);
    r = await c.press('*');
    assert.match(r.text, /Press 1 for accounts by type, 2 bank by bank, 3 credit cards, 4 spending, 6 activity, 7 budget, 8 bills, or 9 to ask a question\./);
  } finally { await srv.close(); }
});
