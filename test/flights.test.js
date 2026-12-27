'use strict';
// The grouped main menu and flights by phone, against a synthetic
// SerpApi (test/sim.js). No real searches, no calls, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { findAirport, parseDay, airlinePhone } = require('../src/flights');

const NOON = Date.UTC(2026, 11, 16, 17, 0); // Dec 16, 2026, 12:00 PM Eastern
const ENV = { SERPAPI_API_KEY: 'a'.repeat(64), DIALDESK_CONNECT: 'on', GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), DIALDESK_FAVORITE_SENDERS: JSON.stringify([{ name: 'Me', q: 'me@example.com' }]) };

async function withServer(fn, env = ENV) {
  const srv = await startServer(env, { now: () => NOON });
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  const r = await c.press(PIN);
  assert.match(r.text, /^Good (morning|afternoon|evening), and welcome to Dialjet\. (Our new name is Dialjet\. Nothing else changed\. )?(You have (more than )?\d+ new emails?\. )?How may I help\? Say what you need, or press a key\.$/);
  assert.match(r.xml, /input="dtmf speech"/);
  return c;
}

test('airports, dates and airline lines', () => {
  assert.equal(findAirport('Newark airport').code, 'EWR');
  assert.equal(findAirport('to Orlando please').code, 'MCO');
  assert.equal(findAirport('Israel').code, 'TLV');
  assert.equal(findAirport('J F K').code, 'JFK');
  assert.equal(findAirport('Uman').code, 'KBP');
  assert.equal(findAirport('somewhere odd'), null);
  assert.equal(parseDay('0120', NOON), '2027-01-20');
  assert.equal(parseDay('1220', NOON), '2026-12-20');
  assert.equal(parseDay('1310', NOON), null);
  assert.equal(parseDay('0230', NOON), null);
  assert.equal(parseDay('0125', NOON, '2027-01-20'), '2027-01-25');
  assert.equal(airlinePhone('United'), '8008648331');
  assert.equal(airlinePhone('Unknown Air'), null);
});

test('grouped menu: each group is short and star goes back', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('2');
  assert.match(r.text, /^Getting around\. For directions, press 1\. For places nearby, and trips and outings, press 2\. To call a car or taxi, press 3\. For flights, press 4\. To go back, press star\.$/);
  r = await c.press('*');
  assert.match(r.text, /Main menu\./);
  r = await c.press('7');
  assert.match(r.text, /^Money\. To pay someone through your bank's own phone line, press 4\. For help from an agent, like Shopasgo, press 5\. More features can be turned on from your website\./);
  r = await c.press('0');
  assert.match(r.text, /^Help\./);
  r = await c.press('*');                       // back to the same menu after help
  assert.match(r.text, /^Money\./);
  await c.press('*');
  r = await c.press('4');
  assert.match(r.text, /^Calls and contacts\..*For your address book, press 4\./);
  await c.press('*');
  r = await c.press('1');
  assert.match(r.text, /To write an email, press 2\. To track your packages, press 3\. To find emails from someone, press 4\. For folders, press 5\. To send a letter by mail or fax, press 6\./);
}));

test('flights: say from and to, type dates and people, hear the cheapest first with the deal', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  let r = await c.press('4');
  assert.match(r.text, /^Flights\. Where do you fly from\?/);
  r = await c.sayWords('Newark');
  assert.match(r.text, /^From Newark\. If that is wrong, press star\. Where to\?/);
  r = await c.sayWords('Orlando');
  assert.match(r.text, /^To Orlando\. If that is wrong, press star\. What day do you leave\?/);
  r = await c.press('0120');
  assert.match(r.text, /^Leaving Wednesday, January 20\. For one way, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^One way\. How many people/);
  r = await c.press('2');
  assert.match(r.text, /For nonstop flights only, press 1\. For flights with one stop at most, press 2\. For all flights, press 3\./);
  r = await c.press('3');
  assert.match(r.text, /I found 2 flights\. The 1 nonstop flight comes first, cheapest first, then flights with stops\. Good news: prices are lower than usual for this trip\. It usually costs 180 to 320 dollars\./);
  assert.match(r.text, /1\. United, nonstop, leaves 8:05 A M, 214 dollars\. 2\. Spirit, 1 stop, leaves 6 A M, 129 dollars\./);
  const q = new URL(srv.calls.find((x) => x.url.includes('serpapi.com/search')).url).searchParams;
  assert.equal(q.get('departure_id'), 'EWR');
  assert.equal(q.get('arrival_id'), 'MCO');
  assert.equal(q.get('outbound_date'), '2027-01-20');
  assert.equal(q.get('type'), '2');
  assert.equal(q.get('adults'), '2');
  r = await c.press('1');
  assert.match(r.text, /^United, flight UA 1234\. Leaves Wednesday, January 20 at 8:05 A M, arrives 10:50 A M\. nonstop, 2 hours 45 minutes in all\. 214 dollars for 2 people, with one carry-on bag's fee included\. Bags: [^.]*\. To call United and book it, press 1\. To email the details and a booking link, press 2\./);
  // Email the details to someone in the address book.
  r = await c.press('2');
  assert.match(r.text, /^Who should get the email\? For Me, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Sent to Me\./);
  assert.match(r.text, /To have one of your agents book it for you, press 3\./);
  r = await c.press('3');
  assert.match(r.text, /No agents are saved yet/);
  // Book: connect to United's own line; Dialjet never pays.
  r = await c.press('1');
  assert.match(r.text, /You pay the airline yourself\. Connecting you to United\./);
  assert.match(r.xml || JSON.stringify(r), /8008648331/);
  // Next call: Newark is remembered.
  const c2 = new Call(srv); c2.classic = false; await c2.dial(); await c2.press(PIN);
  await c2.press('2');
  r = await c2.press('4');
  assert.match(r.text, /To fly from Newark again, press 1\./);
  r = await c2.press('1');
  assert.match(r.text, /^From Newark\. If that is wrong, press star\. Where to\?/);
}));

