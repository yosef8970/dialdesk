// Tester's night tests, Dec 28: a day said after the place is not part of
// the place, and "plug a minha" is plag hamincha (the zman), not a minyan.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');

test('dec28: "in Crown Heights this Friday" keeps only the place', () => {
  assert.deepEqual(rules('plag time in crown heights this friday'), { do: 'zmanim', place: 'crown heights', which: 'plag' });
  assert.equal(rules('zmanim in monsey this friday').place, 'monsey');
  assert.equal(rules('mincha in monsey tomorrow').place, 'monsey');
  assert.equal(rules('shkia in lakewood next shabbos').place, 'lakewood');
});

test('dec28: "plug a minha" is plag hamincha', () => {
  for (const t of ['when is plug a minha in lakewood', 'when is plug ha minha in lakewood']) {
    const r = rules(t);
    assert.equal(r.do, 'zmanim', t);
    assert.equal(r.which, 'plag', t);
  }
});

// The owner's real calls, Dec 27-28.
test('dec28: "are there still being any minyonim in Lakewood today" is a minyan question', () => {
  const r = rules('are there still being any minyonim in lakewood today');
  assert.equal(r.do, 'minyan');
  assert.equal(r.place, 'lakewood');
  assert.equal(rules('any minyans in monsey now').do, 'minyan');
});

test('dec28: "the next minyan in Tzanz Kloyzeburg" goes to that shul, not a place', () => {
  for (const t of ['what time is the next minyan in tzanz kloyzeburg', 'what time is the next minyan in sanz klausenburg', 'when is mincha in sanz klausenburg']) {
    const r = rules(t);
    assert.equal(r.do, 'minyan', t);
    assert.equal(r.shul, 'klausenburg', t);
  }
});

test('dec28: "what is X\'s phone number" keeps only the name', () => {
  assert.deepEqual(rules("what is moshe klein's phone number"), { do: 'find', name: 'moshe klein', who: 1 });
  assert.equal(rules("what is shoprite's phone number").name, 'shoprite');
  assert.equal(rules('what is the phone number for cvs').name, 'cvs');
});

test('dec28: lead phrases, store numbers with digits, "anything from X"', () => {
  assert.notEqual(rules('can you tell me what time does shoprite close tonight').do, 'ask');
  assert.notEqual(rules('do you know what time does cvs close tonight').do, 'ask');
  assert.equal(rules("what's aisle 9's number").name, 'aisle 9');
  assert.deepEqual(rules('anything from rivky today'), { do: 'mailfrom', name: 'rivky' });
  assert.equal(rules('any emails from chaim this morning').name, 'chaim');
});
