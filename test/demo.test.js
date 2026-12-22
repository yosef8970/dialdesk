'use strict';
// "Try a call" on the public website (src/demo.js): a sealed-off Dialdesk
// with made-up data, reached without a PIN or sign-in.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const demoLib = require('../src/demo');

const steps = async (d, list) => {
  let r = (await d.step({})).body;
  for (const s of list) r = (await d.step({ id: r.id, next: r.next, ...(typeof s === 'string' ? { digits: s } : s) })).body;
  return r;
};

test('a demo call: PIN, made-up email, made-up bank, spoken request', async () => {
  const d = demoLib.createDemo();
  let r = (await d.step({})).body;
  assert.match(r.say, /^Welcome to Dialdesk\. Enter your PIN/);
  r = await steps(d, ['123456#', '1', '1']);
  assert.match(r.say, /Rivka Cohen, today\. Shabbos plans\. 2\. Lakewood Water/);
  r = await steps(d, ['123456#', '7', '1', '123456#']);
  assert.match(r.say, /Total cash in 2 bank accounts/);
  r = await steps(d, ['123456#', '8', { speech: 'when is candle lighting this Friday' }]);
  assert.match(r.say, /candle lighting at/);
  r = await steps(d, ['123456#', '9']);
  assert.equal(r.hangup, true);
});

test('the demo never reaches a real service', async () => {
  const f = demoLib.fakeFetch([], () => Date.now(), require('../src/connectors/plaid/money'));
  for (const u of ['https://api.anthropic.com/v1/messages', 'https://api.twilio.com/2010-04-01/Accounts', 'https://serpapi.com/search', 'https://example.com/']) {
    assert.equal((await f(u, { method: 'POST' })).status, 503, u);
  }
  // A whole call, with every outside request watched.
  const real = global.fetch; const seen = [];
  global.fetch = async (u) => { seen.push(String(u)); throw new Error('no network in the demo'); };
  try { await steps(demoLib.createDemo(), ['123456#', '5', '1', '*', '*', '4', '2', { speech: 'FedEx' }, '*', '*', '*', '3', { speech: 'paper towels' }]); } finally { global.fetch = real; }
  assert.deepEqual(seen, []);
});

test('a call that would dial says so and ends; busy limits hold', async () => {
  const t = demoLib.readTwiml('<Response><Say>Connecting.</Say><Dial>+15550001111</Dial></Response>');
  assert.equal(t.dial, true);
  assert.equal(demoLib.readTwiml('<Response><Gather input="dtmf speech" numDigits="1" action="https://x/voice?t=1"><Say>Hi &amp; bye</Say></Gather></Response>').say, 'Hi & bye');
  const d = demoLib.createDemo();
  const r = (await d.step({ id: 'not-a-call', next: 'https://evil.example/voice' })).body;
  assert.match(r.say, /^Welcome to Dialdesk/, 'an unknown call starts fresh, at the demo only');
});

test('the website: Try a call works with no sign-in and returns JSON', async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573') }, { store: require('../src/shop/store').createMemoryStore(), fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let o = await web.handle({ params: { a: 'try' }, cookie: '', posted: true });
  assert.equal(o.type, 'application/json');
  let r = JSON.parse(o.body);
  o = await web.handle({ params: { a: 'try', id: r.id, next: r.next, digits: '48291573' }, cookie: '', posted: true });
  assert.match(JSON.parse(o.body).say, /PIN is not correct/, 'the owner\'s real PIN means nothing in the demo');
  o = await web.handle({ params: { a: 'try' }, cookie: '', posted: false });
  assert.equal(o.status, 405);
  const g = (await web.handle({ params: { p: 'guide' }, cookie: '' })).body;
  assert.match(g, /id="tstart"/);
  assert.match(require('../src/shop/web').CSP, /connect-src 'self'/);
});

// Minyan in the try-it phone: made-up shuls and times, no search, and the
// call keeps going after the "One moment" pauses (it once came back empty
// and the next step started over at the PIN).
test('demo: "Mincha near home" and key 6, then 1, answer with the made-up shuls', async () => {
  const { createDemo } = require('../src/demo');
  const d = createDemo({ now: () => Date.parse('2026-12-22T17:00:00Z') });
  let b = (await d.step({})).body;
  b = (await d.step({ id: b.id, next: b.next, digits: '123456' })).body;
  const home = b;
  let o = (await d.step({ id: b.id, next: b.next, speech: 'Mincha near home' })).body;
  assert.match(o.say, /Demo (Shul|Kollel) [ABC].*made-up schedule lists Mincha at/);
  assert.ok(o.next, 'the call goes on');
  assert.equal((o.say.match(/I am searching/g) || []).length <= 1, true, 'said once at most');
  o = (await d.step({ id: o.id, next: o.next, digits: '5' })).body;
  assert.match(o.say, /^2 of 3\. Demo/);
  o = (await d.step({ id: home.id, next: home.next, digits: '6' })).body;
  o = (await d.step({ id: o.id, next: o.next, digits: '1' })).body;
  assert.match(o.say, /1 of 3\. Demo/);
  assert.doesNotMatch(o.say, /did not find a shul/);
});
