'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createTripWatch, guessStep } = require('../src/tripwatch');
const { createMemoryStore } = require('../src/shop/store');
const { startServer, Call, PIN } = require('./sim');

const T0 = Date.parse('2026-12-16T22:00:00Z'); // 5 PM in New York
const ENV = { GOOGLE_MAPS_KEY: 'k', ACCOUNT_SID: 'AC' + '0'.repeat(32), AUTH_TOKEN: 'tok' };
function baseTrip(extra = {}) {
  return { to: 'the office', from: 'home', m: 'driving', steps: ['Head north', 'Turn right', 'Turn left', 'Arrive'], j: 0, n: 1, lv: 0, at: T0,
    fq: 'Home St', dq: 'Office Rd', sec: 1800, via: 'Route 9', secs: [300, 900, 500, 100], loc: [[40.1, -74.1], [40.2, -74.2], [40.3, -74.3], [40.4, -74.4]],
    ph: '+17325550100', ln: '+17325550199', al: 1, ...extra };
}
function fakeFetch(o) {
  if (!o.via) o.via = 'Route 9';
  const calls = [];
  const routes = [];
  const f = async (url, init) => {
    const u = new URL(url);
    if (u.host === 'routes.googleapis.com') {
      routes.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ routes: [{ distanceMeters: 20000, duration: o.seconds + 's', description: o.via, legs: [{ steps: [
        { navigationInstruction: { instructions: 'Take exit 5' }, staticDuration: '600s', startLocation: { latLng: { latitude: 40.2, longitude: -74.2 } } },
        { navigationInstruction: { instructions: 'Arrive' }, staticDuration: '60s', startLocation: { latLng: { latitude: 40.4, longitude: -74.4 } } }] }] }] }) };
    }
    if (u.host === 'api.twilio.com') {
      calls.push(Object.fromEntries(new URLSearchParams(init.body)));
      return { ok: true, status: 201, json: async () => ({ sid: 'CA1' }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { f, calls, routes };
}

test('guessStep: from the time since leaving, or the step they confirmed', () => {
  const trip = baseTrip({ sec: 1800, secs: [300, 900, 500, 100] });
  assert.strictEqual(guessStep(trip, 0), 0);
  assert.strictEqual(guessStep(trip, 400), 1);
  assert.strictEqual(guessStep(trip, 1500), 2);
  assert.strictEqual(guessStep({ ...trip, j: 3 }, 0), 3);
});

test('traffic call: no trip, alerts off, or too soon does nothing', async () => {
  const store = createMemoryStore();
  const { f, calls } = fakeFetch({ seconds: 3000 });
  let now = T0 + 10 * 60000;
  const w = createTripWatch({ env: ENV, store, fetchImpl: f, now: () => now });
  assert.strictEqual(await w.tick(), 'none');
  await store.set('trip', baseTrip({ al: 0 }));
  assert.strictEqual(await w.tick(), 'none');
  await store.set('trip', baseTrip());
  await store.set('tripw', { ck: now - 60000 });
  assert.strictEqual(await w.tick(), 'wait');
  assert.strictEqual(calls.length, 0);
});

test('traffic call while driving: calls once when 10+ minutes late, with new directions saved', async () => {
  const store = createMemoryStore();
  await store.set('trip', baseTrip());
  const o = { seconds: 2400, via: 'Garden State Pkwy' };
  const { f, calls, routes } = fakeFetch(o);
  let now = T0 + 10 * 60000; // 10 minutes in: on step 2
  const w = createTripWatch({ env: ENV, store, fetchImpl: f, now: () => now });
  assert.strictEqual(await w.tick(), 'called');
  assert.deepStrictEqual(routes[0].origin, { location: { latLng: { latitude: 40.2, longitude: -74.2 } } });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].To, '+17325550100');
  assert.strictEqual(calls[0].From, '+17325550199');
  assert.match(calls[0].Twiml, /Traffic changed on your trip to the office\. You would now arrive around 5:50 PM, about 20 minutes later than planned\. A different way is now faster, mostly on Garden State Pkwy\./);
  const nw = await store.get('tripnew');
  assert.deepStrictEqual(nw.steps, ['Take exit 5', 'Arrive']);
  // The same arrival time 10 minutes later: no second call.
  now += 10 * 60000;
  o.seconds = 1800;
  assert.strictEqual(await w.tick(), 'ok');
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(await store.get('alertcalls:2026-12'), 1);
});

