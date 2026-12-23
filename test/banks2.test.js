'use strict';
// Certificates of deposit, investment accounts (what they hold, today's
// move), accounts by type and one bank by name (December 22, the owner:
// "three of my Santander accounts are certificates of deposit", "Robinhood
// is an investment account").
const test = require('node:test');
const assert = require('node:assert');
const { startServer, Call, PIN } = require('./sim');
const plaidLib = require('../src/connectors/plaid');
const acct = require('../src/connectors/plaid/accounts');
const invest = require('../src/connectors/plaid/invest');
const money = require('../src/connectors/plaid/money');

const MK = 'ef'.repeat(32);
const KEYS = { PLAID_CLIENT_ID: 'test-client', PLAID_SECRET: 'test-secret-value', DIALDESK_MASTER_KEY: MK };
const NOW = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15, 17); })();
const TODAY = money.todayIso(NOW);

const SANTANDER = [
  { account_id: 'c1', name: 'Santander Checking', mask: '1111', type: 'depository', subtype: 'checking', balances: { available: 1200.5, current: 1300 } },
  { account_id: 'd1', name: '12 Month CD', mask: '2222', type: 'depository', subtype: 'cd', balances: { available: null, current: 10000 } },
  { account_id: 'd2', name: '6 Month CD', mask: '3333', type: 'depository', subtype: 'cd', balances: { available: null, current: 5000 } },
  { account_id: 'd3', name: '18 Month CD', mask: '4444', type: 'depository', subtype: 'cd', balances: { available: null, current: 7500 } },
  { account_id: 'k1', name: 'Santander Card', mask: '7777', type: 'credit', subtype: 'credit card', balances: { available: 900, current: 450 } },
];
const ROBINHOOD = [
  { account_id: 'r1', name: 'Robinhood individual', mask: '5555', type: 'investment', subtype: 'brokerage', balances: { available: null, current: 3100 } },
];
const HOLDINGS = {
  accounts: ROBINHOOD,
  holdings: [
    { account_id: 'r1', security_id: 's-aapl', quantity: 10, institution_price: 250, institution_price_as_of: TODAY, institution_value: 2500 },
    { account_id: 'r1', security_id: 's-voo', quantity: 1.5, institution_price: 300, institution_price_as_of: TODAY, institution_value: 450 },
    { account_id: 'r1', security_id: 's-cash', quantity: 150, institution_price: 1, institution_value: 150 },
  ],
  securities: [
    { security_id: 's-aapl', name: 'APPLE INC', ticker_symbol: 'AAPL', type: 'equity', close_price: 250, close_price_as_of: '2000-01-01' },
    { security_id: 's-voo', name: 'VANGUARD S&P 500 ETF', ticker_symbol: 'VOO', type: 'etf', close_price: 296, close_price_as_of: '2000-01-01' },
    { security_id: 's-cash', name: 'U S Dollar', ticker_symbol: 'CUR:USD', type: 'cash', is_cash_equivalent: true },
  ],
};

