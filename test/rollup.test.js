'use strict';
// Part 1: combined bank and credit card totals (7, then 4, then press 1 / 2).
const test = require('node:test');
const assert = require('node:assert/strict');
const { accountNums, rollup, rollupSay, breakdownSay } = require('../src/connectors/plaid');
const { rules } = require('../src/intent');

const acct = (type, subtype, mask, available, current, cur = 'USD') => accountNums({ type, subtype, mask, balances: { available, current, iso_currency_code: cur } });

test('mixed checking, savings and credit cards from two banks', () => {
  const nums = [
    acct('depository', 'checking', '1111', 200, 210),   // bank A
    acct('depository', 'savings', '2222', 100, 100),    // bank B
    acct('credit', 'credit card', '3333', null, 300),
    acct('credit', 'credit card', '4444', 1000, 200),
  ];
  const r = rollup(nums);
  assert.equal(r.cash.avail, 300);
  assert.equal(r.cash.cur, 310);
  assert.equal(r.credit.owed, 500);
  assert.equal(r.net, -200);
  assert.equal(rollupSay(r), 'Total cash in 2 bank accounts, 1 checking, 1 savings: 300 dollars available, 310 dollars current. You owe 500 dollars on your 2 credit cards combined. Net, cash minus credit cards: minus 200 dollars.');
});

test('cents add up exactly (no rounding drift)', () => {
  const r = rollup([acct('depository', 'checking', '1', 0.1, 0.1), acct('depository', 'checking', '2', 0.2, 0.2), acct('credit', 'credit card', '3', null, 0.3)]);
  assert.equal(r.cash.avail, 0.3);
  assert.equal(r.net, 0);
  assert.match(rollupSay(r), /Net, cash minus credit cards: 0 dollars\./);
});

test('missing fields: no available uses current; no balance at all is skipped and said', () => {
  const r = rollup([
    acct('depository', 'checking', '1', null, 50),
    acct('depository', 'savings', '2', null, null),
    acct('credit', 'credit card', '3', 500, null),
    accountNums({ type: 'depository' }),
  ]);
  assert.equal(r.cash.n, 1);
  assert.equal(r.cash.avail, 50);
  assert.equal(r.skipped, 3);
  const say = rollupSay(r);
  assert.match(say, /^Total cash in 1 bank account: 50 dollars\./);
  assert.match(say, /No credit card is linked\./);
  assert.match(say, /3 accounts had no balance from the bank, so they are not in these totals\./);
});

test('zero balances are counted, not skipped', () => {
  const r = rollup([acct('depository', 'checking', '1', 0, 0), acct('credit', 'credit card', '2', 0, 0)]);
  assert.equal(r.skipped, 0);
  assert.equal(r.cash.n, 1);
  assert.equal(r.credit.n, 1);
  assert.match(rollupSay(r), /0 dollars\. You owe 0 dollars on your credit card\. Net, cash minus credit cards: 0 dollars\./);
});

test('a credit card paid past zero reads as a credit; overdrawn cash reads as minus', () => {
  const r = rollup([acct('depository', 'checking', '1', -20, -20), acct('credit', 'credit card', '2', null, -15)]);
  const say = rollupSay(r);
  assert.match(say, /Total cash in 1 bank account: minus 20 dollars\./);
  assert.match(say, /On your credit card, you have a credit of 15 dollars\./);
  assert.match(say, /Net, cash minus credit cards: minus 5 dollars\./);
});

test('loans and non-dollar accounts stay out of the totals; investments have their own line', () => {
  const r = rollup([
    acct('depository', 'checking', '1', 100, 100),
    acct('loan', 'mortgage', '2', null, 250000),
    acct('investment', 'brokerage', '3', null, 9000),
    acct('depository', 'savings', '4', 500, 500, 'CAD'),
  ]);
  assert.equal(r.cash.avail, 100);
  // Investments have their own line now (December 22, the owner asked);
  // loans are still left out.
  assert.equal(r.loans, 1);
  assert.equal(r.inv.n, 1);
  const say = rollupSay(r);
  assert.match(say, /Investments: worth 9,000 dollars in 1 investment account\./);
  assert.match(say, /Loans are not counted\./);
  assert.match(say, /1 account had no balance from the bank/);
  assert.doesNotMatch(say, /250/);
});

test('nothing linked, or junk input, does not crash', () => {
  assert.equal(rollupSay(rollup([])), 'No checking or savings account is linked. No credit card is linked.');
  assert.equal(rollupSay(rollup(null)), 'No checking or savings account is linked. No credit card is linked.');
  assert.equal(rollup([null, undefined]).skipped, 2);
});

test('breakdown says only the type and the last 4 digits', () => {
  const nums = [
    accountNums({ type: 'depository', subtype: 'checking', mask: '123456789', name: 'Joint 123456789', balances: { available: 5, current: 6 } }),
    acct('credit', 'credit card', '3333', null, 40.5),
    acct('loan', 'student', '9', null, null),
  ];
  const say = breakdownSay(nums);
  assert.equal(say, 'Checking: Checking account ending in 6 7 8 9: 5 dollars available. Credit cards: Credit card ending in 3 3 3 3: you owe 40 dollars and 50 cents. Loans: Loan ending in 9: no balance from the bank right now.');
  assert.doesNotMatch(say, /12345|Joint/);
});

test('voice: credit card and cash totals go to the bank balances', () => {
  for (const t of ['how much do I owe on my credit cards', 'what is my credit card balance', 'total cash', 'what is my net']) {
    assert.equal(rules(t).do, 'balance', t);
  }
});
