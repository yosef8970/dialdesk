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
        if (m) assert.ok(m[1].split(',').length <= (/zmanim|minyan|Mincha|shul/i.test(h.text) ? 60 : 50), `${keys}: ${m[1].split(',').length} hints: ${h.text.slice(0, 60)}`);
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

// ---- Owner, Dec 24 (second message) ----

test('email: "did <company> send me an email today?" is answered, in every usual wording, never the Email menu', { timeout: 120000 }, async () => {
  const NOT_A_MENU = /^Email\.|You have (more than )?\d+ new email|To write an email, press 2/;
  for (const w of ['did American Express send me an email today?', 'Did American Express send me email today', 'did american express send me a mail today', 'did american express send me something today', 'did american express write to me today', 'any american express emails today', 'when was the last time american express emailed me']) {
    const r = rules(w);
    assert.ok(r.do === 'mailq' || r.do === 'mailfrom', `${w}: ${JSON.stringify(r)}`);
    if (r.do === 'mailq') assert.match(r.name, /^american express$/i, w);
  }
  const srv = await startServer(HOME, NOW);
  try {
    for (const w of ['did Jane send me an email today?', 'any Jane emails today', 'did Jane send me something today']) {
      const { c } = await at(srv, []);
      const r = await c.sayWords(w, 0.55);
      assert.match(r.text, /^(Yes\. (One email|(More than )?\d+ emails) from Jane today|No\. I did not find an email from Jane today|No email from Jane today\.|Not today\. The last one from Jane)/, `${w}: ${r.text.slice(0, 120)}`);
      assert.doesNotMatch(r.text, NOT_A_MENU);
    }
  } finally { await srv.close(); }
});

test('packages: the list says what each package is and its key; a package says all its choices, none hidden behind 0', () => {
  const pk = require('../src/packages');
  const p = { from: 'Amazon', item: 'Desk lamp', status: 'Out for delivery', rank: 4, when: 'today' };
  assert.equal(pk.shortPackage(p, 1), 'For Desk lamp, from Amazon, out for delivery, expected today, press 1.');
  assert.equal(pk.shortPackage({ from: 'Target', status: 'Delivered', rank: 5, when: 'Monday' }, 2), 'For the package from Target, delivered Monday, press 2.');
  const d = pk.detect({ id: 'x', from: 'Amazon', subject: 'Your Amazon order of "Kids winter boots" has shipped', text: 'Arriving Tuesday. Track: 1Z999AA10123456784', links: [] });
  assert.equal(d.item, 'Kids winter boots');
});

test('shopping: an item gives choices, never one brand picked; "the cheapest", "most popular", "good quality but not too expensive" sort them', { timeout: 120000 }, async () => {
  const srv = await startServer({ ...HOME, ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake' }, NOW);
  try {
    const { c } = await at(srv, ['3']);
    let r = await c.sayWords('paper towels', 0.8);
    assert.match(r.text, /Paper towels: I found 3 choices\. Best value first\. For Great Value Paper Towels 6 rolls, .* press 1\. For .* press 2\. For .* press 3\./);
    assert.doesNotMatch(r.text, /holder/i, 'a paper towel holder is not paper towels');
    assert.match(r.text, /the cheapest, the most popular, the best rated, or good quality but not too expensive/);
    r = await c.sayWords('the most popular', 0.7);
    assert.match(r.text, /The most popular first\. For Bounty Paper Towels 12 rolls, .*9000 reviews, press 1\./);
    r = await c.sayWords('the cheapest', 0.7);
    assert.match(r.text, /The cheapest first, by the price of each piece\. For Great Value Paper Towels 6 rolls, 8 dollars and 99 cents at Walmart, press 1\./);
    r = await c.press('3');
    assert.match(r.text, /^Bounty Paper Towels 12 rolls: .*To add it to your list, press 1\. To order it now, press 2\. To hear the other choices, press 9\./);
    r = await c.press('1');
    assert.match(r.text, /^Added Bounty Paper Towels 12 rolls to your list\./);
    const list = (await srv.store.get('list')) || { items: [] };
    assert.ok(list.items.some((i) => /paper towels/i.test(i.name) && /bounty/i.test(`${i.brand} ${i.details}`)), 'the choice picked is what is added');
    // Said with the item at once.
    const { c: c2 } = await at(srv, ['3']);
    r = await c2.sayWords('good quality but not too expensive paper towels', 0.6);
    assert.match(r.text, /Good quality at a good price first/);
    assert.doesNotMatch(r.text, /checking prices for good quality/);
  } finally { await srv.close(); }
});

test('speech hints: no screen ever sends more than 60 (Deepgram nova-3 takes a short list); minyan screens keep the prayer words', () => {
  const T = require('../src/twiml');
  const names = Array.from({ length: 120 }, (_, i) => 'Congregation ' + i).join(',');
  const heb = T.gather('x', { input: 'dtmf speech', hints: names, hebrew: true }).match(/hints="([^"]*)"/)[1].split(',');
  assert.ok(heb.length <= 60, String(heb.length));
  for (const w of ['Shacharis', 'Mincha', 'Maariv', 'Zmanim', 'Shkia']) assert.ok(heb.includes(w), w);
  const plain = T.gather('x', { input: 'dtmf speech', hints: names }).match(/hints="([^"]*)"/)[1].split(',');
  assert.ok(plain.length <= 50);
});
