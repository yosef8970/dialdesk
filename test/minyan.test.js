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

// Shuls Google Maps finds by name (the fake ignores the words; the code
// must keep only the names that match what was said).
const YIL_SITE = '<html><body><p>We daven Nusach Ashkenaz.</p><p>Shacharis: 6:30am, 7:30 am weekdays</p><p>Mincha 10 minutes before shkia</p><p>Maariv 8:15 PM</p></body></html>';
const NAMED = [
  { id: 'PL_yil', name: 'Young Israel of Lawrence-Cedarhurst', address: '8 Spruce St, Cedarhurst, NY 11516, USA', short: '8 Spruce St, Cedarhurst', phone: '(516) 555-0108', website: 'https://yil.example/', lat: 40.623, lng: -73.725, kind: 'Synagogue' },
  { id: 'PL_yif', name: 'Young Israel of Flatbush', address: '1012 Ave I, Brooklyn, NY 11230, USA', short: '1012 Ave I, Brooklyn', phone: '(718) 555-0109', website: '', lat: 40.625, lng: -73.965, kind: 'Synagogue' },
  { id: 'PL_yip', name: 'Young Israel of Passaic-Clifton', address: '200 Brook Ave, Passaic, NJ 07055, USA', short: '200 Brook Ave, Passaic', phone: '(973) 555-0110', website: '', lat: 40.86, lng: -74.13, kind: 'Synagogue' },
  { id: 'PL_ohr', name: 'Bais Medrash Ohr Chaim', address: '12 Main St, Lakewood, NJ 08701, USA', short: '12 Main St, Lakewood', phone: '', website: 'https://ohrchaim.example/', lat: 40.087, lng: -74.2097, kind: 'Synagogue' },
  { id: 'PL_tvl', name: 'Kehal Testville', address: '3 Pine St, Lakewood, NJ 08701, USA', short: '3 Pine St, Lakewood', phone: '(732) 555-0333', website: '', lat: 40.09, lng: -74.22, kind: 'Synagogue' },
  { id: 'PL_bbv', name: 'Bobov Beis Medrash', address: '1533 48th St, Brooklyn, NY 11219, USA', short: '1533 48th St, Brooklyn', phone: '(718) 555-0444', website: '', lat: 40.633, lng: -73.988, kind: 'Synagogue' },
  { id: 'PL_lutzk', name: 'Bais Medrash Lutzk', address: '520 New Egypt Rd, Lakewood, NJ 08701, USA', short: '520 New Egypt Rd, Lakewood', phone: '(732) 555-0120', website: '', lat: 40.07, lng: -74.24, kind: 'Synagogue' },
  { id: 'PL_tbe', name: 'Temple Beth El', address: '1 Elm St, Lakewood, NJ, USA', short: '1 Elm St', phone: '(732) 555-0111', website: '', lat: 40.09, lng: -74.21, kind: 'Reform synagogue' },
];

