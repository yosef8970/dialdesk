'use strict';
// Understanding what callers say (part D), the greeting, short messages,
// and the Ask privacy wording. All with fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, Call, PIN } = require('./sim');
const { rules, understand } = require('../src/intent');

const ENV = {
  SERPAPI_API_KEY: 'a'.repeat(64), GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on', ANTHROPIC_API_KEY: 'sk-test',
  DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood', DIALDESK_SPEECH: 'on', DIALDESK_SHOP_SPEECH: 'on',
};
const NOON = Date.parse('2026-12-17T17:00:00Z');
async function withServer(fn, now = NOON) {
  const srv = await startServer(ENV, { now: () => now });
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  return c;
}

test('D2: word rules place everyday requests without the AI', () => {
  const want = {
    'email please': 'email', 'open my gmail': 'email', 'go to email': 'email', 'do I have mail': 'email', 'what emails came in': 'email',
    'pizza near me': 'nearby', 'pharmacy open now': 'nearby', 'nearest gas station': 'nearby', 'kosher restaurant nearby': 'nearby',
    'seforim store': 'nearby', 'sheitel macher near me': 'nearby', 'mikvah near me': 'nearby',
    'add milk to my list': 'shop', 'order Tide': 'shop', 'what is on my list': 'list', 'compare prices': 'bestprice',
    'my orders': 'orders', 'cancel my order': 'orders', 'what did I order': 'orders',
    'I want to talk to Mom': 'call', 'vacation in the Catskills': 'outings', 'fun places nearby': 'outings',
    'take me to ShopRite': 'directions', 'how far is Newark airport': 'directions', 'send a postcard': 'letter',
    'I am confused': 'help', 'what are my choices': 'help',
    'I am done': 'hangup', 'end the call': 'hangup', "that's all, thank you": 'hangup',
    'when does Shabbos start': 'zmanim', 'chatzos today': 'zmanim', 'alos hashachar': 'zmanim',
    'which day of the week is it': 'today', 'how much is a ticket to Florida': 'flights', 'did Jane write me': 'mailq',
  };
  for (const [said, kind] of Object.entries(want)) assert.equal(rules(said).do, kind, said);
  assert.deepEqual(rules('add milk to my list'), { do: 'shop', item: 'milk' });
  assert.equal(rules('pizza near me').what, 'pizza');
  assert.equal(rules('did Jane write me').name, 'Jane');
  assert.equal(rules('how much is a ticket to Florida').to, 'florida');
  assert.equal(rules('I want to talk to Mom').name, 'mom');
  // Not a person to call.
  assert.notEqual(rules('I want to talk to a person').do, 'call');
});

test('D3: "walking directions to the shul" asks for directions, not a shul named "walking directions"', () => {
  assert.deepEqual(rules('walking directions to the shul'), { do: 'directions', place: 'shul' });
  assert.equal(rules('directions to the Lutzk shul').do, 'directions');
  assert.equal(rules('Mincha at the Lutzk shul').do, 'minyan');
});

test('D1: a question about the caller\'s own things gets the AI\'s second look; general questions go straight to Ask', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{"do":"packages"}' }] }) }; };
  const opts = { apiKey: 'sk-test', fetchImpl };
  assert.deepEqual(await understand('when will the thing I bought get here', opts), { do: 'packages', ask: undefined, about: '', what: undefined, place: '', name: '', prayer: 'n' });
  assert.equal(calls, 1);
  assert.equal((await understand('what is the capital of France', opts)).do, 'ask');
  assert.equal((await understand('how tall is Mount Everest', opts)).do, 'ask');
  assert.equal(calls, 1, 'general questions do not call the AI');
});

test('D2 by phone: "pizza near me" searches near home; "my orders" opens orders; "I am done" says goodbye', () => withServer(async (srv) => {
  let c = await login(srv);
  let r = await c.sayWords('pharmacy near me');
  assert.doesNotMatch(r.text, /answer|I could not/i);
  assert.match(r.text, /CVS Pharmacy|pharmac/i);
  c = await login(srv);
  r = await c.sayWords('my orders');
  assert.match(r.text, /order/i);
  assert.doesNotMatch(r.text, /^Shopping\./);
  c = await login(srv);
  r = await c.sayWords('I am done');
  assert.match(r.xml, /<Hangup\/>/);
}));

