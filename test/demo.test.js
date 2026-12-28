'use strict';
// "Try a call" on the public website (src/demo.js): a sealed-off Dialjet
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
  assert.match(r.say, /^Welcome to Dialjet\. Enter your PIN/);
  r = await steps(d, ['123456#', '1', '1']);
  assert.match(r.say, /Rivka Cohen, today\. Shabbos plans\. 2\. Lakewood Water/);
  r = await steps(d, ['123456#', '7', '1', '123456#']);
  assert.match(r.say, /Cash: [\d,]+ dollars.* in 2 accounts\./);
  r = await steps(d, ['123456#', { speech: 'when is candle lighting this Friday' }]);
  assert.match(r.say, /candle lighting at/);
  // Main 9 (hang up) is gone (owner, R1): it is not an option.
  r = await steps(d, ['123456#', '9']);
  assert.match(r.say, /That key is not an option/);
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
  assert.match(r.say, /^Welcome to Dialjet/, 'an unknown call starts fresh, at the demo only');
});

test('the website: Try a call works with no sign-in and returns JSON', async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573'), DIALDESK_DEMO: 'on' }, { store: require('../src/shop/store').createMemoryStore(), fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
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
  assert.match(o.say, /Demo (Shul|Kollel) [ABC].*Mincha at .*from the demo's made-up schedule/);
  assert.ok(o.next, 'the call goes on');
  assert.equal((o.say.match(/I am searching/g) || []).length <= 1, true, 'said once at most');
  o = (await d.step({ id: o.id, next: o.next, digits: '5' })).body;
  assert.match(o.say, /^2 of 3\. Demo/);
  o = (await d.step({ id: home.id, next: home.next, digits: '6' })).body;
  o = (await d.step({ id: o.id, next: o.next, digits: '1' })).body;
  assert.match(o.say, /1 of 3\. Demo/);
  assert.doesNotMatch(o.say, /did not find a shul/);
});

// Tester list 6: only the public site has the demo (DIALDESK_DEMO=on). An
// owner's own site answers 404 and shows no Try a call card.
test('an owner site without DIALDESK_DEMO: a=try is 404, and no Try a call card', async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573') }, { store: require('../src/shop/store').createMemoryStore(), fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  const o = await web.handle({ params: { a: 'try' }, cookie: '', posted: true });
  assert.equal(o.status, 404);
  for (const params of [{ p: 'guide' }, {}]) {
    const g = (await web.handle({ params, cookie: '' })).body;
    assert.doesNotMatch(g, /id="tstart"|<h3>Try a call/);
    assert.match(g, /id="pad"/, 'the keypad is still there');
  }
});

// Tester list 6: full sentences never leave the visitor in silence.
test('demo: spoken sentences always answer and keep the call going', async () => {
  const { createDemo } = require('../src/demo');
  const d = createDemo({});
  for (const w of ['read my email', 'read me my emails', 'do I have any new mail', 'directions to ShopRite', 'send an email to Rivka', 'what is the Trump account', 'how is the stock market']) {
    let b = (await d.step({})).body;
    b = (await d.step({ id: b.id, next: b.next, digits: '123456' })).body;
    const o = (await d.step({ id: b.id, next: b.next, speech: w })).body;
    assert.ok(o.say && o.say.length > 20, w);
    assert.ok(o.next || o.hangup, w + ': a working next');
    assert.doesNotMatch(o.say, /Enter your PIN/, w);
  }
});

// Tester list 6: in the demo, no line sends a visitor to a website they do
// not have, and nothing sounds broken.
test('demo: no "needs ... on your website", "turned off" or "could not get" on any two-key path', async () => {
  const { createDemo } = require('../src/demo');
  const d = createDemo({});
  const BAD = /on your website|Connections page|turned off|could not get|needs the A I key|try again in a/i;
  for (const a of '12345678') {
    for (const b of '1234567890') {
      let s = (await d.step({})).body;
      s = (await d.step({ id: s.id, next: s.next, digits: '123456' })).body;
      s = (await d.step({ id: s.id, next: s.next, digits: a })).body;
      if (s.hangup) continue;
      s = (await d.step({ id: s.id, next: s.next, digits: b })).body;
      assert.doesNotMatch(s.say || '', BAD, `${a}, ${b}: ${String(s.say).slice(0, 120)}`);
    }
  }
});

test('demo: one visitor cannot make it busy for everyone', async () => {
  const { createDemo } = require('../src/demo');
  const d = createDemo({});
  let last;
  for (let i = 0; i < 12; i++) last = (await d.step({ visitor: 'v1' })).body;
  assert.equal(last.busy, true, 'one visitor is limited');
  const other = (await d.step({ visitor: 'v2' })).body;
  assert.match(other.say, /Enter your PIN/, 'another visitor still gets a call');
});

test('the demo never says "One moment" (it answers at once)', async () => {
  const { createDemo } = require('../src/demo');
  const demo = createDemo({});
  let r = await demo.step({ id: '', input: {}, visitor: 'v1' });
  const id = r.body.id;
  const all = [];
  for (const keys of [['1234'], ['5'], ['*'], ['6'], ['1'], ['*'], ['*'], ['7'], ['1']]) {
    for (const k of keys) { r = await demo.step({ id, input: { Digits: k }, visitor: 'v1' }); all.push(r.body.say || ''); }
  }
  const said = all.join(' | ');
  assert.doesNotMatch(said, /One moment/, said.slice(0, 400));
});

test('C5: the try-it phone has made-up prices, so shopping choices can be tried; nothing is bought', async () => {
  const d = demoLib.createDemo();
  let r = await steps(d, ['123456#', '3']);
  assert.match(r.say, /Practice mode, nothing is really bought/);
  r = await steps(d, ['123456#', '3', { speech: 'paper towels' }]);
  assert.match(r.say, /^Paper towels: I found 3 choices\. Best value first\. For Sunny Day Paper Towels 6 rolls, 8 dollars and 99 cents at Walmart, press 1\./);
  r = await steps(d, ['123456#', '3', { speech: 'paper towels' }, { speech: 'the most popular' }]);
  assert.match(r.say, /The most popular first\. For Big Roll Paper Towels 12 rolls, .*9000 reviews, press 1\./);
  r = await steps(d, ['123456#', '3', { speech: 'paper towels' }, { speech: 'the cheapest' }]);
  assert.match(r.say, /The cheapest first, by the price of each piece\. For Sunny Day Paper Towels/);
  r = await steps(d, ['123456#', '3', { speech: 'aa batteries' }, { speech: 'good quality but not too expensive' }]);
  assert.match(r.say, /Good quality at a good price first/);
});

test('owner, Dec 28: the public version check shows the commit and the data counts, nothing private', async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573') }, { store: require('../src/shop/store').createMemoryStore(), fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  const o = await web.handle({ params: { p: 'version' }, cookie: '' });
  const v = JSON.parse(o.body);
  assert.deepEqual(Object.keys(v).sort(), ['built', 'commit', 'shuls', 'stores', 'trips', 'workMincha']);
  assert.ok(v.stores >= 9000 && v.shuls >= 4000 && v.trips >= 400 && v.workMincha >= 70, JSON.stringify(v));
});
