'use strict';
// Owner's Dec 24 afternoon list: 2a-2e and 4e-4h. Made-up names, 555
// numbers and fake services only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const demoLib = require('../src/demo');
const H = require('../src/heard');

const NOW = { now: () => Date.parse('2026-12-10T19:00:00Z') };
async function login(srv) { const c = new Call(srv); c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN); return c; }
async function demo(list) {
  const d = demoLib.createDemo();
  let r = (await d.step({})).body;
  const out = [];
  for (const s of list) { r = (await d.step({ id: r.id, next: r.next, ...(typeof s === 'string' ? { digits: s } : s) })).body; out.push(r.say); }
  return out;
}

test('2c: names said in pieces or a little off match saved names and stores', () => {
  const book = [{ name: 'Jane Klein' }, { name: 'ShopRite' }, { name: 'Moshe Klein' }];
  assert.equal(H.matchName('shop rite', book, (x) => x.name).name, 'ShopRite');
  assert.equal(H.matchName('the shoprite', book, (x) => x.name).name, 'ShopRite');
  assert.equal(H.matchName('walmart', book, (x) => x.name), null);
  assert.equal(H.chainName('shop rite in lakewood'), 'ShopRite in lakewood');
  assert.equal(H.chainName('home depot'), 'Home Depot');
  assert.equal(H.chainName('pizza'), 'pizza');
});

test('2c: "directions to shop rite" goes to the saved place ShopRite', { timeout: 120000 }, async () => {
  const srv = await startServer({ DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_SAVED_PLACES: JSON.stringify([{ name: 'ShopRite', address: '1 Main St, Lakewood, NJ 08701' }]) }, NOW);
  try {
    for (const w of ['directions to shop rite', 'directions to shoprite']) {
      const c = await login(srv);
      const r = await c.sayWords(w, 0.7);
      assert.match(r.text, /^Going to ShopRite\./, w);
    }
  } finally { await srv.close(); }
});

test('2b: the first ZIP typed for shkia becomes the home ZIP; weather no longer asks', { timeout: 120000 }, async () => {
  const srv = await startServer({ DIALDESK_CONNECT: 'on' }, NOW);
  try {
    let c = await login(srv);
    let r = await c.sayWords('what time is shkia', 0.7);
    assert.match(r.text, /I will keep it as your home ZIP code/);
    r = await c.press('08701');
    assert.match(r.text, /^I saved ZIP code 0 8 7 0 1 as your home, so I will not ask again\./);
    assert.match(r.text, /Shkia, sunset, today in Lakewood, NJ is at/);
    assert.equal((await srv.store.get('settings')).homeZip, '08701');
    c = await login(srv);
    r = await c.sayWords('what is the weather', 0.7);
    assert.match(r.text, /^Weather for Lakewood, NJ\./);
  } finally { await srv.close(); }
});

test('2b: a saved place named Home gives the home ZIP', () => {
  const { applySettings } = require('../src/settings');
  const env = applySettings({}, { places: [{ name: 'Home', address: '7 Oak Lane, Lakewood, NJ 08701' }] });
  assert.match(env.DIALDESK_WEATHER_PLACE || '', /Lakewood/);
});

test('2a, 4e, 4f, 4g, 4h: the website demo', { timeout: 120000 }, async () => {
  const [greet, mincha] = await demo(['123456#', { speech: 'when is mincha in lakewood' }]);
  assert.doesNotMatch(greet, /Our new name is Dialjet/);
  assert.match(mincha, /^Mincha, near lakewood\./);
  assert.doesNotMatch(mincha, /Say a shul's name, or a city/);
  const [pin] = await demo([{ speech: 'hello there' }]);
  assert.match(pin, /^Please type it on the keypad\. /);
  assert.doesNotMatch(pin, /not correct/);
  const [, zinc] = await demo(['123456#', { speech: 'what is my zinc balance' }]);
  assert.match(zinc, /In the real Dialjet/);
  const [, jane] = await demo(['123456#', { speech: 'when did Jane send me an email' }]);
  assert.match(jane, /^I didn't find any email from Jane\./);
});
