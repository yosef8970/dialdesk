'use strict';
// Every day's spoken Jewish-calendar text over two years, in and out of
// Israel: no hebcal short names (CH''M), no doubled apostrophes, nothing in
// capitals that the phone voice would spell out letter by letter.
const test = require('node:test');
const assert = require('node:assert/strict');
const Z = require('../src/zmanim');

const BAD = /''|’’|\bCH\b|\b[A-Z]{2,}\b(?<!\bAM|\bPM)/;
const LAT = 40.0821; const LNG = -74.2097; // Lakewood, NJ

test('two years of spoken day notes, parshiyos and fasts: nothing spelled out', () => {
  const seen = new Set();
  const start = Date.parse('2027-01-01T17:00:00Z');
  for (let d = 0; d < 730; d++) {
    const t = start + d * 86400000;
    const info = Z.dayInfo(LAT, LNG, t);
    const said = [Z.sayDayNote(info), Z.parshaOf(t, 'America/New_York', false), Z.parshaOf(t, 'America/New_York', true), info.hebrew, ...(info.names || [])].filter(Boolean);
    const f = Z.nextFast(LAT, LNG, t);
    if (f && typeof f === 'string') said.push(f); else if (f && f.say) said.push(f.say);
    for (const s of said) { assert.doesNotMatch(String(s), BAD, s); seen.add(String(s)); }
  }
  const all = [...seen].join('\n');
  assert.match(all, /day of Pesach, Chol Hamoed/);
  assert.match(all, /day of Sukkos, Chol Hamoed/);
  assert.match(all, /Purim Katan/);
  assert.doesNotMatch(all, /Koton/);
});

test('Shabbos Chol Hamoed is named, not called "no weekly parsha"', () => {
  assert.equal(Z.parshaOf(Date.parse('2027-04-23T17:00:00Z')), 'This Shabbos is Shabbos Chol Hamoed Pesach.');
  assert.equal(Z.parshaOf(Date.parse('2028-04-14T17:00:00Z')), 'This Shabbos is Shabbos Chol Hamoed Pesach.');
  assert.equal(Z.parshaOf(Date.parse('2028-10-06T17:00:00Z')), 'This Shabbos is Shabbos Chol Hamoed Sukkos.');
  assert.equal(Z.parshaOf(Date.parse('2027-10-22T17:00:00Z')), 'This Shabbos is Yom Tov, so there is no weekly parsha.');
  assert.equal(Z.holidayName('Pesach III (CH’’M)'), 'the third day of Pesach, Chol Hamoed');
});
