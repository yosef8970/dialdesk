'use strict';
// Builds the owner's public data (data/) into small modules the phone code
// can load (Twilio bundles only src/**/*.js), the same way as
// scripts/build-speech.js (owner, D1):
//   src/names-data.js      verified names (main form) + likely first names
//   src/shuls-data.js      Orthodox shuls in Lakewood, Boro Park, Monsey,
//                          Williamsburg and the other US hubs
//   src/shop-data.js       shopping words: staples, popular items, brands,
//                          everyday items (no hechsher: never announced)
//   src/community-data.js  local store names (names only: phone numbers and
//                          hours come from the maps lookup, D3)
//   src/catalog-data.js    the Shopping app's aisles: brands and items
//   src/jdir-data.js       the Jewish directory app: businesses and papers
//                          (again no phone numbers)
// Run: node scripts/build-data.js
const fs = require('fs');
const path = require('path');
const { csv } = require('./csv-lib');

const D = path.join(__dirname, '..', 'data');
const S = path.join(__dirname, '..', 'src');
const read = (f) => csv(fs.readFileSync(path.join(D, f), 'utf8'));
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9' ]/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ').trim();
const out = (f, head, obj) => { const t = `'use strict';\n// ${head}\n// Built by scripts/build-data.js from data/. Do not edit by hand.\nmodule.exports = ${JSON.stringify(obj)};\n`; fs.writeFileSync(path.join(S, f), t); return t.length; };
const sizes = {};

// Names.
const N = JSON.parse(fs.readFileSync(path.join(D, 'jewish-names.json'), 'utf8'));
const mapOf = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [norm(k), v]).filter(([k]) => k));
sizes.names = out('names-data.js', "The owner's name list (data/jewish-names.json): verified names to their main form, and likely first names (less weight).", {
  b: mapOf(N.verified.boys), g: mapOf(N.verified.girls), s: [...new Set(Object.keys(N.verified.surnames).map(norm))].filter(Boolean),
  lb: [...new Set(N.likely.boys.map(norm))].filter(Boolean), lg: [...new Set(N.likely.girls.map(norm))].filter(Boolean),
});

const { lookupZip } = require('../src/zips');
// Shuls (no phone numbers: those come from the maps lookup): [name, community, area, city, zip, address, pronunciation, orthodox-looking, times, updated, source]
const rows = [];
// The Bergen County minyan list (The Jewish Link, May 15, 2025): shuls here,
// offices and stores go to the workplace list below. The same shul in the
// other lists is left out, so one shul has one entry.
const bergen = read('shuls/bergen.csv');
const placeKey = (a, c) => { const m = String(a || '').toLowerCase().match(/^([\d-]+)\s+(?:w\.?|west|s\.?|south|n\.?|north|e\.?|east)?\s*([a-z]{4})/); return m ? `${m[1].replace('-', '')}|${m[2]}|${norm(c)}` : ''; };
const bergenKeys = new Set(bergen.map((r) => placeKey(r.street_address, r.city)).filter(Boolean));
const weekText = (r) => [r.shacharis && `Shacharis ${r.shacharis}`, r.mincha && `Mincha ${r.mincha}`, r.maariv && `Maariv ${r.maariv}`].filter(Boolean).join('; ');
for (const r of bergen) if (r.kind === 'shul') rows.push([r.name, 'Northern NJ', r.city, r.city, r.zip, r.street_address, '', 1, weekText(r), '2025-05-15 (The Jewish Link, Bergen County minyan list)', 'dir']);
for (const f of ['lakewood', 'boropark', 'monsey', 'williamsburg', 'us-hubs']) {
  for (const r of read(`shuls/${f}.csv`)) {
    if (f === 'us-hubs' && /^northern nj/i.test(r.community) && (bergenKeys.has(placeKey(r.street_address, r.city)) || (!r.street_address && /teaneck|fair lawn|paramus|englewood/i.test(r.city) && !/passaic|clifton/i.test(r.sub_area)))) continue;
    // A house number that was read as a ZIP code ("11215 Woodglen Dr." in
    // Maryland is not Brooklyn): better no place on the map than a wrong one.
    const zp = r.zip ? lookupZip(String(r.zip).slice(0, 5)) : null;
    if (r.zip && r.state && zp && zp.state === 'DC') { r.city = 'Washington'; r.state = 'DC'; }
    if (r.zip && r.state && (!zp || zp.state !== r.state)) r.zip = '';
    const times = [r.shacharis && `Shacharis ${r.shacharis}`, r.mincha && `Mincha ${r.mincha}`, r.maariv && `Maariv ${r.maariv}`].filter(Boolean).join('; ');
    rows.push([r.name, r.community, r.sub_area || r.area, r.city, r.zip, r.street_address, r.pronunciation, Number(r.o) || 0, times, times ? r.updated : '', /irs/i.test(r.source) ? 'irs' : /godaven|verified|directory/i.test(r.source) ? 'dir' : /openstreetmap|wikidata/i.test(r.source) ? 'osm' : '']);
  }
}
sizes.shuls = out('shuls-data.js', "Orthodox shuls from the owner's lists (data/shuls/). IRS rows give a registered address, not always the shul itself.", { cols: ['name', 'community', 'area', 'city', 'zip', 'address', 'pron', 'o', 'times', 'updated', 'src'], rows });

