'use strict';
// Alert calls (December 22): the owner's phone rings for the alerts they
// chose. Off until turned on; checked senders only; once per alert; never
// at night or on Shabbos and Yom Tov; 3 a day and 10 a month.
const test = require('node:test');
const assert = require('node:assert/strict');
const calls = require('../src/alertcalls');
const { createMemoryStore } = require('../src/shop/store');
const { startServer, Call, PIN } = require('./sim');

const TUE_10AM = Date.parse('2026-12-22T15:00:00Z');
const env = { ACCOUNT_SID: 'AC' + '0'.repeat(32), AUTH_TOKEN: 'tok' };
function fakeTwilio(log) {
  return async (url, init = {}) => {
    const u = String(url);
    if (/IncomingPhoneNumbers/.test(u)) return { ok: true, status: 200, json: async () => ({ incoming_phone_numbers: [{ phone_number: '+17325550199', capabilities: { voice: true } }] }) };
    if (/Calls\.json$/.test(u)) { log.push(Object.fromEntries(new URLSearchParams(init.body))); return { ok: true, status: 201, json: async () => ({}) }; }
    throw new Error('unexpected ' + u);
  };
}
async function setup(items, set = {}) {
  const store = createMemoryStore();
  await store.set('alerts', { t: TUE_10AM, items, seen: [] });
  await calls.save(store, { on: true, to: '+17325550100', kinds: ['zelle', 'bills'], ...set });
  return store;
}
const zelle = { k: 'zelle', s: 'You received 40 dollars from Sarah with Zelle.', d: TUE_10AM - 3600000 };
const fake = { k: 'zelle', s: 'You received 900 dollars with Zelle.', d: TUE_10AM - 3600000, w: 1 };
const unchecked = { k: 'bills', s: 'Your bill of 50 dollars is due.', d: TUE_10AM - 3600000, u: 1 };
const travel = { k: 'travel', s: 'Your flight is delayed.', d: TUE_10AM - 3600000 };

test('off by default, and nothing rings until turned on with a number', async () => {
  const store = createMemoryStore();
  assert.deepEqual(await calls.settings(store), { on: false, to: '', from: '', kinds: [] });
  const log = [];
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => TUE_10AM }), 'off');
  assert.equal(calls.usNumber('(732) 555-0100'), '+17325550100');
  assert.equal(calls.usNumber('1 732 555 0100'), '+17325550100');
  assert.equal(calls.usNumber('555-0100'), '');
});

test('one call for a chosen, checked alert; never for a look-alike, unchecked or unchosen one; never twice', async () => {
  const store = await setup([zelle, fake, unchecked, travel]);
  const log = [];
  const r = await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => TUE_10AM });
  assert.equal(r, 'called');
  assert.equal(log.length, 1);
  assert.equal(log[0].To, '+17325550100');
  assert.equal(log[0].From, '+17325550199', 'from Dialdesk\'s own line');
  assert.match(log[0].Twiml, /This is Dialdesk with an alert\. You received 40 dollars from Sarah with Zelle\./);
  assert.doesNotMatch(log[0].Twiml, /900|bill of 50|flight/);
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => TUE_10AM + 3600000 }), 'none');
  assert.equal(log.length, 1);
});

test('never at night or on Shabbos; it waits and calls later', async () => {
  const log = [];
  let store = await setup([{ ...zelle, d: Date.parse('2026-12-22T03:00:00Z') }]);
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => Date.parse('2026-12-22T04:00:00Z') }), 'quiet-hours');
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => Date.parse('2026-12-22T14:00:00Z') }), 'called', '9 AM: now it rings');
  // Friday afternoon, before candle lighting, and Shabbos day.
  const fri = Date.parse('2026-12-25T20:30:00Z');
  store = await setup([{ ...zelle, d: fri - 60000 }]);
  assert.equal(calls.restDay(fri), true);
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => fri }), 'shabbos');
  assert.equal(calls.restDay(Date.parse('2026-12-26T17:00:00Z')), true);
  assert.equal(calls.restDay(Date.parse('2026-12-27T01:00:00Z')), false, 'Motzei Shabbos, 8 PM');
  assert.equal(calls.restDay(Date.parse('2026-12-24T17:00:00Z')), false, 'Thursday');
  assert.equal(log.length, 1);
});

test('at most 3 calls a day and 10 a month; up to 3 alerts in one call', async () => {
  const log = [];
  const many = Array.from({ length: 14 }, (_, i) => ({ k: 'zelle', s: `You received ${i + 1} dollars with Zelle.`, d: TUE_10AM - 100000 + i }));
  const store = await setup(many);
  const results = [];
  for (let i = 0; i < 5; i++) results.push(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => TUE_10AM + i * 60000 }));
  assert.deepEqual(results, ['called', 'called', 'called', 'day-limit', 'day-limit']);
  assert.match(log[0].Twiml, /Alert 1 of 3\. You received 1 dollars with Zelle\. Alert 2 of 3\./);
  await store.set(calls.monthKey(TUE_10AM), 10);
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => TUE_10AM + 86400000 }), 'month-limit');
  assert.equal(log.length, 3);
});

