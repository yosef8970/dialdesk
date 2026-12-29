#!/usr/bin/env node
'use strict';
// One million practice questions (owner, Dec 29): every topic Dialjet knows,
// each said many different ways: plain English, with "um" and "please",
// Yeshivish, Chasidish English, Yiddish in English letters, Yiddish letters,
// and as the phone may hear it wrong. Every sentence is made here from word
// lists and the public store, shul and item lists, never from a caller's words.
// Each sentence knows the right feature, so the understanding rules can be
// scored: right, sent to the AI helper ("ask"), or a wrong feature.
//
//   node scripts/million.js                 score 1,000,000 (4 workers, about 3 minutes)
//   node scripts/million.js 20000           score a smaller set
//   node scripts/million.js 1000000 --save  also write every sentence to build/million.tsv
//
// Not part of npm test (too slow); test/million.test.js scores a fixed sample.

const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

// ---- word lists ---------------------------------------------------------
const TOWNS = ['lakewood', 'monsey', 'boro park', 'borough park', 'williamsburg', 'flatbush', 'crown heights', 'passaic', 'teaneck',
  'far rockaway', 'five towns', 'cedarhurst', 'lawrence', 'woodmere', 'spring valley', 'new square', 'kiryas joel', 'monroe', 'airmont',
  'suffern', 'pomona', 'jackson', 'toms river', 'howell', 'baltimore', 'silver spring', 'detroit', 'southfield', 'oak park', 'cleveland',
  'chicago', 'skokie', 'los angeles', 'miami beach', 'boca raton', 'denver', 'montreal', 'queens', 'staten island', 'bergenfield',
  'englewood', 'fair lawn', 'clifton', 'highland park', 'edison', 'scranton', 'philadelphia', 'pittsburgh', 'boston', 'brookline',
  'atlanta', 'dallas', 'houston', 'st louis', 'stamford', 'new haven', 'waterbury', 'kew gardens hills', 'forest hills', 'riverdale',
  'washington heights', 'midwood', 'marine park', 'bensonhurst', 'great neck', 'west hempstead', 'valley stream', 'hewlett', 'inwood'];
const DAYS = ['', 'today', 'tomorrow', 'tonight', 'this friday', 'on sunday', 'on monday', 'on tuesday', 'on wednesday', 'on thursday', 'this shabbos', 'next week'];
const PRAY = { m: ['mincha', 'minha', 'mincha minyan', 'a mincha', 'the next mincha'], a: ['maariv', 'mariv', 'arvit', 'maariv minyan', 'the latest maariv'], s: ['shacharis', 'shachris', 'shacharit', 'a shacharis minyan', 'vasikin'] };
const ZMAN = ['shkia', 'sunset', 'candle lighting', 'licht bentching', 'plag', 'plag hamincha', 'sunrise', 'netz', 'chatzos', 'tzeis', 'havdalah', 'sof zman krias shema', 'the zmanim', 'alos hashachar'];
const CAT = ['pharmacy', 'pizza store', 'bakery', 'hardware store', 'shoe store', 'supermarket', 'grocery', 'butcher', 'fish store', 'judaica store',
  'sefarim store', 'barber', 'sheitel macher', 'dry cleaner', 'urgent care', 'dentist', 'pediatrician', 'eye doctor', 'toy store', 'furniture store',
  'bank', 'post office', 'gas station', 'car wash', 'mikvah', 'library', 'park', 'coffee shop', 'sushi place', 'bagel store', 'ice cream store',
  'electronics store', 'office supply store', 'florist', 'wig store', 'clothing store for boys', 'kosher restaurant', 'meat restaurant', 'dairy restaurant', 'tailor'];
const PEOPLE = ['moshe klein', 'avi testman', 'dovid friedman', 'mendy weiss', 'yanky schwartz', 'shloimy gross', 'chaim berger', 'yossi katz',
  'eli rosen', 'shmuel adler', 'baruch stein', 'aron levy', 'zevi green', 'nachum braun', 'pinchas roth', 'menachem fried', 'yehuda kaplan',
  'binyamin cohen', 'ari goldberg', 'yitzy feldman'];
