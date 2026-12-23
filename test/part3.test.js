'use strict';
// Part 3: Jewish words heard right everywhere, speech hints where the caller
// speaks, and at most 5 choices said per menu. All with fakes: no network,
// no cost, and no AI (the rules alone must get these right).
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules, understand } = require('../src/intent');

const HOME = { DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
async function withServer(fn, env = HOME, opts = { now: () => Date.parse('2026-12-17T19:00:00Z') }) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  return c;
}
const hintsOf = (xml) => ((xml.match(/hints="([^"]*)"/) || [])[1] || '');

test('sound-alike davening and zmanim words go to the right place without the AI', async () => {
  const want = {
    'minha near home': { do: 'minyan', prayer: 'm' },
    'mint cha near home': { do: 'minyan', prayer: 'm' },
    'meen cha near home': { do: 'minyan', prayer: 'm' },
    'mariv near home': { do: 'minyan', prayer: 'a' },
    marriv: { do: 'minyan', prayer: 'a' },
    maarev: { do: 'minyan', prayer: 'a' },
    'ma reeve': { do: 'minyan', prayer: 'a' },
    shacharit: { do: 'minyan', prayer: 's' },
    shakaris: { do: 'minyan', prayer: 's' },
    zemanim: { do: 'zmanim' },
    'z manim': { do: 'zmanim' },
    zmaneem: { do: 'zmanim' },
    shkiya: { do: 'zmanim', which: 'shkia' },
    shkeeya: { do: 'zmanim', which: 'shkia' },
    'sh key ah': { do: 'zmanim', which: 'shkia' },
    'so from shema': { do: 'zmanim', which: 'shma' },
    shabbos: { do: 'zmanim', which: 'shabbos' },
    shabbis: { do: 'zmanim', which: 'shabbos' },
    'when is shabbes': { do: 'zmanim', which: 'shabbos' },
    Lutsk: { do: 'minyan', shul: 'lutsk shul' },
    'Lutsk school': { do: 'minyan', shul: 'lutsk shul' },
    'Lutz school': { do: 'minyan', shul: 'lutz shul' },
    'my packets': { do: 'packages' },
    'where is my pack age': { do: 'packages' },
    'I did not find mint cha near home': { do: 'minyan', prayer: 'm' },
  };
  for (const [said, w] of Object.entries(want)) {
    // understand() with no AI key: only the rules decide.
    const r = await understand(said, { apiKey: '' });
    for (const [k, v] of Object.entries(w)) assert.equal(r[k], v, `${said}: ${k} is ${r[k]}, not ${v}`);
  }
  // A real school stays a school; a question stays a question.
  assert.notEqual(rules('my kids school').do, 'minyan');
  assert.notEqual(rules('find a school near me').do, 'minyan');
  assert.equal(rules('what is the capital of France').do, 'ask');
});

test('on the phone: "mint cha near home" finds Mincha, not a place called "mint cha"', () => withServer(async (srv) => {
  const c = await login(srv);
  const r = await c.sayWords('mint cha near home');
  assert.doesNotMatch(r.text, /mint cha/i);
  assert.match(r.text, /Mincha/);
  const c2 = await login(srv);
  const r2 = await c2.sayWords('shabbis');
  assert.match(r2.text, /^In Lakewood: Shabbos starts/);
}));

test('speech hints: saved names on "say what you want", senders on "emails from", groceries on "add an item", businesses on the phone finder', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Shloimie', phone: '7325550188' }]);
  await srv.store.set('mycars', [{ name: 'Lakeway', number: '7325550111' }]);
  let c = await login(srv);
  assert.match(hintsOf(c.last.xml), /\bshkia\b.*\bShloimie\b/, 'right after the PIN');
  assert.match(hintsOf(c.last.xml), /\bLakeway\b/);
  let r = await c.press('8');
  assert.match(hintsOf(r.xml), /\bShloimie\b.*|.*\bShloimie\b/, 'key 8, say what you want');
  // Emails from someone: the people who wrote lately and the address book.
  c = await login(srv);
  await c.press('1');
  await c.press('1');                  // the new-email list is heard
  await c.press('*');
  r = await c.press('4');
  assert.match(hintsOf(r.xml), /Jane Doe/, 'a recent sender');
  assert.match(hintsOf(r.xml), /Shloimie/, 'an address-book name');
  // Ask a question and the phone finder.
  c = await login(srv);
  await c.press('4');
  r = await c.press('1');
  assert.match(hintsOf(r.xml), /pharmacy.*Walgreens/);
}, { ...HOME, DIALDESK_SPEECH: 'on', DIALDESK_CONNECT: 'on' }));

test('speech hints on "add an item": the caller\'s own items, then common groceries', () => withServer(async (srv) => {
  await srv.store.set('list', { items: [{ id: 'a1', name: 'paper towels', qty: 1, skip: false, store: null }] });
  const c = new Call(srv);
  await c.dial(); await c.press(PIN);
  // Shopping 3, my list 2, add an item 2.
  await c.press('3'); await c.press('2');
  const r = await c.press('2');
  assert.match(r.text, /Say the item/);
  assert.match(hintsOf(r.xml), /^paper towels, ?milk, ?eggs/);
}, { ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake', GOOGLE_MAPS_KEY: 'fake-maps-key' }));

test('at most 5 choices are said on the minyan and shopping menus; 0 gives all of them', () => withServer(async (srv) => {
  const count = (t) => (t.match(/press \d/g) || []).length + (/press 2, 3 or 4/.test(t) ? -0 : 0);
  let c = await login(srv);
  let r = await c.press('6');
  assert.ok(count(r.text) <= 5, r.text);
  assert.match(r.text, /For help and more choices, press 0\./);
  r = await c.press('0');
  assert.match(r.text, /A list of every shul, 6\. Another city or ZIP code, 7\./);
  c = await login(srv);
  r = await c.press('3');
  assert.ok(count(r.text) <= 5, r.text);
  assert.match(r.text, /press 1 for a new order, 2 for your list, 3 for orders and packages, or 4 for stores and settings\./);
  r = await c.press('0');
  assert.match(r.text, /Press 1 for a new order, 2 for your list, 3 for orders and packages, or 4 for stores and settings/);
  // The barcode is under a new order; stores near you are in places nearby.
  r = await c.press('1');
  assert.match(r.text, /To type a barcode, press 2\./);
  r = await c.press('*');
  r = await c.press('4');
  assert.match(r.text, /To hear which stores I compare, press 1\./);
  assert.doesNotMatch(r.text, /near you/);
}, { ...HOME, ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake' }));
