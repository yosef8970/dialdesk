'use strict';
// My phone (src/shop/myphone.js): it works inside the page, each owner's
// things are their own, and an email goes out once, only after "Check it".
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');
const { APPS } = require('../src/shop/myphone');

const MSG = { id: 'abc12345', from: 'Avi Cohen <avi@example.com>', subject: '<b>Hello</b>', date: Date.now(), plain: 'See you <script>x</script> soon', attachments: [], unread: true };
function site(pin, { mail = true, sendFails = false } = {}) {
  const store = createMemoryStore(); const sent = [];
  const json = (b) => ({ ok: true, status: 200, json: async () => b });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === 'script.google.com') {
      const q = init.method === 'POST' ? new URLSearchParams(init.body) : u.searchParams;
      if (q.get('op') === 'list') return json({ ids: [MSG.id] });
      if (q.get('op') === 'get') return json(MSG);
      sent.push(Object.fromEntries(q)); if (sendFails) throw new Error('slow');
      return json({ ok: true });
    }
    if (u.pathname.startsWith('/points')) return json({ properties: { forecast: 'https://api.weather.gov/f' } });
    if (u.hostname === 'api.weather.gov') return json({ properties: { periods: [{ name: 'Tonight', temperature: 31, temperatureUnit: 'F', detailedForecast: 'Clear and cold.' }] } });
    if (u.hostname === 'routes.googleapis.com') return json({ routes: [{ distanceMeters: 16093, duration: '1200s', staticDuration: '1200s', description: 'Route 59', legs: [{ steps: [{ navigationInstruction: { instructions: 'Turn right' }, distanceMeters: 100 }] }] }] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(pin), GOOGLE_MAPS_KEY: 'k', ...(mail ? { DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/x/exec', DIALDESK_MAIL_SECRET: 's' } : {}) };
  const web = createWebApp(env, { store, fetchImpl, client: null, log: () => {} });
  const s = { store, sent, cookie: '', k: '' };
  s.go = async (params) => { const o = await web.handle({ params: { p: 'apps', k: s.k, ...params }, cookie: s.cookie }); if (o.setCookie) s.cookie = o.setCookie; s.k = (o.body.match(/name="k" value="([^"]+)"/) || [])[1] || s.k; const m = o.body.match(/<section class="myph[\s\S]*?<\/section>/); return m ? m[0] : o.body; };
  s.login = () => s.go({ a: 'login', pin });
  return s;
}

test('My phone: every app opens inside the page, with no outside links', async () => {
  const s = site('48291573'); await s.login();
  const home = await s.go({});
  for (const a of APPS.filter((x) => !x.opt)) assert.ok(home.includes(`>${a.name}<`), a.name);
  const { ICONS, sprite } = require('../src/shop/theme');
  for (const a of APPS) assert.ok(ICONS[a.mi] && sprite(`#i-${a.mi}"`).includes(`id="i-${a.mi}"`), `${a.name} has its picture`);
  for (const a of APPS.filter((x) => x.v && x.v !== 'web')) {
    const b = await s.go({ v: a.v });
    assert.match(b, /class="phbar"/, a.v);
    if (a.v !== 'qr') assert.doesNotMatch(b, /target="_blank"/, a.v);
    for (const m of b.matchAll(/href="([^"]+)"/g)) assert.match(m[1], /^(https:\/\/dd\.example\/|#|tel:)/, `${a.v}: ${m[1]}`);
    assert.doesNotMatch(b, /undefined|\[object|NaN/, a.v);
  }
});

test('My phone: notes, plans, contacts and to do are saved for this owner only', async () => {
  const a = site('48291573'), b = site('59302684'); await a.login(); await b.login();
  assert.match(await a.go({ a: 'phnote', v: 'notes', text: 'Buy <b>esrog</b> box' }), /Buy &lt;b&gt;esrog/);
  assert.match(await a.go({ a: 'phtodo', v: 'todo', t: 'Call the school' }), /Call the school/);
  assert.match(await a.go({ a: 'phevent', v: 'cal', d: '2027-01-05', h: '14:30', t: 'Dentist' }), /Dentist<\/b>[\s\S]{0,40}2:30 PM/);
  assert.match(await a.go({ a: 'phperson', v: 'people', n: 'Avi', ph: '(732) 555-0100', e: 'avi@example.com' }), /\(732\) 555-0100/);
  assert.match(await a.go({ v: 'people', i: (await a.store.get('ph-people'))[0].id }), /tel:7325550100/);
  for (const v of ['notes', 'todo', 'people']) assert.doesNotMatch(await b.go({ v }), /esrog|school|Avi/);
  assert.doesNotMatch(await b.go({ v: 'cal', d: '2027-01-05' }), /Dentist/);
  const id = (await a.store.get('ph-notes'))[0].id;
  assert.match(await a.go({ v: 'notes', i: id }), /<textarea[^>]*>Buy &lt;b&gt;esrog/);
  await a.go({ a: 'phnotedel', v: 'notes', id });
  assert.equal(await a.store.get('ph-note-' + id), null);
  const t = (await a.store.get('ph-todo'))[0].id;
  assert.match(await a.go({ a: 'phtododone', v: 'todo', id: t }), /phdone/);
  assert.match(await a.go({ a: 'phnote', v: 'notes', text: '4111 1111 1111 1111' }), /card number/);
  assert.match(await a.go({ a: 'phevent', v: 'cal', d: '2027-02-31', t: 'x' }), /choose a day/);
});

test('My phone: nothing saves without the PIN or the form\'s own token', async () => {
  const s = site('48291573');
  await s.go({ a: 'phnote', text: 'x' });
  await s.login();
  await s.go({ a: 'phnote', k: 'wrong', text: 'x' });
  await s.go({ a: 'phsend', k: 'wrong', to: 'a@b.com', text: 'x', n: 'a'.repeat(12) });
  assert.equal(await s.store.get('ph-notes'), null);
  assert.equal(s.sent.length, 0);
});

test('My phone: email is read safely, checked first, and sent once', async () => {
  const s = site('48291573'); await s.login();
  assert.match(await s.go({ v: 'mail' }), /&lt;b&gt;Hello/);
  assert.doesNotMatch(await s.go({ v: 'mail', i: MSG.id }), /<script>|<b>Hello/);
  const chk = await s.go({ a: 'phreview', v: 'mail', to: 'mom@example.com', subject: 'Hi', text: 'Good Shabbos' });
  assert.match(chk, /Send it now/); assert.equal(s.sent.length, 0, 'checking sends nothing');
  const n = chk.match(/name="n" value="([0-9a-f]{12})"/)[1];
  const send = { a: 'phsend', v: 'mail', to: 'mom@example.com', subject: 'Hi', text: 'Good Shabbos', n };
  assert.match(await s.go(send), /Your email was sent/);
  assert.match(await s.go(send), /already sent/);
  assert.equal(s.sent.length, 1); assert.equal(s.sent[0].to, 'mom@example.com');
  assert.match(await s.go({ a: 'phreview', v: 'mail', to: 'nope', text: 'x' }), /does not look right/);
  assert.match(await s.go({ a: 'phsend', v: 'mail', re: MSG.id, to: 'x', text: 'Thanks', n: 'b'.repeat(12) }), /was sent/);
  assert.equal(s.sent[1].op, 'reply');
  const f = site('48291573', { sendFails: true }); await f.login();
  assert.match(await f.go({ ...send }), /did not confirm/);
  assert.match(await site('48291573', { mail: false }).go({ v: 'mail' }), /PIN/);
});

test('My phone: directions, weather and zmanim', async () => {
  const s = site('48291573'); await s.login();
  const r = await s.go({ a: 'phroute', v: 'maps', from: '1 Main St', dest: '2 Main St', mode: 'drive' });
  assert.match(r, /Route 59/); assert.match(r, /<li>[\s\S]{0,40}Turn right/i);
  assert.match(await s.go({ v: 'weather', zip: '10952' }), /31°/);
  assert.match(await s.go({ v: 'zmanim' }), /Shkia/);
});
