'use strict';
// The shopping-list website, against an in-memory store and a fake Zinc.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');

const PIN = '48291573';
function setup() {
  const store = createMemoryStore();
  const orders = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname === '/search') {
      const q = u.searchParams.get('q');
      return { ok: true, status: 200, json: async () => ({ results: [{ retailer: 'walmart', price: 500, title: q, url: 'https://walmart.com/' + encodeURIComponent(q), available: true }, { retailer: 'target', price: 450, title: q + ' <script>', url: 'https://target.com/x', available: true }] }) };
    }
    if (u.pathname === '/orders') { const b = JSON.parse(init.body); assert.ok(b.idempotency_key.length <= 36); assert.ok(b.products.every((p) => p.condition_in.every((c) => c === 'New'))); orders.push(b); return { ok: true, status: 200, json: async () => ({ id: 'o' + orders.length }) }; }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(PIN), ZINC_API_KEY: 'zn_test_x' };
  const web = createWebApp(env, { store, fetchImpl, client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => {
    const out = await web.handle({ params, cookie });
    if (out.setCookie) cookie = out.setCookie;
    if (out.clearCookie) cookie = '';
    const k = (out.body.match(/name="k" value="([^"]+)"/) || [])[1];
    return { ...out, k };
  };
  return { web, store, orders, post };
}

test('website: PIN sign-in, wrong PINs lock it, nothing shown before sign-in', async () => {
  const { post } = setup();
  let r = await post({});
  assert.match(r.body, /Your landline, made smart/, 'visitors see the public guide');
  assert.match(r.body, /href="https:\/\/dd\.example\/shop\?p=signin"[^>]*>Owner sign in/);
  r = await post({ p: 'signin' });
  assert.match(r.body, /Your Dialjet PIN/);
  assert.doesNotMatch(r.body, /Delivery address/);
  for (let i = 0; i < 5; i++) r = await post({ a: 'login', pin: '11111111' });
  r = await post({ a: 'login', pin: PIN });
  assert.match(r.body, /Too many tries/);
});

test('website: add, change, skip, remove items; check price; place order', async () => {
  const { post, store, orders } = setup();
  let r = await post({ a: 'login', pin: PIN });
  assert.match(r.body, /Signed in\./);
  r = await post({ a: 'add', k: r.k, name: 'paper towels', qty: '2' });
  assert.match(r.body, /Added paper towels\./);
  r = await post({ a: 'add', k: r.k, name: 'sexy lingerie', qty: '1' });
  assert.match(r.body, /not allowed/);
  r = await post({ a: 'add', k: r.k, name: 'milk', qty: '1' });
  const list = await store.get('list');
  r = await post({ a: 'item', k: r.k, id: list.items[1].id, qty: '3', store: 'walmart' });
  assert.match(r.body, /Saved\./);
  r = await post({ a: 'add', k: r.k, name: 'eggs', qty: '1' });
  r = await post({ a: 'item', k: r.k, id: (await store.get('list')).items[2].id, remove: '1' });
  assert.equal((await store.get('list')).items.length, 2);
  r = await post({ a: 'price', k: r.k });
  assert.match(r.body, /Best total: \$/);
  assert.equal(r.body.split('<script>').length - 1, 1, 'titles are escaped: only the page\'s own script');
  assert.ok(r.body.includes('<script>' + require('../src/shop/web').PAGE_JS + '</script>'));
  const total = r.body.match(/name="total" value="(\d+)"/)[1];
  r = await post({ a: 'order', k: r.k, total });
  assert.match(r.body, /Order sent:/);
  assert.ok(orders.length >= 1);
});

test('website: asks "Did you mean" for a misspelled item; sizes follow the brand; kosher brands box', async () => {
  const { post, store } = setup();
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'add', k: r.k, name: 'papr towls', qty: '1' });
  assert.match(r.body, /Did you mean &quot;paper towels&quot;\?/);
  assert.match(r.body, /Yes, paper towels/);
  assert.match(r.body, /No, keep "papr towls"/);
  assert.equal(await store.get('list'), null, 'nothing added before the person chooses');
  r = await post({ a: 'add', k: r.k, name: 'paper towels', keep: '1', qty: '1' });
  assert.match(r.body, /Added paper towels\./);
  assert.equal(await store.get('spell-ask'), null);
  r = await post({ a: 'add', k: r.k, name: 'papr towls', keep: '1', qty: '1' });
  assert.match(r.body, /Added papr towls\./);
  // Brand list carries each brand's sizes, for the size menu.
  r = await post({ a: 'add', k: r.k, name: 'paper towels 12 rolls', qty: '1', find: '1' });
  assert.match(r.body, /most popular first/);
  assert.match(r.body, /data-by="/);
  assert.match(r.body, /data-all="/);
  // Kosher brands: always on; the owner can add their own.
  assert.match(r.body, /Food is always <b>kosher only<\/b>/);
  r = await post({ a: 'kosher', k: r.k, mine: 'Brand One\nBrand Two' });
  assert.match(r.body, /Saved 2 brands of your own\./);
  assert.deepEqual((await store.get('list')).kosherBrands, ['Brand One', 'Brand Two']);
  assert.equal(r.body.split('<script>').length - 1, 1);
});

test('website: forms without the right token do nothing', async () => {
  const { post, store } = setup();
  await post({ a: 'login', pin: PIN });
  const r = await post({ a: 'add', k: 'wrong', name: 'milk' });
  assert.match(r.body, /sign in again/);
  assert.equal(await store.get('list'), null);
});

test('website: brand and size menus from what stores sell; add another store', async () => {
  const { post, store } = setup();
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'add', k: r.k, name: 'paper towels 12 rolls', qty: '2', find: '1' });
  assert.match(r.body, /Pick a brand and size for paper towels 12 rolls/);
  assert.match(r.body, /<option>12 rolls<\/option>/);
  assert.match(r.body, /Any brand/);
  r = await post({ a: 'add', k: r.k, name: 'paper towels', brand: '', brand2: 'Bounty', details: '12 rolls', qty: '2' });
  assert.match(r.body, /Added Bounty paper towels, 12 rolls\./);
  assert.equal(await store.get('sugg-last'), null);
  r = await post({ a: 'stores', k: r.k, s_walmart: 'on', newstore: 'https://www.Bombas.com/socks' });
  assert.match(r.body, /Stores saved\./);
  assert.deepEqual((await store.get('list')).stores, ['walmart', 'bombas.com']);
  assert.match(r.body, /Bombas <span class="muted">\(bombas.com\)/);
  assert.match(r.body, /Costco/);
  r = await post({ a: 'stores', k: r.k, s_walmart: 'on', newstore: 'not a store' });
  assert.match(r.body, /I could not find the website for not a store\. Type its web address instead/);
  // A store's name is enough (tester list 8): a well-known one, and one
  // Dialjet already searches.
  r = await post({ a: 'stores', k: r.k, s_walmart: 'on', 's_bombas.com': 'on', newstore: 'Zappos' });
  assert.match(r.body, /Found Zappos: zappos\.com\. Stores saved\./);
  assert.deepEqual((await store.get('list')).stores, ['walmart', 'bombas.com', 'zappos.com']);
  r = await post({ a: 'stores', k: r.k, s_walmart: 'on', newstore: 'Home Depot' });
  assert.match(r.body, /Home Depot is one of the stores Dialjet searches; it is checked now\./);
  assert.ok((await store.get('list')).stores.includes('homedepot'));
  r = await post({ a: 'stores', k: r.k, s_walmart: 'on', s_costco: 'on' });
  assert.deepEqual((await store.get('list')).stores, ['walmart', 'costco'], 'unchecking an added store removes it');
});

