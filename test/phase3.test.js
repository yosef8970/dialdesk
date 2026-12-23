'use strict';
// Phase 3: read-only bank balances through Plaid (sandbox), and the
// Settings page Security box. All with a fake Plaid: no network, no keys.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Call, PIN } = require('./sim');
const plaidLib = require('../src/connectors/plaid');
const { createMemoryStore } = require('../src/shop/store');
const { sealedStore, localKeyring } = require('../src/connectors/vault');
const { createWebApp } = require('../src/app');
const { hashPin } = require('../src/session');

const MK = 'cd'.repeat(32);
const KEYS = { PLAID_CLIENT_ID: 'test-client', PLAID_SECRET: 'test-secret-value', DIALDESK_MASTER_KEY: MK };

// A fake Plaid: only the read-only endpoints Dialjet may use.
function fakePlaid(seen = []) {
  let linked = false;
  return async (url, init = {}) => {
    const u = String(url);
    const host = /^https:\/\/(sandbox|production)\.plaid\.com(\/.*)$/.exec(u);
    if (!host) throw new Error('unexpected fetch ' + u);
    const body = JSON.parse(init.body || '{}');
    seen.push({ host: host[1], path: host[2], body });
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    switch (host[2]) {
      case '/sandbox/public_token/create': return ok({ public_token: 'public-sandbox-1' });
      case '/link/token/create': return ok({ link_token: 'link-sandbox-1', hosted_link_url: 'https://secure.plaid.com/hl/abc' });
      case '/link/token/get': return ok({ link_sessions: linked ? [{ results: { item_add_results: [{ public_token: 'public-sandbox-2', institution: { name: 'Tartan Bank' } }] } }] : null });
      case '/item/public_token/exchange': linked = true; return ok({ access_token: 'access-sandbox-SECRET-' + body.public_token, item_id: 'item-' + body.public_token });
      case '/accounts/get': return ok({ accounts: [
        { account_id: 'a1', name: 'Plaid Checking', mask: '0000', type: 'depository', balances: { available: 100, current: 110 } },
        { account_id: 'a2', name: 'Plaid Credit Card', mask: '3333', type: 'credit', balances: { current: 410.5 } },
      ] });
      case '/transactions/sync': return ok({ added: [
        { name: 'Uber 063015 SF**POOL**', merchant_name: 'Uber', amount: 5.4, date: '2026-12-14', pending: false },
        { name: 'United Airlines', merchant_name: 'United Airlines', amount: 500, date: '2026-12-15', pending: false },
        { name: 'Refund', merchant_name: 'Amazon', amount: -20, date: '2026-12-13', pending: true },
      ], next_cursor: 'c1', has_more: false });
      case '/item/remove': return ok({ removed: true });
      default: return { ok: false, status: 400, json: async () => ({ error_code: 'NOT_ALLOWED' }) };
    }
  };
}

test('stages: off without keys, sandbox by default, real banks only with the owner\'s approval', () => {
  assert.equal(plaidLib.plaidMode({}).mode, 'off');
  assert.equal(plaidLib.plaidMode({ PLAID_CLIENT_ID: 'x', PLAID_SECRET: 'y' }).mode, 'sandbox');
  assert.deepEqual(plaidLib.plaidMode({ PLAID_CLIENT_ID: 'x', PLAID_SECRET: 'y', PLAID_ENV: 'production' }), { mode: 'off', why: 'live-not-approved' });
  assert.equal(plaidLib.plaidMode({ PLAID_CLIENT_ID: 'x', PLAID_SECRET: 'y', PLAID_ENV: 'production', DIALDESK_PLAID_LIVE_OK: 'yes' }).mode, 'production');
  assert.equal(plaidLib.plaidMode({ PLAID_CLIENT_ID: 'x', PLAID_SECRET: 'y', PLAID_ENV: 'development' }).mode, 'off');
  assert.equal(plaidLib.fromEnv({}), null);
});

