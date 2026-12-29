'use strict';
// The other My phone apps (src/shop/phoneapps.js), reminder calls
// (src/reminders.js) and login codes (src/totp.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createLiveWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');
const { APPS } = require('../src/shop/myphone');
const R = require('../src/reminders');
const howto = require('../src/howto');
const { reminderOf, understand } = require('../src/organizer');
const { startServer, Call, PIN } = require('./sim');

const NOW = Date.parse('2027-01-04T15:00:00Z'); // a Monday, 10 in the morning
const MK = 'ef'.repeat(32);
const UP = 'JBSWY3DPEHPK3PXP';
const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
function site({ env = {}, now = { t: NOW }, status = 'completed' } = {}) {
  const store = createMemoryStore();
  const calls = [], orders = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'api.zinc.com') {
      if (u.pathname === '/search') return json({ status: 'completed', results: [['walmart', 599], ['target', 649]].map(([r, p]) => ({ url: `https://www.${r}.com/p/1`, retailer: r, title: 'Bounty Paper Towels 6 Rolls', price: p, available: true })) });
      if (u.pathname === '/wallet/me') return json({ spendable_balance: 0, balance: 0, order_fee_cents: 100 });
      if (u.pathname === '/orders') { orders.push(JSON.parse(init.body)); return json({ id: 'o' + orders.length, status: 'pending' }); }
    }
    if (u.hostname === 'sandbox.plaid.com') {
      const b = JSON.parse(init.body || '{}');
      if (u.pathname === '/sandbox/public_token/create') return json({ public_token: 'p1' });
      if (u.pathname === '/item/public_token/exchange') return json({ access_token: 'access-sandbox-SECRET', item_id: 'i1' });
      if (u.pathname === '/link/token/create') return json({ link_token: 'lt', hosted_link_url: 'https://secure.plaid.com/hl/abc', expiration: '2027-01-05T00:00:00Z' });
      if (u.pathname === '/accounts/get') return json({ accounts: [{ account_id: 'a1', name: 'Checking <b>', mask: '1234', type: 'depository', subtype: 'checking', balances: { available: 1200.5, current: 1200.5 } }] });
      if (u.pathname === '/transactions/sync') return json(b.cursor ? { added: [], modified: [], removed: [], next_cursor: 'c', has_more: false } : { added: [{ transaction_id: 't1', account_id: 'a1', merchant_name: 'Evergreen', amount: 84.2, date: '2027-01-03', personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_GROCERIES' } }], next_cursor: 'c', has_more: false });
      if (u.pathname === '/item/remove') return json({ removed: true });
      return json({ error_code: 'X' }, 400);
    }
    if (u.hostname === 'api.twilio.com') {
      if (init.method === 'POST') { calls.push(new URLSearchParams(init.body)); return json({ sid: 'CA' + String(calls.length).padStart(32, '0') }); }
      if (/\/Calls\//.test(u.pathname)) return json({ status: typeof status === 'function' ? status() : status });
      return json({ incoming_phone_numbers: [{ phone_number: '+18485550100', capabilities: { voice: true } }] });
    }
    return json({}, 404);
  };
  const e = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573'), ACCOUNT_SID: 'AC1', AUTH_TOKEN: 'x', ...env };
  const web = createLiveWebApp(e, { store, fetchImpl, client: null, log: () => {}, now: () => now.t });
  const s = { store, calls, orders, now, cookie: '', k: '' };
  s.go = async (params) => { const o = await web.handle({ params: { p: 'apps', k: s.k, ...params }, cookie: s.cookie }); if (o.setCookie) s.cookie = o.setCookie; s.k = (o.body.match(/name="k" value="([^"]+)"/) || [])[1] || s.k; s.head = o; return o.body; };
  s.tick = async () => (await web.handle({ params: { p: 'tick', r: '1' }, cookie: '', timer: true })).body;
  // Without the page's own scripts, which say "undefined" as code.
  s.look = async (p) => (await s.go(p)).replace(/<script>[\s\S]*?<\/script>/g, '');
  s.web = web;
  s.login = () => s.go({ a: 'login', pin: '48291573' }); // after an hour the website asks again
  return s;
}
const signed = async (o) => { const s = site(o); await s.go({ a: 'login', pin: '48291573' }); return s; };

test('no app leads to another page: Shopping, Bank and Voicemail work inside the phone', async () => {
  const s = await signed();
  assert.ok(APPS.every((a) => a.v && !a.to));
  const home = await s.go({});
  const grid = home.slice(home.indexOf('class="phgrid"'), home.indexOf('</ul>', home.indexOf('class="phgrid"')));
  for (const m of grid.matchAll(/<a href="([^"]+)"/g)) assert.match(m[1], /^https:\/\/dd\.example\/shop\?p=apps&(amp;)?v=[a-z]+$/);
  for (const v of ['shop', 'bank', 'vm']) {
    const b = await s.go({ v });
    const phone = b.slice(b.indexOf('<section class="myph'));
    assert.match(phone, /class="phbar"/);
    assert.doesNotMatch(phone.slice(0, phone.indexOf('</section>')), /p=(list|order|accounts|money|messages|stores)\b/, v);
  }
  assert.doesNotMatch(await s.go({ v: 'web' }), /class="appt" href="https:\/\/dd\.example/);
});

test('Shopping: its own cart, prices, and an order only from the order button', async () => {
  const s = await signed({ env: { ZINC_API_KEY: 'zn_test_x' } });
  assert.match(await s.go({ v: 'shop', a: 'phfind', q: 'paper towels' }), /Bounty Paper Towels 6 Rolls[\s\S]*\$5\.99<\/span> at Walmart/);
  assert.match(await s.go({ v: 'shop', a: 'phcart', name: 'paper towels', qty: '2' }), /Added to your cart/);
  assert.equal(((await s.store.get('list')) || { items: [] }).items.length, 0, 'the list on the phone line is another one');
  const cart = await s.go({ v: 'shop', s: 'cart', go: '1' });
  assert.match(cart, /2 for \$11\.98/);
  assert.equal(s.orders.length, 0);
  const n = cart.match(/name="n" value="([^"]+)"/)[1], total = cart.match(/name="total" value="(\d+)"/)[1];
  assert.match(await s.go({ v: 'shop', s: 'cart', a: 'phorder', total: '1', n }), /prices changed/);
  assert.equal(s.orders.length, 0);
  assert.match(await s.go({ v: 'shop', s: 'cart', a: 'phorder', total, n }), /Ordered: Walmart/);
  assert.equal(s.orders.length, 1);
  assert.ok(s.orders[0].idempotency_key.length <= 36);
  assert.match(await s.go({ v: 'shop', s: 'orders' }), /Walmart<\/b>[\s\S]*\$/);
  assert.match(await s.go({ v: 'shop', a: 'phcart', name: '4111 1111 1111 1111', qty: '1' }), /card number/);
  assert.match(await s.go({ v: 'shop', s: 'set', a: 'phaddr', first: 'A' }), /Please fill in every line/);
  assert.match(await s.go({ v: 'shop', s: 'set', a: 'phaddr', first: 'A', last: 'B', line1: '1 Main St', city: 'Lakewood', state: 'nj', zip: '08701', phone: '7325550100' }), /Address saved/);
});

test('Shopping without a store account is still a list', async () => {
  const s = await signed();
  await s.go({ v: 'shop', a: 'phcart', name: 'milk', qty: '1' });
  assert.match(await s.go({ v: 'shop', s: 'cart' }), /milk[\s\S]*Prices and ordering start once/i);
});

test('Bank: linked, seen and unlinked inside the phone; nothing can move money', async () => {
  const s = await signed({ env: { PLAID_CLIENT_ID: 'c', PLAID_SECRET: 's', DIALDESK_MASTER_KEY: MK } });
  assert.match(await s.go({ v: 'bank' }), /Link my bank/);
  assert.match(await s.go({ v: 'bank', a: 'phbank', do: 'banklink' }), /https:\/\/secure\.plaid\.com\/hl\/abc/);
  await s.go({ v: 'bank', a: 'phbank', do: 'banktest' });
  await s.go({ v: 'bank', a: 'phbank', do: 'bankcheck' });
  const b = await s.go({ v: 'bank' });
  assert.match(b, /1,200/); assert.match(b, /1234/); assert.doesNotMatch(b, /access-sandbox|<b>\s*<\/b>|Checking <b>/);
  assert.match(await s.go({ v: 'bank', s: 'act' }), /Evergreen<\/b>[\s\S]{0,200}\$84\.20/);
  assert.match(await s.go({ v: 'bank', s: 'spend' }), /This month: \$84\.20/);
  for (const x of ['bills', 'banks']) assert.doesNotMatch(await s.look({ v: 'bank', s: x }), /undefined|NaN|\[object/);
  const id = (await s.go({ v: 'bank', s: 'banks' })).match(/name="do" value="bankdel"><input type="hidden" name="id" value="([^"]+)"/)[1];
  await s.go({ v: 'bank', a: 'phbank', do: 'bankdel', id });
  assert.match(await s.go({ v: 'bank' }), /Link my bank/);
  assert.equal(await s.go({ v: 'bank', a: 'phbank', do: 'signout' }).then((x) => /Link my bank/.test(x)), true, 'only bank actions pass');
});

test('App Store: get, remove, and what was saved stays', async () => {
  const s = await signed();
  const name = (b, n) => b.slice(b.indexOf('class="phgrid"')).includes(`>${n}</span>`);
  assert.ok(!name(await s.go({}), 'Puzzles'));
  await s.go({ v: 'store', a: 'phappget', id: 'puzzles', on: '1' });
  await s.go({ v: 'store', a: 'phappget', id: 'notes' });
  const home = await s.go({});
  assert.ok(name(home, 'Puzzles')); assert.ok(!name(home, 'Notes'));
  await s.go({ v: 'store', a: 'phappget', id: 'store' });
  assert.ok(name(await s.go({}), 'App Store'), 'the store itself stays');
  for (const a of APPS) assert.doesNotMatch(await s.look({ v: a.v }), /undefined|NaN|\[object/, a.v);
});

test('Websites: videos, social media and open search are not added', async () => {
  const A = require('../src/shop/apps');
  for (const u of ['https://www.youtube.com/', 'https://m.facebook.com', 'https://x.com/a', 'https://www.google.com/', 'https://www.bing.com/search', 'https://www.netflix.com', 'https://www.google.co.uk/']) assert.equal(A.okSite(u), false, u);
  for (const u of ['https://www.google.com/maps', 'https://mail.google.com/', 'https://www.chase.com', 'https://www.target.com', 'https://matchbox.com', 'https://www.fedex.com', 'https://www.proton.me']) assert.equal(A.okSite(u), true, u);
});

test('the browser parts are allowed by their own hash, and only on their pages', async () => {
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } });
  const { CSP } = require('../src/shop/web');
  for (const v of ['qr', 'auth', 'photos', 'puzzles']) {
    const b = await s.go({ v });
    const list = [...b.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(list.length >= 2, v);
    for (const j of list) assert.ok(CSP.includes(`'sha256-${crypto.createHash('sha256').update(j).digest('base64')}'`), v);
  }
  assert.doesNotMatch(await s.go({}), /jsQR/);
});

test('Make a code: the picture says what was typed', async () => {
  const s = await signed();
  const b = await s.go({ v: 'qr', a: 'phmake', t: 'https://example.com/שלום' });
  const n = Number(b.match(/class="phqr" viewBox="0 0 (\d+)/)[1]);
  const px = new Uint8ClampedArray(n * n * 64).fill(255); const W = n * 4;
  for (const m of b.match(/class="phqr"[\s\S]*?<path d="([^"]+)"/)[1].matchAll(/M(\d+) (\d+)h1/g)) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const i = ((+m[2] * 4 + y) * W + +m[1] * 4 + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0; }
  const g = {}; new Function('self', 'window', `${require('../src/vendor/jsqr')};this.q=typeof jsQR!=='undefined'?jsQR:self.jsQR`).call(g, g, g);
  assert.equal(g.q(px, W, W).data, 'https://example.com/שלום');
  assert.match(await s.go({ v: 'qr', a: 'phmake', t: '4111 1111 1111 1111' }), /no code was made/);
});

test('Authenticator: standard codes, made only in the browser', async () => {
  const lib = require('../src/shop/phoneapps-js').otpJs();
  const codeOf = async (v, ms) => { const x = lib.read(v, 't'); assert.ok(!x.bad, x.bad); const k = await lib.key(x); assert.equal(k.extractable, false); return lib.code({ ...x, key: k }, ms); };
  const seed = (n, a) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let b = ''; for (const c of Buffer.from('1234567890'.repeat(7).slice(0, n))) b += c.toString(2).padStart(8, '0'); return `otpauth://totp/x?digits=8&algorithm=${a}&secret=${b.match(/.{1,5}/g).map((y) => A[parseInt(y.padEnd(5, '0'), 2)]).join('')}`; };
  // The test codes of RFC 6238.
  assert.equal(await codeOf(seed(20, 'SHA1'), 59000), '94287082');
  assert.equal(await codeOf(seed(20, 'SHA1'), 1111111109000), '07081804');
  assert.equal(await codeOf(seed(20, 'SHA1'), 20000000000000), '65353130');
  assert.equal(await codeOf(seed(32, 'SHA256'), 59000), '46119246');
  assert.equal(await codeOf(seed(64, 'SHA512'), 59000), '90693936');
  assert.equal(lib.read('otpauth://totp/Shop:me%20too?secret=' + UP + '&issuer=Shop').n, 'Shop me too');
  assert.equal(lib.read('jbsw y3dp ehpk 3pxp', 'Google').s, UP);
  for (const v of ['not a key!', '', 'otpauth://hotp/x?secret=' + UP, 'otpauth://totp/x?secret=1', 'otpauth-migration://offline?data=x']) assert.ok(lib.read(v, 'x').bad, v);
  // The website never takes one: no form on the page, and the old action does nothing.
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } });
  const b = await s.look({ v: 'auth' }), app = b.slice(b.indexOf('data-auth'), b.indexOf('Never tell a code'));
  assert.ok(app.length > 500); assert.doesNotMatch(app, /<form|name="/);
  await s.go({ v: 'auth', a: 'photp', key: UP, n: 'Google' });
  assert.equal(await s.store.get('otp'), null);
});

test('Ask: ready answers for the ways people really ask', async () => {
  const s = await signed();
  assert.match(await s.go({ v: 'help', a: 'phask', q: 'how can i creat an email addrass with out a smartphone' }), /class="pbub it"><b>[^<]*email/i);
  assert.match(await s.go({ v: 'help', a: 'phask', q: 'how can i scan QR cod' }), /v=qr/);
  assert.equal(howto.spoken('what is the weather'), null);
  for (const [q, , a, v] of howto.LIST) { assert.ok(a.length < 700, q); assert.ok(!v || APPS.some((x) => x.v === v), `${q}: ${v}`); }
});

test('Lists, birthdays, spending, learning and the converter', async () => {
  const s = await signed();
  await s.go({ v: 'lists', a: 'phlist', do: 'new', t: 'Pesach' });
  const id = (await s.store.get('ph-lists'))[0].id;
  assert.match(await s.go({ v: 'lists', a: 'phlist', do: 'add', id, t: 'matzah, <i>wine</i>' }), /matzah[\s\S]*&lt;i&gt;wine/);
  const i = (await s.store.get('ph-lists'))[0].items[0].id;
  assert.match(await s.go({ v: 'lists', a: 'phlist', do: 'tick', id, i }), /phdone">matzah/);
  assert.match(await s.go({ v: 'days', a: 'phday', n: 'Zaidy', kind: 'y', d: '2000-01-12', c: 'h' }), /Yahrzeit, 2\d years/);
  assert.match(await s.go({ v: 'spend', a: 'phspend', t: 'Groceries', c: '$24.50' }), /\$24\.50/);
  assert.match(await s.go({ v: 'spend', a: 'phspend', t: 'Bad', c: 'abc' }), /how much/);
  await s.go({ v: 'learn', a: 'phlearn', do: 'new', n: 'Berachos', total: '64', unit: 'pages' });
  assert.match(await s.go({ v: 'learn', a: 'phlearn', do: 'done', id: (await s.store.get('ph-learn'))[0].id }), /1 of 64 pages, 63 left/);
  assert.match(await s.go({ v: 'conv', d: '2027-01-04' }), /Hebrew|centi|data-conv/);
});

test('Converter: Hebrew dates both ways, and dollars to shekels', async () => {
  const s = await signed();
  assert.match(await s.go({ v: 'conv', s: 'heb', d: '2027-01-04' }), /25th of Teves, 5787/);
  assert.match(await s.go({ v: 'conv', s: 'heb', hn: '15', hm: '1', hy: '5787' }), /Thursday, April 22, 2027/);
  assert.match(await s.go({ v: 'conv', s: 'heb', hn: '30', hm: '10', hy: '5787' }), /no such day/);
  assert.match(await s.look({ v: 'conv', s: 'cur' }), /could not be read/);
});

test('Reminders: a repeating plan, and changing one that is there', async () => {
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } });
  await s.go({ v: 'rem', a: 'phrem', t: 'Learn', d: '2027-01-04', h: '20:00', r: 'day' });
  const id = (await s.store.get('ph-rem'))[0].id;
  assert.match(await s.look({ v: 'rem', s: 'new', i: id }), /value="Learn"/);
  await s.go({ v: 'rem', a: 'phrem', id, t: 'Learn more', d: '2027-01-04', h: '21:00', r: 'day' });
  const l = await s.store.get('ph-rem'); assert.equal(l.length, 1); assert.equal(l[0].h, '21:00');
  assert.match(await s.look({ v: 'rem', a: 'phrem', s: 'new', t: 'Kept words', d: '2027-01-04', h: '' }), /value="Kept words"/, 'a mistake keeps what was typed');
  await s.go({ v: 'cal', a: 'phevent', t: 'Shiur', d: '2027-01-05', h: '20:30', r: 'week' });
  assert.match(await s.look({ v: 'cal', d: '2027-01-19' }), /Shiur/);
  assert.doesNotMatch(await s.look({ v: 'cal', s: 'week', d: '2027-01-01' }), /Shiur/);
});

