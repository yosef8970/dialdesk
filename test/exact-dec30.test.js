'use strict';
// One word in a store or item name must not send a request to another
// feature (found with 20 million practice questions, Dec 30).
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');
const go = (s) => rules(s);
test('store hours by exact name; "market" alone is still the stock market', () => {
  for (const s of ['yossies fish market hours', 'hi gross bake shop hours please', 'rubins grocery hours', 'kehilla butcher hours']) { const r = go(s); assert.equal(r.do, 'nearby', s); assert.equal(r.hours, 1, s); }
  for (const s of ['market hours', 'stock market hours']) assert.equal(go(s).do, 'markets', s);
});
test('"get me" a store calls it; "get me" an item shops for it', () => {
  assert.equal(go('get me grill point now').do, 'call');
  for (const s of ['get me milk', 'get me diapers', 'get me grape juice']) assert.equal(go(s).do, 'shop', s);
});
test('a store called Rolling Pin is not the secret PIN, and the PIN is still never said', () => {
  assert.equal(go('rif the rolling pin').do, 'call');
  assert.equal(go('directions to the rolling pin in forest hills').do, 'directions');
  for (const s of ['what is my pin', 'tell me the pin']) assert.equal(go(s).do, 'secret', s);
});
test('food in brine or broth goes on the list; a good store in a town; mail from the shul', () => {
  assert.equal(go('put israeli pickles in brine on the shopping list').do, 'shop');
  assert.equal(go('can you tell me a good hardware store in boro park').do, 'nearby');
  assert.equal(go('is there an email from the yeshiva').do, 'mailq');
  assert.equal(go('did the shul email me today now').do, 'mailq');
  assert.equal(go('call hatzolah').do, 'emergency');
});
