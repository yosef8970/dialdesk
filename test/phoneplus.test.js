'use strict';
// Newer My phone apps (src/shop/phoneplus.js) and the fuller basic apps
// (src/shop/phonebase.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createLiveWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');
const { APPS } = require('../src/shop/myphone');
const { barcode } = require('../src/shop/phoneplus');
const { createWeather } = require('../src/weather');

const NOW = Date.parse('2027-01-04T15:00:00Z');
const MSG = { id: 'abc12345', from: 'Evergreen <ship@example.com>', subject: 'Your order is out for delivery', date: NOW - 3600000, plain: 'Out for delivery today. <script>x</script> UPS tracking number 1Z999AA10123456784', attachments: ['form.pdf'], unread: true };
const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
async function site({ env = {} } = {}) {
  const store = createMemoryStore(), sent = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === 'script.google.com') {
      const q = init.method === 'POST' ? new URLSearchParams(init.body) : u.searchParams;
      if (q.get('op') === 'list') return json({ ids: [MSG.id] });
      if (q.get('op') === 'get') return json(MSG);
      sent.push(Object.fromEntries(q)); return json({ ok: true });
    }
    if (u.hostname === 'query1.finance.yahoo.com') {
      if (/search/.test(u.pathname)) return json({ quotes: [{ symbol: 'WMT', shortname: 'Walmart <b>', quoteType: 'EQUITY' }] });
      return json({ chart: { result: [{ meta: { regularMarketPrice: 99, previousClose: 100, shortName: 'Walmart <b>' }, indicators: { quote: [{ close: [90, null, 95, 99] }] } }] } });
    }
    return json({}, 404);
  };
  const web = createLiveWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573'), DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/x/exec', DIALDESK_MAIL_SECRET: 's', DIALDESK_MASTER_KEY: 'ef'.repeat(32), ...env }, { store, fetchImpl, client: null, log: () => {}, now: () => NOW });
  const s = { store, sent, cookie: '', k: '' };
  s.go = async (params) => { const o = await web.handle({ params: { p: 'apps', k: s.k, ...params }, cookie: s.cookie }); if (o.setCookie) s.cookie = o.setCookie; s.k = (o.body.match(/name="k" value="([^"]+)"/) || [])[1] || s.k; return o.body.replace(/<script>[\s\S]*?<\/script>/g, ''); };
  await s.go({ a: 'login', pin: '48291573' });
  return s;
}

test('every app has its own color, a picture and words for the App Store', async () => {
  assert.equal(new Set(APPS.map((a) => a.c)).size, APPS.length);
  const icons = require('../guide/icons.json');
  for (const a of APPS) assert.ok(JSON.stringify(icons).includes(a.mi), a.mi);
  const s = await site(), b = await s.go({ v: 'store' });
  for (const a of APPS) if (!['store', 'set'].includes(a.v)) assert.match(await s.go({ v: 'store', s: 'one', app: a.v }), new RegExp(`<h3>${a.name}</h3>`), a.v);
  assert.match(b, /no videos, no chats with strangers and no ads/);
});

test('Wallet: store cards only, never a payment card or a social security number', async () => {
  const s = await site();
  for (const x of [{ n: 'Store', num: '4111 1111 1111 1111' }, { n: 'My Visa', num: '12345678' }, { n: 'Me', num: '123-45-6789' }]) await s.go({ v: 'wallet', a: 'phcard', ...x });
  assert.equal(await s.store.get('ph-wallet'), null);
  await s.go({ v: 'wallet', a: 'phcard', n: 'Library <b>', num: 'A-1234', c: '2' });
  assert.doesNotMatch(JSON.stringify(await s.store.get('ph-wallet')), /A-1234/, 'sealed in the store');
  const id = /v=wallet&(?:amp;)?i=([0-9a-f]{12})/.exec(await s.go({ v: 'wallet' }))[1], b = await s.go({ v: 'wallet', i: id });
  assert.match(b, /aria-label="Barcode"/); assert.match(b, /Library &lt;b&gt;/);
  assert.equal(barcode('שלום'), '');
  // Code 128 B: start, the letter, its check, stop. 11 lines wide each.
  assert.match(barcode('A'), /viewBox="0 0 66 50"/);
});