function rig(nowMs, opts = {}) {
  const mem = new Map();
  const store = { get: async (k) => (mem.has(k) ? JSON.parse(JSON.stringify(mem.get(k))) : null), set: async (k, v) => { mem.set(k, JSON.parse(JSON.stringify(v))); } };
  const searched = [];
  const maps = {
    findPlace: async (t) => (/kennedy|jfk/i.test(t) ? { name: 'JFK Airport', label: 'Kennedy Airport, Queens, NY', lat: 40.6413, lng: -73.7781, kind: 'International airport' }
      : /lut[sz]/i.test(t) ? { name: 'Lutsk', label: 'Lutsk, Volyn Oblast, Ukraine', lat: 50.747, lng: 25.325, kind: 'Locality' }
      : /^testville$/i.test(t) ? { name: 'Testville', label: 'Testville, NJ', lat: 40.12, lng: -74.18, kind: 'City' }
      : /^bor(o|ough) park$/i.test(t) ? { name: 'Borough Park', label: 'Borough Park, Brooklyn, NY', lat: 40.634, lng: -73.993, kind: 'Neighborhood' }
      : /mcmurdo/i.test(t) ? { name: 'McMurdo', label: 'McMurdo Station', lat: -77.85, lng: 166.67, kind: '' } : null),
    nearby: async (qs, lat) => { searched.push(qs); return lat < 0 ? [] : [
      { name: 'Bais Medrash Ohr Chaim', short: '12 Main St, Lakewood', phone: '', website: 'https://ohrchaim.example/', kind: 'Synagogue', lat: lat + 0.005, lng: LKW.lng },
      { name: 'Chabad of Lakewood', short: '5 Oak St', phone: '(732) 555-0101', website: '', kind: 'Synagogue', lat: lat + 0.01, lng: LKW.lng },
      { name: 'Pizza Place', kind: 'Restaurant', phone: '(732) 555-0199', lat, lng: LKW.lng },
      { name: 'Temple Reform Beth', kind: 'Reform synagogue', phone: '(732) 555-0198', lat, lng: LKW.lng },
    ]; },
    drive: async () => ({ time: '6 minutes', distance: '1.2 miles' }),
    shulsNamed: async (t, near) => { searched.push(['named', t, near && near.radius]); return NAMED.filter((x) => (near && near.radius ? Math.abs(x.lat - near.lat) < 0.2 : true)); },
  };
  const searchArea = opts.noWeb ? null : async (place) => (opts.quota ? Promise.reject(Object.assign(new Error('x'), { status: 429, why: 'run out of searches' })) : ({
    places: [
      { name: 'Chabad of Lakewood', phone: '7325550101', src: 'Google' },
      { name: 'Route 9 Mincha Group', phone: '7325550122', phoneSrc: 'https://route9.example/minyan', kind: 'group', note: 'A WhatsApp group; text the organizer to join', src: 'the web' },
    ],
    pages: ['https://minyanpage.example/lakewood'],
    times: [],
  }));
  const pages = { 'https://yil.example/': YIL_SITE, 'https://ohrchaim.example/': SHUL_SITE, 'https://minyanpage.example/lakewood': '<p>Mincha at the Route 9 office park: 1:30 pm daily</p>' };
  const scanPages = (urls, o) => W.scanPages(urls, { ...o, fetchImpl: async (u) => (pages[u] ? { ok: true, headers: { get: () => 'text/html' }, text: async () => pages[u] } : { ok: false }) });
  const ph = createMinyanPhone({ store, directions: maps, searchArea, scanPages, osmShuls: opts.osm || null, noShulList: true, now: () => nowMs });
  let last = null;
  const calls = [];
  const ctx = { cfg: { homeLat: LKW.lat, homeLng: LKW.lng, homeName: 'Lakewood' }, log: () => {},
    directionsTo: (s, id, name) => (last = { s, t: `DIRECTIONS ${id} ${name}` }),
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
  const res = await r.run('1');
  assert.ok(r.said.some((t) => /searching the Dialjet shul lists, Google Maps, OpenStreetMap and the web/.test(t)));
  assert.ok(r.said.some((t) => /I found 3 shuls and minyanim\. Now I am reading their websites/.test(t)));
  // 4:17 PM Mincha (15 before shkia) from the shul website comes first.
  assert.match(res.t, /1 place list a minyan still coming up today/);
  assert.match(res.t, /1 of \d+\. For Bais Medrash Ohr Chaim, press 0\.3 miles away, 12 Main St, Lakewood\. Mincha at 4:\d\d P M, in 1\d\d minutes, from the shul's website, checked December \d+|Mincha at 4:\d\d P M(, in \d+ minutes)?, from the shul's website, checked December \d+/);
  assert.match(res.t, /15 minutes before shkia/);
  assert.match(res.t, /To call the number on ohrchaim\.example, press 4/);
  assert.doesNotMatch(res.t, /Pizza|Reform/);
  assert.match((await r.run('6')).t, /From the shul's website, checked December \d+\. Shacharis on weekdays: 6:15 A M, 7 A M, 8 A M\. .*Maariv on weekdays: 8 P M, 9:45 P M/);
  assert.match((await r.run('4')).t, /CONNECT Bais Medrash Ohr Chaim/);
  assert.deepEqual(r.calls, ['7325550177']);
  await r.run('*');
  const all = await r.run('6');
  assert.match(all.t, /shuls and minyanim near Lakewood, nearest first/);
  // The WhatsApp group from the web search, with its organizer's number.
  assert.match(all.t, /3, Route 9 Mincha Group/);
  const found = await r.run('3');
  assert.match(found.t, /a minyan group.*A WhatsApp group; text the organizer to join/);
  await r.run('4');
  assert.deepEqual(r.calls, ['7325550177', '7325550122']);
});

test('second search of the same place uses what was found (no new web searches)', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('3');
  const n = r.searched.length;
  await r.run('*'); await r.run('4');
  assert.equal(r.searched.length, n);
});

