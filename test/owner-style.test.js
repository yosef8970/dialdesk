'use strict';
// Owner's Dec 28 message: "thousands and thousands of tests, every single type
// of weird interesting question". Over 5,000 sentences made from templates
// (test/owner-style.js); every one must go to the right feature with the
// right town or item. Plus the fixes from his real calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');
const { cases } = require('./owner-style');
const L = require('../src/localdata');
const { startServer, Call, PIN } = require('./sim');

test('owner-style: every generated sentence goes to the right feature', { timeout: 240000 }, () => {
  const c = cases();
  assert.ok(c.length >= 5000, `only ${c.length} sentences`);
  const bad = [];
  for (const [s, ok] of c) { const r = rules(s); if (!ok(r)) bad.push(`${s} => ${JSON.stringify(r)}`); }
  console.log(`# owner-style: ${c.length - bad.length} of ${c.length} right`);
  assert.deepEqual(bad.slice(0, 20), []);
});

test('owner-style: an item with what it is for is the item ("duct tape to seal the boxes")', () => {
  assert.deepEqual(rules('duct tape to seal the boxes'), { do: 'shop', item: 'duct tape' });
  assert.deepEqual(rules('i need bubble wrap for packing'), { do: 'shop', item: 'bubble wrap' });
  assert.equal(rules('i need paper plates for shabbos').do, 'shop');
  assert.equal(rules('candle lighting for shabbos').do, 'zmanim');
  assert.equal(rules('candle lighting for shabbos').place, 'home');
  assert.equal(rules('i need a ride to the airport').do, 'car');
  assert.equal(rules('where can i get scotch tape cheapest').item, 'scotch tape');
});

test('owner-style: lead-ins, "near me", "closes", hours, "who is the rav"', () => {
  assert.equal(rules('can you tell me pharmacy in airmont').do, 'nearby');
  assert.equal(rules('please what time is it').do, 'clock');
  assert.deepEqual(rules('find a pizza store near me'), { do: 'nearby', what: 'pizza store' });
  assert.equal(rules('can you tell me what time shoprite closes tonight').hours, 1);
  assert.equal(rules('what are the hours of the post office').what, 'post office');
  assert.equal(rules('who is the rav of khal zichron yaakov').do, 'ask');
});

test('owner-style: more emergency words ring the emergency answer', () => {
  const E = require('../src/emergency');
  for (const s of ['someone fainted', 'my father collapsed', 'he is having a seizure', 'i have chest pains', 'she passed out']) assert.ok(E.detect(s), s);
  assert.equal(E.detect('what time is mincha'), null);
});

test('shul lists: list times are read as weekday times; summer, Shabbos and Rosh Chodesh parts are left out', () => {
  assert.deepEqual(L.rowTimes('Shacharis Sun 7:00; Mon-Fri 6:30; Mincha summer 7:20; Maariv 9:00'), [
    { p: 's', t: '07:00', days: 'sun' }, { p: 's', t: '06:30', days: 'wk' }, { p: 'a', t: '21:00', days: 'wd' }]);
  const t = L.rowTimes('Shacharis 6:50; Rosh Chodesh 6:35; Mincha summer Sun-Thu 5:45; Fri 10 min before shkia; Maariv 8:50');
  assert.deepEqual(t, [{ p: 's', t: '06:50', days: 'wd' }, { p: 'm', rel: { z: 'shkia', min: -10 }, days: 'fri' }, { p: 'a', t: '20:50', days: 'wd' }]);
  assert.equal(L.rowTimes('Shacharis every half hour 6:30 to 8:00').length, 4);
  assert.deepEqual(L.rowTimes('Mincha 1:45, 2:45').map((x) => x.t), ['13:45', '14:45']);
});

test('shul lists (3f): a list\'s times are never given for a shul in another place', () => {
  // Brooklyn coordinates: a shul with the same name words in Michigan must not answer.
  assert.equal(L.listTimes('Young Israel Southfield', 40.62, -73.96), null);
  // No place to compare: no list times at all.
  assert.equal(L.listTimes('Young Israel of Flatbush', NaN, NaN), null);
  // Every listed shul near Lakewood has a street address and ZIP.
  for (const x of L.listShulsNear(40.0821, -74.2097)) { assert.ok(x.address, x.name); assert.match(String(x.zip), /^\d{5}/); }
});

