// Tester's combined message, Dec 27: merged fixes, one scorer, every item in
// every copy, v3 hint packs, parks by state, town-centered search.
const test = require('node:test');
const assert = require('node:assert/strict');

test('dec27: two requests are split the same way for the scorer and the phone', () => {
  const { mixParts, MIX_KINDS } = require('../src/ivr');
  assert.equal(typeof mixParts, 'function');
  assert.ok(MIX_KINDS === undefined || MIX_KINDS instanceof Set);
  assert.equal(mixParts('weather'), null);
});

test('dec27: every copy gets every shopping item, brand and newspaper store', () => {
  const c = require('../src/localdata').counts();
  assert.ok(c.shopItems >= 29000, `shopping items ${c.shopItems}`);
  assert.ok(c.brands >= 7900, `brands ${c.brands}`);
  assert.ok(c.stores >= 9000, `stores ${c.stores}`);
  assert.ok(require('../src/trips-data').length >= 400, 'trip guide places');
  assert.ok(c.shuls >= 3900, `shuls ${c.shuls}`);
});

test('dec27: the v3 hint packs are read, none empty', () => {
  const h = require('../src/speech-hints');
  for (const k of ['master', 'zmanim', 'shabbos', 'kosher', 'davening']) assert.ok(Array.isArray(h[k]) && h[k].length > 10, `pack ${k}`);
});

test('dec27: a town after "open" is kept, and chassidus names go to the minyan finder', () => {
  const i = require('../src/intent');
  assert.deepEqual(i.rules('is there a pharmacy open in Airmont'), { do: 'nearby', what: 'pharmacy in airmont', hours: 1 });
  assert.equal(i.rules('shacharis at Slonim').do, 'minyan');
  assert.equal(i.rules('mincha in Klausenburg').shul, 'klausenburg');
});

test('dec27: big places and more states ask which area first', () => {
  const o = require('../src/outings');
  for (const s of ['the Catskills', 'upstate', 'Texas', 'the Poconos', 'Ocean County']) assert.ok(o.regionOf(s), s);
  assert.equal(o.regionOf('Brooklyn'), null);
});

test('dec27: "pharmacy in Airmont" searches around Airmont, not home', async () => {
  const { createMaps } = require('../src/maps');
  const seen = [];
  const provider = {
    geocode: async (q) => (/airmont/i.test(q) ? [{ lat: 41.1, lng: -74.1 }] : []),
    search: async (q, o) => { seen.push({ q, lat: o.lat }); return ['p1']; },
    details: async () => ({ id: 'p1', name: 'Airmont Pharmacy', kind: 'Pharmacy', address: '1 Main St, Airmont, NY', short: '1 Main St', lat: 41.1, lng: -74.1, phone: '(845) 555-0100', week: [], closed: false }),
  };
  const m = createMaps({ provider });
  let said = '';
  const ctx = { cfg: { homeLat: 40.08, homeLng: -74.2 }, menu: (st, t) => { said = t; return t; }, goOn: (st, t) => { said = t; return t; }, say: (t) => { said = t; return t; }, log: () => {}, store: null };
  await m.nearbySaid({}, ctx, 'pharmacy in airmont').catch(() => {});
  assert.ok(seen.length, 'searched');
  assert.ok(seen.every((x) => x.q === 'pharmacy' || !/airmont/i.test(x.q)), JSON.stringify(seen));
  assert.ok(seen.some((x) => Math.abs(x.lat - 41.1) < 0.01), 'centered on Airmont');
  assert.match(said, /near Airmont/i);
});

test('owner, Dec 27: "is Evergreen still / already open" asks the hours of Evergreen', () => {
  const { rules } = require('../src/intent');
  for (const s of ['is evergreen still open', 'is evergreen already open', 'is evergreen yet open']) {
    const r = rules(s);
    assert.equal(r.do, 'nearby', s);
    assert.equal(r.hours, 1, s);
    assert.doesNotMatch(r.what, /still|already|yet/, s);
  }
});

test('10e: a shul list\'s davening times come with the list\'s date, the newest only, no GoDaven notes', () => {
  const L = require('../src/localdata');
  // 3f (Dec 28): list times only for a shul at the same place, so the place is given (Monsey).
  const a = L.listTimes('Bais Hamedrish Netzach Yisrael Forshay Shul', 41.1101, -74.0685);
  assert.ok(a && /Mincha/.test(a.times), 'times');
  assert.match(a.date, /^[A-Z][a-z]+ \d{1,2}, 20\d\d$/);
  const k = L.listTimes('Congregation Young Israel of Kew Gardens Hills', 40.7282, -73.8203);
  if (k) assert.doesNotMatch(k.times, /godaven/i);
  assert.equal(L.listTimes('No Such Shul Anywhere Zzz'), null);
});