test('airport: also searches chapels; out of web searches still uses Maps and says so', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { quota: true });
  await r.begin(); await r.run('7');
  assert.match((await r.run('', 'Kennedy airport')).t, /^Kennedy Airport, Queens, NY\. If that is wrong, press star\. For the next minyan, press 1/);
  const res = await r.run('3');
  assert.ok(r.searched[0].includes('chapel'));
  assert.match(res.t, /The web search is out of searches for this month, so this is from Google Maps only/);
});

test('zero minyan: zmanim in local time, tips, the zmanim line', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { noWeb: true });
  await r.begin(); await r.run('7');
  // A far place for a one-word name: it asks shul or place first.
  assert.match((await r.run('', 'McMurdo')).t, /Is it the name of a shul\? Press 1\. Or do you mean the place McMurdo Station\? Press 2\./);
  await r.run('2');
  const none = await r.run('4');
  assert.equal(none.s.s, 'mnnone');
  assert.match(none.t, /I did not find a shul or a minyan near McMurdo Station, on Google Maps or on the web/);
  assert.match(none.t, /local time there/);
  const t1 = await r.run('1');
  assert.match(t1.t, /Tip 1 of 6\. Call the nearest Chabad house.*For the next tip, press 1/);
  assert.ok(t1.t.split(' ').length < 45, 'each tip is short');
  assert.match((await r.run('1')).t, /Tip 2 of 6\. In a hospital/);
  assert.match((await r.run('2')).t, /Tip 2 of 6/);
  for (let i = 0; i < 4; i++) await r.run('1');
  assert.match((await r.run('1')).t, /Tip 6 of 6.*That was the last tip/);
  assert.equal((await r.run('*')).s.s, 'mnnone');
  assert.match((await r.run('5')).t, /Zmanim for McMurdo Station/);
  assert.match((await r.run('7')).t, /CONNECT the MyZmanim zmanim line/);
  assert.deepEqual(r.calls, ['5167962646']);
});

