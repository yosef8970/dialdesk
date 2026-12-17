'use strict';
// Minyan finder (main menu 6): Google Maps, a web search and the shuls'
// own websites, with fakes. No network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMinyanPhone, merge } = require('../src/minyan');
const W = require('../src/minyanweb');
const Z = require('../src/zmanim');
const { startServer, Call, PIN } = require('./sim');

const LKW = { lat: 40.0821, lng: -74.2097 };
const SHUL_SITE = '<html><body><h2>Weekday Davening</h2><p>Shacharis: 6:15am, 7:00 am, 8:00am</p><p>Mincha 15 minutes before sunset</p><p>Maariv 8:00 PM, 9:45pm</p><h3>Shabbos</h3><p>Shacharis 9:00 AM</p><p>Call us: (732) 555-0177</p></body></html>';

function rig(nowMs, opts = {}) {
  const mem = new Map();
  const store = { get: async (k) => (mem.has(k) ? JSON.parse(JSON.stringify(mem.get(k))) : null), set: async (k, v) => { mem.set(k, JSON.parse(JSON.stringify(v))); } };
  const searched = [];
  const maps = {
    findPlace: async (t) => (/kennedy|jfk/i.test(t) ? { name: 'JFK Airport', label: 'Kennedy Airport, Queens, NY', lat: 40.6413, lng: -73.7781, kind: 'International airport' }
      : /mcmurdo/i.test(t) ? { name: 'McMurdo', label: 'McMurdo Station', lat: -77.85, lng: 166.67, kind: '' } : null),
    nearby: async (qs, lat) => { searched.push(qs); return lat < 0 ? [] : [
      { name: 'Bais Medrash Ohr Chaim', short: '12 Main St, Lakewood', phone: '', website: 'https://ohrchaim.example/', kind: 'Synagogue', lat: lat + 0.005, lng: LKW.lng },
      { name: 'Chabad of Lakewood', short: '5 Oak St', phone: '(732) 555-0101', website: '', kind: 'Synagogue', lat: lat + 0.01, lng: LKW.lng },
      { name: 'Pizza Place', kind: 'Restaurant', phone: '(732) 555-0199', lat, lng: LKW.lng },
      { name: 'Temple Reform Beth', kind: 'Reform synagogue', phone: '(732) 555-0198', lat, lng: LKW.lng },
    ]; },
    drive: async () => ({ time: '6 minutes', distance: '1.2 miles' }),
  };
  const searchArea = opts.noWeb ? null : async (place) => (opts.quota ? Promise.reject(Object.assign(new Error('x'), { status: 429, why: 'run out of searches' })) : ({
    places: [
      { name: 'Chabad of Lakewood', phone: '7325550101', src: 'Google' },
      { name: 'Route 9 Mincha Group', phone: '7325550122', kind: 'group', note: 'A WhatsApp group; text the organizer to join', src: 'the web' },
    ],
    pages: ['https://minyanpage.example/lakewood'],
    times: [],
  }));
  const pages = { 'https://ohrchaim.example/': SHUL_SITE, 'https://minyanpage.example/lakewood': '<p>Mincha at the Route 9 office park: 1:30 pm daily</p>' };
  const scanPages = (urls, o) => W.scanPages(urls, { ...o, fetchImpl: async (u) => (pages[u] ? { ok: true, headers: { get: () => 'text/html' }, text: async () => pages[u] } : { ok: false }) });
  const ph = createMinyanPhone({ store, directions: maps, searchArea, scanPages, now: () => nowMs });
  let last = null;
  const calls = [];
  const ctx = { cfg: { homeLat: LKW.lat, homeLng: LKW.lng, homeName: 'Lakewood' }, log: () => {},
    menu: (s, t) => (last = { s, t }), goOn: (s, t) => (last = { s, t, go: true }), back: () => (last = { s: { s: 'main' }, t: 'MAIN' }),
    connect: (s, n, name) => { calls.push(n); return (last = { s, t: `CONNECT ${name}` }); } };
  const said = [];
  const run = async (k, speech = '') => {
    await ph.key(last.s, k, speech, ctx);
    while (last.go) { said.push(last.t); await ph.render(last.s, {}, ctx); }
    return last;
  };
  const begin = async () => { await ph.start({ c: 'CAtest', s: 'main' }, ctx); return last; };
  return { run, begin, calls, said, searched, mem };
}

test('reads minyan times written on a shul website, with the days', () => {
  const t = W.timesIn(W.pageText(SHUL_SITE), 'ohrchaim.example');
  assert.deepEqual(t.filter((x) => x.p === 's' && x.days === 'wk').map((x) => x.t), ['06:15', '07:00', '08:00']);
  assert.deepEqual(t.filter((x) => x.p === 'a').map((x) => x.t), ['20:00', '21:45']);
  assert.deepEqual(t.find((x) => x.rel), { p: 'm', rel: { z: 'shkia', min: -15 }, days: 'wk', src: 'ohrchaim.example' });
  assert.equal(t.find((x) => x.days === 'shab').t, '09:00');
  // Misreads are dropped: no morning Mincha, no evening Shacharis.
  assert.equal(W.timesIn('Mincha 7:00 am. Shacharis 8:00 pm', 'x').length, 0);
  assert.equal(W.okUrl('http://127.0.0.1/x'), false);
  assert.equal(W.okUrl('https://www.facebook.com/shul'), false);
  assert.equal(W.okUrl('https://shul.example/'), true);
});