function fakePlaid({ consent = true, seen = [] } = {}) {
  return async (url, init = {}) => {
    const m = /^https:\/\/(?:sandbox|production)\.plaid\.com(\/.*)$/.exec(String(url));
    if (!m) throw new Error('unexpected fetch ' + url);
    const body = JSON.parse(init.body || '{}');
    seen.push({ path: m[1], body });
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    const bad = (code) => ({ ok: false, status: 400, json: async () => ({ error_code: code }) });
    const robin = /robin/.test(String(body.access_token || ''));
    switch (m[1]) {
      case '/item/public_token/exchange': return ok({ access_token: `access-${body.public_token}`, item_id: `item-${body.public_token}` });
      case '/accounts/get': return ok({ accounts: robin ? ROBINHOOD : SANTANDER });
      case '/transactions/sync': return ok({ added: [], modified: [], removed: [], next_cursor: 'c1', has_more: false });
      case '/investments/holdings/get': return robin ? (consent ? ok(HOLDINGS) : bad('ADDITIONAL_CONSENT_REQUIRED')) : bad('PRODUCTS_NOT_SUPPORTED');
      case '/link/token/create': return ok({ link_token: 'link-1', hosted_link_url: 'https://hosted.plaid.com/link/1' });
      default: return bad('NOT_ALLOWED');
    }
  };
}
async function withServer(fn, opts = {}) {
  const seen = [];
  const srv = await startServer(KEYS, { now: () => NOW, wrapFetch: (inner) => async (u, i) => (/plaid\.com/.test(String(u)) ? fakePlaid({ ...opts, seen })(u, i) : inner(u, i)) });
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid({ ...opts, seen }) });
  await plaidLib.addBank({ plaid, store: srv.store, publicToken: 'santander', name: 'Santander Bank', now: () => NOW });
  await plaidLib.addBank({ plaid, store: srv.store, publicToken: 'robin', name: 'Robinhood', now: () => NOW });
  if (opts.wells) await plaidLib.addBank({ plaid, store: srv.store, publicToken: 'wells', name: 'Wells Fargo', now: () => NOW });
  try { await fn(srv, seen); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  c.autoStepUp = false;
  await c.dial();
  await c.press(PIN);
  return c;
}
const after = async (c, r) => (/One moment[^.]*\.\s*$/.test(r.text) ? c.post(c.next, {}) : r);
const nums = () => [
  { type: 'depository', sub: 'checking', m4: '1111', av: 1200.5, cur: 1300, usd: 1, bk: 'Santander Bank' },
  { type: 'depository', sub: 'cd', m4: '2222', av: null, cur: 10000, usd: 1, bk: 'Santander Bank' },
  { type: 'depository', sub: 'cd', m4: '3333', av: null, cur: 5000, usd: 1, bk: 'Santander Bank' },
  { type: 'depository', sub: 'cd', m4: '4444', av: null, cur: 7500, usd: 1, bk: 'Santander Bank' },
  { type: 'investment', sub: 'brokerage', m4: '5555', av: null, cur: 3100, usd: 1, bk: 'Robinhood' },
  { type: 'depository', sub: 'savings', m4: '6666', av: 2000, cur: 2000, usd: 1, bk: 'Chase' },
  { type: 'credit', sub: 'credit card', m4: '7777', av: 900, cur: 450, usd: 1, bk: 'Santander Bank' },
];

test('kinds: CDs, investments, checking, savings, cards', () => {
  const k = nums().map(acct.kindOf);
  assert.deepEqual(k, ['chk', 'cd', 'cd', 'cd', 'inv', 'sav', 'card']);
  assert.equal(acct.kindOf({ type: 'depository', sub: 'money market' }), 'sav');
  assert.equal(acct.kindOf({ type: 'investment', sub: 'ira' }), 'inv');
  assert.equal(acct.kindOf({ type: 'loan', sub: 'mortgage' }), 'loan');
});

test('totals: CDs and investments on their own lines, not in cash; everything together', () => {
  const say = plaidLib.rollupSay(plaidLib.rollup(nums()));
  assert.match(say, /^Total cash in 2 bank accounts, 1 checking, 1 savings: 3,200 dollars and 50 cents available/);
  assert.match(say, /Certificates of deposit: 22,500 dollars in 3 certificates of deposit, all at Santander Bank\./);
  assert.match(say, /Investments: worth 3,100 dollars in 1 investment account, at Robinhood\./);
  assert.match(say, /Everything together, minus credit cards: 28,350 dollars and 50 cents\./);
  assert.doesNotMatch(say, /investment accounts are not counted/i);
});

test('each account: grouped by kind, named with its bank, CDs said as certificates of deposit', () => {
  const say = acct.eachSay(nums());
  assert.match(say, /Certificates of deposit: 22,500 dollars in 3 certificates of deposit, all at Santander Bank\. Santander Bank certificate of deposit ending in 2 2 2 2: 10,000 dollars\. Santander Bank certificate of deposit ending in 4 4 4 4: 7,500 dollars\. Santander Bank certificate of deposit ending in 3 3 3 3: 5,000 dollars\./);
  assert.match(say, /Investments: Robinhood investment account ending in 5 5 5 5, a brokerage account: worth 3,100 dollars\./);
  // Sorted: checking, savings, CDs, investments, cards.
  const at = (w) => say.indexOf(w);
  assert.ok(at('Checking') < at('Savings') && at('Savings') < at('Certificates of deposit') && at('Certificates of deposit') < at('Investments') && at('Investments') < at('Credit cards'));
});