test('daylight saving time: "15 minutes before sunset" moves with the clocks; Shabbos times only on Shabbos', async () => {
  const march = rig(Date.parse('2027-03-15T15:00:00Z'));
  await march.begin(); await march.run('7'); await march.run('08701');
  let m = await march.run('3');
  if (!/Ohr Chaim/.test(m.t)) m = await march.run('5');
  assert.match(m.t, /Ohr Chaim.*Mincha at 6:\d\d P M, from the shul's website, checked March \d+/);
  const shabbos = rig(Date.parse('2026-12-19T14:00:00Z')); // Shabbos 9 AM
  await shabbos.begin();
  const r = await shabbos.run('2');
  assert.match(r.t, /Shacharis at 9 A M(, [a-z ]+)?, from the shul's website, checked December \d+/);
  assert.doesNotMatch(r.t, /6:15|8 A M/);
  assert.ok(Z.dayInfo(LKW.lat, LKW.lng, Date.parse('2026-12-19T14:00:00Z')).shabbos);
});

test('main menu 6 opens the minyan finder', async () => {
  const srv = await startServer({ DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' }, { now: () => Date.parse('2026-12-17T19:00:00Z') });
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial();
    assert.match((await c.press(PIN)).text, /^Good (morning|afternoon|evening), and welcome to Dialjet\. (Our new name is Dialjet\. Nothing else changed\. )?(You have (more than )?\d+ new emails?\. )?How may I help\?/);
    assert.match((await c.press('6')).text, /^Minyan and zmanim, near home\. For the next minyan, press 1/);
    assert.match((await c.press('5')).text, /Zmanim for Lakewood/);
  } finally { await srv.close(); }
});

test('flow 1: one clear match for a shul name speaks its minyan times, address, phone and nusach at once', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin();
  assert.match((await r.run('7')).t, /^Say a shul's name, or a city, neighborhood, airport or hospital/);
  const c = await r.run('', 'Young Israel of Lawrence');
  assert.ok(r.said.some((t) => /Young Israel of Lawrence-Cedarhurst\. One moment, I am reading its website/.test(t)));
  assert.equal(c.s.s, 'mns');
  assert.match(c.t, /^Young Israel of Lawrence-Cedarhurst\. 8 Spruce St, Cedarhurst, NY 11516\. Phone: 5 1 6, 5 5 5, 0 1 0 8\. Its website says Nusach Ashkenaz\. Minyan times: From the shul's website, checked December \d+\. Shacharis: 6:30 A M, 7:30 A M\. Maariv on weekdays: 8:15 P M/);
  assert.match(c.t, /10 minutes before shkia/);
  assert.match(c.t, /For today's zmanim there, press 1\. For the address and phone number slowly, press 2\. For directions, press 3\. To call the shul, press 4\./);
  assert.match((await r.run('1')).t, /Today in Cedarhurst, New York: Shacharis from .* until .*\. Mincha from .*\. Maariv from nightfall, at /);
  assert.match((await r.run('2')).t, /The phone number is 5 1 6, 5 5 5, 0 1 0 8\. Again/);
  assert.match((await r.run('3')).t, /^DIRECTIONS PL_yil Young Israel of Lawrence-Cedarhurst/);
  await r.run('5');
});

test('flow 1b: a shul with no website says so and never makes up times', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7');
  const c = await r.run('', 'Young Israel of Flatbush');
  // No website: the owner's shul list, with its date and "please confirm" (item 10e), or "call to ask". Never made up.
  assert.match(c.t, /^Young Israel of Flatbush\. 1012 Ave I, Brooklyn, NY 11230\. Phone: 7 1 8, 5 5 5, 0 1 0 9\. (?:(?:The [A-Za-z ]+ list|A shul list) of [A-Z][a-z]+ \d{1,2}, 20\d\d says: .+ Times change, so please confirm with the shul\.|It has no website, so I could not find its minyan times\. Call to ask\.)/);
  assert.doesNotMatch(c.t, /Nusach/);
  assert.match((await r.run('4')).t, /CONNECT Young Israel of Flatbush/);
  assert.deepEqual(r.calls, ['7185550109']);
});

test('flow 2: a name in several cities asks which city; 1 lists the cities; a said city picks it', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7');
  const q = await r.run('', 'Young Israel');
  assert.equal(q.s.s, 'mnnc');
  assert.match(q.t, /^I found 3 shuls with that name\. Which city or neighborhood are you looking for\? Say it now\. Or press 1 to hear the list of cities\./);
  assert.doesNotMatch(q.t, /Flatbush|Passaic|Cedarhurst/, 'does not read them all blindly');
  const l = await r.run('1');
  assert.match(l.t, /Passaic, New Jersey, press \d\./);
  assert.match(l.t, /Brooklyn, New York, press \d\./);
  assert.match(l.t, /Cedarhurst, New York, press \d\./);
  const n = Number(l.t.match(/Brooklyn, New York, press (\d)/)[1]);
  assert.match((await r.run(String(n))).t, /^Young Israel of Flatbush\./);
  // Saying the city instead.
  const r2 = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r2.begin(); await r2.run('7'); await r2.run('', 'Young Israel');
  assert.match((await r2.run('', 'Passaic')).t, /^Young Israel of Passaic-Clifton\./);
  assert.match((await r2.run('', 'Toronto')).t, /I did not find one there|Young Israel of Passaic/);
});

test('flow 3: a city asks which shul first; 1 reads a short list a few at a time; a name there opens it', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  const a = await r.begin();
  assert.equal(a.s.s, 'mncity');
  assert.match(a.t, /^Minyan and zmanim, near home\. For the next minyan, press 1\. For Shacharis, Mincha or Maariv, press 2, 3 or 4\. For today's zmanim, press 5\. To find a shul or another city, just say its name\. For help and more choices, press 0\./);
  assert.ok(!r.searched.length, 'nothing is searched or read out before the caller chooses');
  const l = await r.run('6');
  assert.equal(l.s.s, 'mnsl');
  assert.match(l.t, /shuls and minyanim near Lakewood, nearest first\. Press a number anytime to hear one\. 1, Bais Medrash Ohr Chaim, Lakewood\. 2, Chabad of Lakewood/);
  assert.match(l.t, /^\d+ shuls and minyanim near Lakewood, nearest first\. Press a number anytime/);
  const one = await r.run('1');
  assert.match(one.t, /1 of \d+\. Bais Medrash Ohr Chaim/);
  assert.match((await r.run('*')).t, /1, Bais Medrash Ohr Chaim/);
  // Saying a shul's name in the city: the reform temple is never offered.
  const r2 = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r2.begin(); await r2.run('7'); await r2.run('08701');
  const c = await r2.run('', 'Ohr Chaim');
  assert.ok(r2.said.some((t) => /Bais Medrash Ohr Chaim\. One moment/.test(t)));
  assert.match(c.t, /^Bais Medrash Ohr Chaim\. 12 Main St, Lakewood, NJ 08701\. Phone: 7 3 2, 5 5 5, 0 1 7 7\. Minyan times: From the shul's website, checked December \d+\. Shacharis on weekdays: 6:15 A M/);
  const r3 = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r3.begin(); await r3.run('7'); await r3.run('08701');
  const tb = (await r3.run('', 'Temple Beth El')).t;
  assert.match(tb, /^I did not find a shul named Temple Beth El in Lakewood, NJ, even after a deeper look\. Type the shul's name on the keypad/);
  assert.doesNotMatch(tb, /Reform/);
});

test('shul names: spellings forgiven, other names kept out; towns read well', () => {
  const { nameMatches, townOf } = require('../src/minyan');
  assert.ok(nameMatches('Beis Medrash Ohr Chaim', 'Bais Medrash Ohr Chaim'));
  assert.ok(nameMatches('young israel of lawrence', 'Young Israel of Lawrence-Cedarhurst'));
  assert.ok(nameMatches('Agudas Yisroel', 'Agudath Israel of Flatbush'));
  assert.ok(!nameMatches('Young Israel of Lawrence', 'Young Israel of Flatbush'));
  assert.ok(!nameMatches('the shul', 'Anything'));
  assert.equal(townOf('8 Spruce St, Cedarhurst, NY 11516, USA'), 'Cedarhurst, New York');
  assert.equal(townOf('Rehov Strauss 5, Jerusalem, Israel'), 'Jerusalem, Israel');
});

test('a shul name the phone hears wrong: "Lutsk school", "Lutz", "Lutzk" all find Bais Medrash Lutzk, not the city in Ukraine', async () => {
  for (const said of ['Lutsk school', 'Lutzk shul', 'Lutz shool', 'Lutzk']) {
    const r = rig(Date.parse('2026-12-17T19:00:00Z'));
    await r.begin(); await r.run('7');
    const t = (await r.run('', said)).t;
    assert.match(t, /^Bais Medrash Lutzk\. 520 New Egypt Rd, Lakewood/, said);
    assert.doesNotMatch(t, /Ukraine/, said);
  }
  // After picking a city, a name said there is matched the same way.
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7'); await r.run('08701');
  assert.match((await r.run('', 'Lutsk school')).t, /^Bais Medrash Lutzk\./);
});

test('a far city with no shul of that name near home is still the city', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7');
  assert.match((await r.run('', 'Kennedy airport')).t, /^Kennedy Airport, Queens, NY\. If that is wrong/);
});

test('a shul and a town nearby with the same name: it asks which one', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7');
  let c = await r.run('', 'Testville');
  assert.match(c.t, /^Did you mean the shul Kehal Testville in Lakewood, New Jersey\? Press 1\. Or the place Testville, NJ\? Press 2\./);
  c = await r.run('1');
  assert.match(c.t, /^Kehal Testville\. 3 Pine St, Lakewood/);
  const r2 = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r2.begin(); await r2.run('7');
  await r2.run('', 'Testville');
  assert.match((await r2.run('2')).t, /^Testville, NJ\. For the next minyan, press 1/);
});

test('"Bobov in Boro Park": the shul name is looked up in that place, not treated as a city', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7');
  const c = await r.run('', 'Bobov in Boro Park');
  assert.match(c.t, /^Bobov Beis Medrash\. 1533 48th St, Brooklyn/);
});

// ---------- December 20: the minyan finder made smarter ----------
const DB = require('../src/shuldb');
const OSM = [{ name: 'Khal Zichron Test', address: '9 Cedar Row, Lakewood', lat: 40.083, lng: -74.21, kind: 'Synagogue', src: 'OpenStreetMap' },
  { name: 'Shtiebel Lutzker Minyan', address: '4 Elm Ct, Lakewood', lat: 40.085, lng: -74.205, kind: 'Synagogue', src: 'OpenStreetMap' },
  ...Array.from({ length: 40 }, (_, i) => ({ name: `Bais Medrash Number ${i + 1}`, address: `${i + 1} Test Ave, Lakewood`, lat: 40.08 + i / 2000, lng: -74.21, kind: 'Synagogue', src: 'OpenStreetMap' }))];

test('nicknames, keypad names and spoken names that sound close', () => {
  assert.equal(DB.nickname('Shiners').aka, "Scheiner's");
  assert.equal(DB.nickname("Scheiner's shul").addr, '18 Forshay Rd, Monsey, NY');
  assert.equal(DB.nickname('ohr hachaim in Monsey').aka, "Scheiner's");
  assert.equal(DB.nickname('Lutzk', 'Lakewood').name, 'Congregation Lutzk');
  assert.equal(DB.nickname('Lutzk', 'Antwerp'), null, 'Lutsk is also a city: only near Lakewood');
  assert.ok(DB.typedMatches('58895', 'Bais Medrash Lutzk'));
  assert.ok(DB.typedMatches('22470633727', 'Bais Medrash Lutzk'));
  assert.ok(!DB.typedMatches('58895', 'Chabad of Lakewood'));
  assert.equal(DB.multiTap('5551881819999155'), 'lutzk');
  assert.equal(DB.multiTap('22102'), 'b a');
  assert.ok(DB.closeName('Lutsk', 'Shtiebel Lutzker Minyan'));
  assert.ok(!DB.closeName('Bobov', 'Chabad of Lakewood'));
});

test('OpenStreetMap shuls are read from the free map service, Reform and churches left out', async () => {
  let sent = '';
  const fetchImpl = async (u, o) => { sent = decodeURIComponent(o.body); return { ok: true, json: async () => ({ elements: [
    { type: 'node', lat: 40.1, lon: -74.2, tags: { amenity: 'place_of_worship', religion: 'jewish', name: 'Khal Test', 'addr:housenumber': '5', 'addr:street': 'Oak St', 'addr:city': 'Lakewood', phone: '+1 732 555 0100' } },
    { type: 'way', center: { lat: 40.11, lon: -74.21 }, tags: { religion: 'jewish', name: 'Temple Reform Test' } },
    { type: 'node', lat: 40.1, lon: -74.2, tags: { religion: 'jewish' } }] }) }; };
  const r = await DB.osmShuls(40.08, -74.2, 15000, { fetchImpl });
  assert.match(sent, /"religion"="jewish"/);
  assert.deepEqual(r.map((x) => x.name), ['Khal Test']);
  assert.equal(r[0].address, '5 Oak St, Lakewood');
  const down = await DB.osmShuls(40, -74, 1000, { fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(down.length, 0);
  assert.equal(down.why, 'down, down', 'both servers tried, the reason kept for the log');
});

test('a shul a caller finds is remembered for that area, in a small list', async () => {
  const mem = new Map();
  const store = { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, JSON.parse(JSON.stringify(v))); } };
  for (let i = 0; i < 120; i++) await DB.learn(store, { name: `Shul ${i}`, address: `${i} Main St, Lakewood, NJ 08701, USA`, lat: 40.08, lng: -74.21, phone: '(732) 555-0100' });
  await DB.learn(store, { name: 'Shul 119', address: 'x', lat: 40.08, lng: -74.21 });
  const got = await DB.learned(store, 40.09, -74.2);
  assert.equal(got.length, 90);
  assert.equal(got.filter((x) => x.name === 'Shul 119').length, 1);
  for (const v of mem.values()) assert.ok(JSON.stringify(v).length < 15000, 'fits in one store key');
});

test('"Shiners" or "Scheiner\'s": the shul in Monsey, with the address from a public source', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'));
  await r.begin(); await r.run('7');
  const t = (await r.run('', 'Shiners')).t;
  assert.match(t, /^Ohr Chayim, known as Scheiner's\. 18 Forshay Rd, Monsey, NY\. I did not find a phone number for it\./);
});

test('no match: it asks shul or city, then the city, looks deeper there, then lets you type the name', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { osm: async () => OSM });
  await r.begin(); await r.run('7');
  let c = await r.run('', 'Zichron Test');
  assert.equal(c.s.s, 'mnwhat');
  assert.match(c.t, /^I did not find Zichron Test\. Is it the name of a shul\? Press 1\. Is it a city or place\? Press 2\. To say it again, press 3\./);
  c = await r.run('1');
  assert.match(c.t, /In which city or neighborhood is the shul\? Say it, or type its ZIP code and then pound/);
  // The ZIP code for Lakewood: the deeper look finds it on OpenStreetMap.
  c = await r.run('08701');
  assert.match(c.t, /^Khal Zichron Test\. 9 Cedar Row, Lakewood\./);
  // Not found even there: type the name on the keypad.
  const r2 = rig(Date.parse('2026-12-17T19:00:00Z'), { osm: async () => OSM });
  await r2.begin(); await r2.run('7'); await r2.run('08701');
  c = await r2.run('', 'Kloiz');
  assert.equal(c.s.s, 'mnkey');
  assert.match(c.t, /Type the shul's name on the keypad: press the key with each letter once, like 5 8 8 9 5 for Lutzk/);
  c = await r2.run('9424766');
  assert.match(c.t, /^Khal Zichron Test\./, 'zichron typed one press per letter');
  await r2.begin(); await r2.run('7'); await r2.run('08701'); await r2.run('', 'Kloiz');
  c = await r2.run('5551881819999');
  assert.match(c.t, /Lutzk/, 'old-style text typing, 1 between letters');
});

test('every shul nearby: Google Maps, the web and OpenStreetMap together, far more than 30', async () => {
  const r = rig(Date.parse('2026-12-17T19:00:00Z'), { osm: async () => OSM });
  await r.begin();
  const l = await r.run('6');
  const n = Number((l.t.match(/(\d+) shuls and minyanim near Lakewood/) || [])[1]);
  assert.ok(n > 40, `found ${n}`);
  let page = l; let guard = 0;
  while (/press 9/.test(page.t) && guard++ < 20) page = await r.run('9');
  assert.ok(guard >= 8, 'many pages of 5');
});

test('main menu 6, a ZIP code, then a shul name said out loud is heard and found', async () => {
  const srv = await startServer({ DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_NO_SHUL_LIST: '1' }, { now: () => Date.parse('2026-12-17T19:00:00Z') });
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN);
    await c.press('6'); await c.press('7');
    const z = await c.press('08701');
    assert.match(z.text, /^Lakewood, NJ\. For the next minyan, press 1.*To find a shul or another city, just say its name/);
    assert.match(z.xml, /<Gather input="dtmf speech"/);
    assert.match(z.xml, /hints="[^"]*Lutzk/);
    assert.match((await c.sayWords('Lutzk')).text, /^Bais Medrash Lutzk\. 520 New Egypt Rd, Lakewood/);
  } finally { await srv.close(); }
});