test('shul site search: finds the shul\'s own website, never a directory', async () => {
  const W = require('../src/minyanweb');
  const fake = (results) => async () => ({ ok: true, status: 200, json: async () => ({ organic_results: results }), text: async () => JSON.stringify({ organic_results: results }) });
  const u = await W.findShulSite('Bais Medrash Lutzk', 'Lakewood', { serpKey: 'k', fetchImpl: fake([
    { title: 'Lutzk - GoDaven', link: 'https://godaven.com/shul/lutzk' },
    { title: 'Bais Medrash Lutsk Lakewood - Zmanim and Minyanim', link: 'https://www.lutskshul.example.org/' }]) });
  assert.equal(u, 'https://www.lutskshul.example.org/');
  const none = await W.findShulSite('Bais Medrash Lutzk', 'Lakewood', { serpKey: 'k', fetchImpl: fake([{ title: 'Lakewood Pizza', link: 'https://pizza.example.com/' }]) });
  assert.equal(none, '');
  assert.equal(await W.findShulSite('Bais Medrash Lutzk', 'Lakewood', { serpKey: '' }), '');
});

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
async function say(srv, words) { const c = new Call(srv); c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN); return c.sayWords(words); }

test('owner calls: a town minyan search uses the Dialjet shul lists with their date', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const r = await say(srv, 'when is the next maariv in Lakewood');
    assert.match(r.text, /from .{2,60}, a list dated [A-Z][a-z]+ \d{1,2}, 20\d\d/);
    assert.match(r.text, /shul lists and websites/);
    const r2 = await say(srv, 'are there still being any minyonim in Lakewood today');
    // The first search is kept, so the second answer comes straight from it.
    assert.match(r2.text, /places? lists? a minyan still coming up today/);
    assert.doesNotMatch(r2.text, /searching Google Maps/);
  } finally { await srv.close(); }
});

test('owner calls: Monsey and Passaic are towns (no shul-or-city question); Kloyzeburg is a shul, not a town', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    for (const s of ['when is mincha in monsey tomorrow', 'mincha in passaic tonight']) {
      const r = await say(srv, s);
      assert.doesNotMatch(r.text, /Is it the name of a shul/, s);
    }
    const k = await say(srv, 'what time is the next minyan in kloyzeburg');
    assert.match(k.text, /klausenburg/i);
    assert.doesNotMatch(k.text, /in kloyzeburg/);
    assert.doesNotMatch(k.text, /near home/);
  } finally { await srv.close(); }
});

test('owner calls: "duct tape to seal the boxes" checks prices for duct tape', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const r = await say(srv, 'duct tape to seal the boxes');
    assert.match(r.text, /duct tape/i);
    assert.doesNotMatch(r.text, /to seal the boxes/);
  } finally { await srv.close(); }
});

test('owner calls: "call them" on a list shul with no phone number says so, not "call a person"', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial(); await c.press(PIN); await c.press('6'); await c.press('1');
    const r = await c.sayWords('call them', 0.9);
    assert.match(r.text, /^(?:To call .+, press 1\.|I do not have a phone number for that place)/);
    assert.doesNotMatch(r.text, /To call a person/);
  } finally { await srv.close(); }
});

test('tester Dec 28: "voss is dare better", "lake wood" and "and to morrow" on the weather screen', { timeout: 60000 }, async () => {
  assert.equal(rules('voss is dare better').do, 'weather');
  assert.deepEqual(rules('voss is dare better haynt in lake wood'), { do: 'weather', day: 'today', place: 'lakewood' });
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const r = await say(srv, 'voss is dare better haynt in lake wood');
    assert.match(r.text, /^Weather for Lakewood\./);
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial(); await c.press(PIN);
    const a = await c.sayWords('what is the weather');
    const b = await c.sayWords('and to morrow');
    assert.doesNotMatch(b.text, /did not catch/);
    assert.notEqual(b.text, a.text);
    assert.match(b.text, /^Weather for Lakewood\./);
  } finally { await srv.close(); }
});

test('owner Dec 28: "what is Mendy Klein\'s phone number" reads a person saved in My phone (made-up people)', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    await srv.store.set('ph-people', [{ id: 'p1', n: 'Mendy Klein', ph: '7325550142' }, { id: 'p2', n: 'Avi Testman', ph: '8455550199' }]);
    for (const said of ["what is mendy klein's phone number", 'find the number of mendy klein', "do you have mendy klein's number"]) {
      const r = await say(srv, said);
      assert.match(r.text, /Mendy Klein: 7 3 2, 5 5 5, 0 1 4 2\./, said);
      assert.doesNotMatch(r.text, /not ready/, said);
    }
    assert.equal(srv.calls.filter((c) => /Calls\.json/.test(c.url || '')).length, 0);
    const r = await say(srv, "what is dovid testman's phone number");
    assert.doesNotMatch(r.text, /5 5 5/);
  } finally { await srv.close(); }
});

