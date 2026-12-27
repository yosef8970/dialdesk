'use strict';
// Maps over the phone, end to end, against a synthetic Google Maps
// (test/sim.js). No real Google calls, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { sayPhone, hours, clean } = require('../src/maps');

const MAPS = { GOOGLE_MAPS_KEY: 'fake-maps-key' };
const NOON = Date.UTC(2026, 11, 15, 17, 0); // 12:00 PM Eastern

async function withServer(fn, env = MAPS, opts = { now: () => NOON }) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}

async function login(srv) {
  const c = new Call(srv);
  c.classic = false; // the keys as MENUS.md has them
  await c.dial();
  const r = await c.press(PIN);
  assert.match(r.text, /Main menu|welcome to Dialjet|How may I help\?/);
  return c;
}

const bodies = (srv, host) => srv.calls.filter((x) => x.url.includes(host)).map((x) => (x.body ? JSON.parse(x.body) : {}));


// Run a test with Google Maps results only (our checked list set aside).
const noCurated = (fn) => async () => {
  const list = require('../src/outings-data').PLACES; const saved = list.splice(0);
  const trips = require('../src/outings').TRIPS; const savedT = trips.splice(0);
  try { await fn(); } finally { list.push(...saved); trips.push(...savedT); }
};

test('maps menu, then directions between two ZIP codes with a short summary', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('2');
  assert.match(r.text, /^Getting around\. For directions, press 1\. For places nearby, and trips and outings, press 2\./);
  r = await c.press('1');
  assert.match(r.text, /Directions\. Where are you starting from\? Say a town, an address or a place, or type a 5 digit ZIP code, then pound\./);
  assert.match(r.xml, /numDigits="11"/);
  assert.match(r.xml, /finishOnKey="#"/);
  r = await c.press('11230');
  assert.match(r.text, /Starting from ZIP code 1 1 2 3 0, Brooklyn\. Where are you going\?/);
  r = await c.press('11234');
  assert.match(r.text, /Going to ZIP code 1 1 2 3 4, Brooklyn\. For driving, press 1\. For walking, press 2\. For bus or train, press 3\. For bike, press 4\./);
  r = await c.press('1');
  assert.match(r.text, /Driving to ZIP code 1 1 2 3 4, Brooklyn: about 26 minutes, 5\.2 miles, mostly on Ocean Pkwy\. Traffic is adding about 8 minutes\. If you leave now, you would arrive around 12:26 PM\./);
  assert.match(r.text, /For turn by turn directions, press 1/);
  assert.ok(r.text.length < 520, 'summary stays short');

  const rb = bodies(srv, 'routes.googleapis.com');
  assert.equal(rb.length, 1);
  assert.equal(rb[0].origin.address, 'Brooklyn, NY 11230');
  assert.equal(rb[0].destination.address, 'Brooklyn, NY 11234');
  assert.equal(rb[0].routingPreference, 'TRAFFIC_AWARE');

  r = await c.press('1');
  assert.match(r.text, /planned directions.*Step 1 of 3\. Head north on E 16th St/);
  r = await c.press('6');
  assert.match(r.text, /Step 2 of 3\. Turn right onto Avenue J\. Pass by the bank/);
  r = await c.press('6');
  assert.match(r.text, /Step 3 of 3.*That is the last step/);
  r = await c.press('6');
  assert.match(r.text, /You have arrived/);
  r = await c.press('4');
  assert.match(r.text, /Step 2 of 3/);
  r = await c.press('*');
  assert.match(r.text, /^Driving to/);
  assert.equal(bodies(srv, 'routes.googleapis.com').length, 1, 'route cached while stepping');

  r = await c.press('3');
  assert.match(r.text, /^Return trip\. Driving to ZIP code 1 1 2 3 0/);
  r = await c.press('2');
  assert.match(r.text, /For driving, press 1/);
  r = await c.press('3');
  assert.match(r.text, /By bus or train to ZIP code 1 1 2 3 0, Brooklyn: about 33 minutes.*First, catch the Q subway at 12:14 PM from Avenue J\./);
  r = await c.press('2');
  r = await c.press('4');
  assert.match(r.text, /I could not find a bike route/);
  r = await c.press('*');
  assert.match(r.text, /^Getting around\./);
  r = await c.press('*');
  assert.match(r.text, /Main menu\./);
}));

