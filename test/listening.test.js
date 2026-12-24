'use strict';
// Owner, Dec 23: "it doesn't understand me; when it doesn't, it says so and
// restarts the list; it never gives time to speak; spelling letter by letter
// is a mess; the Snapfish chat did not work."
const test = require('node:test');
const assert = require('node:assert');
const { startServer, Call, PIN } = require('./sim');
const { joinSpelled } = require('../src/heard');
const { keyFromWords } = require('../src/menumap');

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z'), wrapFetch: () => async () => { throw new Error('no network in this test'); } };

async function at(srv, keys) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial();
  await c.press(PIN);
  let r;
  for (const k of keys) r = await c.press(k);
  return { c, r };
}

test('spelling: letters said one by one become one word', () => {
  assert.equal(joinSpelled('S N A P F I S H'), 'snapfish');
  assert.equal(joinSpelled('A p f. I s h.'), 'apfish');
  assert.equal(joinSpelled('a p fish'), 'apfish');
  // Short names said as letters stay as said.
  assert.equal(joinSpelled('U P S'), 'U P S');
  assert.equal(joinSpelled('P S E and G'), 'P S E and G');
  assert.equal(joinSpelled('I want the weather.'), 'I want the weather.');
});

test('spelling: a spelled company is found, even with a letter missed ("Did you mean Snapfish?")', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '3']);
    const r = await c.sayWords('A p f. I s h.', 0.9);
    assert.match(r.text, /Did you mean Snapfish\?/);
  } finally { await srv.close(); }
});

test('words on a keys-only menu: the key they name', () => {
  const p = 'Email. To hear them, press 1. To write an email, press 2. To track your packages, press 3. For folders, press 5. To go back, press star.';
  assert.equal(keyFromWords(p, 'packages'), '3');
  assert.equal(keyFromWords(p, 'write an email'), '2');
  assert.equal(keyFromWords(p, 'three'), '3');
  assert.equal(keyFromWords(p, 'weather'), '');
  assert.equal(keyFromWords('How may I help? Email, 1. Getting around, 2. Shopping, 3.', 'shopping'), '3');
});

test('every one-key menu listens for words too (owner, Dec 24), and the words pick the key', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c, r: r0 } = await at(srv, ['4']);
    assert.equal(r0.gather.input, 'dtmf speech');
    let r = await c.sayWords('address book', 0.9);
    assert.match(r.text, /^Address book\./, 'words pick the key right away');
    await c.press('*');
    r = await c.silence();
    assert.match(r.text, /Calls and contacts\./, 'silence: the menu again, still listening');
    assert.equal(r.gather.input, 'dtmf speech');
    r = await c.sayWords('address book', 0.9);
    assert.doesNotMatch(r.text, /^Calls and contacts\./);
    assert.ok(srv.logs.some((l) => /"e":"said-key"/.test(l) && /"found":true/.test(l)));
  } finally { await srv.close(); }
});

test('a miss: only a short line, not the whole menu again; more time to speak after a miss', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '3']);
    let r = await c.sayWords('mumble', 0.05);
    assert.match(r.text, /^Sorry, say it again\./);
    assert.doesNotMatch(r.text, /Say the company, like Verizon/);
    assert.match(r.xml, /speechTimeout="4"/, 'after a miss, room to spell: 4 seconds between letters');
    assert.match(r.xml, /speechModel="googlev2_telephony"/);
    r = await c.sayWords('mumble', 0.05);
    assert.doesNotMatch(r.text, /spell/i, 'never asked to spell (tester S4)');
    assert.match(r.xml, /speechTimeout="4"/, 'spelling gets 4 seconds between letters');
  } finally { await srv.close(); }
});

test('"Did you say X?": saying yes works like 1', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '2']);
    let r = await c.sayWords('Verizon', 0.15);
    assert.match(r.text, /^Did you say Verizon\? Say yes or no/);
    assert.equal(r.gather.input, 'dtmf speech');
    r = await c.sayWords('yes', 0.9);
    assert.ok(srv.logs.some((l) => /"e":"phone-find"/.test(l) && /"step":"heard"/.test(l)), 'yes went on with Verizon');
  } finally { await srv.close(); }
});
