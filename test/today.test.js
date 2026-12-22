'use strict';
// Today (5): markets; no # shortcuts; 8 "say what you want"; speed
// dial; package tracking with carrier links, live status and carrier lines.
// All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, defaultMailbox, msg } = require('./sim');
const { parseFeed, speakMarkets } = require('../src/today');
const { rules } = require('../src/intent');
const P = require('../src/packages');
const { createTracker, speakLive, sayPlace } = require('../src/track');

async function withServer(fn, env, opts) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  const r = await c.press(PIN);
  assert.match(r.text, /^Good (morning|afternoon|evening)(, and welcome to Dialdesk\. How may I help you\?|\. How may I help\? For the full list of options, press 0\.$)/);
  return c;
}
const NOW = Date.parse('2026-12-17T15:00:00Z');
const KEY = 'apik_good' + 'x'.repeat(24);

test('news feeds: titles, Google News paper names dropped, said who reported it', () => {
  const x = parseFeed('<rss><item><title><![CDATA[Big storm coming - Daily Paper]]></title><description>&lt;ol&gt;&lt;li&gt;&lt;a&gt;Big storm&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Daily Paper&lt;/font&gt;&lt;/li&gt;&lt;/ol&gt;</description></item><item><title>Short</title></item></rss>', 'https://news.google.com/rss');
  assert.equal(x.length, 1);
  assert.equal(x[0].t, 'Big storm coming');
  assert.equal(x[0].d, 'Reported by Daily Paper.');
});

test('markets are spoken plainly, with the day\'s move and dollar rates', () => {
  const t = speakMarkets({ q: [{ sym: '^GSPC', price: 6060, prev: 6000 }, { sym: 'AAPL', name: 'Apple Inc.', price: 255.5, prev: 250, cur: 'USD' }], fx: { rates: { ILS: 3.65, EUR: 0.92 } } });
  assert.match(t, /The S and P 500 is at 6,060, up 1\.0 percent\. Apple is at 256 dollars, up 2\.2 percent\. One U S dollar buys 3\.65 Israeli shekels, 0\.92 euros\./);
});

test('Today menu: the date, the weather and the markets; no news', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('5');
  assert.match(r.text, /^Today is Thursday, December 17, the 7th of Teves\. .*For the weather, press 1\. For the markets and dollar rates, press 2\. To go back, press star\.$/);
  assert.doesNotMatch(r.text, /news|headline/i);
  r = await c.press('2');
  assert.match(r.text, /The S and P 500 is at 6,060, up 1\.0 percent\. The Dow is at 43,780, down 0\.5 percent\. The Nasdaq is at 20,000, about unchanged\. Apple is at 256 dollars, up 2\.2 percent\. One U S dollar buys 3\.65 Israeli shekels/);
  r = await c.press('*');
  assert.match(r.text, /For the weather, press 1\./);
  r = await c.press('*');
  assert.match(r.text, /Main menu|welcome to Dialdesk|How may I help\?/);
  assert.equal(srv.calls.filter((x) => x.url.includes('news.google.com')).length, 0, 'no news is read');
  // Tester list 6, item 13: with no invest line chosen, 2 says how to choose one.
  const c2 = await login(srv);
  await c2.press('5'); await c2.press('2');
  r = await c2.press('2');
  assert.match(r.text, /^No invest-by-phone line is chosen yet\. To choose one, open your website, Today\./);
  assert.doesNotMatch(r.xml, /<Dial/);
}, { DIALDESK_STOCKS: '["AAPL"]' }, { now: () => NOW }));