test('find nearby: pharmacies closest first, phone, hours, next, directions there', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  let r = await c.press('2');
  assert.match(r.text, /Places nearby\. Near which place\?/);
  r = await c.press('11230');
  assert.match(r.text, /^Places near ZIP code 1 1 2 3 0, Brooklyn\. What are you looking for\? Say it, like gas, a pharmacy or kosher pizza\. For the list, press 1\./);
  assert.match(r.xml, /input="dtmf speech"/);
  r = await c.press('1');
  assert.match(r.text, /^For kosher food and restaurants, press 1\. For kosher groceries and bakeries, press 2\. For shuls and minyanim, press 3\. For family activities and outings, press 4\. For parks, playgrounds and zoos, press 5\. For urgent care, pharmacies and essentials, press 6\. For gas, parking and rest stops, press 7\. For hotels, press 8\. To say what you are looking for, press 9\./);
  r = await c.press('9');
  assert.match(r.text, /Say what you are looking for/);
  r = await c.sayWords('pharmacy');
  assert.match(r.text, /I found 3 near ZIP code 1 1 2 3 0, Brooklyn\. Closest first\. 1 of 3\. CVS Pharmacy, Pharmacy\. 0\.\d miles away, at 1600 Avenue J, Brooklyn\. Open now\. Today, 8 AM to 10 30 PM\. Rated 4\.1 out of 5\./);
  const sb = bodies(srv, 'places:searchText')[0];
  assert.equal(sb.textQuery, 'pharmacy');
  assert.equal(sb.rankPreference, 'DISTANCE');
  assert.equal(sb.locationBias.circle.center.latitude, 40.623);

  r = await c.press('1');
  assert.match(r.text, /The phone number for CVS Pharmacy is 7 1 8, 5 5 5, 1 2 3 4\. Again: 7 1 8, 5 5 5, 1 2 3 4\./);
  r = await c.press('2');
  assert.match(r.text, /Hours for CVS Pharmacy\. Every day: 8 AM to 10 30 PM\./);
  r = await c.press('6');
  assert.match(r.text, /2 of 3\. Rite Aid Dial 15550001 \/Dial, Pharmacy\..*Closed right now\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  r = await c.press('6');
  assert.match(r.text, /3 of 3\. Walgreens/);
  assert.doesNotMatch(r.text, /Rated/);
  r = await c.press('1');
  assert.match(r.text, /I do not have a phone number for this place/);
  r = await c.press('6');
  assert.match(r.text, /That was the last one/);
  r = await c.press('4');
  assert.match(r.text, /2 of 3/);
  r = await c.press('8');
  assert.match(r.text, /That key is not an option/);
  r = await c.press('3');
  assert.match(r.text, /^Directions to Rite Aid.*Where are you starting from\?/);
  r = await c.press('11230');
  assert.match(r.text, /Starting from ZIP code 1 1 2 3 0, Brooklyn\. For driving, press 1/);
  r = await c.press('2');
  assert.match(r.text, /^Walking to Rite Aid/);
  assert.equal(bodies(srv, 'routes.googleapis.com')[0].destination.address, '1200 Kings Hwy, Brooklyn, NY 11229, USA');
  assert.equal(bodies(srv, 'routes.googleapis.com')[0].routingPreference, undefined, 'traffic only for driving');
}));

