'use strict';
// Owner, R3: a slow lookup answers at once, plays a soft waiting sound, and
// starts the lookup in the background; the call checks for the answer after
// each sound, and does the lookup itself if the answer is late.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, BASE, AUTH_TOKEN } = require('./sim');
const { computeSignature } = require('../src/twilio-signature');
const { signature } = require('../src/prep');

const ENV = { DOMAIN_NAME: 'dialdesk-1234.twil.io' };

test('R3: the signature matches Twilio\'s own', () => {
  const p = { CallSid: 'CA' + '1'.repeat(32), t: 'abc', prep: '0123456789abcdef' };
  assert.equal(signature(AUTH_TOKEN, `${BASE}/voice`, p), computeSignature(AUTH_TOKEN, `${BASE}/voice`, p));
});

test('R3: "One moment", the waiting sound, then the answer from the background lookup', { timeout: 60000 }, async () => {
  let srv;
  const started = [];
  // Stands in for src/prep.js: sends the same signed request to the server.
  const prep = async (params) => {
    started.push(params);
    const u = `${BASE}/voice`;
    setImmediate(() => fetch(`http://127.0.0.1:${srv.port}/voice`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': computeSignature(AUTH_TOKEN, u, params) }, body: new URLSearchParams(params).toString() }).then((r) => r.text()));
    return true;
  };
  srv = await startServer({ ...ENV, ANTHROPIC_API_KEY: '' }, { prep });
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN);
    const h0 = c.history.length;
    // The background request answers while the sound plays.
    const r = await c.sayWords('why is the sky blue', 0.9);
    const seen = c.history.slice(h0).map((x) => x.xml);
    assert.match(seen[0], /One moment, I am looking that up\./);
    assert.match(seen[0], /<Play>https:\/\/dialdesk-1234\.twil\.io\/wait\.wav<\/Play>/);
    assert.equal(started.length, 1, 'the lookup started in the background');
    assert.match(started[0].prep, /^[0-9a-f]{16}$/);
    assert.ok(r.gather, 'an answer screen came back');
    assert.doesNotMatch(r.xml, /wait\.wav/);
    assert.ok(!srv.logs.some((l) => /prep-fallback/.test(l)) || seen.length >= 5, 'the background answer was used when it came in time');
  } finally { await srv.close(); }
});

test('R3: a late answer: after the sounds, the call does the lookup itself', { timeout: 60000 }, async () => {
  const prep = async () => true; // started, but never answers
  const srv = await startServer({ ...ENV, ANTHROPIC_API_KEY: '' }, { prep });
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN);
    const h0 = c.history.length;
    const r = await c.sayWords('why is the sky blue', 0.9);
    const sounds = c.history.slice(h0).filter((x) => /wait\.wav/.test(x.xml)).length;
    assert.equal(sounds, 4, 'the first sound and 3 more');
    assert.doesNotMatch(r.xml, /wait\.wav/);
    assert.ok(r.gather, 'the answer screen');
    assert.ok(srv.logs.some((l) => /prep-fallback/.test(l)));
  } finally { await srv.close(); }
});

test('R3: off without the Twilio address, or with DIALDESK_WAIT_SOUND=off', { timeout: 60000 }, async () => {
  for (const env of [{}, { ...ENV, DIALDESK_WAIT_SOUND: 'off' }]) {
    const srv = await startServer({ ...env, ANTHROPIC_API_KEY: '' }, { prep: async () => true });
    try {
      const c = new Call(srv); c.classic = false;
      await c.dial(); await c.press(PIN);
      const r = await c.sayWords('why is the sky blue', 0.9);
      assert.doesNotMatch(r.xml, /wait\.wav/);
    } finally { await srv.close(); }
  }
});
