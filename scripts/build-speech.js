'use strict';
// Builds src/speech-data.js from the owner's speech dictionary
// (data/speech/, owner N1f v2): spellings and speech-recognition mishearings
// mapped to the main form. Words and places are kept apart, because a
// place mishearing is only corrected where a place is expected.
//   node scripts/build-speech.js
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'data', 'speech');

function parse(file) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}
const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const word = new Map(), place = new Map(), bad = new Set();
function add(map, surface, canon) {
  const s = norm(surface), c = String(canon || '').trim();
  if (!s || !c || s.length < 2 || s.split(' ').length > 6 || s === norm(c)) return;
  const k = map === word ? 'w:' + s : 'p:' + s;
  if (bad.has(k)) return;
  if (map.has(s) && norm(map.get(s)) !== norm(c)) { map.delete(s); bad.add(k); return; }
  map.set(s, c);
}
const split = (v) => String(v || '').split('|').map((x) => x.trim()).filter(Boolean);

for (const r of parse('heimish-words.csv')) {
  for (const v of [...split(r.spelling_variants), ...split(r.common_stt_mishearings)]) add(word, v, r.canonical_term);
}
for (const r of parse('neighborhoods.csv')) {
  for (const v of [...split(r.aliases_and_variants), ...split(r.common_stt_mishearings)]) add(place, v, r.canonical_place);
}
for (const r of parse('utterances-and-variants.csv')) {
  if (r.record_type !== 'variant_mapping') continue;
  if (r.variant_type === 'pronunciation_guide') continue;
  const isPlace = !!r.canonical_place;
  const canon = isPlace ? r.canonical_place : r.canonical_term;
  const map = isPlace ? place : word;
  if (r.variant_type !== 'canonical_spelling' && r.variant_type !== 'canonical_place') add(map, r.surface_or_pronunciation, canon);
  if (r.misheard_stt_example) add(map, r.misheard_stt_example, canon);
}
// A one-word mishearing that is a real English word ("lining", "stick")
// is not corrected: the caller may mean that word. The English word list
// comes from the npm package an-array-of-english-words (WORDS_JSON=path).
const english = new Set(process.env.WORDS_JSON ? require(path.resolve(process.env.WORDS_JSON)) : []);
if (!english.size) { console.error('Set WORDS_JSON to the an-array-of-english-words index.json'); process.exit(1); }
const COMMON = new Set('a an the and or of to in on at for from by with is are was be it its this that there here what when where who how why which time times day today tomorrow night week near me my i you your we can do does did have has get go see show tell find call give take make need want please one two three four five six seven eight nine ten first last next open close best good new old big little more less any some all'.split(' '));
// Two- and three-word English look-alikes ("have dollar", "kid ush") are
// kept apart, used only in the sentence shape "what time is ___ in X"
// (speechfix.correctFrame), never in everyday speech (v3, Dec 27).
const frame = new Map();
const EMERG = /hatzal|hatzol|chaverim|chaveirim|shomrim|misaskim/i;
for (const k of [...word.keys()]) { const ws = k.split(' '); if (((ws.length === 1 && k.length >= 4) || (ws.length >= 2 && ws.length <= 3)) && !EMERG.test(word.get(k))) frame.set(k, word.get(k)); }
for (const map of [word, place]) for (const k of [...map.keys()]) {
  const ws = k.split(' ');
  if (ws.length === 1 && (english.has(k) || k.length <= 3)) map.delete(k);
  else if (ws.every((w) => COMMON.has(w))) map.delete(k);
  // "tall is" (tallis), "my rib" (maariv): ordinary English with a small word.
  else if (map === word && ws.length === 2 && ws.some((w) => COMMON.has(w)) && ws.every((w) => english.has(w))) map.delete(k);
}
// A word or place that is itself a main form, or a city, is never changed
// ("yom tov" stays, "Brooklyn" never becomes "Brookline").
const keep = new Set(['brooklyn', 'queens', 'manhattan', 'bronx', 'staten island', 'new york', 'new jersey', 'jersey', 'chicago', 'miami', 'boston', 'baltimore', 'cleveland', 'detroit', 'toronto', 'montreal', 'london', 'jerusalem', 'yerushalayim']);
for (const r of parse('heimish-words.csv')) keep.add(norm(r.canonical_term));
for (const r of parse('neighborhoods.csv')) { keep.add(norm(r.canonical_place)); for (const x of String(r.city_or_metro || '').split(/[\/,]/)) if (norm(x)) keep.add(norm(x)); keep.add(norm(r.state_or_country)); }
for (const map of [word, place]) for (const k of [...map.keys()]) if (keep.has(k)) map.delete(k);
// A place's own name is never "corrected" into a word, and the other way.
for (const k of [...word.keys()]) if (place.has(k)) { word.delete(k); place.delete(k); }

