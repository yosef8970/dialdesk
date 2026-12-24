'use strict';
// Like-for-like price comparison (tester, Dec 23). Store results for one
// item are often different things: one box of Kleenex at one store and a
// case of 36 boxes at another, or three different earbuds. So:
//   1. The pack size of each result is read from its title ("8 boxes",
//      "pack of 12", "36 ct"), and prices are compared per box, roll, can
//      or piece. A case is never put next to one box as if it were the same.
//   2. Only the same product is compared across stores: the brand and the
//      model words must match. The best value product is chosen first (the
//      lowest price per piece), then each store's price for that same
//      product is found.
// Plain code, no AI, so it always works and costs nothing.

// Words that say what one piece is, and how to say it.
const PIECES = [
  ['box', /\b(box|boxes|bx)\b/i, 'box', 'boxes'],
  ['roll', /\b(rolls?)\b/i, 'roll', 'rolls'],
  ['can', /\b(cans?)\b/i, 'can', 'cans'],
  ['bottle', /\b(bottles?)\b/i, 'bottle', 'bottles'],
  ['bar', /\b(bars?)\b/i, 'bar', 'bars'],
  ['pair', /\b(pairs?|pr)\b/i, 'pair', 'pairs'],
  ['bag', /\b(bags?)\b/i, 'bag', 'bags'],
  ['jar', /\b(jars?)\b/i, 'jar', 'jars'],
  ['pack', /\b(packs?|pk|packages?)\b/i, 'pack', 'packs'],
];
const PIECE_WORDS = '(boxes|box|bx|rolls?|cans?|bottles?|bars?|pairs?|bags?|jars?|packs?|pk|packages?|count|ct|pieces?|pcs?|units?)';

