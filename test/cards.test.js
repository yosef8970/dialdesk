'use strict';
// Credit cards (December 22): statement balance and due date, how each
// card is paid, paydays from past deposits, and warnings when the money
// will not be there.
const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../src/connectors/plaid/cards');

const today = '2026-12-22';
// [date, cents (+ out, - in), kind, store, last 4, flags, id, bank]
const tx = (d, c, k, n, m4, fl = '', bank = 'Santander Bank') => [d, c, k, n, m4, fl, `${d}${c}${n}`.slice(0, 8) + Math.random().toString(36).slice(2, 6), bank];
const chk = { type: 'depository', sub: 'checking', m4: '5678', av: 900, cur: 900, usd: 1, bk: 'Santander Bank' };
const sav = { type: 'depository', sub: 'savings', m4: '1111', av: 300, cur: 300, usd: 1, bk: 'Santander Bank' };
const cd = { type: 'depository', sub: 'cd', m4: '2222', av: null, cur: 10000, usd: 1, bk: 'Santander Bank' };
const chase = { type: 'credit', sub: 'credit card', m4: '4321', av: 3800, cur: 1200, usd: 1, bk: 'Chase' };
const amex = { type: 'credit', sub: 'credit card', m4: '9999', av: 9000, cur: 450, usd: 1, bk: 'American Express' };
const liab = [{ bk: 'Chase', m4: '4321', sb: 110000, min: 3500, due: '2026-12-28', si: '2026-12-01', lp: 80000, lpd: '2026-11-27', od: 0 }];
const history = [
  tx('2026-11-27', 80000, 'x', 'Chase Credit Crd Autopay', '5678'),
  tx('2026-10-28', 65000, 'x', 'Chase Credit Crd Autopay', '5678'),
  tx('2026-12-05', 30000, 'x', 'Amex Epayment ACH Pmt', '5678'),
  tx('2026-11-05', 25000, 'x', 'Amex Epayment ACH Pmt', '5678'),
  tx('2026-12-15', -180000, 'i', 'Acme Corp Payroll', '5678'),
  tx('2026-12-01', -180000, 'i', 'Acme Corp Payroll', '5678'),
  tx('2026-11-17', -180000, 'i', 'Acme Corp Payroll', '5678'),
  tx('2026-11-03', -180000, 'i', 'Acme Corp Payroll', '5678'),
  tx('2026-12-10', 4000, 'i', 'Interest', '1111'),
];

test('the statement balance, minimum and due date come from Plaid card statements', () => {
  const list = cards.cardList({ nums: [chk, sav, cd, chase, amex], liab, txs: history, today });
  const c = list.find((x) => x.m4 === '4321');
  assert.equal(c.src, 'statement');
  assert.equal(c.sb, 110000);
  assert.equal(c.due, '2026-12-28');
  assert.equal(c.owe, 110000);
  assert.equal(c.auto, true, 'autopay seen in the bank activity');
  assert.equal(c.pay.m4, '5678');
  const said = cards.cardsSay(list, today);
  assert.match(said, /Chase card ending in 4 3 2 1: statement balance 1,100 dollars, due Monday, December 28; minimum payment 35 dollars\./);
  assert.match(said, /It is paid automatically from your Santander Bank account ending in 5 6 7 8\./);
});

test('without a statement: the usual payment day, as an estimate', () => {
  const list = cards.cardList({ nums: [chk, amex], txs: history, today });
  const a = list[0];
  assert.equal(a.src, 'guess');
  assert.equal(a.due, '2027-01-05');
  assert.match(cards.cardsSay(list, today), /usually paid around the 5th of the month, so about Tuesday, January 5\./);
});

test('a bill email from the card company gives the due date', () => {
  const bills = [{ co: 'American Express', a: 45000, due: '2026-12-30', auto: false, d: Date.parse('2026-12-10') }];
  const a = cards.cardList({ nums: [chk, amex], bills, txs: [], today })[0];
  assert.equal(a.src, 'email');
  assert.equal(a.due, '2026-12-30');
  assert.equal(a.owe, 45000);
});