const MAILFROM = ['rivky', 'esty', 'chani', 'the bank', 'amazon', 'my boss', 'the school', 'the yeshiva', 'mendy', 'shimon', 'tatty', 'the shul', 'con ed', 'verizon'];
const GEMACH = ['crib', 'wheelchair', 'folding table', 'chairs', 'wedding gown', 'tablecloths', 'hot water urn', 'stroller', 'pack and play', 'medical equipment',
  'walker', 'breast pump', 'baby clothes', 'sheitel', 'costume', 'car seat', 'shabbos lamp', 'crutches', 'humidifier', 'tallis'];
const CITIES = ['miami', 'orlando', 'los angeles', 'chicago', 'london', 'israel', 'tel aviv', 'montreal', 'toronto', 'cleveland', 'baltimore', 'atlanta', 'phoenix', 'boston', 'denver'];
const HOLI = ['chanukah', 'purim', 'pesach', 'shavuos', 'sukkos', 'rosh hashana', 'yom kippur', 'tu bishvat', 'lag baomer', 'tisha bav', 'simchas torah', 'shushan purim', 'the next fast day', 'rosh chodesh'];
const CANT = ['wake me up at six', 'wake me up tomorrow at seven thirty', 'remind me to call my mother', 'remind me about the bris on sunday', 'when is the next bus to manhattan',
  'is there an apartment for rent in lakewood', 'whose wedding is tonight', 'any simchas this week', 'when does the bus to monsey leave', 'remind me to take my pills'];
const FILL_PRE = ['', '', '', 'um ', 'uh ', 'hi ', 'hello ', 'yes ', 'so ', 'okay ', 'listen ', 'please ', 'can you tell me ', 'i wanted to know ', 'do you know ', 'hi dialjet ', 'um so ', 'excuse me '];
const FILL_POST = ['', '', '', ' please', ' thank you', ' thanks', ' for me', ' now', ' if you can'];

// ---- topics: each makes [sentence, expected] ------------------------------
// expected: { do: [accepted names], slot: [field, must contain] }
const T = [];
function add(name, weight, fn) { T.push({ name, weight, fn }); }
const pick = (a, r) => a[Math.floor(r() * a.length)];
const day = (r) => pick(DAYS, r);
const sp = (s) => s.replace(/\b(a|any|next|the next|the latest|i need a|is there a) (a|the next|the latest|the) /g, '$1 ').replace(/\b(a|an) (a|an|the) /g, '$2 ').replace(/\s+/g, ' ').trim();
const first = (s) => s.replace(/^(the|a) /, '').split(' ')[0];

