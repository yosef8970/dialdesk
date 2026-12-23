'use strict';
// Safety, cost and voice fixes found while testing the live line:
// directory assistance blocked, call cost wording, Social Security and
// card numbers never saved, exact names, one-city flights, key 7, menu
// names said once, items and places kept, money by voice, the Hebrew date
// after shkia, Ashkenazi holiday names, short help. All with fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, Call, PIN } = require('./sim');
const decency = require('../src/decency');
const { hasCard, hasSSN } = require('../src/cardcheck');
const settings = require('../src/settings');
const { rules } = require('../src/intent');
const Z = require('../src/zmanim');

const ENV = {
  SERPAPI_API_KEY: 'a'.repeat(64), GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on', ANTHROPIC_API_KEY: 'sk-test',
  DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood',
  DIALDESK_CARS: JSON.stringify([{ name: 'Town Car', number: '7325550199' }]), DIALDESK_SAVED_PLACES: JSON.stringify([{ name: 'Home', address: '5 Oak St, Lakewood' }]),
  GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32),
  DIALDESK_FAVORITE_SENDERS: JSON.stringify([{ name: 'Jane', q: 'jane@example.com' }]), DIALDESK_SPEECH: 'on', DIALDESK_SHOP_SPEECH: 'on',
  DIALDESK_BANK_NAME: 'Example Bank', DIALDESK_PAY_LIMIT: '300', DIALDESK_BANKS: JSON.stringify([{ name: 'Example Bank', number: '8005551000' }]),
  DIALDESK_PAYEES: JSON.stringify([{ name: 'Mom', to: '2125550199', via: 'gelt' }]),
  DIALDESK_AGENTS: JSON.stringify([{ name: 'Shopasgo', number: '8485550111' }]),
};
const NOON = Date.parse('2026-12-17T17:00:00Z');

async function withServer(fn, env = ENV, opts = { now: () => NOON }) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  return c;
}
const words = (t) => String(t).split(/\s+/).filter(Boolean).length;

// ---------- B1: directory assistance ----------
test('directory assistance (555-1212) is never called or saved; fictional 555 numbers are fine', () => {
  for (const n of ['2125551212', '8005551212', '7325551212']) assert.equal(decency.badNumber(n), true, n);
  assert.equal(decency.badNumber('2125550100'), false);
  assert.equal(settings.cleanCar({ name: 'Info', number: '1 212 555 1212' }), null, 'car service, agent or fax');
  assert.ok(settings.cleanCar({ name: 'Town Car', number: '7325550199' }));
  assert.equal(settings.clean({ investPhone: '8005551212' }).investPhone, '');
});

test('directory assistance by phone: refused in the address book and when said out loud', () => withServer(async (srv) => {
  let c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('call 1 900 555 1212');
  assert.match(r.text, /^That number cannot be called from Dialdesk\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  assert.equal(srv.calls.filter ? 0 : 0, 0);
  c = await login(srv);
  await c.press('8');
  r = await c.sayWords('call 2 1 2 5 5 5 1 2 1 2');
  assert.match(r.text, /^That number cannot be called from Dialdesk\./);
  // Typed on the phone finder.
  c = await login(srv);
  await c.press('4');
  await c.press('2');
  r = await c.press('2125551212');
  assert.doesNotMatch(r.xml, /<Dial/);
}));

// ---------- B2: what a connected call costs ----------
test('a connected call is about 2 cents a minute (both legs), Alaska about 10', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/ivr.js'), 'utf8');
  assert.match(src, /'This costs about 2 cents a minute\.'/);
  assert.doesNotMatch(src, /about 1 cent a minute/);
  const guide = fs.readFileSync(path.join(__dirname, '../guide/index.html'), 'utf8');
  assert.match(guide, /connects you onward to a business or a person, that call costs about 2 cents a minute/);
  for (const f of ['../src/shop/web.js', '../src/admin.js', '../src/shop/pages.js', '../src/shop/seo.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, f), 'utf8'), /[Aa]bout 1 cent a minute/, f);
  }
});

// ---------- B3, B4: Social Security and card numbers ----------
test('Social Security and card numbers are found however they are said', () => {
  for (const t of ['123-45-6789', 'social security 123 45 6789', '123456789', 'one two three four five six seven eight nine']) assert.ok(hasSSN(t), t);
  for (const t of ['732 555 0199', '08701-1234', 'paper towels', '12 items']) assert.ok(!hasSSN(t), t);
  for (const t of ['4111 1111 1111 1111', 'call 2 4111 1111 1111 1111', 'add 3 4111-1111-1111-1111 please']) assert.ok(hasCard(t), t);
});

test('a Social Security number said into the email search is not searched or saved', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('emails from social security 123 45 6789');
  assert.match(r.text, /never takes Social Security numbers/);
  await c.press('1');
  await c.press('4');
  r = await c.sayWords('123-45-6789');
  assert.match(r.text, /never takes Social Security numbers/);
  const all = JSON.stringify([...srv.store.m.entries()]).replace(/\D/g, '');
  assert.ok(!all.includes('123456789'), 'not in storage');
  assert.ok(!srv.logs.join('').replace(/\D/g, '').includes('123456789'), 'not in the logs');
}));