test('business lookup by phone number', () => withServer(async (srv) => {
  const c = await login(srv);
  // Calls and contacts, find a number, then 1: who a number belongs to.
  await c.press('4'); await c.press('2');
  let r = await c.press('1');
  assert.match(r.text, /Who a number belongs to\. Say the business's name, or type its 10 digit phone number, then pound\./);
  r = await c.press('123');
  assert.match(r.text, /A phone number has 10 digits/);
  r = await c.press('2125550000');
  assert.match(r.text, /I could not find a business with the phone number 2 1 2, 5 5 5, 0 0 0 0/);
  r = await c.press('17185551234');
  assert.match(r.text, /^CVS Pharmacy, Pharmacy\. at 1600 Avenue J, Brooklyn\. Open now/);
  assert.doesNotMatch(r.text, /Next, 6/);
  assert.equal(bodies(srv, 'places:searchText').pop().textQuery, '+17185551234');
  r = await c.press('*');
  assert.match(r.text, /^Find a phone number\./);
}));

test('a place can be said right away (no 8 first): speak a place, pick between matches, speak a search', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  let r = await c.press('1');
  assert.match(r.xml, /input="dtmf speech"/);
  r = await c.sayWords('Kings Plaza');
  assert.match(r.text, /Starting from Kings Plaza\. Where are you going\?/);
  r = await c.sayWords('shoe store');
  assert.match(r.text, /I found 2 matches\. Shoe Town, 2 Avenue M, Brooklyn: press 1\. Kings Plaza, 5100 Kings Plaza, Brooklyn: press 2\. If none is right, press 9 to say it again\./);
  r = await c.press('1');
  assert.match(r.text, /Going to Shoe Town\. For driving/);

  await c.press('*');
  await c.press('2');
  r = await c.press('11230');
  assert.match(r.text, /^Places near .*What are you looking for\?/);
  r = await c.sayWords('shoe store');
  assert.match(r.text, /I found 1 near ZIP code 1 1 2 3 0, Brooklyn\. Shoe Town, Shoe store/);
  assert.equal(srv.logs.filter((l) => l.includes('speech-used')).length, 3, 'each voice use is counted');

  // A kind of place ("bowling alley") is searched right away, never the outings guide.
  await c.press('*');
  r = await c.press('*');
  assert.match(r.text, /^Places near .*What are you looking for\?/);
  r = await c.sayWords('bowling alley');
  // What it answers, before the menu is read again (the menu itself names trips and outings).
  assert.doesNotMatch(r.text.replace(/Places near [^.]*\. What are you looking for\?.*$/, ''), /outing|family activities|rainy day/i);
  assert.match(r.text, /bowling alley|I found/i);
}));

test('keypad-only callers can do it all by keys: press 1 for the list; only "what are you looking for" listens', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  await c.press('2');
  await c.press('11230');
  await c.press('1');
  const r = await c.press('6');
  assert.match(r.text, /urgent care, pharmacies and essentials near ZIP code 1 1 2 3 0/);
  // Menus listen for words too (owner, Dec 24), but typed numbers (a ZIP)
  // are keys only, and nothing typed is ever sent as speech.
  for (const h of c.history) if (h.gather && Number(h.gather.numDigits) > 1 && !/Say a town|What are you looking for/.test(h.text)) assert.doesNotMatch(h.xml, /input="[^"]*speech/);
  assert.ok(!srv.logs.some((l) => l.includes('speech-used')));
}));

