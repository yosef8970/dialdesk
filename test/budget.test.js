'use strict';
// The budget by category (src/connectors/plaid/budget.js), asked for on
// December 21: hear spending by category (groceries, hardware...), a plan
// for every category, move money that is left in one category to another,
// rollover, and the 50/30/20 check. Read-only: "moving" changes only the
// plan's numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const money = require('../src/connectors/plaid/money');
const budget = require('../src/connectors/plaid/budget');
const intent = require('../src/intent');
const { createMemoryStore } = require('../src/shop/store');

const NOW = Date.parse('2026-12-21T17:00:00Z');
// [date, cents, kind, store, last 4, flags, id, bank]
let n = 0;
const tx = (date, dollars, kind, store = 'A Store') => [date, Math.round(dollars * 100), kind, store, '1234', '', `id${n++}`, 'bk'];
function history() {
  const l = [];
  for (const m of ['2026-09', '2026-10', '2026-11']) {
    l.push(tx(`${m}-02`, 400, 'g', 'ShopRite'), tx(`${m}-16`, 395, 'g', 'Evergreen'));
    l.push(tx(`${m}-05`, 120, 'r', 'Pizza Place'), tx(`${m}-20`, 64, 'r', 'Grill'));
    l.push(tx(`${m}-09`, 55, 'hw', 'Home Depot'));
    l.push(tx(`${m}-01`, 2000, 'hs', 'Landlord'));
    l.push(tx(`${m}-03`, -3500, 'i', 'Payroll'), tx(`${m}-04`, 800, 'x', 'Card payment'));
  }
  // December so far: groceries over, restaurants light.
  l.push(tx('2026-12-02', 600, 'g', 'ShopRite'), tx('2026-12-15', 350, 'g', 'Evergreen'));
  l.push(tx('2026-12-06', 40, 'r', 'Pizza Place'));
  l.push(tx('2026-12-10', 30, 'hw', "Lowe's"));
  l.push(tx('2026-12-01', 2000, 'hs', 'Landlord'));
  l.push(tx('2026-12-03', -3500, 'i', 'Payroll'));
  l.push(tx('2026-12-12', 80, 's', 'Ace Hardware'));
  return l;
}