test('read-only client: sandbox host only; no endpoint that can move money', async () => {
  const seen = [];
  const p = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid(seen) });
  await p.sandboxToken();
  assert.equal(seen[0].host, 'sandbox');
  const live = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'production', fetchImpl: fakePlaid(seen) });
  await assert.rejects(live.sandboxToken(), (e) => e.code === 'SANDBOX_ONLY');
  const src = require('fs').readFileSync(require.resolve('../src/connectors/plaid'), 'utf8');
  assert.doesNotMatch(src, /\/transfer\/|\/payment_initiation\/|\/auth\/get|\/processor\//);
});

test('balances and charges: last 4 digits only, money in words, cached 15 minutes, token kept sealed', async () => {
  const raw = createMemoryStore();
  const store = sealedStore(raw, localKeyring(MK), { sealedKeys: ['secrets', 'banks'] });
  const seen = [];
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid(seen) });
  const t = await plaid.sandboxToken();
  await plaidLib.addBank({ plaid, store, publicToken: t.publicToken, name: t.name });
  assert.doesNotMatch(JSON.stringify(await raw.get('banks')), /access-sandbox|SECRET|Platypus/, 'saved only encrypted');
  let T = Date.parse('2026-12-20T15:00:00Z');
  const r = await plaidLib.bankSummary({ plaid, store, now: () => T });
  assert.deepEqual(r.accounts, ['Plaid Checking ending in 0 0 0 0: 100 dollars available.', 'Plaid Credit Card ending in 3 3 3 3: you owe 410 dollars and 50 cents.']);
  assert.equal(r.charges[0], 'United Airlines, 500 dollars. Tuesday, December 15.');
  assert.match(r.charges.join(' '), /Uber, 5 dollars and 40 cents\. Monday, December 14\./);
  assert.match(r.charges.join(' '), /A refund of 20 dollars from Amazon, pending\./);
  const calls = seen.length;
  T += 10 * 60 * 1000;
  assert.equal((await plaidLib.bankSummary({ plaid, store, now: () => T })).cached, true);
  assert.equal(seen.length, calls, 'no Plaid call inside 15 minutes');
  T += 6 * 60 * 1000;
  await plaidLib.bankSummary({ plaid, store, now: () => T });
  assert.ok(seen.length > calls);
  const b = await plaidLib.savedBanks(store);
  assert.ok(await plaidLib.removeBank({ plaid, store, id: b.items[0].id }));
  assert.equal(seen.at(-1).path, '/item/remove');
  assert.equal((await plaidLib.savedBanks(store)).items.length, 0);
});

async function withServer(fn, env = {}) {
  const seen = [];
  const srv = await startServer({ ...KEYS, ...env }, { wrapFetch: (inner) => async (u, i) => (/plaid\.com/.test(String(u)) ? fakePlaid(seen)(u, i) : inner(u, i)) });
  srv.plaidSeen = seen;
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
async function linkTestBank(srv) {
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fakePlaid() });
  const t = await plaid.sandboxToken();
  await plaidLib.addBank({ plaid, store: srv.store, publicToken: t.publicToken, name: t.name });
}

test('by phone: 7, then 1 asks the confirmation PIN, then reads balances; 7, 2, 2 reads charges', () => withServer(async (srv) => {
  await linkTestBank(srv);
  const c = await login(srv);
  let r = await c.press('7');
  assert.match(r.text, /^Money\. For your balances, press 1\./);
  assert.doesNotMatch(r.text, /Shopasgo/);
  r = await c.press('1');
  assert.match(r.text, /^Bank balances are private\. To confirm, enter your confirmation PIN/);
  assert.equal(srv.plaidSeen.length, 0, 'nothing is read before the PIN');
  r = await c.press(PIN);
  if (/One moment/.test(r.text)) r = { ...r, text: r.text.replace(/^One moment[^.]*\. /, '') };
  assert.match(r.text, /^Cash: /);
  assert.match(r.text, /Balances\. For every account, press 1\. For one bank, press 2\. By type, like checking or credit cards, press 3\./);
  r = await c.press('1');
  assert.match(r.text, /ending in 0 0 0 0/);
  r = await c.press('*');
  assert.match(r.text, /^Balances\./, 'star from a page: the balances choices');
  r = await c.press('*');
  assert.match(r.text, /^Money\./);
  // Spending and recent activity (2), then recent activity (2).
  r = await c.press('2');
  // (Star went back to the Money screen from before the PIN, so it may ask again.)
  if (/are private/.test(r.text)) r = await c.press(PIN);
  if (/One moment/.test(r.text)) r = { ...r, text: r.text.replace(/^One moment[^.]*\. /, '') };
  assert.match(r.text, /^Spending and recent activity\./);
  r = await c.press('2');
  assert.match(r.text, /Recent activity: United Airlines, 500 dollars[.,]/);
  assert.doesNotMatch(JSON.stringify(srv.logs), /access-sandbox|test-secret-value|100 dollars|United/);
  r = await c.press('*');
  assert.match(r.text, /^Spending and recent activity\./);
  r = await c.press('*');
  assert.match(r.text, /^Money\./);
}, { DIALDESK_CONCIERGE: '' }));