test('traffic call: on time means no call; before leaving checks once', async () => {
  const store = createMemoryStore();
  await store.set('trip', baseTrip());
  const ok = fakeFetch({ seconds: 1000 });
  const w = createTripWatch({ env: ENV, store, fetchImpl: ok.f, now: () => T0 + 10 * 60000 });
  assert.strictEqual(await w.tick(), 'ok');
  assert.strictEqual(ok.calls.length, 0);

  const store2 = createMemoryStore();
  await store2.set('trip', baseTrip({ lv: Math.round((T0 + 20 * 60000) / 60000) }));
  const slow = fakeFetch({ seconds: 3000 });
  let now = T0 - 30 * 60000;
  const w2 = createTripWatch({ env: ENV, store: store2, fetchImpl: slow.f, now: () => now });
  assert.strictEqual(await w2.tick(), 'early');
  now = T0;
  assert.strictEqual(await w2.tick(), 'called');
  assert.match(slow.calls[0].Twiml, /Traffic got heavier for your trip to the office\. If you leave at 5:20 PM, you would now arrive around 6:10 PM, about 20 minutes later than planned\. You may want to leave earlier\./);
});

test('traffic call: monthly limit of 10 calls', async () => {
  const store = createMemoryStore();
  await store.set('trip', baseTrip());
  await store.set('alertcalls:2026-12', 10);
  const { f, calls } = fakeFetch({ seconds: 3000 });
  const w = createTripWatch({ env: ENV, store, fetchImpl: f, now: () => T0 + 10 * 60000 });
  assert.strictEqual(await w.tick(), 'not-called');
  assert.strictEqual(calls.length, 0);
});

test('by phone: turn traffic calls on for a saved driving trip, and switch to new directions', async () => {
  const srv = await startServer({ GOOGLE_MAPS_KEY: 'fake-maps-key' }, { now: () => Date.parse('2026-12-15T17:00:00Z') });
  try {
    const c = new Call(srv);
    await c.dial(); await c.press(PIN);
    await c.press('2'); await c.press('1'); await c.press('11230'); await c.press('11234'); await c.press('1');
    let r = await c.press('8');
    assert.match(r.text, /For a phone call if traffic changes on the way, press 3\./);
    r = await c.press('3');
    assert.match(r.text, /^Traffic calls are on\./);
    const trip = await srv.store.get('trip');
    assert.strictEqual(trip.al, 1);
    assert.strictEqual(trip.ph, '+15550001111');
    assert.strictEqual(trip.ln, '+15550002222');
    assert.strictEqual(trip.loc.length, 3);
    await srv.store.set('tripnew', { steps: ['Take exit 5', 'Arrive'], secs: [600, 60], loc: [[40.2, -74.2], [40.4, -74.4]], via: 'Garden State Pkwy' });
    r = await c.press('5');
    assert.match(r.text, /Traffic changed\. New directions .* press 7\./);
    r = await c.press('7');
    assert.match(r.text, /^Switched to the new directions\. Step 1 of 2\. Take exit 5/);
    r = await c.press('3');
    assert.match(r.text, /^Traffic calls are off for this trip\./);
  } finally { await srv.close(); }
});

test('the 10-minute timer (r=1) makes traffic calls and call backs, once each', async () => {
  const { createLiveWebApp } = require('../src/app');
  const alertcalls = require('../src/alertcalls');
  const cb = require('../src/callback');
  const sites = require('../src/sites');
  const store = createMemoryStore();
  const { f, calls } = fakeFetch({ seconds: 3600 });
  let now = T0 - 20 * 60000;
  const env = { ...ENV, DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: 'a'.repeat(64), DIALDESK_PIN_HASH: require('../src/session').hashPin('12345678') };
  const web = createLiveWebApp(env, { store, fetchImpl: f, now: () => now, log: () => {} });
  const tick = () => web.handle({ params: { p: 'tick', r: '1' }, cookie: '' });
  // Nothing waiting: no call.
  assert.equal((await tick()).body, 'ok');
  assert.equal(calls.length, 0);
  // Leaving in 20 minutes, and the trip is now 30 minutes longer.
  await store.set('trip', baseTrip({ lv: Math.round(T0 / 60000) }));
  await tick(); await tick();
  assert.equal(calls.length, 1);
  assert.match(calls[0].Twiml, /Traffic got heavier for your trip to the office/);
  // A call back the owner asked for, once its answer is ready.
  await store.del('trip');
  await alertcalls.save(store, { on: false, to: '+12015550123', from: '+12015550100', kinds: [] });
  await cb.ask(store, { id: 'j1', kind: 'site', ids: ['s1'], since: now, what: 'PSE and G' }, now);
  await tick();
  assert.equal(calls.length, 1, 'not ready yet');
  await store.set(sites.FACTS_KEY || 'sitefacts', { s1: { t: now + 1000, st: 'ok', facts: [] } });
  now += 10 * 60000;
  await tick(); await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].To, '+12015550123');
});
