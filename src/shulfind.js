'use strict';
// Which shul did he mean? (owner, Jan 1: "mention all different shuls in all
// different ways and in unclear sentences")
// The words a caller said, as the phone heard them, against every shul on
// Dialjet's own lists (src/shuls-data.js): by spelling, by other spellings of
// the same word (Chaim, Chayim), by sound (src/fixword.js), and by words that
// were split or joined. No network and no cost.
//
//   find('tiferes avos in lakewood', { lat, lng }) ->
//     { how: 'one' | 'which' | 'none', sure: true | false, town, list: [shul, ...] }
//
// 'one' and sure: that shul. 'one' and not sure: he is asked "Did you mean".
// 'which': more than one fits, he picks or says the town. Never a guess.
const L = require('./localdata');
const decency = require('./decency');
const { apart, sound, soundApart } = require('./fixword');

// One word, the ways it is written and said. The first one is kept.
const SAME = ['chaim chayim hachaim hachayim chaym haim chayem', 'yisroel israel isreal israil yisrael isroel yisroael', 'tiferes tiferet tifereth tifferes', 'bais beis beth beit bet bays bayis beth',
  'medrash midrash hamedrash hamidrash medresh', 'yosef yoseph joseph josef', 'yaakov yakov jacob yankev yaacov yakob', 'yitzchok yitzchak isaac yitzchock itzchok yitschok', 'avrohom avraham abraham avrum avrohem',
  'moshe moses moishe', 'dovid david duvid', 'congregation cong congreation congregagation', 'agudas agudath agudah aguda agudat', 'khal kahal kehal kehilas kehillas kehilla kehilath kehillath kehilat kehila', 'shul synagogue',
  'satmar dsatmar', 'viznitz vizhnitz vishnitz wiznitz', 'bobov dbobov bobover', 'belz belzer dbelz', 'skver skvere skwere square', 'ahavas ahavath ahavat ahava', 'bnei bnai bnay benay benai bney', 'shaarei shaare shaaray shaar', 'toras torath torat',
  'hatorah torah', 'zichron zikhron zichrone', 'kollel kolel collel koilel', 'pinchas pinchos pinchus pinches', 'magen mogen', 'rochel rachel', 'boruch baruch', 'nosson nathan', 'aryeh arye aryah', 'meir mayer meyer', 'chayei chaye chaya', 'zalmen zalman', 'shimon simon shimen', 'sholom shalom', 'shlomo solomon shloime shloma', 'yehuda yehudah judah', 'tzvi zvi tzvee hirsh', 'mordechai mordche mordchai', 'chasidei chasidim chassidei chassidim chasidai', 'adas adath adat',
  'ateres ateret atereth', 'anshei anshe anshay', 'yeshiva yeshivas yeshivath yeshivat', 'menachem menahem', 'aharon aron aaron', 'rabbeinu rabeinu rabainu rabenu', 'ohr or ohrs', 'chabad habad', 'lubavitch lubavitz lubavich', 'shmuel samuel', 'eliyahu elijah eliyohu',
  'nachlas nachlath nachalas', 'chesed chessed hesed', 'tov tob', 'emes emet emeth', 'sephardic sefardic sephardi sefard sfard', 'heichal hechal heychal', 'tzedek zedek', 'tzion zion sion', 'sanz zanz tzanz', 'klausenburg klausenberg klausenburger', 'rebbe rebbi'];
const CANON = new Map();
for (const g of SAME) { const w = g.split(' '); for (const x of w) if (!CANON.has(x)) CANON.set(x, w[0]); }
const canon = (w) => CANON.get(w) || w;
const DROP = new Set(['the', 'of', 'inc', 'and', 'a', 'an', 'at', 'in', 'on', 'to', 'by', 'is', 'usa', 'corp', 'corporation']);
const one = (s) => L.norm(s).replace(/\bof(monsey|lakewood|flatbush|boro|williamsburg|brooklyn|teaneck|queens)\b/g, 'of $1').replace(/\bb[ie]lle? (?:h?arbor|harber)\b/g, 'belle harbor').replace(/\bborough park\b|\bboropark\b/g, 'boro park').replace(/\bb n[ae][iy]\b/g, 'bnei').replace(/\b(at|by|in|the|find|called|cong|congregation) (?:call|kall|cal|kal)\b(?= [a-z])/g, '$1 khal').replace(/\b(at|by|in|the|called|cong|congregation) (?:our|ore|oar)\b(?= [a-z])/g, '$1 ohr');
const toks = (s) => one(s).split(' ').filter((w) => w && !DROP.has(w)).map(canon);

