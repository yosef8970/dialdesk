'use strict';
// Owner, 6g: "speak slower", "faster", "louder" on any screen, remembered
// for the next call. Made-up data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

async function dialIn(srv) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return c;
}

test('6g: "speak slower" on the main menu and in a section slows the voice, and the next call keeps it', { timeout: 60000 }, async () => {
  const srv = await startServer({ DIALDESK_NO_OSM: '1' });
  try {
    let c = await dialIn(srv);
    let r = await c.sayWords('speak slower please', 0.9);
    assert.match(r.text, /^OK, slower\./);
    assert.match(r.xml, /prosody rate="90%"/);
    r = await c.press('3');
    r = await c.sayWords('slow down', 0.9);
    assert.match(r.text, /^OK, slower\./);
    assert.match(r.xml, /prosody rate="75%"/);
    r = await c.sayWords('slower', 0.9);
    assert.match(r.text, /^This is already the slowest\./);
    c = await dialIn(srv);
    assert.match(c.last.xml, /prosody rate="75%"/, 'the next call keeps the slower voice');
    r = await c.sayWords('can you speak faster', 0.9);
    assert.match(r.text, /^OK, faster\./);
    assert.match(r.xml, /prosody rate="90%"/);
    // R2: louder is real volume, remembered for the next call.
    r = await c.sayWords('louder', 0.9);
    assert.match(r.text, /^OK, louder\./);
    assert.match(r.xml, /prosody rate="90%" volume="loud"/);
    r = await c.sayWords('louder please', 0.9);
    assert.match(r.xml, /volume="x-loud"/);
    r = await c.sayWords('louder', 0.9);
    assert.match(r.text, /^This is already the loudest\./);
    c = await dialIn(srv);
    assert.match(c.last.xml, /volume="x-loud"/, 'the next call stays loud');
    r = await c.sayWords('softer', 0.9);
    assert.match(r.text, /^OK, softer\./);
    assert.match(r.xml, /volume="loud"/);
  } finally { await srv.close(); }
});

test('6d: each call starts with Dialjet\'s own two-note sound, served by Twilio; DIALDESK_CHIME=off turns it off', () => {
  const { greeting } = require('../functions/voice.protected.js');
  const env = { DIALDESK_BASE_URL: 'https://example.invalid', DOMAIN_NAME: 'dialdesk-1234.twil.io' };
  const x = greeting(env);
  assert.match(x, /<Gather [^>]*><Play>https:\/\/dialdesk-1234\.twil\.io\/chime\.wav<\/Play><Say /, 'inside the Gather, so typing the PIN cuts it short');
  assert.doesNotMatch(greeting({ ...env, DIALDESK_CHIME: 'off' }), /<Play>/);
  assert.doesNotMatch(greeting({ ...env, DOMAIN_NAME: 'evil.example.com' }), /<Play>/);
  const fs = require('fs');
  const wav = fs.readFileSync(require('path').join(__dirname, '../guide/chime.wav'));
  assert.equal(wav.slice(0, 4).toString(), 'RIFF');
  assert.ok(wav.length < 20000, 'short and small');
  assert.match(fs.readFileSync(require('path').join(__dirname, '../scripts/deploy-twilio.js'), 'utf8'), /\['\/chime\.wav', 'public', 'guide\/chime\.wav', 'audio\/wav'\]/);
});
