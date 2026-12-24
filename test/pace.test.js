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
    r = await c.sayWords('louder', 0.9);
    assert.match(r.text, /^I cannot make my voice louder, so I will speak a little slower\./);
  } finally { await srv.close(); }
});
