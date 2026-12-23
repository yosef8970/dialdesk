'use strict';
// A7 (owner, Dec 23): the "Bills on websites" page. One status per site
// with a capitalized name; exactly what stopped it; Check now, Change
// password and Remove on one row; what the helper is for; a warning before
// a big store; and a note after 3 robot checks or code requests in a row.
// The safety rules are unchanged: it stops at each of these, every time.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const sites = require('../src/sites');
const runner = require('../runner/login-runner');
const { createMemoryStore } = require('../src/shop/store');

const subtle = globalThis.crypto.subtle;
const b64 = (buf) => Buffer.from(buf).toString('base64');
async function makeKeys() {
  const rsa = await subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const ec = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const [enc, sig, s] = await Promise.all([subtle.exportKey('spki', rsa.publicKey), subtle.exportKey('spki', ec.publicKey), subtle.exportKey('pkcs8', ec.privateKey)]);
  return { enc: b64(enc), sig: b64(sig), s: b64(s) };
}
const CT = Buffer.from(JSON.stringify({ v: 1, k: 'AAAA', iv: 'AAAA', d: 'AAAA' })).toString('base64');
function signed(keys, p, jid, extra = {}, body = '') {
  const t = String(Date.now());
  const key = crypto.createPrivateKey({ key: Buffer.from(keys.s, 'base64'), format: 'der', type: 'pkcs8' });
  const sig = crypto.sign('sha256', Buffer.from(`${p}|${jid}|${t}|${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64');
  return { p, jid, t, sig, ...extra };
}
const result = (keys, id, st) => signed(keys, 'siteres', 'all', { id, st, facts: '[]' }, `${id}|${st}|[]`);

test('A7: each stop reason is said exactly, and each one pauses daily checks', async () => {
  const store = createMemoryStore();
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  const id = (await sites.addSite(store, { name: 'con edison', url: 'https://www.coned.com/login', ct: CT })).id;
  const site = (await sites.load(store)).list[0];
  assert.equal(site.name, 'Con Edison', 'names are capitalized');
  const words = { code: 'asked for a code sent to your phone', robot: 'showed a robot check', approve: 'asked to approve on your phone', card: 'asked for a card number' };
  for (const [st, w] of Object.entries(words)) {
    await sites.addSite(store, { id, name: 'Con Edison', url: 'https://www.coned.com/login', ct: CT });
    const r = await sites.runnerRequest(result(keys, id, st), { store });
    assert.equal(r.status, 200, st);
    const f = (await sites.facts(store))[id];
    assert.ok(sites.paused(f), `${st} pauses the daily check`);
    const said = sites.siteSay(site, f, Date.now());
    assert.ok(said.includes(`the website ${w}.`), `${st}: ${said}`);
    assert.equal(said.split('did not finish').length, 2, 'said once');
  }
  // An unknown stop is refused, as before.
  assert.equal((await sites.runnerRequest(result(keys, id, 'typed'), { store })).status, 404);
});

test('A7: after 3 robot checks or code requests in a row, it says once that daily checks stopped; a good check resets it', async () => {
  const store = createMemoryStore();
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  const id = (await sites.addSite(store, { name: 'Water', url: 'https://www.water.com/login', ct: CT })).id;
  const site = (await sites.load(store)).list[0];
  const daily = async () => JSON.parse((await sites.runnerRequest(signed(keys, 'sitejob', 'all'), { store, now: () => Date.now() + 86400000 })).body).sites.map((x) => x.id);
  for (const st of ['robot', 'code']) await sites.runnerRequest(result(keys, id, st), { store });
  let f = (await sites.facts(store))[id];
  assert.equal(f.n, 2);
  assert.doesNotMatch(sites.siteSay(site, f, Date.now()), /in a row/);
  assert.deepEqual(await daily(), [], 'paused after the first stop, as before');
  await sites.runnerRequest(result(keys, id, 'approve'), { store });
  f = (await sites.facts(store))[id];
  assert.equal(f.n, 3);
  assert.ok(sites.streakStopped(f));
  const said = sites.siteSay(site, f, Date.now());
  assert.match(said, /3 checks in a row hit a robot check or a code request, so Dialjet stopped checking it every day\. The last one: the website asked to approve on your phone/);
  assert.equal(said.split('in a row').length, 2, 'said once');
  assert.deepEqual(await daily(), []);
  await sites.runnerRequest(result(keys, id, 'ok'), { store });
  f = (await sites.facts(store))[id];
  assert.equal(f.n, undefined, 'a good check starts the count again');
  // A load failure is not a code or robot check: it does not count.
  await sites.runnerRequest(result(keys, id, 'code'), { store });
  await sites.runnerRequest(result(keys, id, 'failed'), { store });
  assert.equal((await sites.facts(store))[id].n, undefined);
});

test('A7: the helper tells a card number and an approval apart from a code, and still stops', () => {
  assert.equal(runner.stopKind('Enter the verification code we sent to your phone', true), 'code');
  assert.equal(runner.stopKind('Please enter your card number to verify it is you. Security code', true), 'card');
  assert.equal(runner.stopKind('We sent a notification to your phone. Approve the sign-in on your phone to continue.', false), 'approve');
  assert.equal(runner.stopKind('Check your app to approve', false), 'approve');
  assert.equal(runner.stopKind('Welcome back. Amount due $40.00', false), '');
  const src = require('fs').readFileSync(require.resolve('../runner/login-runner'), 'utf8');
  assert.match(src, /\{ const k = await askedFor\(page\); if \(k\) return k; \}\n\s*const pwBox/, 'stops before typing');
  assert.match(src, /\{ const k = await askedFor\(page\); if \(k\) return k; \}\n\s*const still/, 'stops after signing in');
});

test('A7: big stores get a warning first, and can be added anyway; store card bills are not warned', async () => {
  const store = createMemoryStore();
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  for (const [url, label] of [['https://www.amazon.com/ap/signin', 'Amazon'], ['https://www.walmart.com/account/login', 'Walmart'], ['https://www.target.com/login', 'Target'], ['https://www.bestbuy.com/identity/signin', 'Best Buy']]) {
    const r = await sites.addSite(store, { name: 'shop', url, ct: CT });
    assert.deepEqual([r.ok, r.why, r.store], [false, 'big', label]);
  }
  assert.equal((await sites.addSite(store, { name: 'Costco', url: 'https://example.com/login', ct: CT })).why, 'big', 'by name too');
  const say = sites.bigStoreSay('Amazon');
  assert.match(say, /almost always blocks automatic sign-ins from servers/);
  assert.match(say, /has no bill/);
  assert.match(say, /Email, then packages/);
  assert.match(say, /Add it anyway/);
  assert.equal((await sites.load(store)).list.length, 0, 'nothing saved without "anyway"');
  assert.ok((await sites.addSite(store, { name: 'Amazon', url: 'https://www.amazon.com/ap/signin', ct: CT, anyway: true })).ok);
  assert.ok((await sites.addSite(store, { name: 'Target card', url: 'https://rcam.target.com/login', ct: CT })).ok, 'a store card bill site is fine');
  assert.ok((await sites.addSite(store, { name: 'PSE&G', url: 'https://nj.myaccount.pseg.com/', ct: CT })).ok);
  assert.equal((await sites.load(store)).list[2].name, 'PSE&G', 'a name with capitals stays as typed');
});

test('A7: the website page: what it is for, one status per site, one row of buttons, the store warning', async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const store = createMemoryStore();
  const W = '48291573';
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat', DIALDESK_MASTER_KEY: '9a'.repeat(32) };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  const id = (await sites.addSite(store, { name: 'verizon', url: 'https://www.verizon.com/signin', ct: CT })).id;
  await store.set(sites.FACTS_KEY, { [id]: { t: Date.now(), st: 'code', facts: [], ft: 0 } });
  r = await post({ k: r.k, p: 'sites' });
  assert.match(r.body, /What it is for:<\/b> bills with an amount due, like electric, gas, water, phone, internet, insurance and credit cards/);
  assert.match(r.body, /<b>Verizon<\/b>/);
  assert.equal((r.body.match(/asked for a code sent to your phone/g) || []).length, 1, 'one status for the site');
  assert.equal((r.body.match(/paused until/g) || []).length, 1, 'the pause is said once');
  const row = (r.body.match(/<div class="siterow"[\s\S]*?<\/li>/) || [''])[0];
  const order = ['Check now', 'Change password', 'Remove'].map((w) => row.indexOf(w));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], 'Check now, Change password, Remove on one row');
  assert.match(r.body, /Amazon, Walmart, Target, Best Buy and other big stores almost always block automatic sign-ins from servers/);
  assert.match(r.body, /name="anyway" value="1"> Add it anyway/);
  // Safety words stay on the page.
  assert.match(r.body, /It types the password only on the website you gave/);
  assert.match(r.body, /If a website asks for a code or shows a robot check, it stops/);
  assert.match(r.body, /No AI sees the page/);
  assert.match(r.body, /It never pays, buys or moves money/);
  // Adding a big store: the warning, and nothing saved.
  r = await post({ a: 'siteadd', k: r.k, p: 'sites', name: 'Amazon', url: 'https://www.amazon.com/ap/signin', ct: CT });
  assert.match(r.body, /Amazon almost always blocks automatic sign-ins/);
  assert.equal((await sites.load(store)).list.length, 1);
  r = await post({ a: 'siteadd', k: r.k, p: 'sites', name: 'Amazon', url: 'https://www.amazon.com/ap/signin', ct: CT, anyway: '1' });
  assert.match(r.body, /Saved and locked/);
  assert.equal((await sites.load(store)).list.length, 2);
});
