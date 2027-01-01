#!/usr/bin/env node
'use strict';
// Every shul on Dialjet's lists, asked for in many ways (owner, Jan 1): the
// whole name, part of it, other spellings, the way the phone hears it wrong,
// words split or joined, letters dropped, half sentences, "um", a change of
// mind in the middle, English, Yeshivish and Yiddish in English letters,
// with and without the town. Every sentence is made here from the lists.
//   right  the shul asked for is the answer, or one of the choices read out
//   asked  Dialjet was not sure, or did not find it, and asks again
//   WRONG  Dialjet was sure, and it was another shul
// First the understanding (src/intent.js) must take it to the minyan finder.
//   node scripts/shul-million.js 1000000 7 20     count, seed, samples to show
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// How the phone writes these words when it does not know them.
const HEAR = { congregation: ['congregation', 'congregations', 'conger gation', 'kongregation'], chaim: ['hime', 'chime', 'haim', 'kaim', 'high im', 'chayim'], tiferes: ['tiferet', 'tif eres', 'tiffers', 'tieferes', 'ti ferris', 'teferes'], zichron: ['zikron', 'zick ron', 'sichron', 'zichrin', 'zih ron'],
  yisroel: ['israel', 'yis roel', 'yisrael', 'is royal', 'yisroil'], yosef: ['yoseph', 'joseph', 'yo sef', 'yossef', 'yoisef'], yaakov: ['yakov', 'yankev', 'yakoff', 'jacob', 'ya akov'], medrash: ['midrash', 'med rash', 'medresh', 'mid rush'], bais: ['beis', 'base', 'bays', 'beit', 'beth'], beis: ['bais', 'base', 'bays', 'beth'], beth: ['bais', 'bet', 'bath'],
  ohr: ['or', 'oar', 'our', 'ore'], khal: ['kahal', 'call', 'kal', 'cal', 'kall'], chabad: ['habad', 'khabad', 'ha bad', 'chabbad'], satmar: ['sat mar', 'satmer', 'sotmar', 'sack mar'], bobov: ['bob of', 'bobo', 'boboff', 'ba bov', 'bubov'], belz: ['bells', 'bels', 'beltz', 'bell z'], skver: ['square', 'skvere', 'skwer', 'scare'], viznitz: ['vizhnitz', 'wiznitz', 'fishnets', 'vis nitz', 'vijnitz'],
  moshe: ['moishe', 'mo she', 'moshi', 'mosha'], avrohom: ['avraham', 'abraham', 'avrum', 'ave rohom'], yitzchok: ['yitzchak', 'isaac', 'yits hok', 'itz hak', 'yitschok'], ahavas: ['ahavat', 'ahavath', 'a havas', 'ahavis'], anshei: ['anshe', 'an shay', 'on shei', 'anshay'], bnei: ['bnai', 'b nay', 'benay', 'bnay'], shaarei: ['shaare', 'sha ray', 'sharay', 'sharei'], torah: ['tora', 'toyra', 'tora h', 'toyreh'], hatorah: ['ha torah', 'hatora', 'hatoyra'],
  lev: ['lave', 'leff', 'leiv'], tzvi: ['zvi', 'tsvi', 'svi', 't z v'], dovid: ['david', 'duvid', 'doved', 'dove id'], shlomo: ['shloime', 'shlo mo', 'solomon', 'schlomo'], mordechai: ['mordche', 'more the high', 'mordecai', 'mordchai'], menachem: ['menahem', 'men ahem', 'menachim'], yehuda: ['yehudah', 'judah', 'ya huda'], chesed: ['hesed', 'chessed', 'khesed', 'has said'], kollel: ['kolel', 'collel', 'co lel'], yeshiva: ['yeshivah', 'yeshivas', 'ya shiva', 'ye shiva'],
  shalom: ['sholom', 'shalem', 'sha lom'], sholom: ['shalom', 'sholem', 'show lom'], ateres: ['ateret', 'a terrace', 'atteres'], toldos: ['toldot', 'told us', 'toldas'], sanz: ['zanz', 'tzanz', 'sands', 'sons'], klausenburg: ['kloyzenburg', 'clausenberg', 'klozenberg', 'plausenburg'], lubavitch: ['lubavitz', 'lou bavitch', 'lubavich'], israel: ['yisroel', 'yisrael', 'isreal'], young: ['young', 'yung'], emunah: ['emuna', 'a muna', 'emoona'], noam: ['no am', 'noyam', 'noem'] };
// Ways any word slips.
const SLIP = [[/ch/, 'h'], [/ch/, 'k'], [/tz/, 'ts'], [/tz/, 'z'], [/ei/, 'ay'], [/ai/, 'ei'], [/oi|oy/, 'oi'], [/os$/, 'ot'], [/es$/, 'is'], [/as$/, 'os'], [/a/, 'o'], [/o/, 'u'], [/e/, 'i'], [/i/, 'e'], [/u/, 'oo'], [/v/, 'f'], [/f/, 'v'], [/b/, 'p'], [/d/, 't'], [/g/, 'k'], [/sh/, 's'], [/s/, 'z'], [/z/, 's'], [/w/, 'v'], [/ck|k/, 'c'], [/er$/, 'a'], [/h$/, ''], [/^h/, ''], [/y/, 'i'], [/m/, 'n'], [/ll/, 'l'], [/([^aeiou])$/, '$1$1']];

