'use strict';
// The decency filter: nothing sexual or immodest (and no gambling,
// psychics or drug shops) is read out, found or dialed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { badName, badPlace, badText, badNumber } = require('../src/decency');
const { createMaps } = require('../src/maps');
const { hideIndecent } = require('../src/gmail');
const { ask } = require('../src/ask');
const { startServer, Call, PIN, msg } = require('./sim');

test('names: indecent places are caught, ordinary ones are not', () => {
  for (const n of ["Spearmint Rhino Gentlemen's Club", 'Adult Toys Plus', 'Golden Nugget Casino', 'Tarot by Ana', 'Asian Massage Spa', 'XXX Video', 'Escort Service NJ', 'Hookah Lounge', 'Smoke Shop 24', 'Cannabis Dispensary']) assert.ok(badName(n), n);
  for (const n of ['Sussex County Taxi', 'Essex Pharmacy', 'Middlesex Hospital', 'Adult Day Care of Lakewood', 'Lakewood Strip Mall Pizza', 'Massage Envy', 'ShopRite', 'Kosher Experience', 'Lakewood Medical Center', 'Bais Medrash']) assert.ok(!badName(n), n);
  assert.ok(badPlace({ name: 'Club X', kind: 'Night club' }));
  assert.ok(!badPlace({ name: 'Gourmet Glatt', kind: 'Grocery store' }));
  assert.ok(badText('find me an escort'));
  assert.ok(!badText('what time is mincha in Lakewood'));
  assert.ok(!badText('the final scores of the game'));
});

test('numbers: premium, emergency and costly island numbers are never dialed', () => {
  for (const n of ['9005551234', '9765551234', '7329761234', '8095551234', '8765551234', '2845551234', '5555551234', '123', '0001234567']) assert.ok(badNumber(n), n);
  for (const n of ['7322345678', '8008648331', '2125550199', '7874561234']) assert.ok(!badNumber(n), n);
});

test('maps: indecent searches find nothing and indecent places are dropped', async () => {
  const places = { a: { name: 'Lakewood Pharmacy', kind: 'Pharmacy' }, b: { name: 'Pink Pony Gentlemens Club', kind: 'Bar' }, c: { name: 'Lucky Casino', kind: 'Casino' } };
  const searched = [];
  const provider = {
    search: async (text) => { searched.push(text); return ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc']; },
    details: async (id) => places[id[0]],
  };
  const logs = [];
  const m = createMaps({ provider, log: (e, d) => logs.push([e, d]) });
  const found = await m.lookup('pharmacy');
  assert.deepEqual(found.map((f) => f.name), ['Lakewood Pharmacy']);
  assert.deepEqual(await m.lookup('strip club'), []);
  assert.ok(!searched.includes('strip club'), 'an indecent search never reaches Google');
  assert.ok(logs.some(([e]) => e === 'decency'));
});

test('ask anything: indecent questions and answers are refused', async () => {
  let called = 0;
  const fetchImpl = async () => { called++; return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'Here is a list of strip clubs near you.' }], stop_reason: 'end_turn' }) }; };
  let r = await ask('where is the nearest escort service', { apiKey: 'sk-ant-test', fetchImpl });
  assert.equal(r.blocked, true);
  assert.equal(called, 0);
  r = await ask('where can I go tonight', { apiKey: 'sk-ant-test', fetchImpl });
  assert.equal(r.blocked, true, 'an indecent answer is not read out');
});

test('email: an indecent email is hidden, an ordinary one is not', () => {
  const m = hideIndecent({ id: 'x1', from: 'Spam', subject: 'Hot singles want to hook up', text: 'click', attachments: ['a.jpg'] });
  assert.equal(m.hidden, true);
  assert.equal(m.subject, 'a message that may not be appropriate');
  assert.deepEqual(m.attachments, []);
  const ok = hideIndecent({ id: 'x2', from: 'Jane', subject: 'Dinner Friday', text: 'See you at 7', attachments: [] });
  assert.equal(ok.hidden, undefined);
});

