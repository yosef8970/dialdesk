'use strict';
// Part C (owner, Dec 23): after the PIN the assistant answers anything it can
// read, sends actions to the right menu ("I'm transferring you to ..."), and
// asks a question when a request is unclear or mixed. It never acts from the
// welcome: nothing is dialed, ordered, added or sent there.
const test = require('node:test');
const assert = require('node:assert');
const { startServer, Call, PIN } = require('./sim');

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', DIALDESK_HOME_LAT: '40.0821', DIALDESK_HOME_LNG: '-74.2097', DIALDESK_HOME_NAME: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-10T19:00:00Z') };

async function welcome(srv) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial();
  await c.press(PIN);
  return c;
}
// Nothing done at the welcome: no call placed, nothing on the list.
async function nothingDone(srv, r, said) {
  assert.ok(!r.dial, `${said}: no call is placed`);
  const list = await srv.store.get('list').catch(() => null);
  assert.ok(!list || !Array.isArray(list.items) || !list.items.length, `${said}: nothing is added to the list`);
}

test('welcome: emails from someone, an answer and "none found"', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const [said, want] of [
      ['any emails from Jane', /^Emails from Jane\. Messages from Jane\. 1 message\./],
      ['any emails from Yakov', /^Emails from Yakov\. Messages from Yakov: no messages\./],
      ['did Jane reply', /^Emails from Jane\. Messages from Jane\. 1 message\./],
      ['did Mendy reply', /^Emails from Mendy\. Messages from Mendy: no messages\./],
      ['Electric Co emails this week', /^Emails from Electric Co\. Messages from Electric Co\. 1 message\./],
      ['Target emails this week', /^Emails from Target\. Messages from Target: no messages\./],
      ['bank emails', /^Emails from banks: no messages\./],
    ]) {
      const c = await welcome(srv);
      const r = await c.sayWords(said);
      assert.match(r.text, want, said);
      await nothingDone(srv, r, said);
    }
  } finally { await srv.close(); }
});

test('welcome: the markets, Shabbos, the next Mincha and the shopping list are answered', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const [said, want] of [
      ['how is the stock market', /The S and P 500 is at 6,060/],
      ['when is Shabbos', /^In Lakewood: Shabbos starts tomorrow, Friday, with candle lighting at 4:13 P M/],
      ['next Mincha', /^Mincha, near home\./],
      ['what is on my shopping list', /^Your list is empty\./],
    ]) {
      const c = await welcome(srv);
      const r = await c.sayWords(said);
      assert.match(r.text, want, said);
      assert.doesNotMatch(r.text, /transferring/, said);
    }
    // With something on the list, the list is read.
    let c = await welcome(srv);
    let r = await c.sayWords('order paper towels');
    r = await c.press('1');
    assert.equal(((await srv.store.get('list')) || {}).items.length, 1, 'added only after 1 is pressed');
    c = await welcome(srv);
    r = await c.sayWords('what is on my shopping list');
    assert.match(r.text, /paper towels/);
  } finally { await srv.close(); }
});

test('welcome: "flights to Tel Aviv December 17" fills in the city and the day', { timeout: 60000 }, async () => {
  const srv = await startServer({ ...HOME, SERPAPI_API_KEY: 'a'.repeat(64) }, NOW);
  try {
    const c = await welcome(srv);
    let r = await c.sayWords('flights to Tel Aviv December 17');
    assert.match(r.text, /Tel Aviv/);
    assert.match(r.text, /Where do you fly from\?/);
    r = await c.sayWords('Newark');
    assert.match(r.text, /Leaving (?:Thursday, )?December 17/);
    assert.doesNotMatch(r.text, /What day do you leave\?/);
  } finally { await srv.close(); }
});

test('welcome: an action is sent to its menu, told where, with the details filled in; nothing is done there', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const [said, want] of [
      ['order paper towels', /^I'm transferring you to Shopping\. One moment, I am checking prices for paper towels\..*To add it to your list, press 1\./],
      ['call a taxi', /^I'm transferring you to Car service\. One moment, I am finding taxis/],
      ['chat with Acme', /^I'm transferring you to Company chat\. (One moment, I am finding their chat page\.|I do not have checked routes for Acme yet\.)/],
      ['send an email', /^I'm transferring you to Write an email\./],
      ['call Main Street Pharmacy', /^I'm transferring you to Calls\./],
    ]) {
      const c = await welcome(srv);
      const r = await c.sayWords(said);
      assert.match(r.text, want, said);
      await nothingDone(srv, r, said);
    }
  } finally { await srv.close(); }
});

test('welcome: two things in one sentence get a question, then the one chosen', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let c = await welcome(srv);
    let r = await c.sayWords('order milk and call a taxi');
    assert.equal(r.text, 'You asked for two things. Which one first? For order milk, press 1. For call a taxi, press 2. To go back, press star.');
    await nothingDone(srv, r, 'mixed');
    r = await c.press('2');
    assert.match(r.text, /^I'm transferring you to Car service\./);
    c = await welcome(srv);
    r = await c.sayWords('call a taxi then check my emails');
    assert.match(r.text, /^You asked for two things\./);
    r = await c.press('*');
    assert.match(r.text, /^Main menu\./);
  } finally { await srv.close(); }
});

test('welcome: 20 unclear or mixed requests each get a question, never an action', { timeout: 240000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const UNCLEAR = [
    'the thing', 'um what about it', 'blue', 'can you do that thing for me', 'I need something',
    'help me with stuff', 'what about tomorrow', 'the usual', 'do it', 'yes please',
    'send it', 'buy', 'call', 'order', 'pay',
    'I want to talk', 'something with my account', 'the guy from before',
    'order milk and pay my credit card', 'call a taxi then check my emails',
  ];
  assert.equal(UNCLEAR.length, 20);
  try {
    for (const said of UNCLEAR) {
      const c = await welcome(srv);
      const r = await c.sayWords(said);
      assert.match(r.text, /\?/, `${said}: a question`);
      assert.doesNotMatch(r.text, /transferring|One moment|Connecting/, `${said}: no action, no lookup`);
      await nothingDone(srv, r, said);
    }
  } finally { await srv.close(); }
});

test('welcome: Part B rules apply ("Did you say X?", asked again a different way)', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let c = await welcome(srv);
    let r = await c.sayWords('the weather tomorrow', 0.55);
    assert.equal(r.text, 'Did you say the weather tomorrow? Press 1 for yes, 2 for no.');
    r = await c.press('2');
    assert.match(r.text, /^Sorry about that\. Please say what you need again, a different way, in a few words\./);
    r = await c.sayWords('weather tomorrow', 0.95);
    assert.match(r.text, /Weather for Lakewood|Tomorrow/);
    c = await welcome(srv);
    r = await c.sayWords('mumble', 0.2);
    assert.match(r.text, /^Sorry, I didn't catch that\. Please say it again a different way, in a few words\./);
  } finally { await srv.close(); }
});
