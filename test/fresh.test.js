'use strict';
// The tester's December 21 list: a brand-new line must never hit the
// problems the first line had. A fresh install with nothing connected
// (the first call from the website's steps, then every main-menu key), the
// public pages kept in step with the phone's main menu, and the Worker's
// edge cache (public pages only, never /shop). All with fakes: no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Call, PIN } = require('./sim');
const { workerCode } = require('../src/worker-code');

// A line with only the basic Twilio settings: no email, AI, Maps or extras.
const BARE = { GMAIL_CLIENT_ID: '', GMAIL_CLIENT_SECRET: '', GMAIL_REFRESH_TOKEN: '', ANTHROPIC_API_KEY: '', DIALDESK_FAVORITE_SENDERS: '', DIALDESK_LIVE_AGENTS: '', DIALDESK_CONCIERGE: '', DIALDESK_SEC_CACHE_MS: '' };
const BAD = /slow to answer|went wrong|try again in a minute|error/i;

async function bare(fn) {
  const srv = await startServer(BARE);
  try { await fn(srv); } finally { await srv.close(); }
}
async function signIn(srv) {
  const c = new Call(srv); c.classic = false;
  await c.dial(); await c.press(PIN);
  return c;
}

test('fresh install: the first call from the website (PIN, 5, 1, ZIP) gives the weather', () => bare(async (srv) => {
  const c = await signIn(srv);
  let r = await c.press('5');
  assert.match(r.text, /^Today is /);
  r = await c.press('1');
  assert.match(r.text, /Enter a 5 digit ZIP code/);
  r = await c.press('08701');
  assert.match(r.text, /^(I saved ZIP code [0-9 ]+ as your home, so I will not ask again\. To change it, use Settings on your website\. )?Weather for Lakewood, New Jersey\. Today: /);
  assert.doesNotMatch(r.text, BAD);
}));

test('fresh install: every main-menu key answers, and what is not connected says where to connect it', () => bare(async (srv) => {
  // [keys, what the caller must hear]
  const want = [
    [['1'], /Email is not connected yet\. To add it, open your Dialjet website, sign in, and go to the Connections page/],
    [['2'], /^Getting around\. /],
    [['2', '1'], /Directions need Google Maps, on your website, on the Connections page/],
    // Connecting calls is on in a fresh install (tester list 6, item 1).
    [['2', '2'], /Places nearby need Google Maps, on your website, on the Connections page/],
    [['2', '3'], /^Call a car or taxi\. For taxis and car services near you/],
    // Flights off: key 4 is not said, so it is not an option (tester T1).
    [['2', '4'], /^That key is not an option\. Getting around\./],
    [['3'], /^Shopping\. /],
    [['4'], /^Calls and contacts\. /],
    [['4', '1'], /Finding a phone number by name needs Google Maps, on your website, on the Connections page/],
    [['4', '2'], /Finding a phone number by name needs Google Maps, on your website, on the Connections page/],
    [['5'], /^Today is /],
    [['6'], /^Minyan and zmanim\. /],
    [['7'], /^Money\. /],
    [['7', '1'], /^No bank is linked yet\. To link one, open your Dialjet website, Money, Banks and budget, and click Link a bank\. Money\./],
    [['8'], /^That key is not an option\./],
    [['0'], /^Help\. Email, 1\. /],
  ];
  for (const [keys, re] of want) {
    const c = await signIn(srv);
    let r;
    for (const k of keys) r = await c.press(k);
    assert.match(r.text, re, keys.join(' '));
    assert.doesNotMatch(r.text, BAD, keys.join(' '));
  }
  // The assistant with no AI key says where to add it.
  const c = await signIn(srv);
  c.classic = false;
  const r = await c.sayWords('what is the capital of France');
  assert.match(r.text, /Ask anything needs the A I key\. Add it on your website, on the Connections page/);
  assert.doesNotMatch(r.text, BAD);
  // 9 is not an option any more (owner, R1).
  const h = await (await signIn(srv)).press('9');
  assert.match(h.text, /^That key is not an option\./);
}));

// ---------- the public pages match the phone's main menu ----------

async function phoneMenu() {
  const srv = await startServer(BARE);
  try {
    const r = await (await signIn(srv)).press('0');
    // "Email, 1. Getting around, 2. ... Hang up, 9."
    const pairs = [...r.text.matchAll(/([A-Z][a-z]+(?: [a-z]+)*), (\d)\./g)].map((m) => [m[2], m[1]]);
    return new Map(pairs);
  } finally { await srv.close(); }
}
// The keypad picture uses one short word for each key.
const SHORT = { 'Getting around': 'Travel', Shopping: 'Shop', 'Calls and contacts': 'Calls', 'Minyan and zmanim': 'Minyan', 'Ask the assistant': 'Assistant' };