test('by voice: "what\'s my balance"; and with no bank linked it says where to link one', () => withServer(async (srv) => {
  let c = await login(srv);
  await c.press('8');
  let r = await c.sayWords("what's my balance");
  assert.match(r.text, /No bank is linked yet\. To link one, open your Dialjet website and go to Money, Banks and budget\./);
  await linkTestBank(srv);
  c = await login(srv);
  await c.press('8');
  r = await c.sayWords("what's my balance");
  assert.match(r.text, /Bank balances are private/);
}));

test('no Plaid keys: key 1 stays in its place and says balances are not set up', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('7');
  const r = await c.press('1');
  assert.match(r.text, /^No bank is linked yet\. To link one, open your Dialjet website, Money, Banks and budget, and click Link a bank\. Money\./);
  assert.equal((srv.plaidSeen || []).length, 0);
}, { PLAID_CLIENT_ID: '', PLAID_SECRET: '' }));

test('real-bank keys without approval stay off', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('7');
  const r = await c.press('1');
  assert.match(r.text, /^No bank is linked yet\./);
  assert.equal((srv.plaidSeen || []).length, 0);
}, { PLAID_ENV: 'production' }));

test('the pause switch and the caller list from the website', async () => {
  await withServer(async (srv) => {
    await srv.store.set('security', { paused: true, allow: [] });
    const c = new Call(srv);
    const r = await c.enter(PIN);
    assert.match(r.text, /^Dialjet is paused right now\. Goodbye\./);
  });
  await withServer(async (srv) => {
    await srv.store.set('security', { paused: false, allow: ['7325550199'] });
    let c = new Call(srv);
    let r = await c.enter(PIN);
    assert.match(r.text, /This line is private\. Goodbye\./);
    c = new Call(srv);
    c.from = '+17325550199';
    r = await c.dial();
    assert.match(r.text, /Enter your PIN/);
  });
});

