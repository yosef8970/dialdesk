'use strict';
// The call-log fix batch (December 2026): the fast first answer, checks at
// the PIN, the 8.5 second limit, website lists, alert wording and senders,
// Hebrew calendar wording, frum phrases, the phone finder, Plaid wording,
// the shopping "say an item", star going back one step, and spoken
// requests asked in the wrong menu. All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Call, PIN } = require('./sim');
const { greeting } = require('../functions/voice.protected');
const { parseAllow } = require('../src/security');
const { parseAlert, trustedRoot, ownerDomain } = require('../src/connectors/alerts/parse');
const Z = require('../src/zmanim');
const { rules } = require('../src/intent');
const { chargeSay } = require('../src/connectors/plaid');
const { workerCode } = require('../src/worker-code');
const { createWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z') };
async function withServer(env, fn) {
  const srv = await startServer(env, NOW);
  try { await fn(srv); } finally { await srv.close(); }
}
async function signIn(srv) {
  const c = new Call(srv); c.classic = false;
  await c.dial(); await c.press(PIN);
  return c;
}

// ---------- Part 1: the start of the call ----------

test('fast answer: the Twilio Function says the same greeting as the app, and it sends the PIN with p=1', async () => {
  await withServer({}, async (srv) => {
    const r = await new Call(srv).dial();
    const fast = greeting({ DIALDESK_BASE_URL: 'https://dialdesk.example.test' });
    assert.equal(fast, r.xml);
    assert.match(fast, /action="https:\/\/dialdesk\.example\.test\/voice\?p=1"/);
    assert.match(fast, /Welcome to Dialdesk\. Enter your PIN, then press pound\./);
  });
  assert.match(greeting({ DIALDESK_BASE_URL: 'https://x.example', DIALDESK_PIN_LENGTH: '8' }), /numDigits="8".*Enter your PIN\.</);
  assert.equal(greeting({ DIALDESK_BASE_URL: 'https://x.example', DIALDESK_KILL: 'on' }), null, 'the kill switch leaves it to the app');
  assert.equal(greeting({}), null, 'no web address: left to the app');
});

test('checks at the PIN: a stranger hears the greeting, and is turned away only after typing', () => withServer({ DIALDESK_ALLOWED_CALLERS: '+17325550100' }, async (srv) => {
  const c = new Call(srv);
  const first = await c.dial();
  assert.match(first.text, /^Welcome to Dialdesk/);
  const r = await c.post(c.next, { Digits: PIN });
  assert.doesNotMatch(r.text, /How may I help|Main menu/);
}));

test('trusted and allowed callers: one number on its own is read, not dropped', () => {
  assert.deepEqual(parseAllow('+17325550100'), ['7325550100']);
  assert.deepEqual(parseAllow('["+17325550100", "+17325550101"]'), ['7325550100', '7325550101']);
  assert.deepEqual(parseAllow('7325550100'), ['7325550100']);
});

test('spoken requests of 3 words or more get "One moment" first, then the answer', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  const c = await signIn(srv);
  await c.press('3');
  const r = await c.post(c.next, { SpeechResult: 'what is the weather tomorrow' });
  assert.match(r.text, /^One moment/);
}));

// ---------- the website ----------

function site() {
  const store = createMemoryStore();
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573') };
  return createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
}

test('website: a page name sent twice (a list) is read as the first one, not an error', async () => {
  const web = site();
  const r = await web.handle({ params: { p: ['guide', 'guide'] }, cookie: '' });
  assert.equal(r.status || 200, 200);
  assert.match(r.body, /Your landline, made smart/);
});

