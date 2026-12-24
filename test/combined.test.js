'use strict';
// The owner's combined message (Dec 24): listening (A), answers (B).
// Made-up names and companies only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules } = require('../src/intent');
const money = require('../src/connectors/plaid/money');

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-10T19:00:00Z') };
async function at(srv, keys) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  let r = c.last;
  for (const k of keys) r = await c.press(k);
  return { c, r };
}

test('A1: after "no" to "Did you say", and after the same thing again, the next screen listens for speech', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { c } = await at(srv, ['4', '2']);
    let r = await c.sayWords('Verizon', 0.15);
    assert.match(r.text, /^Did you say Verizon\?/);
    r = await c.sayWords('no', 0.9);
    assert.match(r.gather.input, /speech/, r.text);
    r = await c.sayWords('Verizon', 0.9);
    assert.match(r.gather.input, /speech/, r.text);
  } finally { await srv.close(); }
});

test('A1: every one-key menu listens; typed numbers stay keys only; the test phone refuses speech on a keys-only screen', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const keys of [['1'], ['2'], ['3'], ['4'], ['5'], ['6'], ['7'], ['0'], ['9']]) {
      const { r } = await at(srv, keys);
      if (r.gather && Number(r.gather.numDigits || 1) === 1) assert.match(r.gather.input || '', /speech/, `${keys}: ${r.text.slice(0, 80)}`);
    }
    const c = new Call(srv); c.classic = false; await c.dial();
    await assert.rejects(c.sayWords('hello'), /keys-only/);
  } finally { await srv.close(); }
});

test('A2: usual mishearings are understood before anything else', () => {
  const want = {
    male: 'email', 'check my male': 'email', 'read my male': 'email', 'any new males': 'email',
    'chopping list': 'list', 'my chopping list': 'list',
    'men cha': 'minyan', 'when is men cha': 'minyan',
    'the man him': 'zmanim', 'zman him': 'zmanim',
    packeges: 'packages', 'where is my packige': 'packages', zmonim: 'zmanim',
  };
  for (const [w, d] of Object.entries(want)) assert.equal(rules(w).do, d, w);
  // Plain words are not bent into menu words.
  for (const w of ['i like turtles', 'tell me a joke']) assert.equal(rules(w).do, 'ask', w);
});

test('A3: a cut-off sentence asks to finish it, never guesses', { timeout: 60000 }, async () => {
  for (const w of ['when is', 'how much did I', 'add', 'call', 'find', 'when is the']) assert.equal(rules(w).do, 'unfinished', w);
  const srv = await startServer(HOME, NOW);
  try {
    for (const [w, line] of [['when is', /^When is what\? For example, when is mincha, or when is my package coming\./], ['how much did I', /^How much did you what\?/], ['add', /^Add what\? For example, add milk to my list\./]]) {
      const { c } = await at(srv, []);
      const r = await c.sayWords(w, 0.8);
      assert.match(r.text, line, w);
      assert.doesNotMatch(r.text, /weather|What about/i);
      assert.match(r.gather.input, /speech/);
    }
  } finally { await srv.close(); }
});

test('A4: at most 50 speech hints a screen; minyan and zmanim screens add only the Hebrew words', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const keys of [[], ['6'], ['3'], ['1'], ['4', '1'], ['5']]) {
      const { c } = await at(srv, keys);
      for (const h of c.history) {
        const m = h.xml.match(/hints="([^"]*)"/);
        if (m) assert.ok(m[1].split(',').length <= (/zmanim|minyan|Mincha|shul/i.test(h.text) ? 200 : 50), `${keys}: ${m[1].split(',').length} hints: ${h.text.slice(0, 60)}`);
      }
    }
  } finally { await srv.close(); }
});

test('B1: "when is mincha in Lakewood" uses Lakewood, at the welcome and inside the minyan finder', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const keys of [[], ['6']]) {
      const { c } = await at(srv, keys);
      const r = await c.sayWords('when is mincha in Lakewood', 0.8);
      assert.match(r.text, /^Mincha, near lakewood\./i, `${keys}: ${r.text.slice(0, 120)}`);
      assert.doesNotMatch(r.text, /Say a shul's name, or a city/);
    }
  } finally { await srv.close(); }
});

test('B2: a bill question reads the bills, never a store price', async () => {
  for (const w of ['how much is my electric bill', 'when is my Verizon bill due', 'how much do I owe PSE&G', 'my bills']) assert.equal(rules(w).do, 'bill', w);
  assert.equal(rules('how much do I owe on my credit cards').do, 'balance', 'card balances stay on the bank page');
  assert.equal(rules('how much are paper towels').do, 'bestprice');
  const now = Date.parse('2026-12-24T15:00:00Z');
  const al = [{ k: 'bills', b: { co: 'PSE&G', a: 8412, due: '2027-01-05' }, d: now - 86400000 }, { k: 'bills', b: { co: 'Verizon', a: 6500, due: '2026-12-28', auto: true }, d: now - 86400000 }];
  assert.equal(money.billAnswer('electric', al, now).text.trim(), 'Your PSE&G bill is 84 dollars and 12 cents, due Tuesday, January 5.');
  assert.match(money.billAnswer('p s e and g', al, now).text, /^Your PSE&G bill/);
  assert.match(money.billAnswer('phone', al, now).text, /^Your Verizon bill is 65 dollars, due Monday, December 28, on autopay\./);
  assert.match(money.billAnswer('electric', [], now, { sites: [{ co: 'Shoreline Power', a: 10233, due: '2027-01-02' }] }).text, /^Your Shoreline Power bill is 102 dollars and 33 cents/);
  assert.match(money.billAnswer('water', al, now).text, /^I did not find a water bill/);
});

test('B4: questions on any menu are answered, at real-sounding confidence (0.3 to 0.95)', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const [keys, w, conf, want] of [
      [['5'], 'what is the weather tomorrow', 0.62, /^Weather/],
      [['3'], 'when is shkia', 0.48, /shkia/i],
      [['4'], 'how much is my electric bill', 0.81, /electric bill/i],
      [['6'], 'check my male', 0.33, /email/i],
      [['1'], 'whats on my shopping list', 0.95, /list/i],
    ]) {
      const { c } = await at(srv, keys);
      const r = await c.sayWords(w, conf);
      assert.match(r.text, want, `${keys} "${w}": ${r.text.slice(0, 140)}`);
      assert.doesNotMatch(r.text, /That key is not an option/);
    }
  } finally { await srv.close(); }
});
