'use strict';
// The owner's private gemach and hotline list (owner, D4). It lives only
// in the owner's own storage (Twilio Sync), loaded or typed on his private
// website; never in the code, a commit, a log or the public site. Most
// numbers are volunteers' home phones, so:
//   - a gemach is found only by the item or the gemach's name, never by a
//     person's name;
//   - Dialjet reads one number at a time (it never dials a person), the
//     closest to the caller first, and offers the next one on "no answer".
// Stored as small parts ("gemachs" index + "gemachs-0", "gemachs-1", ...)
// because each stored item holds at most 16 KB.
const KEY = 'gemachs';
const PART_CHARS = 12000;

// One CSV line or text block to rows. Columns: Name, Category, What it is,
// Phone(s), Area (Source is ignored).
function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  const t = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function parse(text) {
  const rows = csvRows(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (re, d) => { const i = head.findIndex((h) => re.test(h)); return i >= 0 ? i : d; };
  const hasHead = head.some((h) => /^name$|phone/.test(h));
  const ix = { n: col(/^name/, 0), c: col(/categ/, 1), w: col(/what|desc/, 2), p: col(/phone/, 3), a: col(/area|town|place/, 4) };
  return (hasHead ? rows.slice(1) : rows).map((r) => ({ n: clip(r[ix.n], 80), c: clip(r[ix.c], 40), w: clip(r[ix.w], 160), p: clip(r[ix.p], 160), a: clip(r[ix.a], 60) })).filter((x) => x.n && x.p);
}

// "(732) 555-0100 x12; (718) 555-0101 PIN 1234#" -> numbers with what to
// press after it answers (D5b).
function phones(p, area = '') {
  const out = [];
  const KEYPAD = { a: 2, b: 2, c: 2, d: 3, e: 3, f: 3, g: 4, h: 4, i: 4, j: 5, k: 5, l: 5, m: 6, n: 6, o: 6, p: 7, q: 7, r: 7, s: 7, t: 8, u: 8, v: 8, w: 9, x: 9, y: 9, z: 9 };
  // "845-HALACHA", "800-98KIRUV": letters on the keypad become digits (D5c).
  const letters = (x) => x.replace(/(\d{3}\)?[\s.-]?)([0-9A-Z][0-9A-Z-]{5,9})\b/g, (m0, a, b) => /[A-Z]/.test(b) ? a + b.replace(/-/g, '').split('').map((c) => KEYPAD[c.toLowerCase()] || c).join('').slice(0, 7) : m0);
  for (const part0 of String(p || '').split(/;|\bor\b|\//)) {
    const part = letters(part0);
    let m = part.match(/(\d{3})\D{0,3}(\d{3})\D?(\d{4})/);
    let alt = '';
    // A 7-digit number in Lakewood: 732 first, then 848 (D5a).
    if (!m) {
      const s7 = part.match(/(?:^|[^\d])(\d{3})[\s.-]?(\d{4})(?!\d)/);
      if (!s7 || !/lakewood|jackson|toms river|howell|brick|ocean county/i.test(`${area} ${part}`)) continue;
      m = [s7[0], '732', s7[1], s7[2]];
      alt = '848' + s7[1] + s7[2];
    }
    const rest = part.slice(part.indexOf(m[0]) + m[0].length);
    const x = rest.match(/(?:x|ext\.?|extension|#|press|pin|code|access|passcode)\s*([\d#*]+)/i);
    out.push({ n: m[1] + m[2] + m[3], ...(alt ? { alt } : {}), then: x ? x[1] : '', how: x ? x[0].replace(/[\d#*\s]+$/, '').trim().toLowerCase() : '' });
  }
  return out;
}

async function load(store) {
  const idx = await store.get(KEY).catch(() => null);
  if (!idx || !idx.parts) return { items: [], note: idx && idx.note };
  const items = [];
  for (let i = 0; i < idx.parts; i++) {
    const v = await store.get(`${KEY}-${i}`).catch(() => null);
    if (Array.isArray(v)) for (const [n, c, w, p, a] of v) items.push({ n, c, w, p, a });
  }
  return { items, note: idx.note || '', t: idx.t };
}

async function save(store, items, { note, now = Date.now() } = {}) {
  const old = await store.get(KEY).catch(() => null);
  const parts = []; let cur = [], size = 2;
  for (const x of items) {
    const row = [x.n, x.c || '', x.w || '', x.p, x.a || ''];
    const len = JSON.stringify(row).length + 1;
    if (size + len > PART_CHARS && cur.length) { parts.push(cur); cur = []; size = 2; }
    cur.push(row); size += len;
  }
  if (cur.length) parts.push(cur);
  for (let i = 0; i < parts.length; i++) await store.set(`${KEY}-${i}`, parts[i]);
  for (let i = parts.length; old && i < (old.parts || 0); i++) await store.del(`${KEY}-${i}`).catch(() => {});
  await store.set(KEY, { parts: parts.length, n: items.length, t: now, note: note != null ? note : (old && old.note) || '' });
  return items.length;
}

// What the caller asked for, as words to look for.
const STOP = new Set('a an the any is there do you know of for in near by around my me i need want to find get borrow lend lending where who has have gemach gemachs gmach gemah gamach please number phone of some can could would like looking info information about a with and or that this'.split(' '));
const SAME = { 'packnplay': 'pack n play', 'pack and play': 'pack n play', 'playpen': 'pack n play', 'play pen': 'pack n play', 'crib': 'crib', 'cribs': 'crib', 'chairs': 'chair', 'tables': 'table', 'gowns': 'gown', 'dresses': 'dress', 'wheelchairs': 'wheelchair', 'strollers': 'stroller', 'pillows': 'pillow', 'tablecloths': 'tablecloth', 'urns': 'urn', 'books': 'book', 'toys': 'toy', 'carseat': 'car seat', 'carseats': 'car seat', 'car seats': 'car seat' };
function terms(q) {
  let t = ' ' + String(q || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  for (const [k, v] of Object.entries(SAME)) t = t.replace(new RegExp(' ' + k + ' ', 'g'), ' ' + v + ' ');
  return t.trim().split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.replace(/'s$/, '').replace(/(?<=[a-z]{3})s$/, ''));
}

const AREAS = ['lakewood', 'monsey', 'flatbush', 'boro park', 'borough park', 'five towns', 'crown heights', 'williamsburg', 'brooklyn', 'mill basin', 'park slope', 'far rockaway', 'toms river', 'jackson', 'spring valley'];
function areaOf(q) { const t = String(q || '').toLowerCase(); return AREAS.find((a) => t.includes(a)) || ''; }

// The best matches, nearest the caller first. Only the gemach's name, its
// category and what it lends are searched.
function find(items, query, { home = '' } = {}) {
  const want = areaOf(query) || areaOf(home);
  const ts = terms(String(query).replace(new RegExp('\\b(in|near|by) (' + AREAS.join('|') + ')\\b', 'g'), ' '));
  if (!ts.length) return [];
  // Never by a person's name (D4): a search made only of names finds nothing.
  const L = require('./localdata');
  const ITEMY = /^(pack n play|crib|chair|table|bris|pillow|wheel|walker|dress|gown|tux|suit|baby|car|seat|stroller|book|sefer|tichel|sheitel|food|medical|hospital|kallah|wedding|simcha|clothing|toy|tent|fan|heater|urn)/;
  if (ts.every((w) => !ITEMY.test(w) && /^(verified|surname)$/.test(L.isName(w)))) return [];
  const hits = [];
  for (const x of items) {
    const hay = ' ' + `${x.n} ${x.c} ${x.w}`.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    let score = 0;
    for (const w of ts) if (hay.includes(' ' + w) ) score += w.length > 3 ? 2 : 1;
    if (!score || score < Math.min(2, ts.length)) continue;
    const near = want && String(x.a).toLowerCase().includes(want === 'borough park' ? 'boro park' : want) ? 1 : 0;
    hits.push({ x, score, near });
  }
  const best = Math.max(0, ...hits.map((h) => h.score));
  const rank = (h) => h.score * 10 + (h.near && h.score >= best - 1 ? 30 : 0);
  return hits.sort((a, b) => rank(b) - rank(a)).map((h) => h.x);
}

function hotline(items) { return items.find((x) => /gemach hotline|chesed shebachesed/i.test(`${x.n} ${x.w}`)) || null; }

// "732 555 0100" read slowly.
function sayNumber(n) { const d = String(n).replace(/\D/g, ''); return `${d.slice(0, 3).split('').join(' ')}, ${d.slice(3, 6).split('').join(' ')}, ${d.slice(6).split('').join(' ')}`; }

module.exports = { parse, phones, load, save, find, hotline, terms, sayNumber, areaOf, KEY };