test('flights: no key means a plain message, and a bad date is explained', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  const r = await c.press('4');
  // Not said in the menu when off, so not an option (tester T1).
  assert.match(r.text, /^That key is not an option\. Getting around\./);
}, { DIALDESK_CONNECT: 'on' }));

test('flights: round trip asks the return day and searches a round trip', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('4');
  await c.sayWords('Newark'); await c.sayWords('Orlando');
  let r = await c.press('1340');
  assert.match(r.text, /^I could not use that date\./);
  await c.press('0120');
  r = await c.press('0127');
  assert.match(r.text, /^Coming back Wednesday, January 27\./);
  r = await c.press('1');
  r = await c.press('1');
  assert.match(r.text, /I found 1 nonstop flights|Prices are round trip\./);
  assert.match(r.text, /Prices are round trip, with one carry-on bag included/);
  const q = new URL(srv.calls.find((x) => x.url.includes('serpapi.com/search')).url).searchParams;
  assert.equal(q.get('type'), '1');
  assert.equal(q.get('return_date'), '2027-01-27');
  assert.equal(q.get('stops'), '1', 'nonstop only was asked');
}));

test('flights: type the airport code on the keypad, and a misheard city is still found', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('4');
  let r = await c.press('2');
  assert.match(r.text, /Type the 3 letter airport code/);
  r = await c.press('397');
  assert.match(r.text, /^From Newark\./);
  r = await c.sayWords('cleavland');
  assert.match(r.text, /^To Cleveland\./);
}));

test('phone finder: a number typed on the keypad is never connected (owner, Part 9)', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('4');
  let r = await c.press('1');
  assert.doesNotMatch(r.text, /type it now, 10 digits/);
  r = await c.press('7325550100');
  assert.doesNotMatch(r.xml, /<Dial/);
}));

// Tester list 8: a connected call that was busy, unanswered or failed says
// so before the menu; a finished call goes back to the menu quietly.
test('phone finder: busy, no answer and failed calls say why, then the menu; never redialed', () => withServer(async (srv) => {
  const c = await login(srv);
  for (const [status, said] of [['busy', /^The line was busy\. /], ['no-answer', /^No one answered\. /], ['failed', /^The call did not go through\. /], ['completed', /^(?!The line|No one|The call did)/]]) {
    await srv.store.set('myagents', [{ name: 'Avi Travel', number: '7325550100' }]);
    let r = await c.sayWords('call Avi Travel', 0.9);
    if (/press 1/.test(r.text)) r = await c.press('1');
    const act = (r.xml.match(/<Dial[^>]*action="([^"]+)"/) || [])[1];
    assert.ok(act, 'the Dial has a way back');
    r = await c.post(act.replace(/&amp;/g, '&'), { DialCallStatus: status });
    assert.match(r.text, said, status);
    assert.doesNotMatch(r.xml, /<Dial/, 'never redialed');
    assert.match(r.xml, /<Gather/);
    await c.press('*'); await c.press('*'); await c.press('*');
  }
}));

test('flights: an agent books it with you; the flight is read first, your card goes only to them', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('4');
  await c.sayWords('Newark'); await c.sayWords('Orlando');
  let r = await c.press('0120');
  for (let i = 0; i < 4 && !/I found/.test(r.text); i++) r = await c.press(/one way/i.test(r.text) ? '1' : /people|travelers|how many/i.test(r.text) ? '1' : '2');
  r = await c.press('1');
  assert.match(r.text, /To have one of your agents book it for you, press 3\./);
  r = await c.press('3');
  assert.match(r.text, /First, the flight to tell them\. .*flight .*dollars.*Type or say your card number only to them/);
  assert.match(r.text, /Connecting you to Shopasgo/);
  assert.match(r.xml, /\+17325550188/);
}, { ...ENV, DIALDESK_AGENTS: JSON.stringify([{ name: 'Shopasgo', number: '7325550188' }]) }));

