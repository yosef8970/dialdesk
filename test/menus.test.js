'use strict';
// The menu reorganization (December 2026): Email with writing and letters,
// Calls and contacts, Money, the assistant on 8 with its three rules, the
// phone finder for help lines and programs, and the short shopping start.
// All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules } = require('../src/intent');
const { ask } = require('../src/ask');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', ANTHROPIC_API_KEY: 'sk-test' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z') };
async function withServer(env, fn) {
  const srv = await startServer(env, NOW);
  try { await fn(srv); } finally { await srv.close(); }
}
async function signIn(srv) {
  const c = new Call(srv); c.classic = false;
  await c.dial(); await c.press(PIN);
  return c;
}

// ---------- the main menu ----------

test('main menu: each key once, no duplicates: 1 email and letters, 4 calls and contacts, 7 money; the assistant is just talking', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  let r = await c.press('0');
  assert.match(r.text, /Email, 1\. Getting around, 2\. Shopping, 3\. Calls and contacts, 4\. Today, 5\. Minyan and zmanim, 6\. Money, 7\. For more detail/);
  assert.doesNotMatch(r.text, /Ask the assistant|Hang up/, 'MENUS.md: the main menu reads 7 choices and help');
  r = await c.press('0');
  assert.match(r.text, /For email, packages and letters, press 1\..*To find a phone number, reach a company or call someone, press 4\..*For bank balances and paying someone, press 7\./);
  assert.doesNotMatch(r.text, /press 8\./);
  // No key is said twice on one menu.
  for (const keys of [['1'], ['4'], ['7']]) {
    const k = await signIn(srv);
    let t;
    for (const x of keys) t = await k.press(x);
    const said = [...t.text.matchAll(/press (\d)\./g)].map((m) => m[1]);
    assert.equal(new Set(said).size, said.length, `${keys}: ${t.text}`);
  }
}));

// ---------- Email ----------

test('Email: 2 writes an email, 3 packages, 4 emails from someone (not the address book), 6 letters', () => withServer(HOME, async (srv) => {
  let c = await signIn(srv);
  let r = await c.press('1');
  assert.match(r.text, /To hear them, press 1\. To write an email, press 2\. To track your packages, press 3\. To find emails from someone, press 4\. For folders, press 5\. To send a letter by mail or fax, press 6\./);
  r = await c.press('4');
  assert.match(r.text, /^Emails from someone\./);
  assert.doesNotMatch(r.text, /address book/i);
  r = await c.press('*');
  r = await c.press('3');
  assert.match(r.text, /packages/i);
  c = await signIn(srv);
  await c.press('1');
  r = await c.press('6');
  assert.doesNotMatch(r.text, /email it/i, 'letters are mail and fax; email has its own key');
  assert.match(r.text, /mail or fax/);
}));

test('Email by voice: "send an email to my mother" starts writing one; "new email" still reads mail', () => {
  assert.equal(rules('send an email to my mother').do, 'writemail');
  assert.equal(rules('write a new email').do, 'writemail');
  assert.equal(rules('email mom').do, 'writemail');
  assert.notEqual(rules('did Jane email me').do, 'writemail');
  assert.notEqual(rules('do I have a new email').do, 'writemail');
});

// ---------- Calls and contacts ----------

test('Calls and contacts: 1 call someone, 2 find a number, 3 reach a company, 4 address book; star goes back one step', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  let r = await c.press('4');
  assert.match(r.text, /^Calls and contacts\. To call someone, press 1\. To find a business phone number, press 2\. To reach a company by chat, phone or email, without logging in, press 3\. For your address book, press 4\. To go back, press star\.$/);
  assert.doesNotMatch(r.text, /ask a question/i, 'questions are for the assistant, on 8');
  r = await c.press('1');
  assert.match(r.text, /^Call someone\. Say the name/);
  r = await c.press('*');
  assert.match(r.text, /^Calls and contacts\./);
  r = await c.press('2');
  assert.match(r.text, /^Find a phone number\. Say the business name/);
  r = await c.press('*');
  assert.match(r.text, /^Calls and contacts\./);
  r = await c.press('4');
  assert.match(r.text, /^Address book\./);
  r = await c.press('*');
  assert.match(r.text, /^Calls and contacts\./);
}));

