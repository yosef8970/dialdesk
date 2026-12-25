'use strict';
// "Try a call" on the public website: a separate, sealed-off Dialjet with
// made-up email, bank and weather. It never reaches a real service: every
// outside request is answered here from made-up data or refused. No AI key,
// no Twilio, no real account, nothing sent anywhere. Each visitor gets their
// own copy, kept in memory for a short time.
const crypto = require('crypto');
const { hashPin } = require('./session');
const { createMemoryStore } = require('./shop/store');

const PIN = '123456';
let pinHash = '';
const PIN_HASH = () => pinHash || (pinHash = hashPin(PIN));
const BASE = 'https://demo.dialdesk.invalid';
const IDLE_MS = 20 * 60 * 1000; // a visitor's copy is dropped after 20 quiet minutes
const MAX_SESSIONS = 60; // copies kept at once (oldest dropped first)
const MAX_STEPS = 300; // keypresses and spoken requests in one demo call
const MAX_NEW_PER_10_MIN = 120; // new demo calls started, all visitors together
const MAX_STEPS_PER_DAY = 20000; // all visitors together, per server instance
// One visitor (a hashed address, from the website): so one script cannot
// make the demo busy for everyone. The limits above stay as a backstop.
const VISITOR_NEW_PER_10_MIN = 8;
const VISITOR_STEPS_PER_10_MIN = 200;
const MAX_VISITORS = 5000;

// ---- made-up data ----
const b64u = (s) => Buffer.from(s).toString('base64url');
function mailbox(now) {
  const msg = (id, from, subject, body, hoursAgo) => {
    // Always "today" in New York, even just after midnight: never earlier
    // than one minute past this day's start there.
    const ny = new Date(now).toLocaleString('en-US', { timeZone: 'America/New_York', hour12: false, hour: 'numeric', minute: 'numeric' }).split(':').map(Number);
    const sinceMidnight = ((ny[0] % 24) * 60 + ny[1]) * 60e3;
    const t = hoursAgo < 12 ? Math.max(now - hoursAgo * 3600e3, now - Math.max(0, sinceMidnight - 60e3)) : now - hoursAgo * 3600e3;
    return { id, threadId: id, labelIds: ['INBOX', 'UNREAD'], internalDate: String(t), snippet: body.slice(0, 80),
      payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, { name: 'Date', value: new Date(t).toUTCString() }], parts: [{ mimeType: 'text/plain', body: { data: b64u(body) } }] } };
  };
  return [
    msg('d0000001', '"Rivka Cohen" <rivka@example.com>', 'Shabbos plans', 'Hi Ma,\nWe are coming for Shabbos with the kids. We will be there by 2 on Friday. Can we bring anything?\n\nLove, Rivka', 2),
    msg('d0000002', 'Lakewood Water <billing@water.example>', 'Your bill is ready', 'Your water bill of $46.20 is due on the 8th of next month.', 5),
    msg('d0000003', '"Dr. Klein\'s office" <office@klein.example>', 'Appointment reminder', 'This is a reminder of your appointment next Tuesday at 10:30 AM. To change it, call the office.', 20),
  ];
}
const WX = ['Today', 'Tonight', 'Tomorrow', 'Tomorrow Night', 'The day after'].map((name, i) => ({
  name, temperature: [40, 28, 43, 30, 45][i], temperatureUnit: 'F',
  detailedForecast: ['Sunny, with a high near 40.', 'Clear, with a low around 28.', 'Partly sunny, with a high near 43.', 'Mostly cloudy, with a low around 30.', 'Chance of rain, with a high near 45.'][i],
}));
function bankAccounts() {
  return [
    { account_id: 'a1', name: 'Checking', mask: '0000', type: 'depository', subtype: 'checking', balances: { available: 1275, current: 1310 } },
    { account_id: 's1', name: 'Savings', mask: '1111', type: 'depository', subtype: 'savings', balances: { available: 4200, current: 4200 } },
    { account_id: 'c1', name: 'Card', mask: '3333', type: 'credit', subtype: 'credit card', balances: { available: 2600, current: 400 } },
  ];
}
function bankCharges(todayIso, addDays) {
  const pfc = (primary, detailed = '') => ({ primary, detailed: detailed || primary });
  return [
    { transaction_id: 'x1', account_id: 'c1', merchant_name: 'ShopRite', amount: 132.4, date: addDays(todayIso, -2), personal_finance_category: pfc('FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES') },
    { transaction_id: 'x2', account_id: 'c1', merchant_name: 'Home Depot', amount: 58.1, date: addDays(todayIso, -4), personal_finance_category: pfc('HOME_IMPROVEMENT') },
    { transaction_id: 'x3', account_id: 'a1', merchant_name: 'Lakewood Water', amount: 46.2, date: addDays(todayIso, -9), personal_finance_category: pfc('RENT_AND_UTILITIES') },
    { transaction_id: 'x4', account_id: 'a1', name: 'Payroll', amount: -2100, date: addDays(todayIso, -6), personal_finance_category: pfc('INCOME') },
  ];
}

