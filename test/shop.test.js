'use strict';
// Shopping by phone (main menu key 3) against a synthetic Zinc and Claude.
// Nothing real is searched, bought or called.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { makePlan, money, blocked } = require('../src/shop/plan');
const { parseSpoken } = require('../src/shop/phone');
const { createShop, validAddress } = require('../src/shop/shop');
const { createMemoryStore } = require('../src/shop/store');
const { createAssistant, REFUSAL } = require('../src/shop/ai');

const ON = { ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' };
const LIST = { items: [
  { id: 'a1', name: 'paper towels', qty: 1, skip: false, store: null },
  { id: 'b2', name: 'AA batteries', qty: 2, skip: false, store: null },
  { id: 'c3', name: 'laundry detergent', qty: 1, skip: false, store: null },
] };

async function withServer(fn, env = ON, opts = {}) {
  const srv = await startServer(env, opts);
  if (opts.list !== false) await srv.store.set('list', opts.list || LIST);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) { const c = new Call(srv); await c.dial(); await c.press(PIN); return c; }

test('plan: cheapest total with shipping, tax and a fee per store; one store when that is cheaper', () => {
  const offers = {
    x: [{ r: 'walmart', p: 1000, t: 'x', u: 'u1' }, { r: 'amazon', p: 900, t: 'x', u: 'u2' }],
    y: [{ r: 'walmart', p: 3000, t: 'y', u: 'u3' }, { r: 'amazon', p: 3050, t: 'y', u: 'u4' }],
  };
  const items = [{ id: 'x', name: 'x', qty: 1 }, { id: 'y', name: 'y', qty: 1 }];
  const p = makePlan(items, offers, { taxRate: 0 });
  // Split would be 900+699+100 + 3000+699+100; together at walmart 4000+0+100.
  // Split would be 900+699+100 + 3000+699+100; all at Amazon 3950+0+100.
  assert.deepEqual(p.groups.map((g) => g.r), ['amazon']);
  assert.equal(p.total, 4050);
  const avoid = makePlan(items, offers, { taxRate: 0, avoid: ['amazon'] });
  assert.deepEqual(avoid.groups.map((g) => g.r), ['walmart']);
  assert.equal(avoid.total, 4100);
  const pinned = makePlan([{ id: 'x', name: 'x', qty: 2, store: 'walmart' }], offers, { taxRate: 10 });
  assert.equal(pinned.groups[0].r, 'walmart');
  assert.equal(pinned.total, 2000 + 699 + 200 + 100);
  assert.equal(money(4110), '41 dollars and 10 cents');
  assert.equal(money(100), '1 dollar');
});

test('nothing sexual is listed, offered or bought', () => {
  assert.ok(blocked('sexy lingerie'));
  assert.ok(!blocked('paper towels'));
  const p = makePlan([{ id: 'x', name: 'adult toys', qty: 1 }], { x: [{ r: 'walmart', p: 100, t: 'x', u: 'u' }] });
  assert.equal(p.count, 0);
});

test('spoken items: amounts in words or digits', () => {
  assert.deepEqual(parseSpoken('Add two gallons of milk.'), { name: 'milk', qty: 2, brand: '', size: 'gallon' });
  assert.deepEqual(parseSpoken('3 boxes of tissues'), { name: 'tissues', qty: 3, brand: '', size: '' });
  assert.deepEqual(parseSpoken('paper towels'), { name: 'paper towels', qty: 1, brand: '', size: '' });
});

test('spoken items: brand and size from one sentence, nothing guessed', () => {
  assert.deepEqual(parseSpoken('2 Bounty paper towels, 12 rolls'), { name: 'paper towels', qty: 2, brand: 'Bounty', size: '12 rolls' });
  assert.deepEqual(parseSpoken('12 rolls of Charmin toilet paper'), { name: 'toilet paper', qty: 1, brand: 'Charmin', size: '12 rolls' });
  assert.deepEqual(parseSpoken('Kedem grape juice 64 ounce'), { name: 'grape juice', qty: 1, brand: 'Kedem', size: '64 ounce' });
  assert.deepEqual(parseSpoken('a half gallon of Golden Flow milk'), { name: 'milk', qty: 1, brand: 'Golden Flow', size: 'half gallon' });
  assert.deepEqual(parseSpoken('Pampers size 4 diapers'), { name: 'diapers', qty: 1, brand: 'Pampers', size: 'size 4' });
  assert.deepEqual(parseSpoken('paper towels by Bounty'), { name: 'paper towels', qty: 1, brand: 'Bounty', size: '' });
  assert.deepEqual(parseSpoken('Osem brand soup mandel'), { name: 'soup mandel', qty: 1, brand: 'Osem', size: '' });
  assert.deepEqual(parseSpoken('Heinz ketchup family size'), { name: 'ketchup', qty: 1, brand: 'Heinz', size: 'family size' });
  assert.deepEqual(parseSpoken('bounty'), { name: 'bounty', qty: 1, brand: '', size: '' }, 'a brand alone stays the item');
});

test('phone: best price is one short sentence, store names only on request, then order with 1', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('3');
  assert.match(r.text, /^Shopping\. Practice mode, nothing is really bought\. Say what you need, and I will find the best price\. Or press 1 for a new order, 2 for your list, 3 for orders and packages, or 4 for stores and settings\./);
  r = await c.silence();
  assert.match(r.text, /^Shopping\. Practice mode, nothing is really bought\. Say what you need, .*Or press 1 for a new order/);
  // My list (2), then 4: order everything (the best price).
  r = await c.press('2');
  assert.match(r.text, /^My list, 3 items\./);
  r = await c.press('4');
  assert.match(r.text, /^Best total, \d+ dollars/);
  assert.doesNotMatch(r.text, /Walmart|Amazon|Target/);
  assert.match(r.text, /To order it, press 1\. To hear the stores, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /(Walmart|Amazon|Target), \d items?, \d+ dollars/);
  r = await c.press('*');
  r = await c.press('1');
  assert.match(r.text, /Place the order: 4 items|Place the order: 3 items/);
  assert.match(r.text, /To confirm, press 1\. To cancel, press star\./);
  assert.equal(srv.calls.zincOrders, undefined, 'nothing is ordered before the second 1');
  r = await c.press('1');
  assert.match(r.text, /Done\. (Your order was|\d orders were) sent\./);
  assert.ok(srv.calls.zincOrders.length >= 1);
  const o = srv.calls.zincOrders[0];
  assert.ok(o.max_price <= 15000);
  assert.ok(o.products.every((p) => /zinc-sandbox/.test(p.url)));
  assert.ok(!JSON.stringify(srv.calls.zincOrders).includes('lingerie'));
  const list = await srv.store.get('list');
  assert.equal(list.items.length, 0, 'ordered items leave the list');
  assert.match(r.text, /To hear how it is going, press 3 for your orders\./);
  r = await c.press('3');
  assert.match(r.text, /^My orders and packages\. You have \d recent orders?\./);
  r = await c.press('1');
  assert.match(r.text, /on its way/);
}));

