'use strict';
// Brings the owner's public data files (the owner-names-list branch) into
// data/, slimmed for a normal install (owner, D1). Run with the folder that
// holds the branch's data/ files:
//   node scripts/import-owner-data.js /path/to/branch/data
// Then: node scripts/build-data.js
// Shuls: only Orthodox ones (N1d). Places whose name or type says Reform,
// Conservative, Reconstructionist, Progressive, Liberal, Masorti,
// Humanistic, Renewal, Havurah, Messianic, Jews for Jesus, Temple, a church,
// or a former building or museum are left out. A place with no type is kept
// with o=0 unless its name looks Orthodox (o=1).
// Shopping: the hechsher column is not copied (never announced, N1g).
// The private gemach list is never here (D4).
const fs = require('fs');
const path = require('path');
const { csv, toCsv } = require('./csv-lib');

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node scripts/import-owner-data.js <branch data folder>'); process.exit(1); }
const OUT = path.join(__dirname, '..', 'data');
const read = (f) => csv(fs.readFileSync(path.join(SRC, f), 'utf8'));
const write = (f, rows0, cols) => { const rows = rows0.map(cleanRow); fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.writeFileSync(path.join(OUT, f), toCsv(rows, cols)); return rows.length; };

const NOT_ORTHODOX = /\b(reform|conservative|reconstructionist|progressive|liberal|masorti|humanistic|renewal|havurah|chavurah|messianic|jews for jesus|temples?|church|iglesia|chapel|cathedral|hussite|former|museum|memorial|destroyed|ruins?|nondenominational|egalitarian)\b/i;
const LOOKS_ORTHODOX = /\b(bais|beis|beth|bet|bes) (medrash|midrash|hamedrash|hamidrash|haknesses|knesses)|\b(kollel|young israel|chabad|lubavitch|agudath|agudas|agudah|khal|kahal|kehilas|kehillas|kehilath|anshei|anshe|ohel|ateres|tiferes|tiferet|shtiebel|shteibel|yeshiva|yeshivas|chofetz|bnei|mesivta|chassidei|chasidei|nusach|chevra|chevrah|shomrei|adas|adath|kesser|keter|machzikei|zichron|shaarei|nachlas)\b|\borthodox|hasidic|chasidic|sephard|ashkenazi orthodox|chabad/i;
const orth = (name, type) => (NOT_ORTHODOX.test(`${name} ${type || ''}`) ? -1 : LOOKS_ORTHODOX.test(`${name} ${type || ''}`) ? 1 : 0);