test('categories: Plaid detailed kinds and store names give groceries, hardware, clothing, pharmacy and more', () => {
  const k = (primary, detailed, name = '') => money.kindOf({ personal_finance_category: { primary, detailed }, merchant_name: name });
  assert.equal(k('FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES'), 'g');
  assert.equal(k('FOOD_AND_DRINK', 'FOOD_AND_DRINK_COFFEE'), 'cf');
  assert.equal(k('HOME_IMPROVEMENT', 'HOME_IMPROVEMENT_HARDWARE'), 'hw');
  assert.equal(k('GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_SUPERSTORES', 'The Home Depot'), 'hw');
  assert.equal(k('GENERAL_MERCHANDISE', 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES'), 'c');
  assert.equal(k('MEDICAL', 'MEDICAL_PHARMACIES_AND_SUPPLEMENTS'), 'ph');
  assert.equal(k('RENT_AND_UTILITIES', 'RENT_AND_UTILITIES_TELEPHONE'), 'tl');
  assert.equal(k('RENT_AND_UTILITIES', 'RENT_AND_UTILITIES_RENT'), 'hs');
  assert.equal(k('LOAN_PAYMENTS', 'LOAN_PAYMENTS_MORTGAGE_PAYMENT'), 'hs');
  assert.equal(k('LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'), 'x');
  assert.equal(k('LOAN_DISBURSEMENTS', 'LOAN_DISBURSEMENTS_PERSONAL'), 'x');
  assert.equal(k('GENERAL_SERVICES', 'GENERAL_SERVICES_EDUCATION'), 'ed');
  assert.equal(k('GOVERNMENT_AND_NON_PROFIT', 'GOVERNMENT_AND_NON_PROFIT_DONATIONS'), 'd');
  assert.equal(k('TRANSPORTATION', 'TRANSPORTATION_GAS'), 'f');
  assert.equal(k('OTHER', 'OTHER_OTHER'), 'o');
  assert.equal(budget.findCat('the hardware store'), 'hw');
  assert.equal(budget.findCat('tzedakah'), 'd');
  assert.equal(budget.findCat('grocery'), 'g');
  assert.equal(budget.findCat('4'), 'hw');
  assert.equal(budget.findCat('zzz'), null);
});

test('make a plan from the last 3 full months, rounded up to 10 dollars; fit it to a total, wants first', () => {
  const sg = budget.suggest(history(), NOW);
  assert.equal(sg.months, 3);
  assert.deepEqual(sg.plan, { g: 80000, r: 19000, hw: 6000, hs: 200000 });
  assert.match(budget.planSay(sg.plan, sg.months), /^Here is a plan from your last 3 full months: 3,050 dollars a month\. rent and mortgage, 2,000 dollars\. groceries, 800 dollars\./);
  const fit = budget.fitTo(sg.plan, 300000);
  assert.ok(budget.sumOf(fit) <= 300000);
  assert.equal(fit.g, 80000, 'needs are kept');
  assert.ok(fit.r < 19000, 'wants are cut first');
});

test('this month by category, over and close, the best move, and moving money in the plan', async () => {
  const store = createMemoryStore();
  const b = await budget.load(store);
  assert.equal(b.roll, true, 'rollover is on until turned off');
  b.plan = { g: 80000, r: 19000, hw: 6000, hs: 200000 };
  b.since = '2026-11';
  await budget.save(store, b);
  const txs = history();
  let st = budget.status(b, txs, NOW);
  const g = st.rows.find((r) => r.k === 'g');
  // 800 plan + 5 left over from November (795 spent).
  assert.equal(g.roll, 500);
  assert.equal(g.left, 80500 - 95000);
  const head = budget.headSay(b, st, { budget: 350000 });
  assert.match(head, /Over: groceries, by 145 dollars\./);
  assert.match(head, /Not in the plan: stores and online shopping, 80 dollars\./);
  assert.match(head, /Restaurants and takeout has money to spare\. To move \d+ dollars from restaurants and takeout to groceries, press 2\./);
  const mv = budget.suggestMove(st);
  assert.equal(mv.f, 'r');
  assert.equal(mv.to, 'g');
  await budget.move(store, b, mv.f, mv.to, mv.c, NOW);
  st = budget.status(await budget.load(store), txs, NOW);
  assert.equal(st.rows.find((r) => r.k === 'r').moved, -mv.c);
  assert.match(budget.rowSay(st.rows.find((r) => r.k === 'g')), /^Groceries: 950 dollars of \d[\d,]* dollars including 5 dollars left from last month \(\d+ dollars moved in\)\./);
  // Rollover off: each month starts with just the plan.
  b.roll = false;
  assert.equal(budget.status(b, txs, NOW).rows.find((r) => r.k === 'g').roll, 0);
});

test('store rules: "Ace Hardware is hardware" moves every charge there, past ones too', async () => {
  const store = createMemoryStore();
  const b = await budget.load(store);
  await budget.addRule(store, b, 'Ace Hardware', 'hw');
  const txs = budget.withRules(history(), (await budget.load(store)).rules);
  assert.equal(budget.spentBy(txs, '2026-12').hw, 11000);
  assert.equal(budget.spentBy(txs, '2026-12').s, undefined);
  assert.match(budget.catSay(txs, 'hw', NOW), /^Hardware and home repair: 110 dollars so far this month, and 55 dollars in November\. Most at Ace Hardware, 80 dollars/);
  assert.match(budget.catsSay(txs, NOW).text, /^This month by category: rent and mortgage, 2,000 dollars\. groceries, 950 dollars\. hardware and home repair, 110 dollars\. restaurants and takeout, 40 dollars\.$/);
});

test('the 50/30/20 check uses income, and transfers and card payments are not spending', () => {
  const say = budget.fiftySay(history(), NOW);
  assert.match(say, /^In December, 3,500 dollars came in\. Needs, like groceries, rent, utilities and tuition: 85 percent\. Wants, like restaurants and shopping: 3 percent\. Kept: 11 percent\./);
});

test('spoken requests: a category, left in a category, a move, a plan', () => {
  const r = (t) => intent.rules(t);
  assert.deepEqual(r('how much did i spend at the hardware store'), { do: 'balance', part: 'cat', cat: 'hw' });
  assert.deepEqual(r('how much did i spend at shoprite'), { do: 'balance', part: 'store', store: 'shoprite' });
  assert.deepEqual(r('how much is left for groceries'), { do: 'balance', part: 'catbg', cat: 'g' });
  assert.deepEqual(r('move 50 dollars from restaurants to groceries'), { do: 'balance', part: 'move', move: 'r|g|50' });
  assert.deepEqual(r('make a budget plan'), { do: 'balance', part: 'plan' });
  assert.deepEqual(r('spending by category'), { do: 'balance', part: 'cats' });
});
