'use strict';
// Owner, Dec 29: "the minyonim thing is terrible". A shul said by name is
// looked for in the Dialjet shul list near home too, so "Klausenburg" said
// in Lakewood is the Lakewood shul, not one Google finds in Brooklyn; and
// the ways the phone mishears "Klausenburg". Made-up sentences only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');
const { fixHeard } = require('../src/heard');
const { sayShul } = require('../src/minyan');
const { startServer, Call, PIN } = require('./sim');

test('dec29: "Klausenburg" as the phone hears it is the shul', () => {
  for (const t of ['what time is mincha in pleasantburg', 'next minyan in poisonburg', 'minyan in plausenburg', 'mincha in claisenburg']) {
    const r = rules(t);
    assert.equal(r.do, 'minyan', t);
    assert.equal(r.shul, 'klausenburg', t);
  }
  assert.equal(fixHeard('its the shortboard poisonburg', { shulContext: true }), 'its the shortboard klausenburg');
  assert.equal(rules('what time is minnik on rosenberg').do, 'minyan');
});

test('dec29: a chassidus after a dash stays in the name; a town goes', () => {
  assert.equal(sayShul('Sanz - Klausenberg'), 'Sanz Klausenburg');
  assert.equal(sayShul('Chabad Jewish Center - Toms River'), 'Chabad Jewish Center');
});

test('dec29: "Klausenburg" from a Lakewood home lists the Lakewood shuls by name', { timeout: 120000 }, async () => {
  const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-28T20:00:00Z') });
  try {
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial(); await c.press(PIN);
    const r = await c.sayWords('what is the next minyan in klausenburg', 0.95);
    assert.match(r.text, /closest to Lakewood first\. Sanz Klausenburg/);
    assert.doesNotMatch(r.text, /Which city|near you/);
    // Lakewood first, farther ones after (owner, Dec 30: list by distance).
    assert.ok(r.text.indexOf('Lakewood, about') < r.text.indexOf('Brooklyn'), 'closest first');
    const r2 = await c.press('2');
    assert.match(r2.text, /Lakewood/);
  } finally { await srv.close(); }
});