// How many pieces a title is for, and what a piece is: { n, unit }.
// "Kleenex Tissues, 8 Boxes, 120 Tissues per Box" -> { n: 8, unit: 'box' }.
function packOf(title) {
  const t = ` ${String(title || '').toLowerCase().replace(/[,()[\]]/g, ' ')} `.replace(/\s+/g, ' ');
  const nums = [];
  const push = (n, word, how) => { n = Number(n); if (n > 1 && n <= 500) nums.push({ n, word: word || '', how }); };
  // "pack of 12", "case of 24 boxes", "set of 3"
  for (const m of t.matchAll(/\b(?:pack|case|box|set|carton|bundle|lot) of (\d{1,3})(?:\s+([a-z]+))?/g)) push(m[1], m[2], 'of');
  // "12-pack", "12 pk", "6pk"
  for (const m of t.matchAll(/\b(\d{1,3})\s?-?\s?(?:pack|pk|packs)\b/g)) push(m[1], 'pack', 'pack');
  // "8 boxes", "24 rolls", "12 cans", "2 pairs"
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,3})\\s?-?\\s?(?:(?:mega|double|triple|family|jumbo|super|giant|huge|large|big|regular|single|individual|value|travel|mini|small|full|cube|flat|upright)\\s)?${PIECE_WORDS}\\b`, 'g'))) {
    // "120 tissues per box" or "120 count per box" counts what is inside one box, not boxes.
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (/^\s*(per|\/|each|in each|a)\s/.test(after)) continue;
    push(m[1], m[2], 'word');
  }
  // "x 6" at the end of a title ("Tissues 120ct x 6")
  for (const m of t.matchAll(/\bx\s?(\d{1,2})\b/g)) push(m[1], '', 'x');
  if (!nums.length) return { n: 1, unit: pieceName(t) };
  // A count of boxes, rolls or cans beats a count of what is inside
  // ("8 boxes, 120 ct"); then "pack of", then the biggest plain number.
  const rank = (x) => (/^(boxes|box|bx|rolls?|cans?|bottles?|bars?|pairs?|bags?|jars?)$/.test(x.word) ? 0 : x.how === 'of' || x.how === 'pack' || x.how === 'x' ? 1 : /^(count|ct|pieces?|pcs?|units?)$/.test(x.word) ? 3 : 2);
  nums.sort((a, b) => rank(a) - rank(b));
  const best = nums[0];
  // "36 ct" of tissues is 36 tissues, not 36 boxes: a count of small things
  // is only used when the title names no boxes or packs at all.
  if (rank(best) === 3 && /\b(tissues?|sheets?|wipes?|napkins?|plates?|cups?|bags?)\b/.test(t)) {
    return { n: 1, unit: pieceName(t) };
  }
  // "12 pack" of cans is 12 cans.
  const word = pieceName(` ${best.word} `, null);
  const inside = pieceName(t.replace(/\b(pack|packs|pk|package|packages)\b/g, ' '), null);
  return { n: best.n, unit: (!word || word === 'pack') && inside ? inside : word || pieceName(t) };
}
function pieceName(t, none = 'piece') {
  for (const [key, re] of PIECES) if (re.test(t)) return key;
  return none;
}
function sayPieces(n, unit) {
  const p = PIECES.find((x) => x[0] === unit);
  const one = p ? p[2] : 'piece';
  const many = p ? p[3] : 'pieces';
  return `${n} ${n === 1 ? one : many}`;
}

// The words that name the product, without sizes and pack words.
const FILLER = new Set(['the', 'and', 'with', 'for', 'of', 'in', 'a', 'an', 'new', 'by', 'pack', 'packs', 'pk', 'count', 'ct', 'box', 'boxes', 'case', 'per', 'each', 'value', 'bundle', 'set', 'piece', 'pieces', 'pcs', 'size', 'family', 'mega', 'bulk', 'total', 'oz', 'fl', 'lb', 'lbs', 'ounce', 'ounces', 'inch', 'in', 'x', 'color', 'black', 'white', 'blue', 'red', 'pink', 'green', 'gray', 'grey', 'silver', 'gold', 'purple']);
function words(title) {
  return String(title || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter((w) => w.length > 1 && !FILLER.has(w) && !/^\d+$/.test(w));
}
// Model codes ("wf1000xm5", "a3949", "gen 2") must agree when both titles have them.
function models(title) {
  return String(title || '').toLowerCase().match(/\b(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9-]{3,}\b/g) || [];
}
function brandKey(row) {
  const b = String(row.b || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (b) return b;
  return (words(row.t)[0] || '');
}
function sameProduct(a, b) {
  const ba = brandKey(a);
  const bb = brandKey(b);
  if (ba && bb && ba !== bb && !String(b.t || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(ba)) return false;
  const ma = models(a.t).filter((m) => !/^\d+(ct|pk|oz|count|pack)$/.test(m));
  const mb = models(b.t).filter((m) => !/^\d+(ct|pk|oz|count|pack)$/.test(m));
  if (ma.length && mb.length && !ma.some((m) => mb.includes(m))) return false;
  const wa = new Set(words(a.t));
  const wb = new Set(words(b.t));
  if (!wa.size || !wb.size) return false;
  let both = 0;
  for (const w of wa) if (wb.has(w)) both++;
  return both / Math.min(wa.size, wb.size) >= 0.6;
}

// Rows: [{ r, p, t, u, b? }] for one item (all stores). Returns the offers
// for the best value product only, one per store, best price per piece
// first: [{ r, p, t, u, q, un }] where q is how many pieces, un what a piece is.
function compareOffers(rows) {
  const list = (rows || []).filter((x) => x && x.p > 0).map((x) => ({ ...x, ...(() => { const k = packOf(x.t); return { q: k.n, un: k.unit }; })() }));
  if (!list.length) return [];
  const per = (x) => x.p / (x.q || 1);
  list.sort((a, b) => per(a) - per(b));
  // The best value product that more than one store sells, when there is
  // one close in price; otherwise simply the best value.
  let anchor = list[0];
  const storesFor = (a) => new Set(list.filter((x) => x === a || sameProduct(a, x)).map((x) => x.r)).size;
  if (storesFor(anchor) < 2) {
    const shared = list.find((x) => storesFor(x) >= 2 && per(x) <= per(anchor) * 1.25);
    if (shared) anchor = shared;
  }
  const best = {};
  for (const x of list) {
    if (x !== anchor && !sameProduct(anchor, x)) continue;
    if (!best[x.r] || per(x) < per(best[x.r])) best[x.r] = x;
  }
  return Object.values(best).sort((a, b) => per(a) - per(b)).map(({ r, p, t, u, q, un, b, s, n }) => ({ r, p, t, u, q, un, ...(b ? { b } : {}), ...(s ? { s } : {}), ...(n ? { n } : {}) }));
}

// The different products found for one item, best value first, each with
// its stores (for "the cheapest earbuds are X; Y is also sold at ...").
// [{ t, offers: [{ r, p, t, u, q, un }] }], at most max.
function productChoices(rows, max = 3) {
  let left = (rows || []).filter((x) => x && x.p > 0);
  const out = [];
  while (left.length && out.length < max) {
    const offers = compareOffers(left);
    if (!offers.length) break;
    out.push({ t: offers[0].t, offers });
    const first = { ...offers[0] };
    left = left.filter((x) => x.t !== first.t && !offers.some((o) => o.t === x.t) && !sameProduct(first, x));
  }
  return out;
}

// "50 dollars for 36 boxes, about 1 dollar and 39 cents a box" when pack
// sizes differ between the stores; just the price when they are the same.
function priceWords(o, money, mixed) {
  if (!mixed || !(o.q > 1)) return mixed ? `${money(o.p)} for ${sayPieces(1, o.un || 'piece')}` : money(o.p);
  return `${money(o.p)} for ${sayPieces(o.q, o.un)}, about ${money(Math.round(o.p / o.q))} a ${(PIECES.find((x) => x[0] === o.un) || [0, 0, 'piece'])[2]}`;
}
function mixedSizes(offers) {
  return new Set((offers || []).map((o) => o.q || 1)).size > 1;
}

module.exports = { packOf, sameProduct, compareOffers, productChoices, priceWords, mixedSizes, sayPieces };