// What is asked around the name ("when is the next mincha at ... shul please").
const ASK = new RegExp('\\b(?:' + [
  "what(?:'?s| is| are| time(?: is| are| does| do)?)?", "when(?:'?s| is| are| does| do)?", "where(?:'?s| is| are| can i| do they)?", 'which', 'how (?:do|can) i get to', 'how far is', 'is there(?: still)?', 'are there', 'do they (?:have|daven)', 'does', 'do you (?:know|have)',
  'can you', 'could you', 'tell me', 'give me', 'find(?: me)?', 'look up', 'i(?: am|\'?m)? (?:need|want|wanna|looking|meant?|said|think)(?: for| to go(?: to)?| to daven| to)?', 'i would like', 'take me to', 'directions', 'address', 'phone number', 'number', 'call', 'connect me', 'the (?:next|latest|earliest|last|first)', 'next', 'latest', 'earliest',
  'minyan(?:im)?', 'mincha', 'maariv', 'shacharis', 'davening', 'davens?', 'daven', 'kaddish', 'zmanim', 'times?', 'schedule', 'please', 'thank you', 'thanks', 'um+', 'uh+', 'eh', 'hmm', 'like', 'you know', 'maybe', 'i mean', 'sorry', 'hi', 'hello', 'dialjet', 'okay', 'so', 'yeah', 'yes', 'listen', 'excuse me',
  'today', 'tonight', 'tomorrow', 'now', 'right now', 'this (?:morning|afternoon|evening|week)', 'for me', 'ven iz', 'ven', 'vu iz', 'vu', 'iz', 'der', 'di', 'dos', 'vos', 'ikh darf', 'tzeit', 'tzayt', 'tsayt', 'fun', 'ken men', 'men', 'davenen', 'me', 'my', 'we', 'it', 'called', 'something', 'name', 'place', 'over there', 'start', 'starts', 'begin', 'begins', 'have', 'has', 'got', 'still', 'left', 'any', 'for', 'with',
].join('|') + ')\\b', 'g');
const bareName = (s) => one(s).replace(ASK, ' ').replace(/\s+/g, ' ').trim();

