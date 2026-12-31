'use strict';
// A Yiddish phone question (Yiddish letters, Chasidish, Litvish or older
// Litvish sounds) turned into the same plain English question (owner, Dec 30).
// First the whole sentence is compared with known shapes ("ven iz ___ in ___");
// when none fits, known names, foods and towns are put into English and
// src/yiddish-words.js does the rest word by word. Never used for halacha.
const words = require('./yiddish-words');

const norm = (s) => String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/[?!.,;"״׳'’]/g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
const HEBREW = /[\u05D0-\u05EA]/;
const NAMES = new Set(['first', 'last', 'place', 'item', 'street', 'fam', 'shop']);
const LEAD = new Set('הער|ביטע|אנטשולדיגט|נו|עם|זייט אזוי גוט|her|bite|antshildigt|antshuldigt|nu|ni|em|הער אויס|her oys|א גוטן|a gitn|a gutn|שלום עליכם|shulem aleichem|sholem aleichem|sholom aleichem|זאג מיר ביטע|zug mir bite|zog mir bite|איך האב א פראגע|ich hob a frage|listen|hello|please|shalom aleichem'.split('|'));
const TAIL = new Set('ביטע|bite|א דאנק|a dank|יישר כח|yasher koyech|yasher koach|please|thank you|איך דארף עס שנעל|ich darf es shnel'.split('|'));

let D = null;
function load() {
  if (D) return D;
  const raw = require('./yiddish-ask-data');
  const shapes = [];
  for (const [forms, en] of raw.P) {
    const byLen = {};
    for (const f of forms) { const k = f.split(' '); (byLen[k.length + ':' + k.map((x) => (x[0] === '{' ? x : '')).join()] ??= []).push(k); }
    for (const list of Object.values(byLen)) shapes.push({ en, at: list[0].map((x, i) => (x[0] === '{' ? { slot: x.slice(1, -1) } : { lit: new Set(list.map((k) => norm(k[i]))) })) });
  }
  const kinds = {}; const all = new Map();
  for (const [k, v] of Object.entries(raw.W)) {
    const m = kinds[k] = new Map();
    for (const [e, fs] of Object.entries(v)) for (const f of [...fs, norm(e)]) {
      if (!m.has(f)) m.set(f, e);
      if (!/^(?:first|last|num|time|tef)$/.test(k) && (HEBREW.test(f) ? f.length > 2 : f.length > 4) && !all.has(f)) all.set(f, e);
    }
  }
  kinds.place2 = kinds.city = kinds.place; kinds.item2 = kinds.mass = kinds.item;
  return (D = { shapes, kinds, all, A: raw.A });
}

// One letter off ("minchа" / "monsi"), for words of five letters or more.
function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let x = a.length, y = b.length; while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y--; }
  return x - i <= 1 && y - i <= 1;
}
function slotWord(kind, said) {
  const m = load().kinds[kind];
  if (!m) return '';
  if (m.has(said)) return m.get(said);
  // People's names, and towns and stores in English letters, are never changed to a close one.
  if (said.length < 5 || /^(?:first|last)$/.test(kind) || (!HEBREW.test(said) && /^(?:place|place2|city|fam|street|shop)$/.test(kind))) return '';
  let hit = '';
  for (const [f, e] of m) if (near(said, f)) { if (hit && hit !== e) return ''; hit = e; }
  return hit;
}
const sounds = (w) => (HEBREW.test(w) ? words.heb(w) : w);

function fit(shape, tok, cut) {
  let best = null;
  const at = shape.at;
  const go = (i, j, score, got) => {
    // He stopped before the end ("ver farkoyft petrishke in ..."): the start is
    // kept, and the caller is asked for the rest. Nothing is filled in.
    if (cut && j === tok.length && i < at.length && i >= 3 && at.slice(0, i).filter((x) => x.lit).length >= 2 && (!best || score - 2 > best.score)) best = { score: score - 2, got: { ...got }, cut: at.slice(i).some((x) => x.lit) ? 2 : 1 };
    if (i === at.length) { if (j === tok.length && (!best || score > best.score)) best = { score, got: { ...got } }; return; }
    if (j >= tok.length || (!cut && tok.length - j < at.length - i)) return;
    const p = at[i];
    if (p.lit) {
      const w = tok[j];
      if (p.lit.has(w)) go(i + 1, j + 1, score + 1, got);
      else if (w.length > 4) { for (const l of p.lit) if (near(l, w)) { go(i + 1, j + 1, score + 0.6, got); break; } }
      return;
    }
    for (let n = Math.min(5, tok.length - j); n > 0; n--) {
      const said = tok.slice(j, j + n).join(' ');
      const e = slotWord(p.slot, said);
      if (e) go(i + 1, j + n, score + 1.5 + n * 0.5, { ...got, [p.slot]: e });
      else if (n < 3 && NAMES.has(p.slot) && !Object.values(got).includes(null) && got._u === undefined) go(i + 1, j + n, score - 0.5, { ...got, _u: 1, [p.slot]: sounds(said) });
    }
  };
  go(0, 0, 0, {});
  return best;
}

