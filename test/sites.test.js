'use strict';
// The login helper (src/sites.js, runner/login-runner.js): the key is made
// and the password locked the way the website's page script does it (Web
// Crypto); Dialjet keeps only the locked copy; only the helper's private
// key opens it; requests are signed; only short facts come back.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Call, PIN } = require('./sim');
const sites = require('../src/sites');
const runner = require('../runner/login-runner');
const money = require('../src/connectors/plaid/money');
const { createMemoryStore } = require('../src/shop/store');
const { sealedStore, localKeyring } = require('../src/connectors/vault');
const { createWebApp } = require('../src/app');
const { hashPin } = require('../src/session');

const subtle = globalThis.crypto.subtle;
const b64 = (buf) => Buffer.from(buf).toString('base64');
const MK = '9a'.repeat(32);
const GH = { DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat', DIALDESK_MASTER_KEY: MK };
const PASSWORD = 'Correct-Horse-9!';

// As the page script: two key pairs, made in the owner's browser.
async function makeKeys() {
  const rsa = await subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const ec = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const [enc, sig, e, s] = await Promise.all([subtle.exportKey('spki', rsa.publicKey), subtle.exportKey('spki', ec.publicKey), subtle.exportKey('pkcs8', rsa.privateKey), subtle.exportKey('pkcs8', ec.privateKey)]);
  return { enc: b64(enc), sig: b64(sig), secret: Buffer.from(JSON.stringify({ e: b64(e), s: b64(s) })).toString('base64'), e: b64(e), s: b64(s) };
}
async function lock(encPub, u, p, h) {
  const iv = crypto.randomBytes(12);
  const pub = await subtle.importKey('spki', Buffer.from(encPub, 'base64'), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const aes = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const d = await subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify({ u, p, h })));
  const k = await subtle.encrypt({ name: 'RSA-OAEP' }, pub, await subtle.exportKey('raw', aes));
  return Buffer.from(JSON.stringify({ v: 1, k: b64(k), iv: b64(iv), d: b64(d) })).toString('base64');
}
function signed(keys, p, jid, extra = {}, body = '') {
  const t = String(Date.now());
  const key = crypto.createPrivateKey({ key: Buffer.from(keys.s, 'base64'), format: 'der', type: 'pkcs8' });
  const sig = crypto.sign('sha256', Buffer.from(`${p}|${jid}|${t}|${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64');
  return { p, jid, t, sig, ...extra };
}
function sealed() {
  const raw = createMemoryStore();
  return { raw, store: sealedStore(raw, localKeyring(MK), { sealedKeys: ['secrets', 'sites', 'sitefacts'] }) };
}

test('the password is locked for the helper only; Dialjet cannot open it, the helper can', async () => {
  const { raw, store } = sealed();
  const keys = await makeKeys();
  assert.equal(await sites.setKeys(store, keys.enc, keys.sig), true);
  assert.equal(await sites.setKeys(store, 'abc', keys.sig), false);
  const ct = await lock(keys.enc, 'me@example.com', PASSWORD, 'www.pseg.com');
  const r = await sites.addSite(store, { name: 'PSE&G', url: 'https://www.pseg.com/login', ct });
  assert.equal(r.ok, true);
  assert.equal((await sites.addSite(store, { name: 'X', url: 'http://x.com', ct })).why, 'url');
  assert.equal((await sites.addSite(store, { name: 'X', url: 'https://x.com', ct: 'plain-password' })).why, 'locked');
  const all = JSON.stringify(await raw.get('sites')) + JSON.stringify(await store.get('sites'));
  assert.doesNotMatch(all, /Correct-Horse|me@example/, 'only the locked copy is kept');
  // Only the helper's private key opens it.
  const out = runner.unlock(ct, crypto.createPrivateKey({ key: Buffer.from(keys.e, 'base64'), format: 'der', type: 'pkcs8' }));
  assert.deepEqual(out, { u: 'me@example.com', p: PASSWORD, h: 'www.pseg.com' });
  const other = await makeKeys();
  assert.throws(() => runner.unlock(ct, crypto.createPrivateKey({ key: Buffer.from(other.e, 'base64'), format: 'der', type: 'pkcs8' })));
  // It types the password only on the website it was locked for.
  assert.equal(runner.sameSite('https://secure.pseg.com/a', 'www.pseg.com'), true);
  assert.equal(runner.sameSite('https://pseg.com.evil.net/a', 'www.pseg.com'), false);
  assert.equal(runner.sameSite('http://www.pseg.com/a', 'www.pseg.com'), false);
});

test('helper requests must be signed; jobs give only locked copies; facts come back short, without long numbers', async () => {
  const { store } = sealed();
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  const ct = await lock(keys.enc, 'u', PASSWORD, 'www.pseg.com');
  const { id } = await sites.addSite(store, { name: 'PSE&G', url: 'https://www.pseg.com/login', ct });
  const other = await makeKeys();
  assert.equal((await sites.runnerRequest(signed(other, 'sitejob', 'all'), { store })).status, 404, 'another key is refused');
  const old = signed(keys, 'sitejob', 'all'); old.t = String(Date.now() - 10 * 60000);
  assert.equal((await sites.runnerRequest(old, { store })).status, 404, 'an old request is refused');
  let r = await sites.runnerRequest(signed(keys, 'sitejob', 'test'), { store });
  assert.deepEqual(JSON.parse(r.body), { sites: [] });
  assert.ok((await sites.load(store)).keyOk, 'the test marks the key as working');
  r = await sites.runnerRequest(signed(keys, 'sitejob', 'all'), { store });
  const job = JSON.parse(r.body);
  assert.equal(job.sites.length, 1);
  assert.equal(job.sites[0].ct, ct);
  assert.doesNotMatch(r.body, /Correct-Horse/);
  const facts = JSON.stringify([{ l: 'Total Amount Due', v: '$112.40' }, { l: 'Payment Due Date', v: 'January 5, 2027' }, { l: 'Account Number', v: '1234 5678 9012' }, { l: '<b>x</b>', v: 'no digits' }]);
  r = await sites.runnerRequest(signed(keys, 'siteres', 'all', { id, st: 'ok', facts }, `${id}|ok|${facts}`), { store });
  assert.equal(r.status, 200);
  const f = (await sites.facts(store))[id];
  assert.deepEqual(f.facts, [{ l: 'Total Amount Due', v: '$112.40' }, { l: 'Payment Due Date', v: 'January 5, 2027' }]);
  // A changed result (not what was signed) is refused.
  r = await sites.runnerRequest(signed(keys, 'siteres', 'all', { id, st: 'ok', facts: '[]' }, `${id}|ok|${facts}`), { store });
  assert.equal(r.status, 404);
  // Fresh: the daily check skips it.
  r = await sites.runnerRequest(signed(keys, 'sitejob', 'all'), { store });
  assert.equal(JSON.parse(r.body).sites.length, 0);
  // Bills due: the amount and date from the website.
  const v = await sites.load(store);
  const bills = sites.billsFromSites(v, await sites.facts(store), Date.parse('2026-12-21T15:00:00Z'));
  assert.deepEqual(bills.map((b) => [b.co, b.a, b.due]), [['PSE&G', 11240, '2027-01-05']]);
  assert.match(money.billsSay([], [], Date.parse('2026-12-21T15:00:00Z'), { sites: bills }), /^From your accounts on websites: PSE&G, 112 dollars and 40 cents, due Tuesday, January 5\./);
  // A code request: said plainly, never typed.
  r = await sites.runnerRequest(signed(keys, 'siteres', 'all', { id, st: 'code', facts: '[]' }, `${id}|code|[]`), { store });
  assert.match(sites.siteSay(v.list[0], (await sites.facts(store))[id], Date.now()), /did not finish: the website asked for a code sent to your phone\. Dialjet never types codes.* Last time, just now: Total amount due: 112 dollars and 40 cents\./);
});

test('the helper reads only amounts and dates from the page', () => {
  const f = runner.readFacts('Welcome back\nAccount 12345678\nCurrent Balance $1,204.33\nMinimum Payment Due $35.00\nPayment Due Date 01/15/2027\nPay now');
  assert.deepEqual(f, [{ l: 'Minimum Payment Due', v: '$35.00' }, { l: 'Current Balance', v: '$1,204.33' }, { l: 'Payment Due Date', v: '01/15/2027' }]);
  const src = require('fs').readFileSync(require.resolve('../runner/login-runner'), 'utf8');
  assert.doesNotMatch(src, /anthropic|openai|console\.log\((?!JSON\.stringify\(\{ step)/, 'no AI; logs are steps only');
});

test('website: make the key, test it, add a site (locked), check now starts GitHub', async () => {
  const store = createMemoryStore();
  const W = '48291573';
  const gh = [];
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), ...GH };
  const web = createWebApp(env, { store, fetchImpl: async (u, i) => { if (/api\.github\.com/.test(String(u))) { gh.push({ url: String(u), body: JSON.parse(i.body) }); return { ok: true, status: 204, json: async () => ({}) }; } return { ok: false, status: 404, json: async () => ({}) }; }, client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  r = await post({ k: r.k, p: 'sites' });
  assert.match(r.body, /Step 1: Make the helper's key/);
  assert.match(r.body, /https:\/\/github\.com\/someone\/dialdesk-chat\/settings\/secrets\/actions\/new/);
  const keys = await makeKeys();
  r = await post({ a: 'sitekeys', k: r.k, p: 'sites', enc: keys.enc, sig: keys.sig });
  assert.match((r.body.match(/class="msg[^"]*"[^>]*>[^<]*/) || [""])[0], /Saved\. Now click &quot;Test the key&quot;/);
  r = await post({ a: 'sitetest', k: r.k, p: 'sites' });
  assert.match(r.body, /Testing\./);
  assert.match(gh[0].url, /someone\/dialdesk-chat\/actions\/workflows\/login\.yml\/dispatches$/);
  assert.equal(gh[0].body.inputs.jid, 'test');
  assert.match(r.body, /data-lk="add" data-pub="/);
  assert.doesNotMatch(r.body, /<input[^>]*class="lkp"[^>]*name=/, 'the password box has no name, so it is never sent');
  const ct = await lock(keys.enc, 'u', PASSWORD, 'www.verizon.com');
  r = await post({ a: 'siteadd', k: r.k, p: 'sites', name: 'Verizon', url: 'https://www.verizon.com/signin', ct });
  assert.match(r.body, /Saved and locked\./);
  assert.match(r.body, /<b>Verizon<\/b>/);
  r = await post({ a: 'sitecheck', k: r.k, p: 'sites' });
  assert.match(r.body, /Checking\. It takes about 2 minutes/);
  assert.match(gh[1].body.inputs.jid, /^[0-9a-f]{12}$/);
  r = await post({ a: 'siteon', k: r.k, p: 'sites', on: 'off' });
  assert.match(r.body, /The login helper is off/);
  r = await post({ a: 'sitecheck', k: r.k, p: 'sites' });
  assert.match(r.body, /The login helper is off\./);
  assert.doesNotMatch(JSON.stringify(await store.get('sites')), /Correct-Horse/);
});

test('by phone: 7, 3 (bills, with no bank linked) asks the PIN, reads each website account, and a check now waits for the helper', async () => {
  const srv = await startServer(GH);
  try {
    const keys = await makeKeys();
    await sites.setKeys(srv.store, keys.enc, keys.sig);
    const { id } = await sites.addSite(srv.store, { name: 'PSE&G', url: 'https://www.pseg.com/login', ct: await lock(keys.enc, 'u', PASSWORD, 'www.pseg.com') });
    const c = new Call(srv);
    c.classic = false;
    c.autoStepUp = false;
    await c.dial();
    await c.press(PIN);
    // Money 3 is bills and budget; with no bank linked, it opens the website accounts.
    let r = await c.press('7');
    assert.match(r.text, /For bills on websites, press 3\./);
    r = await c.press('3');
    assert.match(r.text, /Your accounts are private\./);
    r = await c.press(PIN);
    assert.match(r.text, /Your accounts on websites\. 1: PSE&G: not checked yet\./);
    r = await c.press('1');
    assert.match(r.text, /Checking PSE&G\. It takes about 2 minutes\./);
    const jid = srv.calls.github[0].body.inputs.jid;
    const facts = JSON.stringify([{ l: 'Amount Due', v: '$80.00' }]);
    await sites.runnerRequest(signed(keys, 'siteres', jid, { id, st: 'ok', facts }, `${id}|ok|${facts}`), { store: srv.store });
    if (!/Amount Due/.test(r.text)) r = await c.post(c.next, {});
    assert.match(r.text, /PSE&G, checked just now\. Amount due: 80 dollars/);
    assert.doesNotMatch(JSON.stringify(srv.logs), /Correct-Horse|PSE|80\.00/);
  } finally { await srv.close(); }
});

test('safe clicks: offers and call-back buttons only; the owner picks one by phone and the next check clicks only it', async () => {
  assert.ok(runner.safeLabel('Activate offer'));
  assert.ok(runner.safeLabel('Request a call back'));
  assert.ok(runner.safeLabel('Call me'));
  for (const bad of ['Pay now', 'Transfer', 'Buy', 'Activate and pay', 'Send money', 'Cancel', 'Activate card', 'Sign in']) assert.equal(runner.safeLabel(bad), false, bad);
  const srv = await startServer(GH);
  try {
    const keys = await makeKeys();
    await sites.setKeys(srv.store, keys.enc, keys.sig);
    const { id } = await sites.addSite(srv.store, { name: 'Chase', url: 'https://www.chase.com/login', ct: await lock(keys.enc, 'u', PASSWORD, 'www.chase.com') });
    // The daily check saw two offers, one call-back button and a pay button.
    const facts = JSON.stringify([{ l: 'Statement Balance', v: '$120.00' }]);
    const acts = JSON.stringify({ a: [{ l: 'Activate offer', c: '5% back at Target, up to $10' }, { l: 'Request a call back', c: 'Talk to a banker 4111 1111 1111 1111' }, { l: 'Pay now', c: 'Pay your bill' }], done: '' });
    let res = await sites.runnerRequest(signed(keys, 'siteres', 'all', { id, st: 'ok', facts, acts }, `${id}|ok|${facts}|${acts}`), { store: srv.store });
    assert.equal(res.status, 200);
    const saved = (await sites.facts(srv.store))[id].acts;
    assert.deepEqual(saved.map((x) => x.l), ['Activate offer', 'Request a call back'], 'never a pay button');
    assert.doesNotMatch(JSON.stringify(saved), /4111/, 'no long numbers kept');
    // An older helper that signs without the acts part still works.
    res = await sites.runnerRequest(signed(keys, 'siteres', 'all', { id, st: 'ok', facts }, `${id}|ok|${facts}`), { store: srv.store });
    assert.equal(res.status, 200);
    assert.equal((await sites.facts(srv.store))[id].acts.length, 2, 'the buttons seen before are kept');

    const c = new Call(srv);
    c.classic = false;
    c.autoStepUp = false;
    await c.dial();
    await c.press(PIN);
    await c.press('7');
    await c.press('3');
    let r = await c.press(PIN);
    assert.match(r.text, /2 offers or call-back buttons on the page\./);
    assert.match(r.text, /For offers and call-back buttons, press 0\./);
    r = await c.press('0');
    // A bank's offers are never clicked (owner, A3); its call-back button is.
    assert.match(r.text, /^Chase: Your bank doesn't allow Dialjet to add offers\. You can add them in the bank's app\. Offers and call-back buttons\. 1: Chase, Request a call back: Talk to a banker\./);
    assert.doesNotMatch(r.text, /Activate offer/);
    assert.match(r.text, /it never pays, buys or moves money/);
    assert.equal(await sites.chooseClick(srv.store, id, { l: 'Activate offer', c: '' }), false, 'refused even if asked directly');
    r = await c.press('1');
    assert.match(r.text, /^Chase: Request a call back, Talk to a banker\. To have Dialjet click it now, press 1\./);
    r = await c.press('1');
    assert.match(r.text, /Signing in to Chase to click Request a call back\./);
    const jid = srv.calls.github[0].body.inputs.jid;
    // The helper is told which button, and only that one.
    const job = JSON.parse((await sites.runnerRequest(signed(keys, 'sitejob', jid), { store: srv.store })).body);
    assert.deepEqual(job.sites[0].click, { l: 'Request a call back', c: 'Talk to a banker' });
    const after = JSON.stringify({ a: [{ l: 'Activate offer', c: '5% back at Target, up to $10' }], done: 'Request a call back' });
    await sites.runnerRequest(signed(keys, 'siteres', jid, { id, st: 'ok', facts, acts: after }, `${id}|ok|${facts}|${after}`), { store: srv.store });
    if (!/Done:/.test(r.text)) r = await c.post(c.next, {});
    assert.match(r.text, /Chase, checked just now\. Done: Request a call back, Talk to a banker\./);
    // A store's offer (not a bank) can still be turned on.
    assert.equal(sites.bankSite({ name: 'Kohls', url: 'https://www.kohls.com' }), false);
    assert.equal(sites.bankSite({ name: 'Citi Cards', url: 'https://online.citi.com' }), true);
    assert.equal(await srv.store.get(sites.CLICK_KEY(id)), null, 'a choice is used once');
    assert.doesNotMatch(JSON.stringify(srv.logs), /Correct-Horse|Target|Chase/);
  } finally { await srv.close(); }
});

test('R1 call back: offered after the wait, never just done; one per job; only the saved number; never at night', async () => {
  const srv = await startServer(GH);
  const cb = require('../src/callback');
  const alertcalls = require('../src/alertcalls');
  try {
    const keys = await makeKeys();
    await sites.setKeys(srv.store, keys.enc, keys.sig);
    const { id } = await sites.addSite(srv.store, { name: 'PSE&G', url: 'https://www.pseg.com/login', ct: await lock(keys.enc, 'u', PASSWORD, 'www.pseg.com') });
    const go = async () => {
      const c = new Call(srv); c.classic = false; c.autoStepUp = false;
      await c.dial(); await c.press(PIN); await c.press('7'); await c.press('3'); await c.press(PIN);
      await c.press('1');
      return c;
    };
    // No number saved for alert calls: no offer.
    let c = await go();
    let r = await c.press('*');
    assert.match(r.text, /^The answer will be here when you call back\./);
    // A saved number: offered, and only key 1 asks for it.
    await alertcalls.save(srv.store, { on: false, to: '+12015550123', from: '+12015550100', kinds: [] });
    c = await go();
    r = await c.press('*');
    assert.match(r.text, /^To have Dialjet call you back when the answer is ready, press 1\./);
    assert.equal(r.gather.input, 'dtmf');
    r = await c.press('1');
    assert.match(r.text, /^OK\. Dialjet will call your phone once when the answer is ready\./);
    let jobs = await cb.list(srv.store);
    assert.equal(jobs.length, 1);
    const calls = [];
    const place = async (o) => { calls.push(o); return true; };
    const env = { ACCOUNT_SID: 'AC' + '0'.repeat(32), AUTH_TOKEN: 'x' };
    const day = () => Date.parse('2026-12-21T17:00:00Z'); // Monday noon in New Jersey
    // Not ready yet: no call.
    assert.equal(await cb.due({ env, store: srv.store, now: day, place }), 'waiting');
    const jid = srv.calls.github[srv.calls.github.length - 1].body.inputs.jid;
    const facts = JSON.stringify([{ l: 'Amount Due', v: '$80.00' }]);
    await sites.runnerRequest(signed(keys, 'siteres', jid, { id, st: 'ok', facts }, `${id}|ok|${facts}`), { store: srv.store });
    // Ready, but 11:30 at night: it waits.
    assert.equal(await cb.due({ env, store: srv.store, now: () => Date.parse('2026-12-22T04:30:00Z'), place }), 'late');
    assert.equal(calls.length, 0);
    jobs = await cb.list(srv.store);
    jobs[0].at = day() - 3600e3; await srv.store.set(cb.KEY, { jobs });
    assert.equal(await cb.due({ env, store: srv.store, now: day, place }), 'called');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].to, '+12015550123', 'only the saved number');
    assert.doesNotMatch(calls[0].text, /80/, 'no amounts said');
    // One per job.
    assert.equal(await cb.due({ env, store: srv.store, now: day, place }), 'none');
    assert.equal(calls.length, 1);
    assert.doesNotMatch(JSON.stringify(srv.logs), /2015550123/);
  } finally { await srv.close(); }
});
