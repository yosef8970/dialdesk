'use strict';
// Part F of the owner's plan: every minyan time says where it came from and
// when it was checked; same-name shuls in different places stay separate; no
// number is dialed without the page it came from; with no minyan time, the
// calculated window is given as an estimate. Fakes only, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createMinyanPhone, merge, samePlace, ZMANIM_LINE } = require('../src/minyan');
const W = require('../src/minyanweb');
const DB = require('../src/shuldb');

const LKW = { lat: 40.0821, lng: -74.2097 };
const NOW = Date.parse('2026-12-17T19:00:00Z'); // Thursday 2:00 PM in Lakewood

function rig({ nearby, pages = {}, web = null }) {
  const mem = new Map();
  const store = { get: async (k) => (mem.has(k) ? JSON.parse(JSON.stringify(mem.get(k))) : null), set: async (k, v) => { mem.set(k, JSON.parse(JSON.stringify(v))); } };
  const maps = { findPlace: async () => null, nearby: async () => nearby, shulsNamed: async () => [], drive: async () => null };
  const scanPages = (urls, o) => W.scanPages(urls, { ...o, fetchImpl: async (u) => (pages[u] ? { ok: true, headers: { get: () => 'text/html' }, text: async () => pages[u] } : { ok: false }) });
  const ph = createMinyanPhone({ store, directions: maps, searchArea: web ? async () => web : null, scanPages, noShulList: true, now: () => NOW });
  let last = null;
  const calls = []; const logs = [];
  const ctx = { cfg: { homeLat: LKW.lat, homeLng: LKW.lng, homeName: 'Lakewood' }, log: (a, b) => logs.push(b),
    menu: (s, t) => (last = { s, t }), goOn: (s, t) => (last = { s, t, go: true }), back: () => (last = { s: { s: 'main' }, t: 'MAIN' }),
    connect: (s, n, name) => { calls.push(n); return (last = { s, t: `CONNECT ${name}` }); } };
  const run = async (k, speech = '') => {
    await ph.key(last.s, k, speech, ctx);
    while (last.go) await ph.render(last.s, {}, ctx);
    return last;
  };
  const begin = async () => { await ph.start({ c: 'CAsrc', s: 'main' }, ctx); return last; };
  return { run, begin, calls, logs };
}

const SITE = '<html><body><p>Mincha: 3:45 pm weekdays</p><p>Maariv 8:00 PM</p></body></html>';

test('a minyan time is said plainly, without where it came from (owner, Jan 1); the source is kept for the email', async () => {
  const r = rig({ nearby: [{ id: 'PL_a', name: 'Congregation Anshei Test', short: '1 Test St, Lakewood', phone: '(732) 555-0150', website: 'https://ansheitest.example/', kind: 'Synagogue', lat: LKW.lat + 0.004, lng: LKW.lng }],
    pages: { 'https://ansheitest.example/': SITE } });
  await r.begin();
  const res = await r.run('3'); // Mincha
  assert.match(res.t, /Mincha at 3:45 P M, in \d+ minutes\./); assert.match(res.t, /call to confirm the time/); assert.doesNotMatch(res.t, /website|Google|list dated|the web/i);
  const all = await r.run('6');
  assert.match(all.t, /^Anshei Test\. Mincha: 3:45 P M\..*please call to confirm\./);
});

test('a minyan known only from a web page: said without naming the site (owner, Jan 1)', async () => {
  const r = rig({ nearby: [], web: { places: [], pages: ['https://minyandir.example/lakewood'], times: [] },
    pages: { 'https://minyandir.example/lakewood': '<p>Mincha at the office park: 3:30 pm daily</p>' } });
  await r.begin();
  const res = await r.run('3');
  assert.match(res.t, /Another minyan in the area\. Mincha at 3:30 P M, in \d+ minutes\./);
});

test('F3: same-name shuls in different places stay separate; the same shul twice is merged', () => {
  const a = { name: 'Young Israel', lat: 40.08, lng: -74.21, src: 'Google Maps', id: 'PL_1' };
  const b = { name: 'Young Israel', lat: 40.63, lng: -73.96, src: 'Google Maps', id: 'PL_2' };
  const c = { name: 'Young Israel', lat: 40.0801, lng: -74.2101, src: 'OpenStreetMap' };
  const d = { name: 'Young Israel', address: '5 Elm St, Passaic', src: 'the web' };
  const e = { name: 'Young Israel', address: '9 Oak St, Teaneck', src: 'the web' };
  const out = merge([[a, b], [c], [d, e]]);
  // a and c are one shul (same name, same spot); b, d and e are other shuls.
  assert.equal(out.filter((x) => x.name === 'Young Israel').length, 4);
  assert.ok(out.some((x) => x.id === 'PL_1' && x.src.includes('OpenStreetMap')));
  // Google place id decides when both have one.
  assert.equal(samePlace({ id: 'PL_9', name: 'Kehilas X' }, { id: 'PL_9', name: 'Kehillas Ex' }), true);
  assert.equal(samePlace({ id: 'PL_9', name: 'Kehilas X', lat: 1, lng: 1 }, { id: 'PL_8', name: 'Kehilas X', lat: 2, lng: 2 }), false);
});