test('website: email folders and people to pay, kept apart from other settings', async () => {
  const { post, store } = setup();
  const { applySettings } = require('../src/settings');
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'folders', k: r.k, p: 'email', f_banking: 'on', f_codes: 'on', f_bills: 'on', cn0: 'Kids school', cw0: 'school, PTA, teacher@school.org' });
  assert.match(r.body, /Folders saved/);
  assert.match(r.body, /1 Bills · 2 Banking · 3 Kids school/);
  r = await post({ a: 'folders', k: r.k, cn0: 'Half', cw0: '' , f_all: 'on' });
  assert.match(r.body, /needs a name and some words/);
  const ten = Object.fromEntries(require('../src/settings').FOLDER_PRESETS.slice(0, 10).map((x) => ['f_' + x.id, 'on']));
  r = await post({ a: 'folders', k: r.k, ...ten });
  assert.match(r.body, /at most 9 folders/);
  r = await post({ a: 'payees', k: r.k, pn0: 'Mom', pt0: '(212) 555-0199', pv0: 'gelt', pn1: 'Sam', pt1: 'Sam.Lee@gmail.com', pv1: 'bank', payLimit: '200' });
  assert.match(r.body, /Saved\. On your next call press/);
  r = await post({ a: 'payees', k: r.k, pn0: 'Bad', pt0: '123' });
  assert.match(r.body, /Check Bad/);
  r = await post({ a: 'settings', k: r.k, voice: 'Polly.Matthew-Neural', rate: '1' });
  const env = applySettings({ DIALDESK_CONNECT: 'on' }, await store.get('settings'));
  assert.equal(env.DIALDESK_PAY_LIMIT, '200');
  assert.deepEqual(JSON.parse(env.DIALDESK_PAYEES), [{ name: 'Mom', to: '2125550199', via: 'gelt' }, { name: 'Sam', to: 'sam.lee@gmail.com', via: 'bank' }]);
  const fl = JSON.parse(env.DIALDESK_MAIL_FOLDERS);
  assert.deepEqual(fl.map((x) => x.name), ['Bills', 'Banking', 'Kids school']);
  assert.equal(fl[2].q, 'in:inbox {school PTA from:teacher@school.org}');
  assert.equal(env.DIALDESK_VOICE, 'Polly.Matthew-Neural', 'settings page saved too');
  r = await post({ k: r.k, p: 'money' });
  assert.match(r.body, /never asks for or keeps a bank password/);
});

