'use strict';
// Phase 2: the one-time Accounts page on the website, and Tier 1C account
// alerts (Zelle, bank and card, bills and autopay, orders, travel) read
// from email by phone. All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Call, PIN } = require('./sim');
const { parseAlert, kindOf } = require('../src/connectors/alerts/parse');
const { refreshAlerts, alertConnectors } = require('../src/connectors/alerts');
const { createRegistry } = require('../src/connectors');
const { createMemoryStore } = require('../src/shop/store');
const { createWebApp } = require('../src/app');
const { hashPin } = require('../src/session');
const { rules } = require('../src/intent');

const D = Date.parse('2026-12-15T15:00:00Z');
// Real alerts come from the company's own domain and pass Gmail's DKIM check.
const DOMAINS = { Chase: 'chase.com', 'Bank of America': 'bankofamerica.com', 'Capital One': 'capitalone.com', 'PSE&G': 'pseg.com', Verizon: 'verizon.com', Amazon: 'amazon.com', United: 'united.com', JetBlue: 'jetblue.com' };
const mail = (from, subject, text) => {
  const d = DOMAINS[from];
  return d ? { from: `${from} <alerts@${d}>`, fromAddr: `alerts@${d}`, auth: `mx.google.com; dkim=pass header.i=@${d} header.d=${d}`, subject, text, date: D } : { from, subject, text, date: D };
};

test('alert parser: one short sentence per alert, codes and account numbers never kept', () => {
  const cases = [
    [mail('Chase', 'You received money with Zelle®', 'SARAH COHEN sent you $40.00. The money is in your account ending in 4122.'), 'zelle', /^You received 40 dollars from Sarah Cohen with Zelle\. Tuesday, December 15\.$/],
    [mail('Bank of America', 'You sent money with Zelle', 'You sent $25.00 to MOSHE KATZ. Confirmation code ABC12345.'), 'zelle', /^You sent 25 dollars to Moshe Katz with Zelle\./],
    [mail('Chase', 'Your $12.34 transaction', 'A $12.34 transaction was made at AMAZON MKTPLACE on your card ending in 9876.'), 'bank', /^Chase: a charge of 12 dollars and 34 cents at Amazon Mktplace, on the account or card ending in 9 8 7 6\./],
    [mail('Capital One', 'Low balance alert', 'Your available balance is $45.10 for account 000123456789.'), 'bank', /^Capital One: low balance alert, 45 dollars and 10 cents\./],
    [mail('Chase', 'Direct deposit posted', 'A direct deposit of $1,500.00 posted to account ending in 4122.'), 'bank', /a deposit of 1,500 dollars, on the account or card ending in 4 1 2 2/],
    [mail('PSE&G', 'Your bill is ready', 'Amount due: $112.40. Due date: Dec 28, 2026. Autopay is off.'), 'bills', /^PSE&G: a bill of 112 dollars and 40 cents, due Dec 28\./],
    [mail('PSE&G', 'Autopay scheduled', 'Your automatic payment of $88.10 is scheduled for 12/28.'), 'bills', /autopay of 88 dollars and 10 cents, on 12\/28/],
    [mail('Verizon', 'Thank you for your payment', 'We received your payment of $75.00.'), 'bills', /payment received, 75 dollars/],
    [mail('Amazon', 'Out for delivery', 'Your package is out for delivery today.'), 'orders', /^Amazon: your order is out for delivery\./],
    [mail('United', 'Your flight UA 1234 is delayed', 'Flight UA 1234 from Newark to Orlando is delayed.'), 'travel', /^United: flight U A 1 2 3 4 is delayed\./],
    [mail('JetBlue', 'Check-in is now open', 'Check in now for your flight to Orlando.'), 'travel', /check-in is open for your flight to Orlando/],
  ];
  for (const [m, k, re] of cases) {
    const a = parseAlert(m);
    assert.ok(a, m.subject);
    assert.equal(a.k, k, m.subject);
    assert.match(a.s, re);
    assert.doesNotMatch(a.s, /ABC12345|000123456789|4122\b|9876\b/);
  }
  // Ads and security-code emails are not alerts.
  assert.equal(parseAlert(mail('Store', '50% off ends tonight', 'Limited time: shop now. Unsubscribe from these offers.')), null);
  assert.equal(parseAlert(mail('Google', 'Your verification code', 'Your verification code is 482913.')), null);
  assert.equal(kindOf('see you at the kiddush'), null);
});

