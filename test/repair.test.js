'use strict';
// Repairs from a day of test calls (December 20-21): star after help, slow
// price checks, Mincha heard as "mana", shul names in the speech hints, and
// a website that retries instead of showing an error. All with fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules } = require('../src/intent');
const { sectionFix } = require('../src/heard');
const { createShopPhone } = require('../src/shop/phone');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_NO_SHUL_LIST: '1' };
async function withServer(fn) {
  const srv = await startServer(HOME, { now: () => Date.parse('2026-12-17T19:00:00Z') });
  try { await fn(srv); } finally { await srv.close(); }
}
async function walk(srv, keys) {
  const c = new Call(srv); c.classic = false;
  await c.dial(); await c.press(PIN);
  let r; for (const k of keys) r = await c.press(k);
  return { c, r };
}

test('star right after help (0) goes back to the same menu, not the one before', () => withServer(async (srv) => {
  for (const [keys, again] of [
    [['5', '1', '0', '*'], /^Weather for Lakewood\./],
    [['2', '3', '0', '*'], /^Call a car or taxi\./],
    [['6', '0', '*'], /^Minyan and zmanim, near home\./],
    [['3', '0', '*'], /^Shopping\./],
  ]) {
    const { c, r } = await walk(srv, keys);
    assert.match(r.text, again, keys.join());
    // A second star then goes back as usual.
    const r2 = await c.press('*');
    assert.doesNotMatch(r2.text, again, keys.join());
  }
  // After help, choosing something and pressing star still goes back one step.
  const { c } = await walk(srv, ['2', '3', '0', '1']);
  const r = await c.press('*');
  assert.match(r.text, /^Call a car or taxi\./);
}));

test('best price: a slow search says "One moment" and comes back with the total; never a time-out', async () => {
  let calls = 0;
  const shop = { plan: () => { calls++; return new Promise((ok) => setTimeout(() => ok({ count: 1, total: 1234, missing: [], groups: [{}], list: { items: [{}] } }), 120)); } };
  const phone = createShopPhone({ shop, assistant: null, waitMs: 40 });
  const ctx = { menu: (s, t) => ({ s, t }), speak: (s, t) => `<Say>${t}</Say>`, url: (s) => `next?${s.s}${s.bt}`, back: () => null };
  // My list (Shopping 2), then 4: order everything, which checks the best price.
  let out = await phone.key({ s: 'shml', c: 'CA1' }, '4', '', ctx);
  assert.match(String(out), /One moment, I am checking prices at your stores\./);
  assert.match(String(out), /shbw1/);
  await new Promise((ok) => setTimeout(ok, 150));
  out = await phone.key({ s: 'shbw', c: 'CA1', bt: 1 }, '', '', ctx);
  assert.match(out.t, /^Best total, 12 dollars and 34 cents/);
  assert.equal(calls, 1);                        // the same search, not a second one
  // A search that never finishes ends with a plain answer.
  const stuck = createShopPhone({ shop: { plan: () => new Promise(() => {}) }, assistant: null, waitMs: 5 });
  out = await stuck.key({ s: 'shbw', c: 'CA2', bt: 4 }, '', '', ctx);
  assert.match(out.t, /Checking prices is taking too long right now\. Please try again in a minute\./);
});

test('"mana" is Mincha: with a place or time anywhere, and always in the minyan section', () => {
  for (const said of ['mana near home', 'mancha in lakewood', 'mana times', 'mencha tonight']) {
    assert.equal(rules(said).do, 'minyan', said);
    assert.equal(rules(said).prayer, 'm', said);
  }
  assert.notEqual(rules('manna').do, 'minyan');
  assert.match(sectionFix('minyan', 'mana').text, /mincha/);
});

test('shul names found near the caller are in the speech hints for saying a shul name', () => withServer(async (srv) => {
  const { c } = await walk(srv, ['6']);
  await c.press('1');                            // searches the area once
  const r = await c.press('*');
  const hints = (r.xml.match(/hints="([^"]*)"/) || [])[1] || '';
  assert.match(hints, /^Bais Medrash Test, ?/);
}));