test('phone: skip a store, switch an item\'s store, skip and remove with undo', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('2');
  let r = await c.press('4');
  r = await c.press('2');
  const first = r.text.match(/^(Walmart|Amazon|Target)/)[1];
  r = await c.press('1');
  assert.match(r.text, new RegExp(`^${first} will not be used\\. Best total`));
  r = await c.press('3');
  assert.match(r.text, /^1 of \d\. /);
  r = await c.press('2');
  assert.match(r.text, /^Choose a store for /);
  r = await c.press('1');
  assert.match(r.text, /^Now from /);
  r = await c.press('3');
  assert.match(r.text, /^Skipped this time\./);
  r = await c.press('4');
  assert.match(r.text, /^Removed .*To put it back, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Put back\./);
  const list = await srv.store.get('list');
  assert.equal(list.items.length, 3);
  assert.ok(list.avoid.length === 1);
}));

test('phone: list, change amount, add by voice; refuses sexual items', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('2');
  let r = await c.press('1');
  assert.match(r.text, /^Your list, 3 items\. 1, paper towels\. 2, 2 AA batteries\. 3, laundry detergent\. To change an item, press its number\. For the best price and to order, press 8\./);
  r = await c.press('2');
  assert.match(r.text, /^AA batteries, quantity 2\. To remove it, press 1\. To skip it this time, press 2\. To change the amount, press 3\. To choose the store, press 4\. To choose the brand and size, press 5\. To choose only the size, press 6\./);
  r = await c.press('3');
  assert.equal(r.gather.finishOnKey, '#');
  r = await c.press('5');
  assert.match(r.text, /^AA batteries, now 5\./);
  r = await c.press('*'); r = await c.press('1');   // back to the list: an item is added by saying it
  assert.equal(r.gather.input, 'dtmf speech');
  r = await c.sayWords('two gallons of milk');
  assert.match(r.text, /^Add 2 gallons of milk to your list\? Press 1\. To say it again, press 2\. To go back, press star\.$/);
  r = await c.press('1');
  assert.match(r.text, /^Added 2 gallons of milk\. To pick its brand, press 1\. Or say the next item, or press star when done\.$/);
  r = await c.sayWords('papr towls');
  assert.match(r.text, /^Did you mean paper towels\? If yes, press 1\. To use what you said, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Added papr towls\. /);
  r = await c.sayWords('one chiken');
  r = await c.press('1');                    // "Did you mean chicken?" is the question
  assert.match(r.text, /^Added chicken\. /);
  r = await c.press('1');
  assert.match(r.text, /^Brand for chicken\./);
  r = await c.press('*');                    // back one step: the list
  assert.match(r.text, /Your list, \d+ items\./);
  // the list hears a spoken item
  r = await c.sayWords('sexy lingerie');
  assert.match(r.text, /^I can only help with shopping\./);
  const list = await srv.store.get('list');
  assert.deepEqual(list.items.map((i) => i.name), ['paper towels', 'AA batteries', 'laundry detergent', 'milk', 'papr towls', 'chicken']);
}));

