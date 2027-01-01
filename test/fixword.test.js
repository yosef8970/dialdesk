'use strict';
// One word fixed (owner, Jan 1), and questions about products and companies.
const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/fixword');
const P = require('../src/products');
const { startServer, Call, PIN } = require('./sim');
const ENV = { DIALDESK_SPEECH: 'on', DIALDESK_SHOP_SPEECH: 'on', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood' };
async function calls(list) { const srv = await startServer(ENV, { now: () => Date.parse('2026-12-17T17:00:00Z') }); try { await list(async () => { const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN); return c; }); } finally { await srv.close(); } }

test('the word he means is found by its sound, or by its name', () => {
  const last = 'how much are members size 4 at walmart'; const want = 'how much are pampers size 4 at walmart';
  for (const s of ['pampers', 'no, pampers', 'I said pampers', 'not members, pampers', 'not members pampers', 'pampers, not members', 'change members to pampers', "it's not members it's pampers", 'instead of members I said pampers', 'the members should be pampers']) assert.equal(F.fix(last, s).text, want, s);
  assert.equal(F.fix('when is mincha in makewood', 'lakewood').text, 'when is mincha in lakewood');
  assert.equal(F.fix('price of hug ease', 'huggies').text, 'price of huggies');
});
test('a new request is never taken for a correction, and an unclear one is asked', () => {
  for (const s of ['weather', 'call Moishy', 'yes', 'goodbye', 'money', 'read my email', 'what time is it']) assert.equal(F.fix('how much are members at walmart', s), null, s);
  assert.equal(F.fix('how much are members', 'no, challah').ask, 'which');
  assert.equal(F.fix('how much are members', 'I did not say members').ask, 'what');
  assert.equal(F.put('how much are members', 'members', 'challah').text, 'how much are challah');
});
test('a hundred thousand made-up mishearings: none mended wrong', () => {
  const r = require('../scripts/fix-million').run(25000, 77, 5);
  assert.equal(r.wrong, 0, r.bad.join('\n'));
  assert.ok(r.right / r.n > 0.9, String(r.right / r.n));
  assert.ok(r.negOk / r.neg > 0.999);
});
test('on a call: the word alone, "no", and star right after his words are said back', async () => calls(async (dial) => {
  let c = await dial(); let r;
  r = await c.sayWords('how much are members');
  assert.match(r.text, /If that is not what you meant, press star/);
  r = await c.sayWords('pampers');
  assert.match(r.text, /I changed members to pampers/); assert.match(r.text, /prices for pampers/);
  c = await dial();
  r = await c.sayWords('how much are members'); r = await c.press('*');
  assert.match(r.text, /Which word is wrong/);
  r = await c.sayWords('pampers'); assert.match(r.text, /prices for pampers/);
  c = await dial();
  r = await c.sayWords('how much are members'); r = await c.sayWords('no, challah');
  assert.match(r.text, /Which word should be challah/);
  r = await c.sayWords('members'); assert.match(r.text, /prices for challah/);
  c = await dial();
  r = await c.sayWords('when is shkia in makewood', 0.3);
  assert.match(r.text, /I heard: when is shkia in makewood\. If that is not what you meant, press star/);
  // Sure of the words: nothing more is asked.
  c = await dial();
  r = await c.sayWords('how much are paper towels', 0.9);
  assert.doesNotMatch(r.text, /press star\. One|not what you meant/);
}));
test('product questions: the right thing about the right brand', () => {
  const q = (t) => { const r = P.read(t); return r && [r.ask, r.brand && r.brand.name, r.item].join('|'); };
  assert.equal(q('what sizes does Pampers come in'), 'sizes|Pampers|');
  assert.equal(q('who makes Tide'), 'who|Tide|');
  assert.equal(q('when did Heinz start'), 'when|Heinz|');
  const c = P.read('compare Heinz and Hunts ketchup');
  assert.deepEqual([c.a.brand.name, c.a.item, c.b.brand.name, c.b.item], ['Heinz', 'ketchup', "Hunt's", 'ketchup']);
  assert.match(P.facts(P.read('who makes pampers')), /Procter and Gamble/);
  assert.match(P.facts(P.read('when did heinz start')), /1869/);
  for (const t of ['what is the weather', 'how much is milk', 'who is the rav in lakewood', 'compare prices for head and shoulders', 'what is my balance', 'when is mincha']) assert.equal(P.read(t), null, t);
  const r = require('../scripts/product-million').run(20000, 5, 3);
  assert.ok(r.ok / r.n > 0.99, String(r.ok / r.n));
});
test('nothing on file says a product is kosher, and nothing improper is in it', () => {
  const { badText } = require('../src/decency');
  for (const r of require('../src/brands-data').brands) { assert.doesNotMatch(String(r[1] || ''), /kosher/i); assert.ok(!badText([r[0], r[1]].join(' ')), r.join('|')); }
});
test('sizes, the most popular and two brands come from the stores', async () => {
  const { createShopPhone } = require('../src/shop/phone');
  const row = (t, b, p, n, s) => ({ t, b, s, n, offers: [{ r: 'walmart', p, t, q: 1 }] });
  const shop = { priceOne: async () => null, priceChoices: async (name, x) => {
    const all = [row('Heinz Ketchup, 38 oz', 'Heinz', 498, 2000, 4.8), row("Hunt's Ketchup, 38 oz", "Hunt's", 398, 900, 4.5), row('Pampers Diapers Size 4, 120 Count', 'Pampers', 4500, 50, 4.7), row('Pampers Diapers Size 5, 100 Count', 'Pampers', 4500, 40, 4.7)];
    return { name, choices: all.filter((r) => (x.brand ? r.b === x.brand : r.t.toLowerCase().includes(name.toLowerCase()))) };
  } };
  const ph = createShopPhone({ shop });
  const ctx = { menu: (st, t) => t, speak: (st, t) => t, url: () => 'u', log() {} };
  const ask = (pq) => ph.render({ s: 'shpq', pq }, ctx, ctx);
  assert.match(await ask('what sizes does pampers come in'), /size 4 and 5/);
  const c = await ask('compare heinz and hunts ketchup');
  assert.match(c, /4 dollars and 98 cents/); assert.match(c, /For the same size, 38 ounce\w*, Hunt's ketchup costs less/);
  assert.match(await ask('which brand of ketchup is the most popular'), /first, Heinz, 2000 reviews/);
});
test('recalls: the item is heard, and nothing found is never "safe"', async () => {
  const R = require('../src/recalls');
  assert.equal(R.read('is there a recall on strollers'), 'strollers');
  assert.equal(R.read('was the graco car seat recalled'), 'graco car seat');
  assert.equal(R.read('recall my last email'), '');
  assert.ok(R.latest('any recalls')); assert.ok(!R.latest('is there a recall on hummus'));
  const ok = (x, status = 200) => ({ ok: status < 400, status, json: async () => x });
  const r = await R.find('strollers', { fetchImpl: async (u) => (/saferproducts/.test(u) ? ok([{ RecallDate: '2026-07-23T00:00:00', Title: 'Acme Recalls Strollers Due to Fall Hazard' }]) : ok({}, 404)) });
  assert.match(R.say('strollers', r), /one recall for strollers.*July 23, 2026: Acme Recalls Strollers/);
  const none = R.say('strollers', await R.find('strollers', { fetchImpl: async (u) => (/saferproducts/.test(u) ? ok([]) : ok({}, 404)) }));
  assert.match(none, /did not find/); assert.match(none, /does not mean there is none/); assert.doesNotMatch(none, /\bsafe\b/);
  assert.match(R.say('strollers', await R.find('strollers', { fetchImpl: async () => { throw new Error('x'); } })), /could not reach/);
});
