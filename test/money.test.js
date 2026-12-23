'use strict';
// The money pages (src/connectors/plaid/money.js): spending this month, a
// store, credit cards, savings, budget and warnings, bills due. Read-only,
// with a fake Plaid: no network, no keys.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const plaidLib = require('../src/connectors/plaid');
const money = require('../src/connectors/plaid/money');
const { createMemoryStore } = require('../src/shop/store');
const { sealedStore, localKeyring } = require('../src/connectors/vault');
const intent = require('../src/intent');
const parse = require('../src/connectors/alerts/parse');

const MK = 'ef'.repeat(32);
const KEYS = { PLAID_CLIENT_ID: 'test-client', PLAID_SECRET: 'test-secret-value', DIALDESK_MASTER_KEY: MK };
// A fixed "today": the 15th of this month at noon (Eastern), so "yesterday",
// "this month" and "last month" in these tests mean the same thing on every
// day of the year (they failed near a month's end, December 22).
const NOW = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15, 17); })();
const day = (n) => money.addDays(money.todayIso(NOW), n);
const thisMonth = (d) => `${money.todayIso(NOW).slice(0, 7)}-${String(d).padStart(2, '0')}`;
const lastMonth = (d) => `${money.lastMonth(NOW)}-${String(d).padStart(2, '0')}`;
const pfc = (primary, detailed = '') => ({ primary, detailed: detailed || primary });

function txs() {
  return [
    { transaction_id: 't1', account_id: 'a1', merchant_name: 'SHOPRITE #123', name: 'SHOPRITE', amount: 120.25, date: thisMonth(1), personal_finance_category: pfc('FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES') },
    { transaction_id: 't2', account_id: 'a2', merchant_name: 'Amazon', amount: 60, date: thisMonth(1), personal_finance_category: pfc('GENERAL_MERCHANDISE') },
    { transaction_id: 't3', account_id: 'a2', merchant_name: 'Best Buy', amount: 650, date: day(-1), personal_finance_category: pfc('GENERAL_MERCHANDISE') },
    { transaction_id: 't4', account_id: 'a1', name: 'Payment to card', amount: 300, date: thisMonth(1), personal_finance_category: pfc('LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') },
    { transaction_id: 't5', account_id: 'a1', name: 'Payroll', amount: -2000, date: thisMonth(1), personal_finance_category: pfc('INCOME') },
    { transaction_id: 't6', account_id: 'a1', merchant_name: 'Verizon', amount: 85, date: money.addDays(day(3), -60), personal_finance_category: pfc('RENT_AND_UTILITIES') },
    { transaction_id: 't7', account_id: 'a1', merchant_name: 'Verizon', amount: 85, date: money.addDays(day(3), -30), personal_finance_category: pfc('RENT_AND_UTILITIES') },
    { transaction_id: 't8', account_id: 'a1', merchant_name: 'ShopRite', amount: 99.75, date: lastMonth(2), personal_finance_category: pfc('FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES') },
  ];
}
function fakePlaid(seen = []) {
  return async (url, init = {}) => {
    const u = String(url);
    const host = /^https:\/\/(sandbox|production)\.plaid\.com(\/.*)$/.exec(u);
    if (!host) throw new Error('unexpected fetch ' + u);
    const body = JSON.parse(init.body || '{}');
    seen.push(host[2]);
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    switch (host[2]) {
      case '/sandbox/public_token/create': return ok({ public_token: 'public-sandbox-1' });
      case '/item/public_token/exchange': return ok({ access_token: 'access-sandbox-SECRET', item_id: 'item-' + body.public_token });
      case '/accounts/get': return ok({ accounts: [
        { account_id: 'a1', name: 'Checking', mask: '0000', type: 'depository', subtype: 'checking', balances: { available: 75, current: 80 } },
        { account_id: 's1', name: 'Savings', mask: '1111', type: 'depository', subtype: 'savings', balances: { available: 1000, current: 1000 } },
        { account_id: 's2', name: 'Savings 2', mask: '2222', type: 'depository', subtype: 'savings', balances: { available: null, current: 250.25 } },
        { account_id: 'a2', name: 'Card', mask: '3333', type: 'credit', subtype: 'credit card', balances: { available: 100, current: 1900 } },
        { account_id: 'a3', name: 'Card 2', mask: '4444', type: 'credit', subtype: 'credit card', balances: { available: 4500, current: 500 } },
      ] });
      case '/transactions/sync': return ok(body.cursor ? { added: [], modified: [], removed: [{ transaction_id: 't2' }], next_cursor: 'c2', has_more: false } : { added: txs(), next_cursor: 'c1', has_more: false });
      case '/item/remove': return ok({ removed: true });
      default: return { ok: false, status: 400, json: async () => ({ error_code: 'NOT_ALLOWED' }) };
    }
  };
}