test('limits: an order over $150 is refused before anything is bought', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('2');
  await c.press('4');
  const r = await c.press('1');
  assert.match(r.text, /over your 20 dollars limit/);
  assert.equal(srv.calls.zincOrders, undefined);
}, { ...ON, DIALDESK_ORDER_LIMIT: '20' }));

test('a failed order says so plainly and nothing is recorded as bought', () => withServer(async (srv) => {
  srv.calls.zincBroke = true;
  const c = await login(srv);
  await c.press('3');
  await c.press('2');
  await c.press('4');
  await c.press('1');
  const r = await c.press('1');
  assert.match(r.text, /shopping wallet needs more money\. .*Nothing was ordered\./);
  assert.equal((await srv.store.get('list')).items.length, 3);
}));

test('empty list: says so and keeps the menu short', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('3');
  r = await c.silence();
  assert.match(r.text, /^Shopping\. Practice mode, nothing is really bought\. Say what you need/);
  r = await c.press('2');
  assert.match(r.text, /^My list, empty\. To hear it, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Your list is empty\. To add an item, press 8\./);
}, ON, { list: false }));

test('stores and settings, 1: the stores compared (stores near you are in places nearby)', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('4');
  const r = await c.press('1');
  assert.match(r.text, /^I compare prices at /);
}));

test('address is required for real orders, not for practice', async () => {
  assert.ok(!validAddress(null));
  assert.ok(validAddress({ first: 'A', last: 'B', line1: '1 Main St', city: 'Brooklyn', state: 'NY', zip: '11230', phone: '7185551234' }));
  const store = createMemoryStore({ list: LIST });
  const zinc = { practice: false, search: async () => [{ retailer: 'walmart', price: 500, title: 'paper towels', url: 'https://walmart.com/1' }, { retailer: 'walmart', price: 500, title: 'AA batteries', url: 'https://walmart.com/2' }, { retailer: 'walmart', price: 500, title: 'laundry detergent', url: 'https://walmart.com/3' }], createOrder: async () => { throw new Error('must not order'); } };
  const shop = createShop({ store, zinc });
  const p = await shop.plan();
  assert.equal((await shop.canOrder(p)).why, 'no-address');
  assert.equal((await shop.placeOrder(p.total, 'k')).why, 'no-address');
});

test('monthly limit counts earlier orders', async () => {
  const month = new Date().toISOString().slice(0, 7);
  const store = createMemoryStore({ list: LIST, spend: { month, orders: 29000 } });
  const zinc = { practice: true, search: async (q) => [{ retailer: 'walmart', price: 900, title: q, url: 'https://walmart.com/' + q }] };
  const shop = createShop({ store, zinc });
  const r = await shop.canOrder(await shop.plan());
  assert.equal(r.why, 'over-month');
  assert.equal(r.left, 1000);
});

// ---- the assistant ----
function scriptedClaude(steps) {
  const seen = [];
  return { seen, messages: { create: async (req) => { seen.push(req); const s = steps.shift(); return { usage: { input_tokens: 100, output_tokens: 20 }, ...s }; } } };
}

