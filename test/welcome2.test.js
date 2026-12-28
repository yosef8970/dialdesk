'use strict';
// Owner's Dialjet plan, Parts A and C: welcome routes (A1, A2), spoken words
// on keypad menus (A5), and direct answers (C1). All fakes, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

const HOME = { DIALDESK_CONNECT: 'on', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood' };
const NOW = { now: () => Date.parse('2026-12-10T19:00:00Z') };

async function welcome(srv, words) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial(); await c.press(PIN);
  return { c, r: await c.sayWords(words) };
}

test('A1/A2: chat and contact use the checked company list; money and orders route right', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await welcome(srv, 'chat with Snapfish');
    assert.match(r.text, /^Snapfish, photo prints/);
    assert.doesNotMatch(r.text, /acme/i);
    ({ r } = await welcome(srv, 'contact Verizon'));
    assert.match(r.text, /Verizon, phone and internet/);
    assert.doesNotMatch(r.text, /address book/i);
    ({ r } = await welcome(srv, 'bank balance'));
    assert.match(r.text, /^No bank is linked yet\. To link one, open your Dialjet website, Money, Banks and budget, and click Link a bank\. Money\./);
    ({ r } = await welcome(srv, 'how much did I spend on groceries'));
    assert.match(r.text, /Money\./);
    assert.doesNotMatch(r.text, /alerts/i);
    ({ r } = await welcome(srv, 'order paper towels'));
    assert.match(r.text, /^One moment, I am checking prices for paper towels/);
    assert.doesNotMatch(r.text, /Add paper towels to your list\?/);
    ({ r } = await welcome(srv, 'add paper towels to my list'));
    assert.match(r.text, /Add paper towels to your list\?/);
  } finally { await srv.close(); }
});

test('A5: spoken words on keypad menus', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    for (const [keys, word, want] of [
      [['4'], 'repeat', /^Calls and contacts\./],
      [['4', '4'], 'what', /^Address book\./],
      [['2', '3'], 'huh', /^Call a car or taxi\./],
      [['7'], 'cancel', /^Main menu\./],
      [['4', '4'], 'stop', /^Calls and contacts\./],
      [['2', '2'], 'main menu', /^Main menu\./],
      [['4', '4'], 'purple', /^I did not catch that\. Address book\./],
    ]) {
      const c = new Call(srv); c.classic = false; c.autoStepUp = false;
      await c.dial(); await c.press(PIN);
      for (const k of keys) await c.press(k);
      const r = await c.sayWords(word);
      assert.match(r.text, want, `${keys.join(' ')} "${word}": ${r.text}`);
      assert.doesNotMatch(r.text, /That key is not an option/, `${keys.join(' ')} "${word}"`);
    }
  } finally { await srv.close(); }
});

test('C1: email questions, one rate, orders and packages, a person with no number', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await welcome(srv, 'what did Jane write');
    assert.match(r.text, /^Jane's last email came .+, subject: Dinner Friday\. To hear emails from Jane, press 1\./);
    ({ r } = await welcome(srv, 'how many emails this week'));
    assert.match(r.text, /^You have \d+ emails? this week\. Most are from /);
    ({ r } = await welcome(srv, 'any bank emails'));
    assert.match(r.text, /^Emails from banks: no messages\./);
    ({ r } = await welcome(srv, 'any bills in my email'));
    assert.match(r.text, /^Bills in your email\. 1 message/);
    ({ r } = await welcome(srv, 'dollar to shekel'));
    assert.match(r.text, /^One U S dollar buys [\d.]+ Israeli shekels\./);
    assert.doesNotMatch(r.text, /S and P|euros/);
    // No orders placed here: the packages in the email are checked.
    ({ r } = await welcome(srv, 'where is my order'));
    assert.match(r.text, /^One moment, I am checking your email for packages\./);
    // With an order placed here: the one screen for orders and packages.
    await srv.store.set('orders', [{ id: 'o1', store: 'walmart', items: [{ name: 'milk', qty: 1 }], total: 3, at: 1 }]);
    ({ r } = await welcome(srv, 'where is my order'));
    assert.match(r.text, /^My orders and packages\./);
    assert.match(r.text, /packages from your email, press 3/);
    const x = await welcome(srv, 'call Jane');
    assert.match(x.r.text, /^Dialjet can call businesses by name\. To call a person, please dial them from your own phone\./);
    assert.ok(!x.r.dial, 'nothing is dialed from the welcome');
  } finally { await srv.close(); }
});

// Part E: a word said wrong is reported from the phone; the test line says
// the Hebrew words so the owner can listen.
test('E: "that word was wrong" saves the line for the website; "pronunciation test" reads the words', { timeout: 120000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial(); await c.press(PIN);
    await c.press('6');
    let r = await c.sayWords('that word was wrong');
    assert.match(r.text, /^Thanks, I saved that line\. You can fix the word on your website, under Settings, Pronunciation\. Minyan and zmanim/);
    const saved = await require('../src/hebrew-words').loadReports(srv.store);
    assert.equal(saved.length, 1);
    assert.match(saved[0].line || saved[0].text || JSON.stringify(saved[0]), /Minyan and zmanim/);
    const t = new Call(srv); t.classic = false; t.autoStepUp = false;
    await t.dial(); await t.press(PIN);
    r = await t.sayWords('pronunciation test');
    assert.match(r.text, /Kehillas Yaakov/);
    assert.match(r.text, /Email, 1\./, 'the main menu keys follow');
  } finally { await srv.close(); }
});

test('10: "Mincha near my office in Monsey" reads the workplace Mincha list with its date; no town asks for one', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await welcome(srv, 'mincha near my office in monsey');
    assert.match(r.text, /^Workplace Mincha minyanim near Monsey, from a list of [A-Z][a-z]+ \d{1,2}, 20\d\d: .+Mincha at \d{1,2}:\d\d.+please confirm before you go\./);
    ({ r } = await welcome(srv, 'is there a mincha near my office'));
    assert.match(r.text, /Say the town, for example: Mincha near my office in Monsey\./);
    ({ r } = await welcome(srv, 'mincha near my office in chicago'));
    assert.match(r.text, /I do not have a workplace Mincha list for Chicago\./);
  } finally { await srv.close(); }
});

test('owner, Dec 28: "call Shoe Palace" (a store on the community lists) is a business, not a person; "call Jayne" is still a person', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { r } = await welcome(srv, 'call Shoe Palace');
    assert.doesNotMatch(r.text, /To call a person, please dial them/);
    assert.doesNotMatch(r.xml || '', /<Dial/);
    ({ r } = await welcome(srv, 'call Jayne'));
    assert.match(r.text, /To call a person, please dial them/);
  } finally { await srv.close(); }
});

test('a minyan question on the phone-finder screen goes to the minyan finder', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    let { c, r } = await welcome(srv, 'find the phone number for ShopRite');
    r = await c.sayWords('Are there any minyanim in Jackson still tonight?');
    assert.match(r.text, /minyan/i);
    assert.doesNotMatch(r.text, /phone number for (?:are there|minyanim)/i);
  } finally { await srv.close(); }
});

test('item 5c: "pharmacy in Airmont" is centered on Airmont, not home', { timeout: 60000 }, async () => {
  const srv = await startServer(HOME, NOW);
  try {
    const { r } = await welcome(srv, 'pharmacy in Airmont');
    assert.match(r.text, /near airmont\b/i);
    assert.doesNotMatch(r.text, /near home/i);
  } finally { await srv.close(); }
});
