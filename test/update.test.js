'use strict';
// Tester list 6, items 5 and 7-10: every private page shows the support
// address and the version; the home page shows a card when GitHub has a
// newer Dialdesk (read at most once a day, never updating by itself).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');
const VERSION = require('../src/version');

const PIN = '48291573';
function setup(remote, { now = () => Date.parse('2026-12-22T15:00:00Z') } = {}) {
  const store = createMemoryStore();
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).startsWith('https://raw.githubusercontent.com/yosef8970/dialdesk/main/whatsnew.json')) return { ok: true, status: 200, json: async () => remote };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(PIN) };
  const web = createWebApp(env, { store, fetchImpl, client: null, log: () => {}, now });
  let cookie = '';
  const post = async (params) => {
    const out = await web.handle({ params, cookie });
    if (out.setCookie) cookie = out.setCookie;
    return out;
  };
  return { post, asked };
}
const mine = VERSION.news[0].id;

test('every private page: the support address and the version', async () => {
  const { post } = setup(VERSION.news);
  await post({ a: 'login', pin: PIN });
  for (const p of ['home', 'features', 'connect']) {
    const r = await post({ p });
    assert.match(r.body, /Something not working\? Email <a href="mailto:hello@mydialdesk\.com">hello@mydialdesk\.com<\/a>\. A virtual assistant reads every message, and fixes go to mydialdesk\.com and GitHub\. Your website tells you here when an update is ready\./);
    assert.doesNotMatch(r.body, /fixes go out as soon as they pass their checks/, 'not true for an owner\'s own copy');
    assert.match(r.body, /Your Dialdesk: version of [A-Z][a-z]+ \d{1,2}, 20\d\d/);
  }
});

test('home page: a newer Dialdesk on GitHub shows the update card; checked once a day', async () => {
  const newer = [{ id: mine + '-z', date: 'later', text: 'Taxis <b>faster</b>.', mailScript: true }, ...VERSION.news];
  const { post, asked } = setup(newer);
  await post({ a: 'login', pin: PIN });
  let r = await post({ p: 'home' });
  assert.match(r.body, /A newer Dialdesk is available/);
  assert.match(r.body, /<li>Taxis &lt;b&gt;faster&lt;\/b&gt;\.<\/li>/, 'GitHub text is escaped');
  assert.match(r.body, /Update my Dialdesk to the latest version from https:\/\/github\.com\/yosef8970\/dialdesk\. Read LESSONS\.md first\./);
  assert.match(r.body, /The email script changed too/);
  r = await post({ p: 'home' });
  assert.equal(asked.filter((u) => u.includes('whatsnew.json')).length, 1, 'at most once a day');
});

test('home page: up to date, or GitHub not reachable: no card', async () => {
  let { post } = setup(VERSION.news);
  await post({ a: 'login', pin: PIN });
  let r = await post({ p: 'home' });
  assert.doesNotMatch(r.body, /A newer Dialdesk/);
  ({ post } = setup('not a list'));
  await post({ a: 'login', pin: PIN });
  r = await post({ p: 'home' });
  assert.doesNotMatch(r.body, /A newer Dialdesk/);
});

test('What\'s new: newest first, plain one-liners, shown on mydialdesk.com', () => {
  const ids = VERSION.news.map((x) => x.id);
  assert.deepEqual([...ids].sort(require('../src/shop/web').newsOrder).reverse(), ids, 'newest first');
  for (const x of VERSION.news) assert.ok(x.text.length <= 160 && !/\n/.test(x.text), x.text);
  const GUIDE = require('../src/shop/guide');
  assert.match(GUIDE, /id="whatsnew"/);
  assert.ok(GUIDE.includes(VERSION.news[0].text.replace(/&/g, '&amp;')), 'the homepage lists the newest change');
});

test('update ids: the date first, then the number after it as a number', () => {
  const { newsOrder } = require('../src/shop/web');
  assert.ok(newsOrder('2026-12-22-10', '2026-12-22-2') > 0, '-10 is newer than -2');
  assert.ok(newsOrder('2026-12-22-2', '2026-12-22') > 0, '-2 is newer than the first of the day');
  assert.ok(newsOrder('2026-12-23', '2026-12-22-10') > 0, 'a later day wins');
  assert.equal(newsOrder('2026-12-22-3', '2026-12-22-3'), 0);
  const ids = ['2026-12-22-10', '2026-12-22', '2026-12-22-2', '2026-12-21-11', '2026-12-23'];
  assert.deepEqual(ids.slice().sort(newsOrder), ['2026-12-21-11', '2026-12-22', '2026-12-22-2', '2026-12-22-10', '2026-12-23']);
});
