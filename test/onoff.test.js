'use strict';
// Every part of the phone menu can be turned off on the website (Features).
// A part that is off is left out of the menus and of spoken requests; the
// other keys keep their numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const settingsLib = require('../src/settings');

test('settings: the Features form turns parts off; old settings have every part on', () => {
  assert.deepEqual(settingsLib.clean({}).off, []);
  assert.deepEqual(settingsLib.clean({ off: ['shop', 'nope', 'shop'] }).off, ['shop']);
  const on = Object.fromEntries(settingsLib.AREAS.filter((a) => a.id !== 'money').map((a) => ['on_' + a.id, 'on']));
  assert.deepEqual(settingsLib.fromForm(on).off, ['money']);
  assert.equal(settingsLib.applySettings({}, { off: ['money'] }).DIALDESK_OFF, '["money"]');
});

test('by phone: a part that is off is not in the menus, its key and spoken requests say so', async () => {
  const srv = await startServer({ DIALDESK_OFF: '["shop","money"]' });
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial();
    let r = await c.press(PIN);
    r = await c.press('0');
    assert.match(r.text, /Calls and contacts, 4\./);
    assert.doesNotMatch(r.text, /Shopping, 3|, 7\./);
    r = await c.press('0');
    assert.doesNotMatch(r.text, /press 3\.|press 7\./);
    assert.match(r.text, /For minyanim and zmanim, press 6\./);
    r = await c.press('*');
    r = await c.press('3');
    assert.match(r.text, /^That part is turned off\. You can turn it back on on your website, on the Features page\./);
    r = await c.press('8');
    r = await c.sayWords('how much did i spend at shoprite');
    assert.match(r.text, /That part is turned off/);
  } finally { await srv.close(); }
});

test('website: grouped by phone keys, short tabs, a Features page, and each page saves only its own settings', async () => {
  const crypto = require('crypto');
  const { createMemoryStore } = require('../src/shop/store');
  const { createWebApp } = require('../src/app');
  const { hashPin } = require('../src/session');
  const store = createMemoryStore();
  const W = '48291573';
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), ZINC_API_KEY: 'zn_test_x' };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  assert.match(r.body, /<li class="grp">Phone menu<\/li>/);
  assert.match(r.body, /<span class="k">7<\/span> Money/);
  assert.match(r.body, /<li class="grp">Your account<\/li>/);
  r = await post({ k: r.k, p: 'list' });
  assert.match(r.body, /<h2 class="sec">Phone key 3: Shopping<\/h2><nav class="tabs"><b>Shopping list<\/b>/);
  for (const sec of [...r.body.matchAll(/<nav class="tabs">(.*?)<\/nav>/g)]) assert.ok((sec[1].match(/<a |<b>/g) || []).length <= 4, 'at most 4 tabs');
  r = await post({ k: r.k, p: 'today' });
  r = await post({ a: 'settings', k: r.k, p: 'today', part: 'homeZip,stocks,investPhone,investName', homeZip: '10001', stocks: 'AAPL' });
  r = await post({ k: r.k, p: 'services' });
  assert.match(r.body, /<b>Car services<\/b>/, 'old page names still work');
  r = await post({ k: r.k, p: 'settings' });
  assert.match(r.body, /Phone menu: turn parts on or off/);
  const on = { a: 'settings', k: r.k, p: 'features', part: 'off,connect,shopSpeech,speech,voice,rate', connect: 'on', voice: 'Polly.Joanna-Neural', rate: '2' };
  for (const id of ['mail', 'travel', 'calls', 'today', 'minyan', 'money', 'ask']) on['on_' + id] = 'on';
  r = await post(on);
  assert.match(r.body, /Settings saved/);
  const st = await store.get('settings');
  assert.deepEqual(st.off, ['shop']);
  assert.equal(st.homeZip, '10001', 'the Features page did not erase the Today settings');
  assert.deepEqual(st.stocks, ['AAPL']);
  assert.match(r.body, /<span class="k">3<\/span> Shopping <span class="pill off">OFF<\/span>/);
  r = await post({ k: r.k, p: 'list' });
  assert.match(r.body, /This part is turned off on the phone \(key 3 is left out of the menus\)/);
});

test('the Features page uses the phone\'s own words for each key', async () => {
  const { AREAS } = require('../src/settings');
  const { startServer, Call, PIN } = require('./sim');
  const srv = await startServer({});
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN);
    const r = await c.press('0');
    // The assistant (8) is hidden from the menus (MENUS.md); every other key is read with its own words.
    assert.ok(!r.text.includes('Ask the assistant'), r.text);
    for (const a of AREAS.filter((x) => !x.hidden)) assert.ok(r.text.includes(`${a.name}, ${a.key}.`) || r.text.includes(`${a.say}, press ${a.key}.`), `key ${a.key}: ${a.name}`);
  } finally { await srv.close(); }
  assert.deepEqual(AREAS.map((a) => a.name), ['Email', 'Getting around', 'Shopping', 'Calls and contacts', 'Today', 'Minyan and zmanim', 'Money', 'Ask the assistant']);
  assert.ok(!AREAS.some((a) => /news/i.test(a.name + a.say)), 'the phone has no news');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'ivr.js'), 'utf8');
  assert.match(src, /const MENU_AREAS = AREA_LIST\.filter\(\(a\) => !a\.hidden\)/);
  assert.match(src, /const MAIN_PROMPT = `\$\{only\(MENU_AREAS\.map/);
  assert.match(src, /const BRIEF_PARTS = MENU_AREAS\.map/);
});