// Shopping words.
const items = read('shopping/kosher-items.csv');
const top = [...new Set(items.filter((r) => r.tier === 'core' || r.tier === 'popular').map((r) => norm(r.spoken_name)).filter((x) => x && x.length <= 40))];
// Every item name, not only the popular ones, so every copy gets the
// owner's whole list (owner, Dec 27, "every copy must get every progress").
const topSet = new Set(top);
const all = [...new Set(items.map((r) => norm(r.spoken_name)).filter((x) => x && x.length <= 50 && !topSet.has(x)))];
const brands = [...new Set(read('shopping/kosher-brands.csv').map((r) => norm(r.brand)).filter((x) => x.length >= 2 && x.length <= 40))];
const everyday = [...new Set(read('shopping/everyday-store-items.csv').map((r) => norm(r.spoken_name)).filter((x) => x && x.length <= 40))];
const coreBrands = [...new Set(read('shopping/kosher-brands.csv').filter((r) => /core|popular/i.test(r.core_or_popular_kosher_brand)).map((r) => norm(r.brand)).filter((x) => x.length >= 3))];
sizes.shop = out('shop-data.js', "Shopping words from the owner's lists (data/shopping/; mostly Open Food Facts, ODbL). Never used to say a product is kosher.", { top, all, brands, coreBrands, everyday });

// Community store names.
// Plus the store names from the community papers' ads (names, kind and
// area only; no phone numbers in the file).
const seenStore = new Set();
// Names from newspapers and directories get a 4th field 1: matched by their full name only, never by a first word alone ("purple" is not Purple Petals).
const stores = [...read('community/community-stores.csv').map((r) => [norm(r.store), r.type, r.area]), ...read('community/newspaper-stores.csv').map((r) => [norm(r.store), r.type, r.area, 1])].filter((r) => r[0].length >= 3 && !seenStore.has(r[0] + '|' + norm(r[2])) && seenStore.add(r[0] + '|' + norm(r[2])));
// Workplace Mincha minyanim (offices, stores, factories): place, address, time, area, date of the list, source. No phone numbers.
const work = read('community/workplace-minyanim.csv').filter((r) => r.place && r.mincha).map((r) => [r.place, r.address || '', r.mincha, r.area || '', r.as_of || '', r.source || '']);
for (const r of bergen) if (r.kind === 'work' && r.mincha) work.push([r.name, [r.street_address, r.city].filter(Boolean).join(', ') + ', NJ', r.mincha.replace(/;.*$/, (x) => x), 'Bergen County, NJ', '2025-05-15', 'The Jewish Link, Bergen County minyan list']);
sizes.community = out('community-data.js', "Local store names from the owner's community list (data/community/). Names only, for understanding; never a phone number.", { stores, work });

