'use strict';
const test = require('node:test');
const assert = require('node:assert');
const papers = require('../src/papers');
const prices = require('../src/commprices');
const knowledge = require('../src/knowledge');
const { ask } = require('../src/ask');

// Made-up demo pages and prices only.
const pages = [
  { paper: 'Demo Paper', date: '2026-12-16', page: '12', text: 'The Demo Chesed Melava Malka will take place Motzei Shabbos at the Demo Hall.\nSinger Avi Testman will perform. Info 555-555-0101.' },
  { paper: 'Demo Paper', date: '2026-12-09', page: '30', text: 'Lost: a blue umbrella near the park. Call Jane at 555-555-0199.' },
];
const parts = { ...papers.build(pages), ...prices.build([{ item: 'Demo Grape Juice', price: 3.99, store: 'DEMO MARKET', date: '2026-12-16', paper: 'Demo Paper' }]) };
const store = { get: async (k) => parts[k] || null };

test('papers search finds the passage and keeps its paper and date', async () => {
  const h = await papers.find(store, 'when is the melava malka with avi testman');
  assert.strictEqual(h[0].paper, 'Demo Paper');
  assert.strictEqual(h[0].date, '2026-12-16');
  assert.match(h[0].text, /Avi Testman/);
});

test('lookup hides numbers printed in the papers and adds prices', async () => {
  const t = await knowledge.lookup(store, 'melava malka avi testman');
  assert.match(t, /Demo Paper, December 16, 2026/);
  assert.doesNotMatch(t, /555-555-0101/);
  assert.match(t, /\[number\]/);
  const p = await knowledge.lookup(store, 'where is grape juice cheapest');
  assert.match(p, /3 dollars and 99 cents, at Demo Market/);
  assert.strictEqual(await knowledge.lookup({ get: async () => null }, 'random words here'), '');
});

test('the assistant gets Dialjet lists with the question, and their rules', async () => {
  let sent = null;
  const fetchImpl = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'The Demo Paper of December 16 says Avi Testman will sing.' }] }) }; };
  const r = await ask('who is singing at the melava malka', { apiKey: 'k', fetchImpl, store, search: false });
  assert.ok(r.ok);
  const msg = sent.messages[sent.messages.length - 1].content;
  assert.match(msg, /<dialjet_lists>/);
  assert.match(msg, /Avi Testman/);
  assert.match(sent.system, /dialjet_lists/);
  // Without storage nothing is added.
  await ask('who is singing', { apiKey: 'k', fetchImpl, search: false });
  assert.doesNotMatch(sent.messages[sent.messages.length - 1].content, /dialjet_lists/);
});