test('by phone: Alerts, 8 asks the confirmation PIN, turns calls on for this phone, picks kinds, turns off', async () => {
  const srv = await startServer({}, {});
  try {
    await srv.store.set('accounts', { on: ['zelle', 'bills'], setupAt: TUE_10AM });
    await srv.store.set('alerts', { t: TUE_10AM, items: [], seen: [] });
    const c = new Call(srv);
    c.classic = false;
    c.autoStepUp = false;
    c.from = '+17325550100';
    await c.dial();
    await c.press(PIN);
    let r = await c.press('1');
    r = await c.press('8');
    if (/One moment/.test(r.text)) r = await c.post(c.next, {});
    assert.match(r.text, /To choose which alerts ring your phone, press 8\./);
    r = await c.press('8');
    assert.match(r.text, /confirmation PIN/);
    r = await c.press(PIN);
    assert.match(r.text, /^Alert calls are off\. They ring your phone for the alerts you choose, about 2 cents a call/);
    assert.match(r.text, /ring the phone you are calling from, ending in/);
    r = await c.press('1');
    assert.match(r.text, /^Done\. Alert calls are on\. Alert calls are on, to your phone ending in /);
    assert.match(r.text, /Zelle, on, press 1\. bank and card alerts, on, press 2\./);
    r = await c.press('4');
    assert.match(r.text, /^Done\. Orders and shipping will now ring your phone\./);
    r = await c.press('9');
    assert.match(r.text, /^Done\. Alert calls are off\./);
    const set = await calls.settings(srv.store);
    assert.equal(set.on, false);
    assert.deepEqual(set.kinds.sort(), ['bank', 'bills', 'money', 'orders', 'zelle']);
    assert.doesNotMatch(JSON.stringify(srv.logs), /\+1\d{10}/);
  } finally { await srv.close(); }
});

test('website: Alerts page turns alert calls on for a number and chosen kinds', async () => {
  const crypto = require('crypto');
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const store = createMemoryStore();
  const W = '48291573';
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W) }, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  r = await post({ p: 'alerts', k: r.k });
  assert.match(r.body, /<h2>Alert calls<\/h2>/);
  assert.match(r.body, /<b>Off\.<\/b>/);
  assert.match(r.body, /never on Shabbos or Yom Tov/);
  r = await post({ a: 'callsset', k: r.k, p: 'alerts', con: 'on', cto: '555' });
  assert.match(r.body, /Please type your 10-digit phone number/);
  r = await post({ a: 'callsset', k: r.k, p: 'alerts', con: 'on', cto: '(732) 555-0100' });
  assert.match(r.body, /Please choose at least one kind of alert/);
  r = await post({ a: 'callsset', k: r.k, p: 'alerts', con: 'on', cto: '(732) 555-0100', ck_zelle: 'on', ck_money: 'on' });
  assert.match(r.body, /Saved\. Alert calls are turned on, for 2 kinds of alert\./);
  assert.match(r.body, /<b>On<\/b>, to \(732\) 555-0100\./);
  assert.deepEqual(await calls.settings(store), { on: true, to: '+17325550100', from: '', kinds: ['zelle', 'money'] });
  r = await post({ a: 'callsset', k: r.k, p: 'alerts', cto: '(732) 555-0100', ck_zelle: 'on' });
  assert.match(r.body, /Saved\. Alert calls are turned off\./);
});

test('night is the home\'s own night: a Los Angeles home gets no call at 5 AM there (8 AM in New York)', async () => {
  const LA = { lat: 34.0522, lng: -118.2437 };
  const t5am = Date.parse('2026-12-22T13:00:00Z'); // 5 AM in Los Angeles, 8 AM in New York
  assert.equal(calls.quiet(t5am, LA), true);
  assert.equal(calls.quiet(t5am), false, 'the default home (New Jersey) is already 8 AM');
  assert.equal(calls.quiet(Date.parse('2026-12-22T16:00:00Z'), LA), false, '8 AM in Los Angeles');
  assert.equal(calls.quiet(Date.parse('2026-12-23T06:30:00Z'), LA), true, '10:30 PM in Los Angeles');
  const log = [];
  const store = await setup([{ ...zelle, d: t5am - 60000 }]);
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => t5am, home: LA }), 'quiet-hours');
  assert.equal(await calls.check({ env, store, fetchImpl: fakeTwilio(log), now: () => Date.parse('2026-12-22T16:05:00Z'), home: LA }), 'called');
  assert.equal(log.length, 1);
});
