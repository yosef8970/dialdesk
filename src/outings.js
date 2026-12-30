'use strict';
const { paged } = require('./paged');
// Family Activities & Outings, by phone (Maps, find nearby, 4). Works
// anywhere on Earth:
//  1. Checked outings from our own list (src/outings-data.js), with the
//     notes from the page it was checked on, and that page's name.
//  2. Google Maps: parks, playgrounds, zoos, farms, museums, science
//     centers, indoor play, trampoline parks, arcades, mini golf, escape
//     rooms, boating, boardwalks and trails near the place.
// For each one: its name, kind, indoor or outdoor (only when Google's kind
// or the guide says it), how far, cost (only when the guide says it), the
// phone number, and on key 3 the nearest kosher food and shul, found live.
// Nothing is made up. Results are kept 3 days per place and choice, so a
// second call costs nothing.
const { DIRECTORIES, PLACES: OWN, AREAS } = require('./outings-data');
// Trips from the frum trip guides (built from data/community/trip-directory.csv); our own checked list first.
// A trip with no place on the map can not be "near" anyone; it is only in the Trips app.
let TRIPS = []; try { TRIPS = require('./trips-data').filter((t) => Number.isFinite(t.lat) && Number.isFinite(t.lng) && !require('./decency').badName(t.name)); } catch (e) { TRIPS = []; }

const { sayDigits } = require('./zips');