test('Spending keeps its budget and kinds; Learning knows how much a day', async () => {
  const s = await signed();
  await s.go({ v: 'spend', a: 'phspend', t: 'Gas', c: '40', g: 'Car' }); await s.go({ v: 'spend', a: 'phspend', t: 'Bad kind', c: '1', g: '<b>' });
  assert.match(await s.go({ v: 'spend', a: 'phbudget', c: '100' }), /Saved/);
  const b = await s.look({ v: 'spend' }); assert.match(b, /\$59\.00 left/); assert.match(b, /Car<\/b>/);
  const csv = Buffer.from(/spending\.csv" href="data:text\/csv;base64,([^"]+)/.exec(b)[1], 'base64').toString();
  assert.match(csv, /"2027-01-04","Gas","Car","40\.00"/);
  await s.go({ v: 'learn', a: 'phlearn', do: 'new', n: 'Shabbos', total: '20', unit: 'pages', by: '2027-01-13' });
  await s.go({ v: 'learn', a: 'phlearn', do: 'five', id: (await s.store.get('ph-learn'))[0].id });
  assert.match(await s.look({ v: 'learn' }), /5 learned this week[\s\S]*2 a day to finish/);
});

// ---------- reminder calls ----------
const own = (s) => s.store.set('security', { trusted: ['7325550142'], allow: [] });
const on = async (s) => { s.now.t = NOW; await own(s); await s.go({ v: 'rem', a: 'phremset', on: '1', to: '732-555-0142', cal: '1', days: '1', lead: '30', max: '30' }); };
test('a reminder rings the owner\'s phone once, at its time', async () => {
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } }); await on(s);
  assert.match(await s.go({ v: 'rem', a: 'phrem', t: 'Call the school & ask', d: '2027-01-04', h: '10:30' }), /Your phone will ring/);
  assert.equal(await s.tick(), 'ok'); assert.equal(s.calls.length, 0);
  s.now.t = NOW + 21 * 60000; assert.equal(await s.tick(), 'soon'); assert.equal(s.calls.length, 0);
  s.now.t = NOW + 30 * 60000 + 5000;
  await Promise.all([s.tick(), s.tick(), s.tick()]);
  assert.equal(s.calls.length, 1, 'three timers at once, one call');
  assert.equal(s.calls[0].get('To'), '+17325550142');
  assert.match(s.calls[0].get('Twiml'), /Call the school &amp; ask\./);
  for (let m = 31; m < 60; m += 4) { s.now.t = NOW + m * 60000; await s.tick(); }
  assert.equal(s.calls.length, 1, 'answered, so it does not ring again');
});
test('no answer: one more ring, then it is listed as missed', async () => {
  const s = await signed({ status: 'no-answer', env: { DIALDESK_MASTER_KEY: MK } }); await on(s);
  await s.go({ v: 'rem', a: 'phrem', t: 'Take out the soup', d: '2027-01-04', h: '10:20' });
  for (let m = 1; m < 60; m++) { s.now.t = NOW + m * 60000; await s.tick(); }
  assert.equal(s.calls.length, 2);
  assert.match(await s.go({}), /Missed<\/span><b>1 reminder/);
  assert.match(await s.go({ v: 'rem' }), /Take out the soup/);
  await s.go({ v: 'rem', a: 'phremclear' });
  assert.doesNotMatch(await s.go({}), /Missed<\/span>/);
});
test('calendar and birthdays ring too; off, Shabbos and the month limit do not', async () => {
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } }); await on(s);
  await s.go({ v: 'cal', a: 'phevent', d: '2027-01-04', h: '14:00', t: 'Dentist' });
  s.now.t = Date.parse('2027-01-04T18:30:10Z'); await s.tick();
  assert.match(s.calls[0].get('Twiml'), /At 2 P M: Dentist\./);
  await s.login();
  assert.match(await s.go({ v: 'rem', a: 'phrem', t: 'x', d: '2027-01-09', h: '11:00' }), /never calls on Shabbos/);
  assert.match(await s.go({ v: 'rem', a: 'phrem', t: 'x', d: '2027-01-04', h: '09:00' }), /already passed/);
  await s.go({ v: 'rem', a: 'phrem', t: 'Pills', d: '2027-01-04', h: '15:00', r: 'day' });
  s.now.t = Date.parse('2027-01-09T20:00:05Z'); await s.tick();
  assert.equal(s.calls.length, 1, 'Shabbos');
  await s.store.set('remcalls:2027-01', 30);
  s.now.t = Date.parse('2027-01-10T20:00:05Z'); await s.tick();
  assert.equal(s.calls.length, 1, 'the limit');
  await s.login();
  await s.go({ v: 'rem', a: 'phremset', to: '732-555-0142', max: '30' });
  await s.store.set('remcalls:2027-01', 0);
  s.now.t = Date.parse('2027-01-11T20:00:05Z'); assert.equal(await s.tick(), 'ok');
  assert.equal(s.calls.length, 1, 'off');
});
test('turning calls on does not ring for what is already over', async () => {
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } });
  await s.go({ v: 'rem', a: 'phrem', t: 'Early', d: '2027-01-04', h: '10:20' });
  s.now.t = NOW + 40 * 60000; await own(s);
  await s.go({ v: 'rem', a: 'phremset', on: '1', to: '7325550142', max: '30' });
  s.now.t += 60000; await s.tick();
  assert.equal(s.calls.length, 0);
});
test('only the owner\'s own phone rings', async () => {
  const s = await signed();
  for (const to of ['7325550199', '911', '9005551234', '9765551234']) await s.go({ v: 'rem', a: 'phremset', on: '1', to });
  assert.equal((await R.settings(s.store)).to, '');
  assert.match(await s.look({ v: 'rem', s: 'set' }), /First show Dialjet which phone is yours/);
  await on(s); assert.equal((await R.settings(s.store)).to, '+17325550142');
  await s.go({ v: 'rem', a: 'phrem', t: 'x', d: '2027-01-04', h: '10:30' });
  await s.store.set('security', { trusted: [] });
  s.now.t = NOW + 30 * 60000 + 5000; await s.tick();
  assert.equal(s.calls.length, 0, 'no longer a trusted number');
});
test('at night only a time the owner set rings', () => {
  const home = { lat: 40.7128, lng: -74.006 }, tz = 'America/New_York';
  const set = { cal: true, days: true, shab: 0, lead: 30 }, t = (x) => Date.parse(x);
  const l = R.due({ set, home, tz, rem: [{ id: 'r', t: 'Wake up', d: '2027-01-05', h: '05:30', r: '' }],
    cal: [{ id: 'a', t: 'Bus', d: '2027-01-05', h: '06:15' }, { id: 'b', t: 'Clinic', d: '2027-01-05', h: '07:20' }, { id: 'c', t: 'Flight', d: '2027-01-05', h: '23:45' }] }, t('2027-01-04T17:00:00Z'), t('2027-01-06T17:00:00Z'));
  assert.deepEqual(l.map((x) => [new Date(x.at).toLocaleString('en-US', { timeZone: tz, day: 'numeric', hour: 'numeric', minute: '2-digit' }), x.text]), [
    ['4, 9:00 PM', 'Tomorrow, at 6:15 A M: Bus.'], ['5, 5:30 AM', 'Wake up.'], ['5, 7:00 AM', 'At 7:20 A M: Clinic.'], ['5, 10:50 PM', 'At 11:45 P M: Flight.']]);
});
test('only the timer hears when something is due', async () => {
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } }); await on(s);
  await s.go({ v: 'rem', a: 'phrem', t: 'x', d: '2027-01-04', h: '10:15' });
  s.now.t = NOW + 10 * 60000;
  assert.equal((await s.web.handle({ params: { p: 'tick', r: '1' }, cookie: '' })).body, 'ok');
  const { isTimer } = require('../src/shop/visitor');
  assert.equal(isTimer({ 'x-dd-timer': crypto.createHmac('sha256', 'k').update('dd-timer').digest('hex') }, 'k'), true);
  assert.equal(isTimer({ 'x-dd-timer': 'a' }, 'k'), false); assert.equal(isTimer({}, ''), false);
});
test('Cloudflare\'s timer is added once, keeps the others, and never fails the deploy', async () => {
  const { setTimer, TIMER } = require('../scripts/deploy-worker');
  const run = async (have, ok = true) => { const put = []; const note = await setTimer({ token: 't', account: 'a', name: 'n', fetchImpl: async (u, i) => { if (i.method === 'PUT') { put.push(JSON.parse(i.body)); return json({}, ok ? 200 : 403); } return json({ result: { schedules: have } }); } }); return { put, note }; };
  assert.deepEqual((await run([{ cron: '0 1 * * *' }])).put, [[{ cron: '0 1 * * *' }, { cron: TIMER }]]);
  assert.deepEqual((await run([{ cron: TIMER }])).put, []);
  assert.match((await run([], false)).note, /could not be turned on/);
});

