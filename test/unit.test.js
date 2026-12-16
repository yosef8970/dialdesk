'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const session = require('../src/session');
const { chunk, cleanText, htmlToText } = require('../src/clean');
const { speakableFrom, makeGmail } = require('../src/gmail');
const { configFromEnv } = require('../src/app');

test('PIN: only digits 6-12, constant-time hash compare', () => {
  const h = session.hashPin('482915');
  assert.ok(session.checkPin('482915', h));
  assert.ok(!session.checkPin('482916', h));
  assert.ok(!session.checkPin('4829', session.hashPin('4829')));
  assert.ok(!session.checkPin('48291a', h));
  assert.ok(!h.includes('482915'));
});

test('session: absolute one-hour limit even when active', () => {
  const sec = 'x'.repeat(40);
  let t = 1_000_000;
  let tok = session.encode(sec, { c: 'CA1' }, t);
  for (let i = 0; i < 7; i++) {
    t += 9 * 60 * 1000;
    const d = session.decode(sec, tok, 'CA1', t);
    if (!d.ok) { assert.equal(d.reason, 'session-expired'); return; }
    tok = session.encode(sec, d.state, t);
  }
  assert.fail('session never expired');
});

test('chunking keeps parts under the limit and loses no words', () => {
  const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ') + '. End.';
  const parts = chunk(text, 120);
  assert.ok(parts.every((p) => p.length <= 120));
  assert.equal(parts.join(' ').split(/\s+/).map((w) => w.replace(/[.]$/, '')).filter((w) => /^word\d+$/.test(w)).length, 200);
});

test('cleaning: quoted Outlook header, entities, addresses', () => {
  const t = cleanText('Thanks, see you then.\nFrom: Bob <bob@x.com>\nSent: Monday\nold stuff');
  assert.equal(t, 'Thanks, see you then.');
  assert.equal(htmlToText('Tom &amp; Jerry&nbsp;&#8212; ok').trim(), 'Tom & Jerry — ok');
  assert.match(cleanText('Write to help@shop.com today'), /help at shop\.com/);
});

test('sender names are speakable', () => {
  assert.equal(speakableFrom('"Jane Doe" <jane@example.com>'), 'Jane Doe');
  assert.equal(speakableFrom('<noreply@bank.example>'), 'noreply at bank.example');
});

test('gmail client rejects odd message ids before calling the API', async () => {
  const g = makeGmail({ clientId: 'a', clientSecret: 'b', refreshToken: 'c', fetchImpl: async () => { throw new Error('should not be called'); } });
  await assert.rejects(g.get('../../users/me/settings'), /bad-id/);
});

test('config refuses to start without https URL, strong secret and PIN hash', () => {
  const { problems } = configFromEnv({ DIALDESK_BASE_URL: 'http://x', DIALDESK_SESSION_SECRET: 'short', DIALDESK_PIN_HASH: '123456' });
  assert.equal(problems.length, 3);
});
