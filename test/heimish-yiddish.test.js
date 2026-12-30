'use strict';
// Heimish English and Yiddish said in English letters reach the same answers
// as plain English. Made-up names only.
const test = require('node:test');
const assert = require('node:assert');
const { rules, heimishPlain } = require('../src/intent');
const Y = require('../src/yiddish');
const org = require('../src/organizer');

test('Yiddish times: halb draa is 2:30, a fertl tsi acht is 7:45, a fertl nuch naan is 9:15', () => {
  assert.equal(Y.toEnglish('vek mich oyf zintig halb draa'), 'wake me up sunday at 2:30');
  assert.match(Y.toEnglish('rif tsirik avi testman haant a fertl tsi acht'), /at 7:45$/);
  assert.match(Y.toEnglish('ruf a hoyt doktor un mach an apoyntment fraatig a fertl nuch naan'), /at 9:15$/);
  assert.match(Y.toEnglish('vek mich oyf mitvoch halbacht'), /at 7:30$/);
});

test('plain English is left alone; Yiddish is turned into English words', () => {
  for (const s of ['what is the weather in monsey', 'call avi testman', 'add milk to my list']) assert.equal(Y.toEnglish(s), s);
  assert.equal(Y.toEnglish('vu iz a minyen far minche in boro park'), 'where is a minyan for mincha in boro park');
  assert.equal(Y.toEnglish('ver hot mir geshikt an email'), 'who sent me an email');
});

test('Yiddish requests reach the right feature', () => {
  assert.equal(rules('vu iz a minyen far minche in boro park').do, 'minyan');
  assert.equal(rules('ich darf a kar servis motsei shabbos fir azeyger tsu koni ayland evenyu').do, 'car');
  assert.equal(rules('ven makht tsu Pizza Plus in Spring Valley').do !== 'ask', true);
  assert.equal(org.understand(heimishPlain('vek mich oyf zintig halb draa'), '2026-12-30').k, 'r');
  assert.equal(rules('a kolel in monro zucht an arbeter').do, 'ask');
});

test('heimish English: lead-ins and closings are dropped, Erev Shabbos and Motzei Shabbos are days', () => {
  assert.equal(heimishPlain('Shalom aleichem, when is mincha in Monsey? Yasher koach'), 'when is mincha in Monsey');
  assert.equal(rules('Write down that I need a lamp and charoses').do, 'shop');
  assert.equal(rules("Who's driving from Flatbush to Lakewood Erev Shabbos at 2:00?").do, 'ask');
  assert.equal(rules('I need to get candles in London Tuesday').do, 'shop');
  assert.equal(rules("I'm looking for Avi Testman, he lives on Route 59").do, 'find');
});

test('tell me about something is still a question, and the old routes still hold', () => {
  assert.equal(rules('tell me about the rambam').do, 'ask');
  assert.equal(rules('tell me a dvar torah').do, 'ask');
  assert.deepEqual(rules('will it rain on shabbos'), { do: 'weather', day: 'shabbos' });
  assert.equal(rules('i want to buy scotch tape for packing').item, 'scotch tape');
  assert.equal(rules('tell me, is there kollel the day after tomorrow in linden').do, 'ask');
});