function webSetup(env = {}) {
  const store = createMemoryStore();
  const W = '48291573';
  const fullEnv = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), ZINC_API_KEY: 'zn_test_x', ...KEYS, ...env };
  const web = createWebApp(fullEnv, { store, fetchImpl: async (u, i) => (/plaid\.com/.test(String(u)) ? fakePlaid()(u, i) : { ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  return { store, post, W };
}

test('website Accounts page: test bank, Plaid link, unlink; sandbox label', async () => {
  const { store, post, W } = webSetup();
  let r = await post({ a: 'login', pin: W });
  r = await post({ k: r.k, p: 'accounts' });
  assert.match(r.body, /Test mode \(Plaid sandbox\): fake banks only, \$0/);
  assert.match(r.body, /It can never move money/);
  r = await post({ a: 'banktest', k: r.k, p: 'accounts' });
  assert.match(r.body, /A test bank was linked \(fake money\)/);
  assert.match(r.body, /First Platypus Bank \(test\)/);
  r = await post({ a: 'banklink', k: r.k, p: 'accounts' });
  assert.match(r.body, /href="https:\/\/secure\.plaid\.com\/hl\/abc"/);
  assert.match(r.body, /user_good and pass_good/);
  r = await post({ a: 'bankdone', k: r.k, p: 'accounts' });
  assert.match(r.body, /No new bank came back from Plaid yet/);
  r = await post({ a: 'bankcheck', k: r.k, p: 'accounts' });
  assert.match(r.body, /Checked 1 bank: 2 accounts\./);
  assert.match(r.body, /checking account ending in 0 0 0 0/i);
  const id = (await plaidLib.savedBanks(store)).items[0].id;
  r = await post({ a: 'bankdel', k: r.k, p: 'accounts', id });
  assert.match(r.body, /Unlinked\./);
  assert.doesNotMatch(r.body, /access-sandbox|test-secret-value/);
});

test('website Accounts page with no keys, and with unapproved real-bank keys', async () => {
  for (const [env, re] of [[{ PLAID_CLIENT_ID: '', PLAID_SECRET: '' }, /Not set up yet/], [{ PLAID_ENV: 'production' }, /real banks are not approved yet/]]) {
    const { post, W } = webSetup(env);
    let r = await post({ a: 'login', pin: W });
    r = await post({ k: r.k, p: 'accounts' });
    assert.match(r.body, /Bank balances by phone <span class="pill off">OFF<\/span>/);
    assert.match(r.body, re);
  }
});

test('Settings: Security box with ON/OFF, caller-list safety check, pause switch, status lines', async () => {
  const { store, post, W } = webSetup();
  let r = await post({ a: 'login', pin: W });
  r = await post({ k: r.k, p: 'features' });
  assert.match(r.body, /Gelt and my bank, company support lines and package carriers/);
  assert.match(r.body, /Shop As Go stay off/);
  assert.match(r.body, /Let Dialjet connect my calls<\/b> <span class="pill (on|off)">/);
  r = await post({ k: r.k, p: 'settings' });
  assert.match(r.body, /Turn features on or off/);
  r = await post({ k: r.k, p: 'security' });
  assert.match(r.body, /<h2>Security<\/h2>/);
  assert.match(r.body, /Confirmation PIN <span class="pill on">ACTIVE<\/span>/);
  assert.match(r.body, /Encryption of saved keys and bank links <span class="pill on">ACTIVE<\/span>/);
  assert.match(r.body, /Caller list <span class="pill off">OFF<\/span>/);
  assert.match(r.body, /<span class="pill on">LINE ON<\/span>/);
  assert.match(r.body, /Verification Email Calls/);
  assert.doesNotMatch(r.body, new RegExp(MK));
  r = await post({ a: 'security', k: r.k, p: 'security', allow: '732 555' });
  assert.match(r.body, /Each caller number needs 10 digits/);
  r = await post({ a: 'security', k: r.k, p: 'security', allow: '7325550199' });
  assert.match(r.body, /Check the box that says your own landline is in the list/);
  assert.equal(await store.get('security'), null);
  r = await post({ a: 'security', k: r.k, p: 'security', allow: '(732) 555-0199\n1-848-555-0100', mine: 'on', paused: 'on' });
  assert.match(r.body, /Saved\. Trusted numbers: \d+\. Caller list ON \(2 numbers\)\. Phone line PAUSED\./);
  assert.deepEqual((await store.get('security')).allow, ['7325550199', '8485550100']);
  assert.match(r.body, /Caller list <span class="pill on">ON<\/span>/);
  assert.match(r.body, /<span class="pill off">PAUSED<\/span>/);
  r = await post({ a: 'security', k: r.k, p: 'security', allow: '' });
  assert.match(r.body, /Saved\. Trusted numbers: \d+\. Caller list OFF\. Phone line ON\./);
});


// The owner's report (Dec 21): about 10 banks tried, only some linked, and
// on the phone only 1 of 5 answered. Each bank is now added on its own,
// a new Plaid window never drops an earlier one, the page says why a bank
// did not link, and the phone asks every bank at the same time.
function multiPlaid(seen, { slow = new Set(), badExchange = new Set() } = {}) {
  let n = 0;
  return async (url, opts = {}) => {
    const body = JSON.parse(opts.body || '{}');
    const path = new URL(url).pathname;
    seen.push(path);
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (path === '/link/token/create') { n += 1; return ok({ link_token: `link-${n}`, hosted_link_url: `https://secure.plaid.com/hl/${n}` }); }
    if (path === '/link/token/get') {
      if (body.link_token === 'link-1') return ok({ link_sessions: [
        { results: { item_add_results: [{ public_token: 'pt-a', institution: { name: 'Bank A' } }, { public_token: 'pt-b', institution: { name: 'Bank B' } }] } },
        { exit: { error: { error_code: 'INSTITUTION_REGISTRATION_REQUIRED' }, metadata: { institution: { name: 'Big OAuth Bank' } } }, finished_at: '2026-12-21T19:00:00Z' },
        { exit: { metadata: { institution: { name: 'Closed Window Bank' } } }, finished_at: '2026-12-21T19:01:00Z' },
      ] });
      if (body.link_token === 'link-2') return ok({ link_sessions: [{ results: { item_add_results: [{ public_token: 'pt-c', institution: { name: 'Bank C' } }, { public_token: 'pt-bad', institution: { name: 'Bank Bad' } }] } }] });
      return ok({ link_sessions: [] });
    }
    if (path === '/item/public_token/exchange') {
      if (badExchange.has(body.public_token)) return { ok: false, status: 400, json: async () => ({ error_code: 'INVALID_PUBLIC_TOKEN' }) };
      return ok({ access_token: `access-${body.public_token}`, item_id: `item-${body.public_token}` });
    }
    if (path === '/accounts/get') {
      if (slow.has(body.access_token)) return new Promise(() => {});
      const m = String(body.access_token).slice(-1).toUpperCase();
      return ok({ accounts: [{ account_id: `acc-${m}`, name: 'Checking', mask: `${m.charCodeAt(0)}11`.slice(-4), type: 'depository', subtype: 'checking', balances: { available: 100, current: 100 } }] });
    }
    if (path === '/transactions/sync') return ok({ added: [], next_cursor: 'c', has_more: false });
    return { ok: false, status: 400, json: async () => ({ error_code: 'NOT_ALLOWED' }) };
  };
}

test('linking many banks: each added on its own, older Plaid windows kept, reasons shown', async () => {
  const seen = [];
  const store = createMemoryStore();
  let t = Date.parse('2026-12-21T18:50:00Z');
  const now = () => t;
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'production', fetchImpl: multiPlaid(seen, { badExchange: new Set(['pt-bad']) }) });
  // Two Plaid windows opened, one after the other, before "I finished".
  for (let i = 0; i < 2; i++) {
    const lt = await plaid.linkToken('owner');
    const b = await plaidLib.savedBanks(store, now()); // the test's clock, not today's
    b.pend.push({ lt: lt.linkToken, url: lt.url, t: now(), mode: 'production' });
    await store.set(plaidLib.BANKS_KEY, b);
  }
  const out = await plaidLib.finishLinks({ plaid, store, now });
  assert.deepEqual(out.added.sort(), ['Bank A', 'Bank B', 'Bank C']);
  assert.deepEqual(out.failed.map((x) => x.name), ['Bank Bad']);
  const b = await plaidLib.savedBanks(store, now());
  assert.equal(b.items.length, 3);
  const codes = b.tries.map((x) => `${x.name}:${x.code}`);
  assert.ok(codes.includes('Big OAuth Bank:INSTITUTION_REGISTRATION_REQUIRED'));
  assert.ok(codes.includes('Closed Window Bank:EXIT'));
  assert.match(plaidLib.trySay('INSTITUTION_REGISTRATION_REQUIRED'), /extra approval/);
  assert.match(plaidLib.trySay('EXIT'), /closed before/);
  // Running again adds nothing twice.
  const again = await plaidLib.finishLinks({ plaid, store, now });
  assert.equal(again.added.length, 0);
  assert.equal((await plaidLib.savedBanks(store, now())).items.length, 3);
  // Nothing secret in the saved reasons.
  assert.doesNotMatch(JSON.stringify(b.tries), /access-|pt-/);
  // After 6 hours an old Plaid window is dropped.
  t += 7 * 3600 * 1000;
  assert.equal((await plaidLib.savedBanks(store, t)).pend.length, 0);
});

test('phone bank check: every bank asked at once; a slow bank keeps its last numbers and is named', async () => {
  const seen = [];
  const store = createMemoryStore();
  const t = Date.parse('2026-12-21T19:10:00Z');
  const slow = new Set();
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'production', fetchImpl: multiPlaid(seen, { slow }) });
  for (const p of ['pt-a', 'pt-b', 'pt-c', 'pt-d', 'pt-e']) await plaidLib.addBank({ plaid, store, publicToken: p, name: `Bank ${p.slice(-1).toUpperCase()}`, now: () => t });
  let r = await plaidLib.bankSummary({ plaid, store, now: () => t, force: true, waitMs: 300 });
  assert.equal(r.banks, 5);
  assert.equal(r.failed, 0);
  assert.equal(r.nums.length, 5);
  assert.ok(!seen.includes('/accounts/balance/get'), 'the free saved balances, not the paid live check');
  // Now 4 banks are slow: the check still ends in time, with their last numbers.
  ['access-pt-b', 'access-pt-c', 'access-pt-d', 'access-pt-e'].forEach((x) => slow.add(x));
  const start = Date.now();
  r = await plaidLib.bankSummary({ plaid, store, now: () => t + 60000, force: true, waitMs: 300 });
  assert.ok(Date.now() - start < 2000, 'all banks asked at the same time');
  assert.equal(r.failed, 4);
  assert.equal(r.nums.length, 5);
  assert.match(plaidLib.slowSay(r), /^Bank B did not answer right now, so its numbers are from /);
  assert.match(plaidLib.byBankSay(r.nums), /^At Bank A you have 1 account\. Checking account ending in .*At Bank B you have 1 account\. Checking account ending in/);
});