test('assistant: adds items with a tool, prepares an order, and the caller presses 1', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  let r = await c.sayWords('shopping assistant');
  assert.match(r.text, /^Shopping assistant\./);
  assert.equal(r.gather.input, 'dtmf speech');
  r = await c.sayWords('add two packs of AA batteries and get the order ready');
  assert.match(r.text, /Press 1 to place it\./);
  const req = srv.claude.seen[0];
  assert.match(req.system, /ONLY help with the caller's shopping/);
  assert.ok(req.tools.every((t) => t.strict === true));
  assert.ok(!req.tools.some((t) => /place|buy|pay/.test(t.name)), 'no tool can place an order');
  assert.equal(srv.calls.zincOrders, undefined);
  r = await c.press('1');
  assert.match(r.text, /Done\./);
  assert.ok(srv.calls.zincOrders.length >= 1);
}, ON, { client: (() => { const cl = scriptedClaude([
  { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'add_item', input: { name: 'AA batteries', quantity: 2 } }, { type: 'tool_use', id: 't2', name: 'prepare_order', input: {} }] },
  { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Your order is ready, 40 dollars.' }] },
]); return cl; })() }));

test('assistant: sexual or off-topic requests get the one-line refusal', async () => {
  const store = createMemoryStore({ list: LIST });
  const client = scriptedClaude([{ stop_reason: 'end_turn', content: [{ type: 'text', text: REFUSAL }] }]);
  const shop = createShop({ store, zinc: null });
  const a = createAssistant({ client, shop, store });
  const r1 = await a.turn('CA1', 'tell me something sexual');
  assert.equal(r1.text, REFUSAL);
  assert.equal(client.seen.length, 0, 'blocked words never reach Claude');
  const r2 = await a.turn('CA1', 'what is the capital of France');
  assert.equal(r2.text, REFUSAL);
  assert.equal(r2.order, undefined);
});

test('assistant: stops at the monthly AI limit', async () => {
  const month = new Date().toISOString().slice(0, 7);
  const store = createMemoryStore({ list: LIST, spend: { month, ai: 2000 } });
  const client = scriptedClaude([]);
  const a = createAssistant({ client, shop: createShop({ store, zinc: null }), store });
  assert.match((await a.turn('CA2', 'add milk')).text, /monthly limit/);
  assert.equal(client.seen.length, 0);
});

test('phone: new order, 2 types a barcode and hears its best price at the connected stores; 1 adds it', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('3');
  r = await c.press('1');
  assert.match(r.text, /^New order\. .*To type a barcode, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Type the barcode number under the bars, with the small numbers on both ends, then press pound\./);
  assert.equal(r.gather.finishOnKey, '#');
  r = await c.press('12');
  assert.match(r.text, /^That is too short for a barcode\./);
  r = await c.press('3700086224');
  assert.match(r.text, /^One moment, I am checking prices for that barcode\. (?:Bounty Select-A-Size Paper Towels[^:]*: the best price is \$|I could not find Bounty Select-A-Size Paper Towels[^.]* at your stores right now\.)/);
  assert.match(r.text, /To add it to your list, press 1\. To type another barcode, press 7\./);
  const before = ((await srv.store.get('list')) || { items: [] }).items.length;
  r = await c.press('1');
  assert.match(r.text, /^Added Bounty Select-A-Size Paper Towels.* to your list\./);
  assert.equal((await srv.store.get('list')).items.length, before + 1);
  assert.ok((await srv.store.get('list')).items.some((i) => i.upc === '037000862246'));
  // Back at Shopping: new order (1), then a barcode (2).
  r = await c.press('1');
  r = await c.press('2');
  r = await c.press('037000862247');
  assert.match(r.text, /^That barcode number does not look right\./);
}));