test('places from Maps and the web are merged by phone and name', () => {
  const m = merge([[{ name: 'Chabad of Lakewood', phone: '(732) 555-0101', src: 'Google Maps' }], [{ name: 'Chabad of Lakewood', phone: '7325550101', note: 'x', src: 'the web' }, { name: 'Other', phone: '911', src: 'the web' }]]);
  assert.equal(m.length, 2);
  assert.deepEqual(m[0].src, ['Google Maps', 'the web']);
  assert.equal(m[1].phone, '');
});

test('next minyan: Maps, web search and websites together, soonest first, with where each came from', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z')); // Thursday 2:00 PM in Lakewood
  await r.begin();
  await r.run('1');
  const res = await r.run('1');
  assert.ok(r.said.some((t) => /searching Google Maps and the web/.test(t)));
  assert.ok(r.said.some((t) => /I found 3 shuls and minyanim\. Now I am reading their websites/.test(t)));
  // 4:17 PM Mincha (15 before shkia) from the shul website comes first.
  assert.match(res.t, /1 place list a minyan still coming up today/);
  assert.match(res.t, /1 of \d+\. Bais Medrash Ohr Chaim, 0\.3 miles away, 12 Main St, Lakewood\. ohrchaim\.example lists Mincha at 4:\d\d P M, in 1\d\d minutes|ohrchaim\.example lists Mincha at 4:\d\d P M/);
  assert.match(res.t, /15 minutes before shkia/);
  assert.match(res.t, /To call the number on ohrchaim\.example, press 3/);
  assert.doesNotMatch(res.t, /Pizza|Reform/);
  assert.match((await r.run('4')).t, /From ohrchaim\.example\. Shacharis on weekdays: 6:15 A M, 7 A M, 8 A M\. .*Maariv on weekdays: 8 P M, 9:45 P M/);
  assert.match((await r.run('3')).t, /CONNECT Bais Medrash Ohr Chaim/);
  assert.deepEqual(r.calls, ['7325550177']);
  await r.run('*');
  const all = await r.run('6');
  assert.match(all.t, /shuls and minyanim near Lakewood, nearest first/);
  // The WhatsApp group from the web search, with its organizer's number.
  let found = all; let guard = 0;
  while (!/Route 9 Mincha Group/.test(found.t) && guard++ < 6) found = await r.run('5');
  assert.match(found.t, /a minyan group.*A WhatsApp group; text the organizer to join/);
  await r.run('3');
  assert.deepEqual(r.calls, ['7325550177', '7325550122']);
});

test('second search of the same place uses what was found (no new web searches)', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('1'); await r.run('3');
  const n = r.searched.length;
  await r.run('*'); await r.run('4');
  assert.equal(r.searched.length, n);
});

test('airport: also searches chapels; out of web searches still uses Maps and says so', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { quota: true });
  await r.begin(); await r.run('2');
  assert.match((await r.run('', 'Kennedy airport')).t, /^Kennedy Airport, Queens, NY\. If that is wrong, press star/);
  const res = await r.run('3');
  assert.ok(r.searched[0].includes('chapel'));
  assert.match(res.t, /The web search is out of searches for this month, so this is from Google Maps only/);
});

test('zero minyan: zmanim in local time, tips, the zmanim line', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { noWeb: true });
  await r.begin(); await r.run('2');
  await r.run('', 'McMurdo');
  const none = await r.run('4');
  assert.equal(none.s.s, 'mnnone');
  assert.match(none.t, /I did not find a shul or a minyan near McMurdo Station, on Google Maps or on the web/);
  assert.match(none.t, /local time there/);
  assert.match((await r.run('1')).t, /Call the nearest Chabad house/);
  assert.match((await r.run('5')).t, /Zmanim for McMurdo Station/);
  assert.match((await r.run('7')).t, /CONNECT the MyZmanim zmanim line/);
  assert.deepEqual(r.calls, ['5167962646']);
});

test('daylight saving time: "15 minutes before sunset" moves with the clocks; Shabbos times only on Shabbos', async () => {
  const march = rig(Date.parse('2027-03-15T15:00:00Z'));
  await march.begin(); await march.run('08701');
  let m = await march.run('3');
  if (!/Ohr Chaim/.test(m.t)) m = await march.run('5');
  assert.match(m.t, /Ohr Chaim.*lists Mincha at 6:\d\d P M/);
  const shabbos = rig(Date.parse('2026-12-19T14:00:00Z')); // Shabbos 9 AM
  await shabbos.begin(); await shabbos.run('1');
  const r = await shabbos.run('2');
  assert.match(r.t, /lists Shacharis at 9 A M/);
  assert.doesNotMatch(r.t, /6:15|8 A M/);
  assert.ok(Z.dayInfo(LKW.lat, LKW.lng, Date.parse('2026-12-19T14:00:00Z')).shabbos);
});

test('main menu 6 opens the minyan finder', async () => {
  const srv = await startServer({ DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' }, { now: () => Date.parse('2026-12-17T19:00:00Z') });
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial();
    assert.match((await c.press(PIN)).text, /Today: weather, news and markets, 5\. Minyan and zmanim, 6\./);
    assert.match((await c.press('6')).text, /Find a minyan\. Near home, press 1/);
    assert.match((await c.press('1')).text, /The next minyan, press 1/);
    assert.match((await c.press('5')).text, /Zmanim for Lakewood/);
  } finally { await srv.close(); }
});