test('website: Zelle list shows steps and a bank link; "I sent it" removes one', async () => {
  const { post, store } = setup();
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'payees', k: r.k, pn0: 'Mom', pt0: '2125550199', payLimit: '200' });
  assert.equal((await store.get('settings')).payees[0].via, 'zelle', 'Zelle list is the default');
  await store.set('zelle-todo', [{ id: 'abc123', name: 'Mom', to: '2125550199', amount: 40, at: Date.now() }]);
  r = await post({ k: r.k, p: 'money' });
  assert.match(r.body, /\$40 to Mom<\/b> — Zelle \(212\) 555-0199/);
  // No bank chosen: no guessed bank, no link (December 22).
  assert.doesNotMatch(r.body, /capitalone|Capital One's own website/);
  assert.match(r.body, /send it at your bank's own website/);
  assert.match(r.body, /Choose your bank first, under My bank above/);
  assert.match(r.body, /Open your bank's own website yourself, in a new tab\./);
  r = await post({ a: 'settings', part: 'bank', k: r.k, p: 'money', bank: 'Capital One' });
  r = await post({ k: r.k, p: 'money' });
  assert.match(r.body, /href="https:\/\/www\.capitalone\.com\/"/);
  assert.match(r.body, /send it at Capital One's own website/);
  assert.match(r.body, /Sign in yourself/);
  r = await post({ a: 'zdone', k: r.k, p: 'money', zid: 'abc123' });
  assert.match(r.body, /Taken off your Zelle list/);
  assert.deepEqual(await store.get('zelle-todo'), []);
  assert.match(r.body, /Your Zelle list is empty/);
});

test('website: More services page saves car services, kept apart from other settings', async () => {
  const { post, store } = setup();
  const { applySettings } = require('../src/settings');
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'cars', k: r.k, p: 'services', cn0: 'Town Car', cp0: '(732) 555-0199', cn1: 'Bad', cp1: '12' });
  assert.match(r.body, /Check Bad/);
  r = await post({ a: 'cars', k: r.k, p: 'services', cn0: 'Town Car', cp0: '(732) 555-0199' });
  assert.match(r.body, /Saved\. On your next call press 2, then 3\./);
  r = await post({ a: 'settings', k: r.k, voice: 'Polly.Matthew-Neural', rate: '1' });
  const env = applySettings({}, await store.get('settings'));
  assert.deepEqual(JSON.parse(env.DIALDESK_CARS), [{ name: 'Town Car', number: '7325550199' }]);
  r = await post({ k: r.k, p: 'services' });
  assert.match(r.body, /taxis and car services near you.*Jewish car services come first/i);
});

test('website: car services near a ZIP code, with websites, added with one click', async () => {
  const { post, store } = setup();
  const { lookupZip } = require('../src/zips');
  const z = lookupZip('08701');
  await store.set(`taxis2:${Number(z.lat).toFixed(3)},${Number(z.lon).toFixed(3)}`, [
    { name: 'Lakeview Taxi', number: '7325550101', rating: 4.8, ratings: 320, website: 'https://lakeview.example' },
    { name: 'Quick Cab', number: '7325550102', rating: 4.5, ratings: 40, website: 'https://quick.example' },
  ]);
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'taxizip', k: r.k, p: 'services', zip: '08701' });
  assert.match(r.body, /Found 2 car services near 08701/);
  assert.match(r.body, /href="https:\/\/lakeview\.example"/);
  r = await post({ a: 'taxiadd', k: r.k, p: 'services', zip: '08701', t1: 'on' });
  assert.match(r.body, /Added\. You have 1 car service on the phone/);
  assert.deepEqual((await store.get('settings')).cars, [{ name: 'Quick Cab', number: '7325550102', website: 'https://quick.example' }]);
  assert.match(r.body, /Quick Cab<\/b><\/label>.*✓ added/);
});

test('website: mailing addresses for USPS letters are checked and saved', async () => {
  const { post, store } = setup();
  const { applySettings } = require('../src/settings');
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'mailto', k: r.k, p: 'services', mn0: 'County Clerk', ma0: '33 Washington St', mc0: 'Toms River', ms0: 'New Jersey', mz0: '08753' });
  assert.match(r.body, /Check County Clerk/);
  r = await post({ a: 'mailto', k: r.k, p: 'services', mn0: 'County Clerk', ma0: '33 Washington St', mc0: 'Toms River', ms0: 'nj', mz0: '08753' });
  assert.match(r.body, /Saved\. On your next call press 1, then 6\./);
  const env = applySettings({}, await store.get('settings'));
  assert.equal(JSON.parse(env.DIALDESK_MAIL_TO)[0].state, 'NJ');
  r = await post({ k: r.k, p: 'connect' });
  assert.match(r.body, /Mail letters by USPS/);
  assert.match(r.body, /postgrid\.com\/sign-up/);
});

test('website: Connections page gives the Cloudflare Worker code for an own web address', async () => {
  const { post } = setup();
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ k: r.k, p: 'connect' });
  assert.match(r.body, /Your own web address/);
  // The copied code keeps the real Twilio address even after the Worker on
  // the owner's own domain swaps that address for its own in the page.
  const viaWorker = r.body.split('https://dd.example').join('https://godialjet.com');
  const box = [...viaWorker.matchAll(/<textarea readonly rows="6" class="code"[^>]*>([\s\S]*?)<\/textarea>/g)].map((m) => m[1]).find((x) => x.includes('const SITE'))
    .replace(/&#46;/g, '.').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.match(box, /const SITE = 'https:\/\/dd\.example';/);
  assert.doesNotMatch(box, /mydialdesk\.com/);
});

test('website: fax numbers are saved, and the Connections page explains fax setup', async () => {
  const { post, store } = setup();
  const { applySettings } = require('../src/settings');
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'faxto', k: r.k, p: 'services', fn0: 'Doctor', fp0: '12' });
  assert.match(r.body, /Check Doctor: it needs a name and a 10-digit fax number/);
  r = await post({ a: 'faxto', k: r.k, p: 'services', fn0: 'Doctor', fp0: '(732) 555-0123' });
  assert.match(r.body, /Saved\. On your next call press/);
  assert.deepEqual(JSON.parse(applySettings({}, await store.get('settings')).DIALDESK_FAX_TO), [{ name: 'Doctor', number: '7325550123' }]);
  r = await post({ k: r.k, p: 'connect' });
  assert.match(r.body, /5\. Fax/);
  assert.match(r.body, /Connect fax/);
  r = await post({ a: 'faxkey', k: r.k, p: 'connect', faxkey: 'nope' });
  assert.match(r.body, /does not look like a Telnyx key/);
});

