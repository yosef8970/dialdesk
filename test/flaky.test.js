'use strict';
// Owner 10a: a flaky outside service never ends a call. With services
// answering junk or errors at random, every key on every main-menu branch
// and some spoken requests still get an answer, and the call never hangs up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

const ENV = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };

test('flaky services: no call ever ends because a service answered junk', { timeout: 590000 }, async () => {
  const srv = await startServer(ENV, { now: () => Date.parse('2026-12-17T19:00:00Z') });
  srv.calls.flaky = 0.5;
  const ended = [];
  try {
    const paths = [];
    for (const a of '1234567') for (const b of '12345') paths.push([a, b]);
    for (const w of ['read my email', 'what is the weather', 'where is my package', 'mincha near home', 'my list']) paths.push([`say:${w}`]);
    for (const p of paths) {
      const c = new Call(srv); c.classic = false; c.autoStepUp = false;
      await c.dial(); await c.press(PIN);
      let r;
      for (const k of p) {
        r = k.startsWith('say:') ? await c.sayWords(k.slice(4), 0.8) : await c.press(k);
        if (r.hangup) { ended.push(`${p.join(' ')}: ${String(r.text).slice(-80)}`); break; }
      }
      assert.doesNotMatch(String(r && r.text), /not available right now\. Goodbye/);
    }
  } finally { await srv.close(); }
  assert.deepEqual(ended, []);
});

test('the email script answering junk: "I can\'t reach your email", still on the Email menu', { timeout: 120000 }, async () => {
  const srv = await startServer(ENV);
  srv.calls.flaky = 1;
  try {
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial(); await c.press(PIN);
    srv.calls.flaky = 1;
    const r = await c.press('1');
    assert.equal(r.hangup, false);
    assert.match(r.text, /I can't reach your email right now\. Please try again in a minute\. To write an email, press 2\./);
  } finally { await srv.close(); }
});