test('odd questions, Dec 28: Rambam is a question, shema is a zman, kids on chol hamoed are outings', () => {
  assert.notEqual(rules('who was the rambam').do, 'minyan');
  assert.notEqual(rules('tell me about the rambam').do, 'minyan');
  for (const s of ['whats the latest time for shema', 'last time to say shema tomorrow', 'sof zman krias shema']) assert.equal(rules(s).do, 'zmanim', s);
  assert.equal(rules('minyan at shema yisroel').do, 'minyan');
  assert.equal(rules('what can i do with the kids on chol hamoed').do, 'outings');
  assert.deepEqual(rules('where can we take the kids sunday in lakewood'), { do: 'outings', place: 'lakewood' });
  assert.notEqual(rules('what can i eat on chol hamoed').do, 'outings');
});

test('odd questions, Dec 28: more emergencies are caught; service people are places; tell me a dvar torah is a question', () => {
  const E = require('../src/emergency');
  for (const s of ['i smell gas in my house', 'she stopped breathing', 'theres a car accident', 'someone broke into my house', 'my child swallowed pills', 'my son is drowning', 'i cant find my child']) assert.ok(E.detect(s), s);
  for (const s of ['gas station near me', 'i need gas for my car']) assert.equal(E.detect(s), null, s);
  assert.deepEqual(rules('i need a tow truck'), { do: 'nearby', what: 'tow truck' });
  assert.equal(rules('i need a car service').do, 'car');
  assert.deepEqual(rules('how much is the dollar in israel'), { do: 'rate', cur: 'ILS' });
  for (const s of ['what bracha do i make on a banana', 'tell me a dvar torah', 'read me tehillim']) assert.notEqual(rules(s).do, 'minyan', s);
  assert.equal(rules('how late is mincha at lutsk').do, 'minyan');
});

test('odd questions, Dec 28: "shacharis tomorrow" gives tomorrow\'s list; "the latest maariv" reads the last one first', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const t = await say(srv, 'earliest shacharis in monsey tomorrow');
    assert.match(t.text, /list a Shacharis tomorrow, nearest to Monsey, NY first/);
    assert.doesNotMatch(t.text, /starting now|in \d+ minutes/);
    const l = await say(srv, 'what is the latest maariv in lakewood');
    assert.match(l.text, /Maariv still coming up today, latest first/);
    const n = await say(srv, 'next mincha in lakewood');
    assert.match(n.text, /nearest to Lakewood, NJ first/);
  } finally { await srv.close(); }
});

test('owner Dec 28 (3D): the owner\'s own directory reads up to 3 matches with the town and source, never a "check" number, never dials (made-up entries)', { timeout: 60000 }, async () => {
  const dir = require('../src/directory');
  const parts = dir.build([
    ...dir.entriesOf([{ name: 'Dovid Testman', category: 'Accountants', address: '12 Forest Ave, Lakewood, NJ 08701', phone: '732-555-0177', area: 'Lakewood', source: 'Made-up Directory 2026' },
      { name: 'Dovid Testman', category: 'Insurance', address: '5 Main St, Monsey, NY 10952', phone: '845-555-0123', area: 'Monsey', source: 'Made-up Directory 2026' },
      { name: 'Shoe Testers', category: 'Shoes', address: '', phone: '718-555-0188', area: 'Brooklyn', source: 'Made-up Directory 2026' }]),
    ...dir.entriesOf({ title: 'Made-up community pages', pages: [{ title: 'Hotlines', lines: ['Avi Checkline 718-555-0166 (check)'] }] }),
  ]);
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    for (const [k, v] of Object.entries(parts)) await srv.store.set(k, v);
    const a = await say(srv, "what is dovid testman's number in lakewood");
    assert.match(a.text, /Dovid Testman, Lakewood\. From Made-up Directory 2026\. The number is 7 3 2, 5 5 5, 0 1 7 7\. Again, 7 3 2, 5 5 5, 0 1 7 7\./);
    assert.doesNotMatch(a.text, /0 1 2 3/);
    const b = await say(srv, "what is dovid testman's phone number");
    assert.match(b.text, /2 matches/);
    const c = await say(srv, 'what is the number for shoe testers');
    assert.match(c.text, /Shoe Testers, Brooklyn/);
    const d = await say(srv, "what is avi checkline's number");
    assert.doesNotMatch(d.text, /5 5 5/);
    assert.equal(srv.calls.filter((x) => /Calls\.json/.test(x.url || '')).length, 0);
  } finally { await srv.close(); }
});