test('spoken money questions go to their own page', () => {
  const r = (q) => intent.rules(q);
  assert.deepEqual(r('how much do i owe on my credit cards'), { do: 'balance', part: 'cards' });
  assert.deepEqual(r('what is the balance on these 2 credit cards'), { do: 'balance', part: 'cards' });
  assert.deepEqual(r('how much money do i have in my savings accounts combined'), { do: 'balance', part: 'savings' });
  assert.deepEqual(r('how much did i spend at shoprite'), { do: 'balance', part: 'store', store: 'shoprite' });
  assert.deepEqual(r('how much did i spend this month'), { do: 'balance', part: 'spend' });
  assert.deepEqual(r('how much did i spend on groceries'), { do: 'balance', part: 'cat', cat: 'g' });
  assert.deepEqual(r('what bills are due'), { do: 'balance', part: 'bills' });
  assert.deepEqual(r('how much is left in my budget'), { do: 'balance', part: 'budget' });
  assert.deepEqual(r("what's my balance"), { do: 'balance' });
});

test('charges are kept as numbers, sealed and packed; card payments and income are not spending', async () => {
  const raw = createMemoryStore();
  const store = sealedStore(raw, localKeyring(MK), { sealedKeys: ['secrets', 'banks', 'banktx', 'moneyset'] });
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid() });
  const t = await plaid.sandboxToken();
  await plaidLib.addBank({ plaid, store, publicToken: t.publicToken, name: 'Test' });
  await plaidLib.bankSummary({ plaid, store, now: () => NOW });
  assert.doesNotMatch(JSON.stringify(await raw.get('banktx')), /ShopRite|SHOPRITE|Best Buy/i, 'saved only encrypted');
  let l = await money.loadTx(store);
  assert.equal(l.length, 8);
  assert.equal(l.find((x) => x[3] === 'ShopRite')[2], 'g');
  const sp = money.spendSay(l, NOW);
  assert.match(sp, /you spent 830 dollars in all\. Most of it on: stores and online shopping, 710 dollars\. groceries, 120 dollars\./);
  assert.doesNotMatch(sp, /2,000|300 dollars/);
  // A removed charge (a pending one the bank posted) is dropped.
  await plaidLib.bankSummary({ plaid, store, now: () => NOW, force: true });
  l = await money.loadTx(store);
  assert.equal(l.length, 7);
  // Unlink: its charges go too.
  const b = await plaidLib.savedBanks(store);
  await plaidLib.removeBank({ plaid, store, id: b.items[0].id });
  assert.equal((await money.loadTx(store)).length, 0);
});