test('saved places, bad ZIP, wrong keys, and a maps outage', async () => {
  await withServer(async (srv) => {
    const c = await login(srv);
    await c.press('2');
    let r = await c.press('1');
    assert.match(r.text, /Saved places: Home, press 1 then pound\. Work, press 2 then pound\./);
    r = await c.press('00000');
    assert.match(r.text, /I could not find ZIP code 0 0 0 0 0/);
    r = await c.press('6');
    assert.match(r.text, /That is not a ZIP code or a phone number/);
    r = await c.press('1');
    assert.match(r.text, /Starting from Home\. Where are you going\?/);
    r = await c.press('2');
    assert.match(r.text, /Going to Work\./);
    r = await c.press('7');
    assert.match(r.text, /That key is not an option\. For driving/);
    r = await c.press('1');
    assert.equal(bodies(srv, 'routes.googleapis.com')[0].origin.address, '10 Home Ave, Brooklyn, NY');
  }, { ...MAPS, DIALDESK_SAVED_PLACES: JSON.stringify([{ name: 'Home', address: '10 Home Ave, Brooklyn, NY' }, { name: 'Work', address: '1 Main St, Brooklyn, NY' }]) });

  await withServer(async (srv) => {
    srv.calls.mapsFail = true;
    const c = await login(srv);
    await c.press('2');
    await c.press('2');
    await c.press('11230');
    const r = await c.sayWords('pharmacy');
    assert.match(r.text, /slow to answer|something went wrong/);
    assert.match(r.text, /Email, 1\. Getting around/);
  });
});

test('maps logs hold no addresses, names or phone numbers', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  await c.press('2');
  await c.press('11230');
  await c.sayWords('pharmacy');
  await c.press('1');
  await c.press('3');
  await c.press('7185551234');
  const all = srv.logs.join('\n');
  for (const bad of ['555', 'Avenue', 'CVS', '11230', 'Brooklyn', 'fake-maps-key']) assert.ok(!all.includes(bad), `log leaked ${bad}`);
}));

test('speaking helpers', () => {
  assert.equal(sayPhone('(718) 555-1234'), '7 1 8, 5 5 5, 1 2 3 4');
  assert.equal(hours('Friday: 8:00 AM – 2:30 PM'), 'Friday: 8 AM to 2 30 PM');
  assert.equal(clean('<b>Hi</b> & "you"'), 'b Hi /b & you');
});

// Shopping no longer has its own stores-near-you list (Dialjet D): stores
// near you are in Getting around, places nearby, where a store is said by name.

test('taxi list keeps only real taxis and car services', () => {
  const { isRide } = require('../src/maps');
  assert.equal(isRide({ name: 'Prime Car Service', kind: 'Taxi service' }), true);
  assert.equal(isRide({ name: 'Monsey Taxi', kind: '' }), true);
  assert.equal(isRide({ name: 'Affordable Automotive', kind: 'Auto repair shop' }), false);
  assert.equal(isRide({ name: 'BRICKTOWN SERVICE CENTER', kind: 'Car repair' }), false);
  assert.equal(isRide({ name: "Lipa's Auto Service", kind: 'Mechanic' }), false);
});

test('phone finder: near home first with miles, then other towns; works with no home set', async () => {
  const { createMaps } = require('../src/maps');
  const places = {
    near1: { id: 'near1', name: 'Walmart Supercenter', address: '1 Route 9, Lakewood, NJ 08701, USA', short: '1 Route 9, Lakewood', lat: 40.08, lng: -74.2, phone: '(732) 555-0101' },
    far1: { id: 'far1', name: 'Walmart Supercenter', address: '121 Peter Pan Rd, Independence, KS 67301, USA', short: '121 Peter Pan Rd', lat: 37.2, lng: -95.7, phone: '(620) 555-0102' },
  };
  const provider = {
    search: async (q, o) => (Number.isFinite(o.lat) ? ['near1'] : ['far1', 'near1']).map((x) => x),
    details: async (id) => ({ ...places[id], week: [], closed: false }),
  };
  const m = createMaps({ provider });
  const r = await m.lookup('walmart', { lat: 40.09, lng: -74.21 });
  assert.equal(r[0].number, '7325550101');
  assert.ok(r[0].miles < 2);
  assert.equal(r[1].where, 'Independence, KS');
  const anywhere = await m.lookup('walmart', {});
  assert.equal(anywhere.length, 2, 'still finds them with no home place');
});

