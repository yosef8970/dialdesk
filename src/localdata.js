'use strict';
// The owner's public lists, ready for the phone (owner, D1-D3):
//   shuls   Orthodox shuls in Lakewood, Boro Park, Monsey, Williamsburg and
//           other US hubs. A shul's place is its ZIP code's middle (the
//           lists have no map points), so distances are "about".
//   stores  local store names: for understanding only. Phone numbers and
//           hours always come from the maps lookup, never from here (D3).
//   shop    item and brand words, so "add Kedem grape juice" is understood.
//           Never used to say a product is kosher (N1g).
//   names   Jewish first names and surnames, main forms (Yanky -> Yaakov).
// Each list is loaded only when first used.
const { lookupZip } = require('./zips');

let SH = null, ST = null, SP = null, NM = null;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9' ]/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ').trim();
const STOP = new Set(['congregation', 'cong', 'the', 'of', 'inc', 'shul', 'synagogue', 'and', 'bais', 'beis', 'beth', 'medrash', 'midrash', 'hamedrash', 'a', 'an', 'at', 'in']);
const sig = (s) => norm(s).split(' ').filter((w) => w && !STOP.has(w));
function hav(a1, o1, a2, o2) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

function shuls() {
  if (SH) return SH;
  const d = require('./shuls-data');
  SH = d.rows.map((r) => {
    const x = Object.fromEntries(d.cols.map((c, i) => [c, r[i]]));
    const z = /^\d{5}/.test(x.zip || '') ? lookupZip(String(x.zip).slice(0, 5)) : null;
    return { ...x, lat: z ? z.lat : null, lng: z ? z.lon : null, k: sig(x.name) };
  }).filter((x) => x.name);
  return SH;
}
// Shuls within km of a point, closest first (places are ZIP middles).
function shulsNear(lat, lng, km = 15, max = 60) {
  if (!(Number.isFinite(lat) && Number.isFinite(lng))) return [];
  return shuls().filter((x) => x.lat != null).map((x) => ({ x, d: hav(lat, lng, x.lat, x.lng) })).filter((y) => y.d <= km)
    .sort((a, b) => (b.x.o - a.x.o) || (a.d - b.d)).slice(0, max).map((y) => ({ ...y.x, km: Math.round(y.d * 10) / 10 }));
}
// Shuls whose name matches what was said, best first.
function shulsNamed(said, opts = {}) {
  const w = sig(said);
  if (!w.length) return [];
  const town = norm(opts.town || '');
  return shuls().map((x) => {
    const hit = w.filter((t) => x.k.includes(t)).length;
    return { x, s: hit / Math.max(w.length, x.k.length) + (town && norm(`${x.city} ${x.community} ${x.area}`).includes(town) ? 0.2 : 0) };
  }).filter((y) => y.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, opts.max || 9).map((y) => y.x);
}
// Davening times from the owner's shul lists for one shul (item 10e): the
// newest list only, with its date and where it came from. Said with
// "please confirm with the shul".
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function listTimes(name, lat, lng) {
  const w = sig(name);
  if (!w.length) return null;
  const hits = shuls().filter((x) => x.times && x.updated && w.filter((t) => x.k.includes(t)).length / Math.max(w.length, x.k.length) >= 0.6)
    .filter((x) => !(Number.isFinite(lat) && x.lat != null) || hav(lat, lng, x.lat, x.lng) <= 15);
  if (!hits.length) return null;
  const best = hits.sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];
  const m = String(best.updated).match(/^(\d{4})-(\d{2})-(\d{2})\s*(?:\(([^)]*)\))?/);
  const date = m ? `${MON[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
  const from = m && m[4] ? m[4].replace(/,?\s*older list:?\s*check/i, '').replace(/,\s*(?:Mincha )?weekdays?$/i, '').trim() : '';
  // GoDaven is not used without the owner's OK, so its notes are not read out.
  const times = String(best.times).replace(/\s*\([^)]*godaven[^)]*\)/gi, '');
  return { times, date, from: /godaven|web search|verified/i.test(from) ? '' : from, older: /check/i.test(best.updated) };
}
// Is there a list for this town? ("Lakewood", "Boro Park", "Monsey")
function hasTown(t) { const n = norm(t); return !!n && shuls().some((x) => norm(`${x.city} ${x.community}`).includes(n)); }

function stores() { if (!ST) ST = require('./community-data').stores; return ST; }
// A local store name in the words said ("call Gourmet Glatt"), or null.
// Names only: never a phone number (D3).
function storeIn(speech) {
  const t = ` ${norm(speech)} `;
  let best = null;
  for (const [n, type, area] of stores()) {
    if (n.split(' ').length < 2 && n.length < 6) continue;
    if (t.includes(` ${n} `) && (!best || n.length > best.name.length)) best = { name: n, type, area };
    // A chain said without its branch ("Gourmet Glatt" for "Gourmet Glatt North").
    const w = n.split(' ');
    for (let k = w.length - 1; k >= 2; k--) {
      const pre = w.slice(0, k).join(' ');
      if (pre.length >= 9 && t.includes(` ${pre} `) && (!best || pre.length > best.name.length)) { best = { name: pre, type, area, chain: true }; break; }
    }
  }
  return best;
}

function shop() {
  if (SP) return SP;
  const d = require('./shop-data');
  SP = { top: new Set([...d.top, ...(d.all || [])]), brands: new Set(d.brands), core: new Set(d.coreBrands), every: new Set(d.everyday), list: d };
  return SP;
}
// What is known about an item said ("Kedem grape juice"): the brand, and
// whether the item (without the brand) is a known item.
function shopItem(speech) {
  const t = norm(speech);
  if (!t) return null;
  const S = shop();
  const w = t.split(' ');
  let brand = '';
  for (let n = Math.min(3, w.length); n >= 1 && !brand; n--) {
    for (let i = 0; i + n <= w.length; i++) { const b = w.slice(i, i + n).join(' '); if (S.brands.has(b) && (n > 1 || b.length >= 4)) { brand = b; break; } }
  }
  const rest = brand ? t.replace(brand, ' ').replace(/\s+/g, ' ').trim() : t;
  const known = S.top.has(t) || S.every.has(t) || S.top.has(rest) || S.every.has(rest) || [...rest.split(' ')].some((x) => x.length > 3 && S.every.has(x));
  return brand || known ? { brand, item: rest || t, known, core: !!brand && S.core.has(brand) } : null;
}

function names() { if (!NM) NM = require('./names-data'); return NM; }
// A first name's main form ("yanky" -> "Yaakov"), or '' if not known.
function mainName(w) { const n = norm(w); const N = names(); return N.b[n] || N.g[n] || ''; }
function isName(w) {
  const n = norm(w); const N = names();
  if (N.b[n] || N.g[n]) return 'verified';
  if (!SURN) SURN = new Set(N.s);
  if (SURN.has(n)) return 'surname';
  if (!LIKELY) LIKELY = new Set([...N.lb, ...N.lg]);
  return LIKELY.has(n) ? 'likely' : '';
}
let SURN = null, LIKELY = null;
// What a new copy gets (for the fresh-install and upgrade checks, D2).
function counts() {
  const N = names(); const S = shop();
  return { shuls: shuls().length, shulTowns: [...new Set(shuls().map((x) => x.community).filter(Boolean))].length, stores: stores().length, shopItems: S.top.size + S.every.size, brands: S.brands.size, firstNames: Object.keys(N.b).length + Object.keys(N.g).length, surnames: N.s.length };
}
module.exports = { listTimes, shulsNear, shulsNamed, hasTown, storeIn, shopItem, mainName, isName, counts, norm };
