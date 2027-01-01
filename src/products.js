'use strict';
// Questions about products and the companies that make them (owner, Jan 1):
// what sizes a brand comes in, who makes it, when it started, which brand
// people buy most, and two brands side by side. Company facts are from
// Wikidata (CC0) and sizes from Open Food Facts and its sister lists (ODbL),
// built by scripts/build-brands.py into src/brands-data.js. Prices, stars and
// review counts always come live from the stores. What is not known is not
// said, and nothing here ever calls a food kosher.

const key = (b) => String(b || '').toLowerCase().replace(/&| and /g, 'and').replace(/é/g, 'e').replace(/[^a-z0-9]/g, '');
let IX = null;
function load() {
  if (IX) return IX;
  IX = { b: new Map(), items: new Set(), heads: new Set() };
  try { const d = require('./brands-data'); for (const r of d.brands) IX.b.set(key(r[0]), r); for (const [a, b] of Object.entries(d.also || {})) if (!IX.b.has(a)) IX.b.set(a, IX.b.get(b)); } catch { /* none */ }
  try {
    const sh = require('./shop-data');
    for (const i of [...sh.all, ...sh.everyday, ...sh.top]) { const t = String(i).toLowerCase(); IX.items.add(t); IX.heads.add(t.split(' ').pop()); }
  } catch { /* none */ }
  return IX;
}
// [name, what it is, maker, year, country, founder, kinds [[kind, sizes]]]
function brand(name) {
  const k = key(name);
  if (k.length < 2) return null;
  const { b } = load();
  const r = b.get(k) || b.get(k.replace(/s$/, '')) || b.get(k + 's');
  return r ? { name: r[0], what: r[1], maker: r[2], year: r[3], country: r[4], founder: r[5], kinds: r[6] || [] } : null;
}
// Everyday words that are also brand names ("always", "gain") are brands
// only when the question is about a brand.
const isBrand = (w) => key(w).length >= 4 && Boolean(brand(w));
// Is this an item the lists know: its full name, its last word, or a brand.
function known(item) {
  const t = String(item || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  const { items, heads } = load();
  if (!t || items.has(t) || items.has(t.replace(/s$/, ''))) return true;
  const w = t.split(' ');
  const last = w[w.length - 1];
  return heads.has(last) || heads.has(last.replace(/s$/, '')) || heads.has(last + 's') || isBrand(t) || (w.length > 1 && (isBrand(w[0]) || isBrand(w.slice(0, 2).join(' '))));
}

// The brand at the start or end of some words, and the rest as the item.
function split(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9'& ]/g, ' ').replace(/\s+/g, ' ').trim();
  const bare = t.replace(/^(?:a|an|the|some|my|your) /, '');
  if (bare !== t && brand(t)) return { brand: brand(t), item: '' };
  const w = bare.split(' ').filter(Boolean);
  for (let n = Math.min(6, w.length); n >= 1; n--) {
    const b = brand(w.slice(0, n).join(' '));
    if (b) return { brand: b, item: w.slice(n).join(' ').replace(/^(?:brand|company)\b ?/, '') };
  }
  return { brand: null, item: w.join(' ') };
}

const NOT = /\b(?:my|mincha|maariv|shacharis|minyan|shul|flight|flights|train|bus|ticket|weather|appointment|account|bill|email|order|store|stores|street|hotel|road|bank|car service|rav|rabbi|yeshiva|school|hospital|doctor|directions?)\b/;
// What he asks, or null. { ask: 'sizes'|'who'|'when'|'about'|'makes'|'pop'|'compare', ... }
// Words of other menus ("the history of my bank"): only when they are part
// of a brand's own name ("Cooper Street").
function read(text) {
  const q = read0(text);
  if (!q) return null;
  const x = String(text).toLowerCase().replace(/[\u2018\u2019]/g, "'");
  if (!NOT.test(x)) return q;
  const names = [q.brand, q.a && q.a.brand, q.b && q.b.brand].filter(Boolean).map((b) => b.name.toLowerCase()).join(' ');
  const left = x.match(new RegExp(NOT.source, 'g')).filter((w) => !names.includes(w));
  return left.length ? null : q;
}
function read0(text) {
  const t = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9'& ]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:please |can you (?:please )?(?:tell me )?|could you (?:please )?(?:tell me )?|tell me |i want to know |i'd like to know |do you know |so |hi |hello )+/, '').replace(/ (?:please|thank you|thanks)$/, '').replace(/^(?:what|who|when|where|how)'s\b/, (m) => m.replace("'s", ' is'));
  if (!t || t.length > 120) return null;
  let m;
  const one = (ask, x, strict = true) => { const p = split(x); return strict && !p.brand ? null : { ask, ...p, said: x.replace(/^(?:a|an|the|some) /, '') }; };
  // Two things side by side.
  m = t.match(/^(compare (?:the )?prices? (?:of|for|between)|compare|comparing|(?:what is|what's) the difference between|(?:which|what) (?:one )?(?:is|are|costs?) (?:the )?(?:cheaper|better|less|more popular|cheapest|best|less expensive|more expensive)(?: value| price)?|is|are) (.{5,90})$/);
  if (m) {
    const pr = /price/.test(m[1]);
    const by = /^(?:is|are)$/.test(m[1]) ? /^ (?:cheaper|better|less expensive|more popular|more expensive) (?:than|then) / : /^(?:which|what (?:one|is the (?:ch|b)))/.test(m[1]) ? /^ or / : pr ? /^ (?:and|to|versus|vs|against|or) / : /^ (?:and|to|with|versus|vs|against|or) /;
    let best = null;
    // "Red and White and Lake": the cut that leaves a brand on both sides.
    if (!(pr && (load().items.has(m[2]) || brand(m[2])))) for (let i = 2; i < m[2].length - 2; i++) {
      const c = m[2][i] === ' ' && by.exec(m[2].slice(i));
      if (!c) continue;
      const x = m[2].slice(0, i), y = m[2].slice(i + c[0].length); const p = split(x), q = split(y);
      const n = (p.brand ? 2 : 0) + (q.brand ? 2 : 0) + (p.brand && !p.item ? 0.5 : 0) + (q.brand && !q.item ? 0.4 : 0);
      if ((n >= 2 && !pr || n >= 4 || (!pr && known(x) && known(y))) && (!best || n > best.n)) best = { n, x, y, p, q };
    }
    if (best) {
      const { x, y, p, q } = best;
      // "Heinz and Hunts ketchup": the item belongs to both.
      const item = p.item && p.brand ? p.item : q.brand ? q.item : '';
      return { ask: 'compare', a: { brand: p.brand, item: p.brand ? p.item || item : x }, b: { brand: q.brand, item: q.brand ? q.item || item : y } };
    }
    if (!/^(?:what|which|is|are)\b/.test(m[1])) return null;
  }
  m = t.match(/^(?:what|which|how many) (?:different )?sizes? (?:do |does |are |is |can i get |of )?(?:there (?:for |of |in )?)?(.{2,60}?)(?: (?:come|comes|available|sold|sell|have|has|there|make|makes)(?: in| are there)?)?$/)
    || t.match(/^(?:what are )?(?:the |all the )?sizes (?:of|for|in) (.{2,60})$/)
    || t.match(/^(?:how big|how large) (?:is|are) (?:a |an |the )?(?:(?:box|bottle|bag|pack|package|can|jar|container|roll)s? of )?(.{2,60})$/)
    || t.match(/^in (?:what|which) sizes? (?:do|does|is|are) (.{2,60}?)(?: (?:come|comes|available|sold|sell))?(?: in)?$/);
  if (m) { const p = split(m[1]); return p.brand || known(m[1]) ? { ask: 'sizes', ...p, said: m[1] } : null; }
  m = t.match(/^(?:who|what company|which company) (?:makes|made|owns|produces|manufactures|is behind|is the (?:maker|owner|manufacturer) of) (.{2,45})$/);
  if (m) return one('who', m[1]);
  m = t.match(/^(?:when|what year|in what year) (?:did|was|were) (.{2,45}?) (?:start|started|begin|founded|created|established|invented|come out|open|made|first made)$/) || t.match(/^how old is (.{2,45}?)(?: company| brand)?$/);
  if (m) return one('when', m[1]);
  m = t.match(/^(?:what is |give me )?(?:the )?(?:history|story|background) (?:of|behind|on|about) (.{2,45}?)(?: company| brand)?$/) || t.match(/^(?:tell me )?about (?:the )?(?:company |brand )?(.{2,45}?)(?: company| brand)?$/) || t.match(/^what (?:is|are|kind of (?:brand|company) is) (.{2,45}?)(?: company| brand)?$/) || t.match(/^(?:where|what country) (?:is|are|does) (.{2,45}?) (?:from|made|come from)$/);
  if (m && !/\b(?:price|cost|time|number|address|sizes?|best|most|popular|cheapest)\b/.test(m[1])) { const o = one('about', m[1]); return o && !o.item ? o : null; }
  m = t.match(/^what (?:else )?(?:does|do) (.{2,45}?) (?:make|sell|produce)$/) || t.match(/^what (?:products|items|things) (?:does|do) (.{2,45}?) (?:make|sell|have)$/);
  if (m) { const o = one('makes', m[1]); return o && !o.item ? o : null; }
  m = t.match(/^(?:what|which)(?: is| are)? (?:the )?(?:(?:most popular|best selling|top|most common|best known|popular) )?(?:brands?|companies|company|kinds?) (?:of|for|make|makes) (.{2,45}?)(?: (?:is|are) (?:the )?(?:most popular|best|best selling|popular|there))?$/)
    || t.match(/^(?:what|which) (?:is|are) the most popular (.{2,45}?)(?: brands?| company)?$/) || t.match(/^(?:what|which) (.{2,45}?) (?:is|are) (?:the )?most popular$/) || t.match(/^(?:what|which) (.{2,30}?) brands? (?:is|are) (?:the )?(?:most popular|best|popular|there)$/) || t.match(/^(?:what|which) (.{2,45}?) do (?:most )?people (?:buy|like|get)(?: the)?(?: most)?$/);
  if (m) { const x = m[1].replace(/ brands?$/, ''); return known(x) ? { ask: 'pop', ...split(x), said: x } : null; }
  return null;
}

const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const say = (x) => String(x || '').replace(/&/g, 'and').replace(/,? (?:Inc|LLC|Ltd|Co|Corp|PLC|GmbH|KGaA)\.?$/i, '').trim();
const UNITS = { oz: 'ounces', 'fl oz': 'fluid ounces', lb: 'pounds', ct: 'count', gal: 'gallons', qt: 'quarts', pt: 'pints', l: 'liters', sheets: 'sheets', rolls: 'rolls', pack: 'pack' };
const sizeSay = (z) => { const m = /^([\d.]+) (.+)$/.exec(z); if (!m) return z; const u = UNITS[m[2]] || m[2]; return `${m[1]} ${m[1] === '1' ? u.replace(/s$/, '') : u}`; };
// The offline part of an answer; '' when it is not known.
function facts(q) {
  const b = q.brand;
  if (!b) return '';
  const it = say(b.name);
  const who = b.maker ? `${it} belongs to ${say(b.maker)}.` : '';
  const when = b.year ? `It started in ${b.year}${b.founder ? `, founded by ${say(b.founder)}` : ''}.` : b.founder ? `It was founded by ${say(b.founder)}.` : '';
  const makes = b.kinds.length ? `It makes things like ${and(b.kinds.slice(0, 4).map((k) => k[0]))}.` : '';
  const what = b.what ? `${it}: ${say(b.what)}.` : '';
  switch (q.ask) {
    case 'who': return who || (what && when ? `I do not know of another company that owns ${it}. ${what}` : '');
    case 'when': return b.year ? `${it} started in ${b.year}${b.founder ? `, founded by ${say(b.founder)}` : ''}.` : '';
    case 'makes': return makes ? makes.replace(/^It/, it) : '';
    // Only what it makes is too little: the assistant looks it up.
    case 'about': { const l = [what, who, when].filter(Boolean); if (!l.length) return ''; if (makes) l.push(makes); if (!what) l[0] = l[0].replace(/^It/, it); return `${l.join(' ')} That is from Wikidata, a free public list.`; }
    case 'sizes': {
      const k = (q.item && b.kinds.find((x) => q.item.includes(x[0].replace(/s$/, '')) || x[0].includes(q.item.replace(/s$/, '')))) || (!q.item && b.kinds.find((x) => x[1].length)) || null;
      return k && k[1].length ? `${it} ${k[0]}: the sizes I have on file are ${and(k[1].slice(0, 5).map(sizeSay))}.` : '';
    }
    default: return '';
  }
}

module.exports = { read, facts, brand, isBrand, known, split, key, sizeSay, and, say };
