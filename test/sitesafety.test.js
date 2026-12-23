'use strict';
// Login helper safety (tester, December 21): a wrong password, a code, a
// robot check, a blocked page or a bad key pauses the daily check until the
// owner saves that website again; a wrong password is never tried again,
// even on request; the same-website check uses the Public Suffix List and
// the frame that holds each box; the helper's Dialjet address is fixed.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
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

test('a wrong password, code, robot check, blocked page or bad key pauses the daily check until saved again', async () => {
  const store = createMemoryStore();
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  const bank = (await sites.addSite(store, { name: 'My Bank', url: 'https://www.bank.com/login', ct: CT })).id;
  const power = (await sites.addSite(store, { name: 'Power', url: 'https://www.power.com/login', ct: CT })).id;
  let clock = Date.UTC(2027, 0, 1, 10);
  const now = () => clock;
  const daily = async () => JSON.parse((await sites.runnerRequest(signed(keys, 'sitejob', 'all'), { store, now })).body).sites.map((x) => x.id);
  const result = async (id, st) => {
    const facts = '[]';
    const r = await sites.runnerRequest(signed(keys, 'siteres', 'all', { id, st, facts }, `${id}|${st}|${facts}`), { store, now });
    assert.equal(r.status, 200);
  };
  // Day 1: both are checked; the bank says the password is wrong.
  assert.deepEqual((await daily()).sort(), [bank, power].sort());
  await result(bank, 'wrong'); await result(power, 'ok');
  // Days 2 to 6: the bank is never signed in to again.
  let bankTries = 0;
  for (let day = 2; day <= 6; day++) {
    clock += 24 * 3600 * 1000;
    const ids = await daily();
    if (ids.includes(bank)) bankTries++;
    assert.ok(ids.includes(power), `day ${day}: the other site is still checked`);
    await result(power, 'ok');
  }
  assert.equal(bankTries, 0);
  // Asking for it by name does not try the wrong password either.
  await store.set('sitejob:abcdefabcdef', { ids: [bank, power] });
  const asked = JSON.parse((await sites.runnerRequest(signed(keys, 'sitejob', 'abcdefabcdef'), { store, now })).body).sites.map((x) => x.id);
  assert.deepEqual(asked, [power]);
  // What the phone and the website say.
  const v = await sites.load(store); const f = await sites.facts(store);
  assert.match(sites.siteSay(v.list[0], f[bank], clock), /did not accept the user name or password.*Daily checks of this one are paused until you update it on your website\./);
  // Saved again with a new password: checked again the next day.
  assert.equal((await sites.addSite(store, { id: bank, name: 'My Bank', url: 'https://www.bank.com/login', ct: CT })).id, bank);
  assert.equal((await sites.load(store)).list.length, 2, 'saved in place, not added twice');
  assert.match(sites.siteSay((await sites.load(store)).list[0], (await sites.facts(store))[bank], clock), /saved again, not checked yet/);
  assert.ok((await daily()).includes(bank));
  // A code request (the site would text a code every morning) pauses too,
  // but an on-demand check may still try it.
  for (const st of ['code', 'robot', 'blocked', 'keybad']) {
    await result(power, st);
    clock += 24 * 3600 * 1000;
    assert.ok(!(await daily()).includes(power), st);
    await store.set('sitejob:bbbbbbbbbbbb', { ids: [power] });
    assert.equal(JSON.parse((await sites.runnerRequest(signed(keys, 'sitejob', 'bbbbbbbbbbbb'), { store, now })).body).sites.length, 1, st);
    await sites.addSite(store, { id: power, name: 'Power', url: 'https://www.power.com/login', ct: CT });
    assert.ok((await daily()).includes(power), `${st}: back after saving again`);
  }
  // "failed" and "nologin" (the page did not load) are not paused.
  await result(power, 'failed');
  clock += 24 * 3600 * 1000;
  assert.ok((await daily()).includes(power));
  assert.equal((await sites.addSite(store, { id: 'gone1234', name: 'X', url: 'https://x.com', ct: CT })).why, 'gone');
});

test('same website by the Public Suffix List: look-alikes on shared endings are refused', () => {
  const yes = [['https://secure.pseg.com/a', 'www.pseg.com'], ['https://online.natwest.co.uk/x', 'www.natwest.co.uk'], ['https://login.bank.com.au/', 'bank.com.au'], ['https://myutility.github.io/login', 'myutility.github.io'], ['https://WWW.PSEG.COM/', 'www.pseg.com']];
  const no = [
    ['https://evil-phish.co.uk/login', 'www.natwest.co.uk'], ['https://evil.com.au/', 'bank.com.au'],
    ['https://attacker.github.io/login', 'myutility.github.io'], ['https://evil.pages.dev/', 'mybills.pages.dev'],
    ['https://evil.herokuapp.com/', 'myutility.herokuapp.com'], ['https://evil.netlify.app/', 'power.netlify.app'],
    ['https://pseg.com.evil.net/a', 'www.pseg.com'], ['http://www.pseg.com/a', 'www.pseg.com'],
    ['https://co.uk/', 'co.uk'], ['https://10.0.0.1/', '10.0.0.1'], ['javascript:alert(1)', 'www.pseg.com'],
  ];
  for (const [u, h] of yes) assert.equal(runner.sameSite(u, h), true, `${u} ${h}`);
  for (const [u, h] of no) assert.equal(runner.sameSite(u, h), false, `${u} ${h}`);
  const yml = fs.readFileSync(path.join(__dirname, '..', 'runner', 'login.yml'), 'utf8');
  assert.match(yml, /tldts@\d+\.\d+\.\d+/, 'the list is pinned');
});

