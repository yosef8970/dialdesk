'use strict';
// Part G (search): the Dialjet name and godialjet.com address in one place,
// one page per search with its own questions, real sitemap dates, private
// pages kept out of search, and the IndexNow ping after a deploy (never with
// the network in a test).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { HOST, INDEXNOW_KEY } = require('../src/shop/host');
const seo = require('../src/shop/seo');
const { PAGES } = require('../src/shop/pages');

const NEW = {
  'email-landline': '/email-on-a-landline',
  'email-flip': '/email-on-a-flip-phone',
  'directions-weather': '/directions-and-weather-by-phone',
  'zmanim-minyan': '/zmanim-and-minyan-times-by-phone',
  parents: '/landline-assistant-for-older-parents',
};

function app() {
  const { createWebApp } = require('../src/app');
  return createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: require('../src/shop/store').createMemoryStore() });
}
const lds = (html) => [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const unesc = (t) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

test('one host constant: https://godialjet.com, and the guide spells out the same address', () => {
  assert.equal(HOST, 'https://godialjet.com');
  const guide = fs.readFileSync(path.join(ROOT, 'guide', 'index.html'), 'utf8');
  assert.match(guide, new RegExp(`<link rel="canonical" href="${HOST}/">`));
  assert.match(guide, new RegExp(`<meta property="og:url" content="${HOST}/">`));
  assert.match(guide, new RegExp(`<meta property="og:image" content="${HOST}/og-image.png">`));
  // No search tag on the homepage points at another domain.
  const head = guide.slice(0, guide.indexOf('</head>'));
  assert.doesNotMatch(head.replace(/<style>[\s\S]*?<\/style>/g, ''), /mydialdesk\.com\/(?!\S*mailto)/);
  for (const loc of seo.URLS.map((u) => u[0])) assert.ok(loc.startsWith(HOST + '/'), loc);
  assert.match(seo.ROBOTS, new RegExp(`Sitemap: ${HOST}/sitemap.xml`));
});

test('G1: homepage title, top of the page and JSON-LD say Dialjet; the Organization has the logo', async () => {
  const home = (await app().handle({ params: {}, cookie: '' })).body;
  assert.match(home, /<title>Dialjet: email, maps and weather from any phone<\/title>/);
  assert.match(home, /<p class="kicker">Dialjet<\/p>\n<h1>Your landline, made smart<\/h1>/);
  const sw = lds(home).find((j) => j['@type'] === 'SoftwareApplication');
  assert.equal(sw.name, 'Dialjet');
  assert.equal(sw.alternateName, undefined, 'the old name is not shown (owner, L4)');
  const org = lds(home).find((j) => j['@type'] === 'Organization');
  assert.equal(org.logo, 'https://godialjet.com/logo-512.png');
  assert.equal(sw.url, HOST + '/');
  assert.equal(sw.image, HOST + '/og-image.png');
  // G3: free guide, about $2 a month in phone costs (the site's own words).
  assert.equal(sw.offers.price, '0');
  assert.match(sw.offers.description, /about \$2 a month/);
  assert.match(home, /<meta property="og:site_name" content="Dialjet">/);
});

test('G2: five plain pages, each with its own title, description, canonical and FAQPage word for word', async () => {
  const web = app();
  const titles = new Set(); const descs = new Set();
  const home = (await web.handle({ params: {}, cookie: '' })).body;
  for (const [key, p] of Object.entries(NEW)) {
    assert.equal(PAGES[key].path, p);
    const r = await web.handle({ params: { p: key }, cookie: '' });
    assert.equal(r.status, 200, key);
    const title = r.body.match(/<title>([^<]+)<\/title>/)[1];
    const desc = r.body.match(/<meta name="description" content="([^"]+)">/)[1];
    assert.match(title, / \| Dialjet$/);
    assert.ok(desc.length >= 80 && desc.length <= 175, `${key} description is ${desc.length} characters`);
    titles.add(title); descs.add(desc);
    assert.match(r.body, new RegExp(`<link rel="canonical" href="${HOST}${p}">`));
    assert.match(r.body, new RegExp(`<meta property="og:url" content="${HOST}${p}">`));
    assert.match(r.body, new RegExp(`<meta property="og:image" content="${HOST}/og-image.png">`));
    assert.doesNotMatch(r.body, /name="robots"/, 'a public page is never noindex');
    const faq = lds(r.body).find((j) => j['@type'] === 'FAQPage');
    assert.ok(faq, key + ' has FAQPage JSON-LD');
    const shown = [...r.body.matchAll(/<details><summary>([^<]+)<\/summary><p>([^<]+)<\/p><\/details>/g)].map((m) => [unesc(m[1]), unesc(m[2])]);
    assert.ok(shown.length >= 3);
    assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown, key + ': the JSON-LD questions are the ones on the page');
    // In the sitemap (with a real date), in llms.txt, and linked from the homepage.
    assert.match(seo.SITEMAP, new RegExp(`<loc>${HOST}${p}</loc><lastmod>\\d{4}-\\d{2}-\\d{2}</lastmod>`));
    assert.ok(seo.LLMS.includes(HOST + p), key + ' in llms.txt');
    assert.ok(home.includes(`href="${p}"`), key + ' linked from the homepage');
  }
  assert.equal(titles.size, 5); assert.equal(descs.size, 5);
});