// The main words by kind, for routing: d davening, z zmanim, s Shabbos and
// Yom Tov, h Hebrew months, r parshios, f food, k hechsherim, c chesed,
// g groups and shul names, y Yiddish, l halacha, m masechtos.
const CAT = { 'Davening & Shul': 'd', 'Zmanim & Times': 'z', 'Shabbos & Yom Tov': 's', 'Hebrew Months': 'h', 'Weekly Parshios': 'r', 'Kosher & Heimish Food': 'f', 'Kosher Certifications & Hechsherim': 'k', 'Chesed & Community Orgs': 'c', 'Chassidic Groups & Shul Names': 'g', 'Everyday Yiddish & Life Cycle': 'y', 'Halacha & Yeshivish': 'l', 'Masechtos & Talmud': 'm' };
const terms = {};
for (const r of parse('heimish-words.csv')) { const k = norm(r.canonical_term); if (k && CAT[r.category] && !terms[k]) terms[k] = CAT[r.category]; }
const places = [...new Set(parse('neighborhoods.csv').map((r) => norm(r.canonical_place)).filter(Boolean))].sort();
// A few two-word mishearings from the test sentences, where one word alone
// is a real English word and so was left out above.
for (const [k, v] of [['plug time', 'plag time'], ['lighter time', 'candle lighting time'], ['lining time', 'leining time'], ['min yin', 'minyan'], ['min yan', 'minyan'], ['minion', 'minyan'], ['kid dish', 'kiddush'], ['nets time', 'netz time'], ['tu b shvat', 'tu bishvat'], ['tu bshvat', 'tu bishvat'], ['tu b shevat', 'tu bishvat'], ['sh kia', 'shkia'], ['ski ah', 'shkia']]) word.set(k, v);
// Local store names from the owner's caller dataset (V7). They came from an
// AI and were not checked: used only to recognize a name that was said,
// never as a checked business, address or phone number.
// Plus the store names (names only) from the owner's community store list,
// and well-known chains.
const community = (() => { try { const t = fs.readFileSync(path.join(__dirname, '..', 'data', 'community', 'community-stores.csv'), 'utf8'); return t.split(/\r?\n/).slice(1).map((l) => norm((l.match(/^"([^"]*)"|^([^,]*)/) || [])[1] || (l.match(/^([^,]*)/) || [])[1] || '')).filter((x) => x.length >= 3); } catch { return []; } })();
const CHAINS = ['shoprite', 'costco', 'walmart', 'target', 'cvs', 'walgreens', 'rite aid', 'home depot', 'lowes', 'staples', 'best buy', 'stop and shop', 'acme', 'bjs', 'aldi', 'trader joes', 'whole foods', 'kohls', 'macys', 'old navy', 'dollar tree', 'family dollar', 'marshalls', 'tj maxx', 'burlington', 'ikea', 'petsmart', 'michaels', 'party city', 'babies r us', 'ups store', 'fedex office', 'post office'];
const stores = [...new Set([...community, ...CHAINS, ...parse('caller-dataset.csv').filter((r) => r.intent === 'local_business').map((r) => norm(String(r.details || '').split(',')[0]).replace(/\s*\(.*$/, ''))].filter((x) => x.length >= 3))].sort();
for (const k of [...frame.keys()]) if (word.has(k) || place.has(k)) frame.delete(k);
const obj = { wx: Object.fromEntries([...frame].sort()), w: Object.fromEntries([...word].sort()), p: Object.fromEntries([...place].sort()), t: terms, pl: places, st: stores };
const out = `'use strict';\n// Generated by scripts/build-speech.js from data/speech/ (the owner's speech\n// dictionary, version 2). Do not edit by hand.\nmodule.exports = ${JSON.stringify(obj)};\n`;
fs.writeFileSync(path.join(__dirname, '..', 'src', 'speech-data.js'), out);
console.log('speech data: words', word.size, 'places', place.size, 'bytes', out.length);

// The hint packs (data/speech/twilio-hints.txt, P0 to P10) for <Gather hints>.
const packs = {}; let cur = '';
for (const line of fs.readFileSync(path.join(dir, 'twilio-hints.txt'), 'utf8').split(/\r?\n/)) {
  // v2: "=== P2 - Zmanim ... ===". v3: "=== Category Pack — Zmanim & Times (147 hints) ===",
  // named by its first word ("zmanim"), with "Part 1" and "Part 2" joined.
  const h = line.match(/^=== (P\d+) /) || line.match(/^=== (?:Category Pack\s*\W+\s*)?([A-Za-z]+)/);
  if (h) { cur = h[1].length > 3 || /^P\d/.test(h[1]) ? (/^P\d/.test(h[1]) ? h[1] : h[1].toLowerCase()) : cur; packs[cur] = packs[cur] || []; continue; }
  if (cur && line.trim() && !line.startsWith('#')) packs[cur].push(...line.split(',').map((x) => x.trim()).filter((x) => x && x.length <= 100));
}
const hout = `'use strict';\n// Generated by scripts/build-speech.js from data/speech/twilio-hints.txt. Do not edit.\nmodule.exports = ${JSON.stringify(packs)};\n`;
fs.writeFileSync(path.join(__dirname, '..', 'src', 'speech-hints.js'), hout);
console.log('hint packs:', Object.entries(packs).map(([k, v]) => k + ' ' + v.length).join(', '));