test('bank record always fits one store key: 10 banks with many accounts and charges (December 21: 5 banks failed to save)', () => {
  const big = (n) => 'x'.repeat(n);
  const items = Array.from({ length: 10 }, (_, b) => ({
    id: `item-${b}-${big(30)}`, at: `access-production-${big(40)}`, name: `Bank ${b}`, mode: 'production', t: 1, cursor: big(400),
    last: { t: 2, nums: Array.from({ length: 20 }, (_, i) => ({ k: 'c', m: String(1000 + i), a: 12345, c: 12345, bk: `Bank ${b}` })), acc: Array.from({ length: 20 }, () => big(90)) },
    tx: Array.from({ length: 20 }, (_, i) => ({ d: `2026-12-${10 + i}`, s: big(110) })),
  }));
  const cache = { t: 3, accounts: Array.from({ length: 60 }, () => big(90)), nums: Array.from({ length: 60 }, () => ({ k: 'c', m: '1234', a: 1, c: 1, bk: big(20) })), charges: [big(100)], failed: 0, slow: [], stale: [] };
  const tries = Array.from({ length: 12 }, () => ({ name: big(40), code: 'OK', t: 1 }));
  const rec = plaidLib.fitBanks({ items, cache, pend: [], tries });
  assert.ok(JSON.stringify(rec).length <= plaidLib.BANKS_BYTES);
  // The bank links themselves are never trimmed.
  assert.equal(rec.items.length, 10);
  assert.ok(rec.items.every((it, i) => it.at === items[i].at && it.cursor === items[i].cursor));
  // A small record is left alone.
  const small = plaidLib.fitBanks({ items: items.slice(0, 1).map((x) => ({ ...x, tx: x.tx.slice(0, 3), last: { ...x.last, nums: x.last.nums.slice(0, 3), acc: x.last.acc.slice(0, 3) } })), cache: null, pend: [], tries: [] });
  assert.equal(small.items[0].last.nums.length, 3);
  assert.equal(small.items[0].tx.length, 3);
});

