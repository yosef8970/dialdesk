'use strict';
// "It a lot of times just says search expired before looking for a minyan"
// (owner, Jan 1): a Monsey search was bigger than one saved item may be.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/shop/store');
const { startServer, Call, PIN } = require('./sim');
const BAD = /expired|google|openstreetmap|shul lists?|website|the web|web search|list dated/i;

test('a big result is saved and read back; small ones are stored as before', async () => {
  const big = { places: Array.from({ length: 30 }, (_, i) => ({ name: `Shul ${i}`, address: `${i * 37} Main Street`, times: Array.from({ length: 40 }, (_, j) => ({ t: `${j % 12}:${i}`, p: 's', src: 'a list', at: 1700000000000 + i * j })) })) };
  const kept = new Map();
  const st = S.createSyncStore({ accountSid: 'ACx', authToken: 'x', fetchImpl: async (u, o) => {
    const key = decodeURIComponent(u.split('/Items/')[1] || ''), f = new URLSearchParams(o.body || '');
    if (o.method === 'GET') return kept.has(key) ? { status: 200, text: async () => JSON.stringify({ data: JSON.parse(kept.get(key)) }) } : { status: 404, text: async () => '' };
    if (f.get('Data').length > 16384) return { status: 413, text: async () => '' };
    kept.set(key || f.get('Key'), f.get('Data')); return { status: 200, text: async () => '{}' };
  } });
  assert.ok(JSON.stringify(big).length > 40000);
  await st.set('a', big); assert.deepEqual(await st.get('a'), big);
  await st.set('b', [1, 2]); assert.equal(kept.get('b'), '{"_v":[1,2]}'); assert.deepEqual(await st.get('b'), [1, 2]);
});
for (const mode of ['normal', 'loses', 'cannot save', 'down']) test(`minyan calls with storage that is: ${mode}`, async (t) => {
  const base = S.createMemoryStore(); let n = 0;
  const mn = (k) => /^mn/.test(String(k));
  const store = { ...base, get: async (k) => { if (mn(k) && mode === 'down') throw new Error('down'); if (mn(k) && mode === 'loses' && ++n % 3 === 0) return null; return base.get(k); },
    set: async (k, v, ttl) => { if (mn(k) && /save|down/.test(mode)) throw new Error('no'); return base.set(k, v, ttl); } };
  const srv = await startServer({ GOOGLE_MAPS_KEY: 'fake', DIALDESK_WEATHER_LAT: '41.1112', DIALDESK_WEATHER_LON: '-74.0685', DIALDESK_WEATHER_PLACE: 'Monsey', DIALDESK_SPEECH: 'on' }, { now: () => Date.parse('2026-12-17T12:00:00Z'), store });
  t.after(() => srv.close());
  for (const [ask, want] of [['i want a minyan shacharis', /places? lists? a Shacharis .* nearest to Monsey first/], ['mincha in lakewood', /nearest to Lakewood, New Jersey first/], ['maariv in boro park', /nearest to Boro Park, New York first/], ['minyan in flatbush', /nearest to Flatbush, New York first/]]) {
    const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN);
    let r = await c.sayWords(ask); assert.match(r.text, want, `${ask}: ${r.text.slice(0, 200)}`); assert.doesNotMatch(r.text, BAD);
    for (const k of ['5', '6', '2', '*']) { r = await c.press(k); assert.doesNotMatch(r.text, BAD, `${ask} ${k}`); }
  }
  const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN);
  const r = await c.sayWords('find every shul in passaic'); assert.match(r.text, /shuls and minyanim near Passaic, New Jersey, nearest first/); assert.doesNotMatch(r.text, BAD);
});