add('minyan', 10, (r) => {
  const k = pick(['m', 'a', 's'], r), p = pick(PRAY[k], r), t = pick(TOWNS, r), d = day(r);
  const f = pick([
    `when is ${p} in ${t} ${d}`, `what time is ${p} in ${t} ${d}`, `${p} in ${t} ${d}`, `where can i daven ${p} in ${t} ${d}`,
    `is there a ${p} in ${t} ${d}`, `i need a ${p} in ${t}`, `find me ${p} in ${t} ${d}`, `${p} minyanim in ${t}`, `when's ${p} by ${t} ${d}`,
    `what's the latest ${p} in ${t}`, `any ${p} left in ${t} ${d}`, `where is there still ${p} in ${t}`, `next ${p} in ${t}`,
    `ven iz ${p} in ${t} ${d}`, `vi shpet iz ${p} in ${t}`, `vu ken men davenen ${p} in ${t}`, `vos iz di tsayt fun ${p} in ${t}`]
  , r);
  return [f, { do: /latest/.test(f) && k === 's' ? ['minyan', 'zmanim'] : ['minyan'], slot: ['place', t.split(' ')[0]] }];
});
add('zmanim', 7, (r) => {
  const z = pick(ZMAN, r), t = pick(TOWNS, r), d = day(r);
  const f = pick([`when is ${z} in ${t} ${d}`, `what time is ${z} in ${t} ${d}`, `${z} in ${t} ${d}`, `what's ${z} ${d} in ${t}`,
    `tell me ${z} for ${t} ${d}`, `when is ${z} ${d} in ${t}`, `what is the zman for ${z} in ${t}`, `ven iz ${z} in ${t} ${d}`], r);
  return [f, { do: ['zmanim'], slot: ['place', t.split(' ')[0]] }];
});
add('weather', 6, (r) => {
  const t = pick(TOWNS, r), d = day(r);
  const f = pick([`what is the weather in ${t} ${d}`, `weather ${d} in ${t}`, `is it going to rain in ${t} ${d}`, `how cold will it be in ${t} ${d}`,
    `will it snow in ${t} ${d}`, `what's the forecast for ${t} ${d}`, `do i need an umbrella in ${t} ${d}`, `how hot is it in ${t} ${d}`,
    `vos iz der veter in ${t} ${d}`, `vus iz di veter in ${t}`, `vet regenen in ${t} ${d}`, `is it going to be windy in ${t}`], r);
  return [f, { do: ['weather'] }];
});
add('nearby', 9, (r) => {
  const c = pick(CAT, r), t = pick(TOWNS, r);
  const f = pick([`${c} in ${t}`, `find a ${c} in ${t}`, `is there a ${c} in ${t}`, `where is the nearest ${c} in ${t}`, `i need a ${c} near ${t}`,
    `a good ${c} in ${t}`, `can you find me a ${c} in ${t}`, `what ${c} is open now in ${t}`, `looking for a ${c} in ${t}`, `the closest ${c} to ${t}`,
    `vu iz du a ${c} in ${t}`, `ich zuch a ${c} in ${t}`], r);
  return [f, { do: ['nearby'], slot: ['what', c.split(' ')[0]] }];
});
add('store', 9, (r, D) => {
  const s = pick(D.stores, r);
  const f = pick([`call ${s}`, `call ${s} please`, `i want to call ${s}`, `connect me to ${s}`, `dial ${s}`, `phone ${s}`, `get me ${s}`,
    `what is the number for ${s}`, `${s} phone number`, `rif ${s}`, `farbind mich mit ${s}`], r);
  return [f, { do: ['call', 'nearby', 'find'], slot: ['name|what', first(s)] }];
});
add('hours', 5, (r, D) => {
  const s = pick(D.stores, r);
  const f = pick([`is ${s} open`, `is ${s} open now`, `what time does ${s} close`, `when does ${s} open`, `${s} hours`, `until when is ${s} open`,
    `is ${s} open on sunday`, `what are the hours of ${s}`], r);
  return [f, { do: ['nearby', 'call'], slot: ['name|what', first(s)] }];
});
add('shoplist', 7, (r, D) => {
  const it = pick(D.items, r);
  const f = pick([`add ${it} to my list`, `put ${it} on the shopping list`, `add ${it}`, `i need ${it}`, `order ${it}`, `buy ${it}`,
    `write down ${it}`, `put ${it} on my list`, `we are out of ${it}`, `add ${it} to the shopping list please`, `leyg arayn ${it}`, `ich darf ${it}`], r);
  return [f, { do: ['shop', 'bestprice', 'list'] }];
});
add('price', 4, (r, D) => {
  const it = pick(D.items, r), t = pick(TOWNS, r);
  const f = pick([`how much is ${it}`, `price of ${it}`, `what's the best price for ${it}`, `cheapest ${it}`, `how much does ${it} cost`,
    `compare prices for ${it}`, `what is ${it} going for in ${t}`, `where is ${it} cheapest`], r);
  return [f, { do: ['bestprice'] }];
});
add('email', 6, (r) => {
  const n = pick(MAILFROM, r), d = pick(['', ' today', ' this morning', ' yesterday', ' this week'], r);
  const f = pick([`read my emails`, `any new emails`, `check my email`, `do i have mail`, `any emails from ${n}${d}`, `read me the email from ${n}`,
    `did ${n} email me${d}`, `what did ${n} write${d}`, `how many emails do i have`, `my emails${d}`, `is there an email from ${n}`,
    `hob ich a imayl fun ${n}`, `lein mir di imaylen`], r);
  return [f, { do: ['email', 'mailq', 'mailfrom', 'mailcount', 'mailfind'] }];
});
add('packages', 4, (r) => {
  const s = pick(['amazon', 'target', 'walmart', 'ebay', 'shein', 'best buy', 'the pharmacy', 'ups', 'fedex'], r);
  const f = pick([`where is my package`, `track my order`, `when is my ${s} package coming`, `did my ${s} order ship`, `my packages`,
    `when will my order from ${s} arrive`, `is my ${s} delivery coming today`, `vu iz mayn pekl`], r);
  return [f, { do: ['packages', 'orders'] }];
});
add('directions', 5, (r, D) => {
  const t = pick(TOWNS, r), s = pick(D.stores, r);
  const f = pick([`directions to ${t}`, `how do i get to ${s}`, `how far is ${t}`, `how long does it take to get to ${t}`, `directions to ${s} in ${t}`,
    `how long from ${pick(TOWNS, r)} to ${t}`, `take me to ${t}`, `what is the fastest way to ${t}`, `vi azoy kum ich tsu ${t}`], r);
  return [f, { do: ['directions'] }];
});
add('gemach', 4, (r) => {
  const g = pick(GEMACH, r), t = pick(TOWNS, r);
  const f = pick([`${g} gemach in ${t}`, `where can i borrow a ${g}`, `is there a gemach for a ${g} in ${t}`, `i need to borrow a ${g}`,
    `a gemach that lends a ${g}`, `where can you borrow ${g} in ${t}`, `vu ken ich borgn a ${g}`], r);
  return [f, { do: ['gemach'] }];
});
add('person', 4, (r) => {
  const p = pick(PEOPLE, r), t = pick(TOWNS, r), last = p.split(' ')[1];
  const f = pick([`what is ${p}'s number in ${t}`, `the phone number of ${p} in ${t}`, `i need the number for ${p} in ${t}`, `find ${p} in ${t}`,
    `what's ${p}'s phone number`, `the number for ${last} in ${t}`, `do you have a number for ${p} in ${t}`, `vos iz ${p}s telefon numer in ${t}`], r);
  return [f, { do: ['find'] }];
});
add('outings', 4, (r) => {
  const t = pick(TOWNS, r);
  const f = pick([`trips near ${t}`, `things to do with kids near ${t}`, `where can we take the kids ${pick(['on sunday', 'today', 'on chol hamoed', ''], r)} near ${t}`,
    `outings near ${t}`, `fun places for children in ${t}`, `a day trip near ${t}`, `what is there to do in ${t} with kids`], r);
  return [f, { do: ['outings'] }];
});
add('flights', 3, (r) => {
  const c = pick(CITIES, r);
  const f = pick([`flights to ${c}`, `find me a flight to ${c}`, `how much is a ticket to ${c}`, `cheap flights to ${c} next week`, `when is the next flight to ${c}`,
    `i want to fly to ${c}`], r);
  return [f, { do: ['flights'] }];
});
add('car', 3, (r) => {
  const t = pick(TOWNS, r);
  const f = pick([`i need a car service`, `get me a taxi`, `call a cab to ${t}`, `car service to ${t}`, `i need a ride to ${t}`, `order me a car to the airport`,
    `a taxi from ${t}`, `ich darf a kar`], r);
  return [f, { do: ['car'] }];
});
add('holiday', 3, (r) => {
  const h = pick(HOLI, r);
  const f = pick([`when is ${h}`, `what day is ${h} this year`, `when does ${h} start`, `how many days until ${h}`, `ven iz ${h}`], r);
  return [f, { do: ['holiday', 'today', 'zmanim', 'fast'] }];
});
add('today', 3, (r) => {
  const f = pick([`what is the parsha this week`, `what's this week's parsha`, `what is today's hebrew date`, `what day is it today in the jewish calendar`,
    `which parsha is this shabbos`, `vus iz di parshe`, `what is the date today`], r);
  return [f, { do: ['today', 'clock'] }];
});
add('money', 3, (r, D) => {
  const s = pick(D.stores, r);
  const f = pick([`what is my balance`, `how much money do i have in the bank`, `how much did i spend at ${s}`, `my bank balance`, `how much is on my credit card`,
    `what did i spend this month`, `when is my credit card bill due`], r);
  return [f, { do: ['balance', 'money', 'bill'] }];
});
add('simple', 3, (r) => {
  const pairs = [['what is the daf yomi today', 'cant'], ['what time is it', 'clock'], ['what is the news', 'news'], ['read me the news', 'news'], ['how is the stock market', 'markets'],
    ['help', 'help'], ['what can you do', 'help'], ['repeat that', 'repeat'], ['say that again', 'repeat'], ['main menu', 'main'], ['go back to the main menu', 'main']];
  const [f, d] = pick(pairs, r); return [f, { do: [d] }];
});
add('cant', 2, (r) => [pick(CANT, r), { do: ['cant'] }]);

