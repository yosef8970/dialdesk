'use strict';
// Minyan finder (main menu 6): your own list, shuls from Maps, zmanim,
// adding and reporting by phone. Fake maps and store; no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMinyanPhone, cleanEntry, timeOn } = require('../src/minyan');
const Z = require('../src/zmanim');
const { startServer, Call, PIN } = require('./sim');

const LKW = { lat: 40.0821, lng: -74.2097 };
function rig(nowMs, opts = {}) {
  const mem = new Map();
  const store = { get: async (k) => (mem.has(k) ? JSON.parse(JSON.stringify(mem.get(k))) : null), set: async (k, v) => { mem.set(k, JSON.parse(JSON.stringify(v))); } };
  const clock = { now: nowMs };
  const maps = {
    findPlace: async (t) => (/kennedy|jfk/i.test(t) ? { name: 'JFK Airport', label: 'Kennedy Airport, Queens, NY', lat: 40.6413, lng: -73.7781, kind: 'International airport' }
      : /antarctica/i.test(t) ? { name: 'McMurdo', label: 'McMurdo Station', lat: -77.85, lng: 166.67, kind: '' } : null),
    nearby: async (qs, lat) => (opts.noShuls || lat < 0 ? [] : [
      { name: 'Terminal 4 Synagogue', short: 'Terminal 4', address: 'JFK Terminal 4, Jamaica, NY 11430', phone: '(718) 555-0101', kind: 'Synagogue', miles: 0.3 },
      { name: 'Pizza Place', kind: 'Restaurant', miles: 0.5, phone: '(718) 555-0199' },
      { name: 'Jewish Funeral Home', kind: 'Funeral home', miles: 0.6 },
    ]),
    drive: async () => ({ time: '20 minutes', distance: '9 miles' }),
  };
  const ph = createMinyanPhone({ store, directions: maps, now: () => clock.now, minyanWeb: opts.web || null });
  let last = null;
  const calls = [];
  const ctx = { cfg: { homeLat: LKW.lat, homeLng: LKW.lng, homeName: 'Lakewood' }, log: () => {},
    menu: (s, t) => (last = { s, t }), goOn: (s, t) => (last = { s, t, go: true }), back: () => (last = { s: { s: 'main' }, t: 'MAIN' }),
    connect: (s, n, name) => { calls.push(n); return (last = { s, t: `CONNECT ${name}` }); } };
  const run = async (k, speech = '') => {
    if (last.go) await ph.render(last.s, {}, ctx);
    else await ph.key(last.s, k, speech, ctx);
    if (last.go) await ph.render(last.s, {}, ctx);
    return last;
  };
  const begin = async () => { await ph.start({ c: 'CAtest', s: 'main' }, ctx); return last; };
  return { ph, store, clock, run, begin, calls, mem };
}
async function addMincha(r, { kind = '1', minutes = '15', phone = '7325550111', where = '12 Main Street' } = {}) {
  await r.begin();
  await r.run('8'); await r.run('1');
  await r.run('', 'Bais Medrash Ohr Chaim');
  await r.run(kind); await r.run('2'); await r.run('2'); await r.run(minutes);
  await r.run('2');
  await r.run(phone);
  const ok = await r.run('', where);
  assert.match(ok.t, /Mincha at 15 minutes before shkia, weekdays/);
  const saved = await r.run('1');
  assert.match(saved.t, /Saved Bais Medrash Ohr Chaim/);
}

test('relative Mincha follows shkia, including across daylight saving time', () => {
  const e = cleanEntry({ name: 'Test Shul', lat: LKW.lat, lng: LKW.lng, prayer: 'm', rel: { z: 'shkia', min: -15 }, days: 'all', added: 1 });
  const before = Z.dayInfo(LKW.lat, LKW.lng, Date.parse('2027-03-12T16:00:00Z'));
  const after = Z.dayInfo(LKW.lat, LKW.lng, Date.parse('2027-03-15T16:00:00Z'));
  assert.equal(timeOn(e, before), before.t.shkia - 15 * 60000);
  // Local clock time jumps about an hour later after the clocks change.
  const clockMin = (ms) => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)).split(':').map(Number); return h * 60 + m; };
  assert.ok(clockMin(timeOn(e, after)) - clockMin(timeOn(e, before)) > 55);
  // A fixed clock time stays at that local clock time on both sides.
  const f = cleanEntry({ name: 'Fixed', lat: LKW.lat, lng: LKW.lng, prayer: 'a', time: '20:00', days: 'all', added: 1 });
  assert.equal(clockMin(timeOn(f, before)), 20 * 60);
  assert.equal(clockMin(timeOn(f, after)), 20 * 60);
  // Weekday-only minyanim do not show on Shabbos.
  const wk = cleanEntry({ ...f, days: 'wk' });
  const shabbos = Z.dayInfo(LKW.lat, LKW.lng, Date.parse('2026-12-19T17:00:00Z'));
  assert.ok(shabbos.shabbos);
  assert.ok(Number.isNaN(timeOn(wk, shabbos)));
});

