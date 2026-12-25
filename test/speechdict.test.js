'use strict';
// Owner, V5/N1f: the speech dictionary's 10,600 test sentences
// (data/speech/utterances-and-variants.csv), said plainly and as the speech
// recognizer mishears them. Each must reach the right kind of answer.
// Goals: 95% or better plain, 85% or better misheard. Scores are printed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { rules } = require('../src/intent');
const E = require('../src/emergency');

// The kinds of answer that are right for each kind of sentence. A
// hechsher question goes to the question answerer, and "restaurants with
// Star-K" to Places nearby. An emergency word is caught first (T32).
const OK = {
  davening_minyan: ['minyan'], zmanim: ['zmanim', 'fast'], candle_lighting: ['zmanim', 'minyan'],
  yom_tov: ['holiday', 'zmanim', 'fast', 'today'], parsha_calendar: ['today', 'zmanim', 'minyan', 'holiday'],
  kosher_food: ['nearby', 'find'], hechsher_lookup: ['ask', 'cant', 'nearby'],
  chesed_org: ['find', 'nearby', 'emergency'], shul_info: ['minyan', 'directions', 'find', 'nearby'],
  community_lookup: ['ask', 'find', 'nearby', 'cant', 'emergency'],
};

test('V5: speech dictionary sentences, plain 95% and misheard 85% or better', { timeout: 120000 }, () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'data', 'speech', 'utterances-and-variants.csv'), 'utf8').replace(/^\uFEFF/, '');
  const rows = text.split(/\r?\n/).slice(1).map((l) => l.split(',')).filter((r) => r[0] === 'utterance_test_case');
  assert.ok(rows.length >= 10000, `only ${rows.length} test sentences`);
  const kind = (said) => (E.detect(said) ? 'emergency' : rules(said).do);
  let plain = 0, mis = 0; const misses = {};
  for (const r of rows) {
    const want = OK[r[1]];
    assert.ok(want, `unknown kind ${r[1]}`);
    if (want.includes(kind(r[6]))) plain++; else misses[r[1]] = (misses[r[1]] || 0) + 1;
    if (want.includes(kind(r[8]))) mis++;
  }
  const p = Math.round((plain / rows.length) * 1000) / 10, m = Math.round((mis / rows.length) * 1000) / 10;
  console.log(`# speech dictionary: plain ${p}%, misheard ${m}% (${rows.length} sentences)`);
  console.log(`# plain misses by kind: ${JSON.stringify(misses)}`);
  assert.ok(p >= 95, `plain ${p}% is under 95%`);
  assert.ok(m >= 85, `misheard ${m}% is under 85%`);
});

test('V5: the correction step never changes everyday phrases that already work', () => {
  for (const [said, kindWant] of [['how tall is Mount Everest', 'ask'], ['any emails from Yakov', 'mailq'], ['did American Express send me an email today', 'mailq'], ['give me a list of shuls in lakewood', 'minyan'], ['what is the weather tomorrow', 'weather']])
    assert.equal(rules(said).do, kindWant, said);
  assert.deepEqual(rules('mincha in west get'), { do: 'minyan', prayer: 'm', place: 'westgate' });
  assert.equal(rules('address for zichron binyomin in Sunset Park').do, 'minyan');
});