test('directions: choose when to leave, the route uses that time', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('1'); await c.press('11230'); await c.press('11234');
  let r = await c.press('1');
  assert.match(r.text, /For more choices, press 0\. To go back, press star\.$/);
  assert.ok((r.text.match(/press \d/g) || []).length <= 5, 'at most 5 choices are said');
  r = await c.press('0');
  assert.match(r.text, /^All choices\. .*To choose when you leave, press 7\./);
  r = await c.press('7');
  assert.match(r.text, /What time do you want to leave\? Type the time, like 8 3 0/);
  r = await c.press('830');
  assert.match(r.text, /8 30\. In the morning, press 1\. In the afternoon or evening, press 2\./);
  r = await c.press('1');
  assert.match(r.text, /If you leave at 8:30 AM tomorrow, you would arrive around 8:56 AM\./);
  const rb = bodies(srv, 'routes.googleapis.com');
  assert.equal(rb[rb.length - 1].departureTime, '2026-12-16T13:30:00.000Z');
  r = await c.press('7');
  r = await c.press('1745');
  assert.match(r.text, /If you leave at 5:45 PM, you would arrive around 6:11 PM\./);
  r = await c.press('7');
  r = await c.press('9');
  assert.match(r.text, /If you leave now/);
}));

test('saved trip: next direction on every call, press 1 saves your place, choose how many steps', () => withServer(async (srv) => {
  let c = await login(srv);
  await c.press('2'); await c.press('1'); await c.press('11230'); await c.press('11234'); await c.press('1');
  let r = await c.press('8');
  assert.match(r.text, /^Saved\. Each time you call, I will start with your next direction to ZIP code 1 1 2 3 4, Brooklyn\. Step 1 of 3\. Head north/);
  r = await c.press('1');
  assert.match(r.text, /^Saved\. Step 2 of 3\. Turn right onto Avenue J/);
  r = await c.press('*');
  assert.match(r.text, /^Getting around\./);
  // A new call starts with the next direction.
  c = new Call(srv);
  await c.dial();
  r = await c.press(PIN);
  assert.match(r.text, /^You have a saved trip to ZIP code 1 1 2 3 4, Brooklyn\. Step 2 of 3\. Turn right onto Avenue J/);
  r = await c.press('2');
  assert.match(r.text, /How many steps do you want to hear each time\? Press 1 to 9\./);
  r = await c.press('2');
  assert.match(r.text, /^Now 2 steps at a time\. Step 2 of 3\. .*Step 3 of 3\. .*That is the last step\./);
  r = await c.press('4');
  assert.match(r.text, /^Step 1 of 3\. .*Step 2 of 3\./);
  // More steps a time than there are left: no "8 steps at a time", just the steps.
  r = await c.press('2');
  r = await c.press('8');
  assert.match(r.text, /^Step 1 of 3\. .*Step 3 of 3\./);
  assert.doesNotMatch(r.text, /steps at a time\. Step/);
  r = await c.press('2');
  r = await c.press('2');
  r = await c.press('4');
  assert.doesNotMatch(r.text, /[^.!?] Step \d of/, 'each step ends with a period before the next one');
  r = await c.press('1');
  assert.match(r.text, /Step 3 of 3/);
  r = await c.press('1');
  assert.match(r.text, /You have arrived at ZIP code 1 1 2 3 4, Brooklyn\. The trip is finished\./);
  c = new Call(srv);
  c.classic = false;
  await c.dial();
  r = await c.press(PIN);
  assert.match(r.text, /welcome to Dialjet/, 'finished trip is gone');
  // No home address here: the saved trip is 9 on "Where are you starting from?".
  await c.press('2'); await c.press('1');
  r = await c.press('9');
  assert.match(r.text, /You have no saved trip/);
  r = await c.sayWords('my saved trip');
  assert.match(r.text, /You have no saved trip/);
}));

