'use strict';
// Three phone fixes found by the My phone assistant test (Dec 30).
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');

test('questions only near a topic go to the assistant', () => {
  for (const q of ['how long does shacharis take', 'um how long is davening on shabbos', 'how do i explain sunset to a child']) assert.equal(rules(q).do, 'ask', q);
  assert.equal(rules('next mincha').do, 'minyan');
  assert.equal(rules('what time is shkia').do, 'zmanim');
  assert.equal(rules('how long does it take to drive to monsey').do, 'directions');
});

test('on the phone: a shopping list with "and", trips from the shared list, and no dialing', { timeout: 90000 }, async () => {
  const { startServer, Call, PIN } = require('./sim');
  const srv = await startServer({ DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' }, { now: () => Date.parse('2026-12-10T17:30:00Z') });
  try {
    const say = async (q) => { const c = new Call(srv); c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN); return (await c.sayWords(q)).text; };
    const a = await say('add flour and candles to my shopping list');
    assert.match(a, /flour and candles to your list/i);
    assert.doesNotMatch(a, /two things|candle lighting/i);
    const b = await say('a museum for kids in brooklyn');
    assert.match(b, /trips fit/);
    assert.match(b, /Number 1: /);
    assert.match(b, /call before you go/i);
    assert.equal(srv.calls.filter((x) => /Calls\.json/.test(x.url || '')).length, 0);
  } finally { await srv.close(); }
});

test('owner decision (Dec 30): gambling help lines and casino nights stay blocked', () => {
  const decency = require('../src/decency');
  const blocklist = require('../src/blocklist');
  for (const q of ['gambling addiction help line', 'casino night fundraiser']) {
    assert.equal(decency.badName(q), true, q);
    assert.equal(blocklist.blockedName(q), true, q);
  }
});
