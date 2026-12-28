'use strict';
// No page may be wider than the screen, at any width from a small phone
// to a wide computer: the page must never scroll sideways. Uses the browser that comes with the
// test machine; skipped where there is none.
const test = require('node:test');
const assert = require('node:assert/strict');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }

// Phones, tablets and computers: a page must never scroll sideways at any
// of them (December 22: the homepage was 1450 px wide on a 1280 px screen).
// Every 20 px from 300 to 1,440 (December 22: cards 466 px wide at 300-460,
// and the keypad too wide at 900-920).
const WIDTHS = Array.from({ length: 58 }, (_, i) => 300 + i * 20);

test('public pages fit every screen width, from a small phone to a wide computer', { skip: !chromium && 'no browser here' }, async () => {
  const { createWebApp } = require('../src/app');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: require('../src/shop/store').createMemoryStore() });
  const pages = { home: {}, gmail: { p: 'gmail' }, landline: { p: 'landline' }, how: { p: 'how' }, apps: { p: 'web-apps' } };
  const html = {};
  for (const [name, params] of Object.entries(pages)) html[name] = (await web.handle({ params, cookie: '' })).body;
  // The Worker's page for an address that does not exist.
  const mod = {};
  new Function('module', require('../src/worker-code').workerCode('https://example.twil.io').replace('export default', 'module.exports ='))(mod);
  html.notFound = await (await mod.exports.fetch(new Request('https://godialjet.com/nope'))).text();
  const browser = await chromium.launch();
  const wide = [];
  try {
    for (const [name, body] of Object.entries(html)) {
      // Also with a wide font (DejaVu Sans, the Linux default): phones
      // differ in fonts, and a word that fits in one can overflow in another.
      for (const font of ['', 'DejaVu Sans']) {
        const page = await browser.newPage({ viewport: { width: WIDTHS[0], height: 800 } });
        await page.setContent(body, { waitUntil: 'load' });
        if (font) await page.addStyleTag({ content: `*{font-family:"${font}" !important}` });
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          const w = await page.evaluate(() => document.documentElement.scrollWidth);
          if (w > width) wide.push(`${name} is ${w} px wide on a ${width} px screen${font ? ` in ${font}` : ''}`);
        }
        await page.close();
      }
    }
  } finally { await browser.close(); }
  assert.deepEqual(wide, [], 'pages wider than the screen');
});

test('every private page fits every screen width', { skip: !chromium && 'no browser here' }, async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const { PAGES } = require('../src/shop/web');
  const store = require('../src/shop/store').createMemoryStore();
  const W = '48291573';
  const env = { DIALDESK_BASE_URL: 'https://dialdesk-0000.twil.io', DIALDESK_SESSION_SECRET: 'x'.repeat(64), DIALDESK_PIN_HASH: hashPin(W), DIALDESK_CONNECT: 'on', DIALDESK_MASTER_KEY: '9a'.repeat(32), DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat', ZINC_API_KEY: 'zn_test_x' };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  const signIn = (await web.handle({ params: { p: 'signin' }, cookie: '' })).body;
  let cookie = '';
  const r0 = await web.handle({ params: { a: 'login', pin: W }, cookie });
  cookie = r0.setCookie;
  const browser = await chromium.launch();
  const wide = [];
  try {
    const bodies = [['signin', signIn]];
    for (const p of ['home', ...Object.keys(PAGES).filter((x) => x !== 'guide')]) bodies.push([p, (await web.handle({ params: { p }, cookie })).body]);
    for (const [p, html] of bodies) {
      const page = await browser.newPage({ viewport: { width: WIDTHS[0], height: 800 } });
      await page.setContent(html, { waitUntil: 'load' });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        const w = await page.evaluate(() => document.documentElement.scrollWidth);
        if (w > width) wide.push(`${p} ${w} at ${width}`);
      }
      await page.close();
    }
  } finally { await browser.close(); }
  assert.deepEqual(wide, [], 'pages wider than the screen');
});
