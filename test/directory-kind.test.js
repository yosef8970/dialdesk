'use strict';
// The owner's own directory by kind and town ("a plumber in Lakewood"), and
// personal listings found by name only. Made-up entries with 555 numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const dir = require('../src/directory');

function memStore() { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), set: async (k, v) => { m.set(k, JSON.stringify(v)); }, del: async (k) => { m.delete(k); } }; }
const DATA = [
  { name: 'Testman Plumbing', category: 'Businesses & Organizations', address: '1 Pine St, Lakewood, NJ 08701', phone: '732-555-0101', area: 'Lakewood', source: 'Made-up Directory 2026' },
  { name: 'Avi Plumbing and Heating', category: 'Businesses & Organizations', address: '2 Oak St, Monsey, NY 10952', phone: '845-555-0102', area: 'Monsey', source: 'Made-up Directory 2026' },
  { name: 'Greenfield Pharmacy', category: 'Businesses', address: '3 Elm St, Lakewood, NJ 08701', phone: '732-555-0103', area: 'Lakewood', source: 'Made-up Directory 2026' },
  { name: 'Rabbi Plumbman', type: 'rav', category: 'Rebbes and Rabbonim', address: '4 Ash St, Lakewood, NJ 08701', phone: '732-555-0104', area: 'Lakewood', source: 'Made-up Directory 2026' },
  { name: 'Chairs Gemach Plumbing', category: 'Gemachim', address: '5 Fir St, Lakewood, NJ 08701', phone: '732-555-0105', area: 'Lakewood', source: 'Made-up Directory 2026' },
];
const FAMILY = [{ name: 'Moshe Klein Plumbing', category: 'Family', address: '6 Birch St, Lakewood, NJ 08701', phone: '732-555-0106', area: 'Lakewood', source: 'My own list' }];

async function loaded() {
  const es = [...dir.entriesOf(DATA, 'made-up'), ...dir.entriesOf(FAMILY, 'family').map((e) => ({ ...e, f: (e.f || 0) | dir.F.person }))];
  const st = memStore();
  for (const [k, v] of Object.entries(dir.build(es))) await st.set(k, v);
  return st;
}

test('kind said, not a name: "a plumber" is a kind, "Greenfield Pharmacy" is a name', () => {
  assert.equal(dir.kindSaid('a plumber'), 'plumber');
  assert.equal(dir.kindSaid('the pharmacies'), 'pharmacy');
  assert.equal(dir.kindSaid('Greenfield Pharmacy'), '');
  assert.equal(dir.kindSaid('Moshe Klein'), '');
  assert.equal(dir.kindSaid('a gemach'), '');
});

test('a plumber in Lakewood: only Lakewood, never a rav, a gemach or a personal listing', async () => {
  const st = await loaded();
  const r = await dir.findKind(st, 'a plumber', 'lakewood');
  assert.deepEqual(r.hits.map((h) => h.name), ['Testman Plumbing']);
  const all = await dir.findKind(st, 'plumbers', '');
  assert.deepEqual(all.hits.map((h) => h.name).sort(), ['Avi Plumbing and Heating', 'Testman Plumbing']);
  const said = dir.speakKind(r, 'lakewood');
  assert.match(said, /Your own directory has 1 plumbers in Lakewood\./);
  assert.match(said, /The number is 7 3 2, 5 5 5, 0 1 0 1\. Again/);
  assert.match(said, /Details can change/);
});

test('a personal listing is still found by its name', async () => {
  const st = await loaded();
  const hits = await dir.find(st, 'Moshe Klein', '');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].name, 'Moshe Klein Plumbing');
});

test('on the phone: "the number of a plumber in Lakewood" reads the directory, and never dials', { timeout: 60000 }, async () => {
  const { startServer, Call, PIN } = require('./sim');
  const srv = await startServer({ DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' }, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const es = [...dir.entriesOf(DATA, 'made-up'), ...dir.entriesOf(FAMILY, 'family').map((e) => ({ ...e, f: (e.f || 0) | dir.F.person }))];
    for (const [k, v] of Object.entries(dir.build(es))) await srv.store.set(k, v);
    for (const q of ['what is the number of a plumber in lakewood', 'find a plumber in lakewood']) {
      const c = new Call(srv); c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN);
      const r = await c.sayWords(q);
      assert.match(r.text, /Testman Plumbing/, q);
      assert.doesNotMatch(r.text, /Plumbman|Gemach|Moshe Klein/, q);
    }
    assert.equal(srv.calls.filter((x) => /Calls\.json/.test(x.url || '')).length, 0);
  } finally { await srv.close(); }
});