test('paydays: every 2 weeks from Acme, next on January 12; interest is not pay', () => {
  const p = cards.paydays(history, today);
  assert.equal(p.length, 1);
  assert.equal(p[0].every, 14);
  assert.equal(p[0].next, '2026-12-29');
  assert.equal(p[0].amt, 180000);
  assert.match(cards.paySay(p, today), /Pay from Acme Corp Payroll comes every 2 weeks, about 1,800 dollars; the next one about Tuesday, December 29\./);
});

test('warning: the autopay account does not have enough for the card', () => {
  const list = cards.cardList({ nums: [chk, sav, chase], liab, txs: history, today });
  const w = cards.cardWarnings({ nums: [chk, sav, chase], cards: list, txs: history, today });
  assert.ok(w.some((x) => /Your Chase card ending in 4 3 2 1 is paid automatically from your Santander Bank checking ending in 5 6 7 8: 1,100 dollars on Monday, December 28, but that account has 900 dollars\. That is 200 dollars short\./.test(x)), w.join('\n'));
});

test('warning: pay comes after the due date and checking plus savings are not enough', () => {
  const rich = { ...chk, av: 2000, cur: 2000 };
  const big = [{ ...liab[0], sb: 260000, due: '2026-12-27' }];
  const list = cards.cardList({ nums: [rich, sav, chase], liab: big, txs: history, today });
  const w = cards.cardWarnings({ nums: [rich, sav, chase], cards: list, txs: history, today });
  const all = w.join(' ');
  assert.match(all, /Your card payments due by Sunday, December 27 come to 2,600 dollars, and your checking and savings have 2,300 dollars\. That is about 300 dollars short\./);
  assert.match(all, /your next pay, about 1,800 dollars from Acme Corp Payroll, should come Tuesday, December 29, after the Chase card ending in 4 3 2 1 is due\./);
  assert.doesNotMatch(all, /10,000/, 'a certificate of deposit is not counted as cash');
});

test('no warning when the pay before the due date covers it', () => {
  const late = [{ ...liab[0], sb: 200000, due: '2027-01-02' }];
  const rich = { ...chk, av: 600, cur: 600 };
  const list = cards.cardList({ nums: [rich, sav, chase], liab: late, txs: history.filter((x) => !/Autopay/.test(x[3])), today });
  const w = cards.cardWarnings({ nums: [rich, sav, chase], cards: list, txs: history, today });
  assert.deepEqual(w, []);
});

test('a statement already paid is not due', () => {
  const paid = [{ ...liab[0], lp: 110000, lpd: '2026-12-20' }];
  const c = cards.cardList({ nums: [chk, chase], liab: paid, txs: [], today })[0];
  assert.equal(c.paid, true);
  assert.equal(c.owe, 0);
  assert.match(cards.cardsSay([c], today), /the last statement of 1,100 dollars is paid\./);
  assert.deepEqual(cards.cardWarnings({ nums: [chk, chase], cards: [c], txs: [], today }), []);
});

test('Plaid card statements are read only in the Sandbox or when the owner turns them on', async () => {
  let calls = 0;
  const plaid = { mode: 'production', liabilities: async () => { calls++; return { accounts: [{ account_id: 'a', mask: '4321' }], liabilities: { credit: [{ account_id: 'a', last_statement_balance: 1100, next_payment_due_date: '2026-12-28' }] } }; } };
  const items = [{ name: 'Chase', at: 'x', mode: 'production' }];
  let r = await cards.statements({ plaid, store: null, items, nums: [chase], set: {} });
  assert.equal(calls, 0);
  assert.equal(r.off, true);
  r = await cards.statements({ plaid, store: null, items, nums: [chase], set: { liab: true } });
  assert.equal(calls, 1);
  assert.equal(r.cards[0].sb, 110000);
  r = await cards.statements({ plaid: { ...plaid, mode: 'sandbox' }, store: null, items, nums: [chase], set: {} });
  assert.equal(calls, 2);
});