function make(seed) {
  const L = require(path.join(__dirname, '..', 'src', 'localdata')), F = require(path.join(__dirname, '..', 'src', 'shulfind'));
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)];
  const all = F.index().list;
  const HOLLOW = new Set(['congregation', 'cong', 'the', 'of', 'inc', 'usa', 'and', 'shul', 'corp', 'corporation', 'a']);
  const TOWN = { 'boro park': ['boro park', 'borough park', 'boropark'], williamsburg: ['williamsburg', 'willi'.length ? 'williamsburg' : ''], monsey: ['monsey', 'monsey', 'muncie'], lakewood: ['lakewood', 'lakewood', 'lake wood'] };
  const townOf = (e) => { const p = [...e.places].filter((x) => !/^(brooklyn|northern nj|lakewood 08701)$/.test(x) && /^[a-z ]+$/.test(x) && x.split(' ').length <= 3); return p.length ? pick(p) : [...e.places][0] || ''; };
  const wrongWord = (w) => {
    if (HEAR[w] && r() < 0.8) return pick(HEAR[w]);
    if (w.length < 4) return w;
    const n = w.length > 7 && r() < 0.4 ? 2 : 1;
    let o = w; for (let k = 0, t = 0; k < n && t < 12; t++) { const [a, b] = pick(SLIP); const q = o.replace(a, b); if (q !== o) { o = q; k++; } }
    if (r() < 0.12 && o.length >= 6) { const c = 2 + Math.floor(r() * (o.length - 4)); o = `${o.slice(0, c)} ${o.slice(c)}`; }
    return o;
  };
  const PR = ['mincha', 'maariv', 'shacharis', 'the next minyan', 'mincha', 'davening'];
  const DAY = ['', '', '', ' today', ' tonight', ' tomorrow', ' now'];
  const PRE = ['', '', '', '', 'um ', 'uh ', 'hi ', 'please ', 'so ', 'listen ', 'um so ', 'okay '], POST = ['', '', '', '', ' please', ' thank you', ' thanks', ' um'];
  // [how it is said, does the sentence itself say it is about davening]
  const FRAME = [(n, p, d) => `when is ${p} at ${n}${d}`, (n, p, d) => `what time is ${p} in ${n}${d}`, (n, p) => `${p} at ${n}`, (n, p) => `${p} ${n}`, (n) => `${n} shul`, (n) => `the ${n} shul`, (n) => `minyanim at ${n}`, (n) => `what time do they daven at ${n}`, (n) => `i want to daven at ${n}`,
    (n, p, d) => `is there ${p} at ${n}${d}`, (n, p) => `ven iz ${p} in ${n}`, (n, p) => `vos iz di tzeit fun ${p} in ${n}`, (n) => `find me the ${n} shul`, (n, p) => `i need ${p} at ${n}`, (n, p) => `can you tell me when ${p} is at ${n}`, (n, p) => `do you know what time ${p} is at ${n}`, (n) => `i'm looking for a shul called ${n}`, (n) => `davening times for ${n}`, (n) => `davening times at ${n}`, (n, p) => `at ${n} when is ${p}`, (n, p) => `uh ${p} um at ${n}`, (n, p, d) => `${n} ${p}${d}`, (n) => `vu iz di ${n} shul`, (n, p) => `next ${p.replace(/^the next /, '')} at ${n}`, (n) => `i need the times for ${n} shul`, (n, p) => `${p} by ${n}`];
  return () => {
    const e = pick(all), T = townOf(e), kind = pick(['full', 'full', 'bare', 'bare', 'bare', 'spelled', 'heard', 'heard', 'heard2', 'mixed']);
    let words = e.name.split(' ').filter(Boolean);
    if (kind !== 'full' || r() < 0.3) { const b = words.filter((w) => !HOLLOW.has(w)); if (b.length) words = b; }
    if (words.length > 5) words = words.slice(0, 5);
    if (kind === 'heard' || kind === 'heard2') { const n = kind === 'heard' ? 1 : 2; for (let k = 0; k < n; k++) { const i = Math.floor(r() * words.length); words[i] = wrongWord(words[i]); } }
    if (kind === 'mixed') words = words.map((w) => (r() < 0.5 ? wrongWord(w) : w));
    if (kind === 'spelled') words = words.map((w) => (HEAR[w] ? pick(HEAR[w].filter((x) => !x.includes(' '))) || w : w));
    const name = words.join(' ');
    const town = T && r() < 0.65 ? pick(TOWN[T] || [T]) : '';
    let n = town ? `${name}${r() < 0.7 ? ' in' : ''} ${town}` : name;
    // A change of mind, or a word said twice.
    const x = r();
    if (x < 0.05) { const o = pick(all).name.split(' ').filter((w) => !HOLLOW.has(w)).slice(0, 2).join(' '); if (o) n = `${o} no i mean ${n}`; } else if (x < 0.08) n = `${words[0]} ${n}`;
    const f = Math.floor(r() * FRAME.length);
    let s = FRAME[f](n, pick(PR), pick(DAY));
    if (town) s = s.replace(new RegExp(`^(.*) ${town} (shul)$`), (m, a, b) => `${a.replace(/ in$/, '')} ${b} in ${town}`);
    return { s: `${pick(PRE)}${s}${pick(POST)}`.replace(/\s+/g, ' ').trim(), e, name, town: T && town ? T : '', kind, f };
  };
}