test('one bank by name, accounts by type, and one kind', () => {
  const b = acct.bankSay(nums(), 'santander');
  assert.match(b, /^At Santander Bank you have 5 accounts\. Checking account ending in 1 1 1 1: 1,200 dollars and 50 cents available\. Certificates of deposit: 22,500 dollars in 3 certificates of deposit\./);
  assert.match(b, /Credit card ending in 7 7 7 7: you owe 450 dollars\. Everything at Santander Bank together, minus what you owe there: 23,250 dollars and 50 cents\.$/);
  assert.match(acct.bankSay(nums(), 'robin hood'), /^At Robinhood you have 1 account\./);
  assert.match(acct.bankSay(nums(), 'wells fargo'), /^I did not find a bank called wells fargo\. Your banks are Santander Bank, Robinhood and Chase\.$/);
  assert.match(acct.typesSay(nums()), /^Checking: 1,200 dollars and 50 cents in 1 checking account, at Santander Bank\. Savings: 2,000 dollars in 1 savings account, at Chase\. Certificates of deposit: 22,500 dollars in 3 certificates of deposit, all at Santander Bank\. Investments: worth 3,100 dollars in 1 investment account, at Robinhood\. Credit cards: you owe 450 dollars on 1 credit card, at Santander Bank\. Everything together, minus what you owe: 28,350 dollars and 50 cents\.$/);
  assert.match(acct.kindSay(nums(), 'cd'), /^Your 3 certificates of deposit together have 22,500 dollars, all at Santander Bank\./);
  assert.doesNotMatch(money.savingsSay(nums()), /22,500|10,000/, 'CDs are not savings');
});

test('investments: names said plainly, shares, value and today\'s move from the live price', async () => {
  const accts = invest.fromPlaid(HOLDINGS, 'Robinhood', TODAY);
  const quote = async (sym) => ({ AAPL: { price: 255.5, prev: 250 }, VOO: { price: 303, prev: 300 } }[sym] || null);
  await invest.withQuotes(accts, quote, 1000);
  const say = invest.investSay(accts);
  assert.match(say, /^Robinhood investment account ending in 5 5 5 5, a brokerage account: worth 3,159 dollars and 50 cents\. Today it is up 59 dollars and 50 cents, 1\.9 percent\./);
  assert.match(say, /It holds 2 investments, biggest first: Apple, 10 shares, 2,555 dollars, up 55 dollars, 2\.2 percent today\. Vanguard S&P 500 E T F, 1\.5 shares, 454 dollars and 50 cents, up 4 dollars and 50 cents, 1 percent today\. Cash: 150 dollars\.$/);
  // Without a live price: Plaid's own price today against yesterday's close.
  const own = invest.fromPlaid({ ...HOLDINGS, securities: HOLDINGS.securities.map((x) => (x.close_price ? { ...x, close_price_as_of: money.addDays(TODAY, -1) } : x)) }, 'Robinhood', TODAY);
  assert.equal(own[0].hs.find((h) => h.tk === 'VOO').chg, 600);
});

test('by phone: CDs and investments in the totals; balances 3 by type, 4 investments, 3 CDs; 2 one bank', () => withServer(async (srv, seen) => {
  const c = await login(srv);
  await c.press('7');
  await c.press('1');
  let r = await after(c, await c.press(PIN));
  assert.match(r.text, /Certificates of deposit: 22,500 dollars\. Investments: 3,100 dollars\./);
  assert.match(r.text, /Balances\. For every account, press 1\. For one bank, press 2\. By type, like checking or credit cards, press 3\. To go back, press star\./);
  r = await c.press('1');
  assert.match(r.text, /^Checking: .*Certificates of deposit: 22,500 dollars/);
  r = await c.press('*');
  assert.match(r.text, /^Balances\./);
  r = await c.press('3');
  assert.match(r.text, /By type\. For checking, press 1\. For savings, press 2\. For certificates of deposit, press 3\. For investments, press 4\. For credit cards, press 5\./);
  r = await c.press('4');
  assert.match(r.text, /^Robinhood investment account ending in 5 5 5 5, a brokerage account: worth 3,155 dollars\. Today it is up 61 dollars, 2 percent\./);
  assert.match(r.text, /Apple, 10 shares, 2,555 dollars, up 55 dollars, 2\.2 percent today\./);
  assert.equal(seen.filter((x) => x.path === '/investments/holdings/get').length, 1, 'only Robinhood is asked');
  r = await c.press('5');
  assert.equal(seen.filter((x) => x.path === '/investments/holdings/get').length, 1, 'kept for 15 minutes: no second call');
  r = await c.press('*');
  assert.match(r.text, /^By type\./);
  r = await c.press('3');
  assert.match(r.text, /^Your 3 certificates of deposit together have 22,500 dollars, all at Santander Bank\./);
  r = await c.press('*');
  r = await c.press('*');
  assert.match(r.text, /Balances\. For every account, press 1\./);
  r = await c.press('2');
  assert.match(r.text, /Which bank\? For Santander Bank, press 1\. For Robinhood, press 2\. Or say its name\. To go back, press star\./);
  r = await c.sayWords('santander');
  assert.match(r.text, /^At Santander Bank you have 5 accounts\./);
}));

