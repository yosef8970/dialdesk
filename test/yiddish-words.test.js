'use strict';
// Yiddish in every accent and in Hebrew letters, and everyday wordings
// (owner, Dec 28). Sentences written for this test, not taken from the
// owner's test files.
const test = require('node:test');
const assert = require('node:assert');
const { rules } = require('../src/intent');
const yw = require('../src/yiddish-words');

test('Chasidish, Litvish and older Litvish all reach the same answer', () => {
  for (const s of ['vus iz der veter morgn in monsey', 'vos iz der veter morgn in monsey', 'vet regenen morgn in monsey']) assert.equal(rules(s).do, 'weather', s);
  for (const s of ['ven iz minche zintig in lakewood', 'ven iz mincha zuntog in lakewood', 'ven davnt men mairev montig in fletbush']) assert.equal(rules(s).do, 'minyan', s);
  assert.equal(rules('ich vil keyfn a lomp in monro').do !== 'minyan', true);
});

test('Yiddish times: halb acht is 7:30, a fertl noch finf is 5:15, a fertl tsu acht is 7:45', () => {
  assert.match(yw.translate('kim tsu halb acht'), /7:30/);
  assert.match(yw.translate('a fertl noch finf'), /5:15/);
  assert.match(yw.translate('a fertl tsu acht'), /7:45/);
  assert.match(yw.translate('zibn azeyger'), /7 o'clock/);
});

test('Hebrew letters are read', () => {
  assert.equal(yw.looksYiddish('ווען איז מנחה אין מאנסי'), true);
  assert.equal(rules('ווען איז מנחה אין מאנסי').do, 'minyan');
});

test('plain English is left alone', () => {
  for (const s of ['call mom', 'what is the weather', 'when is mincha in monsey', 'i need a lamp']) assert.equal(yw.looksYiddish(s), false, s);
});

test('everyday wordings go to the right place', () => {
  assert.deepEqual(rules('Call me Tuesday at 6:30 for Mincha'), { do: 'cant', what: 'reminders' });
  assert.equal(rules('I need a car at 3:00 from Monsey to Lakewood').do, 'car');
  assert.equal(rules('How long does it take to drive from Lakewood to Baltimore?').do, 'directions');
  assert.equal(rules('What is the address of Dovid Testman in Lakewood?').do, 'find');
  assert.equal(rules('Where can I borrow a folding table in Monsey?').do, 'gemach');
  assert.equal(rules('Where do you get a siddur in Toronto?').do, 'nearby');
  assert.equal(rules('Is there an electrician in Passaic?').do, 'nearby');
  assert.equal(rules('Will it be rainy tomorrow in Monsey?').do, 'weather');
  assert.equal(rules('I need two packages of napkins').do, 'shop');
  assert.equal(rules('call mom').do, 'call');
  assert.equal(rules('where is there a minyan in London').do, 'minyan');
});