// The first sound of a word, letters that are mixed up counted as one.
const head = (w) => { const c = sound(w)[0] || ''; return 'aeiouhy'.includes(c) ? 'a' : 'bpvfw'.includes(c) ? 'b' : 'dtT'.includes(c) ? 'd' : 'gkC'.includes(c) ? 'k' : 'szSj'.includes(c) ? 's' : 'mn'.includes(c) ? 'm' : 'lr'.includes(c) ? 'l' : c; };
// ---- the index, made once ----
let IX = null;
const TOWN_TOO = { brooklyn: ['brooklyn'], 'spring valley / new square': ['spring valley', 'new square', 'skver'], 'suffern / airmont': ['suffern', 'airmont'] };
const TOWN_SAID = { 'borough park': 'boro park', borrow: 'boro', muncie: 'monsey', munsey: 'monsey', 'mon see': 'monsey', 'lake wood': 'lakewood', 'lake would': 'lakewood', 'like wood': 'lakewood', 'borrow park': 'boro park', 'burrow park': 'boro park', 'bora park': 'boro park', 'williams burg': 'williamsburg', 'williams berg': 'williamsburg', williamsberg: 'williamsburg', 'flat bush': 'flatbush', 'pass a ic': 'passaic', 'pass ake': 'passaic', 'tea neck': 'teaneck', 'far rock away': 'far rockaway' };
function index() {
  if (IX) return IX;
  const list = [], df = new Map(), by = new Map(), towns = new Map();
  for (const x of L.shulsAll()) {
    if (decency.badName(x.name)) continue;
    const words = [...new Set(toks(x.name))];
    if (!words.length) continue;
    const places = new Set();
    for (const p of [x.city, x.community, x.area]) {
      const t = L.norm(String(p || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/borough park/g, 'boro park').replace(/\b(proper|core)\b/g, ' '));
      if (!t) continue;
      for (const q of TOWN_TOO[String(p).toLowerCase()] || String(p).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/borough park/g, 'boro park').replace(/\b(proper|core)\b/g, ' ').split(/\s*[\/,]\s*/)) { const n = L.norm(q); if (n.length > 3) places.add(n); }
    }
    const i = list.length;
    list.push({ x, words, places, name: one(x.name) });
    for (const w of words) { df.set(w, (df.get(w) || 0) + 1); if (!by.has(w)) by.set(w, []); by.get(w).push(i); }
    for (const p of places) towns.set(p, (towns.get(p) || 0) + 1);
  }
  const N = Math.log(list.length);
  const wt = new Map(); for (const [w, n] of df) wt.set(w, Math.max(0.06, 1 - Math.log(n) / N));
  const vocab = [...df.keys()].filter((w) => w.length >= 3);
  for (const e of list) { e.nt = 0; for (const w of e.words) e.nt += wt.get(w); }
  // Words that start with a like sound are compared, not the whole list.
  const bucket = new Map();
  const put = (spelled, v) => { const k = head(spelled); if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push([spelled, v, sound(spelled)]); };
  for (const v of vocab) put(v, v);
  for (const [sp, v] of CANON) if (sp !== v && by.has(v) && sp.length >= 3) put(sp, v);
  IX = { list, by, wt, towns, bucket, near: new Map() };
  return IX;
}
// The listed words a heard word may be: [[word, how far], ...], 0 = the same.
function alike(w) {
  const ix = index(), c = canon(w);
  if (ix.near.has(w)) return ix.near.get(w);
  const out = [];
  // "Avot" is Avos, "Shabbat" is Shabbos.
  const st = w.length >= 4 && /t[h]?$/.test(w) ? w.replace(/th?$/, 's') : w.length >= 4 && /s$/.test(w) ? w.replace(/s$/, 't') : '';
  const known = ix.by.has(c);
  if (known) out.push([c, 0]);
  else if (st && ix.by.has(canon(st))) out.push([canon(st), 0.01]);
  // A word on the list may still be a near one ("Pinchos", "Pinchas").
  if (w.length >= 3) {
    const lim = known ? 0.25 : 0.3, sw = sound(w), n = sw.length;
    const h = head(w);
    for (const k of h === 'a' ? ['a', 'k'] : h === 'k' ? ['k', 'a', 's'] : h === 's' ? ['s', 'd', 'k'] : h === 'd' ? ['d', 's'] : [h]) for (const [sp, v, m] of ix.bucket.get(k) || []) {
      if (m.length - n > 2 || n - m.length > 2 || v === c) continue;
      const d = soundApart(sw, m, lim) * (sp[0] === w[0] ? 1 : 1.12);
      if (d <= lim) out.push([v, Math.max(d, 0.03)]); // the same sound, another spelling: not surely the same
    }
    out.sort((a, b) => a[1] - b[1]);
    const seen = new Set(); for (let i = 0; i < out.length; i++) { if (seen.has(out[i][0])) { out.splice(i--, 1); continue; } seen.add(out[i][0]); }
    out.splice(12);
  }
  if (ix.near.size > 200000) ix.near.clear();
  ix.near.set(w, out);
  return out;
}
// The town said, at the end or after "in": { town, rest }.
const TN = new Map();
function townIn(t) {
  const ix = index(), w = t.split(' ');
  const look = (p) => {
    if (ix.towns.has(p)) return p;
    if (TOWN_SAID[p] && ix.towns.has(TOWN_SAID[p])) return TOWN_SAID[p];
    if (TN.has(p)) return TN.get(p);
    let best = '', d = 0.14;
    const lastTwo = p.split(' ').slice(1);
    if (p.length >= 6 && !(lastTwo.length && (ix.towns.has(lastTwo.join(' ')) || ix.towns.has(lastTwo[lastTwo.length - 1]))) && !ix.by.has(canon(p))) for (const [v, n] of ix.towns) if (n >= 5 && v[0] === p[0]) { const a = apart(p.replace(/ /g, ''), v.replace(/ /g, '')); if (a < d) { d = a; best = v; } }
    if (TN.size > 50000) TN.clear();
    TN.set(p, best); return best;
  };
  const inn = t.match(/^(.*?)\s*\b(?:in|near|by|around|of|from|at)\s+(?:the\s+)?([a-z]+(?: [a-z]+){0,2})$/);
  if (w.length > 2 && w[w.length - 1] === w[w.length - 2]) return townIn(w.slice(0, -1).join(' '));
  if (inn && look(inn[2])) return { town: look(inn[2]), rest: inn[1].trim(), strong: !/\bof\s+\S+(?: \S+)*$/.test(t) };
  for (let n = Math.min(3, w.length - 1); n >= 1; n--) { const p = look(w.slice(-n).join(' ')); if (p) return { town: p, rest: w.slice(0, -n).join(' ').replace(/\s+(?:in|near|by|of|at|the)$/, ''), strong: false }; }
  // The town first ("in Monsey, Ohr Chaim").
  const fr = t.match(/^(?:in|near|by)\s+([a-z]+(?: [a-z]+)?)\s+(.+)$/);
  if (fr) { const a = look(fr[1]); if (a) return { town: a, rest: fr[2], strong: true }; const one = fr[1].split(' ')[0]; if (look(one)) return { town: look(one), rest: `${fr[1].slice(one.length)} ${fr[2]}`.trim(), strong: true }; }
  return { town: '', rest: t, strong: false };
}
// Each way to read the words: as said, and with two next to each other joined.
function readings(ws) {
  const out = [ws];
  for (let i = 0; i + 1 < ws.length && out.length < 6; i++) if (!alike(ws[i]).some((a) => a[1] < 0.05) || !alike(ws[i + 1]).some((a) => a[1] < 0.05)) out.push([...ws.slice(0, i), ws[i] + ws[i + 1], ...ws.slice(i + 2)]);
  if (ws.length >= 3 && ws.length <= 4) out.push([ws.slice(0, 3).join(''), ...ws.slice(3)], [ws[0], ws.slice(1).join('')]);
  return out;
}
let A = null;
function scoreAll(ws, hit) {
  const ix = index(), N = ix.list.length;
  if (!A) A = { s: new Float64Array(N), m: new Float64Array(N), d: new Float64Array(N), at: new Int32Array(N).fill(-1), q: new Int32Array(N).fill(-1), run: 0, word: 0, hit: new Int32Array(N) };
  const q = ws.map((w) => { const a = alike(w); let ww = w.length < 3 ? 0.35 : 0.7; if (a.length) { ww = 0; for (const y of a) if (y[1] <= a[0][1] + 0.02) ww = Math.max(ww, ix.wt.get(y[0])); } return { a, ww }; });
  let total = 0; for (const x of q) total += x.ww;
  if (!total) return;
  // The rarer words choose the shuls; common ones ("congregation") only count.
  q.sort((x, y) => y.ww - x.ww);
  const run = ++A.run; let n = 0, left = total;
  for (const x of q) {
    const word = ++A.word, open = left / total >= 0.58; left -= x.ww;
    for (const [v, far] of x.a) {
      const g = x.ww * (1 - far * 1.4), y = ix.wt.get(v);
      for (const i of ix.by.get(v)) {
        if (A.at[i] !== run) { if (!open) continue; A.at[i] = run; A.s[i] = A.m[i] = A.d[i] = 0; A.hit[n++] = i; }
        if (A.q[i] === word) continue;
        A.q[i] = word; A.s[i] += g; A.m[i] += y; if (far > A.d[i]) A.d[i] = far;
      }
    }
  }
  for (let j = 0; j < n; j++) {
    const i = A.hit[j], said = A.s[i] / total;
    if (said < 0.6) continue;
    const name = Math.min(1, A.m[i] / ix.list[i].nt), s = said * 0.8 + name * 0.2, old = hit.get(i);
    if (!old || old.s < s) hit.set(i, { i, said, name, d: A.d[i], s });
  }
}
const GENERIC = new Set(['congregation', 'bais', 'medrash', 'khal', 'shul', 'yeshiva', 'kollel', 'center', 'community', 'jewish', 'minyan', 'shtiebel', 'shtibel', 'school']);
// Shuls whose whole name is these words, "of" and "congregation" aside.
let WHOLE = null;
const wholeKey = (n) => toks(n).filter((w) => w !== 'congregation').join(' ');
function namedFor(t) {
  if (!WHOLE) { WHOLE = new Map(); for (const e of index().list) { const k = wholeKey(e.x.name); if (!WHOLE.has(k)) WHOLE.set(k, []); WHOLE.get(k).push(e.x); } }
  return WHOLE.get(wholeKey(t)) || [];
}
function find(text, { lat, lng, town: near = '', max = 12 } = {}) {
  const ix = index();
  const none = { how: 'none', sure: false, town: '', list: [] };
  // A word said twice is said once; "bath" is heard for beth, not in Bath Beach.
  const t0 = bareName(String(text || '').replace(/\b(?:iz|is|his) (?=achd)/gi, 'his').replace(/^.*\b(?:no,? (?:i mean|i meant|not that)?|i mean|i meant|sorry,?|actually)\s+(?=\S+)/i, (m) => (m.length < String(text).length - 3 ? '' : m))).replace(/\b(\w{3,}) \1\b/g, '$1').replace(/\bbath (?!beach|ave)/g, 'beth ').replace(/^(?:in|at|by|of) (?=\w+ \w)/, '');
  if (!t0) return none;
  { const t = one(String(text || '')).replace(/^(?:the|find|find me) /, ''); // "Flatbush Minyan"
    const w = / minyan$/.test(t) && !/\b(?:in|near|by|next|a)\b/.test(t) && !GENERIC.has(canon(t.split(' ')[0])) ? namedFor(t) : [];
    if (w.length === 1) return { how: 'one', sure: true, far: false, town: '', total: 1, list: w, all: w }; }
  const T = townIn(t0);
  // "The shul", "bais medrash": no name at all. "Flatbush Minyan" and
  // "Community Synagogue of Monsey" are whole names; "a minyan in Flatbush" is not.
  if (T.rest && T.rest.split(' ').every((w) => /^(?:the|a|an|my|our|any|some|of|in|at|near|by|synagogue|kehilla)$/.test(w) || GENERIC.has(canon(w)))) {
    const own = T.town && !/\b(?:in|near|by)\b/.test(t0) ? namedFor(t0) : [];
    return own.length ? { how: own.length === 1 ? 'one' : 'which', sure: own.length === 1, far: false, town: T.town, total: own.length, list: own.slice(0, max), all: own } : { ...none, town: T.town, plain: true };
  }
  const run = (rest) => {
    // "the Satmar shul", "Ohr Chaim": a word like shul or the is not the name.
    let ws = toks(rest);
    const no = ws.filter((w) => w !== 'shul'); if (no.length) ws = no;
    if (!ws.length || ws.length > 9) return [];
    const hit = new Map();
    for (const r of readings(ws)) scoreAll(r, hit);
    return [...hit.values()].sort((a, b) => b.s - a.s);
  };
  let hits = [], town = T.town, far = false;
  const inTown = (h) => { const e = ix.list[h.i]; return [...e.places].some((p) => p === T.town) || ` ${e.name} `.includes(` ${T.town} `); };
  if (T.town) {
    // The town can be the shul's own name ("Young Israel of Teaneck").
    const whole = run(t0.replace(/\b(?:in|near|by)\b/g, ' ')).filter((h) => h.said >= 0.9 && h.d < 0.05);
    const rest = T.rest ? run(T.rest) : [];
    const here = rest.filter(inTown);
    const own = whole.filter(inTown);
    // "Young Israel of Flatbush": that whole name, not every Young Israel there.
    const exact = new RegExp(`\\bof (?:the )?${T.town.split(' ')[0]}`).test(t0) ? own.filter((h) => h.said >= 0.99 && h.d <= 0.01 && h.name >= 0.98) : [];
    if (exact.length) hits = exact;
    else if (own.length || here.length) {
      const m = new Map(here.map((h) => [h.i, h]));
      for (const h of own) if (!m.has(h.i) || m.get(h.i).s < h.s) m.set(h.i, h);
      hits = [...m.values()].sort((a, b) => b.s - a.s);
    }
    else if (!T.strong && whole.length) hits = whole;
    else if (rest.length) { hits = rest; far = true; }
  } else hits = run(t0);
  if (near && !town) { const n = L.norm(near); const here = hits.filter((h) => [...ix.list[h.i].places].some((p) => p === n)); if (here.length && here[0].s >= hits[0].s - 0.03) { hits = here; town = n; } }
  if (!hits.length) return { ...none, town };
  const top = hits[0];
  if (top.said < 0.68) return { ...none, town };
  // Everything about as good as the best one fits what he said.
  // So does one that sounds like it and whose whole name he said ("zichron
  // alta": Zichron Alter as well as Zichron Alta Feiga).
  const fits = hits.filter((h) => h.s >= top.s - 0.045 || (h.said >= top.said - 0.1 && h.d <= top.d + 0.11) || (h.d <= 0.25 && h.said >= 0.7 && (h.name >= Math.max(0.9, top.name - 0.02) || h.name >= top.name + 0.05)));
  const d = (h) => { const x = ix.list[h.i].x; return Number.isFinite(lat) && x.lat != null ? L.hav(lat, lng, x.lat, x.lng) : 0; };
  // The same shul listed twice is one.
  const seen = new Set(), list = [];
  for (const h of fits.map((h) => ({ h, d: d(h) })).sort((a, b) => Math.round((top.s - a.h.s) * 20) - Math.round((top.s - b.h.s) * 20) || a.d - b.d)) {
    const e = ix.list[h.h.i], k = `${[...e.words].filter((w) => w !== 'congregation').sort().join(' ')}|${L.norm(e.x.city)}|${L.norm(e.x.address).split(' ')[0]}`;
    if (!seen.has(k)) { seen.add(k); list.push(e.x); }
  }
  // Sure: every word said, as it is spelled, and it is a fair part of the
  // name ("surah" alone is not surely Machne Chayei Surah).
  const sure = top.said >= 0.97 && top.d <= 0.02 && !far && top.name >= 0.45 && (list.length > 1 || (top.name >= 0.5
    // Another shul sounds like it and fits the words better: ask.
    && !hits.some((h) => h !== top && h.said >= 0.75 && h.name > top.name + 0.12)));
  return { how: list.length === 1 ? 'one' : 'which', sure, far, town, total: list.length, list: list.slice(0, max), all: list };
}