test('F3: the learned-shul list keeps two shuls of the same name in one area', async () => {
  const mem = new Map();
  const store = { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, v); } };
  await DB.learn(store, { name: 'Bais Medrash', id: 'PL_x', lat: 40.08, lng: -74.21, address: '1 A St' });
  await DB.learn(store, { name: 'Bais Medrash', id: 'PL_y', lat: 40.09, lng: -74.22, address: '2 B St' });
  await DB.learn(store, { name: 'Bais Medrash', id: 'PL_x', lat: 40.08, lng: -74.21, address: '1 A St' });
  const got = await DB.learned(store, 40.085, -74.215);
  assert.deepEqual(got.map((x) => x.id).sort(), ['PL_x', 'PL_y']);
});

test('F4: a number with no stored source page is never dialed', async () => {
  // A place from the web search whose number has no page it came from.
  const r = rig({ nearby: [], web: { places: [{ name: 'Some Minyan Group', phone: '7325550188', kind: 'group', src: 'the web' }], pages: [], times: [] } });
  await r.begin();
  await r.run('6');
  const one = await r.run('1');
  assert.match(one.t, /Some Minyan Group/);
  const call = await r.run('4');
  assert.match(call.t, /I could not confirm that number, so I will not call it/);
  assert.deepEqual(r.calls, []);
});

test('F4: a number with its source page can be dialed', async () => {
  const r = rig({ nearby: [], web: { places: [{ name: 'Some Minyan Group', phone: '7325550188', phoneSrc: 'https://group.example/', kind: 'group', src: 'the web' }], pages: [], times: [] } });
  await r.begin();
  await r.run('6');
  await r.run('1');
  assert.match((await r.run('4')).t, /CONNECT Some Minyan Group/);
  assert.deepEqual(r.calls, ['7325550188']);
});

test('F4: OpenStreetMap and learned shuls keep the page their number came from', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ elements: [
    { type: 'node', id: 123, lat: 40.08, lon: -74.21, tags: { amenity: 'place_of_worship', religion: 'jewish', name: 'Kehilas Test', phone: '+1 732 555 0190' } },
  ] }) });
  const got = await DB.osmShuls(40.08, -74.21, 15000, { fetchImpl, hedgeMs: 5000 }).catch(() => null);
  assert.ok(got && got.length, 'OpenStreetMap fake read');
  {
    assert.equal(got[0].phoneSrc, 'https://www.openstreetmap.org/node/123');
  }
  const mem = new Map();
  const store = { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, v); } };
  // A learned shul with a number and no source: the number is not offered.
  await DB.learn(store, { name: 'No Source Shul', lat: 40.08, lng: -74.21, phone: '7325550191' });
  await DB.learn(store, { name: 'Sourced Shul', lat: 40.081, lng: -74.21, phone: '7325550192', phoneSrc: 'https://sourced.example/' });
  const l = await DB.learned(store, 40.08, -74.21);
  assert.equal(l.find((x) => x.name === 'No Source Shul').phone, '');
  assert.equal(l.find((x) => x.name === 'Sourced Shul').phoneSrc, 'https://sourced.example/');
});

test('F4: the unverified hotline and SMS numbers are nowhere in the code or data', () => {
  const root = path.join(__dirname, '..');
  const banned = [/888\D?516\D?3399/, /732\D?901\D?9099/, /shulgo/i, /connect2kehilla/i];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    if (['node_modules', '.git', 'test'].includes(e.name)) return [];
    const p = path.join(d, e.name);
    return e.isDirectory() ? walk(p) : /\.(js|json|html|md|txt|csv)$/.test(e.name) ? [p] : [];
  });
  for (const f of walk(root)) {
    const s = fs.readFileSync(f, 'utf8');
    for (const re of banned) assert.doesNotMatch(s, re, `${path.relative(root, f)} has ${re}`);
  }
  // The one hotline the minyan menu dials is from the organization's own site.
  assert.match(ZMANIM_LINE.source, /^https:\/\/www\.myzmanim\.com\//);
});

test('F7: no minyan time found: the calculated window, said as an estimate', async () => {
  const r = rig({ nearby: [{ id: 'PL_b', name: 'Bais Medrash Quiet', short: '2 Test St, Lakewood', phone: '(732) 555-0151', website: '', kind: 'Synagogue', lat: LKW.lat + 0.004, lng: LKW.lng }] });
  await r.begin();
  const res = await r.run('3'); // Mincha
  assert.match(res.t, /No minyan time found for a Mincha still coming up today\. Mincha can be davened from 12:\d\d P M until shkia at 4:\d\d P M\./);
});

test('F8: the code is GPL-3.0-or-later and the name is not licensed', () => {
  const root = path.join(__dirname, '..');
  assert.equal(require('../package.json').license, 'GPL-3.0-or-later');
  const lic = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
  assert.match(lic, /GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
  assert.match(lic, /END OF TERMS AND CONDITIONS/);
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /## License[\s\S]*GPL-3\.0-or-later[\s\S]*name and logo are not licensed/);
});