test('by phone: the email list never reads an indecent subject; phone finder refuses indecent names', async () => {
  const mailbox = [
    msg('m0000001', { from: 'Jane Doe <jane@example.com>', subject: 'Dinner Friday', body: 'Are we still on?' }),
    msg('m0000002', { from: 'Spammer <x@spam.example>', subject: 'XXX videos for you', body: 'click here' }),
  ];
  const srv = await startServer({ GOOGLE_MAPS_KEY: 'fake-maps-key' }, { mailbox });
  try {
    const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN);
    await c.press('1');
    let r = await c.press('1');
    assert.match(r.text, /Dinner Friday/);
    assert.match(r.text, /a message that may not be appropriate/);
    assert.ok(!/XXX/i.test(r.text));
    await c.press('*'); await c.press('*'); await c.press('*');
    await c.press('4');
    await c.press('1');
    r = await c.sayWords('strip club in Lakewood');
    // On the calling screen: the one short answer (owner, Part 9c).
    assert.match(r.text, /^(I heard strip club in Lakewood\. )?Dialjet can't call that line\./);
    assert.doesNotMatch(r.xml, /<Dial/);
  } finally { await srv.close(); }
});

test('packages: insurance payments and airline emails are not packages', () => {
  const { detect } = require('../src/packages');
  const m = (from, subject, text) => ({ id: 'x', from, subject, text, date: 1 });
  assert.equal(detect(m('Progressive', 'Payment Confirmation', 'Your payment is on its way to us. Thank you. Policy 123456789012.')), null);
  assert.equal(detect(m('Delta Air Lines', 'Your trip is on its way', 'Check in now for your flight.')), null);
  assert.ok(detect(m('Staples', 'Your order has shipped', 'Arriving tomorrow.')));
  assert.ok(detect(m('Amazon', 'Order update', 'Shipped with UPS 1Z999AA10123456784')));
});

test('store: lists and numbers are saved as objects, the way Sync needs', async () => {
  const { createMemoryStore, wrap, unwrap } = require('../src/shop/store');
  const st = createMemoryStore();
  await st.set('book', [{ name: 'A' }]);
  await st.set('count', 3);
  assert.deepEqual(await st.get('book'), [{ name: 'A' }]);
  assert.equal(await st.get('count'), 3);
  assert.deepEqual(st.m.get('book'), { _v: [{ name: 'A' }] });
  assert.deepEqual(unwrap(wrap({ a: 1 })), { a: 1 });
});

test('stores: only kosher food places; small clothing stores only if Jewish or a chain', () => {
  const { communityOk } = require('../src/maps');
  const p = (name, kind) => ({ name, kind });
  assert.ok(communityOk(p('Kosher Experience', 'Restaurant'), false));
  assert.ok(communityOk(p('Pizza Plus', 'Pizza restaurant'), true), 'Google returned it for a kosher search');
  assert.ok(!communityOk(p('Pizza Plus', 'Pizza restaurant'), false), 'no sign of kosher');
  assert.ok(!communityOk(p("McDonald's", 'Fast food restaurant'), true));
  assert.ok(!communityOk(p('Joe Kosher-Style Deli', 'Deli'), true));
  assert.ok(!communityOk(p('Smokehouse BBQ', 'Barbecue restaurant'), true));
  assert.ok(communityOk(p('ShopRite of Lakewood', 'Grocery store'), false), 'grocery stores are not filtered');
  assert.ok(communityOk(p("Kohl's", 'Department store'), false));
  assert.ok(communityOk(p('Old Navy', 'Clothing store'), false));
  assert.ok(communityOk(p('Tznius Boutique', 'Clothing store'), false));
  assert.ok(!communityOk(p("Maria's Fashion", 'Clothing store'), false));
  assert.ok(communityOk(p('CVS Pharmacy', 'Pharmacy'), false));
});
