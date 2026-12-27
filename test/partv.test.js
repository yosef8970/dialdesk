'use strict';
// Owner, Part V: V1 the call key screen takes only a key, V2/T32
// emergencies on every screen, V3 an item said alone, V4 "today" near
// midnight with singular and plural sender names.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');
const E = require('../src/emergency');
const { startServer, Call, PIN, defaultMailbox, msg } = require('./sim');
const { createMemoryStore } = require('../src/shop/store');

test('T32: emergency words are caught; a letter can still mention a fire', () => {
  for (const t of ['call hatzalah', 'um call hatzolah please', 'I need an ambulance', 'emergency', 'call 911', 'call the police', 'call shomrim', 'chaverim', 'poison control', 'there is a fire'])
    assert.ok(E.detect(t), t);
  assert.equal(E.detect('call hatzalah').line, 'hatzalah');
  for (const t of ['directions to the fire station', 'call verizon', 'what time is mincha', 'fireplace'])
    assert.equal(E.detect(t), null, t);
  assert.equal(E.detect('we sat by the fire and talked', { dictating: true }), null);
  assert.ok(E.detect('call hatzalah', { dictating: true }));
});

test('T32: the phone says to dial 9 1 1, and offers only a saved, checked line, with key 1', { timeout: 60000 }, async () => {
  const store = createMemoryStore();
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    let r = await c.sayWords('call hatzalah', 0.9);
    assert.match(r.text, /^If this is an emergency, hang up now and dial 9 1 1\. Dialjet does not have a (?:checked )?Hatzalah number/);
    assert.doesNotMatch(r.xml, /<Dial/);
    await E.save(srv.store, { hatzalah: { n: '732 555 0199', ok: true } });
    const c2 = new Call(srv); c2.classic = false; c2.autoDial = false; await c2.dial(); await c2.press(PIN);
    r = await c2.sayWords('call hatzalah', 0.9);
    assert.match(r.text, /dial 9 1 1\. To be connected to Hatzalah, the number you saved, press 1\./);
    assert.doesNotMatch(r.xml, /<Dial/);
    r = await c2.press('1');
    assert.match(r.xml, /<Dial[\s\S]*7325550199/);
    // An unchecked number is never used.
    await E.save(srv.store, { hatzalah: { n: '732 555 0199', ok: false } });
    assert.deepEqual(await E.lines(srv.store), {});
  } finally { await srv.close(); }
});

test('V1: words never press the call key', { timeout: 60000 }, async () => {
  const srv = await startServer({ ANTHROPIC_API_KEY: '' });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    let r = await c.sayWords('call gelt', 0.9);
    assert.match(r.text, /^To call Gelt, press 1\. To go back, press star\.$/);
    r = await c.post(c.next, { SpeechResult: 'one', Digits: '' });
    assert.doesNotMatch(r.xml, /<Dial/);
  } finally { await srv.close(); }
});

test('V3: an item said alone goes to Shopping', () => {
  assert.deepEqual(rules('paper towels'), { do: 'shop', item: 'paper towels' });
  assert.equal(rules('milk and eggs').do, 'shop');
});

test('V4: "today" near midnight in New York, and "Trump Account" finds "Trump Accounts"', { timeout: 60000 }, async () => {
  // Dec 24, 11:00 PM New York; the email came Dec 23 at 11:50 PM New York.
  const now = Date.parse('2026-12-25T04:00:00Z');
  const mailbox = [...defaultMailbox(), msg('m0000099', { from: '"Trump Accounts" <noreply@trumpaccount.com>', subject: "Last chance to contribute to Avi's Trump Account for 2026", body: 'Hello.', date: Date.parse('2026-12-24T04:50:00Z') })];
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { mailbox, now: () => now });
  try {
    for (const said of ['did Trump Account send me an email today', 'did trumpaccount send me an email today']) {
      const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN);
      const r = await c.sayWords(said, 0.9);
      assert.match(r.text, /^Not today\. The last one from Trump Accounts came last night at 11:50 PM: Last chance to contribute/, said);
      assert.match(r.text, /To hear it, press 1\./);
    }
  } finally { await srv.close(); }
});

// Owner's checked directory (Dec 27): only rows checked on the
// organization's own page; the area named first, then home; never a guess.
test('T32: checked directory by area, 911 first, key 1 to connect', { timeout: 60000 }, async () => {
  const D = require('../src/emergency-directory');
  assert.equal(D.pick('shomrim', { said: 'i need shomrim in boro park' }).name, 'Boro Park Shomrim');
  assert.equal(D.pick('hatzalah', { said: 'hatzalah', lat: 40.08, lng: -74.21 }).name, 'Hatzolah of Central Jersey');
  assert.equal(D.pick('hatzalah', { said: 'hatzalah in passaic' }), null, 'Passaic-Clifton is marked WRONG: no number');
  assert.equal(D.pick('shomrim', { said: 'shomrim in lakewood' }), null, 'Lakewood Shomrim is not confirmed: no number');
  assert.equal(D.pick('chaverim', { said: 'i need chaverim in pine river' }), null, 'a place no checked row covers: no number from home');
  assert.equal(D.pick('hatzalah', { said: 'hatzalah' }), null, 'no place and no home: no number');
  assert.ok(D.DIR.every((d) => /^\d{10}$/.test(d.n)));
  const store = createMemoryStore();
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    let r = await c.sayWords('I need Shomrim in Boro Park', 0.9);
    assert.match(r.text, /^If this is an emergency, hang up now and dial 9 1 1\. Boro Park Shomrim: 7 1 8, 8 7 1, 6 6 6 6\./);
    assert.doesNotMatch(r.xml, /<Dial/);
    if (/press 1/.test(r.text)) { r = await c.press('1'); assert.match(r.xml, /<Dial[\s\S]*7188716666/); }
    const c2 = new Call(srv); c2.classic = false; c2.autoDial = false; await c2.dial(); await c2.press(PIN);
    r = await c2.sayWords('call misaskim', 0.9);
    assert.match(r.text, /^Misaskim: 7 1 8, 8 5 4, 4 5 4 8\./, 'a bereavement line: no 911 sentence');
  } finally { await srv.close(); }
});
