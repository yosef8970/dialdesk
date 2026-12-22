'use strict';
// "The minyan menu still only shows 19 shuls" (December 22): the full list
// (OpenStreetMap and Google's long list) was thrown away whole when it was
// slow. Now each source keeps what it had, and a second OpenStreetMap
// server answers when the first one says no.
const test = require('node:test');
const assert = require('node:assert');
const DB = require('../src/shuldb');
const { createGoogleMaps } = require('../src/providers/google-maps');

const elems = (n, la = 40.08, lo = -74.21) => Array.from({ length: n }, (_, i) => ({ type: 'node', id: i, lat: la + i / 10000, lon: lo, tags: { name: `Congregation Number ${i}`, amenity: 'place_of_worship', religion: 'jewish' } }));

test('OpenStreetMap: the main server says 429, the second one answers', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(new URL(url).host);
    if (/overpass-api\.de/.test(url)) return { ok: false, status: 429, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ elements: elems(120) }) };
  };
  const r = await DB.osmShuls(40.08, -74.21, 15000, { fetchImpl, timeoutMs: 3000 });
  assert.equal(r.length, 120);
  assert.deepEqual(asked, ['overpass-api.de', 'overpass.kumi.systems']);
});

test('OpenStreetMap: a slow main server, the second one is asked too; both down says why', async () => {
  const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }))));
  let fetchImpl = async (url, init) => (/overpass-api/.test(url) ? hang(url, init) : { ok: true, status: 200, json: async () => ({ elements: elems(3) }) });
  assert.equal((await DB.osmShuls(40, -74, 15000, { fetchImpl, timeoutMs: 2000, hedgeMs: 100 })).length, 3);
  fetchImpl = async (url, init) => (/overpass-api/.test(url) ? { ok: false, status: 504, json: async () => ({}) } : hang(url, init));
  const none = await DB.osmShuls(40, -74, 15000, { fetchImpl, timeoutMs: 300, hedgeMs: 100 });
  assert.equal(none.length, 0);
  assert.equal(none.why, 'http 504, timeout');
});

test('Google long list: pages read before the time limit are kept', async () => {
  let n = 0;
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const page = body.pageToken ? Number(body.pageToken) : 0;
    // The third page of each search never comes back in time.
    if (page === 2) await new Promise((r) => setTimeout(r, 2000));
    const places = Array.from({ length: 20 }, () => { n++; return { id: `place_${String(n).padStart(8, '0')}`, displayName: { text: `Shul ${n}` }, formattedAddress: 'Lakewood, NJ', location: { latitude: 40.08, longitude: -74.21 } }; });
    return { ok: true, status: 200, json: async () => ({ places, nextPageToken: String(page + 1) }) };
  };
  const g = createGoogleMaps({ apiKey: 'k', fetchImpl });
  const into = [];
  await Promise.race([g.searchLite('synagogue', { lat: 40.08, lng: -74.21, pages: 3, into }), new Promise((r) => setTimeout(r, 300))]);
  assert.equal(into.length, 40, 'two pages kept although the third is late');
});
