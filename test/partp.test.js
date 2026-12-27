'use strict';
// Owner, Part P round 1: one understanding step for every turn (clean,
// mishearing fixes, Yiddish, emergencies and global words first), the
// private turn log (V6b) and its report (V6a), and the release gate (P3).
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');
const E = require('../src/emergency');
const P = require('../src/pipeline');
const T = require('../src/turnlog');
const gate = require('../scripts/speech-gate');
const { startServer, Call, PIN } = require('./sim');
const { createMemoryStore } = require('../src/shop/store');

test('T32: misheard Hatzalah, Shomrim and Chaverim after "call" or "I need"; food stays food', () => {
  for (const [t, k] of [['call hat salad in flat bush', 'hatzalah'], ['okay, call hot sala in lakewood', 'hatzalah'], ['call show rim near boro park', 'shomrim'], ['i need have a rim in spring valley', 'chaverim'], ['call 911 in westgate', 'emergency']])
    assert.ok(E.detect(t) && (k === 'emergency' || E.detect(t).line === k), t);
  for (const t of ['a hot salad with dressing', 'the show room is open', 'have a rim of chocolate'])
    assert.equal(E.detect(t), null, t);
});

test('P1: global words in any wording', () => {
  const want = {
    goodbye: ['so um, alright, speak later', 'you know, a dank, all done', 'so um, thank you, gut yom tov', 'wait a second, shkoyach, have a good day', "thanks, I'm all set", "that's all for now, goodbye"],
    back: ['listen, previous menu please', 'okay, take me back to the list', 'back up one step', 'go back, I didn\'t hear the first one'],
    cancel: ['stop, never mind', 'okay, can sell my last request', "don't do that, cancel", 'cancel the email to Moshe Klein', "forget it, I'll handle it myself"],
    repeat: ['repeat that please', 'say it again', "I didn't catch that, repeat please", 'zog es noch amol'],
    slower: ['hey, too fast, slow down', 'um, speak slower so I can write it down', 'repeat that slower', 'red shtiler, langsamer'],
    help: ['what can I say on Dialjet?', 'help, what can you do?'],
  };
  for (const [k, list] of Object.entries(want)) for (const t of list) assert.equal(P.command(t), k, t);
  for (const t of ['call Verizon and goodbye', 'read my email', 'thanks for the info on the flight', 'cancel my Verizon service plan please and tell me the price'])
    assert.notEqual(P.command(t), 'goodbye', t);
});

test('P1: Yiddish, mishearings, "don\'t X, just Y", and a zman that only says when', () => {
  assert.equal(rules('koyf mir challah un grape juice').do, 'shop');
  assert.equal(rules('gib a kuk oyf mein bank').do, 'balance');
  assert.equal(rules('vos iz der veter').do, 'weather');
  assert.equal(rules('read my latest female').do, 'email');
  assert.equal(rules('find lights from laguardia to miami').do, 'flights');
  assert.equal(rules("don't read the old ones, just the new email").do, 'email');
  assert.equal(rules('dont cancel my order').do, 'dont');
  assert.equal(rules('is my Wesley Kosher order ready before chatzos').do, 'orders');
  assert.deepEqual(rules('will it rain motzei Shabbos'), { do: 'weather', day: 'motzei shabbos' });
  assert.equal(rules('when is shkia').do, 'zmanim');
  assert.equal(rules('what time is it in Westgate').do, 'clock');
  assert.equal(rules('what are Amnons Pizza hours in Boro Park').do, 'nearby');
  assert.equal(rules('Bravo Pizza Lakewood').do, 'nearby');
});

test('P3: the caller dataset gate: no emergency missed, no call nobody asked for, not below the saved floor', () => {
  const s = gate.score();
  assert.equal(s.intents.emergency.plain, 100);
  assert.equal(s.unasked, 0);
  const floor = require('../data/speech/gate.json');
  assert.deepEqual(gate.check(s, floor), []);
  for (const k of ['goodbye', 'go_back', 'cancel', 'repeat', 'slower']) assert.equal(s.intents[k].plain, 100, k);
});

test('T32: emergency words work on many screens, and nothing dials without key 1', { timeout: 120000 }, async () => {
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store: createMemoryStore() });
  try {
    for (const keys of [[], ['1'], ['2'], ['3'], ['4'], ['5'], ['3', '2'], ['3', '2', '2'], ['1', '1'], ['4', '1']]) {
      const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
      for (const k of keys) await c.press(k);
      const r = await c.sayWords('call hatzalah', 0.9);
      assert.match(r.text, /hang up now and dial 9 1 1/, keys.join(','));
      assert.doesNotMatch(r.xml, /<Dial/, keys.join(','));
    }
  } finally { await srv.close(); }
});

test('V6b/V6a: each spoken turn is kept privately for 30 days, never while dictating, numbers blanked; the report splits heard wrong from understood wrong', async () => {
  const store = createMemoryStore();
  const at = Date.UTC(2026, 11, 26, 18);
  await T.record(store, { at, screen: 'main', heard: 'blah blah thing', conf: 0.4, did: 'not understood' });
  await T.record(store, { at, screen: 'main', heard: 'frobnicate the widget', conf: 0.9, did: 'not understood' });
  await T.record(store, { at, screen: 'main', heard: 'weather', conf: 0.9, did: 'weather' });
  await T.record(store, { at, screen: 'reply', heard: 'a private message', conf: 0.9, did: 'screen' });
  await T.record(store, { at, screen: 'main', heard: 'my code is 4 4 1 2 9', conf: 0.9, did: 'not understood' });
  const items = await T.list(store, 7, at);
  assert.equal(items.length, 4);
  assert.ok(!items.some((x) => /private message/.test(x.h)));
  assert.ok(!items.some((x) => /4 4 1/.test(x.h)));
  const r = T.report(items);
  assert.equal(r.turns, 4); assert.equal(r.missed, 3); assert.equal(r.heardWrong, 1); assert.equal(r.understoodWrong, 2);
});

test('V6b: a call on the main menu records the turn', { timeout: 60000 }, async () => {
  const store = createMemoryStore();
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    await c.sayWords('what is the weather', 0.9);
    await new Promise((r) => setTimeout(r, 50));
    const items = await T.list(srv.store, 2);
    assert.ok(items.some((x) => x.h === 'what is the weather' && x.d === 'weather'), JSON.stringify(items));
  } finally { await srv.close(); }
});
