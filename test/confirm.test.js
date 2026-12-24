'use strict';
// Saying back what was heard: the tiers and the words (src/confirm.js).
const test = require('node:test');
const assert = require('node:assert');
const cf = require('../src/confirm');

test('confirm: sure, not sure, no idea, a long sentence', () => {
  assert.equal(cf.tier('ShopRite', '0.92'), 'sure');
  assert.equal(cf.tier('ShopRite', '0.15'), 'maybe');
  assert.equal(cf.tier('ShopRite', '0.05'), 'unsure');
  assert.equal(cf.tier('', '0.95'), 'unsure');
  assert.equal(cf.tier('ShopRite', undefined), 'sure');
  assert.equal(cf.tier('I want to find the place on Main Street that sells the big boxes of cereal', '0.15'), 'long');
});

test('confirm: the exact words said back', () => {
  assert.equal(cf.sayBack('ShopRite.'), 'I heard ShopRite. ');
  assert.equal(cf.askYesNo('Verizon'), 'Did you say Verizon? Say yes or no, or press 1 for yes, 2 for no.');
  assert.match(cf.askYesNo('I want to find the place on Main Street that sells the big boxes', 'long'), /^I heard: I want to find the place on Main and so on\. Is that right\? Say yes or no, or press 1 for yes, 2 for no\.$/);
  assert.equal(cf.again(1), 'Sorry, say it again.');
  assert.match(cf.again(2, 'company', true), /You can also type it on the keypad\. To hear the keys, press 0\./);
  assert.doesNotMatch(cf.again(2, 'company', true), /spell/i);
  assert.match(cf.again(3), /To go back, press star\. To hear the keys, press 0\./);
});

test('confirm: a "no" is remembered, so the same word is never offered again', () => {
  let no = cf.remember('Verizon', []);
  assert.ok(cf.rejected('verizon.', no));
  assert.ok(!cf.rejected('Horizon', no));
  no = cf.remember('a', cf.remember('b', cf.remember('c', no)));
  assert.equal(no.length, 3);
});

test('confirm: which screens ask', () => {
  assert.equal(cf.kindOf({ s: 'balbk' }), 'bank');
  assert.equal(cf.kindOf({ s: 'dir', d: 'what' }), 'place');
  assert.equal(cf.kindOf({ s: 'dir', d: 'steps' }), '');
  assert.equal(cf.kindOf({ s: 'main' }), 'request');
  assert.equal(cf.kindOf({ s: 'email' }), '');
});