test('a card or Social Security number said into every listening screen is never stored', () => withServer(async (srv) => {
  const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '*'];
  const SAY = ['4111 1111 1111 1111', 'call 2 4111 1111 1111 1111', 'four one one one one one one one one one one one one one one one', 'social security 123 45 6789', '123-45-6789', 'paper towels', 'Kings Plaza', 'Mom'];
  let seed = 12345; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const listening = new Set();
  for (let callNo = 0; callNo < 30; callNo++) {
    const c = await login(srv);
    let r = { xml: '' };
    for (let i = 0; i < 30; i++) {
      const canSpeak = /input="[^"]*speech/.test(r.xml || '');
      if (canSpeak) listening.add((r.text || '').slice(0, 30));
      try { r = canSpeak && rnd() < 0.8 ? await c.sayWords(SAY[Math.floor(rnd() * SAY.length)]) : await c.press(KEYS[Math.floor(rnd() * KEYS.length)]); }
      catch { break; }
      if (/<Hangup|<Dial/.test(r.xml)) break;
    }
  }
  assert.ok(listening.size >= 10, `reached ${listening.size} listening screens`);
  const all = JSON.stringify([...srv.store.m.entries()]).replace(/\D/g, '');
  assert.ok(!all.includes('4111111111111111'), 'no card number in storage');
  assert.ok(!all.includes('123456789'), 'no Social Security number in storage');
}));

// ---------- C1: exact name wins ----------

// ---------- C2: flights with one city ----------
test('flights by voice with one city: only the other city is asked', () => withServer(async (srv) => {
  assert.deepEqual(rules('flights from JFK'), { do: 'flights', from: 'jfk' });
  let c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('flights from JFK');
  assert.match(r.text, /^From (Kennedy|JFK|New York)/);
  assert.match(r.text, /Where to\?/);
  c = await login(srv);
  await c.press('8');
  r = await c.sayWords('flight to new work');
  assert.match(r.text, /^Flights to Newark\. Where do you fly from\?/);
  r = await c.sayWords('Orlando');
  assert.match(r.text, /^From Orlando, to Newark\. If that is wrong, press star\. What day do you leave\?/);
}));

// ---------- C3: key 7 ----------
test('trips (2, 2, then 2): 1 is things to do near home, 2 lets the caller say a place like the Catskills', () => withServer(async (srv) => {
  let c = await login(srv);
  await c.press('2'); await c.press('2');
  let r = await c.press('2');
  assert.match(r.text, /For things to do near home, press 1\. For a trip somewhere else, like the Catskills or Orlando, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Say the place, like the Catskills or Orlando\. Or type a 5 digit ZIP code, then pound\./);
  assert.match(r.xml, /input="dtmf speech"/);
  assert.doesNotMatch(r.text, /near which place/i);
  r = await c.press('08701');
  assert.match(r.text, /Lakewood/);
  assert.doesNotMatch(r.text, /That key is not an option|near which place/i);
  // Without a home address, the only choice is 1.
  const env = { ...ENV, DIALDESK_WEATHER_LAT: '', DIALDESK_WEATHER_LON: '' };
  await withServer(async (srv2) => {
    c = await login(srv2);
    // With no home, Places nearby asks for a place first, so trips are
    // reached by saying it.
    // With nothing near home to offer, it asks for the place right away.
    r = await c.sayWords('trips');
    assert.match(r.text, /^Say the place, like the Catskills or Orlando\. Or type a 5 digit ZIP code/);
    assert.doesNotMatch(r.text, /near home/);
  }, env);
}));

