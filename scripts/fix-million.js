'use strict';
// Made-up mishearings and corrections, by the million (owner, Jan 1).
//   node scripts/fix-million.js [count] [seed] [show]
// A sentence is said, one word is heard as another word that sounds like it,
// and the caller corrects it in one of many ways. Counted: mended right,
// asked, not noticed, and mended WRONG (the one that must be 0). Also new
// requests said after a sentence, which must not be taken for a correction.
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const os = require('os');
const F = require('../src/fixword');
function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NAMES = 'moishy yanky chaim shmuel rivky sury esty yossi mendy duvid hershy pinny shloimy malky chany leah rochel dovid eli benny ari shimmy tzvi nachman baruch motty fishel zalmy gitty toby'.split(' ');
const TOWNS = ['lakewood', 'monsey', 'brooklyn', 'passaic', 'jackson', 'howell', 'toms river', 'teaneck', 'monroe', 'williamsburg', 'flatbush', 'boro park', 'clifton', 'baltimore', 'cleveland', 'detroit', 'chicago', 'miami', 'queens', 'far rockaway', 'cedarhurst', 'spring valley', 'new square', 'linden', 'edison', 'deal', 'elizabeth', 'scranton', 'waterbury', 'dallas'];
const DAVEN = ['mincha', 'maariv', 'shacharis'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'shabbos', 'tomorrow'];
const TEMPL = {
  item: ['how much are X', 'how much is X at walmart', 'order X', 'add X to my list', 'what is the price of X', 'i need two boxes of X', 'what sizes does X come in', 'who makes X', 'where can i buy X in lakewood', 'find me the cheapest X', 'what is the most popular X', 'i want to buy X for shabbos', 'compare X and tide', 'how much is a case of X'],
  town: ['when is mincha in X', 'what is the weather in X tomorrow', 'directions to X', 'when is candle lighting in X', 'find a pharmacy in X', 'how far is it to X', 'is there traffic to X', 'kosher pizza in X', 'next maariv in X tonight'],
  name: ['call X', 'email X that i will be late', 'read my email from X', 'remind me to call X at four', 'what is the number of X', 'tell X i am on the way'],
  daven: ['when is X in lakewood', 'next X near me', 'what time is X in monsey tomorrow'],
  day: ['what is the weather on X', 'when is mincha in lakewood on X', 'remind me X to pay the bill'],
};
// The ways a correction is said: W the right word, M the wrong one heard.
const SAY = [['W', 6], ['no W', 4], ['no, W', 3], ['W please', 1], ['i said W', 4], ['no i said W', 3], ['i meant W', 3], ['not M, W', 4], ['not M W', 3], ['no not M W', 2], ['not M, i said W', 2], ["it's W", 2], ["it's not M it's W", 3], ["i didn't say M i said W", 3], ['i did not mean M, i meant W', 2], ['W not M', 3], ['i said W not M', 3], ['change M to W', 2], ['instead of M i said W', 1], ['M should be W', 2], ['sorry, W', 1], ['actually W', 1], ['W, i said', 1], ['the word is W', 1], ['you heard M but i said W', 1], ['replace M with W', 1], ['no no W', 1]];
const NEWASK = ['call TOWNPERSON', 'what time is it', 'read my email', 'thank you', 'yes', 'goodbye', 'help', 'what is the weather', 'go back', 'repeat that', 'send a fax', 'my packages', 'next', 'more', 'okay', 'stop', 'weather', 'news', 'my packages', 'shopping', 'zmanim', 'minyan', 'my emails', 'email', 'directions', 'calls', 'money', 'today', 'main menu', 'repeat', 'louder', 'slower', 'no thank you', 'no the first one', 'no more', 'no i am done', 'no the other one', 'no that is all', 'the cheapest', 'the cheapest one', 'no something cheaper', 'not too expensive', 'good quality but not too expensive', 'the second one', 'no wait', 'actually never mind', 'no go back', 'sorry what', 'sorry repeat that', 'i said go back', 'i said yes', 'i said no', 'the most popular', 'no cheaper', 'the best one', 'a bigger one', 'not now', 'not today', 'no not now', 'no', 'it is okay', 'no it is good', 'it is not for me', 'not really', 'no problem', "i don't know", 'i meant what i said'];
function pools() {
  const sh = require('../src/shop-data');
  const it = new Set(); for (const i of [...sh.everyday, ...sh.top]) { const t = F.norm(i); if (t.length >= 4 && t.split(' ').length <= 2 && /^[a-z' ]+$/.test(t)) it.add(t); }
  try { for (const b of require('../src/brands-data').brands.slice(0, 3000)) { const t = F.norm(b[0]); if (t.length >= 4 && t.split(' ').length <= 2 && /^[a-z' ]+$/.test(t) && !/^no /.test(t)) it.add(t); } } catch { /* none yet */ }
  const words = new Set(); for (const i of [...sh.all, ...sh.everyday]) for (const w of F.norm(i).split(' ')) if (w.length >= 3 && /^[a-z]+$/.test(w)) words.add(w);
  for (const w of 'members weather whether school people paper papers number hunger tighter tired hired bed read red led said send sand hand band land mask ask task pass past fast last list mist missed waiter later letter better butter bitter matter water daughter order border older shoulder soldier folder holder colder mother brother other another making taking monkey money mommy tommy jimmy shimmer simmer summer dinner winner spinner center enter winter printer painter pointer lake lick luck look wood good would could should hood food mood move more door floor four for poor pour tour hour our power tower flower shower lower slower blower'.split(' ')) words.add(w);
  return { items: [...it], words: [...words] };
}
// For a word: real words that sound like it (what the phone hears instead).
function near(w, words, r, want = 6) {
  const out = []; const n = F.sound(w).length;
  for (let k = 0, i = Math.floor(r() * words.length); k < words.length && out.length < want; k++, i = (i + 1) % words.length) { const x = words[i]; if (x === w || Math.abs(x.length - w.length) > 3 || Math.abs(F.sound(x).length - n) > 2) continue; const d = F.apart(x, w); if (d > 0 && d <= 0.34) out.push(x); }
  return out;
}
function kindOf() {
  const t = new Set(TOWNS), d = new Set(DAVEN), y = new Set(DAYS); let I = null;
  return (w) => { I = I || require('../src/intent').shopItemLike; if (t.has(w)) return 'town'; if (d.has(w)) return 'daven'; if (y.has(w)) return 'day'; return w.length >= 3 && I(w) ? 'item' : ''; };
}
const BUSY = new Set(['shop', 'bestprice', 'ask', 'call', 'find', 'nearby', 'directions', 'zmanim0']);
const busy = (w) => !BUSY.has(require('../src/intent').rules(w).do);
function run(count, seed, show) {
  const r = rng(seed); const P = pools(); const kind = kindOf(); const pick = (a) => a[Math.floor(r() * a.length)];
  const res = { n: 0, right: 0, same: 0, asked: 0, missed: 0, wrong: 0, neg: 0, negOk: 0, byForm: {}, bad: [] };
  const cache = new Map();
  const total = SAY.reduce((a, x) => a + x[1], 0);
  const form = () => { let x = r() * total; for (const [f, w] of SAY) { x -= w; if (x < 0) return f; } return 'W'; };
  const targets = { item: P.items, town: TOWNS, name: NAMES, daven: DAVEN, day: DAYS };
  // Each worker its own slice of the words, so together they cover them all.
  const some = Array.from({ length: 700 }, () => pick(P.items));
  targets.item = some;
  while (res.n + res.neg < count) {
    const k = pick(['item', 'item', 'item', 'item', 'town', 'name', 'daven', 'day']);
    const w = pick(targets[k]); const tm = pick(TEMPL[k]);
    if (!cache.has(w)) cache.set(w, near(w.replace(/ /g, ''), P.words, r));
    const hs = cache.get(w); if (!hs.length) { if (cache.size > 760) break; continue; }
    const m = pick(hs); if (` ${tm} `.includes(` ${m} `)) continue; // the same word twice: nobody could tell which
    const truth = F.norm(tm.replace('X', w)); const heard = F.norm(tm.replace('X', m));
    if (r() < 0.12) { // a new request, not a correction
      res.neg++; const q = pick(NEWASK).replace('TOWNPERSON', pick(NAMES)); const f = F.fix(heard, q, { kind, busy });
      if (!f) res.negOk++; else if (res.bad.length < show) res.bad.push(`NEW  "${heard}" + "${q}" -> ${JSON.stringify(f)}`);
      continue;
    }
    res.n++; const fm = form(); const said = fm.replace(/W/g, w).replace(/M/g, m);
    const f = F.fix(heard, said, { kind, busy }); const b = (res.byForm[fm] = res.byForm[fm] || [0, 0, 0, 0]);
    if (f && f.text === truth) { res.right++; b[0]++; } else if (f && f.text && F.apart(f.to, w) === 0 && f.text.replace(f.to, w) === truth) { res.same++; res.right++; b[0]++; } else if (f && f.ask) {
      // Asked which word: his answer names the wrong one.
      res.asked++; b[1]++;
      const p = f.ask === 'which' ? F.put(heard, m, f.to, { kind }) : F.put(heard, f.from, w, { kind });
      if (!p || p.text !== truth) { res.wrong++; b[3]++; if (res.bad.length < show) res.bad.push(`ASK  "${heard}" + "${said}" (${w}) -> ${JSON.stringify(f)} then ${JSON.stringify(p)}`); }
    } else if (!f) { res.missed++; b[2]++; if (res.bad.length < show && res.bad.length < show / 4) res.bad.push(`MISS "${heard}" + "${said}"`); } else { res.wrong++; b[3]++; if (res.bad.length < show) res.bad.push(`BAD  "${heard}" + "${said}" -> ${JSON.stringify(f)}`); }
  }
  return res;
}
if (!isMainThread) parentPort.postMessage(run(workerData.count, workerData.seed, workerData.show));
else if (require.main === module) {
  const count = Number(process.argv[2]) || 200000, seed = Number(process.argv[3]) || 1, show = Number(process.argv[4]) || 0; const N = Math.min(4, os.cpus().length); const t0 = Date.now();
  Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: { count: Math.ceil(count / N), seed: seed * 100 + i, show: Math.ceil(show / N) } }); w.on('message', ok); w.on('error', no); }))).then((rs) => {
    const s = { byForm: {}, bad: [] }; for (const x of rs) { for (const k of ['n', 'right', 'asked', 'missed', 'wrong', 'neg', 'negOk']) s[k] = (s[k] || 0) + x[k]; for (const [f, b] of Object.entries(x.byForm)) s.byForm[f] = (s.byForm[f] || [0, 0, 0, 0]).map((v, i) => v + b[i]); s.bad.push(...x.bad); }
    const p = (a, b) => `${((100 * a) / Math.max(1, b)).toFixed(3)}%`;
    console.log(`corrections ${s.n}: mended ${p(s.right, s.n)}, asked ${p(s.asked, s.n)}, taken as a new request ${p(s.missed, s.n)}, WRONG ${s.wrong} (${p(s.wrong, s.n)}); new requests ${s.neg}: left alone ${p(s.negOk, s.neg)}; ${Math.round((Date.now() - t0) / 1000)} s`);
    if (show) { for (const [f, b] of Object.entries(s.byForm)) { const n = b.reduce((a, x) => a + x, 0); console.log(f.padEnd(34), 'right', p(b[0], n), 'ask', p(b[1], n), 'miss', p(b[2], n), 'wrong', p(b[3], n)); } console.log(s.bad.join('\n')); }
    process.exitCode = s.wrong || s.neg !== s.negOk ? 1 : 0;
  });
}
module.exports = { run };
