'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startServer, Call, PIN } = require('./sim');
const { findCompany, createSupport, BLOCKED, EXTRA } = require('../src/support');
const { COMPANIES } = require('../src/support-data');

const ENV = { DIALDESK_CONNECT: 'on' };
// Like Twilio: when the other side hangs up, the call goes to the Dial's action.
const afterDial = (r) => r.xml.match(/<Dial[^>]*action="([^"]+)"/)[1].replace(/&amp;/g, '&');

test('the checked company list: every entry has its source page, a date and only real fields', () => {
  for (const c of COMPANIES) {
    if (!c.src) {
      // Ready to fill: nothing claimed until its own page is read.
      assert.ok(!c.last_verified && !c.direct_phone && !c.guest_chat_url && !c.support_email && !c.notes && !c.phone_menu_steps, c.id);
      continue;
    }
    if (c.from_search) { assert.ok(/^https:\/\//.test(c.src) && !c.last_verified && /^[2-9]\d{9}$/.test(c.direct_phone), c.id); continue; }
    assert.ok(/^https:\/\//.test(c.src) && /^\d{4}-\d\d-\d\d$/.test(c.last_verified), c.id);
    assert.ok(!c.direct_phone || /^[2-9]\d{9}$/.test(c.direct_phone), c.id);
    assert.ok(!c.guest_chat_url || /^https:\/\//.test(c.guest_chat_url), c.id);
    assert.ok(!c.support_email || /@/.test(c.support_email), c.id);
  }
  assert.equal(new Set(COMPANIES.map((c) => c.id)).size, COMPANIES.length);
});

test('the longer checked list, when it is here: real numbers, own pages, dates; our list wins', () => {
  for (const c of EXTRA) {
    assert.ok(/^[2-9]\d{9}$/.test(c.direct_phone) && /^https:\/\//.test(c.src) && /^\d{4}-\d\d-\d\d$/.test(c.last_verified) && c.name && c.category && !c.from_search, c.id);
    assert.ok(!/business|agent|emergenc|outage|fraud|tty/i.test(c.category), c.id);
  }
  assert.equal(new Set(EXTRA.map((c) => c.id)).size, EXTRA.length);
  assert.equal(findCompany('delta').id, 'delta');
  assert.equal(findCompany('p s e and g').id, 'pseg');
  if (EXTRA.length) assert.equal(findCompany(EXTRA[0].aliases[0]).id, EXTRA[0].id);
});

test('company names as people say them', () => {
  assert.equal(findCompany('con ed').id, 'coned');
  assert.equal(findCompany('E-ZPass').id, 'ezpassnj');
  assert.equal(findCompany('new york e z pass').id, 'ezpassny');
  assert.equal(findCompany('united airlines').id, 'united');
  assert.equal(findCompany('the united states postal service').id, 'usps');
  assert.equal(findCompany('u p s').id, 'ups');
  assert.equal(findCompany('orange and rockland').id, 'oru');
  assert.equal(findCompany('P S E and G').id, 'pseg');
  assert.equal(findCompany('I want to call PSE&G please').id, 'pseg');
  assert.equal(findCompany('the IRS').id, 'irs');
  assert.equal(findCompany('Fed Ex customer service').id, 'fedex');
  assert.equal(findCompany('New Jersey Natural Gas').id, 'njng');
  assert.equal(findCompany('post office').id, 'usps');
  assert.equal(findCompany('Acme Widgets'), null);
  assert.equal(findCompany('my email'), null);
  assert.ok(BLOCKED.test('my account number is 12345678') && BLOCKED.test('the code is 4 4 1 2 9 9 0 1') && !BLOCKED.test('my bill is too high this month'));
});

test('by phone: a checked company, its line slowly, the call with the gas-leak note, then did it work, and a tip', async () => {
  const srv = await startServer(ENV);
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN);
    let r = await c.press('4');
    assert.match(r.text, /To reach a company by chat, phone or email, without logging in, press 3\./);
    r = await c.press('3');
    r = await c.sayWords('P S E and G');
    assert.match(r.text, /^P S E and G, electric and gas utility\. For a gas leak, leave the building first and call 8 0 0, 8 8 0, 7 7 3 4\. Checked December 17, 2026 on their own website\./);
    assert.match(r.text, /To call their support line, press 2\./);
    assert.doesNotMatch(r.text, /press 1\.|email them/i);
    r = await c.press('5');
    assert.match(r.text, /Phone: 8 0 0, 4 3 6, 7 7 3 4\./);
    r = await c.press('2');
    assert.match(r.xml, /<Dial[^>]*><Number>\+18004367734<\/Number>/);
    c.next = afterDial(r);
    r = await c.silence();
    assert.match(r.text, /Back from P S E and G\. Did you reach a person\? If yes, press 1\. If no, press 2\. To type a better number for them, press 3\./);
    r = await c.press('2');
    assert.match(r.text, /^Thank you\./);
    assert.deepEqual({ ...(await srv.store.get('srstat:pseg')), at: 'x' }, { ok: 0, bad: 1, at: 'x' });
    c.next = afterDial(await c.press('2')); await c.silence();
    r = await c.press('3');
    assert.match(r.text, /Type the better number for P S E and G, 10 digits/);
    r = await c.press('2015550123');
    assert.match(r.text, /saved as a tip on your website, under Services\. It is not used until it is checked/);
    assert.equal((await srv.store.get('srtips')).tips[0].number, '2015550123');
  } finally { await srv.close(); }
});

test('by phone: three "no" answers warn that the number may be out of date', async () => {
  const srv = await startServer(ENV);
  try {
    await srv.store.set('srstat:fedex', { ok: 0, bad: 3, at: '2026-12-17' });
    const c = new Call(srv);
    await c.dial(); c.classic = false; await c.press(PIN); await c.press('4'); await c.press('3');
    const r = await c.sayWords('FedEx');
    assert.match(r.text, /Callers say this number may be out of date\./);
  } finally { await srv.close(); }
});

test('by phone: Medicare offers its no-login chat; an unknown company goes to the web search', async () => {
  const srv = await startServer({ ...ENV, DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat' });
  try {
    const c = new Call(srv);
    await c.dial(); c.classic = false; await c.press(PIN); await c.press('4'); await c.press('3');
    let r = await c.sayWords('Medicare');
    assert.match(r.text, /To chat with them without logging in, press 1\. To call their support line, press 2\./);
    r = await c.press('1');
    assert.match(r.text, /Opening the chat\. Please hold\./);
    const c2 = new Call(srv);
    await c2.dial(); c2.classic = false; await c2.press(PIN); await c2.press('4'); await c2.press('3');
    r = await c2.sayWords('Acme');
    assert.match(r.text, /^I heard Acme\. One moment, I am finding their chat page\. I found a chat page on acme dot com\./);
    // A number from a search is offered, but callers are told to double-check it.
    const c3 = new Call(srv);
    await c3.dial(); c3.classic = false; await c3.press(PIN); await c3.press('4'); await c3.press('3');
    r = await c3.sayWords('Verizon');
    assert.match(r.text, /Verizon, phone and internet\. This is their wireless line\. This number is from a search, not checked on their own website\. Please double-check it\./);
    assert.doesNotMatch(r.text, /Checked/);
    r = await c3.press('5');
    assert.match(r.text, /8 0 0, 9 2 2, 0 2 0 4.*From a search, please double-check\./);
    // Misheard or misspelled name: asks first.
    const c5 = new Call(srv);
    await c5.dial(); c5.classic = false; await c5.press(PIN); await c5.press('4'); await c5.press('3');
    r = await c5.sayWords('Verison');
    assert.match(r.text, /^Did you mean Verizon\? If yes, press 1\. If no, press 2\./);
    r = await c5.press('1');
    assert.match(r.text, /Verizon, phone and internet\./);
    // JCP&L: its checked Customer Care line, with the outage line in the note.
    const c4 = new Call(srv);
    await c4.dial(); c4.classic = false; await c4.press(PIN); await c4.press('4'); await c4.press('3');
    r = await c4.sayWords('Jersey Central Power and Light');
    assert.match(r.text, /J C P and L, electric utility\. This is their Customer Care Center\. To report a power outage, call 8 8 8, 5 4 4, 4 8 7 7\./);
    // Amazon: only a directory number exists, so it stays unfilled.
    const c6 = new Call(srv);
    await c6.dial(); c6.classic = false; await c6.press(PIN); await c6.press('4'); await c6.press('3');
    r = await c6.sayWords('Amazon');
    assert.match(r.text, /I do not have checked routes for Amazon yet/);
  } finally { await srv.close(); }
});

test('email from the caller\'s own Gmail: read back, sent only after 1, never with a code or card number', async () => {
  const fake = { id: 'zz-test', name: 'Test Co', aliases: [], category: 'test', guest_chat_url: '', direct_phone: '', phone_menu_steps: '', support_email: 'help@test.example', callback: 'Ask for a callback on their website', notes: '', last_verified: '2026-12-17', src: 'https://test.example' };
  COMPANIES.push(fake);
  try {
    const sent = []; const kv = new Map();
    const ctx = {
      menu: (s, text) => ({ s, text }),
      store: { get: async (k) => kv.get(k), set: async (k, v) => { kv.set(k, v); } },
      sendEmail: async (...a) => { sent.push(a); },
      canChat: () => false, canCall: () => true, canEmail: () => true,
      back: (s) => ({ s, text: 'back' }), today: () => '2026-12-17',
    };
    const sup = createSupport();
    let r = await sup.key({ s: 'sr', c: 'CA1' }, ctx, '', 'Test Co');
    assert.match(r.text, /To email them from your Gmail, press 3\. To hear how to ask for a callback, press 4\./);
    r = await sup.key(r.s, ctx, '4', '');
    assert.match(r.text, /^Ask for a callback on their website\./);
    r = await sup.key(r.s, ctx, '3', '');
    r = await sup.key(r.s, ctx, '', 'my card number is 4111 1111 1111 1111');
    assert.match(r.text, /I do not send passwords, PINs, codes, or card or account numbers\. Nothing was sent/);
    r = await sup.key(r.s, ctx, '', 'This is Sara Cohen. My package never came. Please call me back.');
    assert.match(r.text, /Your message to Test Co: This is Sara Cohen\..*To send it from your Gmail, press 1\./);
    assert.equal(sent.length, 0);
    r = await sup.key(r.s, ctx, '1', '');
    assert.match(r.text, /^Sent to Test Co\. Their answer will come to your email, under key 1/);
    assert.equal(sent[0][0], 'help@test.example');
    assert.match(sent[0][2], /My package never came/);
  } finally { COMPANIES.pop(); }
});


test('by phone: "yes", "um" or "thank you" is not a company name; it asks again (Calls, 4, then 3)', async () => {
  const srv = await startServer(ENV);
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN); await c.press('4');
    let r = await c.press('3');
    assert.match(r.text, /Say the company/);
    for (const said of ['yes', 'um', 'thank you', 'Um.', 'okay thanks']) {
      r = await c.sayWords(said);
      assert.match(r.text, /^I did not catch the name\. Contact a company, without logging in\. Say the company/, said);
      assert.doesNotMatch(r.text, /checked routes/, said);
    }
    r = await c.sayWords('FedEx');
    assert.match(r.text, /FedEx/);
  } finally { await srv.close(); }
});
