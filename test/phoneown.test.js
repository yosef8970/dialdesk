'use strict';
// Shuls, Trips, Families, the Directory and the Assistant (src/shop/phoneshul.js,
// phonetrips.js, phonefam.js, phonedir.js, phonehelp.js) and what they stand on.
const test = require('node:test');
const assert = require('node:assert');
const { signed, NOW } = require('./phonesite');
const T = require('../src/shultimes');
const R = require('../src/trips');
const F = require('../src/families');
const A = require('../src/localask');
const Z = require('../src/zmanim');
const { createMemoryStore } = require('../src/shop/store');
const clean = (h, n) => { assert.ok(h.includes('class="myph'), n); assert.doesNotMatch(h, /undefined|NaN|\[object|>null</, n); };

test('times: typed words become minyanim, and only weekdays', () => {
  const t = T.parse('7:00, 8:00, Sunday 8:30', 's'), mon = Z.dayInfo(41.11, -74.07, NOW), sun = Z.dayInfo(41.11, -74.07, NOW - 86400000);
  assert.deepStrictEqual(T.onDay(t, mon).map(T.how), ['7:00 AM', '8:00 AM']);
  assert.deepStrictEqual(T.onDay(t, sun).map(T.how), ['8:30 AM']);
  const m = T.onDay(T.parse('15 min before shkia', 'm'), mon)[0];
  assert.ok(Math.abs(m.ms - (mon.t.shkia - 15 * 60000)) < 60000);
  assert.deepStrictEqual(T.onDay(T.parse('winter 8:15; summer 9:30', 'a'), mon).map(T.how), ['8:15 PM']);
  assert.strictEqual(T.parse('ask the gabbai', 'm').filter((x) => x.t).length, 0);
});

test('times: the board is in order, near, and never from a list that may not be used', () => {
  const r = T.next(41.111, -74.068, { now: NOW, km: 8 });
  assert.ok(r.list.length > 20);
  for (let i = 1; i < r.list.length; i++) assert.ok(r.list[i].ms >= r.list[i - 1].ms);
  assert.ok(r.list.every((x) => x.shul.km <= 8 && !/godaven/i.test(JSON.stringify(x.shul))));
  const sh = T.next(41.111, -74.068, { now: Date.parse('2027-01-09T15:00:00Z') });
  assert.ok(sh.info.shabbos && !sh.list.length);
});

test('trips: kinds, distance, price, a trip found again by its id', () => {
  assert.ok(R.all().length > 1000);
  const l = R.find({ lat: 40.7, lng: -74, max: 60, place: 'indoor' });
  assert.ok(l.length > 10 && l.every((x) => x.mins <= 60 && /indoor|both/.test(x.type)));
  assert.ok(R.find({ cost: 'free' }).every((x) => x.cost === 'free'));
  for (const t of R.all().slice(0, 200)) assert.strictEqual(R.byId(R.idOf(t)).name, t.name);
  const D = require('../src/decency');
  assert.ok(R.all().every((t) => !D.badName(t.name) && R.KIND[t.kind] !== undefined && R.AREAS.some((a) => a[0] === t.area)));
});

test('families: many are kept in parts, found by name and never by a number', async () => {
  const s = createMemoryStore(); let n = 0; const id = () => (++n).toString(16).padStart(12, '0');
  const got = await F.save(s, Array.from({ length: 600 }, (_, i) => ({ l: 'Family' + i, h: 'Moshe', w: 'Sara', p: [['Home', '7325550100']], a: i + ' Main Street', t: 'Lakewood' })), id);
  assert.strictEqual(got, 600);
  const all = await F.all(s); assert.strictEqual(all.length, 600);
  for (const k of F.KEYS) assert.ok(Buffer.byteLength(JSON.stringify(await s.get(k))) <= 10000);
  assert.strictEqual(F.search(all, 'family77')[0].l, 'Family77');
  assert.deepStrictEqual(F.search(all, '7325550100'), []);
  assert.ok(await F.drop(s, all[0].id)); assert.strictEqual((await F.all(s)).length, 599);
});

test('Shuls: the board, one shul, my own times, and a wrong time is not saved', async () => {
  const s = await signed(); s.asked.length = 0;
  for (const q of [{}, { zip: '10952', k: 'm' }, { d: '1' }, { r: '40' }, { s: 'mine' }, { s: 'find', q: 'Teaneck' }, { s: 'find', q: '<b>x' }, { s: 'work' }, { s: 'edit' }, { s: 'one', sk: 'none' }, { zip: '99999' }]) clean(await s.go({ v: 'shul', ...q }), JSON.stringify(q));
  const x = T.near(41.111, -74.068, 8).find((y) => y.times.length > 2);
  assert.match(await s.go({ v: 'shul', s: 'one', sk: x.id }), /Weekday davening/);
  assert.match(await s.go({ v: 'shul', s: 'one', a: 'phshulfav', sk: x.id }), /Saved in My shuls/);
  assert.match(await s.go({ v: 'shul', s: 'edit', a: 'phshulsave', n: 'My <i>shul', ts: 'whenever' }), /Please type the Shacharis times/);
  const b = await s.go({ v: 'shul', s: 'edit', a: 'phshulsave', n: 'My <i>shul', tm: '1:45', z: '08701' });
  assert.match(b, /Saved\./); assert.match(b, /My &lt;i&gt;shul/);
  assert.match(await s.go({ v: 'shul' }), /1:45 PM/);
  assert.match(await s.go({ v: 'shul', s: 'one', a: 'phshulweb', sk: x.id }), /Type the shul|No website/);
  assert.ok(!s.asked.length, 'opening the app asks nobody');
});

test('Trips: every screen, a saved trip, and a day with its stops', async () => {
  const s = await signed(); s.asked.length = 0;
  for (const q of [{}, { s: 'saved' }, { s: 'day' }, { s: 'list', q: 'zzzz' }, { s: 'list', pg: '9999' }, { s: 'one', tk: 'x' }, ...R.KINDS.map((k) => ({ s: 'list', g: k[0] })), ...R.AREAS.map((k) => ({ s: 'list', ar: k[0] })), { s: 'list', m: '60', w: 'indoor', fr: '1', zip: '10952' }]) clean(await s.go({ v: 'trips', ...q }), JSON.stringify(q));
  const l = R.find({ q: 'zoo', lat: 40.7, lng: -74 });
  assert.match(await s.go({ v: 'trips', a: 'phtripsave', s: 'one', tk: R.idOf(l[0]) }), /Saved\./);
  for (const t of l.slice(0, 2)) assert.match(await s.go({ v: 'trips', a: 'phtripstop', s: 'one', do: 'add', tk: R.idOf(t) }), /Added to your day/);
  const d = await s.go({ v: 'trips', s: 'day' }); clean(d, 'day'); assert.match(d, /2 stops, leaving 10:00 AM, home about/);
  assert.match(await s.go({ v: 'trips', a: 'phtrippack', s: 'day', do: 'add', t: '<b>hat' }), /&lt;b&gt;hat/);
  assert.ok(!s.asked.length);
});

test('Families: add, change, paste a list, print; the Directory search finds them', async () => {
  const s = await signed();
  assert.match(await s.go({ v: 'fam', a: 'phfamsave', s: 'edit', l: 'Klein', n0: '12' }), /needs 10 digits/);
  assert.match(await s.go({ v: 'fam', a: 'phfamsave', s: 'edit', l: 'Klein', h: 'Moshe', q0: 'Home', n0: '732-555-0100', ch: 'Yossi, Chani', t: 'Lakewood', g0: '1' }), /Saved\./);
  assert.match(await s.go({ v: 'fam', a: 'phfamin', s: 'in', text: 'Last name,Husband,Wife,Home phone,Cell,Town\nWeiss,Yossi,Chani,845-555-0102,845-555-0103,Monsey\nKlein,Moshe,,732-555-0100,,Lakewood\nBerger,"Avi & Rivky",,718-555-0104,,Brooklyn' }), /Added 2 families\. 1 skipped/);
  for (const q of [{}, { s: 'by' }, { s: 'book' }, { s: 'in' }, { s: 'edit' }, { g: 'Family' }, { tn: 'Monsey' }]) clean(await s.go({ v: 'fam', ...q }), JSON.stringify(q));
  const all = await F.all(s.store), k = all.find((x) => x.l === 'Klein');
  assert.deepStrictEqual(all.find((x) => x.l === 'Berger').w, 'Rivky');
  const one = await s.go({ v: 'fam', s: 'one', id: k.id }); assert.match(one, /\(732\) 555-0100/); assert.match(one, /Yossi, Chani/);
  assert.match(await s.go({ v: 'dir', s: 'list', q: 'klein' }), /Your Families/);
  assert.match(await s.go({ v: 'fam', a: 'phfamdel', id: k.id }), /Deleted/);
});

test('Directory: A to Z, towns, shelves; the old places lead to the new apps', async () => {
  const s = await signed();
  for (const q of [{ s: 'az' }, { s: 'az', ar: '2' }, { s: 'list', l: 'k', ar: '0' }, { s: 'list', tn: 'Teaneck', ar: '0' }, { s: 'list', g: 'eat', tn: 'nowhere' }]) clean(await s.go({ v: 'dir', ...q }), JSON.stringify(q));
  assert.match(await s.go({ v: 'dir', s: 'shul' }), /v=shul/); assert.match(await s.go({ v: 'dir', s: 'trips' }), /v=trips/);
  assert.match(await s.go({ v: 'dir', a: 'phdirown', s: 'own', n: 'A plumber', kd: '12' }), /Saved\./);
  assert.strictEqual((await s.store.get('ph-dirown'))[0].k, 12);
});

test('no field on any screen has the name of the security code', async () => {
  const s = await signed();
  await s.go({ v: 'fam', a: 'phfamsave', s: 'edit', l: 'Klein', h: 'Moshe' });
  const APPS = require('../src/shop/myphone').APPS, subs = ['', 'edit', 'new', 'own', 'priv', 'set', 'mine', 'day', 'in', 'saved', 'one', 'fam', 'phone'];
  const t = R.idOf(R.all()[0]), x = T.near(41.111, -74.068, 8).find((y) => y.times.length > 2).id;
  for (const a of APPS) for (const q of subs) {
    const h = await s.go({ v: a.v, s: q, tk: t, sk: x });
    for (const [, form] of h.matchAll(/<form method="post"([\s\S]*?)<\/form>/g)) for (const n of ['k', 'a', 'p', 'v']) assert.ok((form.match(new RegExp(` name="${n}"`, 'g')) || []).length <= 1, `${a.v} ${q}: ${n}`);
  }
});

test('Assistant: answers from the phone itself, free and private', async () => {
  const s = await signed(), at = { store: s.store, now: NOW, today: '2027-01-04', tz: 'America/New_York', lat: 41.111, lng: -74.068, home: 'Monsey' };
  await s.go({ v: 'fam', a: 'phfamsave', s: 'edit', l: 'Klein', h: 'Moshe', n0: '732-555-0100' });
  await s.go({ v: 'cal', a: 'phevent', t: 'Dentist', d: '2027-01-05', h: '15:00' });
  const a = (q) => A.answer(q, at);
  assert.match((await a('What do I have tomorrow?')).rows[0].t, /Dentist/);
  assert.match((await a("What is Moshe Klein's number?")).rows[0].s, /\(732\) 555-0100/);
  assert.ok((await a('next mincha near me')).rows.length > 2);
  assert.match((await a('maariv in Teaneck')).say, /Teaneck/);
  assert.match((await a('When is candle lighting?')).say, /Candle lighting Friday, January 8 in Monsey is \d+:\d\d PM/);
  assert.match((await a('shkia tomorrow in Lakewood')).say, /Shkia tomorrow in Lakewood/i);
  assert.match((await a('mincha in Boro Park')).say, /Boro Park/); assert.strictEqual(await a('shkia in Nowhereville'), null);
  const t = await a('indoor trips within an hour'); assert.ok(t.rows.length === 6 && /w=indoor/.test(t.to) && /m=60/.test(t.to));
  const r = await a('remind me to call the school tomorrow at 9'); assert.deepStrictEqual([r.act.a, r.act.f.d, r.act.f.h], ['phrem', '2027-01-05', '09:00']);
  assert.strictEqual((await a('add milk to my to do list')).act.a, 'phtodo');
  for (const q of ['why is the sky blue', 'how do I boil an egg', 'what is the capital of France', 'how much is a stamp', 'write a letter to the landlord', 'what does mincha mean']) assert.strictEqual(await a(q), null, q);
});

test('Assistant: a fixed sample of the big practice test, every answer checked', async () => {
  const r = await require('../scripts/assistant-test').part({ total: 3000, seed: 11, i: 0, n: 1 });
  assert.deepStrictEqual(r.bad, []);
});

test('Assistant: asks before saving, keeps the conversation, tells the AI only what the AI knows', async () => {
  const sent = [];
  const s = await signed({ env: { ANTHROPIC_API_KEY: 'sk-ant-test' }, route: { 'api.anthropic.com': (u, i) => { sent.push(i.body); return { content: [{ type: 'text', text: 'Blue light scatters & <b most.' }], stop_reason: 'end_turn' }; } } });
  await s.go({ v: 'fam', a: 'phfamsave', s: 'edit', l: 'Klein', h: 'Moshe', n0: '732-555-0100' });
  const h = await s.go({ v: 'help', a: 'phask', q: 'Remind me to call the school tomorrow at 9' });
  assert.match(h, /Yes, save it/); assert.ok(!(await s.store.get(require('../src/reminders').KEY)), 'not saved yet');
  const c = /name="c" value="([0-9a-f]{12})"/.exec(h)[1];
  assert.match(await s.go({ v: 'help', a: 'phask', c, q: 'number of Moshe Klein' }), /555-0100/);
  assert.ok(!sent.length, 'the AI was not asked');
  const x = await s.go({ v: 'help', a: 'phask', c, q: 'Why is the sky blue?' });
  assert.match(x, /scatters &amp;/); assert.strictEqual(sent.length, 1); assert.doesNotMatch(sent[0], /555-0100|call the school/);
  await s.go({ v: 'help', a: 'phask', c, q: 'And at night?' }); assert.match(sent[1], /sky blue/); assert.doesNotMatch(sent[1], /555-0100/);
  clean(await s.go({ v: 'help', s: 'old' }), 'old'); clean(await s.go({ v: 'help', c }), 'again'); clean(await s.go({ v: 'help', s: 'how' }), 'how');
  assert.match(await s.go({ v: 'help', a: 'phrem', t: 'Call', d: '2027-01-05', h: '09:00', yes: '1' }), /Saved/);
  assert.match(await s.go({ v: 'help', a: 'phask', q: '4111 1111 1111 1111' }), /card number/);
  assert.match(await s.go({ v: 'help', a: 'phaskdel', all: '1' }), /Cleared/);
});