test('a bank that needs a new sign-in is named, and Sign in again fixes the same link (December 21: Robinhood)', async () => {
  const seen = [];
  const store = createMemoryStore();
  const t = Date.parse('2026-12-21T22:20:00Z');
  const base = multiPlaid(seen);
  let locked = true; const bodies = [];
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname; const body = JSON.parse(opts.body || '{}'); bodies.push({ path, body });
    if (path === '/accounts/get' && body.access_token === 'access-pt-r' && locked) return { ok: false, status: 400, json: async () => ({ error_code: 'ITEM_LOGIN_REQUIRED' }) };
    if (path === '/link/token/get' && body.link_token === 'link-1') return { ok: true, status: 200, json: async () => ({ link_sessions: [{ on_success: { public_token: 'pt-update', metadata: { institution: { name: 'Robinhood' } } } }] }) };
    return base(url, opts);
  };
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'production', fetchImpl });
  await plaidLib.addBank({ plaid, store, publicToken: 'pt-r', name: 'Robinhood', now: () => t });
  await plaidLib.addBank({ plaid, store, publicToken: 'pt-w', name: 'Wells Fargo', now: () => t });
  let r = await plaidLib.bankSummary({ plaid, store, now: () => t, force: true, waitMs: 300 });
  assert.equal(r.relogin, 1);
  assert.match(plaidLib.slowSay(r), /^Robinhood needs you to sign in again: .*click Sign in again next to Robinhood\.$/);
  let b = await plaidLib.savedBanks(store, t);
  assert.equal(b.items.find((x) => x.name === 'Robinhood').need, 'login');
  // Update mode: the bank's own link, no products, and no new link made.
  const it = b.items.find((x) => x.name === 'Robinhood');
  const lt = await plaid.linkToken('dialdesk-owner', it.at);
  const made = bodies.filter((x) => x.path === '/link/token/create').pop().body;
  assert.equal(made.access_token, 'access-pt-r');
  assert.equal(made.products, undefined);
  b.pend.push({ lt: lt.linkToken, url: lt.url, t, mode: 'production', fix: it.id, name: 'Robinhood' });
  await store.set(plaidLib.BANKS_KEY, plaidLib.fitBanks(b));
  locked = false;
  const out = await plaidLib.finishLinks({ plaid, store, now: () => t + 1000 });
  assert.deepEqual(out.added, ['Robinhood (signed in again)']);
  assert.ok(!bodies.some((x) => x.path === '/item/public_token/exchange' && x.body.public_token === 'pt-update'), 'nothing exchanged: same link');
  b = await plaidLib.savedBanks(store, t + 1000);
  assert.equal(b.items.length, 2);
  assert.equal(b.items.find((x) => x.name === 'Robinhood').need, undefined);
  // Asking again does not add it twice.
  assert.deepEqual((await plaidLib.finishLinks({ plaid, store, now: () => t + 2000 })).added, []);
  r = await plaidLib.bankSummary({ plaid, store, now: () => t + 3000, force: true, waitMs: 300 });
  assert.equal(r.failed, 0);
});

