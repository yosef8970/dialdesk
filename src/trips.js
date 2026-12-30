'use strict';
// Family trips: the kinds, the places and the search, for the Trips app in My
// phone (src/shop/phonetrips.js), the assistant (src/knowledge.js) and the
// phone line. The list is src/trips-data.js, built by scripts/build-data.js
// from the community papers' trip guides and from beentheredonethattrips.com.
// Nothing here goes out to the internet and nothing costs money.
const decency = require('./decency');

// [code, name, icon, color, words that put a trip there]. The first match in
// the site's own category or in the name wins, then the guide's description.
const KINDS = [
  ['zoo', 'Zoos and animals', 'pets', '#8a5a12', /\bzoos?\b|aquarium|animal|wildlife|safari|petting|bird|raptor|reptile|alpaca|butterfl|sanctuary|serpentarium|wolf|elk\b/i],
  ['farm', 'Farms and picking', 'agriculture', '#3c6e2f', /\bfarms?\b|orchard|picking|pumpkin|corn maze|apple|creamery|dairy|hay ?ride|maple|ranch|lavender/i],
  ['boat', 'Boats and water rides', 'directions_boat', '#1f62b5', /\bboats?\b|ferry|cruise|sail|schooner|kayak|canoe|rafting|tubing|paddle|duck tour|steamboat|marina|lighthouse|ship\b|submarine|fishing/i],
  ['train', 'Trains, planes and cars', 'train', '#a34a16', /\btrains?\b|railroad|railway|trolley|locomotive|tram\b|cog\b|air(plane|craft)?\b|aviation|flight|automobile|\bcars?\b|motor|truck|fire (museum|house|engine)|choo|gondola|cable car|funicular|helicopter/i],
  ['cave', 'Caves and gems', 'landscape', '#4a4f57', /\bcaves?\b|cavern|mine\b|mining|gem\b|fossil|rock(s|hound)?\b.*mus|mineral|ice castles/i],
  ['fun', 'Amusements and arcades', 'attractions', '#a0427c', /amusement|theme park|\brides?\b|carnival|arcade|carousel|ferris|funplex|fun (center|park|station)|go-?karts?|kart\b|laser|bumper|legoland|sesame|adventure park|dave|chuck|playland|fun ?land|coaster|six flags|hersheypark|nickelodeon|i-?play|kids? (city|empire|club)/i],
  ['jump', 'Jump, climb and sports', 'sports', '#7a52b8', /trampoline|bounce|jump|climb|ropes|zip ?line|bowl|lanes\b|mini(ature)?[- ]?golf|putt|golf|skat|\brink\b|ice\b|ski\b|snow|sled|tubing|bikes?\b|biking|horse|stables?|riding|archery|escape|batting|sports|gym|ninja|urban air|axe/i],
  ['museum', 'Museums and science', 'museum', '#34476b', /museum|science|planetarium|observatory|exhibit|gallery|discovery|children.?s (center|museum)|liberty science|space center|wax\b|library|tenement/i],
  ['craft', 'Crafts and workshops', 'palette', '#8c3b6b', /craft|pottery|ceramic|paint|candle|glass|crayola|workshop|bake|chocolate|candy|factory|doll|build-?a|slime|art\b/i],
  ['garden', 'Gardens', 'local_florist', '#1f6b4f', /garden|arboretum|botanical|conservatory|sculpture|topiary|flower/i],
  ['hike', 'Hikes, falls and views', 'hiking', '#2f6b3a', /hik|trail|falls\b|waterfall|mountain|summit|overlook|gorge|glen\b|canyon|cliff|nature|preserve|reserv|forest|woods|national park|rock\b|bridge|walkway|peak|hill\b|lookout|dunes/i],
  ['play', 'Playgrounds', 'child_care', '#24729b', /playground|spray ?ground|splash pad|play ?(space|area|center)/i],
  ['park', 'Parks and picnics', 'park', '#3f7a2c', /\bparks?\b|picnic|lake|river|pond|boardwalk|pier\b|promenade|waterfront|green\b|harbor|bay\b|island/i],
  ['old', 'History and old places', 'castle', '#6b4a2b', /histor|castle|mansion|fort\b|battle|palace|village|monument|memorial|capitol|white house|statue|tower|house\b|estate|cemetery|kever|kevarim|shul\b|synagogue|ghetto|old city|kotel|tomb|ruins|colonial|farmstead/i],
  ['city', 'City sights and tours', 'location_city', '#5b5e66', null],
];
const KIND = Object.fromEntries(KINDS.map((k, i) => [k[0], i]));
const CAT = { Zoos: 'zoo', Aquariums: 'zoo', Farms: 'farm', Crafts: 'craft', Gardens: 'garden', Museums: 'museum', Amusements: 'fun', Playgrounds: 'play', Hikes: 'hike', Historic: 'old', Sports: 'jump', 'Winter Trips': 'jump', 'Scenic Parks': 'park', Parks: 'park', 'Malls and Outlets': 'city' };
function kindOf(name, cats = '', details = '') {
  const cs = String(cats).split(';').filter((c) => CAT[c]);
  const by = (t) => (/golf|bowl|\blanes\b|tubing|skiing|trampoline/i.test(t) ? KINDS[KIND.jump] : /\bfun\b/i.test(t) && !/farm/i.test(t) ? KINDS[KIND.fun] : KINDS.find((k) => k[4] && k[4].test(t)));
  // A clear word in the name beats a wide category ("Sports" for a boat ride).
  const n = by(name);
  if (n && (!cs.length || !['park', 'old', 'hike', 'garden'].includes(n[0]))) return n[0];
  if (cs.length) return CAT[cs.sort((a, b) => Object.keys(CAT).indexOf(a) - Object.keys(CAT).indexOf(b))[0]];
  return (n || by(details) || KINDS[KINDS.length - 1])[0];
}