test('speed dial in one step: pound, then the number; the main help says so; no other shortcuts', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Mom', phone: '7325550188' }]);
  let c = await login(srv);
  const h = await c.press('0');
  assert.match(h.text, /To call someone on your speed dial, press pound, then their number\./);
  assert.match(h.text, /To go back, press star\.$/);
  c = await login(srv);
  let r = await c.press('#');
  assert.match(r.text, /^Speed dial number\?$/);
  assert.equal(r.gather.numDigits, '1');
  r = await c.press('1');
  assert.match(r.xml, /<Number>\+17325550188<\/Number>/, 'speed dial 1 is called');
  c = await login(srv);
  await c.press('#');
  r = await c.press('7');
  assert.match(r.text, /^No one is saved as number 7\. /);
  assert.doesNotMatch(r.xml, /<Dial/);
  for (const x of c.history) assert.doesNotMatch(x.text, /shortcut/i);
}, { DIALDESK_CONNECT: 'on' }, { now: () => NOW }));

test('say what you want: words go straight to the right place', () => {
  const cases = {
    'Mincha near home': { do: 'minyan', prayer: 'm', place: 'home' },
    'where is shacharis in Boro Park': { do: 'minyan', prayer: 's', place: 'boro park' },
    'call Mom': { do: 'call', name: 'mom' },
    'phone number for Walgreens': { do: 'find', name: 'walgreens' },
    'where is my package': { do: 'packages' },
    'is it going to rain tomorrow': { do: 'weather', day: 'tomorrow' },
    'how is the stock market': { do: 'markets' },
    'what time is shkia in Lakewood': { do: 'zmanim', place: 'lakewood', which: 'shkia' },
    'I need a taxi': { do: 'car' },
    'chat with Verizon': { do: 'chat', name: 'verizon' },
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(rules(said), want, said);
  assert.equal(rules('who is the mayor of Lakewood').do, 'ask');
  // When the AI is off or fails, these still go to the right place.
  const more = { 'check my mail': 'email', 'emails from Jane': 'mailfrom', 'did my Amazon order ship': 'packages', 'what is the best price for paper towels': 'bestprice', 'what is today': 'today', 'what is the Hebrew date': 'today', 'go back': 'main', 'main menu': 'main' };
  for (const [said, want] of Object.entries(more)) assert.equal(rules(said).do, want, said);
  assert.equal(rules('emails from Jane').name, 'Jane');
  assert.equal(rules('what is the date of Purim').do, 'ask');
  assert.equal(rules('help').do, 'help');
});

test('say what you want on the phone: no news, weather at home, call a saved person, a question', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Mom', phone: '7325550188' }]);
  const c = await login(srv);
  let r = await c.press('8');
  assert.match(r.text, /^Assistant\. Ask me anything, or tell me what to do, like: call Mom, send an email, or Mincha near home\. To go back, press star\./);
  assert.match(r.xml, /input="dtmf speech"/);
  r = await c.sayWords('the news please');
  assert.match(r.text, /^Dialdesk does not read the news\. For the weather, press 1\./);
  r = await c.press('*');
  await c.press('8');
  r = await c.sayWords('what is the weather');
  assert.match(r.text, /^Weather for Home\. Today:/);
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./);
  await c.press('8');
  r = await c.sayWords('call my mother');
  assert.match(r.text, /Connecting you to Mom\./);
  assert.match(r.xml, /\+17325550188/);
  assert.ok(!srv.logs.some((l) => /mother|7325550188/.test(l)), 'what was said and the number stay out of the logs');
  // The same keys a caller would press.
  const say = async (words) => { const k = await login(srv); await k.press('8'); return k.sayWords(words); };
  r = await say('main menu');
  assert.match(r.text, /^Main menu\. How may I help you\?/);
  r = await say('go back');
  assert.match(r.text, /^Main menu\. How may I help you\?/);
  r = await say('what is the Hebrew date');
  assert.match(r.text, /^Today is .*For the weather, press 1\. For the markets and dollar rates, press 2\./);
  r = await say('check my mail');
  assert.match(r.text, /New emails\. \d+ messages\. Press a number anytime to open one\. 1\. /);
  r = await say('emails from Jane');
  assert.match(r.text, /^Emails from Jane\..*Messages from Jane\. 1 message/, 'the search for Jane runs, not the packages list');
  r = await say('did my Amazon order ship');
  assert.match(r.text, /^One moment, I am checking your email for packages\./);
  r = await say('what is the best price for paper towels');
  assert.match(r.text, /paper towels/);
  assert.doesNotMatch(r.text, /^Best price for your shopping list\./, 'the item asked about is priced, not the whole list');
}, { DIALDESK_WEATHER_LAT: '40.7128', DIALDESK_WEATHER_LON: '-74.0060', DIALDESK_WEATHER_PLACE: 'Home', DIALDESK_CONNECT: 'on' }, { now: () => NOW }));