test('website: the guide is a public page on the owner\'s own site', async () => {
  const { post } = setup();
  let r = await post({ p: 'guide' });
  assert.match(r.body, /<title>Dialjet: email, maps and weather from any phone<\/title>/);
  assert.ok("Dialjet: email, maps and weather from any phone".length <= 60, "title fits in Google");
  assert.match(r.body, /og:title" content="Dialjet: email, maps and weather from any phone"/);
  assert.match(r.body, /Ask anything/);
  assert.doesNotMatch(r.body, /noindex/);
  assert.doesNotMatch(r.body, /dd\.example/, 'no link into the private site');
  r = await post({ p: 'list' });
  assert.match(r.body, /Your Dialjet PIN/, 'the private site still needs the PIN');
  r = await post({ a: 'login', pin: PIN });
  assert.match(r.body, /\?p=guide"[^>]*>(?:<svg[^>]*><use[^>]*\/><\/svg><span class="rl">)?[^<]*Guide</);
});

test('website: the plain address shows the guide even when the owner is signed in', async () => {
  const { post } = setup();
  let r = await post({ a: 'login', pin: PIN });
  assert.match(r.body, /Signed in/);
  r = await post({});
  assert.match(r.body, /Your landline, made smart/, 'plain address = public guide');
  r = await post({ p: 'signin' });
  assert.doesNotMatch(r.body, /Your Dialjet PIN/, 'owner link opens the private page without asking again');
});

test('website: contacts added by phone are listed on More services and can be removed', async () => {
  const { post, store } = setup();
  await store.set('book', [{ name: 'Aunt Rivky', line1: '12 Main St', city: 'Lakewood', state: 'NJ', zip: '08701', email: 'r@example.com' }, { name: '<b>x</b>', phone: '7325550188' }]);
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ p: 'book' });
  assert.match(r.body, /Added by phone \(address book: press 4, then 4\)/);
  assert.match(r.body, /Aunt Rivky<\/b><\/label> <span class="muted">12 Main St, Lakewood, NJ 08701 · r@example\.com/);
  assert.doesNotMatch(r.body, /<b><b>x<\/b>/, 'names are escaped');
  r = await post({ a: 'bookdel', k: r.k, bd1: 'on' });
  assert.match(r.body, /Removed\./);
  assert.deepEqual((await store.get('book')).map((x) => x.name), ['Aunt Rivky']);
});

test('robots.txt, sitemap.xml and llms.txt for search engines; the worker passes them on', async () => {
  const { createWebApp } = require('../src/app');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: require('../src/shop/store').createMemoryStore() });
  const r = await web.handle({ params: { p: 'robots' }, cookie: '' });
  assert.match(r.body, /^User-agent: \*\nAllow: \/\nDisallow: \/shop\n\nSitemap: https:\/\/godialjet\.com\/sitemap\.xml/);
  assert.match((await web.handle({ params: { p: 'sitemap' }, cookie: '' })).body, /<loc>https:\/\/godialjet\.com\/llms\.txt<\/loc>/);
  assert.match((await web.handle({ params: { p: 'llms' }, cookie: '' })).body, /^# Dialjet\n/);
  const g = (await web.handle({ params: {}, cookie: '' })).body;
  assert.match(g, /<link rel="canonical" href="https:\/\/godialjet\.com\/">/);
  assert.match(g, /"@type":"SoftwareApplication"/);
  assert.match((await web.handle({ params: { p: 'signin' }, cookie: '' })).body, /<meta name="robots" content="noindex,nofollow">/);
  const { workerCode } = require('../src/worker-code');
  assert.match(workerCode('https://example.twil.io'), /'\/robots\.txt': \['robots', 'text\/plain'\]/);
});


test('two short public pages: Gmail on a kosher phone and the landline page, in the sitemap, linked from home, passed on by the worker', async () => {
  const { createWebApp } = require('../src/app');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: require('../src/shop/store').createMemoryStore() });
  const gm = await web.handle({ params: { p: 'gmail' }, cookie: '' });
  assert.equal(gm.status, 200);
  assert.match(gm.body, /<title>How to get Gmail on a kosher phone \| Dialjet<\/title>/);
  assert.match(gm.body, /<link rel="canonical" href="https:\/\/godialjet\.com\/gmail-on-a-kosher-phone">/);
  assert.match(gm.body, /<meta name="description" content="Hear and reply to your Gmail from a kosher or basic phone/);
  assert.match(gm.body, /href="\/">Start the free setup</);
  const ll = await web.handle({ params: { p: 'landline' }, cookie: '' });
  assert.match(ll.body, /<title>Email, directions and weather on your landline \| Dialjet<\/title>/);
  assert.match(ll.body, /<link rel="canonical" href="https:\/\/godialjet\.com\/landline">/);
  assert.match(ll.body, /href="\/">See the free guide</);
  // The keys on the page are the real main menu keys.
  const MAIN_PROMPT = require('../src/settings').AREAS.map((a) => `${a.say}, press ${a.key}.`).join(' ') + ' To end the call, press 9. For help, press 0.';
  assert.match(MAIN_PROMPT, /For email, packages and letters, press 1\..*For directions.*press 2\..*weather and markets today, press 5\. For minyanim and zmanim, press 6\./);
  assert.match(ll.body, /<b>5<\/b> Today: the date and Hebrew date, the weather/);
  const sm = (await web.handle({ params: { p: 'sitemap' }, cookie: '' })).body;
  assert.match(sm, /<loc>https:\/\/godialjet\.com\/gmail-on-a-kosher-phone<\/loc>/);
  assert.match(sm, /<loc>https:\/\/godialjet\.com\/landline<\/loc>/);
  const home = (await web.handle({ params: {}, cookie: '' })).body;
  assert.match(home, /href="\/gmail-on-a-kosher-phone">Gmail on a kosher phone</);
  assert.match(home, /href="\/landline">Email on a landline</);
  const { workerCode } = require('../src/worker-code');
  assert.match(workerCode('https://example.twil.io'), /'\/gmail-on-a-kosher-phone': 'gmail', '\/landline': 'landline', '\/how-it-works': 'how'/);
  // How it works: its own title, description and canonical; keys and limits match the code.
  const hw = await web.handle({ params: { p: 'how' }, cookie: '' });
  assert.equal(hw.status, 200);
  assert.match(hw.body, /<title>How Dialjet works: a landline assistant built on Twilio and Claude<\/title>/);
  assert.match(hw.body, /<meta name="description" content="How one phone number, a PIN and a keypad give a landline email, maps, weather and shopping, and why the design keeps it private\.">/);
  assert.match(hw.body, /<link rel="canonical" href="https:\/\/godialjet\.com\/how-it-works">/);
  assert.match(hw.body, /<a href="\/">Dialjet home<\/a><a href="\/gmail-on-a-kosher-phone">/);
  assert.match(MAIN_PROMPT, /call a business, press 4\..*To ask the assistant anything, or say what you want, press 8\. To end the call, press 9\. For help, press 0\./);
  const ivrSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'ivr.js'), 'utf8');
  assert.match(ivrSrc, /const MAX_PIN_TRIES = 3;/);
  const sess = require('../src/session');
  assert.equal(sess.IDLE_MS, 10 * 60 * 1000); assert.equal(sess.ABSOLUTE_MS, 60 * 60 * 1000);
  assert.match(sm, /<loc>https:\/\/godialjet\.com\/how-it-works<\/loc>/);
  assert.match((await web.handle({ params: { p: 'llms' }, cookie: '' })).body, /How it works: https:\/\/godialjet\.com\/how-it-works/);
  assert.match(home, /href="\/how-it-works">How it works</);
});

