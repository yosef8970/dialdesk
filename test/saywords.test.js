'use strict';
// Tester list 6: sentences with a menu word answer right away, with or
// without the AI key; with no AI key nothing waits on "One moment".
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

const MAIL = { GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'y', GMAIL_REFRESH_TOKEN: 'z' };
async function say(srv, words) {
  const c = new Call(srv); c.classic = false;
  await c.dial(); await c.press(PIN);
  const n = c.history.length;
  const r = await c.sayWords(words);
  return { r, waits: c.history.slice(n).filter((h) => /<Redirect/.test(h.xml)).length };
}

for (const ai of ['', 'sk-ant-test']) {
  test(`menu-word sentences go straight to their menu (${ai ? 'with' : 'without'} the AI key)`, async () => {
    const srv = await startServer({ ...MAIL, ANTHROPIC_API_KEY: ai });
    try {
      const base = (await say(srv, 'email')).waits;
      for (const w of ['read my email', 'check my email', 'do I have new mail', 'read me my emails']) {
        const { r, waits } = await say(srv, w);
        assert.match(r.text, /New emails\./, w);
        assert.doesNotMatch(r.text, /slow to answer/);
        if (!ai) assert.ok(waits <= base + 1, `${w}: ${waits} waits, saying email: ${base}`);
      }
      let { r } = await say(srv, 'send an email to Rivka');
      assert.doesNotMatch(r.text, /slow to answer|went wrong/);
      assert.match(r.text, /email/i);
      ({ r } = await say(srv, 'directions to ShopRite'));
      assert.match(r.text, /Directions/);
      assert.doesNotMatch(r.text, /slow to answer|went wrong/);
    } finally { await srv.close(); }
  });
}

test('without the AI key, a 3-word question does not start the "One moment" wait', async () => {
  const srv = await startServer({ ...MAIL, ANTHROPIC_API_KEY: '' });
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN);
    const r = await c.sayWords('read my email');
    assert.doesNotMatch(c.history[c.history.length - 2].text || '', /^One moment\.$/);
    assert.match(r.text, /New emails/);
  } finally { await srv.close(); }
});

// Tester list 8: short phrases that went to Ask now go to the right place.
test('repeat, cancel, stop, operator, shabbos time, a kosher restaurant and my flight go to the right menu', async () => {
  const srv = await startServer({ GOOGLE_MAPS_KEY: 'fake' });
  try {
    const want = [
      [['repeat', 'repeat that', 'say that again', 'what', 'huh'], /^Main menu\. (?:How may I help you\?|Say what you need, or press a key\.)/],
      [['cancel', 'stop'], /^Main menu\./],
      [['operator'], /^This is your own Dialjet, so there's no operator here\./],
      [['what time is shabbos', 'shabbos time'], /^Shabbos/],
      [['find a kosher restaurant'], /ZIP code/],
      [['is my flight on time'], /^Flights/],
    ];
    for (const [words, re] of want) {
      for (const w of words) {
        const { r } = await say(srv, w);
        assert.match(r.text, re, w);
        assert.doesNotMatch(r.text, /Ask the assistant\. |I am looking that up/, w);
      }
    }
  } finally { await srv.close(); }
});
