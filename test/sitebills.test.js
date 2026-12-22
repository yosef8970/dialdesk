'use strict';
// Bills from the login helper (tester, December 21): 10 sample pages, read
// the way the helper reads them, then turned into bills and speech.
const test = require('node:test');
const assert = require('node:assert/strict');
const runner = require('../runner/login-runner');
const sites = require('../src/sites');
const money = require('../src/connectors/plaid/money');

const NOW = Date.UTC(2027, 0, 3, 15); // Sunday, January 3, 2027
const PAGES = {
  jcpl: 'Welcome back! Account Summary\nAmount Due: $123.45\nDue Date: January 5, 2027\nPay Now  Set up autopay and save time.',
  verizon: 'My Verizon Bill\nTotal balance due $142.37\nDue by 01/05/2027\nAutopay is off. Get $10 off a month with Auto Pay.',
  card: 'Statement Balance $1,234.56\nMinimum Payment Due $35.00\nPayment Due Date 01/12/2027\nAvailable Credit $3,765.44',
  zero: 'Amount Due $0.00\nDue Date 01/05/2027\nThank you for your payment.',
  credit: 'Account Balance: -$25.00\nDue By: 01/05/2027\nYou have a credit on your account.',
  promo: 'Save $50 when you switch to paperless billing! Limited time: get $100 back.\nAmount Due\n$88.10\nDue Date Jan 6, 2027\nRefer a friend and earn $25.',
  nodollar: 'Billing\nAmount Due 142.37 USD\nDue Date 2027-01-12',
  far: 'Amount Due\n\n\n                                                                          Your amount for this period, including all taxes and fees, is shown here:\n$61.20\n\nDue Date\nJanuary 7, 2027',
  pastdue: 'Past due amount $40.00\nAmount Due $95.00 (includes past due)\nDue Date 01/04/2027',
  acctnum: 'Account number 4417 1234 5678 9012\nBalance $88.50\nDue by 01/05/2027',
};
const SITE = (id, name) => ({ id, name });
function run(key) {
  const facts = sites.cleanFacts(JSON.stringify(runner.readFacts(PAGES[key])));
  const f = { [key]: { t: NOW, st: 'ok', facts, ft: NOW } };
  const bills = sites.billsFromSites({ list: [SITE(key, key)] }, f, NOW);
  return { facts, bill: bills[0], say: sites.siteSay(SITE(key, key), f[key], NOW) };
}

test('10 sample bill pages: amount, due date and speech', () => {
  let r = run('jcpl');
  assert.deepEqual(r.bill, { co: 'jcpl', a: 12345, due: '2027-01-05', d: NOW });
  assert.match(r.say, /Amount due: 123 dollars and 45 cents\. Due date: Tuesday, January 5/);
  r = run('verizon');
  assert.equal(r.bill.a, 14237); assert.equal(r.bill.due, '2027-01-05');
  assert.match(r.say, /Due by: Tuesday, January 5/);
  r = run('card');
  assert.equal(r.bill.due, '2027-01-12', 'the card due date is kept (not "Minimum Payment Due")');
  assert.equal(r.bill.a, 3500);
  assert.doesNotMatch(r.say, /due[^.]*3,765/i, 'available credit is not said as a bill');
  assert.match(r.say, /Available credit: 3,765 dollars and 44 cents\./, 'the helper reads more: available credit is its own fact');
  r = run('zero');
  assert.equal(r.bill, undefined, 'a paid bill ($0.00) does not warn');
  assert.match(r.say, /Nothing is due/);
  r = run('credit');
  assert.equal(r.bill, undefined, 'a credit on the account is not a bill');
  assert.match(r.say, /Account balance: a credit of 25 dollars\. Due by: Tuesday, January 5/);
  r = run('promo');
  assert.equal(r.bill.a, 8810); assert.equal(r.bill.due, '2027-01-06');
  r = run('nodollar');
  assert.equal(r.bill.a, 14237); assert.equal(r.bill.due, '2027-01-12');
  r = run('far');
  assert.equal(r.bill.a, 6120); assert.equal(r.bill.due, '2027-01-07');
  r = run('pastdue');
  assert.match(r.say, /^pastdue, checked .*?\. Past due amount: 40 dollars\./, 'past due is said first');
  assert.equal(r.bill.a, 9500);
  r = run('acctnum');
  assert.equal(r.bill.a, 8850, 'a phone bill with only "Balance" is not 0');
  assert.doesNotMatch(r.say, /4417|9012/, 'no account number');
  assert.doesNotMatch(r.say, /\$|\/20/, 'no raw text read out');
});

test('warnings: no "due tomorrow" for a paid bill; a card bill warns', () => {
  const zero = run('zero'); const card = run('card');
  const f = { z: { t: NOW, st: 'ok', facts: zero.facts, ft: NOW }, c: { t: NOW, st: 'ok', facts: card.facts, ft: NOW } };
  const bills = sites.billsFromSites({ list: [SITE('z', 'Power'), SITE('c', 'Chase')] }, f, Date.UTC(2027, 0, 10, 15));
  const w = money.warnings({}, [], [], Date.UTC(2027, 0, 10, 15), [], bills);
  assert.ok(!w.some((x) => /Power/.test(x)), w.join(' '));
  assert.ok(w.some((x) => /The Chase bill of 35 dollars is due/.test(x)), w.join(' '));
});