const FILTERS = {
  1: { name: 'family activities', qs: ['family fun center', 'zoo', 'children museum', 'indoor playground', 'park', 'mini golf'] },
  2: { name: 'indoor activities, for a rainy day', qs: ['indoor playground', 'trampoline park', 'children museum', 'science center', 'aquarium', 'bowling alley', 'escape room'], type: 'indoor' },
  3: { name: 'outdoor activities', qs: ['zoo', 'petting zoo', 'farm', 'hiking trail', 'park', 'mini golf', 'boardwalk'], type: 'outdoor' },
  4: { name: 'parks, playgrounds, trails and boardwalks, which are often free', qs: ['park', 'playground', 'hiking trail', 'boardwalk', 'nature center'], free: true },
  5: { name: 'activities for little kids', qs: ['indoor playground', 'playground', 'petting zoo', 'children museum', 'farm'], ages: 'little' },
  6: { name: 'activities for teens', qs: ['trampoline park', 'escape room', 'go karts', 'arcade', 'mini golf', 'hiking trail', 'bowling alley'], ages: 'teens' },
};
const FILTER_PROMPT = 'For everything, press 1. For indoor places, for a rainy day, press 2. For outdoor places, press 3. For parks and trails, which are often free, press 4. For little kids, press 5. For teens, press 6. To go back, press star.';
const CARD_KEYS = 'For what the trip guide says about it, when there is one, press 9. For driving directions, press 1. For the address and phone slowly, press 2. For the nearest kosher food and shul, press 3. For the next one, press 4. For the previous one, press 6. To call them, press 7. For frum trip guides for this area, press 8. To repeat, press 5. To go back, press star.';
// After each place, only the main keys; 0 gives them all.
const CARD_SHORT = 'For the next one, press 4. For directions, press 1. To call, press 7. For more choices, press 0.';
const INDOOR = /\b(indoor|museum|aquarium|bowling|arcade|trampoline|escape room|science|planetarium|skating rink|ice rink|play ?(area|center|space)|laser tag|library|amusement center)\b/i;
const PARKISH = /\b(park|parks|trail|trails|trailhead|playground|nature|boardwalk|garden|gardens|forest|reserve|preserve|beach|hiking|recreation|lake|falls|campground|arboretum|wildlife|greenway|pond|dog park)\b/i;
const OUTDOOR = /\b(park|zoo|farm|trail|garden|beach|boardwalk|golf|marina|boat|nature|campground|playground|hiking|orchard|go ?karts?|lake|forest|reserve)\b/i;
// Not for a family outing, whatever Google calls it.
const NOT_FAMILY_KIND = /\b(bar|pub|tavern|lounge|night ?club|casino|hookah|vape|brewery|winery|distillery|liquor|wine|beer|cannabis|dispensary|tattoo|adult|cabaret|bingo|gambling|church|cathedral|mosque|temple|chapel|place of worship|cemetery|funeral|hotel|motel|apartment|real estate|school|daycare|day care|gym|fitness|spa|salon|massage|bus stop|bus station|transit|train station|parking|store|shop|research institute|office|university|college|corporate|consultant|travel agency|tour agency)\b/i;
const NOT_FAMILY_NAME = /\b(casino|night ?club|hookah|brewery|winery|distillery|liquor|cannabis|dispensary|tattoo|strip club|adult|cabaret|gentlemen'?s club|bar & grill|sports bar)\b/i;
// Speakable: Latin letters only (a Hebrew name would be read as noise).
const latin = (t) => String(t || '').replace(/[^\p{Script=Latin}\p{N}\s.,'&()\/-]/gu, ' ').replace(/\s*,\s*(,\s*)+/g, ', ').replace(/\s+[-'\/]+(?=\s|$)/g, ' ').replace(/^[\s,-]+|[\s,-]+$/g, '').replace(/\s+/g, ' ');
const notFamily = (d) => !/\p{Script=Latin}/u.test(d.name || '') || NOT_FAMILY_KIND.test(d.kind || '') || NOT_FAMILY_NAME.test(d.name || '');
const SHUL = /synag|shul|chabad|congregation|beth |beit |beis |bais |young israel|agud|kehill|minyan|kollel|orthodox|lubavitch|ohr |ohel |anshei|ahavas/i;
const TTL = 3 * 24 * 3600;
// A whole state is too big for one map search (owner, Dec 27: "parks in New
// Hampshire" found only 10). Ask which area first, the areas frum families
// visit most first, or search them all.
const REGIONS = {
  'new hampshire': { say: 'New Hampshire', areas: [['Bretton Woods and the White Mountains', 44.258, -71.441], ['North Conway', 44.054, -71.128], ['Lincoln and Loon Mountain', 44.046, -71.67], ['Bethlehem and Franconia', 44.28, -71.69], ['Lake Winnipesaukee', 43.6, -71.33], ['Manchester and Nashua', 42.9, -71.46], ['Portsmouth and the seacoast', 43.07, -70.76]] },
  'new york': { say: 'New York', areas: [['the Catskills, Monticello and South Fallsburg', 41.66, -74.69], ['Monsey and Rockland County', 41.11, -74.07], ['Brooklyn', 40.65, -73.95], ['the Lake George area', 43.43, -73.71], ['Niagara Falls', 43.09, -79.06], ['the Adirondacks and Lake Placid', 44.28, -73.98], ['the Hudson Valley', 41.7, -73.92]] },
  'pennsylvania': { say: 'Pennsylvania', areas: [['the Poconos', 41.05, -75.3], ['Lancaster and Amish country', 40.04, -76.31], ['Philadelphia', 39.95, -75.16], ['Hershey', 40.29, -76.65], ['Pittsburgh', 40.44, -79.99]] },
  'new jersey': { say: 'New Jersey', areas: [['Lakewood and Ocean County', 40.08, -74.21], ['Passaic and Clifton', 40.86, -74.13], ['Teaneck and Bergen County', 40.89, -74.01], ['the Jersey Shore and Deal', 40.25, -74.0], ['Cape May and Wildwood', 38.97, -74.88], ['Sussex County and the Delaware Water Gap', 41.12, -74.85]] },
  'vermont': { say: 'Vermont', areas: [['Stowe', 44.47, -72.69], ['Killington', 43.67, -72.78], ['Burlington and Lake Champlain', 44.48, -73.21], ['Southern Vermont and Mount Snow', 42.96, -72.92]] },
  'maine': { say: 'Maine', areas: [['Bar Harbor and Acadia', 44.39, -68.2], ['Portland', 43.66, -70.26], ['Old Orchard Beach', 43.52, -70.38], ['Kennebunkport', 43.36, -70.48]] },
  'massachusetts': { say: 'Massachusetts', areas: [['Boston and Brookline', 42.34, -71.12], ['the Berkshires', 42.33, -73.25], ['Cape Cod', 41.67, -70.3], ['Sturbridge and Worcester', 42.11, -72.08]] },
  'connecticut': { say: 'Connecticut', areas: [['Stamford and Greenwich', 41.05, -73.54], ['New Haven', 41.31, -72.92], ['Mystic', 41.35, -71.97], ['Hartford and West Hartford', 41.76, -72.74]] },
  'maryland': { say: 'Maryland', areas: [['Baltimore', 39.36, -76.7], ['Silver Spring and the Washington area', 38.99, -77.03], ['Ocean City', 38.34, -75.08], ['Frederick and western Maryland', 39.41, -77.41]] },
  'florida': { say: 'Florida', areas: [['Miami Beach and Surfside', 25.88, -80.12], ['Orlando', 28.54, -81.38], ['Boca Raton', 26.37, -80.13], ['Hollywood and Fort Lauderdale', 26.04, -80.17], ['the Florida Keys', 24.9, -80.6]] },
  'virginia': { say: 'Virginia', areas: [['Williamsburg and Busch Gardens', 37.27, -76.71], ['Luray and the Shenandoah', 38.67, -78.46], ['Virginia Beach', 36.85, -75.98], ['Richmond', 37.54, -77.44]] },
  'california': { say: 'California', areas: [['Los Angeles, Pico and La Brea', 34.06, -118.36], ['San Diego', 32.72, -117.16], ['San Francisco', 37.77, -122.42], ['Yosemite', 37.75, -119.59]] },
  'ohio': { say: 'Ohio', areas: [['Cleveland and University Heights', 41.5, -81.54], ['Cincinnati', 39.1, -84.51], ['Columbus', 39.96, -83.0], ['Sandusky and Cedar Point', 41.45, -82.71]] },
  'illinois': { say: 'Illinois', areas: [['Chicago and West Rogers Park', 41.99, -87.7], ['Skokie', 42.03, -87.73], ['Starved Rock', 41.32, -88.99]] },
  'georgia': { say: 'Georgia', areas: [['Atlanta and Toco Hills', 33.81, -84.32], ['Savannah', 32.08, -81.09], ['the North Georgia mountains', 34.7, -84.0]] },
  'michigan': { say: 'Michigan', areas: [['Detroit, Oak Park and Southfield', 42.47, -83.2], ['Mackinac Island', 45.85, -84.62], ['Traverse City', 44.76, -85.62]] },
  'colorado': { say: 'Colorado', areas: [['Denver', 39.74, -104.99], ['Colorado Springs', 38.83, -104.82], ['Estes Park and Rocky Mountain National Park', 40.38, -105.52]] },
  'arizona': { say: 'Arizona', areas: [['Phoenix and Scottsdale', 33.49, -111.93], ['Sedona', 34.87, -111.76], ['the Grand Canyon', 36.05, -112.14]] },
  'tennessee': { say: 'Tennessee', areas: [['Gatlinburg and the Smoky Mountains', 35.71, -83.51], ['Nashville', 36.16, -86.78], ['Memphis', 35.15, -90.05]] },
  'north carolina': { say: 'North Carolina', areas: [['Asheville', 35.6, -82.55], ['the Outer Banks', 35.9, -75.6], ['Charlotte', 35.23, -80.84]] },
  'south carolina': { say: 'South Carolina', areas: [['Myrtle Beach', 33.69, -78.89], ['Charleston', 32.78, -79.93]] },
  'texas': { say: 'Texas', areas: [['Dallas', 32.78, -96.8], ['Houston', 29.76, -95.37], ['San Antonio', 29.42, -98.49], ['Austin', 30.27, -97.74]] },
  'wisconsin': { say: 'Wisconsin', areas: [['Milwaukee', 43.04, -87.91], ['the Wisconsin Dells', 43.63, -89.77]] },
  'delaware': { say: 'Delaware', areas: [['Rehoboth Beach', 38.72, -75.08], ['Wilmington', 39.74, -75.55]] },
  'west virginia': { say: 'West Virginia', areas: [['Harpers Ferry', 39.33, -77.74], ['the New River Gorge', 38.07, -81.08]] },
  'rhode island': { say: 'Rhode Island', areas: [['Providence', 41.82, -71.41], ['Newport', 41.49, -71.31]] },
  // Big places that are not states (owner, Dec 27: "a county, upstate, the Catskills").
  'catskills': { say: 'The Catskills', areas: [['Monticello', 41.66, -74.69], ['South Fallsburg and Woodbourne', 41.72, -74.63], ['Hunter and Tannersville', 42.2, -74.21], ['Ellenville', 41.72, -74.4]] },
  'upstate': { say: 'Upstate New York', areas: [['the Catskills', 41.66, -74.69], ['the Lake George area', 43.43, -73.71], ['Niagara Falls', 43.09, -79.06], ['the Finger Lakes', 42.44, -76.5], ['the Adirondacks and Lake Placid', 44.28, -73.98]] },
  'upstate new york': { say: 'Upstate New York', areas: [['the Catskills', 41.66, -74.69], ['the Lake George area', 43.43, -73.71], ['Niagara Falls', 43.09, -79.06], ['the Finger Lakes', 42.44, -76.5], ['the Adirondacks and Lake Placid', 44.28, -73.98]] },
  'poconos': { say: 'The Poconos', areas: [['Stroudsburg', 40.99, -75.19], ['Lake Harmony and Jim Thorpe', 40.95, -75.75], ['Lake Wallenpaupack', 41.4, -75.2]] },
  'ocean county': { say: 'Ocean County', areas: [['Lakewood', 40.08, -74.21], ['Toms River', 39.95, -74.2], ['Jackson', 40.1, -74.36], ['Seaside Heights and Long Beach Island', 39.94, -74.07]] },
  'rockland county': { say: 'Rockland County', areas: [['Monsey and Spring Valley', 41.11, -74.07], ['New City', 41.15, -73.99], ['Bear Mountain and Harriman', 41.3, -74.0]] },
};
const regionOf = (t) => { const k = String(t || '').toLowerCase().replace(/^(?:the )?(?:state of )?/, '').replace(/ (?:state|mountains)$/, '').replace(/^(?:the )/, '').trim(); return REGIONS[k] ? k : null; };
const hav = (a1, o1, a2, o2) => {
  const r = (x) => (x * Math.PI) / 180;
  const d = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(d));
};
const sayMi = (m) => (!Number.isFinite(m) ? '' : m < 0.15 ? 'less than a quarter mile' : `${m < 10 ? m.toFixed(1) : Math.round(m)} miles`);
const aboutMi = (m) => (m < 0.15 ? 'less than a quarter mile' : `about ${sayMi(m)}`);
// Any phone number, slowly, in the groups it is written in.
function slowPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10 || (d.length === 11 && d[0] === '1')) { const x = d.slice(-10); return `${sayDigits(x.slice(0, 3))}, ${sayDigits(x.slice(3, 6))}, ${sayDigits(x.slice(6))}`; }
  return String(p).split(/[^\d]+/).filter(Boolean).map(sayDigits).join(', ');
}
const usNum = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) ? d : ''; };

