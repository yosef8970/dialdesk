'use strict';
// Google Maps, the weather service and every other outside request hang:
// no phone request may take more than 9 seconds (Twilio stops a Function
// after 10, and the caller would hear "an application error has occurred").
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { timed, within, wasSlow } = require('../src/net');

const HOME = { DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_NO_SHUL_LIST: '1', DIALDESK_MAIL_URL: '', GMAIL_CLIENT_ID: '' };
// Every outside request never answers (and ignores being cancelled).
const hang = () => () => new Promise(() => {});

test('net: one outside request stops at its limit, and a phone request is marked slow', async () => {
  const f = timed(() => new Promise(() => {}), 200);
  const t = Date.now();
  await within(Date.now() + 5000, async () => {
    await assert.rejects(f('https://places.googleapis.com/v1/places:searchText'), (e) => e.kind === 'slow');
    assert.ok(wasSlow());
  });
  assert.ok(Date.now() - t < 1000);
  // Past the phone request's deadline, nothing new starts.
  const g = timed(() => new Promise(() => {}), Infinity);
  const t2 = Date.now();
  await within(Date.now() + 300, async () => { await assert.rejects(g('https://api.weather.gov/points/1,2'), (e) => e.kind === 'slow'); });
  assert.ok(Date.now() - t2 < 1000);
});

test('every outside request hangs: no phone request takes more than 9 seconds', { timeout: 240000 }, async () => {
  const srv = await startServer(HOME, { wrapFetch: hang, now: () => Date.parse('2026-12-17T19:00:00Z') });
  const calls = [];
  async function login() {
    const c = new Call(srv);
    c.classic = false;
    calls.push(c);
    await c.dial();
    await c.press(PIN);
    return c;
  }
  try {
    let c = await login();
    let r = await c.sayWords('Lutzk shul');
    assert.doesNotMatch(r.text, /application error/i);
    c = await login();
    r = await c.sayWords('minyan in Monsey');
    assert.match(r.text, /The search is (?:slow right now|taking longer than usual)\. Please try again in a minute\./);
    assert.doesNotMatch(r.text, /Congregation|1 of 1|I found/, 'a slow search for Monsey does not fall back to home');
    c = await login();
    r = await c.sayWords('what is the weather');
    assert.match(r.text, /The weather service is slow right now\. Please try again in a minute\./);
    c = await login();
    await c.press('5');
    r = await c.press('1');
    c = await login();
    r = await c.press('6');
    r = await c.press('7');
    r = await c.sayWords('Bobov in Boro Park');
  } finally { await srv.close(); }
  if (process.env.SHOW) for (const c of calls) for (const h of c.history.slice(2)) console.log(String(h.text).slice(0, 160)), console.log(c.times.slice(2).map((t) => t.ms).join(' '));
  const over = calls.flatMap((c) => c.times).filter((t) => t.ms > 9000);
  assert.deepEqual(over, [], 'every phone request answers within 9 seconds');
});