test('checking email keeps sentences only, skips emails already read, and keeps no body', async () => {
  const store = createMemoryStore();
  const box = {
    a1aaaaaa: mail('Chase', 'You received money with Zelle', 'DAVID LEVI sent you $60.00. SECRET-BODY-TEXT account 000123456789'),
    b2bbbbbb: mail('Amazon', 'Shipped', 'Your order has shipped.'),
    c3cccccc: mail('Friend', 'Lunch', 'See you at noon.'),
  };
  let gets = 0;
  const gmail = { list: async (q) => { assert.match(q, /zelle/); return { ids: Object.keys(box) }; }, get: async (id) => { gets++; return box[id]; } };
  let r = await refreshAlerts({ gmail, store, now: () => D + 1000 });
  assert.equal(r.found, 2);
  const saved = JSON.stringify(await store.get('alerts'));
  assert.doesNotMatch(saved, /SECRET-BODY-TEXT|000123456789|noon/);
  assert.match(saved, /You received 60 dollars from David Levi with Zelle/);
  r = await refreshAlerts({ gmail, store, now: () => D + 2000 });
  assert.equal(gets, 3, 'emails already read are not read again');
  assert.equal(r.found, 2);
});

function prefill(store, on, off = false) {
  return Promise.all([
    store.set('accounts', { on, off, setupAt: D }),
    store.set('alerts', { t: D, items: [
      { k: 'zelle', s: 'You received 40 dollars from Sarah Cohen with Zelle. Tuesday, December 15.', d: D },
      { k: 'bills', s: 'JCP&L: a bill of 112 dollars and 40 cents, due Dec 28. Tuesday, December 15.', d: D - 1000 },
      { k: 'bills', s: 'PSE&G: autopay of 88 dollars and 10 cents, on 12/28. Monday, December 14.', d: D - 2000 },
    ], seen: [] }),
  ]);
}
async function withServer(fn, env = {}) {
  const srv = await startServer(env, { now: () => D + 3600 * 1000 });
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

test('by phone: Email, then 8; bills read one at a time; Zelle asks the PIN again first', () => withServer(async (srv) => {
  await prefill(srv.store, ['zelle', 'bills']);
  const c = await login(srv);
  let r = await c.press('1');
  assert.match(r.text, /For account alerts, press 8\./);
  r = await c.press('8');
  assert.match(r.text, /^Account alerts\. Zelle, press 1\. Bills and autopay, press 3\. To check your email for new alerts, press 9\. To choose which alerts ring your phone, press 8\. To go back, press star\.$/);
  r = await c.press('3');
  assert.match(r.text, /^Bills and autopay\. 2 alerts\. Alert 1 of 2\. JCP&L: a bill of 112 dollars and 40 cents, due Dec 28\./);
  assert.match(r.text, /For the next one, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Alert 2 of 2\. PSE&G: autopay/);
  r = await c.press('*');
  assert.match(r.text, /^Account alerts\./);
  r = await c.press('2');                       // bank is not turned on
  assert.match(r.text, /That account is not turned on\./);
  r = await c.press('1');
  assert.match(r.text, /^Money alerts are private\. To confirm, enter your confirmation PIN/);
  r = await c.press('111111');
  assert.match(r.text, /That PIN is not correct/);
  r = await c.press(PIN);
  assert.match(r.text, /^Zelle\. 1 alert\. Alert 1 of 1\. You received 40 dollars from Sarah Cohen with Zelle\./);
  const audit = JSON.stringify(await srv.store.get('audit'));
  assert.match(audit, /connector-use/);
  assert.doesNotMatch(audit, /Sarah|40 dollars/);
}));

test('by voice: "did I get a Zelle" and "autopay" go straight to those alerts', () => withServer(async (srv) => {
  await prefill(srv.store, ['zelle', 'bills']);
  let c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('did I get a zelle');
  assert.match(r.text, /To confirm, enter your confirmation PIN/);
  r = await c.press(PIN);
  assert.match(r.text, /You received 40 dollars from Sarah Cohen/);
  c = await login(srv);
  await c.press('8');
  r = await c.sayWords('autopay');
  assert.match(r.text, /^Bills and autopay\. 2 alerts\./);
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./);         // star goes back one step: where you spoke
  assert.equal(rules('is my flight delayed').do, 'alerts');
  assert.equal(rules('send 500 dollars to Jane').do, 'money');
}));

