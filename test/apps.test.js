'use strict';
// The App Center: each owner's list is their own, and only safe web
// addresses are saved.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');
const apps = require('../src/shop/apps');

function site(pin) {
  const store = createMemoryStore();
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(pin) }, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  const s = { web, store, cookie: '', k: '' };
  s.go = async (params) => { const o = await web.handle({ params: { k: s.k, ...params }, cookie: s.cookie }); if (o.setCookie) s.cookie = o.setCookie; s.k = (o.body.match(/name="k" value="([^"]+)"/) || [])[1] || s.k; return o.body; };
  s.login = () => s.go({ a: 'login', pin });
  return s;
}

test('App Center: two people\'s apps never mix, and one sign-in does not open the other', async () => {
  const a = site('48291573'); const b = site('59302684');
  await a.login(); await b.login();
  assert.match(await a.go({ a: 'appadd', name: 'My clinic', url: 'clinic.example.com' }), /Added My clinic\./);
  await a.go({ a: 'appdel', id: 'parking' });
  const pa = await a.go({ p: 'apps', v: 'web' }); const pb = await b.go({ p: 'apps', v: 'web' });
  assert.match(pa, /href="https:\/\/clinic\.example\.com\/" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(pa, /class="appt" href="https:\/\/parkmobile/);
  assert.doesNotMatch(pb, /clinic/);
  assert.match(pb, /parkmobile/);
  assert.equal(await b.store.get('apps'), null);
  const crossed = await b.web.handle({ params: { p: 'apps' }, cookie: a.cookie });
  assert.match(crossed.body, /Your Dialjet PIN/);
});

test('App Center: nothing shows or saves without signing in', async () => {
  const s = site('48291573');
  assert.doesNotMatch(await s.go({ p: 'apps', v: 'web' }), /class="myph/);
  await s.go({ a: 'appadd', name: 'X', url: 'x.com' });
  assert.equal(await s.store.get('apps'), null);
  await s.login();
  await s.go({ a: 'appadd', k: 'wrong', name: 'X', url: 'x.com' });
  assert.equal(await s.store.get('apps'), null);
});

test('App Center: only plain https addresses; names are escaped; limits and add back', async () => {
  for (const u of ['javascript:alert(1)', 'http://x.com', 'https://me:pw@x.com', 'https://127.0.0.1/', 'localhost', 'data:text/html,x', '', 'https://x.com/' + 'a'.repeat(400)]) assert.equal(apps.cleanUrl(u), '', u);
  assert.equal(apps.cleanUrl('mybank.com'), 'https://mybank.com/');
  const s = site('48291573'); await s.login();
  assert.match(await s.go({ a: 'appadd', name: '<img src=x>&', url: 'ok.example.com/?a="b"&c=1' }), /img src=x &amp;/);
  assert.doesNotMatch(await s.go({ p: 'apps', v: 'web' }), /<img src=x/);
  assert.match(await s.go({ a: 'appadd', name: 'again', url: 'ok.example.com/?a="b"&c=1' }), /already in your list/);
  assert.match(await s.go({ a: 'appadd', name: 'porn', url: 'bad.example.com' }), /cannot be added here/);
  for (let i = 0; i < 40; i++) await apps.add(s.store, { name: 'App ' + i, url: `https://a${i}.example.com/${'a'.repeat(260)}` });
  const saved = await s.store.get('apps');
  assert.equal(saved.mine.length, apps.MAX);
  assert.ok(JSON.stringify(saved).length < 16000, 'fits in one store item');
  await s.go({ a: 'appdel', id: 'maps' });
  assert.match(await s.go({ p: 'apps', v: 'web' }), /Add back the starting apps/);
  await s.go({ a: 'appback' });
  assert.match(await s.go({ p: 'apps', v: 'web' }), /google\.com\/maps/);
});

test('App Center: well-known apps and banks add in one click, only for that owner', async () => {
  const a = site('48291573'); const b = site('59302684');
  await a.login(); await b.login();
  await a.go({ a: 'appadd', name: 'Chase', url: 'https://www.chase.com/' });
  const pa = await a.go({ p: 'apps', v: 'web' });
  assert.match(pa, /class="appt" href="https:\/\/www\.chase\.com\/"/);
  assert.doesNotMatch(pa, /aria-label="Add Chase"/, 'not offered twice');
  const pb = await b.go({ p: 'apps', v: 'web' });
  assert.doesNotMatch(pb, /class="appt" href="https:\/\/www\.chase\.com\/"/);
  assert.match(pb, /aria-label="Add Chase"/);
  assert.doesNotMatch(pa, /cloud phone/i);
});

test('public /apps page: safe https links, all of them, and the Worker serves it', async () => {
  const { CATALOG } = require('../src/shop/appcatalog');
  const html = await site('48291573').go({ p: 'web-apps' });
  assert.match(html, /Well-known apps on your computer/);
  for (const [, rows] of CATALOG) for (const [n, u] of rows) { assert.ok(apps.cleanUrl(u), u); assert.ok(html.includes(`href="${u}" target="_blank" rel="noopener noreferrer"`), n); }
  assert.match(require('../src/worker-code').workerCode('https://example.twil.io'), /"\/apps":"web-apps"/);
});