test('speed dial: 4, then 4, lists saved phone numbers; one key connects', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Mom', phone: '7325550188' }, { name: 'Dr Cohen', phone: '7325550177' }, { name: 'Shoprite', email: 'x@y.com' }]);
  const c = await login(srv);
  await c.press('4');
  let r = await c.press('4');
  assert.match(r.text, /^Speed dial\. For Mom, press 1\. For Dr Cohen, press 2\. To go back, press star\.$/);
  r = await c.press('2');
  assert.match(r.text, /Connecting you to Dr Cohen/);
}, { DIALDESK_CONNECT: 'on' }, { now: () => NOW }));

test('packages: numbers found in tracking links, the place from the email, carrier by number shape', () => {
  const p = P.detect({ id: 'a', from: 'Target', date: 1, subject: 'Your order has shipped', text: 'Track it: https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223197428490 . It arrived at the USPS facility in Kearny, NJ.' });
  assert.equal(p.cid, 'usps');
  assert.equal(p.trk, '9400111899223197428490');
  assert.equal(p.where, 'Kearny, NJ');
  assert.match(P.speakPackage(p), /The email says it was last in Kearny, NJ\. Carrier U S P S, tracking number ending in 8 4 9 0\./);
  assert.equal(P.carrierOf('1Z999AA10123456784'), 'ups');
  assert.equal(P.carrierOf('123456789012'), 'fedex');
  assert.equal(P.carrierOf('9400111899223197428490'), 'usps');
});

test('live tracking: newest scan, the place said plainly, a monthly limit, results kept', async () => {
  const mem = new Map();
  const store = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => { mem.set(k, v); } };
  let n = 0;
  const { fakeToday } = require('./sim');
  const fetchImpl = async (u, i) => { n++; return fakeToday(new URL(u), i); };
  const tr = createTracker({ apiKey: KEY, fetchImpl, store, now: () => NOW, limit: 2 });
  const r = await tr.track('9400111899223197428490');
  assert.equal(r.where, 'Secaucus, N J');
  assert.equal(r.milestone, 'in_transit');
  assert.equal(speakLive(r, 'the post office', NOW), 'Live from the post office: On its way. The carrier says: Departed facility. Last seen in Secaucus, N J, today at 6 40 A M. Expected Saturday, December 19.');
  await tr.track('9400111899223197428490');
  assert.equal(n, 1, 'second time from Sync');
  await tr.track('9400111899223197428491');
  const r3 = await tr.track('9400111899223197428492');
  assert.equal(r3.why, 'limit', 'the free plan limit is kept');
  assert.equal(sayPlace('BROOKLYN NY 11230'), 'Brooklyn, N Y');
  const bad = await createTracker({ apiKey: 'apik_wrong' + 'x'.repeat(20), fetchImpl, store: null }).track('123456789012');
  assert.equal(bad.why, 'key');
});