// ---- styles: how it is said or heard ---------------------------------------
const HEARD = [[/\bmincha\b/, 'mint ca'], [/\bmaariv\b/, 'my reave'], [/\bshkia\b/, 'she kia'], [/\blakewood\b/, 'lake wood'], [/\bmonsey\b/, 'mon see'],
  [/\bshacharis\b/, 'sha harris'], [/\bweather\b/, 'whether'], [/\bemails?\b/, 'e mails'], [/\bgemach\b/, 'gamach'], [/\bwilliamsburg\b/, 'williams burg'],
  [/\bpassaic\b/, 'pa sake'], [/\bcandle lighting\b/, 'candle light in'], [/\bboro park\b/, 'borrow park'], [/\bzmanim\b/, 'the manim'], [/\bplag\b/, 'plug'],
  [/\bwhat is\b/, 'whats'], [/\bwhere\b/, 'wear'], [/\bdirections\b/, 'directions'], [/\bpharmacy\b/, 'farm a sea'], [/\bteaneck\b/, 'tea neck']];
function style(s, r) {
  const k = r();
  if (k < 0.55) return s;
  if (k < 0.8) return sp(pick(FILL_PRE, r) + s + pick(FILL_POST, r));
  let o = s; for (const [a, b] of HEARD) if (a.test(o) && r() < 0.6) o = o.replace(a, b);
  return o === s ? sp(pick(FILL_PRE, r) + s) : o;
}