const json = (obj, status = 200) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => obj, text: async () => JSON.stringify(obj) });

// Answers every outside request of a demo copy. Anything not listed is refused.
// Made-up store prices (owner, C5/8d), so "the cheapest", "the most
// popular" and "good quality" can be tried. Names end in "demo"; prices are
// not real; nothing is ordered (practice key, and no request leaves).
const DEMO_SHOP = [
  { retailer: 'walmart', title: 'Sunny Day Paper Towels 6 rolls, demo', price: 899, q: 'paper towels', reviews: 1200 },
  { retailer: 'target', title: 'Cloud Soft Paper Towels 6 rolls, demo', price: 949, q: 'paper towels', reviews: 300 },
  { retailer: 'amazon', title: 'Big Roll Paper Towels 12 rolls, demo', price: 2499, q: 'paper towels', reviews: 9000 },
  { retailer: 'walmart', title: 'Spark AA Batteries 8 pack, demo', price: 799, q: 'aa batteries', reviews: 4000 },
  { retailer: 'amazon', title: 'Thrifty AA Batteries 8 pack, demo', price: 599, q: 'aa batteries', reviews: 800 },
  { retailer: 'target', title: 'Long Life AA Batteries 8 pack, demo', price: 899, q: 'aa batteries', reviews: 6000 },
];
function demoZinc(u, init) {
  if (u.pathname === '/wallet/me') return json({ id: 'demo', balance: 0, spendable_balance: 0, pending_deposits: 0, order_fee_cents: 100, billed_by_invoice: false });
  if (u.pathname === '/search') {
    const q = (u.searchParams.get('q') || '').toLowerCase();
    const stores = u.searchParams.getAll('retailer');
    const rows = DEMO_SHOP.filter((r) => (q === r.q || q.includes(r.q)) && (!stores.length || stores.includes(r.retailer)))
      .map((r, i) => ({ url: `https://www.${r.retailer}.com/p/dialjet-demo/${i}`, retailer: r.retailer, title: r.title, price: r.price, available: true, num_reviews: r.reviews }));
    return json({ status: 'completed', results: rows });
  }
  if (u.pathname === '/orders' && init.method === 'POST') return json({ id: 'demo-order', status: 'pending' });
  return json({ error: { code: 'not_available_in_demo' } }, 400);
}
function fakeFetch(box, now, money) {
  return async (url, init = {}) => {
    let u;
    try { u = new URL(String(url)); } catch { return json({}, 400); }
    if (u.host === 'oauth2.googleapis.com') return json({ access_token: 'demo', expires_in: 3600 });
    if (u.host === 'gmail.googleapis.com') {
      const p = u.pathname.replace('/gmail/v1/users/me', '');
      if (p === '/messages') {
        const q = u.searchParams.get('q') || '';
        let list = box;
        const from = q.match(/from:\(([^)]+)\)/);
        if (from) list = box.filter((m) => JSON.stringify(m.payload.headers).toLowerCase().includes(from[1].toLowerCase()));
        if (/category:promotions|is:sent|in:sent|label:sent/i.test(q)) list = [];
        return json({ messages: list.map((m) => ({ id: m.id })) });
      }
      // Sending, replying and changing labels "work", but nothing leaves.
      if (init.method === 'POST') return json({ id: 'demo-sent' });
      const m = box.find((x) => p.startsWith(`/messages/${x.id}`));
      return m ? json(m) : json({}, 404);
    }
    if (u.host === 'api.zinc.com') return demoZinc(u, init);
    if (u.host === 'api.weather.gov') {
      if (u.pathname.startsWith('/points/')) return json({ properties: { forecast: 'https://api.weather.gov/gridpoints/OKX/1,1/forecast', relativeLocation: { properties: { city: 'Lakewood', state: 'NJ' } } } });
      if (u.pathname.endsWith('/forecast')) return json({ properties: { periods: WX } });
      return json({}, 404);
    }
    if (/^(sandbox|production)\.plaid\.com$/.test(u.host)) {
      const body = JSON.parse(init.body || '{}');
      switch (u.pathname) {
        case '/sandbox/public_token/create': return json({ public_token: 'public-demo' });
        case '/item/public_token/exchange': return json({ access_token: 'access-demo', item_id: 'item-demo' });
        case '/accounts/get': case '/accounts/balance/get': return json({ accounts: bankAccounts() });
        case '/transactions/sync': return json(body.cursor ? { added: [], modified: [], removed: [], next_cursor: 'c2', has_more: false } : { added: bankCharges(money.todayIso(now()), money.addDays), next_cursor: 'c1', has_more: false });
        default: return json({ error_code: 'NOT_AVAILABLE_IN_DEMO' }, 400);
      }
    }
    return json({ error: 'not available in the demo' }, 503);
  };
}

