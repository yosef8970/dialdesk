'use strict';
// Owner, Part D: the private gemach list (D4), numbers with extensions,
// letters and 7-digit Lakewood numbers (D5), "locked out" goes to Chaverim
// (D5e), and the owner's public lists in every new copy (D1-D3).
// Made-up entries only (555 numbers); the real list never goes in the repo.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const G = require('../src/gemach');
const L = require('../src/localdata');
const E = require('../src/emergency');
const { rules } = require('../src/intent');
const { startServer, Call, PIN } = require('./sim');
const { createMemoryStore } = require('../src/shop/store');
const { createWebApp } = require('../src/app');
const { hashPin } = require('../src/session');

const CSV = `Name,Category,What it is,Phone(s),Area
Klein Pack n Play Gemach,Baby,Lends pack n plays and cribs,(732) 555-0101,Lakewood
Jayne Pack and Play Gemach,Baby,Pack and play for guests,555-0102 x7,Lakewood
Avi Wheelchair Gemach,Medical,Wheelchairs and walkers,(845) 555-0103,Monsey
Bris Pillow Gemach,Simcha,Bris pillows,(718) 555-0104 press 2,Boro Park
Made-up Shiur Line,Shiurim,Daf Yomi by phone,800-555-0105 PIN 12,General
Gemach Hotline (made-up),Hotline,Finds any gemach,(718) 555-0199,General
`;

test('D4: parse, save in parts, load, and find by the item or the gemach name only', async () => {
  const items = G.parse(CSV);
  assert.equal(items.length, 6);
  const store = createMemoryStore();
  assert.equal(await G.save(store, items, { note: 'made-up' }), 6);
  const back = await G.load(store);
  assert.equal(back.items.length, 6);
  assert.equal(back.note, 'made-up');
  const pp = G.find(back.items, 'gemach for a playpen', { home: 'Lakewood' });
  assert.ok(pp.length >= 2 && pp.every((x) => /pack/i.test(x.n)), JSON.stringify(pp.map((x) => x.n)));
  assert.match(G.find(back.items, 'wheelchair')[0].n, /Wheelchair/);
  assert.match(G.hotline(back.items).n, /Hotline/);
  // A person's name alone finds nothing (D4: never by a person's name).
  assert.equal(G.find(back.items, 'Klein').length, 0);
});

test('D5: extensions and PINs, letters on the keypad, 7-digit Lakewood numbers', () => {
  assert.deepEqual(G.phones('(718) 555-0104 press 2'), [{ n: '7185550104', then: '2', how: 'press' }]);
  assert.equal(G.phones('800-555-0105 PIN 12')[0].then, '12');
  assert.equal(G.phones('845-HALACHA')[0].n, '8454252242');
  assert.deepEqual(G.phones('555-0102 x7', 'Lakewood'), [{ n: '7325550102', alt: '8485550102', then: '7', how: 'x' }]);
  assert.deepEqual(G.phones('555-0102', 'Monsey'), []);
});

test('D4/D5g: spoken requests', () => {
  assert.equal(rules('is there a gemach for a pack n play').do, 'gemach');
  assert.deepEqual(rules('where can i borrow a wheelchair'), { do: 'gemach', q: 'wheelchair' });
  assert.equal(rules('connect me to a shiur line').do, 'shiur');
  assert.equal(rules('call Verizon').do, 'call');
});

test('D5e: locked out or a flat tire goes to Chaverim, not 911', () => {
  for (const t of ['I locked my keys in the car', 'I have a flat tire', 'my car won\'t start, I need a jump']) assert.equal(E.roadside(t).line, 'chaverim', t);
  assert.equal(E.roadside('a flat screen tv'), null);
});

test('D4: on the phone, one number at a time, "no answer" gives the next, never dials', { timeout: 60000 }, async () => {
  const store = createMemoryStore();
  const srv = await startServer({ ANTHROPIC_API_KEY: '', DIALDESK_WEATHER_PLACE: 'Lakewood, NJ' }, { store });
  try {
    await G.save(srv.store, G.parse(CSV));
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    let r = await c.sayWords('gemach for a pack n play', 0.9);
    assert.match(r.text, /Pack/);
    assert.match(r.text, /press 2 for the next one/);
    assert.doesNotMatch(r.xml, /<Dial/);
    const first = r.text;
    r = await c.sayWords('no answer', 0.9);
    assert.notEqual(r.text, first);
    assert.match(r.text, /Next\./);
    assert.doesNotMatch(r.xml, /<Dial/);
    r = await c.press('1');
    assert.match(r.text, /Their number is/);
    // Nothing found: the hotline.
    const c2 = new Call(srv); c2.classic = false; c2.autoDial = false; await c2.dial(); await c2.press(PIN);
    r = await c2.sayWords('gemach for a tuxedo', 0.9);
    assert.match(r.text, /did not find a gemach/);
    assert.match(r.text, /Hotline/);
    // Locked out: Chaverim.
    const c3 = new Call(srv); c3.classic = false; c3.autoDial = false; await c3.dial(); await c3.press(PIN);
    r = await c3.sayWords('I locked my keys in the car', 0.9);
    assert.match(r.text, /Chaverim/);
    assert.doesNotMatch(r.xml, /<Dial/);
  } finally { await srv.close(); }
});