test('the homepage keypad, its picture text, /landline and llms.txt match the phone main menu (MAIN_PROMPT)', async () => {
  const menu = await phoneMenu();
  assert.deepEqual([...menu.keys()], ['1', '2', '3', '4', '5', '6', '7']);
  const g = fs.readFileSync(path.join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  const pad = JSON.parse(g.match(/const pad=(\[\[.*?\]\]);/)[1].replace(/'/g, '"'));
  const padMap = new Map(pad);
  for (const [k, label] of menu) assert.equal(padMap.get(k), SHORT[label] || label, `keypad key ${k}`);
  assert.equal(padMap.get('0'), 'Help');
  assert.equal(padMap.get('*'), 'Back');
  const aria = g.match(/<p class="vh" id="padsum">([^<]+)<\/p>/)[1];
  for (const [k, label] of menu) assert.match(aria, new RegExp(`\\b${k} ${(SHORT[label] || label).toLowerCase().replace('travel', '(travel|getting around)').replace('shop', 'shop(ping)?').replace('assistant', '(the )?assistant')}`), `picture text key ${k}`);
  const land = require('../src/shop/pages').PAGES.landline.body;
  for (const [k, label] of menu) {
    const li = (land.match(new RegExp(`<li><b>${k}</b> ([^<]*)`)) || [])[1] || '';
    const word = label === 'Ask the assistant' ? 'The assistant' : label;
    assert.ok(li.startsWith(word), `/landline key ${k}: "${li.slice(0, 40)}" should start with "${word}"`);
  }
  assert.match(land, /<li><b>0<\/b> Help/);
  assert.match(land, /<li><b>\*<\/b> Back/);
  const { LLMS } = require('../src/shop/seo');
  for (const [k, label] of menu) {
    if (k === '9') { assert.match(LLMS, /^- 9 Hang up/m); continue; }
    assert.match(LLMS, new RegExp(`^- ${k} ${label}[ :,]`, 'm'), `llms.txt key ${k}`);
  }
  // Key 5 (Today) does not read the news, so no public text may say it does.
  const pub = [g, LLMS, land, ...Object.values(require('../src/shop/pages').PAGES).map((p) => p.body)].join('\n').replace(/does not read the news|No news headlines/gi, '');
  assert.doesNotMatch(pub, /\bthe news\b|\bnews headlines\b/i, 'the website promises the news, but the phone does not read it');
});

test('public text no longer says email is read-only; the bank stays read-only; the prompt has Plaid, the trusted number and the error log', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  const pages = require('../src/shop/pages').PAGES;
  const all = g + Object.values(pages).map((p) => p.body).join('\n') + require('../src/shop/seo').LLMS;
  assert.doesNotMatch(all, /read-only (?:access|email|Gmail)|Read-only email|connects read-only Gmail/i);
  assert.match(pages.gmail.body, /sends an email \(a reply, a forward or a new one\) only after you hear it read back and confirm it on the phone\. It never deletes your emails\./);
  assert.match(g, /Bank balances \(read-only\)<\/td><td>Plaid<\/td>/);
  assert.match(g, /PLAID_ENV=production and DIALDESK_PLAID_LIVE_OK=yes/);
  const prompt = g.match(/<pre id="ptext">([\s\S]*?)<\/pre>/)[1];
  assert.match(prompt, /read-only bank balances through Plaid/);
  assert.match(prompt, /save it as a trusted number/);
  assert.match(prompt, /Monitor > Logs > Errors/);
  assert.match(prompt, /record its version/);
  assert.match(prompt, /1\. Get the Dialjet code from its GitHub repository, https:\/\/github\.com\/yosef8970\/dialdesk, and run its tests\./);
  assert.match(prompt, /The optional login helper is meant for utilities, phone and store accounts/);
  assert.doesNotMatch(prompt, /never signs in to a bank/);
  assert.match(prompt, /Dialjet never moves money\. For banks, use Plaid \(read-only\)\. To pay someone, it connects your call to Gelt or your bank's own phone line, where you finish it yourself\. To hear balances, you link your bank yourself on Plaid's own page \(read-only\)\./);
  // Maps: both places say Claude sets it up.
  assert.match(g, /Google Cloud \(a Maps key; Claude sets it up with you\)/);
  assert.match(g, /Claude sets up Google Maps for you\./);
  // The two new questions, in the page and in its JSON-LD.
  for (const q of ['I typed the wrong PIN too many times', 'How do I pause it?']) {
    assert.ok(g.includes(`<summary>${q}</summary>`), q);
    const ld = JSON.parse(g.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"FAQPage".*?)<\/script>/)[1]);
    assert.ok(ld.mainEntity.some((e) => e.name === q), q + ' in JSON-LD');
  }
  // The lock numbers come from the code.
  const sec = fs.readFileSync(path.join(__dirname, '..', 'src', 'security.js'), 'utf8');
  assert.match(sec, /LOCK_STEPS_MIN = \[1, 5, 15, 60\]/);
  assert.match(sec, /GLOBAL_FAILS = 10;/);
  assert.match(g, /locks that phone number for 1 minute, then 5, 15 and 60 minutes/);
  // /how-it-works has Article JSON-LD.
  const how = require('../src/shop/pages').render('how');
  assert.equal(JSON.parse(how.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])['@type'], 'Article');
});