function demoEnv() {
  return {
    DIALDESK_BASE_URL: BASE,
    DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    DIALDESK_PIN_HASH: PIN_HASH(),
    GMAIL_CLIENT_ID: 'demo', GMAIL_CLIENT_SECRET: 'demo', GMAIL_REFRESH_TOKEN: 'demo',
    DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood',
    // The talk button uses the visitor's own browser, so speech costs nothing here.
    DIALDESK_SPEECH: 'on',
    PLAID_CLIENT_ID: 'demo', PLAID_SECRET: 'demo', PLAID_ENV: 'sandbox',
    DIALDESK_MASTER_KEY: crypto.randomBytes(32).toString('hex'),
    DIALDESK_NO_OSM: '1',
    DIALDESK_TIER2: 'off',
    DIALDESK_SHOP_SPEECH: 'on',
    // A practice key: made-up prices above, never a real order.
    ZINC_API_KEY: 'zn_test_demo',
  };
}

// One visitor's own sealed-off Dialjet.
async function newCopy(now) {
  const { createApp } = require('./app');
  const money = require('./connectors/plaid/money');
  const plaidLib = require('./connectors/plaid');
  const { sealedStore, localKeyring } = require('./connectors/vault');
  const env = demoEnv();
  const raw = createMemoryStore();
  const store = sealedStore(raw, localKeyring(env.DIALDESK_MASTER_KEY), { sealedKeys: ['secrets', 'banks', 'banktx', 'moneyset'] });
  const fetchImpl = fakeFetch(mailbox(now()), now, money);
  const app = createApp(env, { fetchImpl, store, now, log: () => {} });
  // A made-up bank, linked as the real one would be.
  try {
    const plaid = plaidLib.makePlaid({ clientId: 'demo', secret: 'demo', mode: 'sandbox', fetchImpl });
    const t = await plaid.sandboxToken();
    await plaidLib.addBank({ plaid, store, publicToken: t.publicToken, name: 'Sample Bank' });
  } catch { /* the money key then says the bank is not set up */ }
  // Made-up shuls and minyan times near the demo's home (key 6, and "Mincha
  // near home"), kept where a finished search would keep them, so nothing is
  // searched. The names say they are made up.
  // A made-up address book (emails only: it keeps no phone numbers).
  try { await store.set('book', [{ name: 'Mom', email: 'mom@example.com' }, { name: 'Rivka Cohen', email: 'rivka@example.com' }]); } catch { /* none */ }
  try { await store.set(`mnarea:${Number(env.DIALDESK_WEATHER_LAT).toFixed(3)},${Number(env.DIALDESK_WEATHER_LON).toFixed(3)}`, demoShuls(), 3 * 24 * 3600); } catch { /* key 6 then searches and finds none */ }
  return app;
}

