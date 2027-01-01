'use strict';
// Which words are the item, and is it one at all (owner, Jan 1).
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../src/whatitem');
const I = require('../src/intent');
const { startServer, Call, PIN } = require('./sim');
const say = (t) => { const it = I.rules(t); return W.settle(t, it) || it; };

test('the item without the words around it', () => {
  for (const [t, item] of [['i want a great airbuds', 'airbuds'], ['i need a really good vacuum cleaner for my house', 'vacuum cleaner'], ['i need a bluetooth speaker that is not too expensive', 'bluetooth speaker'],
    ['i need something to get my fruit flys away', 'fruit fly trap'], ['i have mice in my house what can i get', 'mouse trap'], ['i need something to open cans', 'can opener'], ['where can i buy a mezuzah', 'mezuzah'], ['i want to buy tefillin', 'tefillin']]) { const r = say(t); assert.equal(r.do, 'shop', t); assert.equal(r.item, item, t); }
  assert.equal(W.settle('i need great value milk', I.rules('i need great value milk')), null);
});
test('davening heard wrong is never shopped for', () => {
  for (const t of ['i want a minyan shacharis', 'i want a minion shock race', 'i want a minyan shopping', 'get me a minyan for mincha', 'i want a shul', 'find me mayriv']) assert.equal(say(t).do, 'minyan', t);
  assert.equal(say('i want a minion shock race').prayer, 's');
  for (const t of ['i want a million shock rest', 'i want shocker race', 'i want a menu and shock res']) { const r = say(t); assert.equal(r.do, 'check', t); assert.match(r.name, /minyan|Shacharis/, t); }
});
test('words that are no item are asked about, and other requests are left alone', () => {
  for (const t of ['i want purple flibber', 'buy a zorbnix', 'order dringle please']) assert.equal(say(t).do, 'check', t);
  for (const t of ['where is the tefillin gemach', 'what is the weather', 'call the plumber', 'i need a doctor', 'when is candle lighting', 'what is my balance', 'add milk to my list', 'where is my order', 'paper towels', 'i need the number of a mezuzah store']) assert.equal(W.settle(t, I.rules(t)), null, t);
});
test('the answer: yes, no, or something else', () => {
  for (const t of ['yes', 'yes it is', 'yeah please', 'um yes', "that's right"]) assert.equal(W.reply(t), 'yes', t);
  for (const t of ['no', 'no no', "no that's not what i said", 'nope']) assert.equal(W.reply(t), 'no', t);
  for (const [t, x] of [['no, challah', 'challah'], ['not members, pampers', 'pampers'], ['no i said shacharis', 'shacharis'], ['it is a vacuum cleaner', 'vacuum cleaner'], ['when is mincha', 'when is mincha']]) assert.equal(W.reply(t).say, x, t);
});
test('made-up sentences: never shops for davening or for nothing', () => {
  const c = require('../scripts/item-million').run(77, 12000).c;
  assert.equal(c.nonsense.wrong, 0); assert.equal(c.davening.right, c.davening.n); assert.equal(c.problem.right, c.problem.n);
  assert.ok(c.misheard.right / c.misheard.n > 0.975, String(c.misheard.right / c.misheard.n)); assert.ok(c.item.right / c.item.n > 0.985, String(c.item.right / c.item.n));
});
test('on the phone, from the welcome and from Shopping', async (t) => {
  const srv = await startServer({ DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood', DIALDESK_SPEECH: 'on', DIALDESK_SHOP_SPEECH: 'on' }, { now: () => Date.parse('2026-12-17T12:00:00Z') });
  t.after(() => srv.close());
  for (const first of ['', 'shopping']) {
    const talk = async (...w) => { const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN); if (first) await c.sayWords(first); let r; for (const x of w) r = await c.sayWords(x); return r.text; };
    assert.match(await talk('i want a minyan shacharis'), /Shacharis, near home/);
    assert.match(await talk('i want shocker race'), /Did you mean Shacharis\? Say yes, or press 1/);
    assert.match(await talk('i want shocker race', 'yes'), /Shacharis, near home/);
    assert.match(await talk('i want purple flibber', 'no', 'when is mincha'), /Mincha, near home/);
    assert.match(await talk('i want purple flibber', 'yes it is'), /prices for purple flibber/);
    assert.match(await talk('i want purple flibber', 'no i said shacharis'), /Shacharis, near home/);
    assert.match(await talk('i want a great airbuds'), /prices for airbuds/);
    assert.match(await talk('i need something to get my fruit flys away'), /prices for fruit fly trap/);
  }
});
