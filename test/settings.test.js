'use strict';
// Website settings: what they change, and that they can never raise limits.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { applySettings, fromForm, clean } = require('../src/settings');
const { createLiveApp, createWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');

test('settings: limits only go down, connect needs Twilio on too', () => {
  const env = { DIALDESK_CONNECT: 'on', DIALDESK_ORDER_LIMIT: '100' };
  const out = applySettings(env, { orderLimit: 900, monthLimit: 50, aiLimit: 99, connect: true });
  assert.equal(out.DIALDESK_ORDER_LIMIT, '100');
  assert.equal(out.DIALDESK_MONTH_LIMIT, '50');
  assert.equal(out.DIALDESK_AI_LIMIT, '20');
  assert.equal(out.DIALDESK_CONNECT, 'on');
  assert.equal(applySettings({ DIALDESK_CONNECT: 'off' }, { connect: true }).DIALDESK_CONNECT, 'off');
  assert.equal(applySettings(env, { connect: false }).DIALDESK_CONNECT, 'off');
  assert.equal(applySettings(env, null), env);
});

test('settings: form parsing, home ZIP and junk cleanup', () => {
  const s = fromForm({ connect: 'on', voice: 'Polly.Matthew-Neural', rate: '3', bank: 'Chase', homeZip: '11219', orderLimit: '40',
    senders: 'Jane, jane@example.com\nbad line\n<b>Bob</b>, bob@x.com', places: 'Doctor, 123 Main St, Brooklyn NY' });
  assert.equal(s.connect, true);
  assert.equal(s.speech, false);
  assert.equal(s.senders.length, 2);
  assert.doesNotMatch(JSON.stringify(s), /</);
  assert.deepEqual(s.places, [{ name: 'Doctor', address: '123 Main St, Brooklyn NY' }]);
  const env = applySettings({}, s);
  assert.equal(env.DIALDESK_VOICE, 'Polly.Matthew-Neural');
  assert.equal(env.DIALDESK_BANK_NAME, 'Chase');
  assert.equal(env.DIALDESK_WEATHER_PLACE, 'Brooklyn, New York');
  assert.equal(clean({ voice: 'evil', bank: 'Nope', homeZip: 'abc' }).voice, 'Polly.Joanna-Neural');
});

test('website saves settings and the phone line picks them up', async () => {
  const PIN = '48291573';
  const store = createMemoryStore();
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(PIN), ZINC_API_KEY: 'zn_test_x', DIALDESK_CONNECT: 'on' };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let r = await web.handle({ params: { a: 'login', pin: PIN }, cookie: '' });
  const cookie = r.setCookie;
  const k = r.body.match(/name="k" value="([^"]+)"/)[1];
  assert.match(r.body, /The whole phone menu/);
  r = await web.handle({ params: { p: 'connect' }, cookie });
  assert.match(r.body, /console\.anthropic\.com/);
  r = await web.handle({ params: { p: 'settings' }, cookie });
  assert.match(r.body, /Reading speed/);
  // Without the form key nothing is saved.
  await web.handle({ params: { a: 'settings', voice: 'Polly.Joey-Neural' }, cookie });
  assert.equal(await store.get('settings'), null);
  r = await web.handle({ params: { a: 'settings', k, voice: 'Polly.Joey-Neural', rate: '1', orderLimit: '25' }, cookie });
  assert.match(r.body, /Settings saved/);
  assert.match(r.body, /value="Polly.Joey-Neural" selected/);
  const saved = await store.get('settings');
  assert.equal(saved.voice, 'Polly.Joey-Neural');
  assert.equal(saved.connect, false);

  let t = 0;
  const live = createLiveApp(env, { store, now: () => t, log: () => {}, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  const xml = await live.handle({ CallSid: 'CA' + 'a'.repeat(32) });
  assert.match(xml, /Polly.Joey-Neural/);
  await store.set('settings', { ...saved, voice: 'Polly.Kendra-Neural' });
  t = 20000;
  assert.match(await live.handle({ CallSid: 'CA' + 'a'.repeat(32) }), /Polly.Kendra-Neural/);
});