test('flights: a slow search runs in the background and the phone checks back', async () => {
  const { createFlights } = require('../src/flights');
  let polls = 0;
  const leg = { airline: 'El Al', flight_number: 'LY 2', duration: 600, departure_airport: { id: 'JFK', time: '2027-03-15 23:00' }, arrival_airport: { id: 'TLV', time: '2027-03-16 16:00' } };
  const fetchImpl = async (u) => {
    const url = String(u);
    const body = url.includes('/search.json') ? { search_metadata: { id: 'abc123def4567890', status: 'Processing' } }
      : ++polls < 2 ? { search_metadata: { id: 'abc123def4567890', status: 'Processing' } }
        : { search_metadata: { id: 'abc123def4567890', status: 'Success' }, best_flights: [{ flights: [leg], total_duration: 600, price: 900 }] };
    return { ok: true, status: 200, json: async () => body };
  };
  const fl = createFlights({ apiKey: 'a'.repeat(64), fetchImpl });
  const a = await fl.submit({ from: 'JFK', to: 'TLV', out: '2027-03-15', adults: 1 });
  assert.deepEqual(a, { done: false, id: 'abc123def4567890' });
  assert.equal((await fl.result(a.id)).done, false);
  const b = await fl.result(a.id);
  assert.equal(b.done, true);
  assert.equal(b.result.list[0].p, 900);
});

test('key 8: "flights from Newark to Tel Aviv" says Flights once and fills in both cities', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('8');
  const r = await c.sayWords('flights from new work to tel a weave');
  assert.doesNotMatch(r.text, /Flights\. Flights\./);
  assert.doesNotMatch(r.text, /Where do you fly from\?/);
  assert.match(r.text, /^From Newark, to Tel Aviv\. If that is wrong, press star\. What day do you leave\?/);
}));

test('flights: "New York" searches its real airports (JFK, LaGuardia, Newark), never the city code that finds nothing', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('4');
  let r = await c.sayWords('New York');
  assert.match(r.text, /^From New York, all airports\./);
  await c.sayWords('Orlando');
  await c.press('0120'); await c.press('1'); await c.press('1');
  r = await c.press('3');
  assert.match(r.text, /I found 2 flights\./);
  const q = new URL(srv.calls.find((x) => x.url.includes('serpapi.com/search')).url).searchParams;
  assert.equal(q.get('departure_id'), 'JFK,LGA,EWR');
  assert.ok(!srv.logs.some((l) => /"found":0/.test(l)));
}, { SERPAPI_API_KEY: 'a'.repeat(64), DIALDESK_CONNECT: 'on' }));

test('flights: one stop at most, and nonstop only falls back to one stop', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('4');
  await c.sayWords('Newark'); await c.sayWords('Orlando');
  await c.press('0120'); await c.press('1');
  let r = await c.press('1');
  r = await c.press('2');
  assert.match(r.text, /^One moment, I am looking for flights with one stop at most\./);
  const q = new URL(srv.calls.filter((x) => x.url.includes('serpapi.com/search')).pop().url).searchParams;
  assert.equal(q.get('stops'), '2');
}, { SERPAPI_API_KEY: 'a'.repeat(64), DIALDESK_CONNECT: 'on' }));

test('flights: compare one flight\'s price on booking sites (Expedia, Priceline, the airline), cheapest first', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('4');
  await c.sayWords('Newark'); await c.sayWords('Orlando');
  await c.press('0120'); await c.press('1'); await c.press('1');
  let r = await c.press('3');
  r = await c.press('1');
  assert.match(r.text, /To compare prices on booking sites, press 4\./);
  r = await c.press('4');
  assert.match(r.text, /^Prices for this flight: Expedia, 209 dollars\. Priceline, 211 dollars\. United, 214 dollars\. To book, call the airline/);
  assert.ok(srv.logs.some((l) => /booking-sites/.test(l)));
}, { SERPAPI_API_KEY: 'a'.repeat(64), DIALDESK_CONNECT: 'on' }));

// Owner, Dec 27: every price says its bags, from Google Flights' own words.
test('flights: bag rules are read from the result, never guessed', () => {
  const F = require('../src/flights');
  const be = F.bagsOf({ flights: [{ travel_class: 'Economy', extensions: ['Carry-on bag not included', 'Checked baggage for a fee'] }], extensions: ['Basic Economy'] });
  assert.deepStrictEqual(be, { c: 'no', k: 'fee', be: 1 });
  assert.match(F.sayBags(be), /^Basic Economy\. Bags: no carry-on bag, only a personal item, a checked bag costs extra\.$/);
  assert.strictEqual(F.bagsOf({ flights: [{ extensions: ['Average legroom'] }] }), undefined);
  assert.match(F.sayBags(undefined), /not listed/);
  assert.deepStrictEqual(F.bagsOf({ flights: [{ extensions: ['1 free carry-on', '1 free checked bag'] }] }), { c: 'free', k: 'free', be: 0 });
});
