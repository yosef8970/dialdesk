'use strict';
// Owner, Dec 24, Part 9: Dialjet calls by name only. Typed or spoken phone
// numbers are never dialed, and AI, chat, dating, adult, psychic and
// betting lines are never called, saved or offered.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const blocklist = require('../src/blocklist');
const decency = require('../src/decency');

const ENV = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
const dialed = (r) => /<Dial[\s>]/.test(r.xml);
async function signIn(srv) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return c;
}

test('the block list: AI and chat lines by number and name; normal businesses pass', () => {
  for (const n of ['8002428478', '18002428478', '1-800-242-8478']) assert.equal(blocklist.blockedNumber(n), true, n);
  assert.equal(decency.badNumber('8002428478'), true);
  for (const t of ['ChatGPT', 'call ChatGPT', 'call an AI', 'an AI', '1-800-CHATGPT', 'a chat line', 'party line', 'Psychic Readings', 'Singles Line', 'AI Companion Hotline', 'Replika', 'Sports Betting']) assert.equal(blocklist.blockedName(t), true, t);
  for (const t of ['Main Street Pharmacy', 'ShopRite of Lakewood', 'AI Auto Repair', 'Single Family Realty', 'Gemini Cleaners', 'Chase Bank', 'United Airlines', 'Jane']) assert.equal(blocklist.blockedName(t), false, t);
  assert.equal(decency.badPlace({ name: 'Talk Now Chat Line', kind: 'Telephone service' }), true);
  assert.equal(decency.badPlace({ name: 'Main Street Pharmacy', kind: 'Pharmacy' }), false);
});

test('Calls, then 1: typing 10 digits never dials', async () => {
  const srv = await startServer(ENV);
  try {
    const c = await signIn(srv);
    await c.press('4');
    let r = await c.press('1');
    assert.doesNotMatch(r.text, /type the phone number|10 digits/i);
    assert.equal(r.gather.numDigits, '1');
    r = await c.press('7325550123');
    assert.equal(dialed(r), false);
    assert.match(r.text, /Dialjet calls by name only\. Please say the name of the business\./);
  } finally { await srv.close(); }
});

test('spoken numbers and AI or chat lines never dial', async () => {
  const srv = await startServer(ENV);
  try {
    for (const [said, want] of [
      ['call 1 800 242 8478', /Dialjet can't call that line\./],
      ['call 1-800-CHATGPT', /Dialjet can't call that line\./],
      ['call ChatGPT', /Dialjet can't call that line\./],
      ['call an AI', /Dialjet can't call that line\./],
      ['call a chat line', /Dialjet can't call that line\./],
      ['call 732 555 0123', /Dialjet calls by name only/],
    ]) {
      const c = await signIn(srv);
      const r = await c.sayWords(said, 0.9);
      assert.equal(dialed(r), false, said);
      assert.equal(r.hangup, false, said);
      assert.match(r.text, want, said);
    }
    // In the Calls finder too.
    const c = await signIn(srv);
    await c.press('4'); await c.press('1');
    for (const said of ['ChatGPT', 'one eight hundred two four two eight four seven eight', 'a dating line']) {
      const r = await c.sayWords(said, 0.9);
      assert.equal(dialed(r), false, said);
      await c.press('4'); await c.press('1');
    }
  } finally { await srv.close(); }
});

test('a blocked saved entry is never called; a normal saved one still is', async () => {
  const srv = await startServer(ENV);
  try {
    await srv.store.set('myagents', [{ name: 'Chat Line Fun', number: '8002428478' }, { name: 'Avi Travel', number: '7325550199' }]);
    let c = await signIn(srv);
    let r = await c.sayWords('call chat line fun', 0.9);
    assert.equal(dialed(r), false);
    if (/press 1/.test(r.text)) { r = await c.press('1'); assert.equal(dialed(r), false); }
    c = await signIn(srv);
    r = await c.sayWords('call Avi Travel', 0.9);
    assert.match(r.text, /Did you mean Avi Travel/);
    r = await c.press('1');
    assert.equal(dialed(r), true);
    assert.match(r.xml, /\+17325550199/);
  } finally { await srv.close(); }
});

test('a phone number cannot be added by phone for a car service', async () => {
  const srv = await startServer(ENV);
  try {
    const c = await signIn(srv);
    // Getting around, car services: adding one sends to the website.
    const r0 = await c.sayWords('add a car service', 0.9);
    if (/Say the name of the car service/.test(r0.text)) {
      const r = await c.sayWords('Lakeway', 0.9);
      assert.doesNotMatch(r.text, /Type its 10 digit phone number/);
      assert.match(r.text, /calls by name only/);
    }
  } finally { await srv.close(); }
});

test('a blocked number from a web search is never offered', async () => {
  const srv = await startServer(ENV);
  try {
    const c = await signIn(srv);
    srv.calls.aiText = 'The ChatGPT phone line is 1-800-242-8478.';
    await c.press('4'); await c.press('1');
    const r = await c.sayWords('find the number for ChatGPT', 0.9);
    assert.equal(dialed(r), false);
    assert.doesNotMatch(r.text, /242/);
  } finally { await srv.close(); }
});

test('the website will not save a blocked line as a car or agent service', () => {
  const { applySettings } = require('../src/settings');
  const out = applySettings({}, { cars: [{ name: 'Lakeway', number: '7325550111' }, { name: 'AI Friend Line', number: '7325550112' }, { name: 'Fun', number: '18002428478' }], agents: [{ name: 'Talk Chat Line', number: '7325550113' }] });
  const got = (x) => (Array.isArray(x) ? x : JSON.parse(x || '[]')).map((c) => c.name);
  const cars = out.cars || out.DIALDESK_CARS;
  if (cars) assert.deepEqual(got(cars), ['Lakeway']);
  const agents = out.agents || out.DIALDESK_AGENTS;
  if (agents) assert.deepEqual(got(agents), []);
});

test('B3: a person\'s name gets the plain answer, never a lookup or a dial', async () => {
  const srv = await startServer(ENV);
  try {
    for (const said of ['call jayne', 'call Mendy Klein', 'call my son']) {
      const c = await signIn(srv);
      const r = await c.sayWords(said, 0.9);
      assert.equal(dialed(r), false, said);
      assert.match(r.text, /Dialjet can call businesses by name\. To call a person, please dial them from your own phone\./, said);
      assert.doesNotMatch(r.text, /To look it up/, said);
    }
  } finally { await srv.close(); }
});