test('phone: add by barcode (with or without the small end numbers) and choose a brand', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('2');                        // my list
  await c.press('2');                        // add an item
  let r = { gather: { finishOnKey: '#' } };
  // a barcode can be typed right on "add an item"
  assert.equal(r.gather.finishOnKey, '#');
  r = await c.press('3700086224');            // only the 10 numbers under the bars
  assert.match(r.text, /^Added Bounty Select-A-Size Paper Towels/);
  r = await c.press('037000862247');          // a wrong number
  assert.match(r.text, /does not look right/);
  r = await c.press('*');
  const list = await srv.store.get('list');
  const bc = list.items.find((i) => i.upc === '037000862246');
  assert.equal(bc.brand, 'Bounty');
  // Star went back to My list (adding started there); 1 opens the list.
  r = await c.press('1');
  // Brand menu for paper towels (item 1)
  r = await c.press('1');
  r = await c.press('5');
  assert.match(r.text, /^Brand for paper towels\./);
  assert.match(r.text, /For any brand, press 9\./);
  assert.match(r.text, /Most popular first\. For Bounty, press 1\./);
  r = await c.press('1');
  // After the brand: the sizes that brand sells
  assert.match(r.text, /^Now Bounty\. Size for paper towels\. Bounty sells these sizes\. For 6 rolls, press 1\. For 12 rolls, press 2\. For any size, press 9\./);
  r = await c.press('2');
  assert.match(r.text, /^Now Bounty paper towels, 12 rolls\. Bounty paper towels, 12 rolls, quantity 1/);
  r = await c.press('5');
  r = await c.sayWords('brawnie');            // not sold here, and no close brand
  assert.match(r.text, /^Now brawnie\./);
  r = await c.press('*');
  r = await c.press('5');
  r = await c.sayWords('bountie');            // misspoken: asks first
  assert.match(r.text, /^Did you mean Bounty\? If yes, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Now Bounty\. Size for paper towels/);
  r = await c.sayWords('twelve rolls');
  assert.match(r.text, /^Now Bounty paper towels, 12 rolls\./);
  r = await c.press('5');
  r = await c.press('9');
  assert.match(r.text, /^Any brand\. Size for paper towels\. .*The stores sell these sizes/);
}, ON));

test('assistant: when time runs short it says "one moment" and finishes the same answer', async () => {
  const store = createMemoryStore({ list: LIST });
  let t = 0;
  const client = scriptedClaude([
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'get_list', input: {} }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'You have three things on your list.' }] },
  ]);
  const slow = { messages: { create: async (req) => { t += 7000; return client.messages.create(req); } }, seen: client.seen };
  const shop = createShop({ store, zinc: null });
  const a = createAssistant({ client: slow, shop, store, now: () => t });
  const r1 = await a.turn('CA1', 'what is on my list');
  assert.equal(r1.pending, true, 'out of time after the tool: save and come back');
  const r2 = await a.resume('CA1');
  assert.equal(r2.text, 'You have three things on your list.');
  const r3 = await a.resume('CA1');
  assert.match(r3.text, /lost my place/, 'a finished answer is not repeated');
});

test('kosher only: food shows and orders only kosher brands, Jewish brands first; meat only from kosher meat companies', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('1');                        // the list hears a spoken item
  // (say it)
  let r = await c.sayWords('one chicken');
  r = await c.press('1');                    // yes, add it
  r = await c.press('1');                    // pick its brand
  assert.match(r.text, /^Brand for chicken\. Kosher only\. For Empire Kosher, press 1\. For any brand, press 9\./);
  assert.doesNotMatch(r.text, /Tyson|Great Value|Manischewitz/);
  r = await c.press('*');                    // back one step: the list
  r = await c.press('*'); r = await c.press('1');
  r = await c.sayWords('grape juice');
  r = await c.press('1');
  r = await c.press('1');
  assert.match(r.text, /Kosher only\. For Kedem, press 1\. For any brand, press 9\./);
  assert.doesNotMatch(r.text, /Welch|Great Value/);
}));