test('share picture and questions: in the HTML for crawlers, FAQ JSON-LD word for word, og:image on all 4 pages, worker passes the picture', async () => {
  const { createWebApp } = require('../src/app');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: require('../src/shop/store').createMemoryStore() });
  const home = (await web.handle({ params: {}, cookie: '' })).body;
  const qs = [...home.matchAll(/<details><summary>([^<]+)<\/summary><p>([^<]+)<\/p><\/details>/g)].map((m) => [m[1], m[2]]);
  assert.equal(qs.length, 12);
  assert.ok(!/const faqs=/.test(home));
  // The main menu has 7 sections and 0 for help (MENUS.md): never "five".
  assert.ok(!/Five keys|only five choices|press 1-5/.test(home));
  assert.match(home, /the main menu has 7 sections, from 1 to 7, and 0 is help\./);
  const lds = [...home.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.ok(lds.some((j) => j['@type'] === 'SoftwareApplication'));
  const faq = lds.find((j) => j['@type'] === 'FAQPage');
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), qs.map(([a, b]) => [a.replace(/&amp;/g, '&'), b.replace(/&amp;/g, '&')]));
  for (const body of [home, ...(await Promise.all(['how', 'gmail', 'landline'].map(async (p) => (await web.handle({ params: { p }, cookie: '' })).body)))]) {
    assert.match(body, /<meta property="og:image" content="https:\/\/godialjet\.com\/og-image\.png">/);
    assert.match(body, /<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">/);
    assert.match(body, /<meta property="og:image:alt" content="Dialjet: your landline, made smart">/);
    assert.match(body, /<meta name="twitter:card" content="summary_large_image">/);
    assert.ok(!/twitter:card" content="summary">/.test(body));
  }
  const png = require('fs').readFileSync(require('path').join(__dirname, '..', 'guide', 'og-image.png'));
  assert.equal(png.readUInt32BE(16), 1200); assert.equal(png.readUInt32BE(20), 630);
  assert.match(require('../src/worker-code').workerCode('https://example.twil.io'), /'\/og-image\.png': 'image\/png'/);
});

test('the setup prompt sends every new builder to LESSONS.md, and the lessons file is there', () => {
  const fs = require('fs'); const path = require('path');
  const guide = fs.readFileSync(path.join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  assert.match(guide, /Read LESSONS\.md in it first/);
  const lessons = fs.readFileSync(path.join(__dirname, '..', 'LESSONS.md'), 'utf8');
  for (const t of [/10 seconds/, /Sync stores objects only/, /not connected yet/, /never invent|Never invent/, /Worker passes only the paths/, /apostrophe/, /fresh line/]) assert.match(lessons, t);
});

test('guide page: every inline script parses (a stray apostrophe once broke the keypad and key list)', () => {
  const vm = require('vm');
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)].filter((m) => !/type=/.test(m[1] || ''));
  assert.ok(scripts.length >= 1);
  for (const m of scripts) assert.doesNotThrow(() => new vm.Script(m[2]), 'a script in guide/index.html does not parse');
  const news = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'whatsnew.json'), 'utf8'));
  assert.equal(require('../src/shop/guide'), require('../src/shop/theme').buildGuide(require('../src/shop/news').fillNews(html, news)), 'run node scripts/sync-guide.js');
});

test('website: tips from Contact a company calls are listed under Services, and can be cleared', async () => {
  const { post, store } = setup();
  await store.set('srtips', { tips: [{ id: 'pseg', name: 'P S E and G', number: '2015550123', at: '2026-12-17' }] });
  await store.set('srstat:pseg', { ok: 1, bad: 4, at: '2026-12-17' });
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ k: r.k, p: 'support' });
  assert.match(r.body, /Tips from your calls/);
  assert.match(r.body, /P S E and G<\/b>: \(201\) 555-0123/);
  assert.match(r.body, /reached a person 1 times, not 4 times.*may be out of date/);
  r = await post({ a: 'srclear', k: r.k, p: 'services' });
  assert.match(r.body, /Tips cleared\./);
  assert.deepEqual((await store.get('srtips')).tips, []);
});

