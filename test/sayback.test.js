'use strict';
// Part B (owner, Dec 23): what was heard is said back; "Did you say X?" when
// the phone is not sure; asked again a different way when it did not catch
// it; a "no" is remembered; after 3 misses, star or the main menu. Nothing
// is looked up or done before an answer it is sure of, or a 1 for yes.
const test = require('node:test');
const assert = require('node:assert');
const { startServer, Call, PIN } = require('./sim');

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z'), wrapFetch: () => async () => { throw new Error('no network in this test'); } };
const finds = (srv) => srv.logs.filter((l) => /"e":"phone-find"/.test(l) && /"step":"heard"/.test(l)).length;

async function at(srv, keys) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial();
  await c.press(PIN);
  let r;
  for (const k of keys) r = await c.press(k);
  return { c, r };
}

test('heard: sure is said back and goes on', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '2']);
    const r = await c.sayWords('Main Street Pharmacy', 0.93);
    assert.match(r.text, /Main Street Pharmacy/i);
    assert.equal(finds(srv), 1);
  } finally { await srv.close(); }
});

test('heard: not sure asks "Did you say X?"; 2 is remembered; the same word is never offered again; 1 goes on', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '2']);
    let r = await c.sayWords('Verizon', 0.55);
    assert.equal(r.text, 'Did you say Verizon? Say yes or no, or press 1 for yes, 2 for no.');
    assert.equal(finds(srv), 0, 'nothing is looked up before yes');
    r = await c.press('2');
    assert.match(r.text, /^Sorry about that\. I will not use Verizon\. Please say the name again a different way, or spell it\./);
    assert.equal(finds(srv), 0);
    r = await c.sayWords('Verizon', 0.95);
    assert.match(r.text, /^I heard Verizon again, and you said that is not right\. Please spell it, letter by letter\./);
    assert.equal(finds(srv), 0);
    r = await c.sayWords('Horizon', 0.6);
    assert.equal(r.text, 'Did you say Horizon? Say yes or no, or press 1 for yes, 2 for no.');
    r = await c.press('1');
    assert.equal(finds(srv), 1, 'looked up only after 1 for yes');
    assert.match(r.text, /Horizon/i);
  } finally { await srv.close(); }
});

test('heard: not caught asks again a different way each time; after 3, star or the main menu', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '2']);
    let r = await c.sayWords('mmm hmm', 0.2);
    assert.match(r.text, /^Sorry, I didn't catch that\. Please say it again a different way, or spell it\./);
    r = await c.sayWords('blah', 0.1);
    assert.match(r.text, /^Sorry, I still didn't get the name\. Spell it slowly, letter by letter\./);
    r = await c.sayWords('eh', 0.15);
    assert.match(r.text, /^I am having trouble understanding\. To go back, press star\. Or say main menu\./);
    assert.equal(finds(srv), 0);
    r = await c.press('*');
    assert.match(r.text, /^Calls and contacts\./);
  } finally { await srv.close(); }
});

test('heard: a long sentence it is not sure of gets a short summary and the question', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '2']);
    const r = await c.sayWords('the pharmacy on Main Street near the bagel store across from the big shul in Monsey', 0.5);
    assert.equal(r.text, 'I heard: the pharmacy on Main Street near the bagel and so on. Is that right? Say yes or no, or press 1 for yes, 2 for no.');
    assert.equal(finds(srv), 0);
  } finally { await srv.close(); }
});

test('heard: shopping, an item it is not sure of is not priced before yes', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['3']);
    let r = await c.sayWords('paper towels', 0.5);
    assert.equal(r.text, 'Did you say paper towels? Say yes or no, or press 1 for yes, 2 for no.');
    r = await c.press('2');
    assert.match(r.text, /^Sorry about that\. I will not use paper towels\. Please say the item again/);
    // Only the short line, not the whole menu again (owner, Dec 23).
    assert.doesNotMatch(r.text, /Shopping\./);
    assert.match(r.text, /Or press star to go back\.$/);
  } finally { await srv.close(); }
});

test('heard: minyan, a shul or city not caught is asked again, and star goes back', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['6']);
    let r = await c.sayWords('la la', 0.2);
    assert.match(r.text, /^Sorry, I didn't catch that\./);
    assert.doesNotMatch(r.text, /Minyan and zmanim/);
    r = await c.press('*');
    assert.match(r.text, /^Main menu\.|How may I help/);
  } finally { await srv.close(); }
});