// What the real line says about setting something up, or a service it could
// not reach, means nothing to a visitor: in the demo only, one plain line
// says what the real Dialjet does there (tester list 6).
const NOT_IN_DEMO = (does) => `In the real Dialjet, ${does}. The demo does not include it.`;
const DEMO_SAY = [
  [/Sending email needs the email script[^.]*\./, NOT_IN_DEMO('you say an email, hear it back, and it is sent from your own Gmail')],
  [/Sending letters by mail or fax needs .*?press 4, then 4\./, NOT_IN_DEMO('you say a letter and it is mailed or faxed for you')],
  [/Account alerts are not turned on yet\.[^.]*\.(?: Once they are on[^.]*\.)?/, NOT_IN_DEMO('your phone rings for the alerts you choose, like a big charge or a package')],
  [/Directions need Google Maps[^.]*\./, NOT_IN_DEMO('this gives you directions with live traffic')],
  [/Flights need a free Serp A P I key\.[^.]*\./, NOT_IN_DEMO('this finds flights and prices, and connects you to the airline')],
  [/Trips and outings need Google Maps[^.]*\./, NOT_IN_DEMO('this suggests trips and outings near you')],
  [/The shopping assistant is not set up yet\./, NOT_IN_DEMO('a shopping assistant helps you choose by talking')],
  [/Finding a phone number by name needs Google Maps[^.]*\./, NOT_IN_DEMO('you say a business name and it finds the number and connects you')],
  [/One moment, getting the markets\. I could not get the markets right now\. Try again in a few minutes\./, NOT_IN_DEMO('this reads the stock markets and dollar rates')],
  [/I could not get the markets right now\. Try again in a few minutes\./, NOT_IN_DEMO('this reads the stock markets and dollar rates')],
  [/Concierge and errand agents, like Shopasgo, are turned off in Dialjet\./, NOT_IN_DEMO('this can connect you to an errand agent, if the owner turns it on')],
  [/The login helper is not set up\.[^.]*\.[^.]*\./, NOT_IN_DEMO('this reads the amount due on your utility and phone accounts')],
  [/Ask anything needs the A I key\.[^.]*\./, NOT_IN_DEMO('the assistant answers any question, like a recipe or a news question')],
  [/Connecting calls is turned off on your website, in Settings\./, NOT_IN_DEMO('your call would connect now')],
  [/Ordering is not connected yet, so there is no Zinc balance\./, NOT_IN_DEMO('this says your Zinc balance, the money your store orders are paid from, like: Your Zinc balance is 42 dollars and 10 cents')],
];
function demoSay(t) {
  for (const [re, line] of DEMO_SAY) t = t.replace(re, line);
  // New visitors never knew the old name (tester 4e).
  t = t.replace(/Our new name is Dialjet\. Nothing else changed\.\s*/g, '');
  // Anything else that sends the visitor to a website they do not have.
  t = t.replace(/[^.]*\b(?:on your website|on the Connections page|your Dialjet website)\b[^.]*\./g, ' ' + NOT_IN_DEMO('this works once it is set up'));
  // The demo answers at once, so its "One moment" lines are dropped
  // (tester list 8): "One moment.", "One moment, I am looking that up."
  return t.replace(/(?:^|(?<=[.?!]\s))One moment(?:,[^.]*)?\.\s*/g, '').replace(/\s+/g, ' ').trim();
}

