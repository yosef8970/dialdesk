'use strict';
// No public page may be wider than a phone screen (320 and 390 px): the
// page must never scroll sideways. Uses the browser that comes with the
// test machine; skipped where there is none.
const test = require('node:test');
const assert = require('node:assert/strict');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }

test('public pages fit a 320 and a 390 px wide phone screen', { skip: !chromium && 'no browser here' }, async () => {
  const { createWebApp } = require('../src/app');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: require('../src/shop/store').createMemoryStore() });
  const pages = { home: {}, gmail: { p: 'gmail' }, landline: { p: 'landline' }, how: { p: 'how' } };
  const browser = await chromium.launch();
  try {
    for (const [name, params] of Object.entries(pages)) {
      const html = (await web.handle({ params, cookie: '' })).body;
      // Also with a wide font (DejaVu Sans, the Linux default): phones
      // differ in fonts, and a word that fits in one can overflow in another.
      for (const font of ['', 'DejaVu Sans']) {
        for (const width of [320, 390]) {
          const page = await browser.newPage({ viewport: { width, height: 800 } });
          await page.setContent(html, { waitUntil: 'load' });
          if (font) await page.addStyleTag({ content: `*{font-family:"${font}" !important}` });
          const w = await page.evaluate(() => document.documentElement.scrollWidth);
          await page.close();
          assert.ok(w <= width, `${name} is ${w} px wide on a ${width} px screen${font ? ` in ${font}` : ''}`);
        }
      }
    }
  } finally { await browser.close(); }
});

test('every private page fits a 360 px wide phone screen', { skip: !chromium && 'no browser here' }, async () => {
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const { PAGES } = require('../src/shop/web');
  const store = require('../src/shop/store').createMemoryStore();
  const W = '48291573';
  const env = { DIALDESK_BASE_URL: 'https://dialdesk-0000.twil.io', DIALDESK_SESSION_SECRET: 'x'.repeat(64), DIALDESK_PIN_HASH: hashPin(W), DIALDESK_CONNECT: 'on', DIALDESK_MASTER_KEY: '9a'.repeat(32), DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat', ZINC_API_KEY: 'zn_test_x' };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const r0 = await web.handle({ params: { a: 'login', pin: W }, cookie });
  cookie = r0.setCookie;
  const browser = await chromium.launch();
  const wide = [];
  try {
    for (const p of ['home', ...Object.keys(PAGES).filter((x) => x !== 'guide')]) {
      const html = (await web.handle({ params: { p }, cookie })).body;
      const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
      await page.setContent(html, { waitUntil: 'load' });
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      await page.close();
      if (w > 360) wide.push(`${p} ${w}`);
    }
  } finally { await browser.close(); }
  assert.deepEqual(wide, [], 'pages wider than the screen');
});