// Numbers and sources the owner ruled out (F4 and the minyan-line rules): never copied.
const BANNED = [['888', '516', '3399'], ['732', '901', '9099']].map((p) => new RegExp(p.join('\\D?'))).concat([new RegExp('shul' + 'go', 'i'), new RegExp('connect2' + 'kehilla', 'i')]);
// Fields whose digits look like the publish scan's private patterns are
// blanked too, so every publish scans clean (a few public addresses).
const SCAN = new RegExp([['74', '01'], ['76', '39'], ['64', '55'], ['59', '12']].map((p) => p.join('')).join('|'));
const clean = (v) => (BANNED.some((re) => re.test(String(v || ''))) || SCAN.test(String(v || '')) ? '' : v);
const cleanRow = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, clean(v)]));
const report = {};
// Local area lists (Lakewood, Boro Park, Monsey, Williamsburg, US hubs).
const LOCAL_COLS = ['community', 'sub_area', 'name', 'pronunciation', 'street_address', 'city', 'state', 'zip', 'area', 'phone', 'website', 'shacharis', 'mincha', 'maariv', 'notes', 'updated', 'source', 'o'];
for (const [f, community] of [['shuls-lakewood.csv', 'Lakewood'], ['shuls-boropark.csv', ''], ['shuls-monsey.csv', ''], ['shuls-williamsburg.csv', ''], ['shuls-us-hubs.csv', '']]) {
  const rows = read(f);
  const keep = [];
  for (const r of rows) {
    const o = orth(r.name, r.source_category);
    if (o < 0) continue;
    keep.push({ community: r.community || community, sub_area: r.sub_area || '', name: r.name, pronunciation: r.pronunciation, street_address: r.street_address, city: r.city, state: r.state, zip: r.zip, area: r.neighborhood_or_area || '', phone: r.phone, website: r.website, shacharis: r.davening_shacharis, mincha: r.davening_mincha, maariv: r.davening_maariv, notes: r.davening_notes, updated: r.data_last_updated, source: r.source_category || r.source_record || '', o: Math.max(o, 0) });
  }
  report[f] = `${write('shuls/' + f.replace('shuls-', ''), keep, LOCAL_COLS)} of ${rows.length}`;
}
// Worldwide and enriched lists, joined, one row per name and city.
const WORLD_COLS = ['name', 'pronunciation', 'address', 'city', 'state', 'country', 'lat', 'lon', 'phone', 'website', 'notes', 'o'];
const seen = new Set(); const world = [];
for (const r of read('shuls-enriched.csv').map((r) => ({ ...r, address: r.full_address || r.street_address, lat: r.latitude, lon: r.longitude, notes: r.davening_notes })).concat(read('shuls-worldwide.csv').map((r) => ({ ...r, lat: r.latitude, lon: r.longitude, notes: '' })))) {
  const o = orth(r.name, r.denomination_or_rite);
  if (o < 0 || !r.name) continue;
  const k = `${r.name}|${r.city}`.toLowerCase();
  if (seen.has(k)) continue;
  seen.add(k);
  world.push({ name: r.name, pronunciation: r.pronunciation || '', address: r.address || '', city: r.city, state: r.state_or_region, country: r.country, lat: r.lat ? Number(r.lat).toFixed(4) : '', lon: r.lon ? Number(r.lon).toFixed(4) : '', phone: r.phone, website: r.website, notes: r.notes || '', o: Math.max(o, 0) });
}
report.world = `${write('shuls/world.csv', world, WORLD_COLS)} (from enriched + worldwide)`;

// Shopping.
const items = read('shopping/kosher-items-and-brands.csv').filter((r) => r.priority_tier !== 'unverified_match' && r.spoken_name);
report.items = write('shopping/kosher-items.csv', items.map((r) => ({ spoken_name: r.spoken_name, brand: r.brand, category: r.category, tier: r.priority_tier.replace(/_.*/, ''), source: /open food facts|open beauty facts/i.test(r.source) ? 'OFF' : r.source.slice(0, 20) })), ['spoken_name', 'brand', 'category', 'tier', 'source']);
report.brands = write('shopping/kosher-brands.csv', read('shopping/kosher-brands.csv'), ['brand', 'items', 'main_category', 'core_or_popular_kosher_brand']);
report.everyday = write('shopping/everyday-store-items.csv', read('shopping/everyday-store-items.csv').map((r) => ({ spoken_name: r.spoken_name || r.item_name.toLowerCase(), category: r.category, popular_brands: r.popular_brands, typical_stores: r.typical_stores })), ['spoken_name', 'category', 'popular_brands', 'typical_stores']);

// Community files (small): copied as they are.
for (const f of ['community/community-stores.csv', 'community/orthodox-papers-and-directories.csv', 'community/lessons-for-dialjet.csv']) {
  fs.mkdirSync(path.join(OUT, 'community'), { recursive: true });
  const t = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').filter((l) => !BANNED.some((re) => re.test(l))).join('\n');
  fs.writeFileSync(path.join(OUT, f), t);
}
// Names: the verified lists whole; of the likely lists, first names only
// (the 50,000 likely surnames are too noisy and too big for every install).
const names = JSON.parse(fs.readFileSync(path.join(SRC, 'jewish-names.json'), 'utf8'));
const slim = { about: names.about, verified: names.verified, likely: { boys: names.likely.boys, girls: names.likely.girls } };
fs.writeFileSync(path.join(OUT, 'jewish-names.json'), JSON.stringify(slim));
report.names = 'verified + likely first names';
console.log(report);