test('bad entries are refused: no time, made-up fields, rude names', () => {
  assert.equal(cleanEntry({ name: 'X', lat: 1, lng: 1, prayer: 'm' }), null);
  assert.equal(cleanEntry({ name: 'X', lat: 1, lng: 1, prayer: 'm', time: '25:00' }), null);
  assert.equal(cleanEntry({ name: 'X', lat: 1, lng: 1, prayer: 'm', rel: { z: 'shkia', min: 900 } }), null);
  const ok = cleanEntry({ name: 'X<b>', lat: 1, lng: 1, prayer: 'q', time: '13:30', phone: '911' });
  assert.equal(ok.name, 'Xb');
  assert.equal(ok.prayer, 'm');
  assert.equal(ok.phone, '');
});

test('add a minyan by phone, find it, confirm it, report a new time', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z')); // Thursday 2 PM in Lakewood
  await addMincha(r);
  await r.begin();
  await r.run('1');
  const found = await r.run('1');
  assert.match(found.t, /I have 1 minyan time near Lakewood\. 1 of 2\. Bais Medrash Ohr Chaim\. Mincha at 4:\d\d P M/);
  assert.match(found.t, /15 minutes before shkia/);
  assert.match(found.t, /Added by you, today/);
  assert.match((await r.run('2')).t, /12 Main Street\. The phone number is 7 3 2, 5 5 5, 0 1 1 1/);
  assert.match((await r.run('4')).t, /Mincha is from 12:\d\d P M until 4:\d\d P M/);
  assert.match((await r.run('6')).t, /marked it as confirmed today/);
  assert.equal((await r.store.get('minyanim'))[0].confirms, 1);
  assert.match((await r.run('1')).t, /about 20 minutes by car/);
  await r.run('9');
  await r.run('1');
  assert.match((await r.run('0445')).t, /A M, press 1\. P M, 2/);
  assert.match((await r.run('2')).t, /Saved the new time/);
  const l = await r.store.get('minyanim');
  assert.equal(l[0].time, '16:45');
  assert.equal(l[0].rel, undefined);
  // Calling it: only the saved number.
  await r.run('1');
  await r.run('1');
  assert.match((await r.run('3')).t, /CONNECT Bais Medrash/);
  assert.deepEqual(r.calls, ['7325550111']);
});

test('airport: chapel and shuls from Maps, only real shuls, web times say where from', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { web: async () => [{ prayer: 'm', time: '3:30 PM', days: 'weekdays', src: 'example.org' }] });
  await r.begin();
  await r.run('2');
  assert.match((await r.run('', 'Kennedy airport')).t, /^Kennedy Airport, Queens, NY\. If that is wrong, press star/);
  const res = await r.run('3');
  assert.match(res.t, /no Mincha times on your list near Kennedy Airport/);
  assert.match(res.t, /1 of 1\. Terminal 4 Synagogue, a shul, 0\.3 miles away/);
  assert.doesNotMatch(res.t, /Pizza|Funeral/);
  assert.match((await r.run('4')).t, /On the web, from example\.org: Mincha 3:30 PM, weekdays\. Web times can be old: call to confirm/);
  assert.match((await r.run('3')).t, /CONNECT Terminal 4 Synagogue/);
  assert.deepEqual(r.calls, ['7185550101']);
});

test('no web key: says so instead of guessing', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('1');
  await r.run('6');
  assert.match((await r.run('4')).t, /needs the A I and the flights key/);
});

test('zero minyan: zmanim in local time, tips, the zmanim line', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin();
  await r.run('2');
  await r.run('', 'Antarctica McMurdo');
  const none = await r.run('4');
  assert.equal(none.s.s, 'mnnone');
  assert.match(none.t, /I did not find a minyan or a shul near McMurdo Station/);
  assert.match((await r.run('1')).t, /Call the nearest Chabad house/);
  const z = await r.run('5');
  assert.match(z.t, /Zmanim for McMurdo Station/);
  assert.match(z.t, /local time there/);
  assert.match((await r.run('7')).t, /CONNECT the MyZmanim zmanim line/);
  assert.deepEqual(r.calls, ['5167962646']);
});

test('chat-group minyan: says where it is arranged and calls the organizer', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { noShuls: true });
  await addMincha(r, { kind: '3', phone: '7325550122', where: '2' });
  await r.begin(); await r.run('1');
  const res = await r.run('3');
  assert.match(res.t, /minyan arranged in a chat group/);
  assert.match(res.t, /arranged on a chat group\. Press 3 to call the organizer/);
  await r.run('3');
  assert.deepEqual(r.calls, ['7325550122']);
});

test('ZIP code typed on the keypad, and a stale entry says to call first', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await addMincha(r);
  r.clock.now = Date.parse('2027-03-15T19:00:00Z');
  await r.begin();
  assert.equal((await r.run('08701')).s.s, 'mnp');
  const res = await r.run('3');
  assert.match(res.t, /Not checked in over 2 months: call to confirm/);
  assert.match(res.t, /Mincha at 6:\d\d P M/); // later after daylight saving time
});

test('main menu 6 opens the minyan finder', async () => {
  const srv = await startServer({ DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' }, { now: () => Date.parse('2026-12-17T19:00:00Z') });
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial();
    assert.match((await c.press(PIN)).text, /Weather, 5\. Find a minyan, 6\./);
    assert.match((await c.press('6')).text, /Find a minyan\. Near home, press 1/);
    const z = await c.press('1');
    assert.match(z.text, /The next minyan, press 1/);
    assert.match((await c.press('5')).text, /Zmanim for Lakewood/);
  } finally { await srv.close(); }
});