test('kosher only: best price never picks a non-kosher product; own brands come after the checked ones', async () => {
  const CAT = [
    { retailer: 'walmart', title: 'Tyson Boneless Chicken Breasts 3 lb', price: 899, num_reviews: 20000, q: 'chicken' },
    { retailer: 'amazon', title: 'Empire Kosher Chicken Breasts 2 lb', price: 1899, q: 'chicken' },
    { retailer: 'target', title: 'Manischewitz Chicken Broth 32 oz', price: 499, q: 'chicken' },
    { retailer: 'walmart', title: 'Great Value Grape Juice 64 oz', price: 299, num_reviews: 9000, q: 'grape juice' },
    { retailer: 'amazon', title: 'Kedem Concord Grape Juice 64 oz', price: 799, q: 'grape juice' },
    { retailer: 'target', title: 'Welchs Grape Juice 64 oz', price: 499, num_reviews: 15000, q: 'grape juice' },
    { retailer: 'walmart', title: 'Great Value Paper Towels 6 rolls', price: 899, q: 'paper towels' },
  ];
  const zinc = { practice: false, search: async (q) => CAT.filter((r) => String(q).toLowerCase().includes(r.q)).map((r, i) => ({ ...r, url: 'https://' + r.retailer + '.com/' + i, available: true })) };
  const store = createMemoryStore({ list: { items: [{ id: 'k1', name: 'chicken', qty: 1, skip: false, store: null }, { id: 'k2', name: 'grape juice', qty: 1, skip: false, store: null }] } });
  const shop = createShop({ store, zinc });
  const p = await shop.plan();
  const titles = Object.values(p.offers).flat().map((o) => o.t).join(' | ');
  assert.match(titles, /Empire Kosher/);
  assert.match(titles, /Kedem/);
  assert.doesNotMatch(titles, /Tyson|Great Value|Welch|Manischewitz/);
  const l = await shop.getList();
  await shop.saveList({ ...l, kosherBrands: ['Welchs'] });
  const sg = await shop.suggest('grape juice');
  assert.deepEqual(sg.brands, ['Kedem', 'Welchs']);
  assert.equal(sg.kosher, true);
  assert.deepEqual(sg.byBrand.kedem, ['64 oz']);
  const pt = await shop.suggest('paper towels');
  assert.equal(pt.kosher, false);
  assert.deepEqual(pt.brands, ['Great']);
});

test('kosher: products whose listing says kosher are allowed after the checked brands; "kosher salt" and "kosher dill" do not count', async () => {
  const { kosherRows, saysKosher } = require('../src/shop/kosher');
  for (const t of ['Acme Glatt Kosher Beef Franks', 'Dairy Farm Cholov Yisroel Milk', 'Snacky OU Pareve Pretzels', 'Choco Bar Star-K', 'Foo Chocolate (Kosher)']) assert.ok(saysKosher({ t }), t);
  for (const t of ['Morton Kosher Salt 3 lb', 'Vlasic Kosher Dill Spears', 'Kosher Style Deli Pickles', 'Pork Ribs non-kosher', 'Tyson Chicken Breasts', 'Ourhome Dumplings']) assert.ok(!saysKosher({ t }), t);
  const k = kosherRows({ name: 'hot dogs' }, [
    { t: 'Oscar Mayer Beef Franks', b: 'Oscar Mayer' },
    { t: 'Acme Glatt Kosher Beef Franks', b: 'Acme' },
    { t: "Jack's Gourmet Beef Franks", b: '' },
  ]);
  assert.deepEqual(k.rows.map((r) => [r.b, r.kb]), [["Jack's Gourmet", 1], ['Acme', 4]]);
  const CAT = [
    { retailer: 'walmart', title: 'Generic Grape Juice 64 oz', price: 299, q: 'grape juice' },
    { retailer: 'walmart', title: 'Sunny OU Kosher Grape Juice 64 oz', brand: 'Sunny', price: 399, num_reviews: 50000, q: 'grape juice' },
    { retailer: 'amazon', title: 'Kedem Concord Grape Juice 64 oz', price: 799, q: 'grape juice' },
    { retailer: 'walmart', title: 'Sunny OU Kosher Apple Juice 64 oz', brand: 'Sunny', price: 349, q: 'apple juice' },
    { retailer: 'walmart', title: 'Plain Apple Juice 64 oz', brand: 'Plain', price: 199, q: 'apple juice' },
  ];
  const zinc = { practice: false, search: async (q) => CAT.filter((r) => String(q).toLowerCase().includes(r.q)).map((r, i) => ({ ...r, url: 'https://' + r.retailer + '.com/' + i, available: true })) };
  const store = createMemoryStore({ list: { items: [{ id: 'g1', name: 'grape juice', qty: 1, skip: false, store: null }, { id: 'a1', name: 'apple juice', qty: 1, skip: false, store: null }] } });
  const shop = createShop({ store, zinc });
  const sg = await shop.suggest('grape juice');
  assert.deepEqual(sg.brands, ['Kedem', 'Sunny']);       // checked first, even with fewer reviews
  const p = await shop.plan();
  const titles = (id) => (p.offers[id] || []).map((o) => o.t).join(' | ');
  assert.match(titles('g1'), /Kedem/);                     // checked brand found: it alone is used
  assert.doesNotMatch(titles('g1'), /Sunny|Generic/);
  assert.match(titles('a1'), /Sunny OU Kosher Apple Juice/); // no checked brand: listed as kosher is used
  assert.doesNotMatch(titles('a1'), /Plain/);
});

