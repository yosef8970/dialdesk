'use strict';
// Tester list 8: the try-it phone's per-visitor limit cannot be faked by
// sending x-dd-visitor straight to twil.io.
const test = require('node:test');
const assert = require('node:assert/strict');
const { visitorOf, proofOf } = require('../src/shop/visitor');
const { workerCode } = require('../src/worker-code');

const KEY = 'a'.repeat(64);

test('a visitor address is trusted only with the Worker proof; otherwise Twilio\'s last hop', () => {
  const signed = { 'x-dd-visitor': '203.0.113.7', 'x-dd-proof': proofOf(KEY, '203.0.113.7'), 'x-forwarded-for': '198.51.100.1, 104.16.0.1' };
  const viaWorker = visitorOf(signed, KEY);
  assert.equal(viaWorker, visitorOf({ 'x-dd-visitor': '203.0.113.7', 'x-dd-proof': proofOf(KEY, '203.0.113.7') }, KEY));
  assert.match(viaWorker, /^[0-9a-f]{32}$/);
  // Faked: a new x-dd-visitor each time, no proof or a wrong one, no key.
  const lastHop = visitorOf({ 'x-forwarded-for': '1.2.3.4, 10.0.0.9' }, KEY);
  for (const fake of ['9.9.9.1', '9.9.9.2', '9.9.9.3']) {
    assert.equal(visitorOf({ 'x-dd-visitor': fake, 'x-forwarded-for': '1.2.3.4, 10.0.0.9' }, KEY), lastHop);
    assert.equal(visitorOf({ 'x-dd-visitor': fake, 'x-dd-proof': proofOf('b'.repeat(64), fake), 'x-forwarded-for': '1.2.3.4, 10.0.0.9' }, KEY), lastHop);
    assert.equal(visitorOf({ 'x-dd-visitor': fake, 'x-dd-proof': proofOf(KEY, fake), 'x-forwarded-for': '1.2.3.4, 10.0.0.9' }, ''), lastHop, 'no key: never trusted');
  }
  // The first x-forwarded-for hop and cf-connecting-ip can be typed by anyone.
  assert.equal(visitorOf({ 'x-forwarded-for': '5.5.5.5, 10.0.0.9', 'cf-connecting-ip': '6.6.6.6' }, KEY), lastHop);
  // No address at all still gets a (shared) limit.
  assert.match(visitorOf({}, KEY), /^[0-9a-f]{32}$/);
});

test('the Worker signs the visitor with its key, and never forwards a proof without one', () => {
  const withKey = workerCode('https://x.twil.io', KEY);
  assert.match(withKey, new RegExp(`const VISITOR_KEY = '${KEY}';`));
  assert.match(withKey, /fwd\.set\('x-dd-proof', vproof\)/);
  assert.match(withKey, /fwd\.delete\('x-dd-proof'\)/);
  assert.match(workerCode('https://x.twil.io'), /const VISITOR_KEY = '';/);
  assert.match(workerCode('https://x.twil.io', "x'; alert(1); '"), /const VISITOR_KEY = '';/, 'only a hex key goes in');
  // The Worker's HMAC matches the site's (same message, same key).
  const crypto = require('crypto');
  assert.equal(proofOf(KEY, '203.0.113.7'), crypto.createHmac('sha256', KEY).update('dd-visitor:203.0.113.7').digest('hex'));
});
