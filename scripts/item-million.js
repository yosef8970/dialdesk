#!/usr/bin/env node
'use strict';
// What is the item, and is it one at all (owner, Jan 1). Made-up sentences:
//   items     known things with the words people put around them
//   problems  "something to get my fruit flies away"
//   davening  minyan, Shacharis, Mincha, Maariv as the phone mishears them,
//             split into other English words that sound alike
//   nonsense  words that are no item at all
// Right: the item without the words around it; davening understood or asked
// about; nonsense asked about. WRONG: shopping for davening or nonsense
// without asking, or for the wrong words.
// "short": a word like "super" or "perfect" that is part of the product's
// own name was left out (the search still finds it).
//   node scripts/item-million.js 1000000 1      (count, seed)
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const R = (p) => require(path.join(__dirname, '..', 'src', p));
const rng = (a) => () => { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

const WANT = ['i want', 'i want a', 'i need', 'i need a', 'i want to buy', 'i want to buy a', 'i need to get a', 'get me', 'find me a', 'i am looking for a', "i'm looking for", 'looking for a', 'can you find me a', 'order', 'buy', 'i would like a', 'we need', 'i wanna buy', 'i need to buy some', 'where can i get a'];
const PRAISE = ['', '', '', 'great', 'good', 'really good', 'nice', 'very good', 'the best', 'a really nice', 'amazing', 'high quality', 'decent', 'super', 'some', 'some good', 'new', 'strong', 'reliable', 'perfect', 'one of those'];
const TAIL = ['', '', '', '', 'please', 'for me', 'thanks', 'for my wife', 'for my house', 'that works', 'that works well', 'that is not too expensive', 'that lasts', 'today', 'for my son', 'right now', 'or something', 'if possible', 'that does not break', 'on sale'];
const PRE = ['', '', '', 'um', 'uh', 'hi', 'okay', 'so', 'listen', 'yes', 'hello', 'please'];
const PROB = [
  ['fruit fly trap', ['fruit flies', 'fruit flys', 'fruit fly', 'gnats', 'the fruit flies', 'all my fruit flies']], ['fly trap', ['flies', 'house flies', 'the flies']], ['mosquito repellent', ['mosquitoes', 'the mosquitos']], ['mouse trap', ['mice', 'a mouse', 'the mice']], ['roach killer', ['roaches', 'cockroaches', 'water bugs']],
  ['ant traps', ['ants', 'the ants']], ['bed bug spray', ['bed bugs']], ['moth traps', ['moths']], ['mold remover', ['mold', 'the mold', 'mildew']], ['rust remover', ['rust']], ['odor eliminator', ['a bad smell', 'the smell', 'bad odors']], ['stain remover', ['a stain', 'stains', 'a spot on my shirt']], ['lice treatment', ['lice']], ['spider killer', ['spiders']]];
const PFRAME = [(x) => `i need something to get ${x} away`, (x) => `i need something to get rid of ${x}`, (x) => `i want something for ${x}`, (x) => `something to kill ${x}`, (x) => `i need something that gets rid of ${x}`, (x) => `what can i get to get rid of ${x}`, (x) => `i have ${x} in my house and i need something to help`, (x) => `i need something to keep ${x} away`, (x) => `get me something against ${x}`, (x) => `i need a good thing to stop ${x}`, (x) => `how do i get rid of ${x}`];
const JOB = [['can opener', 'i need something to open cans'], ['phone charger', 'i need something to charge my phone'], ['drain cleaner', 'i need something for a clogged drain'], ['toilet plunger', 'my toilet is clogged i need something'], ['carpet stain remover', 'i need something to get a stain out of my carpet'], ['ice melt', 'i need something to melt the ice'], ['thermos', 'i need something to keep my coffee hot'], ['glass cleaner', 'i want something to clean my windows'], ['oven cleaner', 'i need something to clean my oven'], ['floor cleaner', 'i need something to wash the floor'], ['silver polish', 'i want something to polish my silver'], ['ear plugs', 'i need something to block out the noise'], ['thermometer', 'i need something to check my fever'], ['dandruff shampoo', 'i need something for dandruff'], ['hangers', 'i need something to hang my shirts'], ['cooler', 'i need something to keep my drinks cold']];
const DAV = [['s', ['shacharis', 'shachris', 'shacharit']], ['m', ['mincha', 'mincha']], ['a', ['maariv', 'mayriv']], ['n', ['minyan', 'minyan']]];
const DFRAME = [(x) => `i want a minyan ${x}`, (x) => `i want ${x}`, (x) => `i need ${x}`, (x) => `i want a ${x}`, (x) => `i need a minyan for ${x}`, (x) => `find me ${x}`, (x) => `i want a minion ${x}`, (x) => `i want a ${x} minyan`, (x) => `get me a ${x}`, (x) => `i'm looking for ${x}`, (x) => `i want to go to ${x}`, (x) => `i need a ${x} now`];
const NON = 'zorb flibber quanticle brobny splunt wendle trask glimmet florp dringle vexity bozzle crandish plunket snorvel gribble thwack morbid juniper tuesday elbow seventeen whisper gravity ancient almost beneath forever maybe october slowly kingdom'.split(' ');

// A word as the phone hears it: one to three other words that sound alike.
let EN = null;
function english() {
  if (EN) return EN;
  const fs = require('fs'); const w = new Map();
  for (const f of ['README.md', 'MENUS.md']) for (const x of fs.readFileSync(path.join(__dirname, '..', f), 'utf8').toLowerCase().match(/[a-z]{2,8}/g) || []) w.set(x, 1);
  for (const x of 'shock shaka rest race reese rice mint man men cha chat char my reef rev leave mar riv mini on million minion menu union many yen shop shot shake shocker shark her harris rich reach shack shucks ress risk marry of mary have merry move mean ja jaw main min chah ma are if arrive sugar sacred secret'.split(' ')) w.set(x, 1);
  const { sound } = R('fixword'); EN = [...w.keys()].map((x) => [x, sound(x)]).filter((x) => x[1].length >= 1);
  return EN;
}
const MEMO = new Map();
function heardAs(word) {
  if (MEMO.has(word)) return MEMO.get(word);
  const { sound, soundApart } = R('fixword'), out = new Set();
  const near = (part, lim) => english().filter((x) => soundApart(sound(part), x[1], lim) <= lim && x[0] !== word).map((x) => x[0]).slice(0, 25);
  for (const x of near(word, 0.22)) out.add(x);
  for (let i = 2; i <= word.length - 2; i++) for (const a of near(word.slice(0, i), 0.2)) for (const b of near(word.slice(i), 0.2)) { if (soundApart(sound(a + b), sound(word), 0.24) <= 0.24) out.add(`${a} ${b}`); }
  const r = [...out]; MEMO.set(word, r); return r;
}
function make(seed) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)];
  const W = R('whatitem'), d = R('shop-data');
  const non = NON.filter((x) => !W.known(x)), goods = [...W.GOODS].filter((x) => !/(?:sss|es)s$/.test(x)), groc = [...new Set([...d.top, ...d.everyday].map(W.norm))].filter((x) => x.length > 2);
  const sp = (...a) => a.filter(Boolean).join(' ').replace(/\b(a|an|some|the) (a|an|some|the) /g, '$2 ').replace(/\s+/g, ' ').trim();
  return () => {
    const k = r();
    if (k < 0.45) { const item = r() < 0.5 ? pick(goods) : pick(groc); return { kind: 'item', want: item, s: sp(pick(PRE), pick(WANT), pick(PRAISE), item, pick(TAIL)) }; }
    if (k < 0.6) { if (r() < 0.3) { const [w, s] = pick(JOB); return { kind: 'problem', want: w, s: sp(pick(PRE), s, pick(['', '', 'please', 'thanks'])) }; } const [w, xs] = pick(PROB); return { kind: 'problem', want: w, s: sp(pick(PRE), pick(PFRAME)(pick(xs)), pick(['', '', 'please', 'quickly', 'thanks'])) }; }
    if (k < 0.9) { const [p, xs] = pick(DAV), x = pick(xs), plain = r() < 0.25; return { kind: plain ? 'davening' : 'misheard', want: p, s: sp(pick(PRE), pick(DFRAME)(plain ? x : pick(heardAs(x)) || x), pick(['', '', 'please', 'now', 'today', 'tomorrow'])) }; }
    return { kind: 'nonsense', want: '', s: sp(pick(PRE), pick(WANT), pick(non), r() < 0.6 ? pick(non) : '', pick(['', '', 'please'])) };
  };
}
function judge(t) {
  const I = R('intent'), W = R('whatitem');
  const it = I.rules(t.s), w = W.settle(t.s, it), g = w || it;
  const same = (a, b) => { const k = (x) => W.norm(x).replace(/[^a-z0-9]/g, '').replace(/s$/, ''); return k(a) === k(b) || W.strip(a) === W.strip(b); };
  const show = `${g.do} ${g.item || g.what || g.prayer || g.name || ''}`;
  if (t.kind === 'item' || t.kind === 'problem') {
    if (/^(?:shop|bestprice|list)$/.test(g.do)) { const got = g.items && g.items.length ? g.items.join(' and ') : g.item || ''; return [same(got, t.want) ? 'right' : ` ${W.norm(t.want)}`.endsWith(` ${W.norm(got)}`) && got.includes(' ') ? 'short' : 'wrong', show]; }
    return [g.do === 'check' || g.do === 'ideas' ? 'asked' : g.do === 'ask' ? 'assistant' : 'other', show];
  }
  if (t.kind === 'nonsense') return [g.do === 'check' ? 'right' : g.do === 'ask' ? 'assistant' : g.do === 'shop' ? 'wrong' : 'other', show];
  if (g.do === 'minyan') return ['right', show];
  // "I want mint": the very words of an item; nobody could tell.
  if (g.do === 'shop' && (W.listed(g.item) || W.GOODS.has(g.item))) return ['twin', show];
  if (g.do === 'check') return [g.name ? 'right' : 'asked', show];
  return [g.do === 'shop' || g.do === 'bestprice' ? 'wrong' : g.do === 'ask' ? 'assistant' : 'other', show];
}
function run(seed, count, show = 0) {
  const next = make(seed), c = {}, bad = [], n = {};
  for (let i = 0; i < count; i++) { const t = next(), [k, got] = judge(t); const o = c[t.kind] || (c[t.kind] = { n: 0, right: 0, asked: 0, assistant: 0, other: 0, twin: 0, short: 0, wrong: 0 }); o.n++; o[k]++; const b = `${t.kind} ${k}`; if (k !== 'right' && (n[b] = (n[b] || 0) + 1) <= show) bad.push(`${k.toUpperCase()} ${t.kind}: "${t.s}" -> ${got}${t.want ? ` (meant ${t.want})` : ''}`); }
  return { c, bad };
}
if (isMainThread && require.main === module) {
  const count = Number(process.argv[2] || 200000), seed = Number(process.argv[3] || 1), show = Number(process.argv[4] || 4), N = 4, t0 = Date.now();
  Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: { seed: seed * 1000 + i, count: Math.ceil(count / N), show } }); w.on('message', ok); w.on('error', no); }))).then((rs) => {
    const t = {}; for (const x of rs) for (const k in x.c) for (const y in x.c[k]) { t[k] = t[k] || {}; t[k][y] = (t[k][y] || 0) + x.c[k][y]; }
    const all = {}; for (const k in t) for (const y in t[k]) all[y] = (all[y] || 0) + t[k][y]; t.ALL = all;
    for (const k in t) console.log(k.padEnd(10), ...Object.entries(t[k]).map(([y, v]) => (y === 'n' ? String(v).padStart(8) : `${y} ${(100 * v / t[k].n).toFixed(2)}%`)));
    console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
    for (const x of rs) for (const b of x.bad) console.log(b);
    process.exit(0);
  });
} else if (!isMainThread) parentPort.postMessage(run(workerData.seed, workerData.count, workerData.show));
module.exports = { make, run, judge };