test('small phones: the top bar becomes a menu button; failed copy opens the prompt box and selects it', () => {
  const g = fs.readFileSync(path.join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  assert.match(require('../src/shop/theme').CSS, /@media \(max-width:899px\)\{\.links,\.bar \.btn\{display:none\}\.drawer\{display:block\}\}/);
  assert.match(g, /<details class="drawer" id="drawer"><summary aria-label="Menu">/);
  assert.match(g, /<details id="pdet" class="x"><summary>See the prompt Claude gets<\/summary>/);
  assert.match(g, /if\(!ok\)\{const d=document\.getElementById\('pdet'\),pt=document\.getElementById\('ptext'\);d\.open=true;/);
});

// ---------- the Worker's edge cache ----------

async function loadWorker() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dd-worker-')), 'w.mjs');
  fs.writeFileSync(file, workerCode('https://example.twil.io'));
  return (await import('file://' + file)).default;
}
function fakeEdge() {
  const saved = new Map();
  const hits = [];
  globalThis.caches = { default: {
    match: async (req) => { const r = saved.get(req.url); return r ? r.clone() : undefined; },
    put: async (req, res) => { saved.set(req.url, res.clone()); },
  } };
  globalThis.fetch = async (u, init = {}) => {
    hits.push({ u: String(u), cookie: init.headers && (init.headers.get ? init.headers.get('cookie') : init.headers.cookie) });
    return new Response('<p>page from https://example.twil.io</p>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  return { saved, hits, ctx, settle: () => Promise.all(waits.splice(0)) };
}

test('Worker: public pages are cached at the edge (5 minutes fresh, then stale while it reloads); /shop and forms never', async () => {
  const realFetch = globalThis.fetch;
  try {
    const w = await loadWorker();
    const e = fakeEdge();
    let r = await w.fetch(new Request('https://godialjet.com/', { headers: { cookie: 'dd=signed-in' } }), {}, e.ctx);
    await e.settle();
    assert.equal(r.headers.get('x-edge-cache'), 'miss');
    assert.equal(r.headers.get('cache-control'), 'public, max-age=300, stale-while-revalidate=86400');
    assert.equal(await r.text(), '<p>page from https://godialjet.com</p>');
    assert.equal(e.hits.length, 1);
    assert.equal(e.hits[0].u, 'https://example.twil.io/shop?p=guide');
    assert.ok(!e.hits[0].cookie, 'no cookie goes to the private site from a cached page');
    r = await w.fetch(new Request('https://godialjet.com/'), {}, e.ctx);
    assert.equal(r.headers.get('x-edge-cache'), 'hit');
    assert.equal(e.hits.length, 1, 'served from the edge');
    for (const p of ['/how-it-works', '/gmail-on-a-kosher-phone', '/landline', '/guide', '/llms.txt', '/sitemap.xml']) {
      await w.fetch(new Request('https://godialjet.com' + p), {}, e.ctx); await e.settle();
      r = await w.fetch(new Request('https://godialjet.com' + p), {}, e.ctx);
      assert.equal(r.headers.get('x-edge-cache'), 'hit', p);
    }
    // Old copy: served at once, and a new one loads in the background.
    const real = Date.now;
    try {
      Date.now = () => real() + 301 * 1000;
      const before = e.hits.length;
      r = await w.fetch(new Request('https://godialjet.com/'), {}, e.ctx);
      assert.equal(r.headers.get('x-edge-cache'), 'stale');
      await e.settle();
      assert.equal(e.hits.length, before + 1);
    } finally { Date.now = real; }
    // Never cached: /shop, a query, a form.
    const n = e.saved.size;
    for (const req of [new Request('https://godialjet.com/shop'), new Request('https://godialjet.com/shop?p=home'), new Request('https://godialjet.com/?x=1'), new Request('https://godialjet.com/', { method: 'POST', body: 'a=login' })]) {
      r = await w.fetch(req, {}, e.ctx); await e.settle();
      assert.equal(r.headers.get('x-edge-cache'), null, req.method + ' ' + req.url);
    }
    assert.equal(e.saved.size, n);
    assert.ok(![...e.saved.keys()].some((k) => /\/shop/.test(k)));
  } finally { globalThis.fetch = realFetch; delete globalThis.caches; }
});

// ---------- speed and words on the phone ----------

test('after the PIN, storage calls run together: the main menu comes in under 3 rounds of storage', async () => {
  // Counts rounds, not milliseconds, so a busy machine cannot fail it: a
  // new round starts when a storage call begins while none is waiting.
  const { createMemoryStore } = require('../src/shop/store');
  const base = createMemoryStore();
  let on = false; let n = 0; let busy = 0; let rounds = 0;
  const slow = (k) => async (...a) => {
    if (on) { n++; if (busy === 0) rounds++; }
    busy++;
    try { await new Promise((r) => setTimeout(r, 20)); return await base[k](...a); } finally { busy--; }
  };
  const store = new Proxy(base, { get: (t, k) => (['get', 'set'].includes(k) ? slow(k) : t[k]) });
  const srv = await startServer({ DIALDESK_CONNECT: 'on' }, { store });
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial();
    on = true;
    const r = await c.press(PIN);
    assert.match(r.text, /How may I help\?/);
    assert.ok(n >= 6, 'the same work is still done');
    assert.ok(rounds < 3, `after the PIN took ${rounds} rounds of storage for ${n} calls (one after another would be ${n})`);
  } finally { await srv.close(); }
});

test('"will it rain motzei Shabbos" is the weather on Saturday night, not Shabbos times', () => {
  const { rules } = require('../src/intent');
  assert.deepEqual(rules('will it rain motzei Shabbos'), { do: 'weather', day: 'motzei shabbos' });
  assert.deepEqual(rules('what is the weather motzai shabbat'), { do: 'weather', day: 'motzei shabbos' });
  assert.equal(rules('when is motzei shabbos').do, 'zmanim');
  assert.equal(rules('when does shabbos end').do, 'zmanim');
});

// Tester list 6, items 1 and 10: an install made before DIALDESK_CONNECT was
// needed (no such setting in Twilio), updated to this version, must connect
// calls: a taxi from the list, and speed dial. Only the owner's
// DIALDESK_CONNECT=off, or the website's Settings switch, turns it off.
test('old install, updated: with no DIALDESK_CONNECT, calls connect; off still turns it off', async () => {
  const { applySettings } = require('../src/settings');
  assert.equal(applySettings({}, { connect: true }).DIALDESK_CONNECT, 'on', 'website switch on, no Twilio setting');
  assert.equal(applySettings({ DIALDESK_CONNECT: 'off' }, { connect: true }).DIALDESK_CONNECT, 'off', 'the owner kill switch wins');
  assert.equal(applySettings({}, { connect: false }).DIALDESK_CONNECT, 'off', 'the website switch turns it off');
  // The setup's first extra is Google Maps (a fake one here); nothing sets DIALDESK_CONNECT.
  // Both the settings the setup prompt makes now (DIALDESK_CONNECT=on) and an
  // older install's (no such setting).
  for (const connect of [undefined, 'on']) {
  const old = { ...BARE, GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood' };
  delete old.DIALDESK_CONNECT;
  if (connect) old.DIALDESK_CONNECT = connect;
  const srv = await startServer(old);
  try {
    // A taxi: 2, 3, 1, then the first one on the list is connected.
    let c = await signIn(srv);
    await c.press('2'); await c.press('3');
    let r = await c.press('1');
    assert.doesNotMatch(r.text, /turned off/);
    for (let i = 0; i < 3 && !/<Dial[\s>]/.test(r.xml); i++) r = await c.press('1');
    assert.match(r.xml, /<Dial[\s>]/, 'a taxi is connected');
  } finally { await srv.close(); }
  }
});