test('not set up, or the off switch: said plainly, and nothing is read', async () => {
  await withServer(async (srv) => {
    const c = await login(srv);
    let r = await c.press('1');
    assert.doesNotMatch(r.text, /account alerts/);
    r = await c.press('8');
    assert.match(r.text, /Account alerts are not turned on yet\. To choose them, open your Dialdesk website and go to Email and packages, Account alerts\./);
  });
  await withServer(async (srv) => {
    await prefill(srv.store, ['zelle', 'bills'], true);
    const c = await login(srv);
    await c.press('8');
    const r = await c.sayWords('autopay');
    assert.match(r.text, /Account alerts are turned off on your website\./);
    assert.doesNotMatch(r.text, /JCP&L/);
  });
});

test('registry: alerts follow opt-in; Zelle and bank need the confirmation PIN', async () => {
  const store = createMemoryStore();
  await prefill(store, []);
  const reg = createRegistry({ env: { DIALDESK_CONNECTORS: '["alerts.bills","alerts.zelle"]' }, connectors: alertConnectors(), ctx: { store } });
  assert.deepEqual(reg.titles(), ['Zelle', 'Bills and autopay']);
  assert.equal((await reg.list('alerts.zelle', {})).stepUp, true);
  assert.equal((await reg.list('alerts.zelle', { su: Date.now() })).items.length, 1);
  assert.equal((await reg.list('alerts.bills', {})).items.length, 2);
});

test('website Accounts page: choose alerts once, see counts, safety and recent events; check now', async () => {
  const store = createMemoryStore();
  const W = '48291573';
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), ZINC_API_KEY: 'zn_test_x', DIALDESK_MASTER_KEY: 'ab'.repeat(32) };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  assert.match(r.body, /Account alerts/);
  r = await post({ k: r.k, p: 'alerts' });
  assert.match(r.body, /one-time setup/);
  assert.match(r.body, /never reads security codes, passwords or full account numbers/);
  assert.match(r.body, /Connect your email first/);
  r = await post({ a: 'accounts', k: r.k, p: 'alerts', al_zelle: 'on', al_travel: 'on' });
  assert.match(r.body, /Saved\. On your next call press 1, then 8/);
  assert.deepEqual((await store.get('accounts')).on, ['zelle', 'travel']);
  r = await post({ k: r.k, p: 'security' });
  assert.match(r.body, /Saved keys are <b>encrypted<\/b>/);
  assert.match(r.body, /Account alerts saved/);
  r = await post({ a: 'alertsnow', k: r.k, p: 'alerts' });
  assert.match(r.body, /Connect your email first/);
  r = await post({ a: 'accounts', k: r.k, p: 'alerts', al_zelle: 'on', alloff: 'on' });
  assert.match(r.body, /All account features are turned off on the phone/);
  assert.equal((await store.get('accounts')).off, true);
});

test('the Twilio bundle builds and loads (folders with index.js resolve)', () => {
  const { execFileSync } = require('child_process');
  const path = require('path');
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-twilio.js')]);
  const file = path.join(__dirname, '..', 'assets', 'dialdesk.private.js');
  delete require.cache[file];
  const m = require(file);
  assert.equal(typeof m.createLiveWebApp, 'function');
  assert.equal(typeof m.createLiveApp, 'function');
});