test('flow 5 and 6: "what are you looking for" first, then family outings near Lakewood: Google Maps places, no bars, nearest kosher food and shul, guides', noCurated(() => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  await c.press('2');
  let r = await c.press('08701');
  assert.match(r.text, /^Places near ZIP code 0 8 7 0 1, Lakewood\. What are you looking for\? Say it, like gas, a pharmacy or kosher pizza\. For the list, press 1\./);
  r = await c.press('1');
  r = await c.press('4');
  assert.match(r.text, /^Family activities and outings near ZIP code 0 8 7 0 1, Lakewood\. For everything, press 1\. For indoor places, for a rainy day, press 2\. For outdoor places, press 3\./);
  r = await c.press('1');
  assert.match(r.text, /One moment\. I am looking for family activities near/);
  assert.match(r.text, /I found 2\. 1 of 2\. (Jump Zone|Pine Zoo)/);
  assert.match(r.text, /For the next one, press 4\. For directions, press 1\. To call, press 7\. For more choices, press 0\.$/);
  assert.doesNotMatch(r.text, /Brew Pub/);
  r = await c.press("0");
  assert.match(r.text, /For driving directions, press 1\. For the address and phone slowly, press 2\. For the nearest kosher food and shul, press 3\. For the next one, press 4\./);
  r = await c.press('5');
  if (!/Pine Zoo/.test(r.text)) r = await c.press('4');
  assert.match(r.text, /Pine Zoo, Zoo, outdoors\. About 1\.\d miles from /);
  assert.doesNotMatch(r.text, /Free|kosher food on site/, 'no cost or frum claims without a source');
  r = await c.press('3');
  assert.match(r.text, /The nearest kosher food I found on Google Maps is Kosher Grill, about 0\.\d miles from it, phone 7 3 2, 5 5 5, 0 3 0 4\. Check the hechsher\. The nearest shul is Bais Medrash Test/);
  r = await c.press('2');
  assert.match(r.text, /Pine Zoo\. 1 Zoo Rd, Lakewood, NJ 08701\. The phone number is 7 3 2, 5 5 5, 0 3 0 1\./);
  r = await c.press('8');
  assert.match(r.text, /Frum family trip guides for ZIP code 0 8 7 0 1, Lakewood: Been There Done That Trips, Mekomos, Trippo Hippo, Kvation, Kosher\.com/);
  r = await c.press('1');
  assert.match(r.text, /Sent to Jane\.|No one with an email address is in your address book yet/);
  r = await c.press('*');
  r = await c.press('1');
  assert.match(r.text, /^Driving directions|Directions|Where are you starting from|For driving, press 1/);
  // A second call for the same place and choice reads the saved list: no new searches.
  const n = bodies(srv, 'places:searchText').length;
  const c2 = await login(srv);
  await c2.press('2'); await c2.press('2'); await c2.press('08701'); await c2.press('1'); await c2.press('4');
  r = await c2.press('1');
  assert.match(r.text, /I found 2\./);
  assert.equal(bodies(srv, 'places:searchText').length, n);
  const all = srv.logs.join('\n');
  for (const bad of ['555', 'Zoo', 'Lakewood', '08701']) assert.ok(!all.includes(bad), `log leaked ${bad}`);
})));

test('flow 6: family outings in London, said out loud: the zoo with its London number read slowly, Europe guides, no US-only call', noCurated(() => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  await c.press('2');
  await c.press('8');
  let r = await c.sayWords('London');
  assert.match(r.text, /^Places near London\. What are you looking for\?/);
  r = await c.sayWords('things to do with the kids');
  assert.match(r.text, /^Family activities and outings near London\./);
  r = await c.press('3');
  assert.match(r.text, /1 of 1\. Regents Test Zoo, Zoo, outdoors\. About 2\.\d miles from London/);
  r = await c.press('2');
  assert.match(r.text, /0 2 0, 7 9 4 6, 0 0 0 0\./);
  r = await c.press('5');
  r = await c.press('7');
  assert.match(r.text, /I can only connect calls to numbers in the United States/);
  r = await c.press('8');
  assert.match(r.text, /Frum family trip guides for London: YeahThatsKosher, goKosher Europe, Kosher Culinary Travel/);
  assert.doesNotMatch(r.text, /Mekomos|Fun In Jerusalem/);
})));