function ends(t) {
  for (let i = 0; i < 3; i++) {
    const w = t.split(' '); let hit = 0;
    for (const n of [5, 4, 3, 2, 1]) if (w.length - n >= 2) {
      if (LEAD.has(w.slice(0, n).join(' '))) { w.splice(0, n); hit = 1; break; }
      if (TAIL.has(w.slice(-n).join(' '))) { w.splice(-n, n); hit = 1; break; }
    }
    t = w.join(' ');
    if (!hit) break;
  }
  return t;
}

// The English question for a sentence that has one of the known shapes, or ''.
function shaped(text, cut) {
  const tok = ends(norm(text).replace(/(\d) (?=\d\d\b)/g, '$1:')).split(' ');
  if (tok.length < 3 || tok.length > 22) return '';
  const have = new Set(tok);
  let best = null;
  for (const s of load().shapes) {
    let lit = 0, miss = 0; for (const p of s.at) if (p.lit) { lit++; let ok = false; for (const l of p.lit) if (have.has(l)) { ok = true; break; } if (!ok) miss++; }
    if ((!cut && miss > 1) || lit < 1) continue;
    const f = fit(s, tok, cut);
    if (f && f.score >= 2 && (!best || f.score > best.score)) best = { ...f, en: s.en };
  }
  if (!best) return cut ? '' : shaped(text, true);
  if (best.cut) {
    // Only when the English also just stops there; a hole in the middle is left to the word list.
    const cutAt = [...best.en.matchAll(/\{(\w+)\}/g)].find((m) => !best.got[m[1]]);
    if (!cutAt) return '';
    const rest = [...best.en.slice(cutAt.index).matchAll(/\{(\w+)\}/g)];
    if (rest.some((m) => best.got[m[1]])) return '';
    const head = best.en.slice(0, cutAt.index).replace(/\{(\w+)\}/g, (x, k) => best.got[k] || '').replace(/\s+/g, ' ').trim();
    // "ven iz shkia haynt" is a whole question: no town was started, so none is asked for.
    return /^(?:in|fun|fin|kayn|keyn|tsu|tsi|nebn|neibn|oyf|far|vegn|a|an|אין|פון|קיין|צו|נעבן|אויף|פאר|וועגן|א|אן)$/.test(tok[tok.length - 1]) ? head : head.replace(/(?: (?:in|on|at|from|to|near|for|about|of|the|a|an))+$/i, '');
  }
  return best.en.replace(/\{(\w+)\}/g, (x, k) => best.got[k] || '').replace(/\s+/g, ' ').trim();
}

// Names, foods and towns that are known, put into English; the rest stays.
function known(text) {
  const { all, A } = load(); const w = norm(text).split(' '); const out = [];
  for (let i = 0; i < w.length;) {
    let n = Math.min(4, w.length - i), e = '';
    for (; n > 0; n--) { e = all.get(w.slice(i, i + n).join(' ')) || ''; if (e) break; }
    if (e) { if (/^an? /i.test(e) && /^(?:a|an|א|אן)$/.test(out[out.length - 1] || '')) out.pop(); out.push(e.toLowerCase()); i += n; } else { out.push(A[w[i]] || w[i]); i++; }
  }
  return out.join(' ');
}