test('D4: an empty list says where to add it', { timeout: 30000 }, async () => {
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store: createMemoryStore() });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    const r = await c.sayWords('gemach for a crib', 0.9);
    assert.match(r.text, /Gemachs page/);
  } finally { await srv.close(); }
});

test('D4: the private Gemachs page: upload, add, edit, delete', async () => {
  const P = '48291573';
  const store = createMemoryStore();
  const web = createWebApp({ DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(P) }, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: P });
  r = await post({ p: 'gemachs', k: r.k });
  assert.match(r.body, /Gemachs and hotlines/);
  assert.match(r.body, /Your list is empty/);
  r = await post({ a: 'gmup', k: r.k, csv: CSV, mode: 'replace' });
  assert.match(r.body, /Your list has 6 gemachs/);
  assert.match(r.body, /Klein Pack n Play Gemach/);
  r = await post({ a: 'gmadd', k: r.k, gn: 'Mendy Crib Gemach', gc: 'Baby', gw: 'Cribs', gp: '(732) 555-0110', ga: 'Lakewood' });
  assert.match(r.body, /Added\./);
  assert.equal((await G.load(store)).items.length, 7);
  r = await post({ a: 'gmadd', k: r.k, gn: 'No Phone Gemach', gp: 'none' });
  assert.match(r.body, /10-digit phone number/);
  r = await post({ a: 'gmsave', k: r.k, i: '0', gn: 'Renamed Gemach', gc: 'Baby', gw: 'x', gp: '(732) 555-0101', ga: 'Lakewood' });
  assert.equal((await G.load(store)).items[0].n, 'Renamed Gemach');
  r = await post({ a: 'gmdel', k: r.k, i: '0' });
  assert.equal((await G.load(store)).items.length, 6);
});

test('D1-D3: every new copy has the owner\'s shuls, stores, shopping words and names', () => {
  const n = L.counts();
  assert.ok(n.shuls > 3000 && n.stores > 400 && n.brands > 5000 && n.firstNames > 3000 && n.surnames > 5000, JSON.stringify(n));
  const z = require('../src/zips').lookupZip('08701');
  assert.ok(L.shulsNear(z.lat, z.lon, 10).length > 50);
  assert.ok(L.shulsNamed('Lutzk', { town: 'Lakewood' }).length >= 1);
  assert.equal(L.storeIn('call Gourmet Glatt').name, 'gourmet glatt');
  assert.equal(L.shopItem('add Kedem grape juice').brand, 'kedem');
  assert.ok(L.isName('Mendy'));
  // D3: store names never carry a phone number into the phone code.
  assert.doesNotMatch(JSON.stringify(require('../src/community-data')), /\d{3}[-. ]\d{4}/);
  // N1d: only Orthodox shuls; N1g: no hechsher in the shopping words.
  assert.doesNotMatch(JSON.stringify(require('../src/shuls-data').rows.map((r) => r[0])), /\b(Reform|Conservative|Reconstructionist|Temple)\b/);
  assert.doesNotMatch(require('fs').readFileSync(require.resolve('../src/shop-data'), 'utf8'), /hechsher|OU-D|\bOK\b kosher/i);
  assert.equal(rules('Mincha at a Lakewood shul').do, 'minyan');
  assert.equal(rules('call Gourmet Glatt').do, 'call');
  assert.equal(rules('add Kedem grape juice').do, 'shop');
});

test('P1 step 5 (T33): a place ends at "and", "or" or a question word', () => {
  assert.equal(rules('mincha in westgate and what is the weather').place, 'westgate');
  assert.deepEqual(rules('minyan in boro park or flatbush'), { do: 'minyan', prayer: 'n', place: 'boro park', alt: 'flatbush' });
  assert.equal(rules('maariv in monsey when is it').place, 'monsey');
  assert.equal(rules('shacharis at ohr chaim and then call home').shul, 'ohr chaim');
  assert.equal(rules('mincha in kew gardens hills').place, 'kew gardens hills');
});

test('T35: several items in one sentence are asked once, then all added', { timeout: 60000 }, async () => {
  const srv = await startServer({ ANTHROPIC_API_KEY: '' }, { store: createMemoryStore() });
  try {
    const c = new Call(srv); c.classic = false; c.autoDial = false; await c.dial(); await c.press(PIN);
    let r = await c.sayWords('add milk, eggs and two challahs', 0.9);
    assert.match(r.text, /Add .*milk.*eggs.* and .*challah.* to your list\? Press 1/i);
    r = await c.press('1');
    assert.match(r.text, /Added 3 items/);
    const l = await srv.store.get('list');
    assert.equal(l.items.length, 3);
    const c2 = new Call(srv); c2.classic = false; c2.autoDial = false; await c2.dial(); await c2.press(PIN);
    r = await c2.sayWords('add macaroni and cheese', 0.9);
    assert.match(r.text, /Add .*macaroni and cheese.* to your list\? Press 1/i);
  } finally { await srv.close(); }
});

test('Two requests in one sentence: the first one said is answered, the second kept', () => {
  assert.deepEqual(rules('check Apple and my bank balance'), { do: 'markets', next: 'my bank balance' });
  assert.equal(rules('tell me my zinc balance and my Verizon bill').do, 'zinc');
  assert.equal(rules('what is the weather and my bank balance').do, 'weather');
  assert.deepEqual(rules('add milk and eggs'), { do: 'shop', item: 'milk and eggs' });
});
