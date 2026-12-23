'use strict';
// The tester's third list (December 22): Plaid's real price, llms.txt page
// names, a question said where a shopping item was expected, and the dark
// "Show me" buttons.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { startServer, Call, PIN } = require('./sim');

const HOME = fs.readFileSync(path.join(__dirname, '..', 'guide', 'index.html'), 'utf8');

test('Plaid (corrected Dec 22): free Trial plan up to 10 bank connections, Limited Production only for older accounts; one date for all prices', () => {
  const { LLMS } = require('../src/shop/seo');
  const say = "Real banks: Plaid's free Trial plan (for new Plaid accounts in the US and Canada) covers up to 10 bank connections with no limit on checks. Removing and re-linking a bank uses up one of the 10. Older Plaid accounts may be on Limited Production (200 live calls per product) instead.";
  for (const [name, text] of [['homepage', HOME], ['llms.txt', LLMS]]) {
    assert.ok(text.includes(say), name);
    assert.match(text, /checked December 22, 2026/, name);
    assert.doesNotMatch(text, /about 100 checks|December 1[0-9], 2026|December 21, 2026/, name);
  }
  assert.match(HOME, /'test banks free; real banks: free Trial plan, up to 10 bank connections'/);
  assert.match(HOME, /create a NEW Plaid team so it gets the free Trial plan .*do not apply for Production, and never remove and re-link a bank while troubleshooting/);
});

test('llms.txt: the private website\'s pages come from the website menu, with no old names', () => {
  const { LLMS } = require('../src/shop/seo');
  const { SECTIONS } = require('../src/shop/sections');
  const i = LLMS.indexOf('## Your own private website');
  const part = LLMS.slice(i, LLMS.indexOf('\n## ', i + 5));
  for (const s of SECTIONS) {
    assert.ok(part.includes(s.name), s.name);
    if (s.tabs.length > 1) for (const [, n] of s.tabs) assert.ok(part.includes(n), n);
  }
  assert.doesNotMatch(part, /Send money|More services/);
});

test('llms.txt: keys 1 to 7 in order (the main menu, MENUS.md), then 0 Help once', () => {
  const { LLMS } = require('../src/shop/seo');
  const keys = LLMS.split('\n').filter((l) => /^- [0-9] /.test(l)).map((l) => l[2]);
  assert.deepEqual(keys, ['1', '2', '3', '4', '5', '6', '7', '0']);
  assert.equal((LLMS.match(/0 Help/g) || []).length, 1);
});

test('shopping: a question said while adding items is not "corrected" into an item', async () => {
  for (const said of ['what time is sunset in lakewood', 'When is candle lighting', 'where is my package', 'how do I order', 'is the store open', 'are eggs kosher', 'can you call mom']) {
    const srv = await startServer({});
    try {
      const c = new Call(srv); c.classic = false;
      await c.dial(); await c.press(PIN); await c.press('3'); await c.press('2'); await c.press('2'); // my list, add an item
      const r = await c.sayWords(said);
      assert.match(r.text, /That sounds like a question\. To ask it, press star, then say it at the main menu\./, said);
      assert.doesNotMatch(r.text, /Did you mean/, said);
    } finally { await srv.close(); }
  }
});

test('shopping: real items that start like a question word are still items', async () => {
  for (const said of ['can of tuna', 'cans of tomatoes', 'whatever chips']) {
    const srv = await startServer({});
    try {
      const c = new Call(srv); c.classic = false;
      await c.dial(); await c.press(PIN); await c.press('3'); await c.press('2'); await c.press('2'); // my list, add an item
      const r = await c.sayWords(said);
      assert.doesNotMatch(r.text, /sounds like a question/, said);
    } finally { await srv.close(); }
  }
});

test('dark mode: the "Show me" buttons use a lighter red (4.5 or more on the dark panel)', () => {
  // The new look (Part 7): "Show me" uses the theme's primary text color,
  // which the dark theme sets light.
  const BUILT = require('../src/shop/guide'); // the page as served, theme added
  assert.match(BUILT, /details\.show>summary\{[^}]*color:var\(--pt\)/, 'Show me uses the theme color');
  const dark = BUILT.match(/prefers-color-scheme: ?dark\)\s*\{\s*:root\{([^}]*)\}/)[1];
  const tok = (n) => dark.match(new RegExp(`--${n}:(#[0-9a-f]{6})`))[1];
  const m = [null, tok('pt')];
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const panel of [tok('bg'), tok('s1')]) assert.ok(ratio(m[1], panel) >= 4.5, `${m[1]} on ${panel}`);
});

test('Plaid: every saved-bank lookup uses the caller\'s clock, not today\'s', () => {
  for (const f of ['src/connectors/plaid/index.js', 'src/shop/web.js', 'src/ivr.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(src, /savedBanks\((?:deps\.)?store\)/, f);
  }
});

test('Today is "Weather and markets" (there is no news on the phone)', () => {
  const { SECTIONS } = require('../src/shop/sections');
  const t = SECTIONS.find((x) => x.id === 'today');
  assert.deepEqual(t.tabs, [['today', 'Weather and markets']]);
  assert.doesNotMatch(JSON.stringify(SECTIONS), /news/i);
});

test('Connections page: the AI card has one "Show me" button with both pictures', async () => {
  const crypto = require('crypto');
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573') }, { store: require('../src/shop/store').createMemoryStore(), fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let o = await web.handle({ params: { a: 'login', pin: '48291573' }, cookie: '' });
  const cookie = o.setCookie; const k = (o.body.match(/name="k" value="([^"]+)"/) || [])[1];
  o = await web.handle({ params: { p: 'connect', k }, cookie });
  const ai = o.body.split('<section').find((c) => /<h2>1\. AI /.test(c));
  assert.equal((ai.match(/<summary>Show me<\/summary>/g) || []).length, 1);
  assert.match(ai, /Create Key/); assert.match(ai, /Your new key: sk-ant-/);
});
