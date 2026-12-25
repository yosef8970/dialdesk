'use strict';
// Tester S5 and T2-T4 (Dec 23): a question about the caller's own things is
// ANSWERED, not sent to a menu; things Dialjet cannot do get a plain line.
// Made-up names and sentences, with real phone confidence values. No network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, msg, defaultMailbox } = require('./sim');
const JANE_AT = Number(defaultMailbox().find((m) => m.id === 'm0000001').internalDate);

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-10T19:00:00Z') };

async function ask(srv, words, conf) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return { c, r: await c.sayWords(words, conf) };
}
const NOT_A_MENU = /^Email\.|You have (more than )?\d+ new email|To write an email, press 2/;

test('email questions get an answer from the email, not the Email menu', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r, c } = await ask(srv, 'when did Jane send me an email', 0.62);
    assert.match(r.text, /^Jane's last email came .+, subject: Dinner Friday\. To hear emails from Jane, press 1\./);
    assert.doesNotMatch(r.text, NOT_A_MENU);
    r = await c.press('1');
    assert.match(r.text, /Jane/);
    ({ r } = await ask(srv, 'did Jane email me today', 0.48));
    assert.match(r.text, /^(Yes\. (One email|(More than )?\d+ emails) from Jane today|No\. I did not find an email from Jane today|No email from Jane today\.|Not today\. The last one from Jane)/);
    ({ r } = await ask(srv, 'what did Jane write about dinner', 0.71));
    assert.match(r.text, /^Jane wrote .+, subject: Dinner Friday\. It starts: .*dinner Friday/i);
    ({ r } = await ask(srv, 'when did Mendy send me an email', 0.9));
    assert.match(r.text, /^I didn't find any email from Mendy\./);
    assert.doesNotMatch(r.text, NOT_A_MENU);
  } finally { await srv.close(); }
});

test('"did X reply to my latest email": checks the sent email and what came after', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await ask(srv, 'did Jane reply to my latest email', 0.55);
    assert.match(r.text, /^I did not find an email you sent to Jane\./);
    // A sent email to Jane, before her email: she replied.
    const sent = msg('s0000001', { from: 'Me <me@example.com>', subject: 'Rent for January' });
    sent.date = JANE_AT - 86400000;
    srv.calls.sentbox = [sent];
    ({ r } = await ask(srv, 'did Jane reply to my latest email', 0.55));
    assert.match(r.text, /^Yes\. Jane replied .+, subject: Dinner Friday\./);
    // Sent after her email: no reply yet.
    sent.date = JANE_AT + 3600000;
    ({ r } = await ask(srv, 'did Jane answer my email', 0.82));
    assert.match(r.text, /^No, Jane has not replied to your email from .+, about Rent for January\./);
  } finally { await srv.close(); }
});

test('things Dialjet cannot do: a plain line, and it stays on the main menu', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const w of ['do I have voicemail', 'check my voicemail', 'any missed calls', 'read my texts', 'text Rivka', 'set a reminder', 'wake me up at 6', 'what is on my calendar today']) {
      const { r } = await ask(srv, w, 0.66);
      assert.match(r.text, /^Dialjet cannot /, w);
      assert.doesNotMatch(r.text, /weather|degrees|forecast/i, w);
    }
  } finally { await srv.close(); }
});

test('the shopping list is read for every "my list" phrasing; "call my X" says "your X"', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const w of ['whats on my shopping list', 'my shopping list', 'what is on my list']) {
      const { r } = await ask(srv, w, 0.58);
      assert.doesNotMatch(r.text, /what (do you need|would you like) to buy|Say what you need, and I will find the best price/i, w);
      assert.match(r.text, /list/i, w);
    }
    const { r } = await ask(srv, 'call my shver', 0.6);
    // A person is never looked up (owner, B3).
    assert.match(r.text, /^Dialjet can call businesses by name\. To call a person, please dial them from your own phone\./);
    assert.doesNotMatch(r.text, /My Shver/);
  } finally { await srv.close(); }
});

test('T1: on every top menu, each key is either said in the menu or gives "That key is not an option"', { timeout: 300000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const bad = [];
  try {
    for (const path of [[], ['1'], ['2'], ['3'], ['4'], ['5'], ['6'], ['7']]) {
      for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
        if (!path.length && k === '9') continue; // 9 on the main menu ends the call
        const c = new Call(srv); c.classic = false; c.autoStepUp = false;
        await c.dial(); await c.press(PIN);
        let menuText = '';
        for (const p of path) menuText = (await c.press(p)).text;
        // The menu and its help (0) together: a key said in either is announced.
        menuText += ' ' + (await c.press('0')).text;
        await c.press('*');
        if (new RegExp(`\\b${k}\\b`).test(menuText.replace(/\d[\d,.]*\s*(percent|degrees|emails?|messages?|shuls?|P M|A M)/g, ''))) continue;
        const r = await c.press(k);
        // Money keys with no bank linked say plainly how to link one.
        if (!/^(That key is not an option|No bank is linked yet)/.test(r.text)) bad.push(`${path.join(' ') || 'main'} then ${k}: ${r.text.slice(0, 80)}`);
      }
    }
  } finally { await srv.close(); }
  assert.equal(bad.join('\n'), '');
});
