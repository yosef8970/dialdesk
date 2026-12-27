'use strict';
// The owner's emergency and chesed directory (T32, Dec 27): ONLY the rows
// he marked "checked" against the organization's own page. Public
// organization lines, never volunteers' home phones. Rows marked WRONG,
// "not confirmed" or "not checked yet" are left out on purpose (for
// example, the Passaic-Clifton Hatzolah number in the list is their
// office line, not the emergency line). Dialjet always says 911 first and
// connects only when the caller presses 1.
//
// kind: hatzalah, shomrim, chaverim, misaskim, cse. Each row covers the
// places named in "areas" and a circle around its center (miles).

const CHECKED = '2026-12-27';
const DIR = [
  { kind: 'hatzalah', name: 'Hatzolah of Boro Park', n: '7183871750', areas: /\b(boro ?park|borough park|bp|flatbush|midwood|kensington)\b/, lat: 40.634, lng: -73.994, r: 3, src: 'bphatzolah.org' },
  { kind: 'hatzalah', name: 'Chevra Hatzalah', n: '7182301000', areas: /\b(brooklyn|williamsburg|crown heights|queens|kew gardens|far rockaway|five towns|manhattan|bronx|staten island|riverdale|new york city|nyc)\b/, lat: 40.68, lng: -73.95, r: 14, src: 'hatzalah.org' },
  { kind: 'hatzalah', name: 'Hatzolah of Central Jersey', n: '7323703600', areas: /\b(lakewood|jackson|toms river|howell|brick|ocean county)\b/, lat: 40.08, lng: -74.21, r: 12, src: 'Hatzolah Vaad notice' },
  { kind: 'hatzalah', name: 'Hatzoloh of Rockland County', n: '8454251600', areas: /\b(monsey|spring valley|rockland|new square|pomona|airmont|suffern|nanuet|wesley hills|new city)\b/, lat: 41.11, lng: -74.07, r: 10, src: 'rocklandhatzoloh.org' },
  { kind: 'hatzalah', name: 'Bergen Hatzalah', n: '2013672222', areas: /\b(teaneck|bergen|bergenfield|englewood|fair lawn|new milford)\b/, lat: 40.89, lng: -74.01, r: 7, src: 'bergenhatzalah.org' },
  { kind: 'hatzalah', name: 'Hatzoloh Toronto', n: '4162561000', areas: /\b(toronto|thornhill|bathurst)\b/, lat: 43.73, lng: -79.43, r: 12, src: 'hatzolohtoronto.org', ca: 1 },
  { kind: 'shomrim', name: 'Boro Park Shomrim', n: '7188716666', areas: /\b(boro ?park|borough park|bp)\b/, lat: 40.634, lng: -73.994, r: 1.5, src: 'NY Assembly district list' },
  { kind: 'shomrim', name: 'Flatbush Shomrim', n: '7183389797', areas: /\b(flatbush|midwood)\b/, lat: 40.62, lng: -73.96, r: 1.5, src: 'NY Assembly district list' },
  { kind: 'chaverim', name: 'Chaveirim of Brooklyn', n: '7184318181', areas: /\b(brooklyn|boro ?park|borough park|flatbush|midwood|williamsburg|crown heights)\b/, lat: 40.65, lng: -73.97, r: 6, src: 'NY Assembly district list', noShabbos: 1 },
  { kind: 'chaverim', name: 'Chaverim of Passaic', n: '9734474811', areas: /\b(passaic|clifton)\b/, lat: 40.86, lng: -74.13, r: 4, src: 'Daily Voice', noShabbos: 1 },
  { kind: 'misaskim', name: 'Misaskim', n: '7188544548', national: 1, src: 'misaskim.org' },
  { kind: 'cse', name: 'Chesed Shel Emes', n: '8552732121', national: 1, src: 'chesedshelemes.com' },
];

const miles = (a1, o1, a2, o2) => {
  const R = 3959, t = Math.PI / 180;
  const x = Math.sin(((a2 - a1) * t) / 2) ** 2 + Math.cos(a1 * t) * Math.cos(a2 * t) * Math.sin(((o2 - o1) * t) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// The checked line for a kind: a place the caller named first ("I need
// Shomrim in Boro Park"), then the caller's home. Never a guess: no match
// means no number.
function pick(kind, { said = '', lat, lng } = {}) {
  const rows = DIR.filter((d) => d.kind === kind);
  const nat = rows.find((d) => d.national);
  if (nat) return nat;
  const t = String(said || '').toLowerCase();
  const byName = rows.find((d) => d.areas.test(t));
  if (byName) return byName;
  // A place was named that no checked row covers: no number from home either.
  if (/\b(?:in|near|around|by|for) [a-z]/.test(t.replace(/\b(?:in|near|around) (?:an? )?(?:emergency|hurry|rush)\b/g, ''))) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const near = rows.filter((d) => Number.isFinite(d.lat) && miles(lat, lng, d.lat, d.lng) <= d.r)
    .sort((a, b) => miles(lat, lng, a.lat, a.lng) - miles(lat, lng, b.lat, b.lng));
  return near[0] || null;
}

// "7 1 8, 3 8 7, 1 7 5 0": a number read digit by digit.
const sayNumber = (n) => `${n.slice(0, 3).split('').join(' ')}, ${n.slice(3, 6).split('').join(' ')}, ${n.slice(6).split('').join(' ')}`;

module.exports = { DIR, CHECKED, pick, sayNumber };
