'use strict';
// Tester T22/T27/T28: no call nobody asked for. Every outgoing call says
// who it is and waits for key 1, and a sentence naming someone else, or
// saying "don't", never picks a screen's call key. Made-up places only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { keyFromWords } = require('../src/menumap');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_NO_SHUL_LIST: '1' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z') };
async function signIn(srv) {
  const c = new Call(srv); c.classic = false; c.autoDial = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return c;
}

test('T22/T27: on shul results, sentences that name someone else, or say don\'t, never connect', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const bad = ['call verizon', 'dont call verizon', 'CALL MY WIFE', 'call 1 800 chatgpt', 'call 1 900 hot line', 'call an AI', 'call santa claus', 'phone call', 'what time is neitz and call 732 555 1234', 'actually call the post office', 'now call CVS', 'call an astrologer haha', "don't call them"];
    for (const words of bad) {
      for (const first of [['6', '1'], ['6', '3']]) {
        const c = await signIn(srv);
        for (const k of first) await c.press(k);
        const r = await c.sayWords(words, 0.9);
        assert.doesNotMatch(r.xml, /<Dial/, `"${words}" must not dial`);
        assert.doesNotMatch(r.text, /Connecting you to Bais Medrash Test/, words);
      }
    }
  } finally { await srv.close(); }
});

test('T22: every call says who it is and waits for key 1; star goes back; speech can\'t confirm', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let c = await signIn(srv);
    await c.press('6'); await c.press('1');
    let r = await c.sayWords('call them', 0.9);
    assert.equal(r.text, 'To call Bais Medrash Test, press 1. To go back, press star.');
    assert.equal(r.gather.input, 'dtmf', 'keys only: no sentence can start the call');
    assert.doesNotMatch(r.xml, /<Dial/);
    r = await c.press('*');
    assert.doesNotMatch(r.xml, /<Dial/);
    assert.match(r.text, /Bais Medrash Test/);
    c = await signIn(srv);
    await c.press('6'); await c.press('1');
    r = await c.press('6');
    if (/To call/.test(r.text)) {
      r = await c.press('1');
      assert.match(r.xml, /<Dial/);
      assert.match(r.text, /Connecting you to Bais Medrash Test/);
    }
  } finally { await srv.close(); }
});

test('keyFromWords: call words pick a call key only when they name that place', () => {
  const p = 'Bais Medrash Test, 1.2 miles away. To call them, press 6. For the next one, press 5.';
  assert.equal(keyFromWords(p, 'call them'), '6');
  assert.equal(keyFromWords(p, 'call verizon'), '');
  assert.equal(keyFromWords(p, 'dont call them'), '');
  assert.equal(keyFromWords(p, 'the next one'), '5');
  const z = 'To call the MyZmanim zmanim line, press 7. For tomorrow, press 2.';
  assert.equal(keyFromWords(z, 'call the post office'), '');
  assert.equal(keyFromWords(z, 'call my doctors office'), '');
  assert.equal(keyFromWords(z, 'call the zmanim line'), '7');
});