// ---- making the set ------------------------------------------------------
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function data() {
  const root = path.join(__dirname, '..', 'src');
  const stores = require(path.join(root, 'community-data')).stores
    .filter((s) => s[1] && /restaurant|grocery|bakery|supermarket|pharmac|shoe|cloth|judaica|furniture|butcher|gift|jewel|toy|book|sefarim|pizza|fish|wine|hardware|electronic/i.test(s[1]))
    .map((s) => s[0].toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim()).filter((n) => n.length >= 5 && n.split(' ').length <= 4 && !/\b(bais|beis|beth|congregation|shul|yeshiva|medrash|kollel|minyan)\b/.test(n));
  const sh = require(path.join(root, 'shop-data'));
  const items = [...sh.everyday, ...sh.top].map((x) => String(x).toLowerCase()).filter((x) => x.split(' ').length <= 5);
  return { stores: [...new Set(stores)], items: [...new Set(items)] };
}
function make(n, seed = 29) {
  const D = data(), r = rng(seed), out = [], seen = new Set();
  const bag = []; for (const t of T) for (let i = 0; i < t.weight; i++) bag.push(t);
  let tries = 0;
  while (out.length < n && tries < n * 30) {
    tries++;
    const t = pick(bag, r); const [s0, exp] = t.fn(r, D); const s = style(sp(s0), r);
    if (seen.has(s)) continue; seen.add(s); out.push([s, t.name, exp]);
  }
  return out;
}

