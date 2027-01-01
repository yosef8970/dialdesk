'use strict';
// Looks up a 5-digit US ZIP code typed on the keypad. Offline (see zipdata.js):
// the ZIP never leaves Dialjet except as rounded coordinates sent to the
// National Weather Service.

const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'Washington D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  PR: 'Puerto Rico', VI: 'the Virgin Islands', GU: 'Guam', AS: 'American Samoa', MP: 'the Northern Mariana Islands',
};

let table = null;
function load() {
  if (table) return table;
  table = new Map();
  for (const line of require('./zipdata').split('\n')) {
    const [zip, lat, lon, city, st] = line.split('|');
    table.set(zip, { lat: Number(lat), lon: Number(lon), city, state: st });
  }
  return table;
}

function lookupZip(zip) {
  if (!/^\d{5}$/.test(String(zip || ''))) return null;
  const z = load().get(zip);
  if (!z) return null;
  return { zip, lat: z.lat, lon: z.lon, city: z.city, state: z.state, name: `${z.city}, ${STATES[z.state] || z.state}` };
}

// A town said out loud ("Lakewood", "Monsey New York", "Lakewood NJ"): its
// first ZIP code. If the town is in several states and none was said, the
// one in preferState (the caller's home state); if still more than one
// state, null (never a guess).
// Every town once: its first ZIP code in each state, and how many it has there.
let TOWNS = null;
function towns() {
  if (TOWNS) return TOWNS;
  TOWNS = new Map();
  for (const [zip, z] of load()) {
    const c = z.city.toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt').replace(/[.'-]/g, ' ').replace(/\s+/g, ' ');
    let e = TOWNS.get(c); if (!e) TOWNS.set(c, e = { hits: new Map(), count: new Map() });
    if (!e.hits.has(z.state)) e.hits.set(z.state, zip);
    e.count.set(z.state, (e.count.get(z.state) || 0) + 1);
  }
  return TOWNS;
}
const ABBR = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [v.toLowerCase(), k]));
function findTown(said, preferState = '') {
  let t = String(said || '').toLowerCase().replace(/[^a-z .'-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  let st = '';
  for (const [name, k] of Object.entries(ABBR)) {
    if (t.endsWith(' ' + name)) { st = k; t = t.slice(0, -name.length - 1).trim(); break; }
  }
  const ab = !st && t.match(/\s([a-z]{2})$/);
  if (ab && STATES[ab[1].toUpperCase()]) { st = ab[1].toUpperCase(); t = t.slice(0, -3).trim(); }
  t = t.replace(/^(?:the |city of |town of )/, '').replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt').replace(/[.'-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < 3) return null;
  const { hits, count } = towns().get(t) || { hits: new Map(), count: new Map() };
  // A big city far bigger than its namesakes (Brooklyn, New York) counts
  // as said; otherwise several states is not a guess Dialjet makes.
  const big = [...count].sort((a, b) => b[1] - a[1]);
  const clear = big.length && big[0][1] >= 20 && big[0][1] >= 5 * ((big[1] || [])[1] || 0) ? hits.get(big[0][0]) : '';
  const pick = st ? hits.get(st) : hits.get(preferState) || (hits.size === 1 ? [...hits.values()][0] : clear);
  // "Monroe, New Jersey" is Monroe Township in the mail list (Dec 30).
  if (!pick && st && !/ township$/.test(t)) { const tw = (towns().get(t + ' township') || { hits: new Map() }).hits.get(st); if (tw) return lookupZip(tw); }
  return pick ? lookupZip(pick) : null;
}

// The ZIP code nearest a point (the caller's home), for its town and state.
function nearestZip(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null; let bd = Infinity;
  for (const [zip, z] of load()) {
    const d = (z.lat - lat) ** 2 + (z.lon - lon) ** 2;
    if (d < bd) { bd = d; best = zip; }
  }
  return best ? lookupZip(best) : null;
}

// "11230" -> "1 1 2 3 0" so the voice reads digits, not a number.
function sayDigits(s) {
  return String(s).split('').join(' ');
}

module.exports = { STATES, lookupZip, sayDigits, findTown, nearestZip };