// Two rows of the lists that are one shul: the same name in the same town.
// "Bais Malka of Monsey", in Monsey, is Bais Malka.
const nameKey = (x) => { const e = index().list.find((y) => y.x === x), t = new Set(e ? [...e.places].flatMap((p) => p.split(' ').map(canon)) : []); const w = [...new Set(toks(x.name))].filter((y) => y !== 'congregation' && y !== 'shul'), k = w.filter((y) => !t.has(y)); return (k.length ? k : w).sort().join(' '); };
const KEY = new Map(); const keyOf = (x) => { if (!KEY.has(x)) KEY.set(x, nameKey(x)); return KEY.get(x); };
const allKey = (x) => [...new Set(toks(x.name))].filter((y) => y !== 'congregation' && y !== 'shul').sort().join(' ');
const same = (a, b) => a === b || (keyOf(a) === keyOf(b) || allKey(a) === allKey(b)) && (L.norm(a.city) === L.norm(b.city) || placesOf(a).some((p) => placesOf(b).includes(p)));
const PL = new Map(); function placesOf(x) { if (!PL.size) for (const e of index().list) PL.set(e.x, [...e.places].filter((p) => p !== 'brooklyn')); return PL.get(x) || []; }
// A whole request ("when is Mincha at Bobov in Monsey") and what the
// understanding made of it: the name as it was said, with its town.
function ask(said, it = {}, opts = {}) {
  const full = find(said, opts);
  if (full.how === 'one' && full.sure) return full;
  const q = it.shul || (it.place && it.place !== 'home' ? it.place : '');
  if (!q || full.how !== 'none' || full.plain) return full;
  const part = find(q, opts);
  // Only a town was left of it: not a shul's name.
  return !townIn(bareName(q)).rest || index().towns.has(bareName(q)) ? full : { ...part, sure: false };
}

// A sentence another feature took ("nearby", "gemach", "call") that names a
// listed shul word for word, or asks for a minyan there: what to do instead.
const PRAYS = /\b(?:mincha|maariv|shacharis|minyan|minyanim|daven|davening)\b/, TAKEN = /^(?:nearby|ask|gemach|call|cant|secret|today|find|weather)$/;
function instead(said, it) {
  if (!it || !TAKEN.test(it.do)) return null;
  const t = L.norm(said), prays = PRAYS.test(t), shul = /\bshul\b/.test(t);
  if (!prays && !shul && it.do !== 'nearby' || /\b(?:number|phone|e ?mail|directions|address|ride|taxi|bus to|remind|gemach for|rabbi|rav)\b/.test(t)) return null;
  const v = find(said);
  if (v.how === 'none' || !(v.sure && (v.list.length === 1 || prays || shul))) return null;
  const p = /\bmincha\b/.test(t) ? 'm' : /\bmaariv\b/.test(t) ? 'a' : /\bshacharis\b/.test(t) ? 's' : 'n';
  return { do: 'minyan', prayer: p, shul: townIn(bareName(said)).rest || bareName(said) };
}

module.exports = { ask, instead, same, find, townIn, bareName, alike, canon, toks, index };
