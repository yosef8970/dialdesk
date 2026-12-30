'use strict';
// Connecting the AI, real orders and email from the website; keys never shown.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createLiveWebApp, createLiveApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');
const { applySecrets } = require('../src/secrets');
const { makeScriptMail, scriptCode } = require('../src/mailscript');

const PIN = '48291573';
const AIKEY = 'sk-ant-api03-' + 'x'.repeat(40);
const LIVE = 'zn_live_' + 'y'.repeat(30);
const MAILURL = 'https://script.google.com/macros/s/AKfycbTESTTEST123/exec';

function setup() {
  const store = createMemoryStore();
  const seen = { approved: false };
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const j = (b, st = 200) => ({ ok: st < 300, status: st, json: async () => b });
    if (u.host === 'api.anthropic.com') return (init.headers || {})['x-api-key'] === AIKEY ? j({ data: [] }) : j({}, 401);
    if (u.pathname === '/device/code') return j({ device_code: 'DE_secret', user_code: 'ABCD-1234', verification_uri_complete: 'https://app.zinc.com/activate?code=ABCD-1234', expires_in: 900, interval: 5 });
    if (u.pathname === '/device/token') return seen.approved ? j({ api_key: LIVE, wallet_balance_cents: 500 }) : j({ error: { code: 'authorization_pending' } }, 400);
    if (u.host === 'script.google.com') { const sec = (await store.get('secrets')).mailSecret; return u.searchParams.get('s') === sec ? j({ ok: true }) : j({ error: 'denied' }); }
    return j({}, 404);
  };
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(PIN), ZINC_API_KEY: 'zn_test_x' };
  const web = createLiveWebApp(env, { store, fetchImpl, client: null, log: () => {} });
  let cookie = '', k = '';
  const post = async (params) => {
    const out = await web.handle({ params: { k, ...params }, cookie });
    if (out.setCookie) cookie = out.setCookie;
    k = (out.body.match(/name="k" value="([^"]+)"/) || [])[1] || k;
    return out;
  };
  return { store, seen, post, env, fetchImpl };
}

test('connect: AI key is checked, stored, and never shown', async () => {
  const { post, store } = setup();
  let r = await post({ a: 'login', pin: PIN });
  assert.match(r.body, /To finish setting up/);
  r = await post({ p: 'connect' });
  assert.match(r.body, /Create Key/);
  r = await post({ a: 'aikey', aikey: 'sk-ant-wrong-' + 'z'.repeat(30) });
  assert.match(r.body, /did not accept/);
  r = await post({ a: 'aikey', aikey: AIKEY });
  assert.match(r.body, /The AI is connected/);
  assert.doesNotMatch(r.body, /sk-ant-api03/);
  assert.equal((await store.get('secrets')).anthropicKey, AIKEY);
});

test('connect: real orders through the Zinc Allow link', async () => {
  const { post, store, seen } = setup();
  await post({ a: 'login', pin: PIN });
  let r = await post({ a: 'zinc-start' });
  assert.match(r.body, /app\.zinc\.com\/activate\?code=ABCD-1234/);
  assert.doesNotMatch(r.body, /DE_secret/);
  r = await post({ a: 'zinc-check' });
  assert.match(r.body, /Not approved yet/);
  seen.approved = true;
  r = await post({ a: 'zinc-check' });
  assert.match(r.body, /Real orders are connected/);
  assert.doesNotMatch(r.body, /Practice mode/);
  assert.doesNotMatch(r.body, /zn_live_/);
  assert.equal((await store.get('secrets')).zincKey, LIVE);
});

test('connect: email through your own Google script', async () => {
  const { post, store } = setup();
  await post({ a: 'login', pin: PIN });
  let r = await post({ p: 'connect' });
  const sec = (await store.get('secrets')).mailSecret;
  assert.match(sec, /^[a-f0-9]{32}$/);
  assert.ok(r.body.includes(sec));                 // the code to paste carries it
  r = await post({ a: 'mail-url', mailurl: 'https://evil.example/exec' });
  assert.match(r.body, /not the right link/);
  r = await post({ a: 'mail-url', mailurl: MAILURL });
  assert.match(r.body, /Email is connected/);
  const env = applySecrets({}, await store.get('secrets'));
  assert.equal(env.DIALDESK_MAIL_URL, MAILURL);
});

