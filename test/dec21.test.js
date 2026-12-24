'use strict';
// December 21 2026 call notes: the weather in the home town said with a
// day after it and misspelled, a live agent at a company, fast times.
// All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules } = require('../src/intent');
const Z = require('../src/zmanim');
const { findTown } = require('../src/zips');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', ANTHROPIC_API_KEY: 'sk-test' };
async function withServer(env, fn, at = '2026-12-20T15:00:00Z') {
  const srv = await startServer(env, { now: () => Date.parse(at) });
  try { await fn(srv); } finally { await srv.close(); }
}
async function signIn(srv) {
  const c = new Call(srv); c.classic = false;
  await c.dial(); await c.press(PIN);
  return c;
}

test('intent: misspelled weather with the town in the middle, live agents, fasts', () => {
  assert.deepEqual(rules('whats gonna be the wether in lakewood tomorow'), { do: 'weather', day: 'tomorrow', place: 'lakewood' });
  assert.deepEqual(rules('chat with a live amazon agent'), { do: 'support', name: 'amazon' });
  assert.deepEqual(rules('i want to talk to an amazon agent'), { do: 'support', name: 'amazon' });
  assert.deepEqual(rules('talk to a representative at verizon'), { do: 'support', name: 'verizon' });
  assert.deepEqual(rules('amazon customer service'), { do: 'support', name: 'amazon' });
  // No company named: the operator answer (owner, 6b).
  assert.deepEqual(rules('i want to speak to a live agent'), { do: 'operator' });
  assert.equal(rules('chat with shopasgo').do, 'agent');
  assert.equal(rules('call mom').do, 'call');
  assert.deepEqual(rules('when will the fast be over'), { do: 'fast', when: 'end' });
  assert.deepEqual(rules('what time does the taanis start'), { do: 'fast', when: 'start' });
  assert.equal(rules('when is tisha bav').do, 'fast');
  assert.equal(rules('fast food near me').do, 'nearby');
});

test('towns by name: the home state first, a big city, never a guess between states', () => {
  assert.equal(findTown('lakewood', 'NJ').name, 'Lakewood, New Jersey');
  assert.equal(findTown('monsey', 'NJ').name, 'Monsey, New York');
  assert.equal(findTown('brooklyn', 'NJ').name, 'Brooklyn, New York');
  assert.equal(findTown('monroe', ''), null);
});

test('the next fast: Asara B\'Teves from dawn to nightfall; Yom Kippur and Tisha B\'Av from the sunset before; no Yom Kippur Katan', () => {
  const lat = 40.0821; const lng = -74.2097;
  let f = Z.nextFast(lat, lng, Date.parse('2026-12-20T15:00:00Z'));
  assert.equal(f.name, "Asara B'Teves");
  assert.equal(f.start, Z.dayInfo(lat, lng, Date.parse('2026-12-20T15:00:00Z')).t.alos);
  f = Z.nextFast(lat, lng, Date.parse('2026-12-21T15:00:00Z'));
  assert.equal(f.name, 'Taanis Esther');
  f = Z.nextFast(lat, lng, Date.parse('2027-10-05T15:00:00Z'));
  assert.equal(f.name, 'Yom Kippur');
  assert.ok(f.major);
  assert.deepEqual([f.startDay.d, f.day.d], [10, 11]);
});

test('main menu: "when will the fast be over" on the fast day says when it ends', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  const r = await c.sayWords('when will the fast be over');
  assert.match(r.text, /^Asara B'Teves ends today in Lakewood at nightfall, tzeis, \d+:\d\d P M\./);
}));

test('main menu: the day after, the next fast with its day, start and end', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  const r = await c.sayWords('when is the next fast');
  assert.match(r.text, /^The next fast is Taanis Esther, on Monday, March 22\. In Lakewood, it begins at dawn, alos, .* and ends at nightfall, tzeis, /);
}, '2026-12-21T15:00:00Z'));

test('main menu: the weather in the home town tomorrow is the home forecast, not a ZIP code question', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  const r = await c.sayWords('whats gonna be the wether in lakewood tomorow');
  assert.match(r.text, /^Weather for Lakewood\./);
  assert.doesNotMatch(r.text, /Enter a 5 digit|which place/i);
}));

test('main menu: "chat with a live Amazon agent" goes to contacting Amazon, never to the errand agent or Money', () => withServer(HOME, async (srv) => {
  let c = await signIn(srv);
  let r = await c.sayWords('chat with a live amazon agent');
  assert.match(r.text, /Amazon/);
  assert.doesNotMatch(r.text, /Shopasgo|money|errand/i);
  c = await signIn(srv);
  r = await c.sayWords('i want to talk to an amazon agent');
  assert.match(r.text, /Amazon/);
  assert.doesNotMatch(r.text, /Shopasgo|money|errand/i);
}));

test('shopping: an item said with its brand and size is priced as that one', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  await c.press('3');
  const r = await c.sayWords('bounty paper towels 12 rolls');
  assert.match(r.text, /^One moment, I am checking prices for Bounty paper towels, 12 rolls\./);
}));

test('shul names as the community says them, nothing added', () => {
  const { sayShul } = require('../src/minyan');
  assert.equal(sayShul('Congregation Beth Medrash Govoha'), 'Bais Medrash Govoha');
  assert.equal(sayShul('CONGREGATION AHAVATH TORAH INC'), 'Ahavas Torah');
  assert.equal(sayShul('Young Israel of Lakewood Synagogue'), 'Young Israel of Lakewood');
  assert.equal(sayShul('Agudath Israel of Lakewood - Bais Medrash'), 'Agudas Yisroel of Lakewood, Bais Medrash');
  assert.equal(sayShul('Chabad Jewish Center - Toms River'), 'Chabad Jewish Center');
  assert.equal(sayShul('Beth Israel Synagogue'), 'Bais Yisroel');
  assert.equal(sayShul('The Shul'), 'The Shul');
});

test('davening words go to the minyan finder', () => {
  for (const q of ['leining times', 'mussaf', 'a shtieble near me', 'beis hamedrash near me', 'kriyas hatorah', 'where can i hear megillah', 'vasikin minyan near me']) assert.equal(rules(q).do, 'minyan', q);
  assert.deepEqual(rules('a minyan for mincha maariv'), { do: 'minyan', prayer: 'm', place: 'home' });
});