test('welcome (Part C): "what is my Santander balance" asks for the confirmation PIN, then answers; a bank not linked says so', async () => {
  await withServer(async (srv) => {
    const c = await login(srv);
    let r = await c.sayWords('what is my Santander balance');
    assert.match(r.text, /confirmation PIN/i);
    r = await after(c, await c.press(PIN));
    assert.match(r.text, /At Santander Bank you have 5 accounts\./);
  });
  await withServer(async (srv) => {
    const c = await login(srv);
    let r = await c.sayWords('what is my Citibank balance');
    if (/confirmation PIN/i.test(r.text)) r = await c.press(PIN);
    r = await after(c, r);
    assert.doesNotMatch(r.text, /At Santander Bank you have/);
    assert.match(r.text, /Citibank|not (?:linked|connected)|which bank/i);
  });
});

test('by phone, said: "how much is in my Santander accounts", "my CDs", "how are my investments"', async () => {
  for (const [said, want] of [['how much do i have in my santander accounts', /At Santander Bank you have 5 accounts\./], ['how much is in my certificates of deposit', /Your 3 certificates of deposit together have 22,500 dollars/], ['how much did my investments go up today', /Today it is up 61 dollars, 2 percent\./]]) {
    await withServer(async (srv) => {
      const c = await login(srv);
      let r = await c.sayWords(said);
      if (/confirmation PIN/i.test(r.text)) r = await c.press(PIN);
      r = await after(c, r);
      assert.match(r.text, want, said);
    });
  }
});

test('investments need consent once: the phone says how, and the website offers "Allow investments"', () => withServer(async (srv, seen) => {
  const c = await login(srv);
  await c.press('7');
  await c.press('1');
  await after(c, await c.press(PIN));
  await c.press('1');
  const r = await c.press('8');
  assert.match(r.text, /Robinhood investment account ending in 5 5 5 5, a brokerage account: worth 3,100 dollars\./);
  assert.match(r.text, /allow investments for Robinhood once: on your website, go to Money, Banks and budget, and click "Allow investments" next to Robinhood\./);
  // New links ask for consent to read investments; update mode adds it.
  const p = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid({ seen }) });
  await p.linkToken('u');
  await p.linkToken('u', 'access-robin', { invest: true });
  const lt = seen.filter((x) => x.path === '/link/token/create').map((x) => x.body);
  assert.deepEqual(lt[0].additional_consented_products, ['investments', 'liabilities']);
  assert.deepEqual(lt[0].products, ['transactions']);
  assert.deepEqual(lt[1].additional_consented_products, ['investments', 'liabilities']);
  assert.equal(lt[1].access_token, 'access-robin');
}, { consent: false }));

test('one bank: the banks are a numbered list (3 linked); 2 opens that bank; star goes back; the name works by voice', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('7');
  await c.press('1');
  let r = await after(c, await c.press(PIN));
  r = await c.press('1');
  r = await c.press('7');
  r = await c.press('3');
  assert.match(r.text, /^Which bank\? For Santander Bank, press 1\. For Robinhood, press 2\. For Wells Fargo, press 3\. Or say its name\./);
  assert.match(r.xml, /input="dtmf speech"/, 'keys work, not only speech');
  r = await c.press('2');
  assert.match(r.text, /Robinhood/);
  assert.doesNotMatch(r.text, /Which bank\?/);
  r = await c.press('*');
  assert.match(r.text, /Which bank\?/, 'star goes back to the list');
  r = await c.press('*');
  assert.doesNotMatch(r.text, /Which bank\?/, 'star from the list goes back too');
}, { wells: true }));