test('packages on the phone: live status (2), the carrier line with the number (6), the full number (7), and any typed number', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('1');
  r = await c.press('3');
  assert.match(r.text, /To check any tracking number, press 7\./);
  r = await c.press('1');
  assert.match(r.text, /To hear where it is right now, press 2\. To call the post office, press 6\. For the next package, press 3\. For more choices, press 0\. To go back, press star\.$/);
  r = await c.press('0');
  assert.match(r.text, /^All choices\. .*For the full tracking number, press 7\./);
  r = await c.press('2');
  assert.match(r.text, /One moment, I am asking the post office\. Live from the post office: On its way\..*Last seen in Secaucus, N J/);
  r = await c.press('7');
  assert.match(r.text, /The tracking number is 9 4 0 0, 1 1 1 8, 9 9 2 2, 3 1 9 7, 4 2 8 4, 9 0\./);
  r = await c.press('6');
  assert.match(r.text, /When they ask, type the tracking number: 9 4 0 0,.*Connecting you to the post office\./);
  assert.match(r.xml, /\+18002758777/);
  // A number from a paper slip, typed in.
  const c2 = await login(srv);
  await c2.press('1');
  await c2.press('3');
  r = await c2.press('7');
  assert.match(r.text, /^Type the tracking number, then pound\./);
  r = await c2.press('9400111899223197428490');
  assert.match(r.text, /Live from the post office: On its way\..*To call the post office, press 6\. To check again, press 2\. To type another number, press 7\./);
  assert.ok(!srv.logs.some((l) => l.includes('9400111899223197428490')), 'tracking numbers stay out of the logs');
}, { SHIP24_API_KEY: KEY, DIALDESK_CONNECT: 'on' }, {
  now: () => NOW,
  mailbox: [...defaultMailbox(), msg('m0000p01', { from: 'Target <orders@target.com>', subject: 'Your order has shipped', body: 'Track it: https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223197428490 Arriving Saturday.' })],
}));

test('packages without the Ship24 key say how to get live tracking, and still offer the carrier line', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('3');
  let r = await c.press('7');
  r = await c.press('123456789012');
  assert.match(r.text, /That looks like a FedEx number\. Live tracking from the carrier needs the free Ship24 key, on your website, on the Connections page, box 9\. To call FedEx, press 6\./);
}, { DIALDESK_CONNECT: 'on' }, { now: () => NOW }));

test('any stock by name, and the invest-by-phone line', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('5');
  let r = await c.press('2');
  assert.match(r.text, /To hear any stock, press 1 and say the company\. To invest by phone, press 2\./);
  r = await c.press('1');
  assert.match(r.text, /^Say the company, like Meta or Amazon\./);
  assert.match(r.xml, /input="speech"/);
  r = await c.sayWords('Meta');
  assert.match(r.text, /^Meta Platforms is at 612 dollars, up 2\.0 percent today\. .*To hear another stock, press 1\. To invest by phone, press 2\./);
  r = await c.press('1');
  r = await c.sayWords('Unilever');
  assert.match(r.text, /^Unilever is at 59\.40 dollars, down 1\.0 percent today\./);
  r = await c.press('1');
  r = await c.sayWords('Shoprite');
  assert.match(r.text, /^I could not find a stock for Shoprite\./);
  r = await c.press('2');
  assert.match(r.text, /Dialdesk only connects the call\. It never moves money.*Connecting you to my investing line\./);
  assert.match(r.xml, /\+18455550123/);
  // Said on the main menu (8): straight to the stock.
  await c.dial(); await c.press(PIN);
  await c.press('8');
  r = await c.sayWords('where is Meta holding');
  assert.match(r.text, /Meta Platforms is at 612 dollars/);
  assert.ok(!srv.logs.some((l) => /8455550123|Meta|Unilever/.test(l)), 'numbers and what was said stay out of the logs');
}, { DIALDESK_INVEST_PHONE: '845-555-0123', DIALDESK_INVEST_NAME: 'my investing line', DIALDESK_CONNECT: 'on' }, { now: () => NOW }));

test('without an invest line, key 2 is not offered', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('5');
  const r = await c.press('2');
  assert.match(r.text, /To hear any stock, press 1 and say the company\. To hear it again, press 5\./);
}, {}, { now: () => NOW }));