test('G2: accurate copy only: no reviews or ratings, no made-up numbers, prices as the site states them', () => {
  const pub = Object.keys(NEW).map((k) => PAGES[k].body + JSON.stringify(PAGES[k].faq) + PAGES[k].desc).join('\n');
  assert.doesNotMatch(pub, /review|rating|\d(\.\d)? stars?\b|five.star|5.star|testimonial|customers|users love|\b\d+(,\d{3})*\+? (people|families|users)\b/i);
  // Only the dollar amounts the guide already states.
  const dollars = new Set(pub.match(/\$\d+(\.\d+)?/g));
  for (const d of dollars) assert.ok(['$2', '$150', '$300'].includes(d), 'unexpected price ' + d);
  assert.match(pub, /about \$2 a month/i);
  // No hidden text.
  assert.doesNotMatch(pub, /display:\s*none|visibility:\s*hidden|class="(sr-only|hidden)"/);
  for (const k of Object.keys(PAGES)) for (const j of [PAGES[k].ld].filter(Boolean)) assert.ok(!('aggregateRating' in j) && !('review' in j));
});

test('G4: sitemap dates are real days, not in the future; robots and lastmod match the pages', () => {
  const today = new Date().toISOString().slice(0, 10);
  const dates = [...seo.SITEMAP.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  assert.equal(dates.length, seo.URLS.length);
  for (const d of dates) {
    assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(d + 'T00:00:00Z').toISOString().slice(0, 10), d);
    assert.ok(d <= today, d + ' is in the future');
  }
  for (const p of Object.values(PAGES)) assert.ok(seo.SITEMAP.includes(`<loc>${HOST}${p.path}</loc><lastmod>${p.updated}</lastmod>`));
});

test('G5: the private website and /shop stay out of search on purpose; public pages do not', async () => {
  const web = app();
  assert.match(seo.ROBOTS, /\nDisallow: \/shop\n/);
  assert.doesNotMatch(seo.SITEMAP, /\/shop/);
  assert.match((await web.handle({ params: { p: 'signin' }, cookie: '' })).body, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(require('../src/shop/pages').notFound(), /<meta name="robots" content="noindex">/);
  const home = (await web.handle({ params: {}, cookie: '' })).body;
  assert.doesNotMatch(home, /<meta name="robots"/);
});

test('F8 and D5: the Hebcal credit is on the website, and the website no longer mentions the news', async () => {
  const home = (await app().handle({ params: {}, cookie: '' })).body;
  assert.match(home, /Zmanim calculated with Hebcal\./);
  assert.match(PAGES['zmanim-minyan'].body, /Zmanim calculated with Hebcal/);
  assert.match(seo.LLMS, /zmanim calculated with Hebcal/);
  const guide = fs.readFileSync(path.join(ROOT, 'guide', 'index.html'), 'utf8');
  assert.doesNotMatch(guide, /read the news/);
  const visible = guide.replace(/<pre[\s\S]*?<\/pre>/g, '');
  assert.doesNotMatch(visible, /\bthe news\b/i);
});

test('G4: IndexNow key file is served, and the ping sends every sitemap address (fake fetch, no network)', async () => {
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
  const r = await app().handle({ params: { p: 'indexnow' }, cookie: '' });
  assert.equal(r.status, 200); assert.equal(r.body, INDEXNOW_KEY);
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('no network in tests'); };
  try {
    const ix = require('../scripts/indexnow');
    const calls = [];
    const fake = async (url, opt = {}) => {
      calls.push([url, opt]);
      if (url.startsWith(`${HOST}/${INDEXNOW_KEY}.txt`)) return { ok: true, status: 200, text: async () => INDEXNOW_KEY + '\n' };
      return { ok: true, status: 202, text: async () => '' };
    };
    const logs = [];
    const out = await ix.run({ fetch: fake, log: (m) => logs.push(m) });
    assert.equal(out.ok, true);
    const post = calls.find(([u]) => u === ix.ENDPOINT);
    assert.equal(post[1].method, 'POST');
    const body = JSON.parse(post[1].body);
    assert.equal(body.host, 'godialjet.com');
    assert.equal(body.key, INDEXNOW_KEY);
    assert.equal(body.keyLocation, `${HOST}/${INDEXNOW_KEY}.txt`);
    assert.deepEqual(body.urlList, seo.URLS.map((u) => u[0]));
    // The key file not live yet: no ping at all.
    const calls2 = [];
    const out2 = await ix.run({ fetch: async (u) => { calls2.push(u); return { ok: false, status: 404, text: async () => '' }; }, log: () => {} });
    assert.equal(out2.ok, false); assert.equal(calls2.length, 1);
    // A network error never throws.
    const out3 = await ix.run({ fetch: async () => { throw new Error('offline'); }, log: () => {} });
    assert.equal(out3.ok, false);
    const out4 = await ix.run({ fetch: async (u) => (u === ix.ENDPOINT ? { ok: false, status: 403 } : { ok: true, status: 200, text: async () => INDEXNOW_KEY }), log: () => {} });
    assert.deepEqual([out4.ok, out4.status], [false, 403]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('G4: the deploy pings IndexNow only after the live check, and the ping can never fail the deploy', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'deploy.yml'), 'utf8');
  const live = yml.indexOf('node scripts/check-live.js');
  const ping = yml.indexOf('- name: Ping IndexNow');
  const back = yml.indexOf('- name: Put back the Worker that was live before');
  assert.ok(live > 0 && ping > live && back > ping, 'order: live check, IndexNow, rollbacks');
  const step = yml.slice(ping, back);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /if: success\(\)/);
  assert.match(step, /run: node scripts\/indexnow\.js \|\| true/);
});

test('G3: the share picture is an original 1200x630 PNG', () => {
  const png = fs.readFileSync(path.join(ROOT, 'guide', 'og-image.png'));
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200); assert.equal(png.readUInt32BE(20), 630);
});