test('a bank linked twice is counted once; owner-fixable problems show on the Home page', async () => {
  const seen = [];
  const store = createMemoryStore();
  const t = Date.parse('2026-12-21T22:30:00Z');
  const base = multiPlaid(seen);
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname; const body = JSON.parse(opts.body || '{}');
    if (path === '/accounts/get' && /pt-w2|pt-w1/.test(body.access_token)) return { ok: true, status: 200, json: async () => ({ accounts: [{ account_id: body.access_token + 'x', name: 'Everyday Checking', mask: '4013', type: 'depository', subtype: 'checking', balances: { available: 1, current: 1 } }] }) };
    if (path === '/accounts/get' && body.access_token === 'access-pt-l') return { ok: false, status: 400, json: async () => ({ error_code: 'ITEM_LOCKED' }) };
    return base(url, opts);
  };
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'production', fetchImpl });
  for (const [pt, name] of [['pt-w1', 'Wells Fargo'], ['pt-w2', 'Wells Fargo'], ['pt-l', 'Locked Bank']]) await plaidLib.addBank({ plaid, store, publicToken: pt, name, now: () => t });
  const r = await plaidLib.bankSummary({ plaid, store, now: () => t, force: true, waitMs: 300 });
  assert.equal(r.nums.length, 1, 'the same checking account once');
  assert.deepEqual(r.twice, ['Wells Fargo']);
  assert.deepEqual(r.relog, ['Locked Bank']);
  const say = plaidLib.needsSay(await plaidLib.savedBanks(store, t));
  assert.deepEqual(say, ['Locked Bank needs you to sign in again.', 'Wells Fargo is linked twice. Dialjet counts it once; you can Unlink the extra one.']);
});

