'use strict';
// A shul by name, said any way (owner, Jan 1): the finder, and the phone.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/shulfind');
const { startServer, Call, PIN } = require('./sim');

test('a name spelled or heard another way is the listed shul', () => {
  for (const [said, want] of [
    ['when is mincha at tif eres avos', /Tiferes Avos/], ['maariv at young israel of teaneck', /Young Israel of Teaneck/],
    ['aish hatorah in hollywood', /Aish HaTorah/i], ['the shaarei sion shul', /Shaarei Zion/], ['find me the bobov shul in monsey', /^Bobov$/],
    ['listen davening at ahavas shulem no i mean bobov in monsey', /^Bobov$/],
  ]) { const v = F.find(said); assert.ok(v.list.some((x) => want.test(x.name)), said); }
});
test('not sure: said back, and only a real name is a name', () => {
  assert.equal(F.find('zick ron yida in williamsburg').sure, false);
  assert.equal(F.find('me surah in borough park').sure, false);
  for (const t of ['the shul', 'bais medrash', 'a minyan in flatbush', 'blimblam']) assert.equal(F.find(t).how, 'none', t);
  for (const t of ['flatbush minyan', 'community synagogue of monsey', 'beachwood kehilla']) assert.equal(F.find(t).how, 'one', t);
});
test('a listed shul taken by another feature comes back to the minyan finder, other requests do not', () => {
  assert.equal(F.instead('aish hatorah in hollywood', { do: 'nearby' }).do, 'minyan');
  for (const t of ['a pharmacy in monsey', 'kosher pizza near me', 'a bakery in boro park', 'gas in lakewood', 'the phone number of the bobov shul']) assert.equal(F.instead(t, { do: 'nearby' }), null, t);
});
test('every listed shul has a place to search by', () => {
  const L = require('../src/localdata');
  assert.deepEqual(L.shulsAll().filter((x) => !L.whereIs(x)).map((x) => x.name), []);
});
test('made-up sentences: none goes to the wrong shul', () => {
  const r = require('../scripts/shul-million').run(4242, 2500, 9).c;
  assert.ok(r.wrong <= 1, `wrong ${r.wrong}`); assert.ok(r.right / r.n > 0.975, `right ${r.right}`);
});
test('on the phone, with no Google Maps', async (t) => {
  const srv = await startServer({ GOOGLE_MAPS_KEY: '', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood', DIALDESK_SPEECH: 'on' }, { now: () => Date.parse('2026-12-17T17:00:00Z') });
  t.after(() => srv.close());
  const ask = async (w) => { const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN); return [c, await c.sayWords(w)]; };
  let [c, r] = await ask('mincha at zick ron yida in williamsburg');
  assert.match(r.text, /Did you mean Zichron Yida, in Brooklyn\? If yes, press 1/);
  r = await c.press('1'); assert.match(r.text, /^Zichron Yida\. 155 Ross/);
  [c, r] = await ask('find me the bobov shul in monsey');
  assert.match(r.text, /closest to Monsey.*first\. Bobov, Monsey, in that town, press 1/);
  [c, r] = await ask('mincha at blimblam shul');
  assert.match(r.text, /I did not find blimblam shul/);
});