// ---- scoring -----------------------------------------------------------
const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function score(rules, s, exp) {
  let got; try { got = rules(s); } catch (e) { return ['wrong', { do: 'crash', err: String(e.message || e) }]; }
  if (!got || got.do === 'ask' || got.do === 'jumble') return ['ask', got || {}];
  if (!exp.do.includes(got.do)) return ['wrong', got];
  if (exp.slot) {
    const [fields, want] = exp.slot; const v = fields.split('|').map((f) => got[f]).filter(Boolean).join(' ');
    if (v && !norm(v).includes(norm(want)) && !norm(want).includes(norm(v).slice(0, 4))) return ['slot', got];
  }
  return ['right', got];
}

if (!isMainThread) {
  const { rules } = require(path.join(__dirname, '..', 'src', 'intent'));
  const res = [];
  for (const [s, topic, exp] of workerData.rows) { const [k, got] = score(rules, s, exp); res.push(k === 'right' ? [topic, k] : [topic, k, s, got.do || '']); }
  parentPort.postMessage(res);
} else if (require.main === module) {
  const n = Number(process.argv[2]) || 1000000, save = process.argv.includes('--save');
  const t0 = Date.now(); const rows = make(n);
  console.log(`made ${rows.length} different sentences in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (save) { const fs = require('fs'); const dir = path.join(__dirname, '..', 'build'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'million.tsv'), 'sentence\ttopic\texpected\n' + rows.map((x) => `${x[0]}\t${x[1]}\t${x[2].do.join('|')}`).join('\n')); }
  const W = Math.max(1, Math.min(4, require('os').cpus().length)), size = Math.ceil(rows.length / W);
  Promise.all(Array.from({ length: W }, (_, i) => new Promise((ok, bad) => { const w = new Worker(__filename, { workerData: { rows: rows.slice(i * size, (i + 1) * size) } }); w.on('message', ok); w.on('error', bad); })))
    .then((parts) => {
      const all = parts.flat(), by = {}, miss = {};
      for (const [t, k, s, d] of all) { const b = by[t] || (by[t] = { n: 0, right: 0, ask: 0, wrong: 0, slot: 0 }); b.n++; b[k]++; if (k !== 'right') (miss[t] || (miss[t] = [])).length < 8 && miss[t].push(`${k} -> ${d}: ${s}`); }
      const tot = { n: 0, right: 0, ask: 0, wrong: 0, slot: 0 }; for (const b of Object.values(by)) for (const k in tot) tot[k] += b[k];
      const pc = (a, b) => (100 * a / b).toFixed(1).padStart(5) + '%';
      console.log('topic         count   right   to AI   wrong  wrong detail');
      for (const [t, b] of Object.entries(by).sort((a, c) => c[1].n - a[1].n)) console.log(`${t.padEnd(12)} ${String(b.n).padStart(6)} ${pc(b.right, b.n)} ${pc(b.ask, b.n)} ${pc(b.wrong, b.n)} ${pc(b.slot, b.n)}`);
      console.log(`${'ALL'.padEnd(12)} ${String(tot.n).padStart(6)} ${pc(tot.right, tot.n)} ${pc(tot.ask, tot.n)} ${pc(tot.wrong, tot.n)} ${pc(tot.slot, tot.n)}   (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      if (process.argv.includes('--misses')) for (const [t, m] of Object.entries(miss)) console.log(`\n${t}:\n  ` + m.join('\n  '));
    });
}
module.exports = { make, score, T };