test('outings: guides for Jerusalem and Miami; curated places need a source', () => {
  const { guidesFor, curatedNear } = require('../src/outings');
  const jer = guidesFor(31.778, 35.235).map((g) => g.name);
  assert.ok(jer.includes('Fun In Jerusalem') && jer.includes('iTravelJerusalem') && jer.includes('Kvation'));
  const mia = guidesFor(25.79, -80.13).map((g) => g.name);
  assert.ok(mia.includes('Kvation') && mia.includes('YeahThatsKosher') && !mia.includes('Mekomos'));
  for (const p of require('../src/outings-data').PLACES) assert.ok(p.src && /^https:\/\//.test(p.url), `${p.name} needs its source page`);
  for (const p of require('../src/outings-data').PLACES) {
    assert.ok(['indoor', 'outdoor', 'both', ''].includes(p.type) && ['free', 'paid', ''].includes(p.cost), p.name);
    assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.q, p.name);
  }
  const lkwd = curatedNear(40.08, -74.2, {}).map((p) => p.name);
  assert.equal(lkwd[0], 'Ocean County Park');
  assert.deepEqual(curatedNear(40.08, -74.2, { type: 'indoor' }).map((p) => p.name)[0], 'Sky Zone Lakewood');
  assert.ok(!curatedNear(40.08, -74.2, { free: 1 }).some((p) => p.cost === 'paid'));
  assert.ok(curatedNear(31.77, 35.21, {}).some((p) => p.name === 'Gazelle Valley Park'));
  assert.ok(curatedNear(51.5, -0.12, {}).some((p) => p.name === "Coram's Fields"));
  assert.deepEqual(curatedNear(41.88, -87.63, {}), []);
});

test('outings: the checked list comes first, with its source, never Google guesses', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2'); await c.press('2'); await c.press('08701');
  await c.press('1'); await c.press('4');
  const r = await c.press('1');
  assert.match(r.text, /says Been There Done That Trips/);
  assert.match(r.text, /1 of \d+\. Ocean County Park, outdoors\..*Free, says Been There Done That Trips\./);
  assert.doesNotMatch(r.text, /kosher food on site/i);
}));

test('outings: trip guide places near Lakewood, and key 9 reads what the guide says, with the year and "call before you go"', () => withServer(async (srv) => {
  const { curatedNear, TRIPS } = require('../src/outings');
  assert.ok(TRIPS.length > 200, 'trip guide list is loaded');
  for (const t of TRIPS) assert.ok(t.name && Number.isFinite(t.lat) && Number.isFinite(t.lng) && t.src && /^\d{4}$/.test(t.year), t.name);
  const near = curatedNear(40.08, -74.2, {});
  assert.equal(near[0].name, 'Ocean County Park');
  assert.ok(near.some((p) => p.year), 'trip guide places come after our own list');
  const c = await login(srv);
  await c.press('2'); await c.press('2'); await c.press('08701');
  await c.press('1'); await c.press('4');
  let r = await c.press('1');
  for (let i = 0; i < 6 && !/For what the guide says about it, press 9/.test(r.text); i++) r = await c.press('4');
  assert.match(r.text, /It is in The (Voice of Lakewood|Monsey View) trip guide, .* 20\d\d\. For what the guide says about it, press 9\./);
  r = await c.press('9');
  assert.match(r.text, /trip guide, .* says: /);
  assert.match(r.text, /Prices and hours change, so call before you go\./);
}));