test('website: a card number typed in the shopping list is never saved', async () => {
  const { post, store } = setup();
  let r = await post({ a: 'login', pin: PIN });
  r = await post({ a: 'add', k: r.k, name: 'my card 4111 1111 1111 1111', qty: '1' });
  assert.match(r.body, /For your safety, Dialjet never takes card numbers\. Nothing was saved\./);
  assert.doesNotMatch(r.body, /4111/);
  assert.equal(await store.get('list'), null);
  assert.equal(await store.get('spell-ask'), null);
  r = await post({ a: 'add', k: r.k, name: 'milk', brand: '4111-1111-1111-1111', qty: '1' });
  assert.equal(await store.get('list'), null);
});

test('worker: unknown paths get a friendly 404 page, noindex', async () => {
  const code = require('../src/worker-code').workerCode('https://example.twil.io');
  const mod = {};
  new Function('module', code.replace('export default', 'module.exports ='))(mod);
  const r = await mod.exports.fetch(new Request('https://godialjet.com/nope'));
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  const html = await r.text();
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /This page doesn&#39;t exist/);
  assert.match(html, /href="\/"/);
  assert.match(html, /href="\/how-it-works"/);
  assert.match(html, /href="\/#steps"/);
});

test('homepage: cost section links are readable (contrast 4.5 or more); copy boxes have labels; ask wording', () => {
  const g = require('fs').readFileSync(require('path').join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  assert.match(g, /Talk back and forth like a chat, with no key to press/);
  assert.doesNotMatch(g, /up to 4 follow-up/);
  assert.doesNotMatch(require('../src/shop/seo.js').toString ? require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'shop', 'seo.js'), 'utf8') : '', /up to 4 follow-up/);
  const w = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'shop', 'web.js'), 'utf8');
  for (const m of w.matchAll(/<textarea[^>]*class="code"[^>]*>/g)) assert.match(m[0], /aria-label="[^"]+"/);
});

test('site icon and logo: all 4 public pages link them; the worker passes the icon files with the right types', async () => {
  const fs = require('fs'); const path = require('path');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: createMemoryStore() });
  for (const p of [undefined, 'gmail', 'landline', 'how']) {
    const b = (await web.handle({ params: p ? { p } : {}, cookie: '' })).body;
    assert.match(b, /<link rel="icon" href="\/favicon\.ico" sizes="32x32">/, String(p));
    assert.match(b, /<link rel="manifest" href="\/site\.webmanifest">/, String(p));
    assert.match(b, /<meta name="twitter:image" content="https:\/\/[^"]+\/og-image\.png">/, String(p));
    assert.match(b, /<a class="mark" href="\/"><img class="logo" src="\/logo-192\.png" width="32" height="32" alt="">Dialjet<\/a>/, String(p));
    assert.match(b, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, String(p));
    assert.match(b, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/, String(p));
  }
  for (const f of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png']) assert.ok(fs.statSync(path.join(__dirname, '..', 'guide', f)).size > 100, f);
  // The logo sizes (owner, L1): PNG width and height in the file header.
  const size = (f) => { const b = fs.readFileSync(path.join(__dirname, '..', 'guide', f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  for (const [f, n] of [['apple-touch-icon.png', 180], ['logo-1024.png', 1024], ['logo-512.png', 512], ['logo-192.png', 192], ['logo-32.png', 32], ['logo-16.png', 16]]) assert.deepEqual(size(f), [n, n], f);
  assert.deepEqual(size('og-image.png'), [1200, 630]);
  // favicon.ico holds the 16 and 32 sizes.
  const ico = fs.readFileSync(path.join(__dirname, '..', 'guide', 'favicon.ico'));
  const n = ico.readUInt16LE(4);
  assert.deepEqual([...Array(n)].map((_, i) => ico[6 + i * 16]).sort((a, b) => a - b), [16, 32]);
  const man = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'guide', 'site.webmanifest'), 'utf8'));
  assert.deepEqual(man.icons.map((i) => i.src), ['/logo-192.png', '/logo-512.png']);
  // Every file the pages point to is uploaded by the deploy.
  const dep = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'deploy-twilio.js'), 'utf8');
  for (const f of ['logo-512.png', 'logo-192.png', 'site.webmanifest', 'og-image.png', 'apple-touch-icon.png']) assert.ok(dep.includes(`'guide/${f}'`), f);
  const code = require('../src/worker-code').workerCode('https://example.twil.io');
  const mod = {};
  new Function('module', code.replace('export default', 'module.exports ='))(mod);
  const seen = [];
  const real = global.fetch;
  global.fetch = async (u) => { seen.push(String(u)); return new Response('x', { status: 200 }); };
  try {
    for (const [p, t] of [['/favicon.ico', 'image/x-icon'], ['/favicon.svg', 'image/svg+xml'], ['/apple-touch-icon.png', 'image/png'], ['/og-image.png', 'image/png'], ['/logo-192.png', 'image/png'], ['/site.webmanifest', 'application/manifest+json']]) {
      const r = await mod.exports.fetch(new Request('https://godialjet.com' + p));
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get('content-type'), t, p);
    }
  } finally { global.fetch = real; }
  assert.deepEqual(seen, ['https://example.twil.io/site-icon.ico', 'https://example.twil.io/favicon.svg', 'https://example.twil.io/apple-touch-icon.png', 'https://example.twil.io/og-image.png', 'https://example.twil.io/logo-192.png', 'https://example.twil.io/site.webmanifest']);
});

