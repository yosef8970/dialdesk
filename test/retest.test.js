'use strict';
// Owner's Part R (the tester's retest of 9f8c2fa): what was still wrong.
// All fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

const HOME = { SERPAPI_API_KEY: 'fake-serp-key', DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2027-01-10T19:00:00Z') };

async function call(srv, keys = []) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial();
  let r = await c.press(PIN);
  for (const k of keys) r = await c.press(k);
  return { c, r };
}

test('R1: no hidden keys: main 8 and 9, 5 3, 2 3 8 are not options', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const keys of [['8'], ['9'], ['0', '8'], ['5', '3'], ['2', '3', '8'], ['3', '4', '2']]) {
      const { r } = await call(srv, keys);
      assert.match(r.text, /^That key is not an option/, `${keys.join(' ')}: ${r.text.slice(0, 80)}`);
    }
  } finally { await srv.close(); }
});

test('R2: help is built from MENUS.md and is short', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await call(srv, ['1', '0']);
    assert.match(r.text, /^Help\. On an email, 1 is a summary and 2 reads it all\. Email\. 1, new emails\. 2, write an email\./);
    ({ r } = await call(srv, ['4', '0']));
    assert.match(r.text, /^Help\. Calls and contacts\. 1, call someone\. 2, find a business phone number\. 3, reach a company without logging in\. 4, your address book\. To go back, press star\.$/);
    assert.doesNotMatch(r.text, /press 8/);
    ({ r } = await call(srv, ['6', '0']));
    assert.match(r.text, /6, a list of every shul\. 7, another city or ZIP code\. 9, type a shul's name\./);
    for (const keys of [['1', '0'], ['3', '0'], ['6', '0'], ['4', '2', '0'], ['3', '3', '0']]) {
      ({ r } = await call(srv, keys));
      assert.ok(r.text.split(/\s+/).length <= 52, `${keys.join(' ')}: ${r.text.split(/\s+/).length} words`);
    }
  } finally { await srv.close(); }
});

test('R4, R10, R11: help, repeat and the weather work on every prompt before a name; "whether" is the weather', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { c, r } = await call(srv, ['3', '2', '2']);
    r = await c.sayWords('help');
    assert.match(r.text, /^Help\./);
    ({ c } = await call(srv, ['4', '3']));
    r = await c.sayWords('repeat that');
    assert.match(r.text, /^Contact a company/);
    ({ c } = await call(srv, ['2', '2']));
    r = await c.sayWords('the weather');
    assert.match(r.text, /^Weather for Lakewood/);
    ({ c } = await call(srv, ['4', '2']));
    r = await c.sayWords('whether');
    assert.match(r.text, /^Weather for Lakewood/);
    ({ c } = await call(srv));
    r = await c.sayWords('whether');
    assert.match(r.text, /^Weather for Lakewood/);
  } finally { await srv.close(); }
});

test('R5: after a "no", the item is not offered again; a guess at 0.2 is not used', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { c, r } = await call(srv, ['3', '2', '2']);
    r = await c.sayWords('orange juice');
    assert.match(r.text, /^Add orange juice to your list\?/);
    r = await c.sayWords('no');
    assert.match(r.text, /^Sorry about that\. I will not use orange juice\./);
    r = await c.sayWords('orange juice');
    assert.doesNotMatch(r.text, /Add orange juice/);
    assert.doesNotMatch(r.text, /spell/i);
    ({ c } = await call(srv, ['6']));
    r = await c.sayWords('boro park', 0.05);
    assert.match(r.text, /^Sorry, say it again\./);
    r = await c.sayWords('boro park', 0.15);
    assert.match(r.text, /^Did you say boro park\? Say yes or no, or press 1 for yes, 2 for no\./);
  } finally { await srv.close(); }
});

test('R6, R7, R8: the welcome answers, says plainly what it cannot do, and says how to link a bank', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const said = async (w) => { const { c } = await call(srv); return (await c.sayWords(w)).text; };
    assert.match(await said('whats on my shopping list'), /^Your list is empty\./);
    assert.match(await said('call my bank'), /^For Capital One, press 1\./);
    assert.match(await said('what did Jane write'), /^Jane's last email came .+, subject: Dinner Friday\./);
    assert.match(await said('dollar to shekel'), /^One U S dollar buys 3\.65 Israeli shekels\./);
    assert.match(await said('any bills in my email'), /^Bills in your email\./);
    for (const [w, re] of [['do I have voicemail', /voicemail/], ['any missed calls', /missed calls/], ['read my texts', /text messages/], ['text Rivka', /text messages/], ['set a reminder', /reminders/], ['wake me up at 6', /wake-up calls/], ['what is on my calendar', /calendar/]]) {
      const t = await said(w);
      assert.match(t, /^Dialjet cannot /, w);
      assert.match(t, re, w);
      assert.doesNotMatch(t, /National Weather Service/, w);
    }
    assert.match(await said('what is my bank balance'), /^No bank is linked yet\. To link one, open your Dialjet website, Money, Banks and budget, and click Link a bank\./);
    { const t = await said('chat with Snapfish'); assert.match(t, /^Snapfish, photo prints/); assert.doesNotMatch(t, /acme|\.\./i); }
    assert.doesNotMatch(await said('contact Verizon'), /address book/i);
    assert.doesNotMatch(await said('order paper towels'), /^Add paper towels to your list\?/);
    // R9: no "I'm transferring you" words.
    assert.doesNotMatch(await said('call Jane'), /transferring/);
  } finally { await srv.close(); }
});

test('R11: places nearby with no home address takes a spoken place; no "press 8 then pound"', { timeout: 120000 }, async () => {
  const { DIALDESK_WEATHER_LAT, DIALDESK_WEATHER_LON, ...noHome } = HOME;
  const srv = await startServer(noHome, NOW);
  try {
    const { r } = await call(srv, ['2', '2']);
    assert.doesNotMatch(r.text, /press 8|press 9/);
    assert.match(r.text, /Say a town, an address or a place, or type a 5 digit ZIP code, then pound\./);
  } finally { await srv.close(); }
});