test('website budget by category: set a plan, move money, store rule, rollover', async () => {
  const { post, W } = webSetup();
  let r = await post({ a: 'login', pin: W });
  r = await post({ a: 'banktest', k: r.k, p: 'accounts' });
  assert.match(r.body, /<h3>Budget by category<\/h3>/);
  assert.match(r.body, /Make a plan for me from what I really spend/);
  r = await post({ a: 'budplan', k: r.k, p: 'accounts' });
  assert.match(r.body, /There is not enough spending yet to make a plan/);
  r = await post({ a: 'budset', k: r.k, p: 'accounts', c_g: '600', c_r: '200', c_hw: 'abc' });
  assert.match(r.body, /Please type whole dollars only/);
  r = await post({ a: 'budset', k: r.k, p: 'accounts', c_g: '600', c_r: '200', alertpct: '90' });
  assert.match(r.body, /Saved\. Your plan is 800 dollars a month\./);
  assert.match(r.body, /name="c_g" inputmode="numeric" size="6" value="600"/);
  assert.match(r.body, /close \(at 90 percent\)/);
  r = await post({ a: 'budmove', k: r.k, p: 'accounts', from: 'r', to: 'g', amt: '500' });
  assert.match(r.body, /Restaurants and takeout has only 200 dollars left this month\./);
  r = await post({ a: 'budmove', k: r.k, p: 'accounts', from: 'r', to: 'g', amt: '50' });
  assert.match(r.body, /Moved 50 dollars from restaurants and takeout to groceries in this month&#39;s plan\. No money moved between your accounts\./);
  assert.match(r.body, /This month: \$50 from restaurants and takeout to groceries\./);
  r = await post({ a: 'budrule', k: r.k, p: 'accounts', store: 'Ace Hardware', cat: 'hw' });
  assert.match(r.body, /Every charge at Ace Hardware now counts as hardware and home repair, past ones too\./);
  assert.match(r.body, /acehardware → hardware and home repair/);
  r = await post({ a: 'budroll', k: r.k, p: 'accounts' });
  assert.match(r.body, /Each month now starts with just the plan\./);
  // December 22: your own categories, and a past month's plan.
  assert.match(r.body, /<h3>Your own categories<\/h3>/);
  assert.match(r.body, /<h3>Past months<\/h3>/);
  r = await post({ a: 'budmerge', k: r.k, p: 'accounts', from: 'r', to: 'r' });
  assert.match(r.body, /Please pick two different categories\./);
  r = await post({ a: 'budmerge', k: r.k, p: 'accounts', from: 'r', to: 'g' });
  assert.match(r.body, /Saved\. Restaurants and takeout now counts as groceries, past months too\./);
  assert.match(r.body, /restaurants and takeout counts as groceries/);
  r = await post({ a: 'budskip', k: r.k, p: 'accounts', cat: 'hs' });
  assert.match(r.body, /is left out of the budget\. It still shows in spending\./);
  assert.match(r.body, /Put back<\/button>/);
  r = await post({ a: 'budmonth', k: r.k, p: 'accounts', ym: new Date().toISOString().slice(0, 7), m_g: '10' });
  assert.match(r.body, /Please pick a past month\./);
  r = await post({ a: 'budmonth', k: r.k, p: 'accounts', ym: '2026-11', m_g: 'x' });
  assert.match(r.body, /Please type whole dollars, like 300\./);
  r = await post({ a: 'budmonth', k: r.k, p: 'accounts', ym: '2026-11', m_g: '450' });
  assert.match(r.body, /Saved the plan for November\. Other months did not change\./);
  r = await post({ a: 'budmergedel', k: r.k, p: 'accounts', from: 'r' });
  assert.doesNotMatch(r.body, /restaurants and takeout counts as groceries/);
  r = await post({ a: 'budreset', k: r.k, p: 'accounts' });
  assert.match(r.body, /Your categories are back the way the banks sort them\./);
  assert.doesNotMatch(r.body, /Put back<\/button>/);
});
