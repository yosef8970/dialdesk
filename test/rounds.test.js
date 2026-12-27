'use strict';
// Owner, T26: the three test sets scored each round, and the fixes the
// 200 mixed conversations found (bill questions with no bank linked, a
// zman said as a time, replies to a person, order status, calling a named
// store, store hours, store names said alone). Made-up names only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');
const H = require('../src/heard');
const C = require('../scripts/conversations');
const G = require('../scripts/speech-gate');

const r = (t) => rules(H.stripFillers(t));

test('a zman said as a time keeps the real request', () => {
  assert.equal(r('what emails came in today before chatzos').do, 'email');
  assert.equal(r('is the electric bill due before Shabbos').do, 'bill');
  assert.equal(r('is my package coming before shabbos').do, 'packages');
  assert.equal(r('is there a pharmacy open before licht bentching in Flatbush').do, 'nearby');
  // Real zmanim questions are unchanged.
  assert.equal(r('when is shkia').do, 'zmanim');
  assert.equal(r('what time is candle lighting').do, 'zmanim');
  assert.equal(r('mincha before shkia').do, 'minyan');
});

test('a word said twice counts once', () => {
  assert.equal(r('what emails came in today before before chatzos').do, 'email');
});

test('reply to a person opens that person\'s emails', () => {
  assert.deepEqual(r('reply to Avi about the babka, don\'t send yet'), { do: 'mailfrom', name: 'Avi' });
  assert.equal(r('tell Mendy I\'ll call from Flatbush after maariv').do, 'mailfrom');
  assert.equal(r('tell the plumber I\'ll be there at eight').name, 'Plumber');
  assert.notEqual(r('tell me a joke').do, 'mailfrom');
  assert.equal(r('tell me the time').do, 'clock');
  assert.equal(r('reply to my last email').do, 'email');
});

test('order status questions open the orders list', () => {
  for (const t of ['where is my Glatt Mart order for two challahs', 'is my Costco order ready', 'check my Target order and call them']) assert.equal(r(t).do, 'orders', t);
  assert.equal(r('order pizza').do, 'shop');
});

test('writing to someone, and email first when two things are asked', () => {
  assert.equal(r('send an email to Moshe Klein about Shabbos candles').do, 'writemail');
  assert.deepEqual(r('check my emails today and the gas bill'), { do: 'email', next: 'the gas bill' });
});

test('calling a named store, never a car request or an emergency word', () => {
  assert.deepEqual(r('can you dial Strauss Bakery, not the one in Monsey?'), { do: 'call', name: 'strauss bakery' });
  assert.equal(r('call a taxi').do, 'car');
  assert.equal(r('call a car service').do, 'car');
});

test('store hours and store names said alone', () => {
  assert.equal(r('is Moisha\'s in Midwood open half past seven').hours, 1);
  assert.equal(r('is there a pharmacy open').what, 'pharmacy');
  assert.equal(r('Gourmet Glatt in Lakewood').do, 'nearby');
  assert.equal(r('shoprite').do, 'nearby');
  assert.notEqual(r('target practice').do, 'nearby');
});

test('the three sets: plain, fillers and styles, and mixed conversations', async () => {
  const p = G.score();
  assert.equal(p.unasked, 0);
  const s = C.styles();
  assert.equal(s.unasked, 0);
  assert.ok(s.score >= 85, `styles ${s.score}`);
  const c = await C.conversations(20);
  assert.equal(c.fails.dialed, 0);
  assert.equal(c.fails.error, 0);
  assert.equal(c.fails.ended, 0);
  assert.ok(c.score >= 95, `conversations ${c.score}`);
});

test('a bill question with no bank linked answers, not a screen error', async () => {
  const { startServer, Call, PIN } = require('./sim');
  const { createMemoryStore } = require('../src/shop/store');
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store: createMemoryStore() });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false;
    await c.dial(); await c.press(PIN);
    const out = await c.sayWords('is the health insurance bill due before ten after eight?', 0.85);
    assert.doesNotMatch(out.text, /something went wrong/i);
    assert.equal(srv.logs.filter((l) => /"e":"error"/.test(l)).length, 0);
  } finally { await srv.close(); }
});

test('recognizer comparison and the 30-day view on the private Security page', async () => {
  const crypto = require('crypto');
  const T = require('../src/turnlog');
  const { createMemoryStore } = require('../src/shop/store');
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const store = createMemoryStore();
  const at = Date.now();
  await T.record(store, { at, screen: 'main', heard: 'weather', conf: 0.9, did: 'weather', model: 'deepgram_nova-3' });
  await T.record(store, { at, screen: 'main', heard: 'blah', conf: 0.3, did: 'not understood', model: 'deepgram_nova-3' });
  await T.record(store, { at, screen: 'abmail', heard: 'a v i', conf: 0.8, did: 'screen', model: 'googlev2_telephony' });
  const m = T.models(await T.list(store, 30, at));
  const nova = m.find((x) => x.m === 'deepgram_nova-3');
  assert.equal(nova.n, 2);
  assert.equal(nova.understood, 50);
  assert.equal(nova.sure, 60);
  const P = '48291573';
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(P) }, { store, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: P });
  r = await post({ p: 'security', k: r.k });
  assert.match(r.body, /Last 30 days:/);
  assert.match(r.body, /Speech recognizers compared/);
  assert.match(r.body, /Deepgram Nova 3/);
  assert.doesNotMatch(r.body, /\d{3}[-. ]\d{3}[-. ]\d{4}/);
});

test('the call log shows calls by month', async () => {
  const crypto = require('crypto');
  const A = require('../src/activity');
  const { createMemoryStore } = require('../src/shop/store');
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const store = createMemoryStore();
  const at = Date.now();
  await A.record(store, { call: 'c1', start: at - 120000, at, kind: 'signin' });
  const P = '48291573';
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(P) }, { store, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: P });
  r = await post({ p: 'activity', k: r.k });
  assert.match(r.body, /By month/);
  assert.match(r.body, /<td>1<\/td><td>1<\/td>/);
});

test('6a: the greeting says how many new emails there are', async () => {
  const { startServer, Call, PIN } = require('./sim');
  const { createMemoryStore } = require('../src/shop/store');
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store: createMemoryStore() });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false;
    await c.dial();
    const r = await c.press(PIN);
    assert.match(r.text, /You have \d+ new emails?\./);
  } finally { await srv.close(); }
});

test('"wait a second", plag and motzei Shabbos as times, nearby phrasings, help questions', () => {
  assert.deepEqual(r('wait a second, check my emails today and the gas bill'), { do: 'email', next: 'the gas bill' });
  assert.equal(r('what emails came in today before plag').do, 'email');
  assert.equal(r('is Maple Pharmacy in Westgate open right after maariv').do, 'nearby');
  assert.equal(r('any pizza open after shkia in Lakewood').do, 'nearby');
  assert.equal(r('closest hardware store in Toms River, not too far').what, 'hardware store in toms river');
  assert.equal(r('find a grocery near Midwood').do, 'nearby');
  assert.equal(r('what commands work for bakery').do, 'help');
  assert.equal(r('mincha after plag').do, 'minyan');
});