test('D4: the greeting says good evening from 5 PM until 4 AM, then good morning', async () => {
  const at = async (iso) => {
    let text = '';
    await withServer(async (srv) => { const c = await login(srv); text = c.last.text; }, Date.parse(iso));
    return text;
  };
  assert.match(await at('2026-12-18T05:30:00Z'), /^Good evening/); // 12:30 AM Eastern
  assert.match(await at('2026-12-18T08:59:00Z'), /^Good evening/); // 3:59 AM
  assert.match(await at('2026-12-18T09:30:00Z'), /^Good morning/); // 4:30 AM
  assert.match(await at('2026-12-18T18:00:00Z'), /^Good afternoon/); // 1 PM
  assert.match(await at('2026-12-18T22:30:00Z'), /^Good evening/); // 5:30 PM
});

test('D5: the main help, trip results, minyan help and traffic calls are short (under about 30 seconds)', () => withServer(async (srv) => {
  const words = (t) => t.split(/\s+/).filter(Boolean).length;
  let c = await login(srv);
  let r = await c.press('0');
  // About 25 seconds: the keys, speed dial on pound, and star to go back.
  assert.ok(words(r.text) <= 60, r.text);
  assert.match(r.text, /Star goes back, and star twice goes to the main menu\./);
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  const minyanHelp = src('minyan.js').match(/const ALL_KEYS = '([^']+)'/)[1];
  assert.ok(words(minyanHelp) <= 40, minyanHelp);
  assert.match(src('maps.js'), /'Traffic calls are on\. If traffic would make you 10 or more minutes late, I call you, at most twice\. '/);
  const short = src('outings.js').match(/const CARD_SHORT = '([^']+)'/)[1];
  assert.ok(words(short) <= 25);
  const { weekHours } = require('../src/maps');
  const same = ['Monday: 8:00 AM – 10:30 PM', 'Tuesday: 8:00 AM – 10:30 PM', 'Wednesday: 8:00 AM – 10:30 PM', 'Thursday: 8:00 AM – 10:30 PM', 'Friday: 8:00 AM – 2:00 PM', 'Saturday: Closed', 'Sunday: 8:00 AM – 10:30 PM'];
  assert.match(weekHours(same), /^Monday to Thursday: 8 AM to 10 30 PM\. Friday: 8 AM to 2 PM\. Saturday: Closed\. Sunday: 8 AM to 10 30 PM$/);
}));

test('B5: the Ask privacy wording says the record goes within 10 minutes after hanging up', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['src/shop/seo.js', 'src/shop/web.js', 'guide/index.html']) {
    assert.match(read(f), /erased when you go back, or within 10 minutes after you hang up/, f);
    assert.doesNotMatch(read(f), /erased when you go back or hang up/, f);
  }
  assert.match(read('src/ivr.js'), /deps\.store\.set\(ASK_KEY\(s\), \{[^}]*\}, 600\)/, 'the record really expires after 10 minutes');
});

// ---------- December 20: more Jewish words, and numbers read well ----------
test('davening words: daven, shtiebel, kaddish, tefillah, vasikin all mean the minyan finder', () => {
  const { rules } = require('../src/intent');
  assert.deepEqual(rules('where can i daven mincha'), { do: 'minyan', prayer: 'm', place: 'home' });
  assert.equal(rules('i need to say kaddish').do, 'minyan');
  assert.equal(rules('is there a shtiebel near me').do, 'minyan');
  assert.equal(rules('vasikin minyan tomorrow').prayer, 's');
  assert.equal(rules('where can I pray with a minyan in Monsey').place, 'monsey');
  assert.equal(rules('tefillah times').do, 'minyan');
  const { fixHeard } = require('../src/heard');
  assert.equal(fixHeard('where is the shteeble'), 'where is the shtiebel');
  assert.equal(fixHeard('I need to say caddish'), 'I need to say kaddish');
});

test('emails: codes, phone, order and tracking numbers digit by digit; amounts and years as numbers', () => {
  const { speakNumbers } = require('../src/clean');
  assert.equal(speakNumbers('Your verification code is 482917.'), 'Your verification code (not read).');
  assert.equal(speakNumbers('Call us at (732) 555-0101.'), 'Call us at 7 3 2, 5 5 5, 0 1 0 1.');
  assert.equal(speakNumbers('Order #112-3456789-1234567 shipped'), 'Order number 1 1 2, 3 4 5 6 7 8 9, 1 2 3 4 5 6 7 shipped');
  assert.equal(speakNumbers('Card ending in 3829.'), 'Card ending in 3 8 2 9.');
  assert.equal(speakNumbers('Tracking 1Z999AA10123456784'), 'Tracking 1 Z 9 9 9 A A 1 0 1 2 3 4 5 6 7 8 4');
  assert.equal(speakNumbers('You paid $3,829.50 for 2026 tickets. 3829 people came.'), 'You paid $3,829.50 for 2026 tickets. 3829 people came.');
  assert.equal(speakNumbers('Meet at 10:30 on the 3rd floor'), 'Meet at 10:30 on the 3rd floor');
});
