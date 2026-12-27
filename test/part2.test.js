'use strict';
// Part 2 of the menu clean-up: the next zman first, short greeting for
// regular callers, Hebrew month names, and zmanim that do not depend on the
// server's time zone. All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { startServer, Call, PIN } = require('./sim');
const Z = require('../src/zmanim');

const HOME = { DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
// Thursday, December 17, 2026, 2 P M in Lakewood.
const AFTERNOON = Date.parse('2026-12-17T19:00:00Z');
async function withServer(fn, env = HOME, opts = { now: () => AFTERNOON }) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  const r = await c.press(PIN);
  c.greeting = r.text;
  return c;
}

test('zmanim: the time now and the next zmanim first; 1 reads all of today\'s', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('6');
  let r = await c.press('5');
  assert.match(r.text, /^Zmanim for Lakewood, .*It is 2 P M\. Next is plag hamincha at \d:\d\d P M, then shkia at 4:\d\d P M\./);
  assert.doesNotMatch(r.text, /alos|neitz|chatzos/i, 'zmanim already past are not read first');
  assert.match(r.text, /For all of today's zmanim, press 1\. To hear it again, press 5\./);
  r = await c.press('1');
  assert.match(r.text, /^All of today's zmanim for Lakewood/);
  assert.match(r.text, /alos/i);
  r = await c.press('5');
  assert.match(r.text, /^All of today's zmanim for Lakewood/, '5 repeats what was just read');
}));

test('one zman by voice, then 1 for all of today\'s zmanim', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.sayWords('when is shkia');
  assert.match(r.text, /^Shkia, sunset, today in Lakewood is at 4:\d\d P M\. For all of today's zmanim, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^All of today's zmanim for Lakewood\. Dawn, alos, /);
}));

test('sayNext: after the last zman, tomorrow\'s first one', () => {
  const lat = 40.0821; const lng = -74.2097;
  const late = Date.parse('2026-12-18T03:30:00Z'); // 10:30 P M in Lakewood
  const info = Z.dayInfo(lat, lng, late);
  const tomorrow = Z.dayInfo(lat, lng, late, 1);
  assert.match(Z.sayNext(info, late, tomorrow), /^It is 10:30 P M\. Today's zmanim are over\. Tomorrow, alos is at \d:\d\d A M/);
  const noon = Date.parse('2026-12-17T15:00:00Z'); // 10 A M
  const t = Z.sayNext(Z.dayInfo(lat, lng, noon), noon);
  assert.match(t, /^It is 10 A M\. Next is /);
});

test('Hebrew months are said the way people say them: Iyar, Shvat, Tammuz, Adar Aleph and Beis', () => {
  assert.equal(Z.sayMonths('14 Iyyar 5787'), '14 Iyar 5787');
  assert.equal(Z.sayMonths("10 Sh'vat 5787"), '10 Shvat 5787');
  assert.equal(Z.sayMonths('17 Tamuz 5787'), '17 Tammuz 5787');
  assert.equal(Z.sayMonths('14 Adar II 5787'), '14 Adar Beis 5787');
  assert.equal(Z.sayMonths('14 Adar I 5787'), '14 Adar Aleph 5787');
  assert.equal(Z.sayMonths('1 Nisan 5787'), '1 Nisan 5787');
});

test('zmanim are the same whatever time zone the server runs in', () => {
  const code = `
    const Z = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'zmanim'))});
    const out = [];
    for (const [d, lat, lng] of [['2031-11-02T12:00:00Z', 51.5074, -0.1278], ['2030-11-03T12:00:00Z', 51.2194, 4.4025], ['2026-12-17T19:00:00Z', 40.0821, -74.2097]]) {
      const i = Z.dayInfo(lat, lng, Date.parse(d));
      out.push(Z.sayClock(i.t.neitz, i.tz) + ' ' + Z.sayClock(i.t.shkia, i.tz));
    }
    process.stdout.write(out.join('|'));`;
  const run = (tz) => execFileSync(process.execPath, ['-e', code], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
  const ny = run('America/New_York');
  assert.equal(run('UTC'), ny);
  assert.equal(run('Asia/Jerusalem'), ny);
  const [london, antwerp] = ny.split('|');
  assert.match(london, /^6:55 A M /, 'London, the day the clocks went back in America');
  assert.match(antwerp, /^7:38 A M /);
});

test('after 5 calls the greeting is short; the full list is still on 0', () => withServer(async (srv) => {
  for (let i = 0; i < 5; i++) {
    const c = await login(srv);
    assert.match(c.greeting, /, and welcome to Dialjet\. (Our new name is Dialjet\. Nothing else changed\. )?(You have (more than )?\d+ new emails?\. )?How may I help\? Say what you need, or press a key\.$/);
  }
  const c = await login(srv);
  // Short: no example, just the keys in a few words.
  assert.match(c.greeting, /^Good afternoon\. (Our new name is Dialjet\. Nothing else changed\. )?(You have (more than )?\d+ new emails?\. )?How may I help\? Say what you need, or press a key\.$/);
  assert.doesNotMatch(c.greeting, /Mincha near home/);
  assert.match(c.last.xml, /input="dtmf speech"/, 'still listens for a spoken request');
  const r = await c.press('0');
  assert.match(r.text, /Email, 1\./);
}));