test('boxes inside a frame from another website are never typed into; the user name is checked first too', async () => {
  const page = (url) => ({ url: () => url });
  assert.equal(runner.mayType(page('https://www.bank.com/login'), { at: 'https://www.bank.com/login' }, 'www.bank.com'), true);
  assert.equal(runner.mayType(page('https://www.bank.com/login'), { at: 'https://auth.bank.com/frame' }, 'www.bank.com'), true);
  assert.equal(runner.mayType(page('https://www.bank.com/login'), { at: 'https://evil.example/frame' }, 'www.bank.com'), false, 'a cross-site frame on the right page');
  assert.equal(runner.mayType(page('https://evil.example/'), { at: 'https://www.bank.com/frame' }, 'www.bank.com'), false, 'the right frame on a wrong page');
  assert.equal(runner.mayType(page('https://www.bank.com/'), null, 'www.bank.com'), false);
  // A fake page: the user name box is on another website. Nothing is typed.
  const typed = [];
  const box = (at, kind) => ({ isVisible: async () => true, inputValue: async () => '', fill: async (v) => typed.push([kind, v]), evaluate: async () => [], press: async () => {}, click: async () => {}, innerText: async () => '', getAttribute: async () => '' });
  const frame = (url, has) => ({ url: () => url, locator: (sel) => {
    const items = /password/.test(sel) && !/autocomplete="username"/.test(sel) ? has.filter((x) => x === 'pw') : /one-time-code/.test(sel) ? [] : /autocomplete="username"/.test(sel) ? has.filter((x) => x === 'user') : [];
    return { count: async () => items.length, nth: (i) => box(url, items[i]), innerText: async () => '' };
  } });
  const fake = (frames, top) => ({ frames: () => frames, url: () => top, title: async () => 'Sign in', waitForLoadState: async () => {}, route: async () => {} });
  const cred = { u: 'me@example.com', p: 'secret-pw', h: 'www.bank.com' };
  let st = await runner.signIn(fake([frame('https://www.bank.com/login', []), frame('https://evil.example/x', ['user'])], 'https://www.bank.com/login'), cred);
  assert.equal(st, 'blocked');
  st = await runner.signIn(fake([frame('https://www.bank.com/login', ['user']), frame('https://evil.example/x', ['pw'])], 'https://www.bank.com/login'), cred);
  assert.equal(st, 'blocked');
  assert.deepEqual(typed, [], 'nothing typed anywhere');
});

test('the helper\'s Dialjet address comes from the repository variable, never from the start request', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', 'runner', 'login.yml'), 'utf8');
  assert.match(yml, /SITE: \$\{\{ vars\.DIALDESK_SITE \|\| 'https:\/\/mydialdesk\.com' \}\}/);
  assert.doesNotMatch(yml, /inputs\.site/);
});

test('website: a paused site says so, offers "save again", has no Check now after a wrong password; honest bank warning', async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const store = createMemoryStore();
  const W = '48291573';
  const gh = [];
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat', DIALDESK_MASTER_KEY: '9a'.repeat(32) };
  const web = createWebApp(env, { store, fetchImpl: async (u, i) => { if (/api\.github\.com/.test(String(u))) { gh.push(JSON.parse(i.body)); return { ok: true, status: 204, json: async () => ({}) }; } return { ok: false, status: 404, json: async () => ({}) }; }, client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  const keys = await makeKeys();
  await sites.setKeys(store, keys.enc, keys.sig);
  const id = (await sites.addSite(store, { name: 'Verizon', url: 'https://www.verizon.com/signin', ct: CT })).id;
  await store.set(sites.FACTS_KEY, { [id]: { t: Date.now(), st: 'wrong', facts: [], ft: 0 } });
  r = await post({ k: r.k, p: 'sites' });
  assert.match(r.body, /some banks flag or lock sign-ins that come from cloud computers/);
  assert.match(r.body, /For bank balances, use Plaid instead/);
  assert.match(r.body, /Daily checks of this one are paused until you save it again here\./);
  assert.match(r.body, /<summary class="btn ghost small"[^>]*>Change password<\/summary>/);
  assert.match(r.body, /<input type="hidden" name="id" value="[0-9a-f]+">\s*<label class="f">Name to say on the phone <input name="name"[^>]*value="Verizon"/);
  assert.doesNotMatch(r.body, /<input type="hidden" name="id" value="[0-9a-f]+"><button class="ghost small">Check now/);
  assert.match(r.body, /class="lkp"/);
  assert.doesNotMatch(r.body, /id="lk[upm]/, 'no repeated ids');
  r = await post({ a: 'sitecheck', k: r.k, p: 'sites', id });
  assert.match(r.body, /did not accept the password for Verizon last time, so it is not tried again/);
  assert.equal(gh.length, 0, 'GitHub was not started');
  r = await post({ a: 'siteadd', k: r.k, p: 'sites', id, name: 'Verizon', url: 'https://www.verizon.com/signin', ct: CT });
  assert.match(r.body, /Saved again and locked\. Daily checks of it are back on\./);
  assert.equal((await sites.load(store)).list.length, 1);
  r = await post({ a: 'sitecheck', k: r.k, p: 'sites', id });
  assert.match(r.body, /Checking\./);
  assert.equal(gh.length, 1);
});
