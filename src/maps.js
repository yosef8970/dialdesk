'use strict';
const { paged } = require('./paged');
// Maps over the phone (main menu key 2), keypad first with an optional
// voice key. Every answer starts with a short summary; details are one key
// away. Places are typed as a 5-digit ZIP code, a business's 10-digit phone
// number, or a saved place number. Press 8 to say a place instead (Twilio
// speech recognition, about 2 cents each time; only when pressed).
//
// Session tokens hold references, not addresses: 'z11230' (ZIP),
// 's2' (saved place 2), 'p<placeId>' (Google place).
//
// s.s === 'dir', sub-step s.d:
//   menu   maps menu            pick   choose a place (purpose s.pp)
//   voice  say a place          vpick  choose between spoken matches
//   cat    what to find nearby  catv   say what to find
//   biz    a place's card       mode   how to travel
//   sum    route summary        step   turn by turn

const { lookupZip, sayDigits } = require('./zips');
const decency = require('./decency');
const { badText, badName, badPlace } = decency;

const MODES = { 1: 'driving', 2: 'walking', 3: 'transit', 4: 'bicycling' };
const MODE_NAMES = { driving: 'Driving', walking: 'Walking', transit: 'By bus or train', bicycling: 'By bike' };
// For "I could not find a ... route".
const ROUTE_NAMES = { driving: 'driving', walking: 'walking', transit: 'bus or train', bicycling: 'bike' };
const MODE_PROMPT = 'For driving, press 1. For walking, press 2. For bus or train, press 3. For bike, press 4.';
// Find nearby: after the place, "What are you looking for?" first. Press 1
// for this list. Each is one or more Google Maps searches.
const CATS = {
  1: { name: 'kosher food and restaurants', term: 'restaurant' },
  2: { name: 'kosher groceries and bakeries', qs: ['kosher grocery store', 'kosher bakery'], kosher: true },
  3: { name: 'shuls and minyanim', minyan: true },
  4: { name: 'family activities and outings', outings: true },
  5: { name: 'parks, playgrounds and zoos', qs: ['park', 'playground', 'zoo'] },
  6: { name: 'urgent care, pharmacies and essentials', qs: ['urgent care', 'pharmacy', 'grocery store'], close: true },
  7: { name: 'gas stations, parking and rest stops', qs: ['gas station', 'parking', 'rest area'], close: true },
  8: { name: 'hotels and places to stay', qs: ['hotel'] },
};
const CAT_PROMPT = 'For kosher food and restaurants, press 1. For kosher groceries and bakeries, press 2. For shuls and minyanim, press 3. For family activities and outings, press 4. For parks, playgrounds and zoos, press 5. For urgent care, pharmacies and essentials, press 6. For gas, parking and rest stops, press 7. For hotels, press 8. To say what you are looking for, press 9. To go back, press star.';
const WHAT_OPTS = { input: 'dtmf speech', numDigits: 1, timeout: 7, speechTimeout: 'auto', hints: 'kosher restaurant, kosher pizza, grocery, bakery, shul, minyan, things to do, park, zoo, museum, pharmacy, urgent care, gas station, parking, hotel' };
const SHOP_CATS = { 1: 'grocery store', 2: 'pharmacy', 3: 'Walmart', 4: 'Target', 5: 'dollar store', 6: 'hardware store', 7: 'clothing store' };
const SHOP_PROMPT = 'Which store? For a grocery, press 1. For a pharmacy, press 2. For Walmart, press 3. For Target, press 4. For a dollar store, press 5. For hardware, press 6. For clothing, press 7. To say a store name, press 8. To go back, press star.';
const MENU_PROMPT = 'Maps. For directions, press 1. To find places nearby, like gas, a pharmacy or food, press 2. To look up a business by its phone number, press 3. For your saved trip, press 4. To go back, press star.';
const DISCLAIMER = 'These are planned directions. I will not know if you miss a turn.';
// At most 5 choices are said; 0 gives all of them.
const SUM_KEYS = 'For turn by turn directions, press 1. For another way to travel, press 2. To save this trip for your next call, press 8. For more choices, press 0. To go back, press star.';
const SUM_ALL = 'All choices. For turn by turn directions, press 1. For another way to travel, press 2. For the return trip, press 3. To repeat, press 5. To choose when you leave, press 7. To save this trip for your next call, press 8. To go back, press star.';
const TRIP_KEYS = 'When you have done this, press 1, and I will save your place for your next call. To hear more or fewer steps at a time, press 2. For the previous step, press 4. To repeat, press 5. To end this trip, press 9. For the main menu, press star.';
const ALERT_KEY = 'For a phone call if traffic changes on the way, press 3.';
const ALERT_OFF_KEY = 'To stop traffic calls for this trip, press 3.';
const TRIP_NEW = 'tripnew';
const TRIP_WATCH = 'tripw';
const TRIP_KEY = 'trip';
const TRIP_TTL = 3 * 24 * 3600;
const STEP_KEYS = 'For the next step, press 6. For the previous step, press 4. To repeat, press 5. To save this trip, press 8. To go back to the summary, press star.';
// Keys or voice (MENUS.md: no screen is keys only): a ZIP code or a phone
// number typed, or a place said.
const PICK_OPTS = { numDigits: 11, finishOnKey: '#', timeout: 10, input: 'dtmf speech', speechTimeout: 'auto' };
// 3 seconds of quiet before it stops listening, so a pause after the
// street does not cut off the town and state.
const VOICE_OPTS = { input: 'dtmf speech', numDigits: 1, timeout: 6, speechTimeout: 3 };
const TZ = 'America/New_York';
const PAGE = 5;
const MAX_NEAR = 15;
const FOOD = /\b(grocer|supermarket|food|bakery|bagel|pizza|restaurant|takeout|take out|butcher|meat|fish|deli|cafe|coffee|ice cream|candy|sushi|grill|dairy|caterer|catering)/i;
const CLOTHES = /\b(cloth|shoe|dress|suit|hat|wig|sheitel|children|kids|boys|girls|men's|women's|baby|outlet|fashion|tailor)/i;
// What to search first for a category: kosher for food, Jewish for clothing.
// Places for an Orthodox Jewish family. Food places that serve meals
// (restaurants, pizza, cafes, bakeries and the like) are listed only when
// they come up as kosher: Google does not list hechshers, so a place counts
// when "kosher" is in its name or type, or Google returns it for a kosher
// search, and it is not a known non-kosher chain or kind. Small clothing
// stores are listed only when they are Jewish or modest stores, or a big
// chain. Grocery stores, pharmacies and the rest are not filtered.
const MEALS = /\b(restaurant|pizza|pizzeria|cafe|caf\u00e9|coffee|bakery|bagel|deli|delicatessen|grill|steak|sushi|ice cream|frozen yogurt|donut|doughnut|diner|bistro|eatery|takeout|take out|caterer|catering|bar|pub|tavern|brewery|winery|burger|chicken|wings|taco|burrito|bbq|barbecue|seafood|sandwich|food court|meal|fast food|buffet|ramen|noodle|kitchen|shawarma|falafel)\b/i;
const NOT_KOSHER = /\b(kosher[- ]style|mcdonald|burger king|wendy|taco bell|kfc|kentucky fried|popeyes|chick-fil-a|subway|jersey mike|jimmy john|arby|sonic drive|white castle|five guys|shake shack|chipotle|panera|olive garden|red lobster|applebee|chili's|outback|texas roadhouse|longhorn|cracker barrel|ihop|denny|waffle house|buffalo wild|hooters|domino|pizza hut|papa john|little caesars|sbarro|panda express|p\.?f\.? chang|cheesecake factory|red robin|ruby tuesday|tgi friday|bob evans|golden corral|boston market|steak ?n ?shake|qdoba|moe's|jack in the box|carl's jr|hardee|culver|zaxby|wingstop|raising cane|el pollo|del taco|krystal|bojangles|church's|long john silver|captain d|crab|lobster|oyster|clam|shrimp|pork|bacon|ham|bbq|barbecue|smokehouse|steakhouse|brewery|tavern|pub|saloon|wine bar|sports bar|bar & grill|bar and grill|beer|taproom)\b/i;
const CLOTHING = /\b(clothing|clothes|boutique|apparel|fashion|shoe|footwear|dress|bridal|suit|tuxedo|menswear|womenswear|children'?s wear|baby store|outlet|tailor|hat shop|accessories store)\b/i;
// [name, lat, lng, miles]: large frum communities.
const JEWISH_CENTERS = [
  ['Lakewood NJ', 40.0821, -74.2097, 8], ['Jackson and Toms River NJ', 40.06, -74.28, 6], ['Monsey and Spring Valley NY', 41.111, -74.068, 6],
  ['Kiryas Joel NY', 41.342, -74.168, 4], ['Borough Park', 40.634, -73.996, 3], ['Williamsburg', 40.708, -73.957, 2.5], ['Flatbush and Midwood', 40.62, -73.96, 3],
  ['Crown Heights', 40.668, -73.944, 2], ['Five Towns and Far Rockaway', 40.62, -73.74, 4], ['Passaic and Clifton NJ', 40.857, -74.128, 3], ['Teaneck and Bergenfield NJ', 40.89, -74.01, 3.5],
  ['Kew Gardens Hills', 40.73, -73.82, 2.5], ['Staten Island Willowbrook', 40.6, -74.14, 3], ['Highland Park and Edison NJ', 40.5, -74.42, 3],
  ['Baltimore Park Heights', 39.36, -76.69, 4], ['Silver Spring MD', 39.03, -77.05, 3], ['Cleveland Heights OH', 41.5, -81.56, 3], ['Chicago West Rogers Park', 42.0, -87.7, 3],
  ['Detroit Oak Park MI', 42.46, -83.18, 3], ['Miami Beach FL', 25.82, -80.13, 5], ['Boca Raton FL', 26.36, -80.13, 5], ['Los Angeles Pico Robertson and Hancock Park', 34.06, -118.37, 4],
  ['Waterbury CT', 41.56, -73.05, 3], ['Scranton PA', 41.41, -75.66, 3], ['Philadelphia Bala Cynwyd', 40.0, -75.23, 3], ['Toronto Bathurst', 43.74, -79.44, 4],
  ['Montreal Outremont', 45.52, -73.61, 3], ['London Stamford Hill', 51.57, -0.07, 3], ['Golders Green and Hendon', 51.58, -0.21, 3], ['Manchester Broughton', 53.51, -2.26, 3],
  ['Antwerp', 51.21, 4.42, 2], ['Jerusalem', 31.78, 35.21, 8], ['Bnei Brak', 32.08, 34.83, 3], ['Beit Shemesh', 31.73, 34.99, 4],
];
const JEWISH_STORE = /\b(kosher|jewish|judaica|sefarim|seforim|yeshiva|heimish|haimish|frum|tznius|tzniut|tzanua|modest|modesty|sheitel|shaitel|wigs?|kallah|chassidish|chasidish|shabbos|shabbat|yom tov|hebrew|israel|mazel|mazal|chai|shalom|simcha|bais|beis|beth|lubavitch|bobov|satmar|vizhnitz|belz|ger|borsalino|kapote|bekishe|talis|tallis|tefillin|mitzvah)\b/i;
const CHAINS = /\b(walmart|target|kohl'?s|macy'?s|jcpenney|jc penney|marshalls|t\.?j\.? ?maxx|tj maxx|homegoods|ross|burlington|old navy|gap|h&m|h & m|zara|uniqlo|primark|children'?s place|carter'?s|oshkosh|gymboree|janie and jack|nordstrom|dillard'?s|saks|bloomingdale'?s|lord & taylor|century 21|neiman marcus|belk|boscov'?s|bealls|sears|dsw|famous footwear|payless|foot locker|skechers|nike|adidas|new balance|clarks|stride rite|rack room|shoe carnival|men'?s wearhouse|jos\.? a\.? bank|brooks brothers|banana republic|j\.? ?crew|ann taylor|loft|talbots|chico'?s|lands'? end|ll ?bean|l\.l\. bean|express|forever 21|citi trends|rainbow|gabe'?s|five below|costco|bj'?s|sam'?s club|amazon|dick'?s|academy sports|bob'?s stores|sierra|off ?5th|nordstrom rack|columbia|north face|timberland|ugg|crocs|aldo|steve madden|vans|converse|polo|ralph lauren|tommy hilfiger|calvin klein|levi'?s|lacoste|hanes|jockey|torrid|lane bryant|catherines|dress barn|cato|maurices|christopher & banks|justice|abercrombie kids)\b/i;

function isMealPlace(d) { return MEALS.test(`${d.kind || ''} ${d.name || ''}`) && !/\b(grocery|supermarket|market|pharmacy|drug ?store|gas station)\b/i.test(d.kind || ''); }
function isClothingStore(d) { return CLOTHING.test(`${d.kind || ''} ${d.name || ''}`) && !/\b(department store|discount store|warehouse store|supercenter|superstore)\b/i.test(d.kind || ''); }
// fromPref: Google returned it for the kosher or Jewish search.
function communityOk(d, fromPref) {
  if (!d) return false;
  const both = `${d.name || ''} ${d.kind || ''}`;
  if (isMealPlace(d)) {
    if (NOT_KOSHER.test(both) && !/\bkosher\b(?![- ]style)/i.test(d.name || '')) return false;
    return /\bkosher\b/i.test(both) || !!fromPref;
  }
  if (isClothingStore(d)) return CHAINS.test(d.name || '') || JEWISH_STORE.test(both) || !!fromPref;
  return true;
}

function preferred(term) {
  const t = String(term || '');
  if (/\b(kosher|jewish|judaica)\b/i.test(t)) return '';
  if (FOOD.test(t)) return 'kosher ' + t;
  if (CLOTHES.test(t)) return 'Jewish ' + t;
  return '';
}

function createMaps({ provider: rawProvider, places = [], log = () => {}, now = () => Date.now() }) {
  // Every place search passes the decency filter (src/decency.js): an
  // indecent search finds nothing, and indecent places are dropped. The
  // details are cached, so checking them costs nothing extra later.
  const provider = { ...rawProvider };
  if (rawProvider.search && rawProvider.details) {
    provider.search = async (text, opt) => {
      if (badText(text) || badName(text)) { log('decency', { what: 'search' }); return []; }
      const ids = await rawProvider.search(text, opt);
      const ok = await Promise.all(ids.map((id) => rawProvider.details(id).then((d) => !badPlace(d), () => true)));
      const out = ids.filter((_, i) => ok[i]);
      if (out.length < ids.length) log('decency', { what: 'place', dropped: ids.length - out.length });
      return out;
    };
  }
  const saved = places.filter((p) => p && p.name && p.address).slice(0, 7);
  const outings = require('./outings').createOutings({ provider, log, communityOk });
  const outHooks = (ctx) => ({ directionsTo, emailTo: ctx.emailTo, sendEmail: ctx.sendEmail, addEmail: ctx.addEmail });
  // Outings from Trips go back to Trips; from Places nearby, to that.
  const outBack = (ctx) => (s) => (s.ot && ctx.trips ? ctx.trips(fresh(s, {})) : s.ctr ? whatPrompt({ ...s, d: 'what' }, ctx) : start(fresh(s, {}), ctx));

  // ---------- places ----------
  async function resolve(ref) {
    if (!ref) return null;
    const kind = ref[0];
    const v = ref.slice(1);
    if (kind === 'z') {
      const z = lookupZip(v);
      return z && { label: `ZIP code ${sayDigits(z.zip)}, ${z.city}`, q: `${z.city}, ${z.state} ${z.zip}`, lat: z.lat, lng: z.lon };
    }
    if (kind === 's') {
      const p = saved[Number(v) - 1];
      return p && { label: clean(p.name), q: p.address };
    }
    if (kind === 'h') {
      const [lat, lng] = v.split(',').map(Number);
      return Number.isFinite(lat) ? { label: 'home', q: { lat, lng }, lat, lng } : null;
    }
    if (kind === 'p') {
      const d = await provider.details(v);
      // A street address is read with its town and state.
      const full = String(d.address || '').replace(/,?\s*(USA|United States)$/i, '').replace(/\s+\d{5}(-\d{4})?$/, '');
      const label = /^\d/.test(String(d.name || '')) && full ? full : d.name;
      return { label: clean(label), q: d.address || d.name, lat: d.lat, lng: d.lng, det: d };
    }
    return null;
  }

  async function center(ref) {
    const c = await resolve(ref);
    if (!c) return null;
    if (!Number.isFinite(c.lat)) {
      const g = (await provider.geocode(c.q))[0];
      if (g) { c.lat = g.lat; c.lng = g.lng; }
    }
    return c;
  }

  // ---------- menus ----------
  // s.cs === 1 marks the shopping version of "find nearby": its back key
  // returns to the shopping menu.
  function start(s, ctx) {
    if (s.cs && ctx.shop) return ctx.shop(fresh(s, { d: undefined, cs: undefined }));
    // Back from a maps screen: the Getting around menu (MENUS.md).
    if (ctx.around) return ctx.around(fresh(s, { d: undefined }));
    return ctx.menu(fresh(s, { d: 'menu' }), MENU_PROMPT);
  }
  const homeRef = (ctx) => { const c = ctx.cfg || {}; return Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng) ? `h${c.homeLat},${c.homeLng}` : undefined; };
  // Getting around, 1: from home, just say where to (MENUS.md).
  const DIR_PROMPT = 'Directions. Where do you want to go? Say the place or the address, like ShopRite in Lakewood. For your saved trip, press 1. To start from somewhere other than home, press 2. To go back, press star.';
  function startDir(s, ctx, pre = '') {
    if (!homeRef(ctx)) return pickPrompt(fresh(s, { pp: 'from' }), ctx, pre + 'Directions. ');
    return ctx.menu(fresh(s, { d: 'dirto' }), pre + DIR_PROMPT, WHAT_OPTS);
  }
  async function dirToKey(s, speech, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (k === '1') return (await getTrip(ctx)) ? tripSay(fresh(s, { d: 'trip' }), ctx) : startDir(s, ctx, 'You have no saved trip. To save one, get directions, then press 8. ');
    if (k === '2') return pickPrompt(fresh(s, { pp: 'from' }), ctx);
    if (!speech) return startDir(s, ctx, k ? 'That key is not an option. ' : 'I did not catch that. ');
    log('speech-used', {});
    return directionsSaid(s, ctx, speech);
  }
  // Getting around, 2: places nearby home (or a place first, with no home).
  function startNear(s, ctx) {
    const h = homeRef(ctx);
    if (!h) return pickPrompt(fresh(s, { pp: 'near', pn: 1 }), ctx, 'Places nearby. ');
    return whatPrompt(fresh(s, { ctr: h, pn: 1 }), ctx);
  }
  // Calls and contacts, 2, then 1: who a phone number belongs to.
  function startBiz(s, ctx) { return pickPrompt(fresh(s, { pp: 'biz' }), ctx, 'Who a number belongs to. '); }

  function startShop(s, ctx) {
    // With a home address: straight to the kinds of stores near home.
    const c = ctx.cfg || {};
    if (Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng)) return catPrompt(fresh(s, { cs: 1, ctr: `h${c.homeLat},${c.homeLng}` }), ctx, 'Stores near home. ');
    return ctx.menu({ ...fresh(s, { pp: 'near', cs: 1 }), d: 'pick' }, 'Stores near you. Say a town, or type your 5 digit ZIP code, then pound. To go back, press star.', PICK_OPTS);
  }

  function fresh(s, extra) {
    return { ...s, s: 'dir', pp: undefined, pn: undefined, f: undefined, fh: undefined, to: undefined, ctr: undefined, ot: undefined, ids: undefined, i: undefined, m: undefined, j: undefined, ...extra };
  }

  function savedText() {
    return saved.length ? ' Saved places: ' + saved.map((p, i) => `${clean(p.name)}, press ${i + 1} then pound.`).join(' ') : '';
  }

  function pickPrompt(s, ctx, pre = '') {
    const st = { ...s, s: 'dir', d: 'pick' };
    if (s.pp === 'biz') {
      return ctx.menu(st, `${pre}Say the business's name, or type its 10 digit phone number, then pound. To go back, press star.`, PICK_OPTS);
    }
    const ask = { from: 'Where are you starting from?', to: 'Where are you going?', near: 'Near which place?' }[s.pp] || 'Which place?';
    return ctx.menu(st, `${pre}${ask} Say a town, an address or a place, or type a 5 digit ZIP code, then pound.${savedText()} To go back, press star.`, PICK_OPTS);
  }

  function voicePrompt(s, ctx, d = 'voice') {
    log('speech-used', {});
    const what = d === 'catv' ? 'Say what you are looking for, like shoe store or post office.' : 'Say the address or the place name now.';
    return ctx.menu({ ...s, d }, what, VOICE_OPTS);
  }

  async function pickKey(s, k, ctx, speech) {
    if (k === '*') return start(s, ctx);
    // Said, not typed: the place search (the saved trip and trips have
    // their own keys in MENUS.md, 2 1 1 and 2 2 2).
    // With no home address, "my saved trip" (or 9, then pound) on "Where
    // are you starting from?" is the saved trip (MENUS.md, 2 1).
    if (s.pp === 'from' && (k === '9' || (!k && /\b(saved|my) trip\b/i.test(speech || '')))) {
      if (await getTrip(ctx)) return tripSay(fresh(s, { d: 'trip' }), ctx);
      return pickPrompt(s, ctx, 'You have no saved trip. To save one, get directions, then press 8. ');
    }
    if (!k && speech) { log('speech-used', {}); return voiceKey({ ...s, d: 'voice' }, speech, '', ctx); }
    if (/^[1-7]$/.test(k) && saved[Number(k) - 1] && s.pp !== 'biz') return gotPlace(s, 's' + k, ctx);
    if (/^\d{5}$/.test(k) && s.pp !== 'biz') {
      if (!lookupZip(k)) return pickPrompt(s, ctx, `I could not find ZIP code ${sayDigits(k)}. `);
      return gotPlace(s, 'z' + k, ctx);
    }
    if (/^1?\d{10}$/.test(k)) {
      const num = k.slice(-10);
      const ids = await provider.search('+1' + num, { max: 1 });
      log('maps-phone', { found: ids.length > 0 });
      if (!ids.length) return pickPrompt(s, ctx, `I could not find a business with the phone number ${sayPhone(num)}. `);
      return gotPlace(s, 'p' + ids[0], ctx);
    }
    return pickPrompt(s, ctx, s.pp === 'biz' ? 'A phone number has 10 digits. ' : 'That is not a ZIP code or a phone number. ');
  }

  async function voiceKey(s, speech, k, ctx) {
    if (k === '*') return pickPrompt(s, ctx);
    if (!speech) return pickPrompt(s, ctx, 'I did not catch that. ');
    // A saved place by name, even said in pieces ("shop rite"): its saved
    // address. A store chain is searched with its own spelling (tester 2c).
    const H = require('./heard');
    const mine = H.matchName(speech, saved, (p) => p.name);
    if (mine && s.pp !== 'biz') { log('maps-saved', { said: 1 }); return gotPlace(s, 's' + (saved.indexOf(mine) + 1), ctx); }
    speech = H.chainName(speech);
    const c = s.ctr ? await center(s.ctr) : null;
    // A street address: the careful address search, then the caller
    // confirms (never picked without asking).
    if (/^\d/.test(spokenNumbers(speech.trim()))) {
      const cf = ctx.cfg || {};
      const home = Number.isFinite(cf.homeLat) ? { lat: cf.homeLat, lng: cf.homeLng } : {};
      const a = await addressMatches(speech, c && Number.isFinite(c.lat) ? c : home, cf.homeName || '').catch(() => []);
      log('maps-address', { found: a.length });
      if (a.length) return vpickSay({ ...s, d: 'vpick', ids: a.map((x) => x.id) }, ctx);
    }
    let ids = await provider.search(speech.slice(0, 120), { lat: c?.lat, lng: c?.lng, max: 3 });
    // A place over 100 miles from the start is often a mishearing ("63
    // Horton Drive" in another state): look for a close match too, and let
    // the caller hear the towns and choose.
    let far = false;
    if (c && Number.isFinite(c.lat)) {
      const first = ids[0] ? await provider.details(ids[0]).catch(() => null) : null;
      far = !first || !Number.isFinite(first.lat) || miles(c.lat, c.lng, first.lat, first.lng) > 100;
      // A far place is fine when the caller said its town or state.
      if (far && first) {
        const parts = String(first.address || '').replace(/,?\s*(USA|United States)$/i, '').split(',').map((x) => x.trim().replace(/\s+\d{5}(-\d{4})?$/, ''));
        const town = (parts[parts.length - 2] || '').toLowerCase();
        const st = (parts[parts.length - 1] || '').toUpperCase();
        const said = speech.toLowerCase();
        if ((town && said.includes(town)) || (STATES[st] && said.includes(STATES[st])) || (STATES[st] && new RegExp(`\\b${st}\\b`, "i").test(speech))) far = false;
      }
      if (far && provider.autocomplete) {
        const tips = await provider.autocomplete(speech.slice(0, 120), { lat: c.lat, lng: c.lng }).catch(() => []);
        const close = tips.map((t) => t.id).filter(Boolean);
        if (close.length) ids = [...new Set([...close.slice(0, 2), ...ids])].slice(0, 3);
      }
    }
    log('maps-voice', { found: ids.length });
    if (!ids.length) return pickPrompt(s, ctx, 'I could not find that place. ');
    // A place by its name ("Kings Plaza"), found once and close by, is used
    // and said back; a street address is always confirmed first (above).
    if (ids.length === 1 && !far) return gotPlace(s, 'p' + ids[0], ctx);
    return vpickSay({ ...s, d: 'vpick', ids }, ctx);
  }

  // What was found is always said back, and the caller chooses it: one
  // place is "Is it ...? press 1", several are read with their towns.
  async function vpickSay(s, ctx) {
    const names = [];
    for (let i = 0; i < s.ids.length; i++) {
      const d = await provider.details(s.ids[i]);
      const addr = String(d.address || '').replace(/,?\s*(USA|United States)$/i, '').replace(/\s+\d{5}(-\d{4})?$/, '');
      names.push(/^\d/.test(String(d.name || '')) && addr ? sayAddress(addr) : `${clean(d.name)}, ${sayAddress(clean(d.short || addr))}`);
    }
    if (names.length === 1) return ctx.menu(s, `Is it ${names[0]}? To use it, press 1. To say it again, press 9. To go back, press star.`);
    return ctx.menu(s, `I found ${names.length} matches. ${names.map((n, i) => `${n}: press ${i + 1}.`).join(' ')} If none is right, press 9 to say it again.`);
  }

  async function vpickKey(s, k, ctx) {
    if (k === '9') return pickPrompt({ ...s, ids: undefined }, ctx);
    if (k === '*') return start(s, ctx);
    const id = (s.ids || [])[Number(k) - 1];
    if (!id) return ctx.menu(s, 'Choose a match by number, or press 9 to try again.');
    return gotPlace({ ...s, ids: undefined }, 'p' + id, ctx);
  }

  async function gotPlace(s, ref, ctx) {
    const st = { ...s, ids: undefined, i: undefined };
    switch (s.pp) {
      case 'near': return st.cs ? catPrompt({ ...st, ctr: ref }, ctx) : whatPrompt({ ...st, ctr: ref }, ctx);
      case 'biz': return bizSay({ ...st, d: 'biz', ids: [ref.slice(1)], i: 0, pp: undefined, fb: st.pp === 'biz' ? 1 : undefined }, ctx, '', ref[0] === 'p');
      case 'from': {
        const p = await resolve(ref);
        const next = { ...st, f: ref };
        if (!next.to) return pickPrompt({ ...next, pp: 'to' }, ctx, `Starting from ${p.label}. `);
        return modePrompt(next, ctx, `Starting from ${p.label}. `);
      }
      case 'to':
      default: {
        const p = await resolve(ref);
        const next = { ...st, to: ref };
        if (!next.f) return pickPrompt({ ...next, pp: 'from' }, ctx, `Going to ${p.label}. `);
        if (next.fh) return modePrompt(next, ctx, `From home to ${p.label}. To start somewhere else, press star. `);
        return modePrompt(next, ctx, `Going to ${p.label}. `);
      }
    }
  }

  // ---------- nearby ----------
  function catPrompt(s, ctx, pre = '', page = 0) {
    // The store list is long: 5 at a time (src/paged.js). The places list
    // uses 9 for "say what you are looking for", so it is said whole.
    return ctx.menu({ ...s, s: 'dir', d: 'cat', pp: undefined, pg: page }, s.cs ? paged(pre + SHOP_PROMPT, page) : pre + CAT_PROMPT);
  }

  async function catKey(s, k, ctx) {
    if (s.cs) {
      if (k === '*') return start(s, ctx);
      if (k === '8') return voicePrompt(s, ctx, 'catv');
      if (k === '9') return catPrompt(s, ctx, '', s.pg ? 0 : 1);
      if (!SHOP_CATS[k]) return catPrompt(s, ctx, 'That key is not an option. ');
      return findNearby(s, SHOP_CATS[k], ctx);
    }
    if (k === '*') return whatPrompt(s, ctx);
    if (k === '9') return voicePrompt(s, ctx, 'catv');
    if (!CATS[k]) return catPrompt(s, ctx, 'That key is not an option. ');
    return category(s, CATS[k], ctx);
  }

  // "What are you looking for near Lakewood?" Said, or 1 for the list.
  async function whatPrompt(s, ctx, pre = '') {
    const c = await center(s.ctr);
    if (!c || !Number.isFinite(c.lat)) return start(s, ctx);
    if (s.pn && c.label === 'home') return ctx.menu({ ...s, s: 'dir', d: 'what', pp: undefined, ids: undefined, i: undefined }, `${pre}Places nearby. What are you looking for? Say it, like gas, a pharmacy or kosher pizza. For the list, press 1. For trips, outings and things to do, press 2. To go back, press star.`, WHAT_OPTS);
    if (s.pn) return ctx.menu({ ...s, s: 'dir', d: 'what', pp: undefined, ids: undefined, i: undefined }, `${pre}Places near ${c.label}. What are you looking for? Say it, like gas, a pharmacy or kosher pizza. For the list, press 1. For trips, outings and things to do, press 2. To go back, press star.`, WHAT_OPTS);
    return ctx.menu({ ...s, s: 'dir', d: 'what', pp: undefined, ids: undefined, i: undefined }, `${pre}What are you looking for near ${c.label}? Say what you need, or press 1 to hear a list of options. To go back, press star.`, WHAT_OPTS);
  }
  async function whatKey(s, speech, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (k === '1') return catPrompt(s, ctx);
    if (k === '2' && s.pn) return ctx.trips ? ctx.trips(s) : category(s, CATS[4], ctx);
    if (!speech) return whatPrompt(s, ctx, k ? 'That key is not an option. ' : 'I did not catch that. ');
    // "mint cha" is Mincha, not a place called "mint cha".
    const t = require('./heard').fixHeard(speech.slice(0, 80));
    log('speech-used', {});
    if (/\b(shul|shuls|synagogue|minyan|minyanim|daven|davening|mincha|maariv|shacharis)\b/i.test(t)) return category(s, CATS[3], ctx);
    // Only a general ask opens the outings guide; a kind of place ("bowling
    // alley", "zoo", "museum") is searched for right away (tester, Dec 23).
    if (/^\s*(?:(?:some|good|fun|family|nice)\s+)*(things to do|outings?|trips?|day trips?|activities|attractions|family fun|chol hamoed( trips?)?|bein hazmanim( trips?)?|something (fun )?(to do|for the kids)|for the kids|places? to (go|take the kids))(\s+(for the (kids|family)|with the (kids|family)|near(by| me)?|around here))*\s*$/i.test(t)) return category(s, CATS[4], ctx);
    if (/^\s*(kosher )?(food|restaurants?|something to eat|eat)\s*$/i.test(t)) return category(s, CATS[1], ctx);
    if (/\b(hotel|motel|place to stay|lodging|somewhere to sleep)\b/i.test(t)) return category(s, CATS[8], ctx);
    return findNearby(s, t, ctx);
  }
  async function category(s, cat, ctx) {
    const c = await center(s.ctr);
    if (!c || !Number.isFinite(c.lat)) return start(s, ctx);
    if (cat.minyan) {
      if (!ctx.minyanAt) return catPrompt(s, ctx, 'The minyan finder is not available right now. ');
      return ctx.minyanAt(s, { lat: c.lat, lng: c.lng, label: c.label });
    }
    if (cat.outings) return outings.start(s, ctx, { lat: c.lat, lng: c.lng, label: c.label });
    if (cat.term) return findNearby(s, cat.term, ctx);
    return findMulti(s, cat, c, ctx);
  }
  // Several searches at once; the list of place ids is kept 7 days per
  // place and category (Google allows keeping place ids), so a second call
  // only reads the details.
  async function findMulti(s, cat, c, ctx) {
    const ck = `near:${c.lat.toFixed(2)},${c.lng.toFixed(2)}:${cat.qs.join('|')}`;
    let cand = ctx.store ? await ctx.store.get(ck).catch(() => null) : null;
    cand = cand && Array.isArray(cand.ids) ? cand.ids : null;
    if (!cand) {
      const found = await Promise.all(cat.qs.map((q) => provider.search(q, { lat: c.lat, lng: c.lng, radius: 15000, byDistance: !!cat.close, max: cat.qs.length > 1 ? 5 : 8 }).catch(() => [])));
      cand = [...new Set(found.flat())].slice(0, 16);
      if (ctx.store && cand.length) await ctx.store.set(ck, { ids: cand }, 7 * 24 * 3600).catch(() => {});
    }
    const dets = await Promise.all(cand.map((id) => provider.details(id).catch(() => null)));
    const ok = cand.map((id, i) => ({ id, d: dets[i] })).filter((x) => x.d && !x.d.closed && communityOk(x.d, !!cat.kosher));
    if (Number.isFinite(c.lat)) ok.sort((a, b) => (Number.isFinite(a.d.lat) ? miles(c.lat, c.lng, a.d.lat, a.d.lng) : 99) - (Number.isFinite(b.d.lat) ? miles(c.lat, c.lng, b.d.lat, b.d.lng) : 99));
    const ids = ok.map((x) => x.id).slice(0, MAX_NEAR);
    log('maps-nearby', { found: ids.length, cat: cat.qs[0] });
    if (!ids.length) return whatPrompt(s, ctx, `I did not find ${cat.name} near ${c.label}. `);
    return bizSay({ ...s, d: 'biz', ids, i: 0 }, ctx, `I found ${ids.length} ${cat.name} near ${c.label}. Closest first. `);
  }

  // "directions to Walmart" said out loud: the place said is the
  // destination, and the trip starts from home when home is set.
  async function directionsSaid(s, ctx, place) {
    const c = ctx.cfg || {};
    const home = Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng) ? `h${c.homeLat},${c.homeLng}` : undefined;
    return voiceKey(fresh(s, { pp: 'to', ctr: home, f: home, fh: home ? 1 : undefined }), String(place).slice(0, 120), '', ctx);
  }

  // "pizza near me" said at the start: what was said, near home.
  async function nearbySaid(s, ctx, what) {
    const c = ctx.cfg || {};
    if (!Number.isFinite(c.homeLat) || !Number.isFinite(c.homeLng)) return null;
    // "Help me find a store in Midwood": no kind of store yet, so ask (night tests).
    const gen = String(what).toLowerCase().match(/^(?:a |an |any |some )?(store|stores|shop|shops|place|places|business|businesses)(?: (?:in|near|around|by) ([a-z0-9' ]{2,40}))?$/);
    if (gen) { const where = gen[2] ? ` in ${clean(gen[2])}` : ''; return ctx.menu({ ...fresh(s, { ctr: `h${c.homeLat},${c.homeLng}` }), s: 'dir', d: 'what' }, `What kind of ${gen[1].replace(/s$/, '').replace(/^place$/, 'place').replace(/^busines$/, 'business')}${where}? Say it, like a pharmacy, a bakery or a supermarket. For the list, press 1. To go back, press star.`, WHAT_OPTS); }
    // "Pharmacy in Airmont": centered on that town, not home (owner, item 5c).
    const tw = String(what).toLowerCase().match(/^(.{3,50}?) (?:in|near|around|by) ([a-z' .]{3,30})$/);
    if (tw && !/^(?:me|here|home|my house)$/.test(tw[2].trim())) {
      const g = await provider.geocode(tw[2].trim(), { lat: c.homeLat, lng: c.homeLng }).then((r) => r && r[0]).catch(() => null);
      if (g && Number.isFinite(g.lat)) return whatKey(fresh(s, { ctr: `h${g.lat},${g.lng}`, ctn: clean(tw[2]).slice(0, 30) }), String(what).slice(0, 80), '', ctx);
    }
    return whatKey(fresh(s, { ctr: `h${c.homeLat},${c.homeLng}` }), String(what).slice(0, 80), '', ctx);
  }

  // Directions to a place found elsewhere (a shul, an outing): from home
  // when the home address is set, otherwise the caller says where from.
  function directionsTo(s, ctx, id, name) {
    const c = ctx.cfg || {};
    if (Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng)) return modePrompt(fresh(s, { to: 'p' + id, f: `h${c.homeLat},${c.homeLng}` }), ctx, `Directions from home to ${clean(name)}. `);
    return pickPrompt(fresh(s, { to: 'p' + id, pp: 'from' }), ctx, `Directions to ${clean(name)}. `);
  }

  // Shuls with a name, anywhere: [{ id, name, address, short, phone, website, lat, lng, kind }].
  // deep: in one town, also the name alone and as a shul or beis medrash
  // (many shtieblach are listed as "place of worship", or by name only).
  async function shulsNamed(text, near = {}) {
    const t = String(text || '').slice(0, 80);
    const q = `${t} synagogue`;
    const hasNear = Number.isFinite(near.lat) && Number.isFinite(near.lng);
    const at = hasNear ? { lat: near.lat, lng: near.lng, radius: near.radius || 50000 } : null;
    const [a, b, c, d] = await Promise.all([
      provider.search(q, { max: 10 }).catch(() => []),
      at ? provider.search(q, { ...at, max: 6 }).catch(() => []) : [],
      at && near.deep ? provider.search(`${t} shul`, { ...at, max: 6 }).catch(() => []) : [],
      at && near.deep ? provider.search(t, { ...at, max: 6 }).catch(() => []) : [],
    ]);
    const ids = [...new Set([...b, ...c, ...d, ...a])].slice(0, near.deep ? 18 : 12);
    const all = await Promise.all(ids.map((id) => provider.details(id).catch(() => null)));
    return all.filter((d) => d && !d.closed && Number.isFinite(d.lat)).map((d) => ({ id: d.id, name: clean(d.name).slice(0, 70), address: d.address || '', short: d.short || '', phone: d.phone || '', website: d.website || '', lat: d.lat, lng: d.lng, kind: d.kind || '' }));
  }

  // Every shul Google lists near a point, by name and address only (a few
  // cheap list searches, no details call for each one).
  // Every shul Google lists near a point. Stops waiting after ms and keeps
  // every page read by then (before, a slow page lost the whole list, and
  // a town like Lakewood came out as 19 shuls; December 22).
  async function shulsArea(lat, lng, radius = 15000, { ms = 5600 } = {}) {
    if (!rawProvider.searchLite) return [];
    const qs = ['synagogue', 'orthodox synagogue', 'shul', 'beis medrash', 'kollel', 'chabad house', 'jewish congregation', 'shtiebel'];
    const found = qs.map(() => []);
    let timer;
    await Promise.race([
      Promise.all(qs.map((q, i) => rawProvider.searchLite(q, { lat, lng, radius, pages: q === 'synagogue' || q === 'shul' || q === 'orthodox synagogue' ? 3 : 1, into: found[i] }).catch(() => []))),
      new Promise((r) => { timer = setTimeout(r, ms); }),
    ]);
    clearTimeout(timer);
    const seen = new Set();
    return found.flat().filter((d) => d.name && Number.isFinite(d.lat) && !seen.has(d.id) && seen.add(d.id) && !badName(d.name))
      .filter((d) => miles(lat, lng, d.lat, d.lng) <= radius / 1609 * 1.6)
      .map((d) => ({ ...d, name: clean(d.name).slice(0, 70) }));
  }

  // Food and clothing: kosher and Jewish stores first, then the best known
  // (most popular) ones, not just the closest little shop. Up to 15, read
  // 5 at a time with "more". Place-id searches are the cheapest Google call.
  async function findNearby(s, term, ctx) {
    let c = await center(s.ctr);
    if (!c || !Number.isFinite(c.lat)) return start(s, ctx);
    // "pharmacy in Airmont": search around Airmont, not around home
    // (tester, Dec 27). Only a town the map finds within about 300 miles.
    const inTown = String(term).match(/^(.{3,50}?) (?:in|near|around|by) ([a-z][a-z .'-]{2,40})$/i);
    if (inTown && !/^(me|here|home|my area|the area)$/i.test(inTown[2].trim())) {
      const g = (await provider.geocode(inTown[2].trim()).catch(() => []))[0];
      if (g && Number.isFinite(g.lat) && miles(c.lat, c.lng, g.lat, g.lng) <= 300) {
        c = { ...c, lat: g.lat, lng: g.lng, label: clean(inTown[2].trim()) };
        term = inTown[1].trim();
      }
    }
    const pref = preferred(term);
    const near = { lat: c.lat, lng: c.lng };
    const [first, rest] = await Promise.all([
      pref ? provider.search(pref, { ...near, radius: 15000, max: 10 }).catch(() => []) : [],
      provider.search(pref && MEALS.test(term) ? pref : term, { ...near, byDistance: !pref && !s.cs, max: pref || s.cs ? 10 : 5 }),
    ]);
    // Only places the family would use (see communityOk above).
    const prefSet = new Set(first);
    const cand = [...new Set([...first, ...rest])];
    const dets = await Promise.all(cand.map((id) => provider.details(id).catch(() => null)));
    // Asked for clothing: only real clothing or shoe stores, not a Judaica,
    // seforim or gift shop that Google returns for "Jewish clothing store".
    const wear = CLOTHES.test(term) || /^clothing store$/i.test(term);
    const fits = (d) => !wear || (d && (isClothingStore(d) || /\bdepartment store\b/i.test(d.kind || '')) && !/\b(judaica|sefarim|seforim|books?|gifts?|silver|furniture|toys?|party)\b/i.test(`${d.name || ''} ${d.kind || ''}`));
    const ids = cand.filter((id, i) => communityOk(dets[i], prefSet.has(id)) && fits(dets[i])).slice(0, MAX_NEAR);
    if (ids.length < cand.length) log('maps-nearby', { left_out: cand.length - ids.length });
    log('maps-nearby', { found: ids.length, pref: first.length });
    if (!ids.length) return whatPrompt(s, ctx, `I did not find ${clean(term)} near ${c.label}. `);
    // The order is kept (community places first) without announcing it.
    const how = pref || s.cs ? '' : 'Closest first. ';
    return bizSay({ ...s, d: 'biz', ids, i: 0 }, ctx, `I found ${ids.length} near ${c.label}. ${how}`);
  }

  // ---------- a place's card ----------
  function bizKeys(s, ctx) {
    const pageEnd = s.i % PAGE === PAGE - 1 && s.i + 1 < s.ids.length;
    const more = pageEnd ? ` For ${Math.min(PAGE, s.ids.length - s.i - 1)} more, press 6. For the previous one, press 4.` : s.ids.length > 1 ? ' For the next one, press 6. For the previous one, press 4.' : '';
    const call = ctx && ctx.connect ? ' To call them now, press 7.' : '';
    return `For the phone number, press 1. For the hours, press 2. For directions there, press 3.${call}${more} To repeat, press 5. To go back, press star.`;
  }

  async function bizSay(s, ctx, intro = '') {
    const d = await provider.details(s.ids[s.i]);
    const c = s.ctr ? await center(s.ctr) : null;
    const dist = c && Number.isFinite(c.lat) && Number.isFinite(d.lat) ? `${distance(c.lat, c.lng, d.lat, d.lng)} away, ` : '';
    const shown = Math.min(s.ids.length, (Math.floor(s.i / PAGE) + 1) * PAGE);
    const count = s.ids.length > 1 ? `${s.i + 1} of ${shown}. ` : '';
    const kind = d.kind ? `, ${clean(d.kind)}` : '';
    // Asked about hours: the answer first, then where it is (owner, Dec 27).
    if (s.hq && s.i === 0) {
      const ans = hoursAnswer(d, s.hq);
      const where = `It is ${dist}at ${clean(d.short)}. `;
      const others = s.ids.length > 1 ? `I found ${s.ids.length} places with that name. This is the closest. ` : '';
      return ctx.menu({ ...s, hq: undefined }, `${ans} ${where}${others}` + bizKeys(s, ctx));
    }
    const text = `${intro}${count}${clean(d.name)}${kind}. ${dist}at ${clean(d.short)}. ${openText(d)}${d.rating ? ` Rated ${d.rating.toFixed(1)} out of 5.` : ''} `;
    return ctx.menu(s, text + bizKeys(s, ctx));
  }

  async function bizKey(s, k, ctx) {
    const d = await provider.details(s.ids[s.i]);
    switch (k) {
      case '1':
        return ctx.menu(s, (d.phone ? `The phone number for ${clean(d.name)} is ${sayPhone(d.phone)}. Again: ${sayPhone(d.phone)}. ` : 'I do not have a phone number for this place. ') + bizKeys(s, ctx));
      case '2':
        return ctx.menu(s, (d.week.length ? `Hours for ${clean(d.name)}. ${weekHours(d.week)}. ` : 'I do not have hours for this place. ') + bizKeys(s, ctx));
      case '3':
        return pickPrompt(fresh(s, { to: 'p' + d.id, pp: 'from' }), ctx, `Directions to ${clean(d.name)}. `);
      case '7': {
        const r = ctx.connect && d.phone ? ctx.connect({ ...s }, d.phone, clean(d.name)) : null;
        if (r) return r;
        return ctx.menu(s, (ctx.connect ? 'I cannot call this place from here. ' : 'Connecting calls is turned off. ') + bizKeys(s, ctx));
      }
      case '6': return s.i + 1 < s.ids.length ? bizSay({ ...s, i: s.i + 1 }, ctx) : ctx.menu(s, 'That was the last one. ' + bizKeys(s, ctx));
      case '4': return s.i > 0 ? bizSay({ ...s, i: s.i - 1 }, ctx) : ctx.menu(s, 'This is the first one. ' + bizKeys(s, ctx));
      case '5': return bizSay(s, ctx);
      case '*': return s.ctr ? catPrompt({ ...s, ids: undefined, i: undefined }, ctx) : start(s, ctx);
      default: return ctx.menu(s, 'That key is not an option. ' + bizKeys(s, ctx));
    }
  }

  // ---------- directions ----------
  async function modePrompt(s, ctx, pre = '') {
    return ctx.menu({ ...s, s: 'dir', d: 'mode', pp: undefined }, pre + MODE_PROMPT + (s.fh ? '' : ' To go back, press star.'));
  }

  async function modeKey(s, k, ctx) {
    // Started from home by a spoken request: star starts somewhere else.
    if (k === '*' && s.fh && s.to) {
      const p = await resolve(s.to).catch(() => null);
      return pickPrompt({ ...s, f: undefined, fh: undefined, pp: 'from' }, ctx, p ? `Going to ${p.label}. ` : '');
    }
    if (k === '*') return start(s, ctx);
    if (!MODES[k]) return modePrompt(s, ctx, 'That key is not an option. ');
    return summary({ ...s, m: MODES[k] }, ctx);
  }

  async function routeFor(s) {
    const [f, t] = [await resolve(s.f), await resolve(s.to)];
    if (!f || !t) return { f, t, r: null };
    return { f, t, r: await provider.route(f.q, t.q, s.m, s.lv ? s.lv * 60000 : undefined) };
  }

  async function summary(s, ctx, pre = '') {
    const { f, t, r } = await routeFor(s);
    if (!f || !t) return start(s, ctx);
    log('maps-route', { mode: s.m, ok: Boolean(r && r.steps.length) });
    if (!r || !r.steps.length) return modePrompt(s, ctx, `${pre}I could not find a ${ROUTE_NAMES[s.m] || 'driving'} route from ${f.label} to ${t.label}. Try another way. `);
    const start = s.lv ? s.lv * 60000 : now();
    const arrive = clock(start + r.seconds * 1000);
    let text = `${pre}${MODE_NAMES[s.m]} to ${t.label}: about ${r.duration}, ${r.distance}`;
    if (r.via && s.m !== 'transit') text += `, mostly on ${clean(r.via)}`;
    text += '. ';
    if (s.m === 'driving' && r.extraTrafficMin !== null) text += r.extraTrafficMin >= 5 ? `Traffic is adding about ${r.extraTrafficMin} minutes. ` : 'Traffic is light. ';
    if (s.m === 'transit' && r.firstRide) {
      const at = r.firstRide.at ? ` at ${clock(Date.parse(r.firstRide.at))}` : '';
      text += `First, catch the ${clean(r.firstRide.line)}${r.firstRide.kind ? ' ' + clean(r.firstRide.kind).toLowerCase() : ''}${at} from ${clean(r.firstRide.stop)}. `;
    }
    text += s.lv ? `If you leave at ${clock(start)}${dayWord(start, now())}, you would arrive around ${arrive}. ` : `If you leave now, you would arrive around ${arrive}. `;
    return ctx.menu({ ...s, d: 'sum', j: undefined }, text + SUM_KEYS);
  }

  async function sumKey(s, k, ctx) {
    switch (k) {
      case '1': return stepSay({ ...s, d: 'step', j: 0 }, ctx, DISCLAIMER + ' ');
      case '2': return modePrompt(s, ctx);
      case '3': return summary({ ...s, f: s.to, to: s.f }, ctx, 'Return trip. ');
      case '5': return summary(s, ctx);
      case '7': return leavePrompt(s, ctx);
      case '8': return tripSave(s, ctx);
      case '*': return modePrompt(s, ctx);
      default: return ctx.menu(s, 'That key is not an option. ' + SUM_KEYS);
    }
  }

  async function stepSay(s, ctx, pre = '') {
    const { r } = await routeFor(s);
    if (!r || !r.steps.length) return start(s, ctx);
    const j = Math.max(0, Math.min(s.j || 0, r.steps.length - 1));
    const last = j === r.steps.length - 1 ? ' That is the last step.' : '';
    return ctx.menu({ ...s, j }, `${pre}Step ${j + 1} of ${r.steps.length}. ${clean(r.steps[j]).trim().replace(/[.!?]?$/, '.')}${last} ${STEP_KEYS}`);
  }

  async function stepKey(s, k, ctx) {
    const { r } = await routeFor(s);
    if (!r) return start(s, ctx);
    switch (k) {
      case '6': return s.j + 1 < r.steps.length ? stepSay({ ...s, j: s.j + 1 }, ctx) : stepSay(s, ctx, 'That was the last step. You have arrived. ');
      case '4': return s.j > 0 ? stepSay({ ...s, j: s.j - 1 }, ctx) : stepSay(s, ctx, 'This is the first step. ');
      case '5': return stepSay(s, ctx);
      case '8': return tripSave(s, ctx);
      case '*': return summary(s, ctx);
      default: return stepSay(s, ctx, 'That key is not an option. ');
    }
  }

  // ---------- leave later ----------
  // s.lv: the chosen start time, in minutes since 1970 (short for the URL).
  const LEAVE_OPTS = { numDigits: 4, finishOnKey: '#', timeout: 10 };
  function leavePrompt(s, ctx, pre = '') {
    return ctx.menu({ ...s, d: 'leave' }, pre + 'What time do you want to leave? Type the time, like 8 3 0 for 8 30, then pound. To leave now, press 9 then pound. To go back, press star.', LEAVE_OPTS);
  }
  async function leaveKey(s, k, ctx) {
    if (k === '*') return summary(s, ctx);
    if (k === '9') return summary({ ...s, lv: undefined }, ctx);
    const d = String(k).replace(/\D/g, '');
    if (!/^\d{3,4}$/.test(d)) return leavePrompt(s, ctx, 'Type 3 or 4 numbers, like 8 3 0 or 1 1 1 5. ');
    const h = Number(d.slice(0, -2));
    const m = Number(d.slice(-2));
    if (h > 23 || m > 59) return leavePrompt(s, ctx, 'That is not a time. ');
    if (h >= 13 || h === 0) return summary({ ...s, lv: Math.round(nextAt(h, m, now()) / 60000) }, ctx);
    return ctx.menu({ ...s, d: 'leaveap', lh: h * 100 + m }, `${h} ${m ? String(m).padStart(2, '0') : 'o clock'}. In the morning, press 1. In the afternoon or evening, press 2.`, { numDigits: 1, timeout: 8 });
  }
  async function leaveApKey(s, k, ctx) {
    if (k === '*') return leavePrompt(s, ctx);
    if (k !== '1' && k !== '2') return ctx.menu(s, 'In the morning, press 1. In the afternoon or evening, press 2.', { numDigits: 1, timeout: 8 });
    let h = Math.floor(s.lh / 100) % 12;
    if (k === '2') h += 12;
    return summary({ ...s, lh: undefined, lv: Math.round(nextAt(h, s.lh % 100, now()) / 60000) }, ctx);
  }

  // ---------- saved trip: your next direction on every call ----------
  // The trip's steps are saved once, so they stay the same from call to
  // call. j is the next step to do, n how many steps to hear each time.
  async function tripSave(s, ctx) {
    if (!ctx.store) return ctx.menu(s, 'Saving a trip is not set up on this line. ' + SUM_KEYS);
    const { f, t, r } = await routeFor(s);
    if (!r || !r.steps.length) return start(s, ctx);
    const trip = { to: t.label, from: f.label, m: s.m, steps: r.steps.slice(0, 80).map((x) => clean(x)), j: Math.max(0, s.d === 'step' ? s.j || 0 : 0), n: 1, lv: s.lv || 0, at: now() };
    // For traffic calls: where each step starts and how long it takes,
    // the places to route between, and the phone to call back.
    if (s.m === 'driving') {
      Object.assign(trip, { fq: f.q, dq: t.q, sec: r.seconds, via: clean(r.via || ''), secs: (r.stepSecs || []).slice(0, 80), loc: (r.stepLocs || []).slice(0, 80) });
      if (/^\+1\d{10}$/.test(ctx.from || '') && /^\+1\d{10}$/.test(ctx.line || '')) Object.assign(trip, { ph: ctx.from, ln: ctx.line });
    }
    await ctx.store.set(TRIP_KEY, trip, TRIP_TTL);
    await ctx.store.del(TRIP_WATCH).catch(() => {});
    await ctx.store.del(TRIP_NEW).catch(() => {});
    log('trip', { step: 'saved', steps: trip.steps.length });
    return tripSay(fresh(s, { d: 'trip' }), ctx, `Saved. Each time you call, I will start with your next direction to ${trip.to}. `, trip);
  }
  async function getTrip(ctx) {
    if (!ctx.store) return null;
    const t = await ctx.store.get(TRIP_KEY).catch(() => null);
    return t && Array.isArray(t.steps) && t.steps.length ? t : null;
  }
  async function tripSay(s, ctx, pre = '', trip) {
    trip = trip || await getTrip(ctx);
    if (!trip) return start(fresh(s, { d: 'menu' }), ctx);
    const j = Math.min(trip.j, trip.steps.length);
    if (j >= trip.steps.length) {
      await ctx.store.del(TRIP_KEY).catch(() => {});
      return ctx.menu(fresh(s, { d: 'menu' }), `${pre}That was the last step. You have arrived at ${trip.to}. The trip is finished. ` + MENU_PROMPT);
    }
    const n = Math.max(1, Math.min(9, trip.n || 1));
    const part = trip.steps.slice(j, j + n);
    const said = part.map((x, i) => `Step ${j + i + 1} of ${trip.steps.length}. ${String(x).trim().replace(/[.!?]?$/, '.')}`).join(' ');
    const last = j + part.length >= trip.steps.length ? ' That is the last step.' : '';
    const nw = trip.ph ? await ctx.store.get(TRIP_NEW).catch(() => null) : null;
    const offer = nw && Array.isArray(nw.steps) && nw.steps.length ? `Traffic changed. New directions from about where you should be now are ready. To switch to them, press 7. ` : '';
    const alert = trip.ph ? ' ' + (trip.al ? ALERT_OFF_KEY : ALERT_KEY) : '';
    return ctx.menu({ ...s, s: 'dir', d: 'trip' }, `${pre}${offer}${said}${last} ${TRIP_KEYS}${alert}`);
  }
  async function tripKey(s, k, ctx) {
    const trip = await getTrip(ctx);
    if (!trip) return start(fresh(s, { d: 'menu' }), ctx);
    const n = Math.max(1, Math.min(9, trip.n || 1));
    switch (k) {
      case '1': {
        const next = { ...trip, j: Math.min(trip.steps.length, trip.j + n) };
        await ctx.store.set(TRIP_KEY, next, TRIP_TTL);
        return tripSay(s, ctx, 'Saved. ', next);
      }
      case '2': return ctx.menu({ ...s, d: 'tripn' }, `You hear ${n} step${n === 1 ? '' : 's'} at a time. How many steps do you want to hear each time? Press 1 to 9.`, { numDigits: 1, timeout: 8 });
      case '4': {
        const back = { ...trip, j: Math.max(0, trip.j - 1) };
        await ctx.store.set(TRIP_KEY, back, TRIP_TTL);
        return tripSay(s, ctx, '', back);
      }
      case '5': return tripSay(s, ctx, `Trip to ${trip.to}. `, trip);
      case '3': {
        if (!trip.ph) return tripSay(s, ctx, trip.m === 'driving' ? 'Traffic calls need a trip saved from a regular phone number. ' : 'Traffic calls are for driving trips. ', trip);
        const next = { ...trip, al: trip.al ? 0 : 1 };
        await ctx.store.set(TRIP_KEY, next, TRIP_TTL);
        log('trip', { step: next.al ? 'alerts-on' : 'alerts-off' });
        return tripSay(s, ctx, next.al
          ? 'Traffic calls are on. If traffic would make you 10 or more minutes late, I call you, at most twice. '
          : 'Traffic calls are off for this trip. ', next);
      }
      case '7': {
        const nw = await ctx.store.get(TRIP_NEW).catch(() => null);
        if (!nw || !Array.isArray(nw.steps) || !nw.steps.length) return tripSay(s, ctx, 'That key is not an option. ', trip);
        const next = { ...trip, steps: nw.steps, secs: nw.secs || [], loc: nw.loc || [], via: nw.via || trip.via, j: 0 };
        await ctx.store.set(TRIP_KEY, next, TRIP_TTL);
        await ctx.store.del(TRIP_NEW).catch(() => {});
        log('trip', { step: 'rerouted' });
        return tripSay(s, ctx, 'Switched to the new directions. ', next);
      }
      case '9':
        await ctx.store.del(TRIP_KEY).catch(() => {});
        await ctx.store.del(TRIP_NEW).catch(() => {});
        log('trip', { step: 'ended' });
        return ctx.menu(fresh(s, { d: 'menu' }), 'The trip is ended. ' + MENU_PROMPT);
      case '*': return ctx.back(fresh(s, { d: undefined }));
      default: return tripSay(s, ctx, 'That key is not an option. ', trip);
    }
  }
  async function tripNKey(s, k, ctx) {
    const trip = await getTrip(ctx);
    if (!trip) return start(fresh(s, { d: 'menu' }), ctx);
    if (!/^[1-9]$/.test(k)) return tripSay({ ...s, d: 'trip' }, ctx, '', trip);
    const next = { ...trip, n: Number(k) };
    await ctx.store.set(TRIP_KEY, next, TRIP_TTL);
    // "8 steps at a time" with fewer steps left than that: just read them.
    const left = next.steps.length - Math.min(next.j || 0, next.steps.length);
    return tripSay({ ...s, d: 'trip' }, ctx, left >= Number(k) ? `Now ${k} step${k === '1' ? '' : 's'} at a time. ` : '', next);
  }
  // Used right after the PIN: the next direction of a saved trip, if any.
  async function tripStart(s, ctx) {
    const trip = await getTrip(ctx);
    if (!trip) return null;
    return tripSay(fresh(s, { d: 'trip' }), ctx, `You have a saved trip to ${trip.to}. `, trip);
  }

  // ---------- entry points used by ivr.js ----------
  async function key(s, k, speech, ctx) {
    // Who a number belongs to came from Calls and contacts: star goes back there.
    if (k === '*' && (s.pp === 'biz' || s.fb) && ctx.findBack) return ctx.findBack(s);
    switch (s.d) {
      case 'menu':
        if (k === '1') return pickPrompt(fresh(s, { pp: 'from' }), ctx, 'Directions. ');
        if (k === '2') return pickPrompt(fresh(s, { pp: 'near' }), ctx, 'Find nearby. ');
        if (k === '3') return pickPrompt(fresh(s, { pp: 'biz' }), ctx, 'Business lookup. ');
        if (k === '4') return (await getTrip(ctx)) ? tripSay(fresh(s, { d: 'trip' }), ctx) : ctx.menu(s, 'You have no saved trip. To save one, get directions, then press 8. ' + MENU_PROMPT);
        if (k === '*') return ctx.back(fresh(s, { d: undefined }));
        return ctx.menu(s, 'That key is not an option. ' + MENU_PROMPT);
      case 'pick': return pickKey(s, k, ctx, speech);
      case 'dirto': return dirToKey(s, speech, k, ctx);
      case 'voice': return voiceKey(s, speech, k, ctx);
      case 'vpick': return vpickKey(s, k, ctx);
      case 'cat': return catKey(s, k, ctx);
      case 'what': return whatKey(s, speech, k, ctx);
      case 'outf': case 'outr': case 'outg': case 'outreg': return outings.key(s, k, ctx, outBack(ctx), outHooks(ctx));
      case 'catv':
        if (k === '*' || !speech) return catPrompt(s, ctx, speech ? '' : 'I did not catch that. ');
        return findNearby(s, speech.slice(0, 80), ctx);
      case 'biz': return bizKey(s, k, ctx);
      case 'mode': return modeKey(s, k, ctx);
      case 'sum': return sumKey(s, k, ctx);
      case 'step': return stepKey(s, k, ctx);
      case 'leave': return leaveKey(s, k, ctx);
      case 'leaveap': return leaveApKey(s, k, ctx);
      case 'trip': return tripKey(s, k, ctx);
      case 'tripn': return tripNKey(s, k, ctx);
      default: return start(s, ctx);
    }
  }

  async function render(s, opt, ctx) {
    const help = opt.help ? 'Help. ' : '';
    switch (s.d) {
      case 'dirto': return startDir(s, ctx, help ? 'Help. ' : '');
      case 'pick': return pickPrompt(s, ctx, help);
      case 'voice': case 'catv': return pickPrompt({ ...s, pp: s.d === 'catv' ? 'near' : s.pp }, ctx, 'I did not catch that. ');
      case 'vpick': return vpickSay(s, ctx);
      case 'cat': return catPrompt(s, ctx, help);
      case 'what': return whatPrompt(s, ctx, help);
      case 'outf': case 'outr': case 'outg': case 'outload': case 'outreg': return outings.render(s, opt, ctx, outBack(ctx));
      case 'biz': return opt.help ? ctx.menu(s, 'Help. ' + bizKeys(s, ctx)) : bizSay(s, ctx);
      case 'mode': return modePrompt(s, ctx, help);
      case 'sum': return opt.help ? ctx.menu(s, SUM_ALL) : summary(s, ctx);
      case 'step': return opt.help ? ctx.menu(s, `Help. ${STEP_KEYS}`) : stepSay(s, ctx);
      case 'leave': case 'leaveap': return leavePrompt(s, ctx, help);
      case 'trip': case 'tripn': return tripSay({ ...s, d: 'trip' }, ctx, opt.help ? 'Help. ' : '');
      default: return ctx.menu({ ...s, d: 'menu' }, help + MENU_PROMPT);
    }
  }

  // Reliable local taxis near a point: open for business, with a phone
  // number and a website, rated 4 or better by at least 15 people. Best
  // rated (weighted by how many people rated them) first.
  // Four searches at once, so small local car services show up too, not
  // only the ones Google calls taxis. Badly rated ones (under 3 stars from 10
  // or more people) are left out; the rest are sorted by rating.
  // In a Jewish neighborhood (many shuls close by), car services Google
  // finds for "Jewish car service" and "heimish car service" come first,
  // then the others. Nothing is called Jewish that Google did not find so.
  // Well-known frum neighborhoods count without a search (Google's shul
  // search there can come back short); elsewhere, 3 or more orthodox shuls
  // within 4 miles.
  async function jewishArea(lat, lng) {
    if (JEWISH_CENTERS.some(([, a, b, r]) => miles(lat, lng, a, b) <= r)) return true;
    if (!rawProvider.searchLite) return false;
    const r = await rawProvider.searchLite('orthodox synagogue', { lat, lng, radius: 6500, pages: 1 }).catch(() => []);
    return r.filter((d) => Number.isFinite(d.lat) && miles(lat, lng, d.lat, d.lng) <= 4).length >= 3;
  }
  async function taxis(lat, lng, max = 18) {
    const qs = ['taxi', 'car service', 'taxi service', 'transportation service'];
    // The Jewish searches always run, for the "Jewish car services" key;
    // in a Jewish neighborhood their finds also come first in the full list.
    // Google's id-only searches cost nothing, so several names are tried.
    const pq = ['Jewish car service', 'heimish car service', 'heimishe car service', 'frum taxi', 'orthodox car service', 'chassidish car service', 'yeshiva car service'];
    const [found, pref, jewish] = await Promise.all([
      Promise.all(qs.map((q) => provider.search(q, { lat, lng, radius: 15000, max: 20 }).catch(() => []))),
      Promise.all(pq.map((q) => provider.search(q, { lat, lng, radius: 15000, max: 10 }).catch(() => []))),
      jewishArea(lat, lng),
    ]);
    // Google answers a "Jewish car service" search with any taxi where there
    // is none, so its finds count as Jewish only in a Jewish neighborhood,
    // or when the name itself says so.
    const searched = new Set(pref.flat());
    const prefIds = { has: (id) => searched.has(id) && (jewish || heimName.has(id)) };
    const heimName = new Set();
    const ids = [...new Set([...pref.flat(), ...found.flat()])].slice(0, 45);
    const all = await Promise.all(ids.map((id) => provider.details(id).catch(() => null)));
    for (const d of all) if (d && JEWISH_STORE.test(d.name || '')) heimName.add(d.id);
    const score = (d) => (prefIds.has(d.id) ? 100 : 0) + (d.rating || 3.5) * Math.log10((d.ratings || 0) + 2) + (d.website ? 0.3 : 0);
    return all
      .filter((d) => d && !d.closed && d.phone && isRide(d) && !(d.rating && d.rating < 3 && d.ratings >= 10))
      .filter((d) => !Number.isFinite(d.lat) || miles(lat, lng, d.lat, d.lng) <= 15)
      .sort((x, y) => score(y) - score(x))
      .slice(0, max)
      .map((d) => ({ name: clean(d.name).slice(0, 40), number: String(d.phone).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''), rating: d.rating || 0, ratings: d.ratings || 0, website: /^https?:\/\//i.test(d.website) ? String(d.website).slice(0, 200) : '', ...(prefIds.has(d.id) ? { heim: 1 } : {}) }))
      .filter((t) => /^\d{10}$/.test(t.number) && !decency.badNumber(t.number));
  }

  // Phone number finder: a business name (and town) as said by the caller.
  // Two searches at once: one near home and one anywhere, so a business in
  // another town, or one whose town the caller does not know, is found too.
  // Near ones come first, with how far they are.
  async function lookup(text, near = {}) {
    const q = String(text).slice(0, 120);
    const hasNear = Number.isFinite(near.lat) && Number.isFinite(near.lng);
    const [a, b] = await Promise.all([
      hasNear ? provider.search(q, { lat: near.lat, lng: near.lng, radius: 30000, max: 5 }).catch(() => []) : [],
      provider.search(q, { max: 5 }).catch(() => []),
    ]);
    const ids = [...new Set([...a, ...b])].slice(0, 8);
    const all = await Promise.all(ids.map((id) => provider.details(id).catch(() => null)));
    const out = all.filter((d) => d && !d.closed).map((d) => {
      const mi = hasNear && Number.isFinite(d.lat) ? miles(near.lat, near.lng, d.lat, d.lng) : null;
      const town = String(d.address || '').replace(/,?\s*(USA|United States)$/i, '').split(',').slice(-2).join(',').replace(/\s+\d{5}(-\d{4})?\b/, '').trim();
      return {
        name: clean(d.name).slice(0, 50),
        where: clean(mi !== null && mi <= 40 ? d.short : (town || d.short)).slice(0, 80),
        miles: mi,
        number: String(d.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''),
        rating: d.rating, openNow: d.openNow,
      };
    });
    // Near home (40 miles) first, closest first; then the rest in Google's order.
    const close = out.filter((x) => x.miles !== null && x.miles <= 40).sort((x, y) => x.miles - y.miles);
    const far = out.filter((x) => !(x.miles !== null && x.miles <= 40));
    return [...close, ...far];
  }

  // A mailing address said on the phone, checked with Google: street, town,
  // state and ZIP. Null when Google cannot find a full street address.
  // Speech is often a little off ("Reno Lane" for "Rena Lane"), so when the
  // exact lookup finds no street address, a forgiving place search near home
  // finds the closest real one, and the caller hears it to confirm.
  const splitAddr = (label) => {
    const m = String(label || '').replace(/,?\s*(USA|United States)$/i, '').match(/^(.+?),\s*([^,]+),\s*([A-Z]{2})\s+(\d{5})(?:-\d{4})?$/);
    if (!m || !/^\d/.test(m[1].trim())) return null;
    return { line1: m[1].trim().slice(0, 60), city: m[2].trim().slice(0, 40), state: m[3], zip: m[4] };
  };
  async function parseAddress(text, near = {}) {
    const said = spokenNumbers(String(text).slice(0, 200));
    // The careful address search first (it forgives a misheard street).
    const best = (await addressMatches(text, near, near.town || '').catch(() => []))[0];
    if (best) {
      const d = await provider.details(best.id).catch(() => null);
      const a = d && splitAddr(d.address);
      if (a) return a;
    }
    const g = (await provider.geocode(said))[0];
    const exact = g && splitAddr(g.label);
    if (exact) return exact;
    if (!provider.autocomplete || !/\d/.test(said)) return null;
    const bias = Number.isFinite(near.lat) && Number.isFinite(near.lng) ? { lat: near.lat, lng: near.lng } : {};
    const tips = await provider.autocomplete(said, bias).catch(() => []);
    for (const t of tips.slice(0, 2)) {
      const h = (await provider.geocode(t.text).catch(() => []))[0];
      const a = h && splitAddr(h.label);
      if (a) return a;
    }
    return null;
  }

  // A street address said on the phone (tester, Dec 23: "31 Rena Lane
  // Lakewood New Jersey 08701" found three wrong places; "31 Reno Lane"
  // picked one without asking). Speech is cleaned (numbers, a ZIP said in
  // parts), the ZIP is kept aside (it confuses Google's search), and the
  // home town is added when no town was said. Google's address suggestions
  // forgive a misheard street ("Reena", "Reno" for Rena). Only addresses
  // with the same house number are kept, the said ZIP and town first, then
  // the closest to home. [{ id, label, lat, lng, zip }] best first; the
  // caller always confirms one.
  async function addressMatches(text, near = {}, homeTown = '') {
    let t = spokenNumbers(String(text || '').slice(0, 200)).replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
    const num = (/^(\d{1,6}[a-z]?)\b/i.exec(t) || [])[1];
    if (!num || !provider.autocomplete) return [];
    // A ZIP code said in pieces at the end ("087 01", "0 8701").
    const tail = /((?:\s\d{1,5}){1,5})$/.exec(' ' + t.slice(num.length));
    let zip = '';
    if (tail) { const d = tail[1].replace(/\s/g, ''); if (/^\d{5}$/.test(d)) { zip = d; t = t.slice(0, t.length - tail[1].trim().length).trim(); } }
    const SUFFIX = /\b(lane|ln|drive|dr|street|st|avenue|ave|road|rd|court|ct|place|pl|boulevard|blvd|way|circle|cir|terrace|ter|parkway|pkwy|highway|hwy|route|rt|square|sq|trail|trl|loop|path|row|crescent|plaza)\b/i;
    const m = SUFFIX.exec(t);
    const after = m ? t.slice(m.index + m[0].length).trim() : '';
    const street = (m ? t.slice(num.length, m.index + m[0].length) : t.slice(num.length)).trim().toLowerCase();
    const zipTown = zip ? lookupZip(zip) : null;
    const variants = [t];
    if (zipTown) variants.push(`${m ? t.slice(0, m.index + m[0].length) : t}, ${zipTown.city}, ${zipTown.state}`);
    else if (!after && homeTown) variants.push(`${t}, ${homeTown}`);
    const bias = zipTown ? { lat: zipTown.lat, lng: zipTown.lon } : Number.isFinite(near.lat) ? { lat: near.lat, lng: near.lng } : {};
    const tips = (await Promise.all(variants.map((v) => provider.autocomplete(v, bias).catch(() => [])))).flat();
    const seen = new Set();
    const found = [];
    for (const tip of tips) {
      if (!tip.id || seen.has(tip.id)) continue;
      seen.add(tip.id);
      if (!new RegExp(`^${num}\\b`, 'i').test(tip.text)) continue;
      const d = await provider.details(tip.id).catch(() => null);
      if (!d || !Number.isFinite(d.lat)) continue;
      const addr = String(d.address || '').replace(/,?\s*(USA|United States)$/i, '');
      // Only a real house: Google's own address for it starts with the number.
      if (!new RegExp(`^${num}\\b`, 'i').test(addr)) continue;
      const z = (/\b(\d{5})(?:-\d{4})?$/.exec(addr) || [])[1] || '';
      const parts = addr.replace(/\s+\d{5}(-\d{4})?$/, '').split(',').map((x) => x.trim());
      const town = (parts[parts.length - 2] || '').toLowerCase();
      // How close the street name is to what was heard (letters in common).
      const st = (parts[0] || '').toLowerCase().replace(/^\S+\s/, '');
      const same = (a, b) => { const A = a.replace(/[^a-z]/g, ''); const B = b.replace(/[^a-z]/g, ''); let k = 0; while (k < A.length && A[k] === B[k]) k++; return k / Math.max(1, Math.min(A.length, B.length)); };
      const score = (zip && z === zip ? 5 : 0) + (town && (after.toLowerCase().includes(town) || (zipTown && zipTown.city.toLowerCase() === town)) ? 3 : 0)
        + 2 * same(st, street) - (bias.lat !== undefined ? Math.min(3, miles(bias.lat, bias.lng, d.lat, d.lng) / 30) : 0);
      found.push({ id: tip.id, label: clean(parts.join(', ')), lat: d.lat, lng: d.lng, zip: z, score });
    }
    return found.sort((a, b) => b.score - a.score).slice(0, 3);
  }

  // Any place on Earth said on the phone: a city, airport, hospital,
  // neighborhood or street address. { name, label, lat, lng } or null.
  async function findPlace(text, near = {}) {
    const q = String(text || '').slice(0, 120);
    if (!q) return null;
    const bias = Number.isFinite(near.lat) ? { lat: near.lat, lng: near.lng, radius: 50000 } : {};
    const ids = await provider.search(q, { ...bias, max: 1 }).catch(() => []);
    if (ids[0]) {
      const d = await provider.details(ids[0]).catch(() => null);
      if (d && Number.isFinite(d.lat)) {
        const town = String(d.address || '').replace(/,?\s*(USA|United States)$/i, '').replace(/\s+\d{5}(-\d{4})?\b/, '').split(',').slice(-2).join(',').trim();
        return { name: clean(d.name).slice(0, 60), label: clean(/^\d/.test(d.name) ? d.address : `${d.name}${town && !d.name.includes(town.split(',')[0]) ? ', ' + town : ''}`).slice(0, 100), lat: d.lat, lng: d.lng, kind: d.kind || '' };
      }
    }
    const g = (await provider.geocode(q).catch(() => []))[0];
    return g && Number.isFinite(g.lat) ? { name: clean(g.label).split(',')[0], label: clean(g.label).replace(/,?\s*(USA|United States)$/i, ''), lat: g.lat, lng: g.lng, kind: '' } : null;
  }
  // Places of one kind around a point, nearest first, with their details.
  async function nearby(queries, lat, lng, { radius = 8000, max = 10 } = {}) {
    const found = await Promise.all(queries.map((q) => provider.search(q, { lat, lng, radius, byDistance: true, max: 10 }).catch(() => [])));
    const ids = [...new Set(found.flat())].slice(0, 20);
    const all = await Promise.all(ids.map((id) => provider.details(id).catch(() => null)));
    return all.filter((d) => d && !d.closed && Number.isFinite(d.lat))
      .map((d) => ({ ...d, miles: miles(lat, lng, d.lat, d.lng) }))
      .filter((d) => d.miles <= radius / 1609 * 1.5)
      .sort((a, b) => a.miles - b.miles).slice(0, max);
  }
  // How long by car, now. { minutes, miles } or null.
  async function drive(from, to) {
    const r = await provider.route(from, to).catch(() => null);
    return r && r.duration ? { time: r.duration, distance: r.distance, seconds: r.seconds } : null;
  }

  // Family outings near a point, straight from "say what you want".
  function outingsAt(s, ctx, c) { return outings.start(fresh(s, {}), ctx, c); }
  return { start, startShop, startDir, startNear, startBiz, key, render, taxis, lookup, tripStart, parseAddress, addressMatches, findPlace, nearby, drive, shulsNamed, shulsArea, directionsTo, directionsSaid, nearbySaid, outingsAt };
}

// A real taxi or car service, not a car repair shop, dealer or car wash.
const RIDE = /\b(taxi|taxis|cab|cabs|car service|car svc|limo|limousine|livery|chauffeur|shuttle|transportation|transport|rides?|airport)\b/i;
const NOT_RIDE = /\b(shipping|moving|movers|freight|bus stop|bus station|train station|parking|repair|mechanic|automotive|auto parts|auto body|body shop|collision|tire|tires|car wash|dealer|dealership|service center|lube|oil change|towing|rental|insurance|driving school|garage|medical|ambulance|ambulette|non-emergency|nemt|paratransit|wheelchair|dialysis|department|dep|county|township|municipal|school bus|transit authority)\b/i;
function isRide(d) {
  const name = String(d.name || '');
  const kind = String(d.kind || '');
  if (NOT_RIDE.test(kind) || NOT_RIDE.test(name)) return false;
  return RIDE.test(kind) || RIDE.test(name);
}

// "thirty one Rena Lane ... zero eight seven zero one" -> "31 Rena Lane ... 08701".
const ONES = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
function spokenNumbers(text) {
  const words = String(text).replace(/\./g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (w in TENS) {
      const n = words[i + 1] && words[i + 1].toLowerCase();
      if (n in ONES && ONES[n] > 0) { out.push(String(TENS[w] + ONES[n])); i++; } else out.push(String(TENS[w]));
    } else if (w in TEENS) out.push(String(TEENS[w]));
    else if (w in ONES) {
      let run = String(ONES[w]);
      while (words[i + 1] && words[i + 1].toLowerCase() in ONES) run += String(ONES[words[++i].toLowerCase()]);
      out.push(run);
    } else out.push(words[i]);
  }
  // Digits said one by one ("0 8 7 0 1") become one number, and a house
  // number said in parts ("one twenty five") becomes 125.
  return out.join(' ').replace(/^(\d) (\d{2})\b/, '$1$2').replace(/\b(\d)(?: (\d)){4}\b/g, (m) => m.replace(/ /g, ''));
}

const STATES = { AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado', CT: 'connecticut', DE: 'delaware', FL: 'florida', GA: 'georgia', HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa', KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland', MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire', NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio', OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina', SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia', WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming', DC: 'washington d c' };

// ---------- speaking helpers ----------
// "31 Rena Ln, Lakewood, NJ" is read as "31 Rena Lane, Lakewood, New Jersey".
const ABBR = { ln: 'Lane', dr: 'Drive', st: 'Street', ave: 'Avenue', av: 'Avenue', rd: 'Road', ct: 'Court', pl: 'Place', blvd: 'Boulevard', cir: 'Circle', ter: 'Terrace', pkwy: 'Parkway', hwy: 'Highway', sq: 'Square', trl: 'Trail', apt: 'apartment' };
function sayAddress(a) {
  return clean(a).replace(/\b(Ln|Dr|St|Ave|Av|Rd|Ct|Pl|Blvd|Cir|Ter|Pkwy|Hwy|Sq|Trl|Apt)\b\.?/g, (w) => ABBR[w.replace('.', '').toLowerCase()] || w)
    .replace(/,\s*([A-Z]{2})$/, (m, st) => (STATES[st] ? ', ' + STATES[st].replace(/\b\w/g, (c) => c.toUpperCase()) : m));
}
function clean(s) {
  return String(s || '').replace(/[   ]/g, ' ').replace(/\s*[–—]\s*/g, ' to ').replace(/[^\p{L}\p{N} .,:;'/&()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function hours(line) {
  return clean(line).replace(/:00(?=\s?[AP]M)/g, '').replace(/(\d):30/g, '$1 30');
}

function sayPhone(p) {
  const d = String(p).replace(/\D/g, '').slice(-10);
  if (d.length !== 10) return sayDigits(d);
  return `${sayDigits(d.slice(0, 3))}, ${sayDigits(d.slice(3, 6))}, ${sayDigits(d.slice(6))}`;
}

function openText(d) {
  if (d.closed) return 'It is marked as closed.';
  const today = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long' }).format(new Date());
  const line = d.week.find((w) => w.startsWith(today));
  const todayHours = line ? ` Today, ${hours(line.slice(today.length + 1))}.` : '';
  if (d.openNow === true) return `Open now.${todayHours}`;
  if (d.openNow === false) return `Closed right now.${todayHours}`;
  return todayHours.trim();
}

// A direct answer to "is it open", "when does it open" or "when does it close".
function hoursAnswer(d, q) {
  const name = clean(d.name);
  if (d.closed) return `${name} is marked as closed for good.`;
  const today = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long' }).format(new Date());
  const line = (d.week || []).find((w) => w.startsWith(today));
  const h = line ? hours(line.slice(today.length + 1)).replace(/^:\s*/, '') : '';
  const span = h.match(/^(.+?) to (.+)$/);
  if (!h) return d.openNow === true ? `Yes, ${name} is open now. I do not have today's hours.` : d.openNow === false ? `No, ${name} is closed right now. I do not have today's hours.` : `I do not have the hours for ${name}.`;
  if (/closed/i.test(h)) return `${name} is closed today, ${today}.`;
  if (/open 24 hours/i.test(h)) return `${name} is open 24 hours today.`;
  if (q === 'now') {
    if (d.openNow === true) return `Yes, ${name} is open now${span ? `, until ${span[2]}` : ''}. Today's hours: ${h}.`;
    if (d.openNow === false) return `No, ${name} is closed right now. Today's hours: ${h}.`;
    return `Today's hours for ${name}: ${h}.`;
  }
  if (q === 'close') return span ? `${name} closes today at ${span[2]}.${d.openNow === false ? ' It is closed right now.' : ''} Today's hours: ${h}.` : `Today's hours for ${name}: ${h}.`;
  return `Today, ${today}, ${name} is open ${h}.${d.openNow === true ? ' It is open now.' : d.openNow === false ? ' It is closed right now.' : ''}`;
}

function miles(lat1, lng1, lat2, lng2) {
  const R = 3958.8;
  const rad = (x) => (x * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function distance(lat1, lng1, lat2, lng2) {
  const R = 3958.8;
  const rad = (x) => (x * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  const mi = 2 * R * Math.asin(Math.sqrt(a));
  return mi < 0.1 ? 'less than a tenth of a mile' : `${mi.toFixed(1)} miles`;
}

// The next time it is h:m in New York (today, or tomorrow if that passed).
function nextAt(h, m, nowMs) {
  const parts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((p) => [p.type, Number(p.value)]));
  const p = parts(nowMs);
  for (let add = 0; add < 2; add++) {
    let guess = Date.UTC(p.year, p.month - 1, p.day + add, h, m);
    for (let i = 0; i < 2; i++) {
      const q = parts(guess);
      const shown = Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute);
      guess += Date.UTC(p.year, p.month - 1, p.day + add, h, m) - shown;
    }
    if (guess > nowMs) return guess;
  }
  return nowMs;
}

function dayWord(ms, nowMs = Date.now()) {
  const d = (x) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, day: 'numeric' }).format(new Date(x));
  return d(ms) === d(nowMs) ? "" : " tomorrow";
}

function clock(ms) {
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
}

// "Monday to Thursday, 8 AM to 10 PM", not seven lines that say the same thing.
function weekHours(week) {
  const rows = week.map((w) => { const t = hours(w); const i = t.indexOf(': '); return i > 0 ? [t.slice(0, i), t.slice(i + 2)] : [t, '']; });
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1][1] === rows[i][1] && rows[i][1]) j++;
    out.push(rows[i][1] ? (j === i ? `${rows[i][0]}: ${rows[i][1]}` : `${rows[i][0]} to ${rows[j][0]}: ${rows[i][1]}`) : rows[i][0]);
    i = j + 1;
  }
  return out.length === 1 && rows.length === 7 && /^Monday to Sunday/.test(out[0]) ? out[0].replace(/^Monday to Sunday/, 'Every day') : out.join('. ');
}

module.exports = { weekHours, communityOk, spokenNumbers, createMaps, isRide, nextAt, sayPhone, clean, hours, distance, MODES, CATS, SHOP_CATS, DISCLAIMER };