test('Health: numbers that make sense, newest first, kept sealed', async () => {
  const s = await site();
  await s.go({ v: 'health', a: 'phhealth', kind: 'bp', x: '120', y: '80' });
  assert.match(await s.go({ v: 'health', a: 'phhealth', kind: 'bp', x: '80', y: '120' }), /do not look right/);
  assert.match(await s.go({ v: 'health', a: 'phhealth', kind: 'weight', x: '9999' }), /do not look right/);
  await s.go({ v: 'health', a: 'phhealth', kind: 'constructor', x: '1' });
  const b = await s.go({ v: 'health' }); assert.match(b, /120\/80/);
  assert.match(await s.go({ v: 'health', kind: 'bp' }), /ask your doctor/);
  assert.doesNotMatch(JSON.stringify(await s.store.get('ph-health')), /"b":80/, 'sealed in the store');
});

test('Packages: found in the shipping emails, and numbers saved by hand', async () => {
  const s = await site();
  const b = await s.go({ v: 'pack' });
  assert.match(b, /package is<\/p>|package is on the way/); assert.match(b, /1Z999AA10123456784/); assert.match(b, /tel:8007425877/);
  assert.match(await s.go({ v: 'pack', a: 'phpack', n: 'x', num: '12' }), /whole tracking number/);
  await s.go({ v: 'pack', a: 'phpack', n: 'Shoes', num: '1z 999aa1 0123456784' });
  assert.equal((await s.store.get('ph-pack'))[0].num, '1Z999AA10123456784');
});

test('Stocks: the markets, a company to follow, and its chart', async () => {
  const s = await site();
  assert.match(await s.go({ v: 'stocks', a: 'phstock', name: 'Walmart' }), /Added/);
  const b = await s.go({ v: 'stocks' }); assert.match(b, /WMT/); assert.match(b, /−1\.00%/); assert.doesNotMatch(b, /Walmart <b>/);
  assert.match(await s.go({ v: 'stocks', i: 'WMT', r2: '1y' }), /class="pspk"/);
  assert.doesNotMatch(await s.go({ v: 'stocks', i: '../x' }), /class="pspk"/);
});

test('Translate asks the assistant only when the button is pressed', async () => {
  const s = await site();
  assert.match(await s.go({ v: 'trans' }), /needs your AI key/);
  assert.match(await s.go({ v: 'trans', a: 'phtrans', t: 'hello', from: 'en', dest: 'he' }), /needs your AI key/);
});

test('Email: a draft is kept, a forward and a quick answer are checked before they go', async () => {
  const s = await site();
  assert.match(await s.go({ v: 'mail', a: 'phreview', draft: '1', to: 'avi@example.com', subject: 'Hi', text: 'Not yet' }), /Draft saved/);
  assert.match(await s.go({ v: 'mail', s: 'drafts' }), /Hi/);
  assert.equal(s.sent.length, 0);
  const r = await s.go({ v: 'mail', a: 'phreview', id: MSG.id, how: 'reply', text: 'Thank you.' });
  assert.match(r, /Thank you\./); assert.equal(s.sent.length, 0);
});

test('Contacts: a vCard or lines from another phone come in once', async () => {
  const s = await site(), text = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Dovid Green\r\nTEL;TYPE=CELL:(732) 555-0188\r\nEND:VCARD\r\nBEGIN:VCARD\nFN:Avi <b>\nEMAIL:avi@example.com\nEND:VCARD';
  await s.go({ v: 'people', a: 'phimport', text }); await s.go({ v: 'people', a: 'phimport', text });
  const l = await s.store.get('ph-people'); assert.equal(l.length, 2);
  assert.match(await s.go({ v: 'people' }), /Dovid Green/); assert.doesNotMatch(await s.go({ v: 'people' }), /Avi <b>/);
});