test('website: key boxes do not get filled by the browser password saver', () => {
  const w = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'shop', 'web.js'), 'utf8');
  assert.doesNotMatch(w, /type="password" autocomplete="off"/);
  assert.equal((w.match(/type="password" autocomplete="new-password"/g) || []).length, 7);
});

test('public text: no claim of a monthly question limit; landline sign-up tip; readable key numbers; pending setup steps have enough contrast', () => {
  const fs = require('fs'); const path = require('path');
  const g = fs.readFileSync(path.join(__dirname, '..', 'guide', 'index.html'), 'utf8');
  const seo = fs.readFileSync(path.join(__dirname, '..', 'src', 'shop', 'seo.js'), 'utf8');
  for (const t of [g, seo]) assert.doesNotMatch(t, /questions have monthly limits|limit on questions|questions a month/i);
  assert.match(seo, /Orders, letters and faxes have monthly limits\./);
  assert.doesNotMatch(g, /Monthly limits keep costs small/);
  assert.match(g, /Orders, letters and faxes have monthly limits\. Asking questions has no limit\./);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'src', 'shop', 'pages.js'), 'utf8'), /and AI spending stops/);
  assert.match(g, /No phone that gets texts\? Use a family member's cell, just for this code\./);
  assert.match(g, /<span class="vh">Key \$\{k\[0\]\}: <\/span>\$\{k\[1\]\}<\/span><\/h3>/);
  assert.match(require('../src/shop/theme').CSS, /\.vh\{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset\(50%\)/);
  assert.doesNotMatch(g, /\.qs>li\{opacity/);
});

test('theme: every text color on every surface it is used on reads at 4.5 or more, light and dark', () => {
  const fs = require('fs'); const path = require('path');
  const css = ['theme.css', 'app.css'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'guide', f), 'utf8')).join('\n');
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const expand = (h) => (h.length === 4 ? '#' + [...h.slice(1)].map((c) => c + c).join('') : h);
  const read = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9a-f]{3,6})/g)].map((m) => [m[1], expand(m[2])]));
  const light = { ...read(css.split('@media (prefers-color-scheme:dark)')[0]) };
  const dark = { ...light };
  for (const m of css.matchAll(/@media \(prefers-color-scheme:dark\)\{:root\{([^}]*)\}/g)) Object.assign(dark, read(m[1]));
  for (const m of css.split('@media (prefers-color-scheme:dark)').slice(1).map((x) => x.match(/^\{:root\{([^}]*)\}/))) if (m) Object.assign(dark, read(m[1]));
  const lightOnly = read(css.replace(/@media \(prefers-color-scheme:dark\)\{:root\{[^}]*\}\}/g, ''));
  const pairs = [['on', 'bg'], ['on', 's0'], ['on', 's1'], ['on', 's2'], ['on', 's3'], ['on', 's4'], ['on2', 'bg'], ['on2', 's1'], ['on2', 's2'], ['on2', 's3'], ['pt', 'bg'], ['pt', 's0'], ['pt', 's1'], ['pt', 's2'], ['on-p', 'p'], ['on-pc', 'pc'], ['on-sc', 'sc'], ['on-tc', 'tc'], ['on-inv', 'inv'], ['on-ok', 'ok'], ['okt', 'bg'], ['wt', 'bg'], ['okt', 's1'], ['wt', 's1'], ['on-key', 'key'], ['err', 'bg']];
  for (const [name, t] of [['light', lightOnly], ['dark', dark]]) {
    for (const [fg, bg] of pairs) {
      assert.ok(t[fg] && t[bg], `${name}: --${fg} and --${bg} exist`);
      assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${name}: --${fg} ${t[fg]} on --${bg} ${t[bg]} is ${ratio(t[fg], t[bg]).toFixed(2)}`);
    }
  }
});

test('site icon is allowed by the security rule (img-src self), on every page the /shop function serves', () => {
  const { CSP } = require('../src/shop/web');
  assert.match(CSP, /(^|; )img-src 'self'(;|$)/);
  assert.match(CSP, /default-src 'none'/);
  const fn = require('fs').readFileSync(require('path').join(__dirname, '..', 'functions', 'shop.js'), 'utf8');
  assert.match(fn, /web\.cspFor\(event\) : web\.CSP\) \|\|/);
  assert.match(fn, /img-src 'self'/);
});

test('worker: tracking links use the fast saved copy; clean-address redirects; HSTS; 405; POST to a public page shows it; no PIN in the address', async () => {
  const code = require('../src/worker-code').workerCode('https://example.twil.io');
  const mod = {};
  new Function('module', code.replace('export default', 'module.exports ='))(mod);
  const saved = new Map();
  global.caches = { default: { match: async (k) => { const r = saved.get(k.url); return r ? r.clone() : undefined; }, put: async (k, r) => { saved.set(k.url, r); } } };
  const seen = [];
  const real = global.fetch;
  global.fetch = async (u, o = {}) => { seen.push([String(u), o.method || 'GET']); return new Response('<html>page</html>', { status: 200, headers: { 'content-type': 'text/html' } }); };
  const ctx = { waitUntil: (p) => p };
  const go = (u, init) => mod.exports.fetch(new Request('https://godialjet.com' + u, init), {}, ctx);
  try {
    let r = await go('/landline');
    assert.equal(r.headers.get('x-edge-cache'), 'miss');
    await new Promise((f) => setTimeout(f, 5));
    for (const q of ['?ref=producthunt', '?fbclid=abc', '?gclid=x', '?utm_source=mail&utm_campaign=jan', '?msclkid=1&mc_cid=2&mc_eid=3']) {
      r = await go('/landline' + q);
      assert.equal(r.headers.get('x-edge-cache'), 'hit', q);
    }
    r = await go('/landline?p=gmail');
    assert.equal(r.headers.get('x-edge-cache'), null, 'other names are not served from the saved copy');
    assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000');
    for (const [from, to] of [['/landline/', '/landline'], ['/how-it-works/', '/how-it-works'], ['/guide/', '/'], ['/How-It-Works', '/how-it-works'], ['/LANDLINE?ref=x', '/landline?ref=x'], ['/index.html', '/']]) {
      r = await go(from);
      assert.equal(r.status, 301, from);
      assert.equal(r.headers.get('location'), 'https://godialjet.com' + to, from);
    }
    assert.equal((await go('/nope/')).status, 404);
    for (const m of ['OPTIONS', 'PUT', 'DELETE', 'PATCH']) {
      r = await go('/', { method: m });
      assert.equal(r.status, 405, m);
      assert.equal(r.headers.get('allow'), 'GET, HEAD, POST');
    }
    seen.length = 0;
    r = await go('/how-it-works', { method: 'POST', body: 'a=login&pin=1' });
    assert.equal(r.status, 200);
    assert.deepEqual(seen, [['https://example.twil.io/shop?p=how', 'GET']], 'a POST to a public page is a plain look at that page');
    seen.length = 0;
    r = await go('/shop?a=login&pin=12345678');
    assert.equal(r.status, 400);
    assert.match(await r.text(), /Your PIN never goes in the address/);
    assert.equal(seen.length, 0, 'not passed on');
  } finally { global.fetch = real; delete global.caches; }
});

test('website: sign-in only from the form body; the lock message says the phone still works', async () => {
  const PIN = '48291573';
  const store = createMemoryStore();
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_PIN_HASH: require('../src/session').hashPin(PIN) }, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let r = await web.handle({ params: { a: 'login', pin: PIN }, cookie: '', posted: false });
  assert.equal(r.setCookie, undefined);
  assert.match(r.body, /Your PIN never goes in the web address/);
  r = await web.handle({ params: { a: 'login', pin: PIN }, cookie: '', posted: true });
  assert.ok(r.setCookie);
  for (let i = 0; i < 5; i++) r = await web.handle({ params: { a: 'login', pin: '1' }, cookie: '', posted: true });
  r = await web.handle({ params: { a: 'login', pin: '1' }, cookie: '', posted: true });
  assert.match(r.body, /Too many tries\. Wait 15 minutes\. Your phone line still works\./);
  const fn = require('fs').readFileSync(require('path').join(__dirname, '..', 'functions', 'shop.js'), 'utf8');
  assert.match(fn, /web\.handle\(\{ params, cookie, posted(, visitor)? \}\)/);
});

test('a store typed by name finds its own website through Google, never a review or social site', async () => {
  const { findStoreSite, nameFits } = require('../src/shop/storesite');
  const fake = async (url, opt) => {
    assert.match(url, /places\.googleapis\.com/);
    const q = JSON.parse(opt.body).textQuery;
    const places = q === 'Pomegranate Brooklyn'
      ? [{ websiteUri: 'https://www.yelp.com/biz/pomegranate' }, { websiteUri: 'https://www.pomegranatestore.com/' }]
      : [{ websiteUri: 'https://www.facebook.com/somestore' }];
    return { ok: true, json: async () => ({ places }) };
  };
  assert.deepEqual(await findStoreSite('Pomegranate Brooklyn', { mapsKey: 'k', fetchImpl: fake }), { domain: 'pomegranatestore.com', how: 'maps' });
  assert.deepEqual(await findStoreSite('Some Store', { mapsKey: 'k', fetchImpl: fake }), { domain: '' });
  assert.deepEqual(await findStoreSite('bombas.com'), { domain: 'bombas.com', how: 'typed' });
  assert.equal(nameFits('amazon.com', 'Bombas'), false);
  assert.equal(nameFits('homedepot.com', 'The Home Depot'), true);
});

test('7a: the fallback line is a kind TwiML message, uploaded and set by the deploy only on Dialjet numbers', () => {
  const fs = require('fs');
  const path = require('path');
  const xml = fs.readFileSync(path.join(__dirname, '..', 'guide', 'fallback.xml'), 'utf8');
  assert.match(xml, /^<\?xml[^>]+\?>\s*<Response>\s*<Say [^>]*>Dial jet is having a problem right now[^<]*<\/Say>\s*<Hangup\/>\s*<\/Response>\s*$/);
  const dep = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'deploy-twilio.js'), 'utf8');
  assert.ok(dep.includes("['/fallback.xml', 'public', 'guide/fallback.xml', 'text/xml']"));
  assert.match(dep, /VoiceFallbackUrl: want, VoiceFallbackMethod: 'GET'/);
  // Only numbers that ring Dialjet's /voice; never the other projects' numbers.
  assert.match(dep, /\/\^\\\/voice\\b\/\.test\(u\.pathname\)/);
  // No phone number or account id is printed.
  assert.doesNotMatch(dep, /console\.log\([^)]*phone_number/);
  assert.match(dep, /AC\|PN\)\[0-9a-f\]\{32\}/);
});

test('7b: a daily health check runs the live check, changes nothing, and prints no keys', () => {
  const y = require('fs').readFileSync(require('path').join(__dirname, '..', '.github', 'workflows', 'health.yml'), 'utf8');
  assert.match(y, /schedule:\s*\n\s*- cron: '\d+ \d+ \* \* \*'/);
  assert.match(y, /node scripts\/check-live\.js "\$TW_DOMAIN"/);
  assert.doesNotMatch(y, /rollback|deploy-worker|node scripts\/deploy-twilio\.js\s*$/m);
  assert.match(y, /permissions:\s*\n\s*contents: read/);
});
