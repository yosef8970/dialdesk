'use strict';
// Tester, December 21, phone: filler words at the shopping prompt are no
// answer (never a price search or a list item); money key 4 always
// explains the login helper.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { isFiller } = require('../src/shop/phone');

async function withServer(env, fn) { const srv = await startServer(env); try { await fn(srv); } finally { await srv.close(); } }
async function signIn(srv) { const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN); return c; }

test('filler words are no answer', () => {
  for (const w of ['yes', 'Yes.', 'okay', 'OK', 'no', 'um', 'Umm', 'uh', 'thank you', 'Thank you.', 'thanks', 'hmm', 'yeah', 'sure', 'oh okay', 'no thank you', 'okay please', '']) assert.equal(isFiller(w), true, w);
  for (const w of ['milk', 'yogurt', 'okra', 'nori', 'yes to carrot chips', 'paper towels', 'um bars']) assert.equal(isFiller(w), false, w);
});

test('shopping: "yes", "okay", "no", "um" or "thank you" is asked again, never priced or added', () => withServer({ DIALDESK_SPEECH: 'on', DIALDESK_CONNECT: 'on' }, async (srv) => {
  const c = await signIn(srv);
  let r = await c.press('3');
  assert.match(r.text, /Say what you need/);
  for (const w of ['yes', 'okay', 'no', 'um', 'thank you']) {
    r = await c.sayWords(w);
    assert.doesNotMatch(r.text, /checking prices for/i, w);
    assert.match(r.text, /^I did not catch the item\. Shopping\./, w);
  }
  // At "say the next item" after adding one: no item named "yes".
  r = await c.sayWords('add milk');
  assert.match(r.text, /^Add milk to your list\? Press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Added .*milk/i);
  for (const w of ['yes', 'thank you', 'um']) {
    r = await c.sayWords(w);
    assert.doesNotMatch(r.text, /Size for|Added|Add (?:yes|thank|um)/i, w);
  }
  const list = await srv.store.get('list');
  const names = ((list && list.items) || []).map((x) => x.name.toLowerCase());
  assert.ok(!names.some((n) => /^(yes|thank you|um|okay|no)$/.test(n)), names.join(','));
}));

test('money: the website-accounts key (6, not read out) without the login helper says how to set it up', () => withServer({}, async (srv) => {
  const c = await signIn(srv);
  await c.press('7');
  const r = await c.press('6');
  assert.doesNotMatch(r.text, /That key is not an option/);
  assert.match(r.text, /^The login helper is not set up\. .*go to Money, Bills on websites\. Money\./);
}));

test('shopping: nothing said goes on the list without "Add X to your list? Press 1."; lists say at most 5 names', () => withServer({ DIALDESK_SPEECH: 'on', DIALDESK_CONNECT: 'on' }, async (srv) => {
  const c = await signIn(srv);
  await c.press('3');
  const before = (((await srv.store.get('list')) || {}).items || []).length;
  // What one random walk once put on the list.
  let r = await c.sayWords('add young israel of lawrence');
  assert.match(r.text, /^Add young israel of lawrence to your list\? Press 1\./);
  await c.press('2');                         // say it again: the next item
  const said = ['newark', 'thank you very much', 'all mom', 'yes', 'orlando', 'main street pharmacy in monsey', 'no', 'verizon', 'boro park'];
  for (const w of said) {
    r = await c.sayWords(w);
    assert.doesNotMatch(r.text, /^Added|I added it/, w);
    if (/^(?:yes|no|thank you very much)$/.test(w)) assert.match(r.text, /^I did not catch that\./, w);
    else { assert.match(r.text, /^(?:Add .+ to your list\? Press 1\.|Did you mean .+\? If yes, press 1\.)/, w); await c.press(/^Did/.test(r.text) ? '3' : '2'); }
  }
  // Back to the main menu, then Shopping again.
  for (let i = 0; i < 4 && !/^Main menu/.test(r.text); i++) r = await c.press('*');
  assert.match(r.text, /^Main menu/);
  // A price question never adds either.
  await c.press('3');
  r = await c.sayWords('how much is pizza');
  assert.doesNotMatch(r.text, /I added it/);
  const after = (((await srv.store.get('list')) || {}).items || []).length;
  assert.equal(after, before, 'nothing was added');
  // Pressing 1 does add it.
  r = await c.sayWords('add water');
  r = await c.press('1');
  assert.match(r.text, /^Added water\./);
  // At most 5 names in one sentence.
  const { names } = require('../src/shop/phone');
  const n = (k) => Array.from({ length: k }, (_, i) => ({ name: `item ${i + 1}` }));
  assert.equal(names(n(3)), 'item 1, item 2 and item 3');
  assert.equal(names(n(5)), 'item 1, item 2, item 3, item 4 and item 5');
  assert.equal(names(n(13)), 'item 1, item 2, item 3, item 4, item 5 and 8 more');
}));