test('Settings: the wallpaper, big words, the bottom apps, and a copy without secrets', async () => {
  const s = await site();
  await s.go({ v: 'set', a: 'phset', do: 'look', wall: 'night', size: 'x', abc: '1' });
  assert.match(await s.go({}), /data-size="x"/);
  await s.go({ v: 'set', a: 'phset', do: 'look', wall: '"><script>', size: 'zzz' });
  assert.doesNotMatch(await s.go({}), /"><script>|data-size="zzz"/);
  const b = await s.go({ v: 'set', s: 'copy' }), f = Buffer.from(/base64,([^"]+)/.exec(b)[1], 'base64').toString();
  assert.ok(JSON.parse(f).people);
});

test('weather for the app: every hour, the week and warnings, or only the week', async () => {
  const at = (h) => new Date(NOW + h * 3600000).toISOString();
  let fail = false;
  const w = createWeather({ now: () => NOW, fetchImpl: async (u) => {
    if (/points/.test(u)) return json({ properties: { forecast: 'https://api.weather.gov/f', forecastHourly: 'https://api.weather.gov/h' } });
    if (/\/f$/.test(u)) return json({ properties: { periods: [{ name: 'Today', temperature: 40, temperatureUnit: 'F', detailedForecast: 'Sunny.', shortForecast: 'Sunny', isDaytime: true }] } });
    if (fail) return json({}, 500);
    if (/\/h$/.test(u)) return json({ properties: { periods: [{ startTime: at(0), endTime: at(1), temperature: 38, shortForecast: 'Clear' }] } });
    return json({ features: [{ properties: { event: 'Wind Advisory', description: 'Windy <b>' } }] });
  } });
  const r = await w.full(41.1, -74);
  assert.equal(r.hours[0].temp, 38); assert.equal(r.alerts[0].name, 'Wind Advisory'); assert.doesNotMatch(r.alerts[0].text, /</);
  fail = true; const q = await w.full(40, -74); assert.equal(q.hours.length, 0); assert.equal(q.periods.length, 1);
});

test('nothing improper: words, products, places, websites and QR codes', async () => {
  const d = require('../src/decency'), { okSite } = require('../src/shop/apps'), { blocked } = require('../src/shop/plan');
  for (const t of ['string bikini', 'a thong', 'negligee', 'upskirt', 'boobs', 'see-through blouse', 'swimsuit models', 'dirty pictures', 'hot girls', 'sexy dress', 'lingerie', 'hentai']) { assert.ok(d.badText(t), t); assert.ok(d.badName(t), t); assert.ok(blocked(t), t); }
  // Plain things stay: clothing, food, towns, a doctor's words, Purim.
  for (const t of ['boys swimsuit', 'girls dress size 6', 'pussy willow stems', 'chicken breast', 'breast cancer screening', 'Sussex County', 'adult costume', 'adult diapers', 'sheer curtains', 'cocktail napkins', 'hot chicken', 'thong sandals size 9', 'booboo bandages', 'booby trap']) { assert.ok(!d.badText(t), t); assert.ok(!blocked(t), t); }
  for (const u of ['https://www.pornhub.com/', 'https://xvideos.com', 'https://a.xxx/', 'https://onlyfans.com/x', 'https://sex.example.com', 'https://example.com/hot-girls', 'https://example.com/?q=lingerie%20set', 'https://www.youtube.com/']) assert.equal(okSite(u), false, u);
  for (const u of ['https://www.sussexcountynj.gov/', 'https://essex.edu/', 'https://sextonford.com/', 'https://www.coned.com/pay', 'https://middlesexbank.com', 'https://www.nakedjuice.com', 'https://www.nakedwines.com']) assert.equal(okSite(u), true, u);
  const s = await site();
  assert.match(await s.go({ v: 'shop', a: 'phfind', q: 'string bikini' }), /not sold here/);
  assert.match(await s.go({ v: 'shop', a: 'phcart', name: 'negligee', qty: '1' }), /not sold here/);
  assert.match(await s.go({ v: 'qr', a: 'phmake', t: 'hot girls' }), /cannot be made here/);
  await s.go({ v: 'stocks', a: 'phstock', name: 'Playboy' }); assert.equal(await s.store.get('ph-stocks'), null);
  // No page can load a picture from any other website.
  assert.match(require('../src/shop/web').CSP, /img-src 'self';/); assert.doesNotMatch(require('../src/shop/web').CSP, /img-src[^;]*(https?:|\*|data:)/);
});

test('email pictures and videos are never opened', async () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/shop/phonebase.js'), 'utf8');
  const files = new Function(`return ${/const FILES = (\{[^}]*\})/.exec(src)[1]}`)();
  assert.ok(!Object.values(files).some((m) => /^(image|video)\//.test(m)), JSON.stringify(files));
});

test('the filter: spelling tricks do not pass, and ordinary things do', () => {
  const d = require('../src/decency'), { blocked } = require('../src/shop/plan');
  for (const t of ['s3xy', 's e x y', 's.e.x.y', 's*xy', 's\u0435xy', 'se\u200bxy', 'n\u00fcde', 'n00des', 'sexshop', 'what is the best sexshop', 'lingerieshop', 'hotgirls', 'sugardaddy', 'xvideos', 'nsfw', 'find a l i n g e r i e store', 'p0rn', 'f*ck', 'exotic dancers', 'sexxy', 'seggs', 'pr0n', 'lingeree', 'lingery', 'nakkid', 'strip joint', 'full body massage by women', 'redtube', 'chaturbate', 'stripchat', 'fansly', 'tinder', 'ashley madison', 'thc gummies', 'delta 8', 'cbd vape', 'miniskirt', 'crop top', 'tube top', 'low cut dress', 'onlyfanz', 'chatur bate', 'betonline', 'see thru top', 'sheer blouse', 'hot pants', 'short shorts women', 'bodycon dress', 'spaghetti strap dress', 'lottery scratch-offs', 'escort to your hotel', 'tinder app', 'kindling and tinder app', 'fire tinder dating app', 'escort at the airport girls', 'escort to the airport service', 'naked pictures', 'womens short shorts', 'pole dancing', "women's swimwear", 'swimsuit women', 'bra and panties', 'bet365', 'draftkings', 'fanduel', '\uff53\uff45\uff58\uff59']) { assert.ok(d.badText(t), t); assert.ok(d.badName(t), t); assert.ok(blocked(t), t); }
  // Shopping never searches for the word; everywhere else these are ordinary.
  for (const t of ['escort to the airport', 'escort at the airport', 'police escort']) { assert.ok(!d.badText(t), t); assert.ok(!d.badName(t), t); assert.ok(blocked(t), t); }
  for (const t of ['medium pizza', 'Naked Juice', 'naked juice green machine', 'short shorts boys', "men's short shorts", 'kindling and tinder', 'Tinder sticks firewood', 'housing lottery', 'sheer curtains', 'hot pan', 'spaghetti and meatballs', 'boys shorts', 'scratch off the paint', 'long skirt', 'tinder box candles', 'crop the picture', 'Delta flight 800', 'delta 812', 'lower cut of beef', 'inner tube', 'Delta 89', "Men's T-shirt Medium", 'Witch hazel toner', 'Go Go Curry', 'Deja Vu Cafe', 'thongs sandals', 'thong sandals size 9', 'golf swingers club', 'modest swimwear for women', 'boys swimsuit', 'S, M, L, XL', 'Essex yard sale', 'Middlesex shop', 'popcorn', 'K95 mask', '4x4 truck', 'A B C D E F G', 'Sexton Plumbing', 'call 732-555-0142 at 5', 'bracelet and panty hose', '\u05e9\u05d1\u05ea \u05e9\u05dc\u05d5\u05dd']) { assert.ok(!d.badText(t), t); assert.ok(!d.badName(t), t); assert.ok(!blocked(t), t); }
  for (const h of ['xn--80ak6aa92e.com', 'www.bet365.com', 'draftkings.com', 'sports.betmgm.com', 'tinder.com', 'betonline.ag']) assert.ok(d.badHost(h), h);
});