// Times every day, so the demo always has a next minyan: fixed clock times,
// and Mincha 15 minutes before shkia and Maariv 40 minutes after.
function demoShuls() {
  const src = 'the demo\'s made-up schedule';
  const at = (p, list) => list.map((t) => ({ p, t, days: 'all', src }));
  const rel = (p, z, min) => ({ p, rel: { z, min }, days: 'all', src });
  const shul = (n, name, street, miles, times) => ({ id: 'demo-shul-' + n, name, address: `${street}, Lakewood (made up)`, phone: `73255501${60 + n}`, website: '', lat: 40.0821 + n / 400, lng: -74.2097 + n / 400, kind: 'synagogue', note: '', src: 'the demo', miles, times });
  return {
    places: [
      shul(1, 'Demo Shul A', '1 Sample Street', 0.4, [...at('s', ['6:15', '7:00', '7:45', '8:30', '9:15']), ...at('m', ['13:30', '14:30']), rel('m', 'shkia', -15), ...at('a', ['20:00', '21:00', '22:00'])]),
      shul(2, 'Demo Shul B', '20 Example Avenue', 0.9, [...at('s', ['6:30', '8:00']), ...at('m', ['13:45', '15:30']), rel('m', 'shkia', -10), rel('a', 'shkia', 40), ...at('a', ['21:30', '23:00'])]),
      shul(3, 'Demo Kollel C', '300 Pretend Road', 1.6, [...at('s', ['7:30']), ...at('m', ['14:00']), ...at('a', ['20:30'])]),
    ],
    extra: [],
    pages: [],
    webErr: '',
    done: true,
  };
}

const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// What the browser needs from Dialjet's answer: the words, and what to collect next.
function readTwiml(xml) {
  const says = [...xml.matchAll(/<Say[^>]*>([\s\S]*?)<\/Say>/g)].map((m) => unesc(m[1].replace(/<[^>]+>/g, '')));
  const g = xml.match(/<Gather([^>]*)>/);
  const attr = (name) => (g ? (g[1].match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1] : undefined);
  // A Redirect after a Gather is only Twilio's backup if listening fails.
  const red = g ? null : xml.match(/<Redirect[^>]*>([^<]+)<\/Redirect>/);
  return {
    // The page shows the written name; its browser voice says it.
    say: says.join(' ').replace(/\s+/g, ' ').replace(/\bDial jet\b/g, 'Dialjet').trim(),
    next: g ? unesc(attr('action') || '') : '',
    numDigits: g ? Number(attr('numDigits')) || 0 : 0,
    finishOnKey: g ? attr('finishOnKey') || '' : '',
    timeout: g ? Number(attr('timeout')) || 5 : 0,
    speech: g ? /speech/.test(attr('input') || '') : false,
    redirect: red ? unesc(red[1]) : '',
    dial: /<Dial[\s>]/.test(xml),
    hangup: /<Hangup\s*\/>/.test(xml) || (!g && !red),
  };
}