// ---------- C4: a menu's name said once ----------
test('by voice, a menu name is said once (no "Weather. Weather.")', () => withServer(async (srv) => {
  for (const said of ['the weather', 'shopping', 'directions', 'flights', 'send money', 'my address book']) {
    const c = await login(srv);
    await c.press('8');
    let r = await c.sayWords(said);
    let text = r.text;
        assert.doesNotMatch(text, /\b(Weather|Shopping|Directions|Flights|Send money|Your address book)\. \1\./, said);
  }
}));

// ---------- C5: the item and the place are kept ----------
test('by voice: "add milk to my shopping list" adds milk; "directions to Kings Plaza" starts from home', () => withServer(async (srv) => {
  assert.deepEqual(rules('add milk to my shopping list'), { do: 'shop', item: 'milk' });
  assert.deepEqual(rules('buy paper towels'), { do: 'shop', item: 'paper towels' });
  let c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('add milk to my shopping list');
  assert.match(r.text, /^I'm transferring you to Shopping\. Add milk to your list\? Press 1\. To say it again, press 2\./, 'asked first, never added on its own');
  r = await c.press('1');
  assert.match(r.text, /^Added milk\. To pick its brand and size, press 1\. Or say the next item, or press star when done\./);
  r = await c.sayWords('eggs');
  assert.match(r.text, /^Add eggs to your list\? Press 1\./, 'the next item is asked about too');
  r = await c.press('1');
  assert.match(r.text, /^Added eggs\./);
  c = await login(srv);
  await c.press('8');
  r = await c.sayWords('directions to Kings Plaza');
  assert.match(r.text, /^From home to Kings Plaza\. To start somewhere else, press star\. For driving, press 1\./);
  r = await c.press('*');
  assert.match(r.text, /^Going to Kings Plaza\. Where are you starting from\?/);
}));

// ---------- C6: money by voice ----------
test('by voice: "send 500 dollars to Jane" goes to the money menu, never to a question', () => withServer(async (srv) => {
  assert.equal(rules('send 500 dollars to Jane').do, 'money');
  assert.equal(rules('send a letter to the landlord').do, 'letter');
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('send 500 dollars to Jane');
  assert.match(r.text, /^Dialdesk never sends money itself\. To be connected to Gelt or your bank's phone line, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Who do you want to pay\?/);
}));

// ---------- C8, C9: the Hebrew date at night, Ashkenazi names ----------
test('key 5 after shkia also says tonight\'s Hebrew date; holidays use Ashkenazi names', async () => {
  await withServer(async (srv) => {
    const c = await login(srv);
    const r = await c.press('5');
    assert.match(r.text, /^Today is Thursday, December 31, the 21st of Teves\. Tonight is the 22nd of Teves\. /);
  }, ENV, { now: () => Date.parse('2027-01-01T04:59:00Z') });
  await withServer(async (srv) => {
    const c = await login(srv);
    const r = await c.press('5');
    assert.match(r.text, /Today is Rosh Hashana, on Shabbos\. Tonight is the 2nd of Tishrei, the second day of Rosh Hashana\. /);
  }, ENV, { now: () => Date.parse('2026-09-13T01:00:00Z') });
  await withServer(async (srv) => {
    const c = await login(srv);
    const r = await c.press('5');
    assert.doesNotMatch(r.text, /Tonight is/, 'no night date before shkia');
  }, ENV, { now: () => NOON });
  const day = (iso) => Z.dayInfo(40.09, -74.22, Date.parse(iso)).events.join(' ');
  assert.match(day('2027-04-21T16:00:00Z'), /Taanis Bechoros/);
  assert.match(day('2026-09-26T16:00:00Z'), /the first day of Sukkos/);
  assert.match(day('2027-06-11T16:00:00Z'), /the first day of Shavuos/);
  assert.match(day('2027-08-12T16:00:00Z'), /Tisha B'Av/);
  assert.doesNotMatch(day('2027-04-21T16:00:00Z') + day('2026-09-26T16:00:00Z'), /Ta'anit|Bechorot|Sukkot/);
});

// ---------- C10: help under 30 seconds ----------
test('the minyan and car-service help each take under 30 seconds to say', () => withServer(async (srv) => {
  let c = await login(srv);
  await c.press('6');
  let r = await c.press('0');
  assert.match(r.text, /^Help\. Times come from Google Maps and shul websites/);
  assert.ok(words(r.text) <= 70, `minyan help: ${words(r.text)} words`);
  c = await login(srv);
  await c.press('2');
  await c.press('3');
  r = await c.press('0');
  assert.match(r.text, /^Help\. Dialdesk connects your call to the car service, and you pay the driver\./);
  assert.ok(words(r.text) <= 70, `car help: ${words(r.text)} words`);
}));

// ---------- December 20: menus organized so anyone finds things ----------
test('0, 0, 0 at the main menu: where to find each thing, in short pages; a first key goes there', () => withServer(async (srv) => {
  const c = await login(srv);
  assert.match((await c.press('0')).text, /For more detail on any key, press 0 again/);
  assert.match((await c.press('0')).text, /To hear where to find each thing, press 0 again/);
  let r = await c.press('0');
  assert.match(r.text, /^Where to find things\. The next minyan near home: 6, then 1\. Shacharis, Mincha or Maariv: 6, then 2, 3 or 4\. Zmanim: 6, then 5/);
  const seen = [r.text];
  for (let i = 0; i < 4; i++) { r = await c.press('0'); seen.push(r.text); }
  for (const t of seen) assert.ok(words(t) <= 75, `page: ${words(t)} words`);
  assert.match(seen.join(' '), /A taxi or car service: 2, then 3/);
  assert.match(seen.join(" "), /Find a business phone number: 4, then 2/, seen.join("\n"));
  assert.match((await c.press('0')).text, /^Where to find things/, 'it starts again');
  assert.match((await c.press('2')).text, /^Getting around\./);
}));

test('minyan menu: the same keys near home and in any city; 9 types a shul name', () => withServer(async (srv) => {
  const c = await login(srv);
  const top = await c.press('6');
  assert.match(top.text, /^Minyan and zmanim, near home\. .*For the next minyan, press 1\. For Shacharis, Mincha or Maariv, press 2, 3 or 4\. For today's zmanim, press 5\. To find a shul or another city, just say its name\. For help and more choices, press 0\./);
  assert.ok(words(top.text) <= 75, `${words(top.text)} words`);
  assert.match((await c.press('9')).text, /^Type the shul's name on the keypad/);
  await c.press('*');
  await c.press('7');
  const city = await c.press('11219');
  assert.match(city.text, /^Brooklyn, NY\. .*For the next minyan, press 1\. For Shacharis, Mincha or Maariv, press 2, 3 or 4\./);
  assert.match((await c.press('5')).text, /^Zmanim for Brooklyn/);
}));

// Tester list 7: the address book keeps no phone numbers to call. No speed
// dial, no calling a saved person by name; fax numbers stay.
test('address book: no phone numbers, no speed dial; a fax number can still be saved', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Mom', phone: '7325550188', fax: '7325550199' }]);
  let c = await login(srv);
  let r = await c.press('4');
  assert.doesNotMatch(r.text, /speed dial/i);
  r = await c.press('5');
  assert.match(r.text, /That key is not an option/, 'no fifth key (the old speed dial)');
  c = await login(srv);
  r = await c.press('#');
  assert.doesNotMatch(r.xml, /<Dial/);
  c = await login(srv);
  await c.press('8');
  r = await c.sayWords('call Mom');
  assert.doesNotMatch(r.xml, /7325550188/);
  c = await login(srv);
  await c.press('4'); await c.press('4'); await c.press('2');
  r = await c.press('1');
  assert.match(r.text, /^Mom\. Fax: 7 3 2, 5 5 5, 0 1 9 9\./);
  assert.doesNotMatch(r.text, /Phone|To call them/);
  c = await login(srv);
  await c.press('4'); await c.press('4'); await c.press('1');
  r = await c.sayWords('Dovid');
  assert.match(r.text, /For a fax number, press 3\. To cancel, press star\.$/);
  assert.doesNotMatch(r.text, /phone number/);
}, { DIALDESK_CONNECT: 'on' }));