// Small words the older list lacks, in the order they are tried.
const MORE = [
  [/\b(?:vos|vus) (?:iz|is) (?:di|der) (?:tsayt|tsaat) (?:fun|fin)\b/g, 'what time is'],
  [/^(?:ruf|rif) on\b/g, 'call'], [/\bven ma[ck]h?t (?:tsu|zu|tsi) (.+)$/g, 'what time does $1 close'], [/\b(?:vos|vus) far(?: an?)?\b/g, 'what'], [/\b(?:hob|hub) ich\b/g, 'did i get'],
  [/\b(?:iz|is|eiz) (?:do|du)\b/g, 'is there'], [/\b(?:zenen|zaynen) (?:do|du)\b/g, 'are there'], [/\b(?:velche|velcher) (.+?) (?:iz|is) ofn\b/g, 'which $1 is open'], [/\b(?:iz|is) ofn\b/g, 'is open'], [/\bofn\b/g, 'open'],
  [/\b(?:vos|vus) (?:iz|is) (?:di|der) (?:prayz|praaz|prays) (?:fun|fin)\b/g, 'what is the price of'], [/\b(?:prayz|praaz|prays)\b/g, 'price'],
  [/\b(?:vos|vus) (?:iz|is) (?:di|der) (?:numer|nimer) (?:fun|fin)\b/g, 'what is the number of'], [/\b(?:numer|nimer) (?:fun|fin)\b/g, 'number of'],
  [/\b(?:ver|vu) (?:farkoyft|farkeyft)\b/g, 'who sells'], [/\bvu bakumt men|vi bakimt men\b/g, 'where can i buy'],
  [/\bder(?:tseyl|tsayl) mir (?:iber|vegn)\b/g, 'tell me about'], [/\b(?:nem|nemt) (?:arop|arup|arum) (.+?)(?: (?:fun|fin) (?:di|der|mayn|maan) list[ae]?)?$/g, 'take $1 off my list'],
  [/\b(?:shrayb|shraab) (?:oyf|uf) az (?:ich|ikh) darf\b/g, 'write down that i need'], [/\b(?:oyf|af) (?:di|der|mayn|maan) list[ae]?\b/g, 'on my list'],
  [/\b(?:loz|laz|let) iber an? (?:mesedzh|message) far\b/g, 'leave a message for'], [/\b(?:shrayb|shraab|shik) an? (?:imayl|email) (?:tsu|tsi)\b/g, 'send an email to'],
  [/\bleyen mir|layen mir\b/g, 'read me'], [/\b(?:ich|ikh) (?:vil|vel) hern a (?:shiur|shier)\b/g, 'i want to hear a shiur'], [/\bvi (?:iz|is) (?:di|der) (?:trefik|traffic)\b/g, 'how is the traffic'], [/\btrefik\b/g, 'traffic'],
  [/\b(?:ver|vu) fort|ver furt\b/g, 'who is driving'], [/\b(?:gemach|gmach) far\b/g, 'gemach for'], [/\bgmach\b/g, 'gemach'], [/\baz (?:ich|ikh) (?:kum|kim)\b/g, 'that i am coming'], [/\bdarf borgn\b/g, 'need to borrow'],
  [/\bvos far a|vus far a\b/g, 'what'], [/\ba ?z[ea]y?ger iz (?:es )?(?:yetst|yetzt|itst)\b/g, 'azeyger'], [/\bvifl (?:azeyger|azayger)\b/g, 'what time is it'], [/\b(?:yetst|itst)\b/g, 'now'], [/\bchavrus[ae]|chavris[ae]\b/g, 'learning partner'], [/\bdos yur|dos yor\b/g, 'this year'],
];
const plain = (t) => MORE.reduce((x, [re, to]) => x.replace(re, to), t);

// At least two words that only a Yiddish question has ("nem arop", "far ... liste").
const ENGLISH = new Set('a an in is am me i the of to for far fun fin on or hot men her hob do du er es az ken kar bus list new hotel shul her bay by mit kim kum un gas tog loz nor vet zol dem den der die das ton lost bin best'.split(' '));
let LITS = null;
function gate(t) {
  if (t && words.looksYiddish(t)) return true;
  if (!LITS) { LITS = new Set(); for (const s of load().shapes) for (const p of s.at) if (p.lit) for (const l of p.lit) if (!ENGLISH.has(l)) LITS.add(l); }
  let n = 0; for (const w of norm(t).split(' ')) if (LITS.has(w)) n++;
  return n >= 2;
}

const POLITE = /^(?:(?:hi|hello|hey|so|yes|listen|excuse me|okay|ok|um|uh|please|dialjet|can you tell me|i wanted to know|do you know)\b,?\s+)+/i;
const CALLS = /^(?:ruf|rif|rof|farbind)\b/i; // a store or person to call: the name stays as said

// The sentence in English when it is Yiddish; anything else comes back unchanged.
function english(text) {
  const t0 = String(text || '');
  const t = t0.replace(POLITE, '') || t0;
  if (!gate(t)) return t0;
  return shaped(t) || (words.looksYiddish(t) ? words.translate(plain(CALLS.test(t) ? norm(t) : known(t))) : t0);
}

// For the call itself: only a sure match changes what was heard.
function shapedSay(text) {
  const t = String(text || '');
  return (gate(t) && shaped(t)) || t;
}

// A bare name or thing in Yiddish letters ("beis yaakov"), with no question in it.
function bareName(text) {
  const w = norm(text).split(' ');
  if (w.length > 3 || !HEBREW.test(text)) return false;
  gate('');
  return !w.some((x) => LITS && LITS.has(x) && !/^(?:שבת|שיעור|שול|מנין)$/.test(x));
}

module.exports = { bareName, english, shaped, shapedSay };