test('secrets: practice key replaced by live key; Twilio settings win for AI', () => {
  const sec = { anthropicKey: AIKEY, zincKey: LIVE };
  assert.equal(applySecrets({ ZINC_API_KEY: 'zn_test_a' }, sec).ZINC_API_KEY, LIVE);
  assert.equal(applySecrets({ ANTHROPIC_API_KEY: 'sk-ant-env' }, sec).ANTHROPIC_API_KEY, 'sk-ant-env');
  assert.equal(applySecrets({}, { zincKey: 'bad' }).ZINC_API_KEY, undefined);
});

test('email script reader: list and read one message', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(url); calls.push(u.searchParams.get('op'));
    if (u.searchParams.get('s') !== 'a'.repeat(32)) return { ok: true, json: async () => ({ error: 'denied' }) };
    if (u.searchParams.get('op') === 'list') return { ok: true, json: async () => ({ ids: ['18c0abcdef12', 'bad id!'], more: false }) };
    return { ok: true, json: async () => ({ id: '18c0abcdef12', from: 'Jane Doe <jane@example.com>', subject: 'Hello', date: 1, unread: true, attachments: ['a.pdf'], plain: 'Hi there.' }) };
  };
  const m = makeScriptMail({ url: MAILURL, secret: 'a'.repeat(32), fetchImpl });
  assert.deepEqual((await m.list('in:inbox')).ids, ['18c0abcdef12']);
  const msg = await m.get('18c0abcdef12');
  assert.equal(msg.from, 'Jane Doe');
  assert.equal(msg.subject, 'Hello');
  assert.match(msg.text, /Hi there/);
  const bad = makeScriptMail({ url: MAILURL, secret: 'b'.repeat(32), fetchImpl });
  await assert.rejects(bad.list('x'));
  assert.match(scriptCode('c'.repeat(32)), /GmailApp\.search/);
  assert.doesNotMatch(scriptCode('c'.repeat(32)), /moveToTrash|createDraft|setTrashed|deleteMessage/);
  // New email goes out only from the POST-only send op (after the caller presses 1).
  const code = scriptCode('c'.repeat(32));
  assert.equal(code.match(/sendEmail/g).length, 2);
  assert.match(code, /p\.op === 'send' && e\.postData[^\n]*\n\s*GmailApp\.sendEmail/);
  // With attachments: also POST only, and only files from the owner's own email or P D F documents.
  // Everything that sends or changes something is taken only as a POST.
  assert.match(code, /\(p\.op === 'send2' \|\| p\.op === 'send3'\) && e\.postData/);
  for (const op of ['mark', 'replyall', 'reply', 'fwd', 'send']) assert.ok(code.includes(`p.op === '${op}' && e.postData`), op);
  assert.match(code, /getAttachments\(\)\[Number\(atts\[i\]\.n\) \|\| 0\]/);
});

test('website: add with brand, size and barcode', async () => {
  const { post, store } = setup();
  await post({ a: 'login', pin: PIN });
  let r = await post({ a: 'add', name: 'paper towels', brand: 'Bounty', details: '12 rolls', qty: '2' });
  assert.match(r.body, /Added Bounty paper towels, 12 rolls/);
  r = await post({ a: 'add', name: '', barcode: '0 12345 67890 4' });
  assert.match(r.body, /does not look right/);
  r = await post({ a: 'add', name: '', barcode: '01234567890' });
  assert.match(r.body, /could not find the name/);
  const items = (await store.get('list')).items;
  assert.equal(items[0].brand, 'Bounty');
  assert.equal(items[0].details, '12 rolls');
  assert.equal(items[1].upc, '012345678905');
});

test('live website gives the cookie name and lifetime to the Twilio function', () => {
  const w = createLiveWebApp({}, { store: createMemoryStore() });
  assert.equal(w.COOKIE, 'dd_shop');
  assert.equal(w.SESSION_MS, 3600000);
});

test('connect: an old email script gets an update box; a new one does not', async () => {
  for (const [v, want] of [[undefined, true], [2, true], [3, true], [4, true], [5, true], [6, true], [7, false]]) {
    const store = createMemoryStore();
    await store.set('secrets', { mailUrl: MAILURL, mailSecret: 'a'.repeat(32) });
    const fetchImpl = async (url) => { const u = new URL(url); return { ok: true, status: 200, json: async () => (u.host === 'script.google.com' ? { ok: true, v } : {}) }; };
    const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(PIN), ZINC_API_KEY: 'zn_test_x' };
    const web = createLiveWebApp(env, { store, fetchImpl, client: null, log: () => {} });
    const r1 = await web.handle({ params: { a: 'login', pin: PIN }, cookie: '' });
    const r = await web.handle({ params: { p: 'connect' }, cookie: r1.setCookie });
    assert.equal(/Update your email script/.test(r.body), want);
    assert.match(r.body, /Email is connected/);
  }
});
