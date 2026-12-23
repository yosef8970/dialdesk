'use strict';
// More shuls than Google Maps alone knows, from real sources only:
//  1. OpenStreetMap: every place of worship tagged Jewish near a point,
//     through the free public Overpass service. Thousands of shuls around
//     the world, kept up by volunteers. Cached a week, so it is asked
//     rarely (Overpass asks for light use).
//  2. Learned shuls: each shul a caller finds by name is remembered for its
//     area, so the next search there knows it, even if Google and
//     OpenStreetMap list it badly.
//  3. Nicknames: what a shul is called, not what it is listed as
//     ("Scheiner's" is Ohr Chayim in Monsey). Each one comes from a public
//     source, written next to it. Nothing here is made up.
// It also matches a name typed on the keypad, one press per letter.

const { soundsLike } = require('./heard');

// ---------- nicknames ----------
// said: how people say it. search: what to look for on Google Maps.
// near: the town, to look there. addr: the address from the source, used
// only to pick the right Google result (and said if Google has none).
const NICKNAMES = [
  { said: /\b(sch?ein[eo]rs?|sch?ine?rs?|shiners?|shy?ners?|shainers?|scheiner'?s)\b( shul)?/i, name: "Ohr Chayim, known as Scheiner's", aka: "Scheiner's", search: 'Ohr Chayim Forshay Road', near: 'Monsey, NY', addr: '18 Forshay Rd, Monsey, NY', match: /forshay/i,
    src: 'The Monsey View and the Jewish Experience network describe Ohr Chayim, called Scheiner\'s, at 18 Forshay Road' },
  { said: /\b(ohr|or|oar) (chayim|chaim|hachaim|ha chaim|hachayim|chayem|haim)\b.*\bmonsey\b|\bmonsey\b.*\b(ohr|or) (chayim|chaim|hachaim)\b/i, name: "Ohr Chayim, known as Scheiner's", aka: "Scheiner's", search: 'Ohr Chayim Forshay Road', near: 'Monsey, NY', addr: '18 Forshay Rd, Monsey, NY', match: /forshay/i,
    src: 'The Monsey View and the Jewish Experience network describe Ohr Chayim, called Scheiner\'s, at 18 Forshay Road' },
  { said: /\b(lutzk|lutsk|lutz|lutsker|lutzker|lootsk|lucks|lux) ?(shul|bais medrash|beis medrash)?\b/i, onlyNear: 'Lakewood', name: 'Congregation Lutzk', search: 'Lutzk New Egypt Road Lakewood', near: 'Lakewood, NJ', addr: '520 New Egypt Rd, Lakewood, NJ', match: /new egypt/i,
    src: 'Lakewood Township Planning Board approvals list Congregation Lutzk at 520 New Egypt Road' },
];
// A nickname said, or null. A nickname that is also a city (Lutsk is in
// Ukraine) counts only when the caller is near the shul's town, or named it.
function nickname(said, nearLabel = '') {
  const t = String(said || '');
  for (const n of NICKNAMES) {
    if (!n.said.test(t)) continue;
    if (n.onlyNear && !new RegExp(n.onlyNear, 'i').test(`${t} ${nearLabel}`)) continue;
    return n;
  }
  return null;
}
const HINT_WORDS = "Scheiner's, Lutzk, Ohr Chayim, Bobov, Satmar, Belz, Vizhnitz, Skver, Ger, Munkatch, Spinka, Karlin, Sanz, Klausenburg, Pupa, Tosh, Nikolsburg, Sefard, Ashkenaz, Bais Medrash, Beis Medrash, shtiebel, Khal, Kehilas, Agudas Yisroel, Zichron, Ohel, Tiferes, Ahavas, Anshei, Bnei, Sheves Achim";

// ---------- OpenStreetMap ----------
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const NOT_JEWISH_SHUL = /reform|reconstruction|humanistic|messianic|cemetery|museum|school(?! of)|church/i;
// [{ name, address, phone, website, lat, lng, src }]
// A second public Overpass server, asked when the main one is slow or says
// no (it turns busy callers away).
const OVERPASS_2 = 'https://overpass.kumi.systems/api/interpreter';
// Shuls from OpenStreetMap. The list carries .why when nothing came back
// (for the log: 'http 429', 'timeout', 'error').
async function osmShuls(lat, lng, radiusM = 15000, { fetchImpl = fetch, timeoutMs = 6000, hedgeMs = 1800 } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const r = Math.max(500, Math.min(30000, Math.round(radiusM)));
  const q = `[out:json][timeout:8];nwr["amenity"="place_of_worship"]["religion"="jewish"](around:${r},${lat.toFixed(5)},${lng.toFixed(5)});out center tags 500;`;
  const why = [];
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const one = (url) => osmAsk(url, q, fetchImpl, ac.signal).catch((e) => { why.push(e.message === 'This operation was aborted' || e.name === 'AbortError' ? 'timeout' : String(e.message || 'error').slice(0, 30)); return null; });
  try {
    // The main server first; the second one too if the first has not
    // answered in hedgeMs, or failed. The first good answer wins.
    const got = await new Promise((resolve) => {
      let left = 2;
      let second = false;
      const done = (x) => { if (x) { resolve(x); return; } if (--left === 0) resolve(null); else if (!second) ask2(); };
      const ask2 = () => { if (second) return; second = true; one(OVERPASS_2).then(done); };
      one(OVERPASS).then(done);
      setTimeout(ask2, hedgeMs);
    });
    if (!got) { const out = []; out.why = why.join(', ') || 'none'; return out; }
    return got;
  } finally { clearTimeout(timer); ac.abort(); }
}
async function osmAsk(url, q, fetchImpl, signal) {
  {
    const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Dialjet minyan finder' }, body: 'data=' + encodeURIComponent(q), signal });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const j = await res.json();
    return (j.elements || []).map((e) => {
      const t = e.tags || {};
      const name = String(t.name || t['name:en'] || t.alt_name || '').trim().slice(0, 70);
      const la = Number.isFinite(e.lat) ? e.lat : e.center && e.center.lat;
      const lo = Number.isFinite(e.lon) ? e.lon : e.center && e.center.lon;
      const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
      const address = [street, t['addr:city']].filter(Boolean).join(', ');
      const phone = String(t.phone || t['contact:phone'] || '').replace(/[^\d+]/g, '');
      const website = String(t.website || t['contact:website'] || '');
      // Where the phone number came from: the OpenStreetMap element's page.
      const phoneSrc = phone && e.type && e.id ? `https://www.openstreetmap.org/${e.type}/${e.id}` : '';
      return { name, address, phone: phoneSrc ? phone : '', phoneSrc, website: /^https?:\/\//i.test(website) ? website.slice(0, 200) : '', lat: la, lng: lo, kind: 'Synagogue', src: 'OpenStreetMap' };
    }).filter((x) => x.name && Number.isFinite(x.lat) && !NOT_JEWISH_SHUL.test(`${x.name} ${(x.denomination || '')}`));
  }
}

// ---------- learned shuls ----------
// One list for each area of about 10 by 10 miles. Kept small (a shared
// store holds about 16 KB a key): name, short address, place and phone.
const cellOf = (lat, lng) => `${(Math.floor(lat * 7) / 7).toFixed(2)},${(Math.floor(lng * 7) / 7).toFixed(2)}`;
const LKEY = (lat, lng) => `mndb:${cellOf(lat, lng)}`;
const MAX_LEARNED = 90;
async function learned(store, lat, lng) {
  if (!store || !Number.isFinite(lat)) return [];
  const keys = new Set();
  for (const dy of [-0.1, 0, 0.1]) for (const dx of [-0.13, 0, 0.13]) keys.add(LKEY(lat + dy, lng + dx));
  const lists = await Promise.all([...keys].map((k) => store.get(k).catch(() => null)));
  return lists.flatMap((l) => (l && Array.isArray(l.s) ? l.s : [])).map((x) => ({ name: x.n, address: x.a || '', phone: x.p && (x.ps || x.i) ? x.p : '', phoneSrc: x.p ? String(x.ps || (x.i ? 'Google Maps listing ' + x.i : '')) : '', id: x.i || '', lat: x.la, lng: x.lo, kind: 'Synagogue', src: 'Dialjet callers' }));
}
async function learn(store, shul) {
  if (!store || !shul || !shul.name || !Number.isFinite(shul.lat) || !Number.isFinite(shul.lng)) return;
  const k = LKEY(shul.lat, shul.lng);
  const cur = (await store.get(k).catch(() => null)) || { s: [] };
  const list = Array.isArray(cur.s) ? cur.s : [];
  // The same shul is replaced: the same Google place id, or the same name at
  // the same spot. Two shuls with the same name elsewhere both stay (Part F3).
  const nm = String(shul.name).toLowerCase().replace(/[^a-z0-9]/g, '');
  const pid = String(shul.id || '');
  const same = (x) => (pid && x.i ? x.i === pid
    : String(x.n).toLowerCase().replace(/[^a-z0-9]/g, '') === nm && Math.abs(x.la - shul.lat) < 0.002 && Math.abs(x.lo - shul.lng) < 0.0025);
  const rest = list.filter((x) => !same(x));
  const short = String(shul.short || shul.address || '').replace(/,?\s*(USA|United States)$/i, '').slice(0, 60);
  rest.push({ n: String(shul.name).slice(0, 60), a: short, p: String(shul.phone || '').replace(/\D/g, '').slice(0, 11), ...(shul.phone && !shul.id && shul.phoneSrc ? { ps: String(shul.phoneSrc).slice(0, 160) } : {}), i: String(shul.id || '').slice(0, 300), la: Math.round(shul.lat * 1e5) / 1e5, lo: Math.round(shul.lng * 1e5) / 1e5 });
  await store.set(k, { s: rest.slice(-MAX_LEARNED) }, 400 * 24 * 3600).catch(() => {});
}

// ---------- a name typed on the keypad ----------
// One press per letter, on the key with that letter: 5 8 8 9 5 is "lutzk".
const KEYPAD = { a: 2, b: 2, c: 2, d: 3, e: 3, f: 3, g: 4, h: 4, i: 4, j: 5, k: 5, l: 5, m: 6, n: 6, o: 6, p: 7, q: 7, r: 7, s: 7, t: 8, u: 8, v: 8, w: 9, x: 9, y: 9, z: 9 };
const toKeys = (w) => String(w).toLowerCase().replace(/[^a-z]/g, '').split('').map((c) => KEYPAD[c]).join('');
// Does the typed number spell the start of a word in the name (3 letters
// at least)? Several words typed with 0 between them must each match.
function typedMatches(digits, name) {
  const parts = String(digits || '').replace(/[^0-9]/g, '').split('0').filter((p) => p.length >= 2);
  if (!parts.length || !parts.some((p) => p.length >= 3)) return false;
  const ws = String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean).map(toKeys);
  return parts.every((p) => ws.some((w) => w.startsWith(p)));
}
// Old-style text typing, one letter per group, the same key pressed again
// for the next letter on it, and 1 between letters: 2 2 1 2 is "ba".
function multiTap(digits) {
  const L = { 2: 'abc', 3: 'def', 4: 'ghi', 5: 'jkl', 6: 'mno', 7: 'pqrs', 8: 'tuv', 9: 'wxyz' };
  return String(digits || '').split('0').map((word) => word.split('1').map((g) => (/^(\d)\1*$/.test(g) && L[g[0]] ? L[g[0]][(g.length - 1) % L[g[0]].length] : '')).join('')).filter(Boolean).join(' ');
}

// A spoken name close to a shul's name (any one word sounds alike, for a
// one-word name; most words, for longer ones).
function closeName(said, name) {
  const s = String(said || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !/^(the|shul|synagogue|congregation|bais|beis|beth|medrash|khal|of)$/.test(w));
  const n = String(name || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
  if (!s.length) return false;
  const hits = s.filter((w) => n.some((x) => x.startsWith(w.slice(0, 5)) || soundsLike(w, x) || (x.length > w.length && soundsLike(w, x.slice(0, w.length))))).length;
  return hits >= Math.max(1, Math.ceil(s.length * 0.66));
}

module.exports = { NICKNAMES, nickname, HINT_WORDS, osmShuls, learned, learn, typedMatches, multiTap, toKeys, closeName, cellOf };
