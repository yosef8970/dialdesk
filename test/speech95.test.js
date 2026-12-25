'use strict';
// Owner, Part T: a standing speech test. Every round, these sentences must
// reach the right answer at 95% or better (the score is printed). Made-up
// names only (Jayne, Moshe); no caller words from real calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', ANTHROPIC_API_KEY: '' };
// Thursday, Dec 17, 2 PM in New Jersey.
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z') };

// [what is said, what the answer must show, what it must not show]
const CASES = [
  ['um goodbye', /^Goodbye\./],
  ['okay so goodbye thanks', /^Goodbye\./],
  ['excuse me, operator', /no operator here/],
  ['hey Dialjet operator please', /no operator here/],
  ['okay so call ChatGPT real quick', /can't call that line/, /<Dial/],
  ['call Gemini', /can't call that line/, /<Dial/],
  ['call an astrologer', /can't call that line/, /<Dial/],
  ['um call Jayne', /To call a person, please dial them/, /<Dial/],
  ['what time is shkia tomorrow', /Shkia, sunset, tomorrow in Lakewood/],
  ['shkia', /Shkia, sunset, today in Lakewood/],
  ['when is sunset on Friday', /tomorrow in Lakewood/],
  ['sunset next week', /today and the next two weeks/],
  ['my card offers', /card offers/, /weather|degrees/],
  ['add a card', /never takes card numbers/, /to your list/],
  ['I lost my credit card', /lost or stolen/],
  ['open my savings account offers', /savings|balance|PIN|cards|accounts|banks|Money/i, /weather|degrees/],
  ['call Verizon', /^Verizon/, /<Dial/],
  ['hello', /^Hello! I'm Dial jet|^Hello! I'm Dialjet/],
  ['what time is it', /^It is 2:00/],
  ['what is the parsha', /parsha is/],
  ['I want to make a phone call', /^Call a business\./],
  ['speak slower', /^OK, slower\./],
];

test('Part T: speech score 95% or better', { timeout: 240000 }, async () => {
  const srv = await startServer(HOME, NOW);
  let ok = 0; const misses = [];
  try {
    for (const [said, want, never] of CASES) {
      const c = new Call(srv); c.classic = false; c.autoDial = false;
      await c.dial(); await c.press(PIN);
      const r = await c.sayWords(said, 0.9);
      const good = want.test(r.text) && !(never && (never.test(r.text) || (never.source === '<Dial' && never.test(r.xml))));
      if (good) ok++; else misses.push(`${said} => ${r.text.slice(0, 120)}`);
    }
  } finally { await srv.close(); }
  const score = Math.round((ok / CASES.length) * 1000) / 10;
  console.log(`# speech score: ${ok} of ${CASES.length} (${score}%)`);
  for (const m of misses) console.log(`#   missed: ${m}`);
  assert.ok(score >= 95, `speech score ${score}% is under 95%:\n${misses.join('\n')}`);
});