test('Worker code: form posts go to /shop with nothing added, so a page name is never sent twice', () => {
  const code = workerCode('https://dd.example');
  assert.match(code, /SITE \+ \(post \? '\/shop' :/);
});

// ---------- Part 2: alerts ----------

const D = Date.parse('2026-12-15T15:00:00Z');
const from = (name, dom) => ({ from: `${name} <alerts@${dom}>`, fromAddr: `alerts@${dom}`, auth: `mx.google.com; dkim=pass header.i=@${dom} header.d=${dom}` });

test('alerts: overdraft wording, by the last 4 digits only', () => {
  const a = parseAlert({ ...from('Chase', 'chase.com'), subject: 'Your account is overdrawn', text: 'Your account ending in 9921 is overdrawn by $35.20.', date: D });
  assert.match(a.s, /your account ending in 9 9 2 1 is overdrawn by 35 dollars and 20 cents/);
});

test('alerts: more known companies, and domains the owner adds on the Accounts page', () => {
  for (const d of ['verizonwireless.com', 'jcp-l.com', 'njng.com', 'xfinity.com', 'paypal.com', 'ally.com', 'navyfederal.org']) assert.ok(trustedRoot('alerts.' + d), d);
  assert.equal(trustedRoot('mail.shorewater.example'), '');
  assert.equal(trustedRoot('mail.shorewater.example', { 'shorewater.example': 'Shore Water' }), 'shorewater.example');
  assert.equal(ownerDomain('https://www.MyBank.com/login'), 'mybank.com');
  assert.equal(ownerDomain('alerts@mybank.com'), 'mybank.com');
  assert.equal(ownerDomain('not a domain'), '');
});

// ---------- Hebrew calendar wording ----------

const note = (iso) => Z.sayDayNote(Z.dayInfo(40.0821, -74.2097, Date.parse(iso)), Date.parse(iso));

test('calendar: Adar Aleph and Beis, Chanukah days and nights, Hoshana Rabba', () => {
  assert.match(note('2027-02-07T17:00:00Z'), /the first day of Rosh Chodesh Adar Aleph/);
  assert.match(note('2026-12-06T17:00:00Z'), /the second day of Chanukah\. Tonight is the third night of Chanukah\./);
  assert.match(note('2026-10-02T17:00:00Z'), /Hoshana Rabba/);
  assert.doesNotMatch(note('2026-10-02T17:00:00Z'), /Hoshana Raba|\(/);
});

test('calendar: little-known days are left out', () => {
  // Chag HaBanot is the 1st of Teves, during Chanukah 5787.
  assert.doesNotMatch(note('2026-12-10T17:00:00Z'), /Banot/i);
});

test('the weekly parsha: said Thursday to Shabbos, and when asked', () => {
  assert.equal(Z.parshaOf(Date.parse('2026-12-17T19:00:00Z'), 'America/New_York', false), "This week's parsha is Parshas Vayigash.");
  assert.deepEqual(rules('what parsha is this week'), { do: 'today', parsha: 1 });
});

test('frum phrases go to the right place', () => {
  assert.equal(rules('when is licht bentchen').do, 'zmanim');
  assert.equal(rules('what time is motzei shabbos').do, 'zmanim');
  assert.equal(rules('when is krias shma').do, 'zmanim');
  assert.equal(rules('zman tefillah').do, 'zmanim');
  assert.equal(rules('what is the date in hebrew').do, 'today');
  assert.deepEqual(rules('add yahrzeit candles'), { do: 'shop', item: 'yahrzeit candles' });
});

// ---------- Plaid wording ----------

test('bank activity: deposits and refunds said as money coming in, names in normal case', () => {
  assert.equal(chargeSay({ name: 'PAYROLL ACME', amount: -1500, date: '2026-12-15' }), 'A deposit of 1,500 dollars from Payroll Acme. Tuesday, December 15.');
  assert.match(chargeSay({ name: 'AMAZON MKTPLACE', amount: 12.5, date: '2026-12-15' }), /^Amazon Mktplace, 12 dollars and 50 cents\./);
});

// ---------- the phone ----------

test('phone finder: yes, no and thank you are not businesses', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  const c = await signIn(srv);
  await c.press('4');
  // Find a business phone number (4, 2).
  const r0 = await c.press('2');
  assert.match(r0.text, /Say the business name/);
  const r = await c.sayWords('thank you');
  assert.match(r.text, /Please say the name of the business or person you want to call/);
}));