test('cards, savings, a store, budget, warnings, bills', () => {
  const acct = { a1: { type: 'depository', m4: '0000' }, a2: { type: 'credit', m4: '3333' } };
  const l = money.mergeTx([], { added: txs() }, acct, 'b1', money.todayIso(NOW));
  const nums = [
    { type: 'depository', sub: 'checking', m4: '0000', av: 75, cur: 80, usd: 1 },
    { type: 'depository', sub: 'savings', m4: '1111', av: 1000, cur: 1000, usd: 1 },
    { type: 'depository', sub: 'savings', m4: '2222', av: null, cur: 250.25, usd: 1 },
    { type: 'credit', sub: 'credit card', m4: '3333', av: 100, cur: 1900, usd: 1 },
    { type: 'credit', sub: 'credit card', m4: '4444', av: 4500, cur: 500, usd: 1 },
  ];
  assert.match(money.cardsSay(nums), /^You owe 2,400 dollars on your 2 credit cards together\. Card ending in 3 3 3 3: you owe 1,900 dollars, 100 dollars of credit left\. Card ending in 4 4 4 4: you owe 500 dollars/);
  assert.match(money.savingsSay(nums), /^Your 2 savings accounts together have 1,250 dollars and 25 cents\./);
  const st = money.storeSay(l, 'shop rite', NOW);
  assert.match(st.text, /^This month at ShopRite, you spent 120 dollars and 25 cents, [A-Z]/);
  assert.match(st.text, /dollars and 75 cents\.$/);
  assert.equal(money.storeSay(l, 'costco', NOW).found, false);
  const set = { budget: 80000, low: 10000, big: 50000 };
  assert.match(money.budgetSay(set, l, NOW), /^Your monthly budget is 800 dollars\. You spent 830 dollars, which is 30 dollars over the budget/);
  const w = money.warnings(set, nums, l, NOW).join(' ');
  assert.match(w, /Your checking ending in 0 0 0 0 is low: 75 dollars\./);
  assert.match(w, /credit card ending in 3 3 3 3 is close to its limit/);
  assert.match(w, /A big charge: Best Buy, 650 dollars, yesterday\./);
  assert.match(w, /30 dollars over your monthly budget/);
  assert.doesNotMatch(w, /4 4 4 4/);
  // Bills: from a checked bill email, and a charge that comes every month.
  const sent = NOW - 86400000;
  const bill = parse.parseAlert({ from: 'PSE&G <alerts@pseg.com>', fromAddr: 'alerts@pseg.com', subject: 'Your bill is ready', text: `Amount due $112.40. Due date ${day(2).slice(5).replace('-', '/')}`, date: sent, auth: 'dkim=pass header.d=pseg.com' });
  assert.equal(bill.b.co, 'PSE&G');
  assert.equal(bill.b.a, 11240);
  const bs = money.billsSay([bill], l, NOW);
  assert.match(bs, /^From your email, 1 bill: PSE&G, 112 dollars and 40 cents, due /);
  assert.match(bs, /Verizon, about 85 dollars, around /);
  assert.match(money.warnings(set, nums, l, NOW, [bill]).join(' '), /The PSE&G bill of 112 dollars and 40 cents is due /);
  const paid = parse.parseAlert({ from: 'PSE&G <alerts@pseg.com>', fromAddr: 'alerts@pseg.com', subject: 'Thank you for your payment', text: 'We received your payment of $112.40.', date: NOW, auth: 'dkim=pass header.d=pseg.com' });
  assert.match(money.billsSay([bill, paid], l, NOW), /Paid, as the company emailed: PSE&G\./);
});

async function withServer(fn, env = {}) {
  const seen = [];
  const srv = await startServer({ ...KEYS, ...env }, { now: () => NOW, wrapFetch: (inner) => async (u, i) => (/plaid\.com/.test(String(u)) ? fakePlaid(seen)(u, i) : inner(u, i)) });
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  c.autoStepUp = false;
  await c.dial();
  await c.press(PIN);
  return c;
}
async function linkBank(srv) {
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid() });
  const t = await plaid.sandboxToken();
  await plaidLib.addBank({ plaid, store: srv.store, publicToken: t.publicToken, name: t.name });
}
const after = async (c, r) => (/One moment[^.]*\.\s*$/.test(r.text) ? c.post(c.next, {}) : r);
// Star until the Money menu, then a group: 1 balances, 2 spending, 3 bills and budget.
async function moneyGroup(c, k) {
  let r;
  for (let i = 0; i < 8; i++) { r = await c.press('*'); if (/^Money\./.test(r.text)) break; }
  assert.match(r.text, /^Money\./, 'star reaches the Money menu');
  r = await after(c, await c.press(k));
  // Star back to Money can come back to a screen saved before the PIN
  // (the step-up time is not in it), so the PIN may be asked again.
  if (/confirmation PIN/.test(r.text)) r = await after(c, await c.press(PIN));
  return r;
}

