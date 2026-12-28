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