test('minyan: "school" means "shul" the first time; said again, it asks which one', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('6');
  let r = await c.press('7');
  assert.match(r.text, /Say a shul's name/);
  r = await c.sayWords('Lutsk school');
  assert.match(r.text, /^Bais Medrash Lutzk\. 520 New Egypt Rd, Lakewood/);
  r = await c.press('*');
  assert.match(r.text, /Minyan and zmanim/);
  await c.press('7');
  r = await c.sayWords('Lutsk school');
  assert.match(r.text, /^Did you mean shul\? Press 1\. Or school, press 2\. To say it again, press 3\./);
  r = await c.press('1');
  assert.match(r.text, /Bais Medrash Lutzk\./);
  r = await c.press('*');
  assert.match(r.text, /Minyan and zmanim/);
  await c.press('7');
  await c.sayWords('Lutsk school');
  await c.press('*'); await c.press('7');
  r = await c.sayWords('Lutsk school');
  assert.match(r.text, /^Did you mean shul\?/);
  r = await c.press('2');                                  // they really meant "school"
  assert.doesNotMatch(r.text, /Bais Medrash Lutzk/);
  assert.match(r.text, /Lutsk/);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood' }));

test('section words stay in their section: "school" is not changed outside the minyan section', () => {
  const { sectionOf, sectionFix } = require('../src/heard');
  assert.equal(sectionOf('mnsay'), 'minyan');
  assert.equal(sectionFix('minyan', 'Lutsk school').text, 'Lutsk shul');
  assert.equal(sectionOf('pfsay'), 'places');
  assert.equal(sectionFix('places', 'driving school').text, 'driving school');
  assert.equal(sectionFix('flights', 'new work').text, 'Newark');
  assert.equal(sectionOf('say'), '');
  assert.equal(require('../src/intent').rules('school supplies').do, 'ask');
});

test('call a saved name the phone heard a little wrong: it asks first, then calls', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Shloimie Katz', phone: '7325550166' }, { name: 'Mom', phone: '7325550188' }]);
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('call Shloimy');
  assert.match(r.text, /^Did you mean Shloimie Katz, from your address book\? To call, press 1\. If not, press 2/);
  assert.doesNotMatch(r.xml, /<Dial/);
  r = await c.press('1');
  assert.match(r.xml, /<Number>\+17325550166<\/Number>/);
}, { DIALDESK_CONNECT: 'on' }));

test('say what you want: "Lutzk shul" goes straight to that shul', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('8');
  const r = await c.sayWords('Lutzk shul');
  assert.match(r.text, /Bais Medrash Lutzk\. 520 New Egypt Rd, Lakewood/);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood' }));

test('call by name: two saved names match, so it asks which one and never dials', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Avi Cohen', phone: '7325550101' }, { name: 'Ari Cohen', phone: '7325550102' }, { name: 'Mom', phone: '7325550188' }, { name: 'Mommy Rivka', phone: '7325550189' }]);
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('call Cohen');
  assert.match(r.text, /^Did you mean Avi Cohen\? Press 1\. Ari Cohen, press 2\. To go back, press star\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  r = await c.press('2');
  assert.match(r.xml, /<Number>\+17325550102<\/Number>/);
}, { DIALDESK_CONNECT: 'on' }));

test('call by name: "call Mommy" with Mom and Mommy Rivka saved asks', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Mom', phone: '7325550188' }, { name: 'Mommy Rivka', phone: '7325550189' }]);
  const c = await login(srv);
  await c.press('8');
  const r = await c.sayWords('call Mommy');
  assert.match(r.text, /^Did you mean .*Press 1\. .*press 2\. To go back, press star\./);
  assert.doesNotMatch(r.xml, /<Dial/);
}, { DIALDESK_CONNECT: 'on' }));