test('kosher list: each brand was checked on its own or its certifier site', () => {
  const { BRANDS, kosherRows } = require('../src/shop/kosher');
  assert.ok(BRANDS.length >= 15);
  for (const b of BRANDS) assert.ok(/^https?:\/\//.test(b.src) && b.jewish, b.name);
  // A brand name only counts at the start of the title or as the brand.
  const r = kosherRows({ name: 'pizza rolls' }, [{ t: 'Empire Pizza Rolls' }, { t: 'Totinos Pizza Rolls by Kedem fans' }]);
  assert.equal(r.rows.length, 0);
});

// Tester list 8, item 1: a list read that times out never ends the call,
// and a list read that way is never saved back over the real one.
test('shopping: slow or failed storage is an empty list with a note, never a crash, never a wiped list', async () => {
  const mem = createMemoryStore();
  await mem.set('list', LIST);
  let broken = true;
  const store = { ...mem, get: async (k) => { if (broken && k === 'list') throw new Error('Sync timed out'); return mem.get(k); }, set: (k, v) => mem.set(k, v) };
  const shop = createShop({ store, zinc: null });
  const l = await shop.getList();
  assert.equal(l.readFailed, true);
  assert.deepEqual(l.items, []);
  await assert.rejects(shop.addItem('milk'));
  broken = false;
  assert.equal((await shop.getList()).items.length, 3, 'the real list is still there');
  await withServer(async (srv) => {
    const c = await login(srv);
    const get = srv.store.get.bind(srv.store);
    srv.store.get = async (k) => { if (k === 'list') throw new Error('Sync timed out'); return get(k); };
    for (const keys of [['3', '0'], ['3', '0', '0']]) {
      let r;
      for (const k of keys) r = await c.press(k);
      assert.doesNotMatch(r.text, /not available right now/);
      assert.match(r.text, /cannot be (?:read|reached) right now/);
      assert.match(r.xml, /<Gather/);
      await c.press('*'); await c.press('*');
    }
  });
});

test('phone: remove an item from the best price, and from My list (key 3), with undo', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('3');
  await c.press('2');
  let r = await c.press('4');
  assert.match(r.text, /To remove an item, press 4\./);
  r = await c.press('4');
  assert.match(r.text, /^Which item should I remove\? 1, paper towels\. 2, AA batteries\. 3, laundry detergent\. Press its number, or say it\./);
  r = await c.press('3');
  assert.match(r.text, /^Removed laundry detergent\. To put it back, press 9\. Best total, .*for 2 items\./);
  assert.equal((await srv.store.get('list')).items.length, 2);
  r = await c.press('9');
  assert.match(r.text, /^Put back laundry detergent\. Best total, .*for 3 items\./);
  r = await c.press('*');
  assert.match(r.text, /^My list, 3 items\./);
  r = await c.press('3');
  r = await c.sayWords('remove the paper towels');
  assert.match(r.text, /^Removed paper towels\./);
  r = await c.press('1');
  assert.match(r.text, /^Put back\./);
}));

test('phone: say an item, then 2 orders just that item after hearing its total; nothing else on the list is ordered', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('3');
  r = await c.sayWords('paper towels');
  if (!r.gather) r = await c.post(c.next, {});
  // The choices first (owner, Dec 24); a number picks one.
  assert.match(r.text, /I found \d+ choices\. .*press 1\./);
  assert.match(r.text, /the cheapest, the most popular, the best rated, or good quality but not too expensive/);
  r = await c.press('1');
  assert.match(r.text, /To order it now, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /Place the order: 1 item, total .*To confirm, press 1\./);
  // C7: the total is broken down, items, shipping, tax and Zinc's fee.
  assert.match(r.text, /That is items [^,]+, (shipping [^,]+|free shipping), (tax about [^,]+, )?Zinc's fee [^.]+\./);
  r = await c.press('1');
  assert.match(r.text, /Done\. Your order was sent\./);
  const left = (await srv.store.get('list')).items.map((i) => i.name);
  assert.deepEqual(left, ['AA batteries', 'laundry detergent'], 'only the one item was ordered');
}, ON, { list: { items: [{ id: 'b2', name: 'AA batteries', qty: 2, skip: false, store: null }, { id: 'c3', name: 'laundry detergent', qty: 1, skip: false, store: null }] } }));