// The name in the sentence, the way the phone line passes it on.
function part(I, F, s) {
  const d0 = I.rules(s), d = F.instead(s, d0) || d0;
  if (d.do !== 'minyan') return { d };
  return { d, q: d.shul || (d.place && d.place !== 'home' ? d.place : '') };
}
function run(seed, count, show) {
  const I = require(path.join(__dirname, '..', 'src', 'intent')), F = require(path.join(__dirname, '..', 'src', 'shulfind'));
  const next = make(seed), c = { n: 0, right: 0, one: 0, asked: 0, none: 0, wrong: 0, lost: 0, deep: 0, checked: 0, other: {}, kind: {} }, bad = [], seen = new Set(), took = [], wrongs = [];
  const key = (e) => e.words.filter((w) => w !== 'congregation').sort().join(' ');
  for (let i = 0; i < count; i++) {
    const t = next(); c.n++; seen.add(t.e.name + t.e.x.address);
    const k = c.kind[t.kind] || (c.kind[t.kind] = [0, 0]); k[0]++;
    const a = part(I, F, t.s);
    if (a.d.do !== 'minyan') { c.lost++; c.other[a.d.do] = (c.other[a.d.do] || 0) + 1; if (took.length < show && a.d.do !== 'ask') took.push(`TOOK  ${a.d.do}: "${t.s}"`); continue; }
    const v = F.ask(t.s, a.d);
    const hit = v.how !== 'none' && v.all.some((x) => x === t.e.x || F.same(x, t.e.x));
    if (hit) { c.right++; k[1]++; if (v.how === 'one') c.one++; if (v.all.findIndex((x) => x === t.e.x || F.same(x, t.e.x)) >= 12) c.deep++; if (!v.sure) c.checked++; continue; }
    if (v.how === 'one' && v.sure) {
      // The very words of another shul were said: nobody could tell.
      c.wrong++; if (wrongs.length < 60) wrongs.push(`WRONG "${t.s}" (${t.kind}: ${t.e.x.name}, ${t.e.x.city}) -> ${v.list[0].name}, ${v.list[0].city}`);
    } else { c.asked++; if (v.how === 'none') c.none++; if (bad.length < show && i % 20 === 0) bad.push(`ASK   "${t.s}" (${t.kind}: ${t.e.x.name}, ${t.e.x.city}) -> ${v.how} ${v.list.slice(0, 2).map((x) => x.name + ', ' + x.city).join('; ')}`); }
  }
  return { c, bad, took, wrongs, seen: [...seen] };
}
if (isMainThread && require.main === module) {
  const count = Number(process.argv[2] || 200000), seed = Number(process.argv[3] || 1), show = Number(process.argv[4] || 12), W = 4, t0 = Date.now();
  Promise.all(Array.from({ length: W }, (_, i) => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: { seed: seed * 1000 + i, count: Math.ceil(count / W), show } }); w.on('message', ok); w.on('error', no); }))).then((rs) => {
    const s = { n: 0, right: 0, one: 0, asked: 0, none: 0, wrong: 0, lost: 0, deep: 0, checked: 0 }, o = {}, k = {}, seen = new Set();
    for (const x of rs) { for (const y in s) s[y] += x.c[y]; for (const y in x.c.other) o[y] = (o[y] || 0) + x.c.other[y]; for (const y in x.c.kind) { k[y] = k[y] || [0, 0]; k[y][0] += x.c.kind[y][0]; k[y][1] += x.c.kind[y][1]; } x.seen.forEach((y) => seen.add(y)); }
    const p = (x) => `${(100 * x / s.n).toFixed(3)}%`;
    console.log(`shuls ${s.n}: right ${p(s.right)} (one answer ${p(s.one)}, said back first ${p(s.checked)}, past the first 12 of a long list ${p(s.deep)}), asked ${p(s.asked)} (not found ${p(s.none)}), to another feature ${p(s.lost)}, WRONG ${s.wrong} (${p(s.wrong)}); ${seen.size} shuls; ${Math.round((Date.now() - t0) / 1000)} s`);
    console.log('  ' + Object.entries(k).map(([y, [a, b]]) => `${y} ${(100 * b / a).toFixed(1)}%`).join(', ') + ' | other features: ' + Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 12).map((x) => x.join(' ')).join(', '));
    for (const x of rs) for (const y of [...x.wrongs, ...x.bad.slice(0, show), ...x.took.slice(0, show)]) console.log(y);
    process.exit(0);
  });
} else if (!isMainThread) parentPort.postMessage(run(workerData.seed, workerData.count, workerData.show));
module.exports = { make, run };