// ---------- by phone ----------
test('a reminder said in words', () => {
  const now = { d: '2027-01-03', m: 600 };
  const e = (t) => { const x = reminderOf(t, now); return `${x.t}|${x.d}|${x.h}|${x.r}`; };
  assert.equal(e('call the school tomorrow at 3'), 'Call the school|2027-01-04|15:00|');
  assert.equal(e('take my pill every day at 8 am'), 'Take my pill|2027-01-04|08:00|day');
  assert.equal(e('take out the garbage every Tuesday at 9 pm'), 'Take out the garbage|2027-01-05|21:00|week');
  assert.equal(e('check the oven in 20 minutes'), 'Check the oven|2027-01-03|10:20|');
  assert.equal(understand('wake me up at 7', now.d).k, 'r');
  assert.equal(understand('my login code for google', now.d).k, 'a');
  assert.equal(understand('what is the zip code for lakewood', now.d), null);
});
async function phone(fn, env = {}) {
  const store = createMemoryStore();
  const srv = await startServer(env, { now: () => NOW, store });
  try { const c = new Call(srv); c.from = '+17325550142'; c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN); await fn(c, store); } finally { await srv.close(); }
}
test('by phone: say it, hear it back, save it, turn calls on for this phone', () => phone(async (c, store) => {
  let r = await c.sayWords('remind me to call the school tomorrow at 3');
  assert.match(r.text, /^Remind you: Call the school, Tuesday, tomorrow, at 3 P M\. To save it, press 1\./);
  assert.equal(await store.get('ph-rem'), null);
  r = await c.press('1');
  assert.match(r.text, /^Saved\. Reminder calls are off/);
  assert.equal((await store.get('ph-rem'))[0].h, '15:00');
  r = await c.press('1'); assert.match(r.text, /Reminder calls are on\./); assert.equal((await R.settings(store)).on, true);
  r = await c.sayWords('my reminders');
  assert.match(r.text, /Tomorrow at 3 P M: Call the school\./);
  r = await c.press('2'); r = await c.press('1'); assert.match(r.text, /Remove the reminder: Call the school\?/);
  r = await c.press('1'); assert.match(r.text, /^Removed\./);
  assert.equal((await store.get('ph-rem')).length, 0);
}));
test('by phone: a wake-up call, and a time asked for when it is missing', () => phone(async (c, store) => {
  let r = await c.sayWords('wake me up at 6');
  assert.match(r.text, /tomorrow, at 6 A M/);
  r = await c.press('1'); assert.equal((await store.get('ph-rem'))[0].h, '06:00');
  r = await c.sayWords('remind me to pick up the kids'); assert.match(r.text, /What time\?/);
  r = await c.sayWords('4 pm'); assert.match(r.text, /^Remind you: Pick up the kids, Monday, today, at 4 P M/);
}));
test('by phone: login codes are off until the owner turns them on', () => phone(async (c, store) => {
  const r = await c.sayWords('my login code for google');
  assert.match(r.text, /^Login codes are not read by phone unless you turn that on/); assert.doesNotMatch((await c.sayWords('my notes')).text, /login code/);
}));
const codesOn = async (store) => { await store.set('otpset', { on: true }); await store.set('otp', [{ id: 'aa11bb22cc33', n: 'Google', s: UP, a: 'sha1', g: 6, p: 30 }]); };
test('by phone: a login code only to a trusted number, after the PIN each time, and never in a record', async () => {
  const lines = [], keep = {}; for (const k of ['log', 'warn', 'error', 'info']) { keep[k] = console[k]; console[k] = (...a) => { lines.push(a.map(String).join(' ')); }; }
  try {
    await phone(async (c, store) => {
      const totp = require('../src/totp'), want = totp.code({ s: UP }, NOW), said = `${want.slice(0, 3).split('').join(', ')}. ${want.slice(3).split('').join(', ')}.`;
      await codesOn(store);
      let r = await c.sayWords('my login code for google');
      assert.match(r.text, /^The login code for Google\. To hear it, press 1\./);
      r = await c.press('1'); assert.match(r.text, /only to your trusted numbers/); assert.ok(!r.text.includes(said));
      await store.set('security', { trusted: ['7325550142'], allow: [] });
      const hear = async () => { r = await c.sayWords('my login code for google'); r = await c.press('1'); assert.match(r.text, /PIN/); assert.ok(!r.text.includes(said)); r = await c.press(PIN); assert.ok(r.text.includes(said), r.text); };
      await hear();
      r = await c.press('1'); assert.match(r.text, /PIN/, 'a new code asks again'); assert.ok(!r.text.includes(said)); r = await c.press(PIN); assert.ok(r.text.includes(said));
      assert.ok(!decodeURIComponent(String(c.next)).includes(want) && !String(c.next).includes(UP), 'not in the web address');
      await c.press('*'); await hear(); // the PIN again, seconds later
      const kept = {}; for (const [k, v] of Object.entries(await store.all(''))) if (k !== 'otp') kept[k] = v;
      const all = JSON.stringify(kept) + lines.join('\n');
      for (const x of [want, said, want.split('').join(' '), UP]) assert.ok(!all.includes(x), 'kept: ' + x);
      // Wrong PINs: nothing is read, and it stops.
      r = await c.sayWords('my login code for google'); r = await c.press('1'); r = await c.press('11112222'); assert.match(r.text, /not correct/); r = await c.press('11112222'); assert.match(r.text, /^Not confirmed/); assert.ok(!r.text.includes(said));
    });
  } finally { Object.assign(console, keep); }
});
test('by phone: 4 wrong confirmation PINs stop every confirmation for an hour, even with the right PIN', () => phone(async (c, store) => {
  await codesOn(store); await store.set('security', { trusted: ['7325550142'], allow: [] });
  let r;
  for (let i = 0; i < 2; i++) { r = await c.sayWords('my login code for google'); await c.press('1'); await c.press('11112222'); r = await c.press('11112222'); }
  assert.match(r.text, /too many wrong PINs, so confirming is turned off for 60 minutes/);
  r = await c.sayWords('my login code for google'); r = await c.press('1');
  assert.match(r.text, /turned off for \d+ minutes/, 'said at once, before any PIN'); r = await c.press(PIN); assert.doesNotMatch(r.text, /\d, \d, \d\./);
  // An hour later it works again.
  const v = await store.get('pinlock:confirm'); await store.set('pinlock:confirm', { ...v, u: v.u - 3600001 });
  r = await c.sayWords('my login code for google'); await c.press('1'); r = await c.press(PIN); assert.match(r.text, /\d, \d, \d\. \d, \d, \d\./);
}));
test('by phone: other ways to ask for a login code', () => { const { understand } = require('../src/organizer'); for (const t of ['google login code', 'two step code', 'my two-factor code for google', 'my google login code']) assert.equal((understand(t, { now: NOW }) || {}).k, 'a', t); for (const t of ['how to get a login code', 'what is the area code', 'zip code for lakewood']) assert.notEqual((understand(t, { now: NOW }) || {}).k, 'a', t); });
test('Hear codes by phone: off at first, needs encryption and a yes, and off deletes the keys', async () => {
  const no = await signed(); await no.go({ v: 'auth', s: 'phone', a: 'phcodes', on: '1', sure: '1' }); assert.equal(await no.store.get('otpset'), null);
  const s = await signed({ env: { DIALDESK_MASTER_KEY: MK } });
  assert.match(await s.look({ v: 'auth', s: 'phone' }), /This is off[\s\S]*Do not add your bank, or the email/);
  await s.go({ v: 'auth', s: 'phone', a: 'photp', key: UP, n: 'Google' }); assert.equal(await s.store.get('otp'), null);
  await s.go({ v: 'auth', s: 'phone', a: 'phcodes', on: '1' }); assert.equal(await s.store.get('otpset'), null, 'the box first');
  await s.go({ v: 'auth', s: 'phone', a: 'phcodes', on: '1', sure: '1' });
  assert.match(await s.go({ v: 'auth', s: 'phone', a: 'photp', key: UP, n: 'Google' }), /Added Google/);
  assert.ok(await s.store.get('otp')); assert.doesNotMatch(JSON.stringify(await s.store.get('otp')), /JBSWY3DP/);
  const b = await s.look({ v: 'auth', s: 'phone' }); assert.match(b, /Google/); assert.doesNotMatch(b, /JBSWY3DP|class="phcode"/);
  await s.go({ v: 'auth', s: 'phone', a: 'phcodes', on: '0' }); assert.equal(await s.store.get('otp'), null);
});
test('by phone: calls ring the phone that signed in, and only that one', () => phone(async (c, store) => {
  await c.sayWords('my reminders'); await c.press('3'); const r = await c.press('1');
  assert.match(r.text, /Reminder calls are on/);
  const set = await R.settings(store);
  assert.equal(set.to, '+17325550142'); assert.deepEqual(await R.owned(store, '', set), ['+17325550142']);
}));

test('by phone: a plan that repeats is heard on its next day', () => phone(async (c, store) => {
  await store.set('ph-cal', [{ id: 'aaaaaaaaaaa1', d: '2026-12-29', h: '20:30', t: 'Shiur', r: 'week' }]);
  assert.match((await c.sayWords('what is on my calendar tomorrow')).text, /Shiur/);
  assert.doesNotMatch((await c.sayWords('what is on my calendar on wednesday')).text, /^[^.]*Shiur/);
}));
