'use strict';
// Owner, Dec 24: the phone finder and the main menu. Made-up names only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules, understand } = require('../src/intent');

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-10T19:00:00Z') };
async function say(srv, words, conf = 0.6) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return { c, r: await c.sayWords(words, conf) };
}
const PEOPLE = /cannot look up a person's home or cell phone number, because those are private\. Dialjet can call businesses by name\. To call a person, please dial them from your own phone/;

test('"a list of shuls in Lakewood", even heard as schools or shoes, is the shuls there, never the shopping list', async () => {
  for (const w of ['give me a list of shuls in lakewood', 'give me a list of schools in Lakewood', 'give me a list of shoes in lakewood', 'list of shuls in Monsey']) {
    const r = rules(w);
    assert.equal(r.do, 'minyan', w);
    assert.ok(r.place && r.place !== 'home', w);
  }
  // The AI never turns "a list of" something into the shopping list.
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{"do":"list"}' }] }) });
  assert.equal((await understand('give me a list of bakeries around', { apiKey: 'sk-test', fetchImpl })).do, 'ask');
  assert.equal(rules('whats on my shopping list').do, 'list');
});

test('"find X in Monsey": the town is where to search, not part of the name', { timeout: 120000 }, async () => {
  assert.deepEqual(rules('find Maple Pharmacy in Monsey'), { do: 'find', name: 'maple pharmacy in monsey' });
  assert.equal(rules('find a kosher restaurant').do, 'nearby', 'a kind of place stays a kind of place');
  const srv = await startServer(HOME, NOW);
  try {
    const { r } = await say(srv, 'find Maple Pharmacy in Monsey');
    assert.match(r.text, /^I found \d/);
    const qs = srv.calls.placeQueries.map((x) => x);
    assert.ok(qs.some((x) => x.q === 'maple pharmacy monsey ny'), JSON.stringify(qs));
    assert.ok(!qs.some((x) => /\bin monsey\b/.test(x.q)), 'the town is not searched as part of the name');
  } finally { await srv.close(); }
});

test('a person\'s name: "first name, last name" is one name, and private numbers are explained plainly', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await say(srv, 'find the number for Dovid Testman');
    assert.match(r.text, /^I did not find a business called Dovid Testman\. If that is a person, I cannot look up/);
    assert.match(r.text, PEOPLE);
    const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN);
    await c.press('4'); await c.press('1');
    r = await c.sayWords('first name Dovid last name Testman', 0.7);
    assert.match(r.text, /I did not find a business called Dovid Testman\./);
  } finally { await srv.close(); }
});

test('a question is answered, at the main menu and in the phone finder, never searched as a name', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const w of ['do you only know businesses or also individual phone numbers', 'can you find people\'s home numbers']) {
      const { r } = await say(srv, w);
      assert.match(r.text, PEOPLE, w);
    }
    const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN);
    await c.press('4'); await c.press('1');
    const r = await c.sayWords('do you only know businesses or also individual phone numbers', 0.7);
    assert.match(r.text, PEOPLE);
    assert.match(r.text, /Now, say the name of a business\./);
  } finally { await srv.close(); }
});

test('checking a price never puts the item on the list; "order it now" then cancel leaves the list as it was', async () => {
  const { createShop } = require('../src/shop/shop');
  const { createMemoryStore } = require('../src/shop/store');
  const store = createMemoryStore({ list: { items: [{ id: 'a1', name: 'eggs', qty: 1, skip: false }] } });
  const shop = createShop({ store, zinc: { practice: true, search: async () => [], createOrder: async () => { throw new Error('no'); } } });
  const r = await shop.addItem('paper towels', 1, { once: true });
  assert.ok(r.ok);
  assert.deepEqual((await shop.getList()).items.map((i) => i.name), ['eggs'], 'not on the list');
  assert.equal((await shop.plan({ refresh: false, only: r.item.id })).list.items.length, 1);
  assert.ok(await shop.dropOnce(r.item.id));
  assert.equal((await store.get('list')).items.length, 1, 'gone after cancel');
  // Adding on purpose still adds.
  await shop.addItem('milk', 1);
  assert.deepEqual((await shop.getList()).items.map((i) => i.name), ['eggs', 'milk']);
});