test('call by name: "call Abi" sounds like Avi and Ari, so it asks instead of searching', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Avi', phone: '7325550101' }, { name: 'Ari', phone: '7325550102' }]);
  const c = await login(srv);
  await c.press('8');
  const r = await c.sayWords('call Abi');
  assert.match(r.text, /^Did you mean (Avi|Ari)\? Press 1\. (Avi|Ari), press 2\. To go back, press star\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  assert.doesNotMatch(r.text, /looking on the web/);
}, { DIALDESK_CONNECT: 'on' }));

test('call by name: a dash in a saved name counts as a space', () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Yaakov-Moshe', phone: '7325550177' }]);
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('call Yaakov  Moshe');
  assert.match(r.xml, /<Number>\+17325550177<\/Number>/);
  const c2 = await login(srv);
  await c2.press('8');
  r = await c2.sayWords('call yakov moishe');
  assert.match(r.text, /^Did you mean Yaakov-Moshe, from your address book\? To call, press 1\./);
  r = await c2.press('1');
  assert.match(r.xml, /<Number>\+17325550177<\/Number>/);
}, { DIALDESK_CONNECT: 'on' }));

test('911: key 8 and the phone finder say to hang up and dial 9 1 1, with no search and no dial', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('8');
  let r = await c.sayWords('call 911');
  assert.match(r.text, /^For an emergency, hang up and dial 9 1 1\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  await c.press('8');
  r = await c.sayWords('911');
  assert.match(r.text, /^For an emergency, hang up and dial 9 1 1\./);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' }));

test('the way in: say what you want right after the PIN; silence or 0 gives the choices; keys still work', () => withServer(async (srv) => {
  let c = await login(srv);
  let r = await c.sayWords('what is the Hebrew date');
  assert.match(r.text, /^Today is /);
  c = await login(srv);
  assert.match(c.last.xml, /input="dtmf speech"[^>]*timeout="8"/, 'the start waits 8 seconds for speech');
  // A pause: one more chance to speak, still listening.
  r = await c.silence();
  assert.match(r.text, /^I am listening\. Tell me what you need/);
  assert.match(r.xml, /input="dtmf speech"/);
  r = await c.sayWords('the weather');
  assert.match(r.text, /^Weather/);
  c = await login(srv);
  await c.silence();
  r = await c.silence();
  assert.match(r.text, /^Here are your choices\. Email, 1\. Getting around, 2\. Shopping, 3\..*Calls and contacts, 4\..*Money, 7\. Ask the assistant, 8\./);
  assert.doesNotMatch(r.xml, /input="dtmf speech"/, 'after two pauses, keys only');
  c = await login(srv);
  r = await c.press('0');
  assert.match(r.text, /^Help\. Here are your choices\. Email, 1\./);
  r = await c.press('0');
  assert.match(r.text, /^Here are your options in detail\. For email, packages and letters, press 1\./);
  c = await login(srv);
  r = await c.press('5');
  assert.match(r.text, /For the weather, press 1\. For the markets and dollar rates, press 2\./);
  r = await c.press('*');
  assert.match(r.text, /^Main menu\. How may I help you\? To speak your request, press 8\. For the full list of options, press 0\./);
}));

test('trips, outings and vacations (2, then 4), near home or somewhere else', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('2');
  let r = await c.press('4');
  assert.match(r.text, /^Trips, outings and vacations\. For things to do near home, press 1\. For a trip somewhere else, like the Catskills or Orlando, press 2\./);
  r = await c.press('1');
  assert.match(r.text, /^Family activities and outings near Lakewood\./);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood' }));

test('the Important email folder leaves out offers and promotions', () => {
  const { FOLDER_PRESETS } = require('../src/settings');
  const q = FOLDER_PRESETS.find((f) => f.id === 'important').q;
  assert.match(q, /is:starred OR \(is:important -category:promotions -category:social -category:forums -subject:\(offer OR offers OR sale/);
});