test('by phone: warnings first, then spending, cards, savings, budget set by keypad, bills', () => withServer(async (srv) => {
  await linkBank(srv);
  const c = await login(srv);
  await c.press('7');
  await c.press('1');
  let r = await after(c, await c.press(PIN));
  assert.match(r.text, /Cash: 1,325 dollars and 25 cents in 3 accounts\./);
  assert.match(r.text, /3 warnings: Your checking ending in 0 0 0 0 is low: 75 dollars\./);
  // Spending and recent activity (Money 2): this month, then one store.
  r = await moneyGroup(c, '2');
  assert.match(r.text, /Spending and recent activity\. For this month's spending, press 1\./);
  r = await after(c, await c.press('1'));
  assert.match(r.text, /^So far this month, .* you spent /);
  assert.match(r.text, /Press 1 by category, 2 last month, 3 one store, or 4 the last 3 months\. 0 for more choices, star goes back\./);
  r = await c.press('3');
  assert.match(r.text, /Say the store's name/);
  r = await c.sayWords('shoprite');
  assert.match(r.text, /^This month at ShopRite, you spent 120 dollars and 25 cents/);
  // Bills and budget (Money 3): 3 credit cards.
  r = await moneyGroup(c, '3');
  assert.match(r.text, /Bills and budget\. For bills coming up, press 1\./);
  r = await after(c, await c.press('3'));
  assert.match(r.text, /^Credit cards\. You owe 2,400 dollars on your 2 cards together\. First Platypus Bank \(test\) card ending in 3 3 3 3: the due date is not known\. The balance now is 1,900 dollars, with 100 dollars of credit/);
  // Balances (Money 1): every account, checking and savings.
  r = await moneyGroup(c, '1');
  r = await after(c, await c.press('1'));
  assert.match(r.text, /^Checking: .*checking account ending in 0 0 0 0: 75 dollars available\. Savings: 1,250 dollars and 25 cents in 2 savings accounts, /);
  // The budget (Money 3, then 2).
  r = await moneyGroup(c, '3');
  r = await after(c, await c.press('2'));
  assert.match(r.text, /^You do not have a plan for each kind of spending yet\./);
  assert.match(r.text, /Warnings: Your checking ending in 0 0 0 0 is low/);
  r = await c.press('6');
  assert.match(r.text, /^Enter your monthly total in whole dollars, then press pound\./);
  r = await c.press('2000#');
  assert.match(r.text, /^The monthly total is now 2,000 dollars\./);
  assert.equal((await money.settings(srv.store)).budget, 200000);
  r = await c.press('7');
  assert.match(r.text, /To change the low balance warning, press 1\./);
  r = await c.press('1');
  r = await c.press('0#');
  assert.match(r.text, /^The low balance warning is now off\./);
  // Bills coming up (Money 3, then 1).
  r = await moneyGroup(c, '3');
  r = await after(c, await c.press('1'));
  assert.match(r.text, /Verizon, about 85 dollars/);
  assert.doesNotMatch(JSON.stringify(srv.logs), /access-sandbox|test-secret-value|ShopRite|Best Buy|2,400/);
}, { DIALDESK_CONCIERGE: '' }));

test('by voice: "how much do I owe on my credit cards" goes to the cards page after the PIN', () => withServer(async (srv) => {
  await linkBank(srv);
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('how much do i owe on my credit cards');
  assert.match(r.text, /Bank balances are private/);
  r = await after(c, await c.press(PIN));
  assert.match(r.text, /You owe 2,400 dollars on your 2 cards together\./);
  const c2 = await login(srv);
  await c2.press('8');
  r = await after(c2, await c2.sayWords('how much did i spend at shoprite'));
  if (/private/.test(r.text)) r = await after(c2, await c2.press(PIN));
  assert.match(r.text, /This month at ShopRite/);
}));

// The owner asked for more money choices (Dec 21): recent activity with
// deposits, pending, biggest and find by amount; subscriptions; money in
// and out; on track; months, weeks and by card; and by voice.
test('by phone: more money choices, and the new spoken requests', () => withServer(async (srv) => {
  await linkBank(srv);
  const c = await login(srv);
  await c.press('7');
  await c.press('2');
  let r = await after(c, await c.press(PIN));
  assert.match(r.text, /To ask a question about your money, press 4\./);
  // Recent activity (spending and recent activity, 2); 6 and 7 are on 0.
  r = await after(c, await c.press('2'));
  assert.match(r.text, /^Recent activity: /);
  assert.match(r.text, /2 money that came in/);
  assert.match(r.text, /0 for more choices/);
  r = await c.press('2');
  assert.match(r.text, /^So far in \w+, 2,000 dollars came in, in 1 deposit\. Pay and other income: 2,000 dollars\./);
  r = await c.press('4');
  assert.match(r.text, /^The biggest charges in \w+: Best Buy, 650 dollars/);
  r = await c.press('0');
  assert.match(r.text, /^More choices\. Press 6 to find a charge by its amount, or 7 for one store\./);
  r = await c.press('6');
  assert.match(r.text, /^Enter the amount in whole dollars/);
  r = await c.press('120#');
  assert.match(r.text, /^Charges of about 120 dollars: Shoprite, 120 dollars and 25 cents|^Charges of about 120 dollars: ShopRite, 120 dollars and 25 cents/i);
  r = await c.press('*');
  assert.match(r.text, /Spending and recent activity\. For this month's spending, press 1\./, 'star: back to spending and recent activity');
  // Bills (bills and budget, 1), then 1 the charges that come back each month.
  r = await moneyGroup(c, '3');
  r = await after(c, await c.press('1'));
  r = await c.press('1');
  assert.match(r.text, /Verizon, 85 dollars/);
  assert.match(r.text, /a month in all/);
  // More spending choices: 0 at spending and recent activity.
  r = await moneyGroup(c, '2');
  r = await c.press('0');
  assert.match(r.text, /^More choices\. Press 1 for money in and out this month/);
  r = await c.press('1');
  assert.match(r.text, /pay and other income, 2,000 dollars\. Spending, /);
  r = await c.press('3');
  assert.match(r.text, /^You are spending about .* a day this month\. At this pace/);
  r = await c.press('2');
  assert.match(r.text, /^Checking: .*checking account ending in 0 0 0 0: 75 dollars available\./);
  // By card: this month's spending, then 7 (said on 0 there).
  r = await moneyGroup(c, '2');
  r = await after(c, await c.press('1'));
  r = await c.press('7');
  assert.match(r.text, /^This month, by card and account: /);
  assert.doesNotMatch(JSON.stringify(srv.logs), /access-sandbox|test-secret-value|ShopRite|Best Buy|2,000/);
}, { DIALDESK_CONCIERGE: '' }));

test('money pages: income is not spending; amounts, pending, subscriptions, weeks', () => {
  const now = NOW;
  const today = money.todayIso(now);
  const acct = { a1: { type: 'depository', m4: '0000' }, a2: { type: 'credit', m4: '3333' } };
  const list = money.mergeTx([], { added: txs() }, acct, 'b1', today);
  assert.equal(list.find((x) => x[3] === 'Payroll')[2], 'i');
  assert.doesNotMatch(money.spendSay(list, now), /2,000/);
  assert.match(money.amountSay(list, now, 8500), /Verizon, 85 dollars/);
  assert.match(money.amountSay(list, now, 999900), /^I found no charge of about 9,999 dollars/);
  assert.equal(money.pendingSay(list, now), 'No charges are pending right now.');
  assert.match(money.subsSay(list, now), /^1 charge comes back every month, about 85 dollars a month in all: Verizon, 85 dollars/);
  assert.match(money.weeksSay(list, now), /^In the last 7 days you spent /);
  assert.match(money.monthsSay(list, now), /Spending by month: |only this month/);
  const p0 = money.recentSay(list, now, 0, 3);
  assert.equal(p0.more, true);
  assert.match(money.recentSay(list, now, 5, 3).text, /^That is all the activity/);
});

// December 21: the budget by category by phone: make a plan, change one
// category by saying it, move money between categories, rollover, 50/30/20,
// and spending in one category.
test('by phone: a plan for every category, change one, move money, rollover, one category', () => withServer(async (srv) => {
  await linkBank(srv);
  const c = await login(srv);
  c.classic = false;
  await c.press('7');
  await c.press('3');
  let r = await after(c, await c.press(PIN));
  assert.match(r.text, /For your budget, press 2\./);
  r = await after(c, await c.press('2'));
  assert.match(r.text, /^You do not have a plan for each kind of spending yet\./);
  r = await c.press('3');
  assert.match(r.text, /^Here is a plan from your last full month: .*groceries, 100 dollars/);
  r = await c.press('1');
  assert.match(r.text, /^Saved\. Your plan is now [\d,]+ dollars a month in \d+ categories\./);
  r = await c.press('4');
  assert.match(r.text, /^Which category\? Say it, like groceries, hardware or restaurants\./);
  r = await c.sayWords('groceries');
  assert.match(r.text, /^Groceries\. Enter how many dollars a month/);
  r = await c.press('150#');
  assert.match(r.text, /^Groceries is now 150 dollars a month\./);
  r = await c.press('2');
  assert.match(r.text, /Which category should the money come from\?/);
  r = await c.sayWords('groceries');
  assert.match(r.text, /^From groceries\. Which category should it go to\?/);
  r = await c.sayWords('hardware');
  assert.match(r.text, /^To hardware and home repair\. How many dollars\?/);
  r = await c.press('20#');
  assert.match(r.text, /^Move 20 dollars from groceries to hardware and home repair in this month's plan\? To confirm, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Done\. Groceries: 120 dollars of 130 dollars \(20 dollars moved out\)\. 10 dollars left\. Hardware and home repair: 0 dollars of 20 dollars \(20 dollars moved in\)\. 20 dollars left\. No money moved between your accounts/);
  r = await c.press('8');
  assert.match(r.text, /^Done\. Each month now starts with just the plan\./);
  assert.match(r.text, /For more choices, like past months, your own categories, your monthly total and warnings, press 9\./);
  r = await c.press('9');
  assert.match(r.text, /^More budget choices\. For past months, to hear them or change them, press 1\. To organize the categories your own way, press 2\. To set your monthly total, press 6\. For warnings, press 7\. Money left in a category does not go on to next month\. To turn that on, press 8\. For the 50, 30, 20 check, press 9\./);
  r = await c.press('9');
  assert.match(r.text, /A common guide is 50 percent needs/);
  r = await c.press('1');
  assert.match(r.text, /^Groceries: 120 dollars of 130 dollars/);
  // One category: this month's spending (Money 2, then 1), then 9, on a new call.
  const c2 = await login(srv);
  c2.classic = false;
  await c2.press('7');
  await c2.press('2');
  r = await after(c2, await c2.press(PIN));
  r = await after(c2, await c2.press('1'));
  r = await c2.press('9');
  r = await c2.sayWords('groceries');
  assert.match(r.text, /^Groceries: 120 dollars so far this month, and 100 dollars in \w+\. Most at ShopRite/);
  assert.doesNotMatch(JSON.stringify(srv.logs), /ShopRite|groceries/);
}, { DIALDESK_CONCIERGE: '' }));

// December 22: more budget choices. Past months, heard and changed (that
// month's plan, one charge's category), and your own organization: one
// category counted as another, one left out, a store always in one, undo.
test('by phone: budget past months and your own categories', () => withServer(async (srv) => {
  await linkBank(srv);
  const c = await login(srv);
  await c.press('7');
  await c.press('3');
  let r = await after(c, await c.press(PIN));
  assert.match(r.text, /For your budget, press 2\./);
  r = await after(c, await c.press('2'));
  assert.match(r.text, /For more choices, like past months, your own categories, your monthly total and warnings, press 9\./);
  r = await c.press('9');
  assert.match(r.text, /^More budget choices\. For past months, to hear them or change them, press 1\. To organize the categories your own way, press 2\./);
  r = await c.press('1');
  assert.match(r.text, /^Which month\? For last month, press 1\./);
  r = await c.press('1');
  const lm = money.monthNameOf(money.lastMonth(NOW));
  assert.match(r.text, new RegExp(`^${lm}: you spent 185 dollars\\. Groceries: 100 dollars spent, with nothing planned\\.`));
  assert.match(r.text, /To change that month's plan for one category, press 2\./);
  r = await c.press('2');
  r = await c.sayWords('groceries');
  assert.match(r.text, new RegExp(`^Groceries in ${lm}\\. Enter how many dollars were planned for that month`));
  r = await c.press('120#');
  assert.match(r.text, new RegExp(`^Saved\\. Groceries in ${lm} now had a plan of 120 dollars\\. Your plan for other months did not change\\. ${lm}: you spent 185 dollars, with a plan of 120 dollars, as you changed it for that month\\. That is 65 dollars over\\. Groceries: 100 dollars of 120 dollars\\. 20 dollars left over\\.`));
  assert.deepEqual(Object.keys((await require('../src/connectors/plaid/budget').load(srv.store)).plan), [], 'this month\'s plan did not change');
  r = await c.press('3');
  assert.match(r.text, new RegExp(`^The biggest charges in ${lm}\\. To change one, press its number\\. 1\\. ShopRite, 99 dollars and 75 cents, .*now in groceries\\. 2\\. Verizon, 85 dollars, .*now in gas, electric and water`, 'i'));
  r = await c.press('1');
  assert.match(r.text, /^ShopRite, 99 dollars and 75 cents\. Which category should it be in\?/);
  r = await c.sayWords('hardware');
  assert.match(r.text, /^Done\. ShopRite is now in hardware and home repair\. /);
  assert.match(r.text, /Hardware and home repair: 100 dollars spent, with nothing planned\./);
  r = await c.press('*');
  assert.match(r.text, /^Which month\?/, 'star: one step back');
  r = await c.press('*');
  assert.match(r.text, /^You do not have a plan for each kind of spending yet\./);
  r = await c.press('9');
  r = await c.press('2');
  assert.match(r.text, /^Your own categories\. To count one category as another, like restaurants as groceries, press 1\./);
  r = await c.press('1');
  r = await c.sayWords('utilities');
  assert.match(r.text, /Count it as which category\?/);
  r = await c.sayWords('groceries');
  assert.match(r.text, /^Done\. Gas, electric and water now counts as groceries, in the budget, spending and questions, past months too\./);
  r = await c.press('2');
  r = await c.sayWords('shopping');
  assert.match(r.text, /^Done\. \w.* is left out of the budget\. You still hear it in spending\./);
  r = await c.press('3');
  assert.match(r.text, /^Say the store's name/);
  r = await c.sayWords('best buy');
  assert.match(r.text, /^Best Buy\. Which category should it always be in\?/);
  r = await c.sayWords('hardware');
  assert.match(r.text, /^Done\. Every charge at Best Buy is now in hardware and home repair, past ones too\./);
  r = await c.press('4');
  assert.match(r.text, /Counted as another category: gas, electric and water as groceries\. Left out of the budget: .*\. 1 store is always put in a category you chose \(the list is on your website\)\. 1 charge was moved to another category by you\. You changed the plan for /);
  r = await c.press('6');
  assert.match(r.text, /To do it, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Done\. Your categories are back the way the banks sort them\./);
  r = await c.press('4');
  assert.match(r.text, /You have not changed anything yet\./);
  assert.doesNotMatch(JSON.stringify(srv.logs), /ShopRite|Best Buy|groceries|hardware/i);
}, { DIALDESK_CONCIERGE: '' }));