test('phone finder: a help line or government program is looked up on the official web, not the map', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  await c.press('4');
  await c.press('1');
  const places = (srv.calls.places || []).length;
  let r = await c.sayWords('trump account customer service');
  if (!/I found/.test(r.text)) r = await c.post(c.next, {});
  assert.match(r.text, /I found 1\. To call it, press 1\. 1\. trump account, from the web, please check it\. Phone: 8 4 4, 5 5 5, 0 1 4 2\./i);
  assert.equal((srv.calls.places || []).length, places, 'no map search for a program');
  const q = JSON.stringify(srv.calls.asks[srv.calls.asks.length - 1].messages);
  assert.match(q, /government program/);
  assert.match(q, /Never guess a number/);
  r = await c.press('1');
  assert.match(r.xml, /\+18445550142/);
}));

// ---------- Money ----------

test('Money: 1 balances always in the same place, 4 pay someone; never moves money itself', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  let r = await c.press('7');
  assert.match(r.text, /^Money\. For your balances, press 1\. For spending and recent activity, press 2\. For bills and budget, press 3\. To pay someone through your bank's own phone line, press 4\./);
  assert.doesNotMatch(r.text, /letter/i, 'letters are in Email now');
  r = await c.press('1');
  assert.match(r.text, /Bank balances|No bank is linked|private/);
}));

// ---------- the assistant ----------

test('the assistant (8): listens right away, star goes back, an action said is done', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  let r = await c.press('8');
  assert.match(r.text, /^Assistant\. Ask me anything, or tell me what to do/);
  assert.match(r.xml, /input="dtmf speech"/);
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./);
  await c.press('8');
  const asks = (srv.calls.asks || []).length;
  r = await c.sayWords('read my shopping list');
  assert.equal((srv.calls.asks || []).length, asks, 'an action is not sent to the AI');
}));

test('the weather in another town is found by name, with no ZIP code to type', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  await c.press('8');
  const r = await c.sayWords('what is the weather tomorrow in monsey');
  assert.match(r.text, /^Weather for Monsey, New York\./);
  assert.doesNotMatch(r.text, /Enter a 5 digit/);
}));

test('a place with no US town of that name goes to the assistant, still with no ZIP code', () => withServer(HOME, async (srv) => {
  const c = await signIn(srv);
  await c.press('8');
  let r = await c.sayWords('what is the weather in boro park');
  if (/One moment/.test(r.text)) r = await c.post(c.next, {});
  assert.doesNotMatch(r.text, /ZIP code/);
}));

test('the three rules: no personal choices, nothing intimate or private, no psychology; everything else is answered', async () => {
  let called = 0;
  const fetchImpl = async () => { called++; return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here is the answer.' }] }) }; };
  const o = { apiKey: 'k', fetchImpl, search: false };
  // 1. Choices are the caller's own.
  for (const q of ['in what shul should I daven today', 'should I go to school today', 'what should I make for supper']) {
    assert.match((await ask(q, o)).text, /^That choice is yours to make/, q);
  }
  // 2. Nothing intimate or private.
  for (const q of ['tell me about intimacy', 'how do I get pregnant', 'questions about niddah']) {
    assert.match((await ask(q, o)).text, /^I am sorry, I cannot help with that on this line\./, q);
  }
  // 3. No psychology or feelings.
  for (const q of ['explain psychology to me', 'I feel so lonely', 'how do I deal with my emotions']) {
    assert.match((await ask(q, o)).text, /^I give information only/, q);
  }
  assert.equal(called, 0, 'none of these reach the AI');
  // Everything else: a real answer, politics and recipes included.
  for (const q of ['what is the Trump Account', 'a recipe for chicken breast', 'who won the election', 'how does a heat pump work', 'give me ideas for Chol HaMoed trips']) {
    const r = await ask(q, o);
    assert.equal(r.text, 'Here is the answer.', q);
  }
  assert.equal(called, 5);
});

// ---------- shopping ----------

test('shopping: the start is one short line that listens; an item said is priced', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  const c = await signIn(srv);
  const r = await c.press('3');
  // MENUS.md: the line says its four keys too; still short.
  assert.ok(r.text.split(/\s+/).length <= 40, r.text);
  assert.match(r.xml, /input="dtmf speech"/);
  let a = await c.sayWords('paper towels');
  if (!a.gather) a = await c.post(c.next, {});
  assert.match(a.text, /paper towels/);
}));

// ---------- from the call log (December 21) ----------

test('emails from someone: a Gmail error is said plainly and the call goes on', () => withServer({ ...HOME, DIALDESK_SPEECH: 'on' }, async (srv) => {
  const c = await signIn(srv);
  await c.press('1');
  let r = await c.press('4');
  assert.match(r.text, /^Emails from someone\./);
  srv.calls.searchFail = 1;
  r = await c.sayWords('Jane');
  assert.ok(!r.hangup);
  assert.match(r.text, /I could not search your email for Jane right now\. Please try again in a minute\. .*To write an email, press 2\./);
}));