// The guides for a place: its own areas first, then two worldwide ones.
function guidesFor(lat, lng) {
  const inArea = Object.entries(AREAS).filter(([, a]) => hav(lat, lng, a.lat, a.lng) <= a.mi).map(([k]) => k);
  const local = DIRECTORIES.filter((d) => d.areas.some((a) => inArea.includes(a)));
  const world = DIRECTORIES.filter((d) => d.areas.includes('world') && !local.includes(d)).slice(0, 2);
  return [...local.slice(0, 5), ...world];
}
// Checked places from our own list near the point, nearest first.
function curatedNear(lat, lng, f, max = 6) {
  const ok = (p) => (!f.type || !p.type || p.type === f.type || p.type === 'both') && (!f.ages || !p.ages || p.ages === f.ages || p.ages === 'all') && (!f.free || p.cost !== 'paid');
  const near = (list, mi) => list.map((p) => ({ ...p, mi: hav(lat, lng, p.lat, p.lng) })).filter((p) => p.mi <= mi && ok(p)).sort((a, b) => a.mi - b.mi);
  // Our own checked list first, then the trip guides' places (not the same place twice).
  // Up to 3 of ours, then the guides' places, then the rest of ours.
  const own = near(OWN, 60);
  const names = new Set(own.map((p) => p.name.toLowerCase()));
  const trips = near(TRIPS, 40).filter((p) => !names.has(p.name.toLowerCase()));
  return [...own.slice(0, 3), ...trips, ...own.slice(3)].slice(0, max);
}
function createOutings({ provider, log = () => {}, communityOk = () => true }) {
  const cacheKey = (s) => `out:${s.owhole ? 'all-' + s.oreg : `${Number(s.ola).toFixed(2)},${Number(s.olo).toFixed(2)}`}:${s.of}`;
  const typeOf = (d) => { const t = `${d.name} ${d.kind}`; return /\bindoor\b/i.test(t) || (INDOOR.test(d.kind || '') && !OUTDOOR.test(d.kind || '')) ? 'indoor' : OUTDOOR.test(d.kind || '') ? 'outdoor' : ''; };

  // Start: where, then which kind of outing.
  function regionPrompt(r) {
    const R = REGIONS[r];
    return `${R.say} is a whole state. Which area? ${R.areas.map((a, i) => `For ${a[0]}, press ${i + 1}.`).join(' ')} For the whole state, press 8.`;
  }
  function start(s, ctx, c, pre = '') {
    const r = c.region || regionOf(c.label);
    const of = c.kind && FILTERS[c.kind] ? String(c.kind) : undefined;
    if (r) return ctx.menu({ ...s, s: 'dir', d: 'outreg', oreg: r, ofp: of, of: undefined, oi: undefined, pg: 0 }, paged(`${pre}${regionPrompt(r)}`));
    const st = { ...s, s: 'dir', d: 'outf', ola: c.lat, olo: c.lng, oln: String(c.label || 'there').slice(0, 60), of: undefined, oi: undefined };
    ctx.log('outings', { step: 'start' });
    if (of) return ctx.goOn({ ...st, d: 'outload', of, oi: 0, go: 1 }, `${pre}One moment. I am looking for ${FILTERS[of].name} near ${st.oln}.`);
    return ctx.menu({ ...st, pg: 0 }, paged(`${pre}Family activities and outings near ${st.oln}. ${FILTER_PROMPT}`));
  }
  function regionKey(s, k, ctx, back) {
    const R = REGIONS[s.oreg];
    if (!R) return back(s);
    if (k === '*') return back(s);
    let st;
    if (k === '9') return ctx.menu({ ...s, pg: s.pg ? 0 : 1 }, paged(regionPrompt(s.oreg), s.pg ? 0 : 1));
    if (k === '8') st = { ...s, ola: R.areas[0][1], olo: R.areas[0][2], oln: R.say, owhole: 1 };
    else { const a = R.areas[Number(k) - 1]; if (!a) return ctx.menu(s, paged(`That key is not an option. ${regionPrompt(s.oreg)}`)); st = { ...s, ola: a[1], olo: a[2], oln: a[0], owhole: undefined }; }
    st = { ...st, d: 'outf', oreg: st.owhole ? s.oreg : undefined };
    if (s.ofp) return ctx.goOn({ ...st, d: 'outload', of: s.ofp, ofp: undefined, oi: 0, go: 1 }, `One moment. I am looking for ${FILTERS[s.ofp].name} in ${st.oln}.`);
    return ctx.menu({ ...st, pg: 0 }, paged(`Family activities and outings in ${st.oln}. ${FILTER_PROMPT}`));
  }
  function filterKey(s, k, ctx, back) {
    if (k === '*') return back(s);
    if (k === '9') return ctx.menu({ ...s, pg: s.pg ? 0 : 1 }, paged(FILTER_PROMPT, s.pg ? 0 : 1));
    if (!FILTERS[k]) return ctx.menu({ ...s, pg: 0 }, paged(`That key is not an option. ${FILTER_PROMPT}`));
    return ctx.goOn({ ...s, d: 'outload', of: k, oi: 0, go: 1 }, `One moment. I am looking for ${FILTERS[k].name} near ${s.oln}.`);
  }

  async function find(s) {
    if (s.owhole && REGIONS[s.oreg]) {
      // The whole state: each area in turn, merged, frum areas first, no repeats.
      const parts = await Promise.all(REGIONS[s.oreg].areas.map((a) => find({ ...s, owhole: undefined, ola: a[1], olo: a[2] }).catch(() => [])));
      const seen = new Set(); const out = [];
      for (let i = 0; out.length < 40 && parts.some((p) => p[i]); i++) for (const p of parts) { const x = p[i]; if (x && !seen.has(x.id || x.name)) { seen.add(x.id || x.name); out.push({ ...x, mi: null }); } }
      return out.slice(0, 40);
    }
    const f = FILTERS[s.of];
    const lat = Number(s.ola); const lng = Number(s.olo);
    // 1. Our own checked list, found on Google Maps for the live details.
    const cur = await Promise.all(curatedNear(lat, lng, f).map(async (p) => {
      const ids = await provider.search(p.q || p.name, { lat: p.lat, lng: p.lng, radius: 20000, max: 1 }).catch(() => []);
      const g = ids[0] ? await provider.details(ids[0]).catch(() => null) : null;
      // Use Google's details only when it found the same place (a shared word in the name).
      const words = (x) => String(x || '').toLowerCase().match(/[a-z]{4,}/g) || [];
      const d = g && words(g.name).some((w) => words(p.name + ' ' + p.q).includes(w)) ? g : null;
      return { name: p.name, kind: (d && d.kind) || '', type: p.type || (d ? typeOf(d) : ''), cost: p.cost || '', notes: p.notes || [], src: p.src || '', id: d ? d.id : '', address: d ? d.address : (p.address || ''), short: d ? d.short : '', phone: (d && d.phone) || p.phone || '', lat: d ? d.lat : p.lat, lng: d ? d.lng : p.lng, guide: p.year ? { details: p.details, hours: p.hours, price: p.price, ages: p.agesText, drive: p.drive, drive3: p.drive3, year: p.year } : undefined };
    }));
    // 2. Google Maps near the place: a few of each kind, the best known.
    const found = await Promise.all(f.qs.map((q) => provider.search(q, { lat, lng, radius: 25000, max: 3 }).catch(() => [])));
    const ids = [...new Set(found.flat())].filter((id) => !cur.some((c) => c.id === id)).slice(0, 14);
    const dets = await Promise.all(ids.map((id) => provider.details(id).catch(() => null)));
    const live = dets.filter((d) => d && !d.closed && Number.isFinite(d.lat) && !notFamily(d) && communityOk(d, false))
      .map((d) => ({ name: latin(d.name), kind: d.kind || '', type: typeOf(d), cost: '', notes: [], src: '', id: d.id, address: latin(d.address), short: latin(d.short), phone: d.phone, lat: d.lat, lng: d.lng }))
      .filter((d) => !f.type || d.type !== (f.type === 'indoor' ? 'outdoor' : 'indoor'))
      // Parks only on the parks search: drop a store or office the map returned (owner, Dec 27).
      .filter((d) => !f.free || PARKISH.test(`${d.kind} ${d.name}`))
      .filter((d) => hav(lat, lng, d.lat, d.lng) <= 30);
    const all = [...cur, ...live].map((x) => ({ ...x, mi: Number.isFinite(x.lat) ? Math.round(hav(lat, lng, x.lat, x.lng) * 10) / 10 : null }));
    const firstCur = all.slice(0, cur.length);
    const rest = all.slice(cur.length).sort((a, b) => (a.mi ?? 99) - (b.mi ?? 99));
    return [...firstCur, ...rest].slice(0, 15);
  }

  async function load(s, ctx, back) {
    let list = ctx.store ? await ctx.store.get(cacheKey(s)).catch(() => null) : null;
    if (!list || !Array.isArray(list.items)) {
      const items = await find(s).catch(() => []);
      list = { items };
      if (ctx.store && items.length) await ctx.store.set(cacheKey(s), list, TTL).catch(() => {});
    }
    log('outings', { step: 'found', n: list.items.length });
    if (!list.items.length) return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(`I did not find ${FILTERS[s.of].name} near ${s.oln} on Google Maps. For the frum trip guides for this area, press 8. Or choose another kind. ${FILTER_PROMPT}`));
    const tested = list.items.filter((x) => x.src).length;
    const head = `I found ${list.items.length}. ${FILTERS[s.of].free ? 'Many are free, but call to check. ' : ''}`;
    return card({ ...s, d: 'outr', oi: 0 }, ctx, list, head);
  }
  async function getList(s, ctx) { return ctx.store ? ctx.store.get(cacheKey(s)).catch(() => null) : null; }

  function card(s, ctx, list, pre = '') {
    const it = list.items[s.oi];
    if (!it) return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(`That was the last one. ${FILTER_PROMPT}`));
    const kind = it.kind ? `, ${it.kind}` : '';
    const type = it.type === 'indoor' ? ', indoors' : it.type === 'outdoor' ? ', outdoors' : it.type === 'both' ? ', indoors and outdoors' : '';
    const far = Number.isFinite(it.mi) ? ` ${aboutMi(it.mi).replace(/^./, (x) => x.toUpperCase())} from ${s.oln}, in a straight line.` : '';
    const cost = it.guide ? '' : it.cost === 'free' ? ' Free, says ' + it.src + '.' : it.cost === 'paid' ? ' There is a charge, says ' + it.src + '.' : '';
    const notes = it.notes && it.notes.length ? ` From ${it.src}: ${it.notes.slice(0, 3).join('; ')}.` : '';
    const where = it.short ? ` At ${it.short}.` : '';
    const ph = it.phone ? ` Phone: ${slowPhone(it.phone)}.` : ' I do not have a phone number for it.';
    const notes1 = it.notes && it.notes.length ? ` From ${it.src}: ${it.notes[0]}.` : it.guide ? ` It is in ${it.src}. For what the guide says about it, press 9.` : '';
    return ctx.menu(s, `${pre}${s.oi + 1} of ${list.items.length}. ${it.name}${kind}${type}.${far}${cost}${notes1}${it.phone ? '' : ' I do not have a phone number for it.'} ${CARD_SHORT}`, { timeout: 8 });
  }

  // The nearest kosher food and shul to an outing, from Google Maps.
  const FOOD_MI = 15;
  const SHUL_MI = 12;
  async function nearestFrum(it, ctx) {
    const k = `outnear:${Number(it.lat).toFixed(3)},${Number(it.lng).toFixed(3)}`;
    const hit = ctx.store ? await ctx.store.get(k).catch(() => null) : null;
    if (hit && hit.done) return hit;
    const near = { lat: it.lat, lng: it.lng, radius: 20000, byDistance: true, max: 4 };
    const [f, sh] = await Promise.all([provider.search('kosher restaurant', near).catch(() => []), provider.search('synagogue', near).catch(() => [])]);
    const [fd, sd] = await Promise.all([Promise.all(f.map((id) => provider.details(id).catch(() => null))), Promise.all(sh.map((id) => provider.details(id).catch(() => null)))]);
    // Google can return far-away places: kosher food within 15 miles, a shul within 12.
    const pick = (arr, ok, maxMi) => arr.filter((d) => d && !d.closed && Number.isFinite(d.lat) && /\p{Script=Latin}/u.test(d.name || '') && ok(d)).map((d) => ({ name: latin(d.name), phone: d.phone || '', mi: Math.round(hav(it.lat, it.lng, d.lat, d.lng) * 10) / 10 })).filter((d) => d.mi <= maxMi).sort((a, b) => a.mi - b.mi)[0] || null;
    const out = { food: pick(fd, (d) => /\bkosher\b/i.test(`${d.name} ${d.kind}`) || communityOk(d, true), FOOD_MI), shul: pick(sd, (d) => SHUL.test(`${d.name} ${d.kind}`) && !/reform|reconstructionist|conservative|messianic|humanistic|\btemple\b/i.test(`${d.name} ${d.kind}`), SHUL_MI), done: true };
    if (ctx.store && !require('./net').wasSlow()) await ctx.store.set(k, out, 7 * 24 * 3600).catch(() => {});
    return out;
  }

  async function cardKey(s, k, ctx, back, hooks) {
    const list = await getList(s, ctx);
    if (!list || !list.items || !list.items[s.oi]) return start(s, ctx, { lat: s.ola, lng: s.olo, label: s.oln }, 'That list expired. ');
    const it = list.items[s.oi];
    switch (k) {
      case '4': return s.oi + 1 < list.items.length ? card({ ...s, oi: s.oi + 1 }, ctx, list) : ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(`That was the last one. ${FILTER_PROMPT}`));
      case '6': return s.oi > 0 ? card({ ...s, oi: s.oi - 1 }, ctx, list) : card(s, ctx, list, 'This is the first one. ');
      case '5': return card(s, ctx, list);
      case '2': return ctx.menu(s, `${it.name}. ${it.address ? it.address.replace(/,?\s*(USA|United States)$/i, '') : 'I do not have its address'}. ${it.phone ? `The phone number is ${slowPhone(it.phone)}. Again: ${slowPhone(it.phone)}.` : 'I do not have a phone number for it.'} ${CARD_SHORT}`, { timeout: 10 });
      case '1':
        if (!it.id || !hooks.directionsTo) return ctx.menu(s, `I cannot get directions to this one. ${CARD_KEYS}`);
        return hooks.directionsTo(s, ctx, it.id, it.name);
      case '3': {
        if (!Number.isFinite(it.lat)) return ctx.menu(s, `I do not know where it is. ${CARD_KEYS}`);
        const n = await nearestFrum(it, ctx);
        ctx.log('outings', { step: 'near-frum' });
        const food = n.food ? `The nearest kosher food I found on Google Maps is ${n.food.name}, ${aboutMi(n.food.mi)} from it${n.food.phone ? `, phone ${slowPhone(n.food.phone)}` : ''}. Check the hechsher.` : 'I did not find kosher food within 15 miles of it on Google Maps. Bring food along.';
        const shul = n.shul ? ` The nearest shul is ${n.shul.name}, ${aboutMi(n.shul.mi)} from it${n.shul.phone ? `, phone ${slowPhone(n.shul.phone)}` : ''}.` : ' I did not find a shul within about 12 miles of it on Google Maps.';
        return ctx.menu(s, `${food}${shul} ${CARD_SHORT}`, { timeout: 10 });
      }
      case '7': {
        const num = usNum(it.phone);
        if (!num) return ctx.menu(s, `${it.phone ? 'I can only connect calls to numbers in the United States. ' : 'I do not have a phone number for it. '}${CARD_KEYS}`);
        if (!ctx.connect) return ctx.menu(s, `Connecting calls is turned off on your website, in Settings. ${CARD_KEYS}`);
        return ctx.connect({ ...s }, num, it.name) || ctx.menu(s, `I cannot call that number from here. ${CARD_KEYS}`);
      }
      case '8': return guides(s, ctx);
      case '9': {
        const g = it.guide;
        if (!g) return ctx.menu(s, `I do not have trip guide notes for this one. ${CARD_SHORT}`);
        const say = (x) => String(x || '').replace(/–/g, ' to ').replace(/\s+/g, ' ').trim().replace(/[.;,]$/, '');
        const parts = [`${it.src} says:`];
        if (g.details) parts.push(`${say(g.details)}.`);
        if (g.ages) parts.push(`Ages: ${say(g.ages)}.`);
        if (g.price) parts.push(`Price, as printed in ${g.year}: ${say(g.price)}.`);
        if (g.hours) parts.push(`Hours, as printed in ${g.year}: ${say(g.hours)}.`);
        if (g.drive) parts.push(`Driving time from Lakewood: ${say(g.drive)}.`);
        if (g.drive3) parts.push(`Driving time: ${say(g.drive3)}.`);
        parts.push('Prices and hours change, so call before you go.');
        ctx.log('outings', { step: 'guide-notes' });
        return ctx.menu(s, `${parts.join(' ')} ${CARD_SHORT}`, { timeout: 10 });
      }
      case '*': return ctx.menu({ ...s, d: 'outf', oi: undefined, pg: 0 }, paged(FILTER_PROMPT));
      default: return card(s, ctx, list, 'That key is not an option. ');
    }
  }

  function guides(s, ctx, pre = '') {
    const g = guidesFor(Number(s.ola), Number(s.olo));
    const names = g.map((x) => x.name).join(', ');
    return ctx.menu({ ...s, d: 'outg' }, `${pre}Frum family trip guides for ${s.oln}: ${names}. To have the links emailed to you, press 1. To hear what each one has, press 2. To go back, press star.`, { timeout: 8 });
  }
  async function guidesKey(s, k, ctx, hooks) {
    const g = guidesFor(Number(s.ola), Number(s.olo));
    if (k === '2') return ctx.menu(s, `${g.slice(0, 4).map((x) => `${x.name}: ${String(x.covers).split(',').slice(0, 3).join(',')}.`).join(' ')} To have the links emailed, press 1. To go back, press star.`, { timeout: 8 });
    if (k === '1') {
      const to = (hooks.emailTo && hooks.emailTo()) || [];
      if (!to.length && hooks.addEmail) return hooks.addEmail(s, 'No one with an email address is in your address book yet. ', true);
      if (!to.length || !hooks.sendEmail) return guides(s, ctx, 'No one with an email address is in your address book yet. Add yourself on your website, under Settings. ');
      try {
        await hooks.sendEmail(to[0].email, `Family trip guides near ${s.oln}`, g.map((x) => `${x.name}: ${x.url}\n  ${x.covers}`).join('\n\n'));
        ctx.log('outings', { step: 'guides-email' });
        return guides(s, ctx, `Sent to ${to[0].name}. `);
      } catch { return guides(s, ctx, 'Sorry, the email did not go through. '); }
    }
    if (Number.isFinite(s.oi)) { const list = await getList(s, ctx); if (list && list.items[s.oi]) return card({ ...s, d: 'outr' }, ctx, list); }
    return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(FILTER_PROMPT));
  }

  // Routing, for maps.js (s.s === 'dir', s.d starting with 'out').
  async function key(s, k, ctx, back, hooks) {
    switch (s.d) {
      case 'outreg': return regionKey(s, k, ctx, back);
      case 'outf': return k === '8' ? guides(s, ctx) : filterKey(s, k, ctx, back);
      case 'outr': return cardKey(s, k, ctx, back, hooks);
      case 'outg': return guidesKey(s, k, ctx, hooks);
      default: return back(s);
    }
  }
  async function render(s, opt, ctx, back) {
    switch (s.d) {
      case 'outload': return load(s, ctx, back);
      case 'outreg': return ctx.menu({ ...s, pg: 0 }, paged((opt.help ? 'Help. ' : '') + regionPrompt(s.oreg)));
      case 'outr': { const list = await getList(s, ctx); if (opt.help && list && list.items[s.oi]) return ctx.menu(s, `Help. ${CARD_KEYS}`, { timeout: 8 }); return list && list.items[s.oi] ? card(s, ctx, list) : ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(FILTER_PROMPT)); }
      case 'outg': return guides(s, ctx, opt.help ? 'Help. ' : '');
      default: return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged((opt.help ? 'Help. I find family outings on Google Maps, and frum trip guides for the area. ' : '') + FILTER_PROMPT));
    }
  }
  return { start, key, render };
}

module.exports = { createOutings, guidesFor, curatedNear, slowPhone, FILTERS, REGIONS, regionOf, TRIPS };
