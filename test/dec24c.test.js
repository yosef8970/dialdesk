'use strict';
// Owner, Dec 24 (1 PM message): C1 prayer words at the key 6 place
// question, C2 email "today" in New York time, 6b operator, 6c "Are you
// still there?", 6h Spanish.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, msg } = require('./sim');
const { rules } = require('../src/intent');

async function signIn(srv) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return c;
}
const NOW = { now: () => Date.parse('2026-12-17T14:00:00Z') }; // 9 AM in New York

test('C1: key 6 without a home: prayer words ask where, then answer; a town works without Maps', { timeout: 120000 }, async () => {
  const srv = await startServer({ DIALDESK_NO_OSM: '1' }, NOW);
  try {
    for (const [w, name] of [['mincha', 'Mincha'], ['maariv', 'Maariv'], ['shkia', 'Shkia'], ['candle lighting', 'Candle lighting'], ['when is maariv', 'Maariv'], ['minion', 'A minyan']]) {
      const c = await signIn(srv);
      await c.press('6');
      const r = await c.sayWords(w, 0.9);
      assert.doesNotMatch(r.text, /needs Google Maps/, w);
      assert.match(r.text, new RegExp(`${name}\\. Where\\? Say a city, or type a ZIP code\\.`), w);
    }
    let c = await signIn(srv);
    await c.press('6');
    await c.sayWords('shkia', 0.9);
    let r = await c.press('08701');
    assert.match(r.text, /Shkia, sunset, today in Lakewood, New Jersey is at \d/);
    c = await signIn(srv);
    await c.press('6');
    r = await c.sayWords('Lakewood', 0.9);
    assert.doesNotMatch(r.text, /needs Google Maps/);
    assert.match(r.text, /^Lakewood, New Jersey\./);
  } finally { await srv.close(); }
});

test('C2: "did Electric Co send me an email today" counts only today in New York', { timeout: 60000 }, async () => {
  const mailbox = [msg('m0000002', { from: 'Electric Co <billing@electric.example>', subject: 'Your bill is ready', body: 'Amount due soon.', date: Date.parse('2026-12-16T15:05:00Z') })];
  const srv = await startServer({}, { ...NOW, mailbox });
  try {
    let c = await signIn(srv);
    let r = await c.sayWords('did Electric Co send me an email today', 0.9);
    assert.match(r.text, /^Not today\. The last one from Electric Co came yesterday at 10:05 AM: Your bill is ready\. To hear it, press 1\./);
    c = await signIn(srv);
    r = await c.sayWords('did Electric Co send me an email yesterday', 0.9);
    assert.match(r.text, /^Yes\. One email from Electric Co yesterday\./);
  } finally { await srv.close(); }
});

test('6b and 6h: operator, representative and a person; Spanish', { timeout: 60000 }, async () => {
  for (const w of ['operator', 'representative', 'agent', 'a person', 'talk to a real person', 'I want to speak to a representative', 'customer service']) assert.equal(rules(w).do, 'operator', w);
  for (const w of ['espanol', 'Spanish', 'en español', 'do you speak spanish']) assert.equal(rules(w).do, 'spanish', w);
  // A company named is still that company.
  assert.equal(rules('talk to a Verizon representative').do, 'support');
  const srv = await startServer({ DIALDESK_CONNECT: 'on' }, NOW);
  try {
    let c = await signIn(srv);
    let r = await c.sayWords('representative', 0.9);
    assert.match(r.text, /^This is your own Dialjet, so there's no operator here\. I can connect you to a company's customer service: which company\?/);
    r = await c.sayWords('Verizon', 0.9);
    assert.match(r.text, /Verizon/);
    c = await signIn(srv);
    r = await c.sayWords('espanol', 0.9);
    assert.match(r.text, /^Dialjet speaks English for now\./);
  } finally { await srv.close(); }
});

test('6c: "Are you still there?" before hanging up for silence; a key keeps going', { timeout: 60000 }, async () => {
  const srv = await startServer({}, NOW);
  try {
    let c = await signIn(srv);
    await c.press('5');
    let r;
    for (let i = 0; i < 3; i++) r = await c.press('');
    assert.equal(r.hangup, false);
    assert.match(r.text, /^Are you still there\? To keep going, press any key or say yes\./);
    r = await c.press('');
    assert.equal(r.hangup, true);
    c = await signIn(srv);
    await c.press('5');
    for (let i = 0; i < 3; i++) r = await c.press('');
    r = await c.sayWords('yes', 0.9);
    assert.equal(r.hangup, false);
    assert.match(r.text, /Today/);
  } finally { await srv.close(); }
});