// Where: [code, name]. By state, New York and New Jersey also by map point.
const AREAS = [
  ['near', 'Closest to home'], ['rock', 'Monsey and Rockland'], ['hud', 'Hudson Valley and Catskills'], ['nyc', 'New York City and Long Island'], ['upny', 'Upstate New York and Niagara'],
  ['nnj', 'North Jersey'], ['snj', 'Lakewood, the Shore and South Jersey'], ['pa', 'Pennsylvania'], ['ct', 'Connecticut and Rhode Island'], ['ne', 'Massachusetts, Vermont, New Hampshire, Maine'],
  ['md', 'Maryland, Delaware, Washington, Virginia'], ['so', 'Florida and the South'], ['we', 'Colorado, California and the West'], ['mw', 'Chicago, Ohio and the Midwest'], ['ca', 'Canada'], ['il', 'Eretz Yisroel'], ['eu', 'Europe'],
];
function areaOf(st, country, lat, lng) {
  if (country && country !== 'USA') return country === 'Israel' ? 'il' : country === 'Canada' ? 'ca' : 'eu';
  if (st === 'NY') { if (!Number.isFinite(lat)) return 'upny'; if (lat < 40.93 || (lng > -73.7 && lat < 41.17)) return 'nyc'; if (lat < 41.32 && lng < -73.88 && lng > -74.27) return 'rock'; return lat < 42.3 && lng > -75.4 ? 'hud' : 'upny'; }
  if (st === 'NJ') return Number.isFinite(lat) && lat < 40.52 ? 'snj' : 'nnj';
  return { PA: 'pa', CT: 'ct', RI: 'ct', MA: 'ne', VT: 'ne', NH: 'ne', ME: 'ne', MD: 'md', DE: 'md', DC: 'md', VA: 'md', WV: 'md', FL: 'so', GA: 'so', NC: 'so', SC: 'so', TN: 'so', KY: 'so', LA: 'so', AL: 'so', TX: 'so', CO: 'we', CA: 'we', AZ: 'we', UT: 'we', WA: 'we', WY: 'we', NV: 'we', OR: 'we', IL: 'mw', OH: 'mw', MI: 'mw', IN: 'mw', WI: 'mw', MO: 'mw' }[st] || 'so';
}
// Good to know: what a family wants to hear before it goes.
const TAGS = { picnic: 'Picnic tables', playground: 'Playground', stroller: 'Good with a stroller', wheelchair: 'Wheelchair access', restrooms: 'Restrooms', shade: 'Shade', boat: 'Boats', train: 'Trains', view: 'Nice views', falls: 'Waterfall', animals: 'Animals', hands: 'Hands-on for children', ice: 'Ice skating', bikes: 'Bicycles', kosher: 'Mentions kosher food: check it yourself', minyan: 'Mentions a minyan nearby', reserve: 'You may need to reserve', mall: 'In a mall' };

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function km(a, b, c, d) {
  if (![a, b, c, d].every(Number.isFinite)) return Infinity;
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
// About how long the drive is, from the straight distance: roads are about a
// quarter longer, slow near home and faster on the highway. Said as "about".
const minutes = (k) => (Number.isFinite(k) ? Math.max(5, Math.round((8 + (k * 1.25) / (k < 25 ? 0.75 : k < 80 ? 1.05 : 1.35)) / 5) * 5) : null);
const drive = (k) => { const m = minutes(k); return m == null ? '' : m < 60 ? `about ${m} minutes` : `about ${Math.floor(m / 60)} hour${m >= 120 ? 's' : ''}${m % 60 >= 10 ? ` ${Math.round((m % 60) / 10) * 10 === 60 ? 50 : Math.round((m % 60) / 10) * 10} minutes` : ''}`; };

let L = null;
const all = () => { if (!L) { try { L = require('./trips-data').map((t, i) => ({ ...t, i })).filter((t) => t.name && !decency.badName(t.name) && !decency.badText(t.details || '')); } catch { L = []; } } return L; };
// Stays the same when the list is built again, so a saved trip is found.
const idOf = (t) => `${norm(t.name)}|${t.st || ''}`.slice(0, 80);
const byId = (id) => all().find((t) => idOf(t) === id) || null;

// find({ q, kind, area, lat, lng, max, cost, place, rain, tag, sort }) -> [{ ...trip, km, mins }]
function find(o = {}) {
  const ws = norm(o.q).split(' ').filter((w) => w && !/^(the|a|an|in|of|and|for|to|near|trip|trips|place|places|go|with|kids|children|family)$/.test(w)).map((w) => (w.length > 4 ? w.replace(/(ies|es|s)$/, '') : w));
  const out = [];
  for (const t of all()) {
    if (o.kind && t.kind !== o.kind) continue;
    if (o.area && o.area !== 'near' && t.area !== o.area) continue;
    if (o.cost === 'free' && t.cost !== 'free') continue;
    if (o.place === 'indoor' && !/indoor|both/.test(t.type)) continue;
    if (o.place === 'outdoor' && !/outdoor|both/.test(t.type)) continue;
    if (o.tag && !(t.tags || []).includes(o.tag)) continue;
    let sc = 0;
    if (ws.length) {
      const n = ' ' + norm(t.name), h = ' ' + norm(`${t.address} ${t.town} ${(KINDS[KIND[t.kind]] || [])[1]} ${(AREAS.find((a) => a[0] === t.area) || [])[1]} ${t.details} ${(t.tags || []).join(' ')}`);
      let ok = true;
      for (const w of ws) { if (n.includes(' ' + w)) sc += 3; else if (h.includes(' ' + w)) sc += 1; else { ok = false; break; } }
      if (!ok) continue;
    }
    const d = km(o.lat, o.lng, t.lat, t.lng), m = minutes(d);
    if (o.max && !(m != null && m <= o.max)) continue;
    out.push({ ...t, km: d, mins: m, sc });
  }
  const far = (x) => (Number.isFinite(x.km) ? x.km : 1e9);
  return out.sort(o.sort === 'az' ? (a, b) => a.name.localeCompare(b.name) : o.sort === 'new' ? (a, b) => String(b.date).localeCompare(String(a.date)) || far(a) - far(b) : (a, b) => b.sc - a.sc || far(a) - far(b));
}
module.exports = { KINDS, KIND, AREAS, TAGS, kindOf, areaOf, all, find, byId, idOf, km, minutes, drive, norm };