// Trips from the frum trip guides (data/community/trip-directory.csv: The Voice, The Monsey View).
// Each gets a map point from its ZIP code (or its town), so the outings menu can offer it near the caller.
if (fs.existsSync(path.join(D, 'community/trip-directory.csv'))) {
  const zips = {}; const towns = {};
  for (const l of require('../src/zipdata').split('\n')) { const [z, la, lo, c, st] = l.split('|'); if (!z) continue; zips[z] = [Number(la), Number(lo)]; const k = `${norm(c)}|${st}`; if (!towns[k]) towns[k] = [Number(la), Number(lo)]; }
  const IN = /\b(indoor|museum|aquarium|bowling|arcade|trampoline|escape|science|planetarium|skating|ice rink|play ?(area|center|space|room)|laser|pottery|glass|crayola|mall|bounce|climb)\b/i;
  const OUT = /\b(park|zoo|farm|trail|garden|beach|boardwalk|golf|marina|boat|ferry|nature|orchard|kart|lake|forest|reserve|falls|stables|mountain|ranch|hike|hiking)\b/i;
  const trips = [];
  for (const r of read('community/trip-directory.csv')) {
    const a = r.address || '';
    const z = (a.match(/\b(\d{5})\b(?!.*\b\d{5}\b)/) || [])[1];
    let pt = z && zips[z];
    if (!pt) { const m = a.match(/,\s*([A-Za-z .'-]+),\s*(NY|NJ|PA|CT|MA|MD|DE|VT|NH|ME|VA)\b/); if (m) pt = towns[`${norm(m[1])}|${m[2]}`]; }
    if (!pt) continue;
    const t = `${r.name} ${r.details}`;
    const type = IN.test(t) && OUT.test(t) ? 'both' : IN.test(t) ? 'indoor' : OUT.test(t) ? 'outdoor' : '';
    const ages = /toddler|little kids|preschool|ages 2|babies/i.test(t) ? 'little' : /\bteen/i.test(t) ? 'teens' : '';
    const year = (r.date || '').slice(0, 4);
    const src = `${r.source.replace(/ website$/, '').replace(/ - Excursions$/, '')} trip guide, ${r.guide.replace(/\s*\d{4}$/, '')} ${year}`.replace(/\s+/g, ' ');
    const town = (a.match(/,\s*([A-Za-z .'-]+),\s*[A-Z]{2}\b/) || [])[1] || '';
    trips.push({ name: r.name, q: `${r.name} ${town}`.trim(), lat: pt[0], lng: pt[1], type, cost: /^\s*free\b/i.test(r.price) ? 'free' : r.price ? 'paid' : '', ages, notes: [], src, url: r.website || '',
      phone: r.phone || '', address: a, details: r.details || '', hours: r.hours || '', price: r.price || '', agesText: r.ages || '', drive: r.drive_from_lakewood || '', drive3: r.drive_monsey_bp_wmsbg || '', year });
  }
  // Kind, area and "good to know" for every trip, and the trips of
  // beentheredonethattrips.com (data/community/btdt-trips.csv: facts only).
  const TR = require('../src/trips'), DC = require('../src/decency');
  const point = (a, town, st) => { const z = (a.match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/) || [])[1]; return (z && zips[z]) || (st && town.split(/[,/]| and /).map((x) => towns[`${norm(x.replace(/^\s*(?:mt|mount)\b\.?/i, 'mount'))}|${st}`]).find(Boolean)) || null; };
  // A town the ZIP list does not know, taken from the site's own area names.
  for (const t of trips) { t.st = (t.address.match(/\b(NY|NJ|PA|CT|MA|MD|DE|VT|NH|ME|VA)\b(?!.*\b(?:NY|NJ|PA|CT|MA|MD|DE|VT|NH|ME|VA)\b)/) || [])[1] || ''; t.kind = TR.kindOf(t.name, '', t.details); t.area = TR.areaOf(t.st, 'USA', t.lat, t.lng); t.tags = []; t.date = ''; t.town = (t.address.match(/,\s*([A-Za-z .'-]+),\s*[A-Z]{2}\b/) || [])[1] || ''; }
  const key = (n, st) => `${norm(n).replace(/\b(the|of|and|at|state|park|farms?)\b/g, '').replace(/ /g, '')}|${st}`;
  const by = new Map(trips.map((t) => [key(t.name, t.st), t]));
  const OK = /^(https?:\/\/)/i;
  for (const r of read('community/btdt-trips.csv')) {
    if (DC.badName(r.name)) continue;
    const kind = TR.kindOf(r.name, r.kinds), tags = r.tags ? r.tags.split(';') : [], year = r.date.slice(0, 4), was = by.get(key(r.name, r.state));
    const drive3 = [r.drive_monsey && `Monsey ${r.drive_monsey}`, r.drive_brooklyn && `Brooklyn ${r.drive_brooklyn}`].filter(Boolean).join('; ');
    // A place both have: the guide's own words and prices stay, with what this list adds.
    if (was) { was.tags = tags; was.kind = kind; if (!was.type) was.type = r.place; if (!was.phone) was.phone = r.phone; if (!was.drive) was.drive = r.drive_lakewood; if (!was.drive3) was.drive3 = drive3; if (!was.cost) was.cost = r.cost; was.src2 = `Been There Done That, ${year}`; continue; }
    const pt = r.country !== 'USA' ? null : /american dream/i.test(`${r.town} ${r.address}`) ? [40.81, -74.068] : r.state === 'DC' ? [38.895, -77.036] : point(r.address, r.town, r.state) || (r.state === 'NY' && !r.town && /clipper|rockefeller|riverside|little island|roosevelt/i.test(r.name) ? [40.76, -73.98] : null);
    const area = TR.areaOf(r.state, r.country, pt ? pt[0] : NaN, pt ? pt[1] : NaN);
    const place = r.place || ({ museum: 'indoor', craft: 'indoor', hike: 'outdoor', park: 'outdoor', play: 'outdoor', garden: 'outdoor', farm: 'outdoor' })[kind] || '';
    trips.push({ name: r.name, q: `${r.name} ${r.town}`.trim(), lat: pt ? pt[0] : null, lng: pt ? pt[1] : null, type: place, cost: r.cost, ages: '', notes: [], src: `Been There Done That, ${year}`, url: OK.test(r.website) ? r.website : '',
      phone: r.phone, address: r.address || [r.town, r.state || r.country].filter(Boolean).join(', '), details: '', hours: r.hours, price: /check online/i.test(r.price) ? '' : r.price, agesText: '', drive: r.drive_lakewood, drive3, year,
      st: r.state || (r.country === 'USA' ? '' : r.country), kind, area, tags, date: r.date, town: r.town });
  }
  sizes.trips = out('trips-data.js', 'Trips from frum trip guides (data/community/trip-directory.csv and btdt-trips.csv). Prices and hours are as the guide printed them: say the year and to call first.', trips);
}

// The Shopping app's aisles (src/shop/departments.js), filled from the lists:
// for each aisle its best-known brands and its well-known items. Items from
// the wide lists (tier "verified") only count toward the brands.
{
  const { DEPTS } = require('../src/shop/departments');
  const { blocked } = require('../src/shop/plan');
  const clean = (s) => String(s || '').normalize('NFKC').replace(/\s*[-–/|]+\s*$/, '').replace(/\s+/g, ' ').trim();
  const plain = (s) => /^[\x20-\x7e’é]{3,46}$/.test(s) && !/\d{3,}|[_*#@]/.test(s) && !blocked(s);
  const core = new Set(read('shopping/kosher-brands.csv').filter((r) => /yes/i.test(r.core_or_popular_kosher_brand)).map((r) => norm(r.brand.replace(/\s*\(.*/, ''))));
  // Words that are not English: these lists come from the whole world.
  const FOREIGN = /\b(de|du|des|la|le|les|aux?|et|con|mit|und|der|die|das|para|avec|sans|voor|met|di|al|y|en|il|poulet|volaille|fromage|kase|savon|gel douche|dentifrice|noirs?|vertes?|sel|leche|queso|pollo)\b/i;
  const every = read('shopping/everyday-store-items.csv').map((r) => ({ n: clean(r.spoken_name), bs: String(r.popular_brands || '').split(/[,/]/).map((b) => clean(b.replace(/\(.*/, ''))).filter((b) => b && !/^generic/i.test(b)), best: r.typical_stores !== "Costco, BJ's, Walmart, Target, CVS, Walgreens, Amazon", food: 0 }));
  const kosher = items.map((r) => ({ n: clean(r.spoken_name), bs: [clean(r.brand)], best: r.tier !== 'verified', food: /shabbos & household|judaica|baby & health/i.test(r.category) ? 0 : 1 }));
  const cat = {};
  for (const d of DEPTS) cat[d.k] = d.a.map(([, , re, not]) => {
    const hit = [...every, ...kosher].filter((x) => (d.food ? x.food : !x.food || d.k === 'shab') && re.test(x.n.toLowerCase()) && !(not && not.test(x.n.toLowerCase())));
    const cnt = {};
    for (const x of hit) for (const b of x.bs) { if (!plain(b) || b.length > 24 || FOREIGN.test(b)) continue; const k = norm(b); if (!k) continue; const c = cnt[k] || (cnt[k] = { b, n: 0 }); c.n += (x.best ? 6 : 1) + (core.has(k) ? 8 : 0); }
    // Food: kosher companies only. Anything else: the brands seen most.
    const bs = Object.entries(cnt).filter(([k]) => !d.food || core.has(k)).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([, c]) => c.b.replace(/^[a-z]/, (x) => x.toUpperCase()).replace(/'S\b/, "'s"));
    const seen = new Set();
    const its = hit.filter((x) => x.best && plain(x.n) && !FOREIGN.test(x.n) && x.n.split(' ').length > 1).map((x) => x.n.toLowerCase()).filter((n) => { const k = norm(n).split(' ').sort().join(' '); if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.length - b.length).slice(0, 14);
    return [bs, its];
  });
  sizes.catalog = out('catalog-data.js', "The Shopping app's aisles from the owner's lists (data/shopping/): [brands, items] for each aisle of src/shop/departments.js. Never used to say a product is kosher.", cat);
}

// The Jewish directory app: [name, group, area, town as printed, address, heading, source, ads].
// No phone numbers: those come from the maps lookup (D3).
{
  const J = require('../src/jdir-groups');
  const D2 = require('../src/decency');
  const gi = Object.fromEntries(J.GROUPS.map((g, i) => [g[0], i]));
  const srcs = [], src = (s) => { let i = srcs.indexOf(s); if (i < 0) i = srcs.push(s) - 1; return i; };
  const tidy = (s) => String(s || '').normalize('NFKC').replace(/['’]{2,}/g, '’').replace(/\s*\(?(home|cell)\)?\s*$/i, '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[\s,;:.*-]+$/gu, '').trim();
  const by = new Map();
  for (const r of [...read('community/community-stores.csv').map((x) => ({ ...x, source: "The owner's own list", ads: 50 })), ...read('community/newspaper-stores.csv').map((x) => ({ ...x, address: '', ads: parseInt(x.ads_in_issues, 10) || 0 }))]) {
    let name = tidy(r.store), addr = r.address || '';
    // "Keren Vyoel Moshe, 55 Forest Rd": an address printed after the name.
    const m = name.match(/^(.{4,}?),\s*(\d+[A-Za-z-]*\s+[A-Za-z0-9 .'-]{4,40}(?:St|Ave|Rd|Blvd|Dr|Ln|Pl|Ct|Pkwy|Hwy|Street|Avenue|Road)\b\.?.*)$/);
    if (m) { name = tidy(m[1]); addr = addr || m[2]; }
    const type = /^\d*$/.test(r.type || '') ? '' : tidy(String(r.type).replace(/\s*\(directory heading\)/i, ''));
    // Names a scanner read badly, and numbers inside a name, are left out.
    if (name.length < 3 || name.length > 60 || !/[a-z]{3}/i.test(name) || /[|~^=<>{}\\]|\d{3}[-. ]\d{4}|\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/.test(name + addr) || J.SKIP.test(`${name} ${type}`) || D2.badName(name) || D2.badName(type)) continue;
    const g = gi[J.group(type, name)[0]], a = J.area(r.area), k = norm(name) + '|' + a, was = by.get(k);
    if (was) { if (!was[4] && addr) was[4] = addr; if (was[1] === gi.other && g !== gi.other) { was[1] = g; was[5] = type; } was[7] = Math.max(was[7], r.ads); continue; }
    by.set(k, [name, g, J.AREAS.findIndex((x) => x[0] === a), r.area, addr, type.slice(0, 40), src(r.source), r.ads]);
  }
  const rows2 = [...by.values()].sort((x, y) => y[7] - x[7] || x[0].localeCompare(y[0], 'en'));
  // Printed papers and directories that still come out (no news websites).
  const papers = read('community/orthodox-papers-and-directories.csv').filter((r) => !/closed/i.test(r.Status) && !/website|online|hotline|outlet|app\)|women/i.test(r.Type) && !D2.badName(r.Name)).map((r) => [r.Name, r.Type, r['How often'], r.Language, r.Area, /check/i.test(r.Status) ? 1 : 0]);
  sizes.jdir = out('jdir-data.js', "The Jewish directory app's listings from the owner's community lists (data/community/). Names, headings and printed addresses only; never a phone number.", { srcs, rows: rows2, papers });
}
console.log(sizes);
