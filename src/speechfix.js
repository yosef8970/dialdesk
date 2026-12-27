'use strict';
// The correction step (owner, V5/N1f): before Dialjet matches what a caller
// said, a known mishearing or spelling from the owner's speech dictionary is
// changed to its main form ("minha in west get" -> "mincha in Westgate").
// Longest phrase first, up to 6 words. Never used on dictation screens.
let DATA = null;
function data() { if (!DATA) DATA = require('./speech-data'); return DATA; }

function correct(text) {
  const raw = String(text || '');
  if (!raw.trim()) return raw;
  const { w, p } = data();
  const toks = raw.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  const out = []; let changed = false;
  for (let i = 0; i < toks.length;) {
    let hit = null;
    for (let n = Math.min(6, toks.length - i); n >= 1 && !hit; n--) {
      const k = toks.slice(i, i + n).join(' ');
      const v = w[k] || p[k];
      if (v) hit = { n, v };
    }
    if (hit) {
      out.push(hit.v); i += hit.n; changed = true;
      // "lanes mill estates" -> "Lanes Mill Estates", not "... Estates estates".
      const tail = hit.v.toLowerCase().split(' ');
      while (i < toks.length && tail.includes(toks[i]) && !toks.slice(i - hit.n, i).includes(toks[i])) i++;
    } else { out.push(toks[i]); i++; }
  }
  return changed ? out.join(' ') : raw;
}

// "what time is have dollar in Pine River": in this one sentence shape, a
// look-alike kept out of everyday correction is changed (v3 dictionary).
const FRAME = /^((?:what time is|when is|where is|find|any|can you check|is there|do you have the number for|need|is|help me find|whats the schedule for|what s the schedule for) )(.{3,30}?)( (?:in|near|around|open|at|info|happening) .*)$/;
function correctFrame(text) {
  const raw = String(text || '');
  const t = raw.replace(/[’']/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(new RegExp(FRAME.source, 'i'));
  if (!m) return raw;
  const v = (data().wx || {})[m[2].toLowerCase()];
  return v ? m[1] + v + m[3] : raw;
}
module.exports = { correct, correctFrame };

// Routing by the dictionary's word kinds, for a sentence the rules could not
// place (owner, V5): a davening word goes to Minyan, a zman to Zmanim, a
// parsha to Today, a food to Places nearby, a chesed group to the number
// finder. Halacha, hechsherim and Yiddish stay with the question answerer.
const PRAYER = { shacharis: 's', mincha: 'm', maariv: 'a', ' plag minyan': 'm' };
function findTerms(t) {
  const { t: T } = data();
  const ws = t.split(' '); const out = [];
  for (let i = 0; i < ws.length;) {
    let hit = null;
    for (let n = Math.min(5, ws.length - i); n >= 1 && !hit; n--) { const k = ws.slice(i, i + n).join(' '); if (T[k]) hit = { k, c: T[k], n }; }
    if (hit) { out.push(hit); i += hit.n; } else i++;
  }
  return out;
}
function placeOf(t) {
  const m = t.match(/\b(?:in|near|around|by|at|for|close to)\s+([a-z0-9 ]{2,40})$/);
  if (!m) return '';
  let p = m[1].replace(/\b(?:this|next|on|tonight|today|tomorrow|friday|shabbos|motzei)\b.*$/, '').trim();
  return p;
}
function route(speech) {
  const t = String(speech || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const terms = findTerms(t);
  const place = placeOf(t) || undefined;
  const has = (c) => terms.find((x) => x.c === c);
  const holidayWord = /\b(chanuka|chanukah|purim|rosh chodesh|pesach|shavuos|rosh hashana|yom kippur|sukkos|simchas torah|tu bishvat|tu b ?shvat|tu b ?shevat|lag baomer|lag b omer|tisha b ?av|shushan purim)\b/;
  if (/\b(parsha|parasha|parshah|sedra|sidra)\b/.test(t) && !/\b(minyan|daven|shul|leining)\b/.test(t)) return { do: 'today', parsha: 1 };
  // "Is Star-K accepted in Pico": a question for the question answerer.
  if (has('k') && !/\b(restaurants?|pizza|bakery|store|shop|place|places|eat)\b/.test(t)) return { do: 'ask', q: String(speech), guess: 1 };
  // "Minyan times at Sons of Israel near Shady Lane", "address for Etzel".
  const sh = t.match(/^(?:minyan times|minyanim|davening times|times|address|the address|directions) (?:at|for|of|to) (.{3,50}?)(?: (?:in|near|around) (.{2,40}))?$/);
  if (sh && !/^(?:my|the|a) /.test(sh[1])) return { do: 'minyan', prayer: 'n', shul: sh[1], ...(sh[2] ? { place: sh[2] } : {}) };
  if (/\b(taanis|tzom|fast of|fast day|asara b ?teves|shiva asar|17 tammuz|tzom gedalia)\b/.test(t)) return { do: 'fast' };
  if (has('z') && !/\b(minyan|daven|shul)\b/.test(t)) return { do: 'zmanim', place: place || 'home' };
  // A mikvah is a place to find; an eruv question is for the question
  // answerer (never guessed). Neither is a minyan (v3 dictionary, Dec 27).
  { const pl = /\b(keilim mikvah|mikvah|mikveh|mikvaos|sofer|soferim|shatnez|shatnes|sheitel macher)\b/.exec(t); if (pl && !/\b(minyan|daven|davening|shacharis|mincha|maariv)\b/.test(t)) { const w = pl[1].replace(/mikveh|mikvaos/, 'mikvah').replace(/soferim/, 'sofer').replace(/shatnes/, 'shatnez') + (pl[1].startsWith('shat') ? ' testing' : ''); return { do: 'nearby', what: w + (place && place !== 'home' ? ' in ' + place : '') }; } }
  if (/\b(eruv|eiruv)\b/.test(t) && !/\b(minyan|daven|davening|shacharis|mincha|maariv)\b/.test(t)) return { do: 'ask', q: String(speech), guess: 1 };
  if (/\b(minyan|minyanim|daven|davening|shul|kaddish|leining|selichos)\b/.test(t) || has('d')) {
    if (/\b(directions|how do i get)\b/.test(t)) return null;
    const d = has('d');
    return { do: 'minyan', prayer: (d && PRAYER[d.k]) || (/\bmincha\b/.test(t) ? 'm' : 'n'), ...(place ? { place } : { place: 'home' }) };
  }
  if (has('z') || /\b(zman|zmanim|alos|netz|shkia|chatzos|tzeis|plag)\b/.test(t)) return { do: 'zmanim', place: place || 'home' };
  if (holidayWord.test(t)) return { do: 'holiday', q: t };
  if (has('r')) return { do: 'today', parsha: 1 };
  if (has('s') || has('h')) return /\b(candle|candles|licht|shabbos)\b/.test(t) ? { do: 'zmanim', place: place || 'home', which: 'shabbos' } : { do: 'today' };
  if (has('f')) return { do: 'nearby', what: `kosher ${has('f').k}`, ...(place ? { place } : {}) };
  if (has('c')) return { do: 'find', name: `${has('c').k}${place ? ' ' + place : ''}` };
  // "Looking for chesed near Boro Park": the number finder.
  const lf = t.match(/^(?:looking for|where is|where can i find|information for|info for) (.{2,40}?) (?:near|in|around) (.{2,40})$/);
  if (lf && (has('y') || has('g') || has('l'))) return { do: 'find', name: `${lf[1]} ${lf[2]}` };
  return null;
}

module.exports.route = route;
module.exports.correctFrame = correctFrame;