function createDemo({ now = () => Date.now() } = {}) {
  const sessions = new Map(); // id -> { app, at, steps, sid }
  let started = []; // times demo calls started (last 10 minutes)
  const visitors = new Map(); // hashed visitor -> { since, steps, calls }, for 10 minutes
  let day = '', dayCount = 0;

  function prune() {
    const t = now();
    for (const [id, s] of sessions) if (t - s.at > IDLE_MS) sessions.delete(id);
    while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    started = started.filter((x) => t - x < 10 * 60 * 1000);
    for (const [k, v] of visitors) if (t - v.since > 10 * 60 * 1000) visitors.delete(k);
    while (visitors.size > MAX_VISITORS) visitors.delete(visitors.keys().next().value);
    const d = new Date(t).toISOString().slice(0, 10);
    if (d !== day) { day = d; dayCount = 0; }
  }
  const busy = (say) => ({ status: 200, body: { say, hangup: true, busy: true } });

  // One step of a demo call. params: { id, next, digits, speech }
  async function step(params = {}) {
    prune();
    const vk = String(params.visitor || '').slice(0, 64);
    let v = null;
    if (vk) {
      v = visitors.get(vk) || { since: now(), steps: 0, calls: 0 };
      visitors.set(vk, v);
      if (v.steps >= VISITOR_STEPS_PER_10_MIN) return busy('You have used the demo a lot just now. Please try again in a few minutes.');
      v.steps++;
    }
    if (dayCount >= MAX_STEPS_PER_DAY) return busy('The demo is very busy today. Please try again tomorrow.');
    dayCount++;
    let s = sessions.get(String(params.id || ''));
    let url = '';
    if (!s) {
      if (v && v.calls >= VISITOR_NEW_PER_10_MIN) return busy('You have started many demo calls just now. Please try again in a few minutes.');
      if (v) v.calls++;
      if (started.length >= MAX_NEW_PER_10_MIN) return busy('The demo is busy right now. Please try again in a few minutes.');
      started.push(now());
      const id = crypto.randomBytes(12).toString('hex');
      s = { app: await newCopy(now), at: now(), steps: 0, sid: 'CA' + crypto.randomBytes(16).toString('hex'), id };
      sessions.set(id, s);
      url = `${BASE}/voice`;
    } else {
      url = String(params.next || '');
      if (!url.startsWith(BASE + '/voice')) url = `${BASE}/voice`;
    }
    s.at = now();
    if (++s.steps > MAX_STEPS) { sessions.delete(s.id); return busy('This demo call has ended. To try again, press Start.'); }
    const call = { CallSid: s.sid, From: '+12015550123', To: '+17325550100' };
    // Like Twilio, the closing pound key is not part of what was typed.
    const digits = String(params.digits || '').replace(/[^0-9*#]/g, '').slice(0, 20).replace(/(.)#$/, '$1');
    const speech = String(params.speech || '').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 200).trim();
    // A keys-only screen (a PIN, a number) never hears speech on a real
    // phone: words there are not a wrong PIN, only a reminder (tester 4f).
    if (speech && s.last && !s.last.speech && !s.last.hangup) {
      return { status: 200, body: { ...s.last, say: 'Please type it on the keypad. ' + s.last.say } };
    }
    let input = {};
    if (speech) input = { SpeechResult: speech, Confidence: '0.9' };
    else if (digits) input = { Digits: digits };
    let r;
    let before = '';
    // Up to 15 pauses and redirects, then a Gather or the end of the call.
    let hop = 0;
    for (; hop < 15; hop++) {
      const u = new URL(url);
      const xml = await s.app.handle({ ...call, ...input, t: u.searchParams.get('t') || undefined, p: u.searchParams.get('p') || undefined });
      r = readTwiml(String(xml));
      if (process.env.DEMO_TRACE) console.log('hop', hop, r.redirect ? 'redirect' : 'gather', String(r.say).slice(0, 120));
      // "One moment" pauses and redirects carry on by themselves; each
      // thing said along the way is kept, once.
      const more = r.say && !before.includes(r.say) ? r.say + ' ' : '';
      if (r.redirect) { url = r.redirect; input = {}; before += more; continue; }
      if (r.next && r.timeout <= 2 && !r.dial && /One moment[^.]*\.\s*$/.test(r.say)) { url = r.next; input = {}; before += more; continue; }
      if (more) before += more;
      break;
    }
    // Still working after 15: say so, and let the next key carry on.
    if (hop >= 15 && r.redirect) {
      return { status: 200, body: { id: s.id, say: (before + 'Still working. Press pound to hear the answer.').replace(/\s+/g, ' ').trim(), next: r.redirect, numDigits: 1, finishOnKey: '', timeout: 30, speech: false, hangup: false } };
    }
    const say = demoSay(before.replace(/\s+/g, ' ').trim());
    if (r.dial) {
      sessions.delete(s.id);
      return { status: 200, body: { id: s.id, say: (say ? say + ' ' : '') + 'In the real Dialjet, your call would connect now. This demo does not place calls.', hangup: true } };
    }
    if (r.hangup) sessions.delete(s.id);
    s.last = { id: s.id, say, next: r.next, numDigits: r.numDigits, finishOnKey: r.finishOnKey, timeout: r.timeout, speech: r.speech, hangup: r.hangup };
    return { status: 200, body: s.last };
  }
  return { step, size: () => sessions.size };
}

module.exports = { createDemo, readTwiml, PIN, fakeFetch };
