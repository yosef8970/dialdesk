'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createMaps } = require('../src/maps');

// Fake Google: "Reno Lane" is a mishearing of Rena Lane in Lakewood.
const PLACES = {
  rena: { name: '31 Rena Ln', address: '31 Rena Ln, Lakewood, NJ 08701, USA', lat: 40.08, lng: -74.21 },
  renoPa: { name: '31 Reno Ln', address: '31 Reno Ln, Wilkes-Barre, PA 18702, USA', lat: 41.24, lng: -75.88 },
  street: { name: 'Rena Ln', address: 'Rena Ln, Lakewood, NJ 08701, USA', lat: 40.08, lng: -74.21 },
};
function provider() {
  return {
    geocode: async () => [],
    search: async () => [],
    details: async (id) => PLACES[id],
    autocomplete: async (text) => {
      if (/lakewood/i.test(text)) return [{ text: '31 Rena Lane, Lakewood, NJ, USA', id: 'rena' }];
      return [{ text: '31 Reno Lane, Wilkes-Barre, PA, USA', id: 'renoPa' }, { text: 'Rena Lane, Lakewood, NJ', id: 'street' }];
    },
  };
}

test('a spoken address: ZIP said in parts, misheard street, home town added; only real houses', async () => {
  const m = createMaps({ provider: provider() });
  const near = { lat: 40.08, lng: -74.21 };
  const a = await m.addressMatches('thirty one Reena Lane Lakewood New Jersey 087 01', near, 'Lakewood, NJ');
  assert.equal(a[0].label, '31 Rena Ln, Lakewood, NJ');
  const b = await m.addressMatches('31 Reno Lane', near, 'Lakewood, NJ');
  assert.equal(b[0].label, '31 Rena Ln, Lakewood, NJ');
  assert.ok(!b.some((x) => /^Rena Ln/.test(x.label)), 'a street with no house number is not offered');
  assert.deepEqual(await m.addressMatches('Kings Plaza', near, ''), []);
});
