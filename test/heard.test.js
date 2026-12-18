'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sectionFix } = require('../src/heard');

test('places words: shay tell, gemock and judaic a are fixed in the places section', () => {
  assert.match(sectionFix('places', 'shay tell store').text, /sheitel store/);
  assert.match(sectionFix('places', 'gemock').text, /gemach/);
  assert.match(sectionFix('places', 'judaic a store').text, /Judaica store/);
});