test('shopping: say any item to hear its best price, separate from the list', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  const c = await signIn(srv);
  const r = await c.press('3');
  assert.match(r.text, /^Shopping\. Say what you need, and I will find the best price\. Or press 1 to place a new order, 2 for your list, 3 for your orders, or 4 for stores and settings\. To go back, press star\.$/, 'short, and it listens right away');
  assert.match(r.xml, /input="dtmf speech"/);
  // 0: the list and every key, still listening for an item.
  const h = await c.press('0');
  assert.match(h.text, /Say any item to hear its best price\. .*Press 1 to place a new order, 2 for your list/);
  assert.match(h.xml, /input="dtmf speech"/, 'help listens too');
  // A pause: the list and the keys.
  const p = await c.silence();
  assert.match(p.text, /^Shopping\. .*press 1 to place a new order, 2 for your list/i);
  let a = await c.sayWords('paper towels');
  if (!a.gather) a = await c.post(c.next, {});
  assert.match(a.text, /paper towels/);
  assert.match(a.text, /To add it to your list, press 1\./);
}));

test('star goes back one step: from Maps to Getting around, from a shul\'s directions to the shul, from the ZIP prompt to the weather', () => withServer(HOME, async (srv) => {
  let c = await signIn(srv);
  await c.press('2'); await c.press('1');
  let r = await c.press('*');
  assert.match(r.text, /^Getting around\./);
  c = await signIn(srv);
  // Outings near home: Getting around 2, places nearby 2, trips 2, near home 1.
  await c.press('2'); await c.press('2'); await c.press('2'); await c.press('1');
  r = await c.press('*');
  assert.match(r.text, /^Trips, outings and vacations\./);
  c = await signIn(srv);
  await c.press('6'); await c.press('1'); await c.press('3'); await c.press('1');
  r = await c.press('*');
  assert.match(r.text, /^For driving, press 1/);
  r = await c.press('*');
  assert.match(r.text, /Bais Medrash Test/);
  c = await signIn(srv);
  await c.press('5'); await c.press('1'); await c.press('7');
  r = await c.press('*');
  assert.match(r.text, /^Weather for Lakewood\./);
}));

test('star: a screen that handles star itself does not make the next star skip a step', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  await c.press('6'); await c.press('5'); await c.press('1');
  let r = await c.press('*');
  assert.match(r.text, /^Zmanim for Lakewood/);
  r = await c.press('*');
  assert.match(r.text, /^Minyan and zmanim/);
}));

test('the zmanim screen: a key that is not offered says so', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  await c.press('6'); await c.press('5');
  const r = await c.press('2');
  assert.match(r.text, /^That key is not an option\. Zmanim for Lakewood/);
}));

test('asked in the wrong menu: sent to the right one, and star comes back', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  const c = await signIn(srv);
  await c.press('3');
  let r = await c.sayWords('call a taxi');
  assert.match(r.text, /Taxis and car services near/);
  r = await c.press('*');
  assert.match(r.text, /^Shopping\./, 'star goes back to where the caller asked');
  const m = await signIn(srv);
  await m.press('6');
  r = await m.sayWords('do I have new emails');
  assert.match(r.text, /^New emails\./);
  // An item that sounds like something else stays an item.
  const s = await signIn(srv);
  await s.press('3');
  r = await s.sayWords('candles');
  assert.match(r.text, /checking prices for candles/);
}));

test('"go back", "main menu" and "hang up" work by voice', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  let c = await signIn(srv);
  await c.press('3');
  let r = await c.sayWords('go back');
  assert.match(r.text, /^Main menu/);
  c = await signIn(srv);
  await c.press('6');
  r = await c.sayWords('main menu');
  assert.match(r.text, /^Main menu/);
  r = await c.press('3');
  r = await c.sayWords('hang up');
  assert.match(r.xml, /<Hangup\/>/);
}));
