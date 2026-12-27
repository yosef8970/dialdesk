'use strict';
// Flights by phone (main menu 2, then 3). Search uses Google Flights
// through the caller's own free SerpApi key (serpapi.com, about 100 free
// searches a month). Dialjet never takes card numbers and never pays:
// to book, the caller is connected to the airline's own booking line, or
// the details and a Google Flights link are emailed to someone in the
// address book (often the caller), only after pressing a key.
//
// s.s states: flfrom, flto, fldate, flret, flpax, flrun, fll (list),
// flone (one flight), flmail (email to whom).

const SERP = 'https://serpapi.com/search.json';
const TZ = 'America/New_York';
const PAGE = 3;
const SAYH = () => ({ input: 'dtmf speech', timeout: 7, speechTimeout: 'auto', hints: HINTS });
const CODE = { numDigits: 3, timeout: 10 };
const TTL = 3600;
const SAY = { input: 'dtmf speech', timeout: 7, speechTimeout: 'auto' }; // hints are added below
const DATE = { numDigits: 4, timeout: 5 };

// City codes ("NYC") are not airports: Google Flights finds nothing for
// them. Send the city's airports instead, comma separated.
const CITY = {
  NYC: 'JFK,LGA,EWR', WAS: 'DCA,IAD,BWI', CHI: 'ORD,MDW', LON: 'LHR,LGW,STN,LTN,LCY', PAR: 'CDG,ORY', MIL: 'MXP,LIN,BGY', ROM: 'FCO,CIA',
  TYO: 'HND,NRT', OSA: 'KIX,ITM', SEL: 'ICN,GMP', BJS: 'PEK,PKX', SHA: 'PVG,SHA', YTO: 'YYZ,YTZ', YMQ: 'YUL', SAO: 'GRU,CGH,VCP',
  BUE: 'EZE,AEP', MOW: 'SVO,DME,VKO', STO: 'ARN,BMA', QDF: 'DFW,DAL', QHO: 'IAH,HOU', QLA: 'LAX', QSF: 'SFO,OAK,SJC', DTT: 'DTW', QMI: 'MIA,FLL',
};
const airportIds = (code) => CITY[String(code || '').toUpperCase()] || String(code || '').toUpperCase();

// Common airports, by what people say. The code is what Google Flights uses.
const AIRPORTS = [
  ['EWR', 'Newark', 'newark|new jersey'], ['JFK', 'Kennedy', 'kennedy|jfk|j f k'], ['LGA', 'LaGuardia', 'la ?guardia|laguardia'],
  ['NYC', 'New York, all airports', 'new york|manhattan|brooklyn|nyc'], ['ISP', 'Islip', 'islip|long island|macarthur'],
  ['HPN', 'White Plains', 'white plains|westchester'], ['SWF', 'Newburgh', 'newburgh|stewart'], ['TTN', 'Trenton', 'trenton'],
  ['ACY', 'Atlantic City', 'atlantic city'], ['PHL', 'Philadelphia', 'philadelphia|philly'], ['BWI', 'Baltimore', 'baltimore|b w i'],
  ['DCA', 'Washington Reagan', 'reagan|washington national'], ['IAD', 'Washington Dulles', 'dulles'], ['WAS', 'Washington, all airports', 'washington|d c'],
  ['BOS', 'Boston', 'boston'], ['PVD', 'Providence', 'providence'], ['BDL', 'Hartford', 'hartford|bradley'], ['ALB', 'Albany', 'albany'],
  ['BUF', 'Buffalo', 'buffalo'], ['ROC', 'Rochester', 'rochester'], ['SYR', 'Syracuse', 'syracuse'], ['PIT', 'Pittsburgh', 'pittsburgh'],
  ['CLE', 'Cleveland', 'cleveland'], ['DTW', 'Detroit', 'detroit'], ['ORD', 'Chicago O Hare', "o ?hare|chicago"], ['MDW', 'Chicago Midway', 'midway'],
  ['MIA', 'Miami', 'miami'], ['FLL', 'Fort Lauderdale', 'fort lauderdale|lauderdale|hollywood'], ['PBI', 'West Palm Beach', 'palm beach|boca'],
  ['MCO', 'Orlando', 'orlando|disney'], ['TPA', 'Tampa', 'tampa'], ['RSW', 'Fort Myers', 'fort myers'], ['JAX', 'Jacksonville', 'jacksonville'],
  ['ATL', 'Atlanta', 'atlanta'], ['CLT', 'Charlotte', 'charlotte'], ['RDU', 'Raleigh', 'raleigh|durham'], ['BNA', 'Nashville', 'nashville'],
  ['MSY', 'New Orleans', 'new orleans'], ['DFW', 'Dallas', 'dallas|fort worth'], ['IAH', 'Houston', 'houston'], ['AUS', 'Austin', 'austin'],
  ['DEN', 'Denver', 'denver'], ['PHX', 'Phoenix', 'phoenix|scottsdale'], ['LAS', 'Las Vegas', 'vegas'], ['LAX', 'Los Angeles', 'los angeles|l a x'],
  ['SFO', 'San Francisco', 'san francisco'], ['SAN', 'San Diego', 'san diego'], ['SEA', 'Seattle', 'seattle'], ['MSP', 'Minneapolis', 'minneapolis'],
  ['STL', 'St. Louis', 'st\\.? louis|saint louis'], ['MCI', 'Kansas City', 'kansas city'], ['SLC', 'Salt Lake City', 'salt lake'],
  ['HNL', 'Honolulu', 'honolulu|hawaii'], ['SJU', 'San Juan', 'san juan|puerto rico'], ['CUN', 'Cancun', 'cancun'], ['YYZ', 'Toronto', 'toronto'],
  ['YUL', 'Montreal', 'montreal'], ['TLV', 'Tel Aviv', 'tel aviv|israel|ben gurion|jerusalem'], ['LHR', 'London Heathrow', 'london|heathrow'],
  ['CDG', 'Paris', 'paris'], ['FRA', 'Frankfurt', 'frankfurt'], ['AMS', 'Amsterdam', 'amsterdam'], ['ZRH', 'Zurich', 'zurich'],
  ['FCO', 'Rome', 'rome'], ['MAD', 'Madrid', 'madrid'], ['ATH', 'Athens', 'athens'], ['IST', 'Istanbul', 'istanbul'], ['DXB', 'Dubai', 'dubai'],
  ['ANR', 'Antwerp', 'antwerp'], ['BRU', 'Brussels', 'brussels'], ['VIE', 'Vienna', 'vienna'], ['PRG', 'Prague', 'prague'], ['BUD', 'Budapest', 'budapest'],
  ['KBP', 'Kyiv', 'kyiv|kiev'], ['UMN', 'Uman', 'uman'], ['MEX', 'Mexico City', 'mexico city'],
  ['OAK', 'Oakland', 'oakland'], ['SJC', 'San Jose', 'san jose'], ['SMF', 'Sacramento', 'sacramento'], ['PDX', 'Portland Oregon', 'portland'],
  ['PWM', 'Portland Maine', 'portland maine'], ['BUR', 'Burbank', 'burbank'], ['LGB', 'Long Beach', 'long beach'], ['SNA', 'Orange County', 'orange county|santa ana|john wayne'],
  ['ONT', 'Ontario California', 'ontario california'], ['PSP', 'Palm Springs', 'palm springs'], ['ABQ', 'Albuquerque', 'albuquerque'], ['TUS', 'Tucson', 'tucson'],
  ['SAT', 'San Antonio', 'san antonio'], ['HOU', 'Houston Hobby', 'hobby'], ['DAL', 'Dallas Love Field', 'love field'], ['OKC', 'Oklahoma City', 'oklahoma'],
  ['MEM', 'Memphis', 'memphis'], ['SDF', 'Louisville', 'louisville'], ['CVG', 'Cincinnati', 'cincinnati'], ['CMH', 'Columbus', 'columbus'],
  ['IND', 'Indianapolis', 'indianapolis'], ['MKE', 'Milwaukee', 'milwaukee'], ['OMA', 'Omaha', 'omaha'], ['DSM', 'Des Moines', 'des moines'],
  ['RIC', 'Richmond', 'richmond'], ['ORF', 'Norfolk', 'norfolk|virginia beach'], ['CHS', 'Charleston', 'charleston'], ['SAV', 'Savannah', 'savannah'],
  ['MYR', 'Myrtle Beach', 'myrtle beach'], ['GSP', 'Greenville', 'greenville'], ['BHM', 'Birmingham Alabama', 'birmingham alabama'], ['SRQ', 'Sarasota', 'sarasota'],
  ['PIE', 'St. Petersburg Clearwater', 'clearwater|st\\.? petersburg'], ['MLB', 'Melbourne Florida', 'melbourne florida'], ['EYW', 'Key West', 'key west'],
  ['ANC', 'Anchorage', 'anchorage|alaska'], ['OGG', 'Maui', 'maui'], ['BTV', 'Burlington', 'burlington|vermont'], ['MHT', 'Manchester New Hampshire', 'manchester new hampshire'],
  ['ABE', 'Allentown', 'allentown|lehigh'], ['AVP', 'Scranton', 'scranton|wilkes'], ['ELM', 'Elmira', 'elmira'], ['ITH', 'Ithaca', 'ithaca'],
  ['YYC', 'Calgary', 'calgary'], ['YVR', 'Vancouver', 'vancouver'], ['YOW', 'Ottawa', 'ottawa'], ['NAS', 'Nassau', 'nassau|bahamas'],
  ['MBJ', 'Montego Bay', 'montego bay|jamaica'], ['PUJ', 'Punta Cana', 'punta cana|dominican'], ['AUA', 'Aruba', 'aruba'], ['SXM', 'St. Maarten', 'st\\.? maarten|saint martin'],
  ['GRU', 'Sao Paulo', 'sao paulo'], ['EZE', 'Buenos Aires', 'buenos aires'], ['PTY', 'Panama City', 'panama'], ['BOG', 'Bogota', 'bogota'],
  ['ETM', 'Eilat', 'eilat'], ['HFA', 'Haifa', 'haifa'], ['LGW', 'London Gatwick', 'gatwick'], ['STN', 'London Stansted', 'stansted'], ['LTN', 'London Luton', 'luton'],
  ['MAN', 'Manchester England', 'manchester'], ['GLA', 'Glasgow', 'glasgow'], ['DUB', 'Dublin', 'dublin'], ['EDI', 'Edinburgh', 'edinburgh'],
  ['MUC', 'Munich', 'munich'], ['BER', 'Berlin', 'berlin'], ['DUS', 'Dusseldorf', 'dusseldorf'], ['HAM', 'Hamburg', 'hamburg'], ['GVA', 'Geneva', 'geneva'],
  ['MXP', 'Milan', 'milan'], ['VCE', 'Venice', 'venice'], ['NCE', 'Nice', 'nice france'], ['BCN', 'Barcelona', 'barcelona'], ['LIS', 'Lisbon', 'lisbon'],
  ['CPH', 'Copenhagen', 'copenhagen'], ['ARN', 'Stockholm', 'stockholm'], ['OSL', 'Oslo', 'oslo'], ['HEL', 'Helsinki', 'helsinki'],
  ['WAW', 'Warsaw', 'warsaw'], ['KRK', 'Krakow', 'krakow|cracow'], ['OTP', 'Bucharest', 'bucharest'], ['SOF', 'Sofia', 'sofia'], ['LWO', 'Lviv', 'lviv|lvov|lemberg'],
  ['ODS', 'Odessa', 'odessa'], ['TBS', 'Tbilisi', 'tbilisi'], ['LCA', 'Larnaca', 'larnaca|cyprus'], ['RHO', 'Rhodes', 'rhodes'], ['CAI', 'Cairo', 'cairo'],
  ['AMM', 'Amman', 'amman|jordan'], ['AUH', 'Abu Dhabi', 'abu dhabi'], ['DOH', 'Doha', 'doha|qatar'], ['CMN', 'Casablanca', 'casablanca|morocco'],
  ['JNB', 'Johannesburg', 'johannesburg'], ['CPT', 'Cape Town', 'cape town'], ['BOM', 'Mumbai', 'mumbai|bombay'], ['DEL', 'Delhi', 'delhi'],
  ['BKK', 'Bangkok', 'bangkok'], ['HKG', 'Hong Kong', 'hong kong'], ['SIN', 'Singapore', 'singapore'], ['NRT', 'Tokyo', 'tokyo'], ['ICN', 'Seoul', 'seoul'],
  ['PEK', 'Beijing', 'beijing'], ['PVG', 'Shanghai', 'shanghai'], ['SYD', 'Sydney', 'sydney'], ['MEL', 'Melbourne Australia', 'melbourne'],
].map(([code, name, re]) => ({ code, name, re: new RegExp(`\\b(${re})\\b`, 'i') }));
// Uman has no airport: send it to Kyiv.
const NO_AIRPORT = { UMN: 'KBP' };

// Airlines' own US reservation lines (from each airline's website).
const AIRLINE_PHONES = {
  'united': '8008648331', 'american': '8004337300', 'delta': '8002211212', 'jetblue': '8005382583', 'southwest': '8004359792',
  'spirit': '8014012222', 'frontier': '8014019000', 'alaska': '8002527522', 'hawaiian': '8003675320', 'allegiant': '7025058888',
  'el al': '8002236700', 'air canada': '8882472262', 'british airways': '8002479297', 'lufthansa': '8006453880',
  'air france': '8002372747', 'turkish': '8008748875',
};
function airlinePhone(name) {
  const n = String(name || '').toLowerCase();
  const k = Object.keys(AIRLINE_PHONES).find((a) => n.includes(a));
  return k ? AIRLINE_PHONES[k] : null;
}

// The letters on a phone key: an airport code typed on the keypad
// (Newark, E W R, is 3 9 7) can match a few airports.
const KEYS = { a: 2, b: 2, c: 2, d: 3, e: 3, f: 3, g: 4, h: 4, i: 4, j: 5, k: 5, l: 5, m: 6, n: 6, o: 6, p: 7, q: 7, r: 7, s: 7, t: 8, u: 8, v: 8, w: 9, x: 9, y: 9, z: 9 };
const keypadOf = (code) => code.toLowerCase().split('').map((c) => KEYS[c] || '').join('');
function airportsByKeys(digits) {
  const d = String(digits || '');
  if (!/^[2-9]{3}$/.test(d)) return [];
  return AIRPORTS.filter((a) => keypadOf(a.code) === d).map((a) => ({ code: NO_AIRPORT[a.code] || a.code, name: a.name }));
}
// Names Twilio should listen for (better speech recognition).
const HINTS = AIRPORTS.map((a) => a.name.replace(/,.*$/, '')).filter((x, i, l) => l.indexOf(x) === i).join(', ');
// Speech is often a little off ("New work" for Newark): the closest name.
function lev(a, b) {
  const m = a.length; const n = b.length; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
function closeAirport(said) {
  const t = String(said || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(airport|international|the|in|to|from|city|fly|flying|please)\b/g, ' ').replace(/\s+/g, '');
  if (t.length < 4) return null;
  let best = null; let bd = Infinity;
  for (const a of AIRPORTS) {
    const n = a.name.toLowerCase().replace(/,.*$/, '').replace(/[^a-z]/g, '');
    const dist = lev(t, n);
    if (dist < bd) { bd = dist; best = a; }
  }
  return best && bd <= Math.max(1, Math.floor(t.length / 4)) ? { code: NO_AIRPORT[best.code] || best.code, name: best.name } : null;
}

function findAirport(said) {
  const t = String(said || '').trim();
  const code = t.match(/^\s*([a-z])[\s.]*([a-z])[\s.]*([a-z])\s*\.?\s*$/i);
  if (code) {
    const c = (code[1] + code[2] + code[3]).toUpperCase();
    const a = AIRPORTS.find((x) => x.code === c);
    return a ? { code: NO_AIRPORT[a.code] || a.code, name: a.name } : { code: c, name: c.split('').join(' ') };
  }
  // The airport named first wins ("Buffalo, New York" is Buffalo), and
  // the longer name when two start at the same place.
  let a = null; let at = Infinity; let len = 0;
  for (const x of AIRPORTS) {
    const m = x.re.exec(t);
    if (m && (m.index < at || (m.index === at && m[0].length > len))) { a = x; at = m.index; len = m[0].length; }
  }
  return a ? { code: NO_AIRPORT[a.code] || a.code, name: a.name } : closeAirport(t);
}

// "0315" -> the next March 15 (this year or next), as YYYY-MM-DD.
function parseDay(d, nowMs, after) {
  const m = String(d || '').match(/^(\d{2})(\d{2})$/);
  if (!m) return null;
  const mo = Number(m[1]); const day = Number(m[2]);
  if (mo < 1 || mo > 12 || day < 1 || day > 31) return null;
  const today = new Date(new Date(nowMs).toLocaleString('en-US', { timeZone: TZ }));
  const [ay, am, ad] = after ? String(after).split('-').map(Number) : [];
  const base = after ? new Date(ay, am - 1, ad) : new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let y = base.getFullYear();
  if (new Date(y, mo - 1, day) < base) y += 1;
  const t = new Date(y, mo - 1, day);
  if (t.getMonth() !== mo - 1) return null;
  if (t - base > 331 * 864e5) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function sayDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const wd = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
  return `${wd}, ${MONTHS[m - 1]} ${d}`;
}
function sayTime(t) {
  const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*$/);
  if (!m) return '';
  let h = Number(m[1]); const ap = h >= 12 ? 'P M' : 'A M';
  h = h % 12 || 12;
  return `${h}${m[2] === '00' ? '' : ':' + m[2]} ${ap}`;
}
function sayDur(min) {
  const h = Math.floor(min / 60); const m = min % 60;
  return [h ? `${h} hour${h === 1 ? '' : 's'}` : '', m ? `${m} minutes` : ''].filter(Boolean).join(' ');
}

// What Google Flights says about bags for one result (its extensions and
// travel class): carry-on c and checked bag k are 'free', 'fee', 'no' or ''
// (not listed); be marks Basic Economy. Never guessed (owner, Dec 27).
function bagsOf(f) {
  const legs = Array.isArray(f.flights) ? f.flights : [];
  const txt = [...(Array.isArray(f.extensions) ? f.extensions : []), ...legs.flatMap((l) => [...(Array.isArray(l.extensions) ? l.extensions : []), String(l.travel_class || '')])].map(String).join(' | ').toLowerCase();
  const c = /carry-?on bag(?:s)? not included|no (?:free )?carry-?on|carry-?on (?:bag )?not allowed/.test(txt) ? 'no'
    : /carry-?on bag(?:s)? (?:for a fee|fee)|fee for carry-?on/.test(txt) ? 'fee'
      : /(?:free|1|one) carry-?on|carry-?on bag(?:s)? included/.test(txt) ? 'free' : '';
  const k = /(?:1|one|2|two) free checked bag|checked bag(?:s)? included|free checked bag/.test(txt) ? 'free'
    : /checked bag(?:gage|s)? (?:for a fee|fee)|fee for checked|checked bag(?:gage)?: ?\$/.test(txt) ? 'fee' : '';
  const be = /basic economy/.test(txt) ? 1 : 0;
  return c || k || be ? { c, k, be } : undefined;
}
function sayBags(b) {
  if (!b) return 'Bags: not listed for this flight; check before you book.';
  const c = { free: 'a carry-on bag is included', fee: 'a carry-on bag costs extra', no: 'no carry-on bag, only a personal item' }[b.c] || 'carry-on bag not listed';
  const k = { free: 'a checked bag is included', fee: 'a checked bag costs extra' }[b.k] || 'checked bag not listed';
  return `${b.be ? 'Basic Economy. ' : ''}Bags: ${c}, ${k}.`;
}
// One Google Flights result -> a small record for the phone.
function shrink(f) {
  const legs = Array.isArray(f.flights) ? f.flights : [];
  if (!legs.length || !Number.isFinite(Number(f.price))) return null;
  const first = legs[0]; const last = legs[legs.length - 1];
  const airlines = [...new Set(legs.map((l) => String(l.airline || '').trim()).filter(Boolean))];
  return {
    a: airlines.slice(0, 2).join(' and ') || 'An airline',
    fn: legs.map((l) => String(l.flight_number || '')).filter(Boolean).slice(0, 3).join(', '),
    d: String((first.departure_airport || {}).time || ''), r: String((last.arrival_airport || {}).time || ''),
    fa: String((first.departure_airport || {}).id || ''), ta: String((last.arrival_airport || {}).id || ''),
    m: Number(f.total_duration) || 0, x: legs.length - 1,
    v: legs.slice(0, -1).map((l) => String((l.arrival_airport || {}).name || (l.arrival_airport || {}).id || '')).filter(Boolean).slice(0, 2),
    p: Math.round(Number(f.price)),
    b: bagsOf(f),
    bt: f.booking_token ? String(f.booking_token).slice(0, 1500) : undefined,
  };
}

function createFlights({ apiKey, fetchImpl = fetch, store = null, log = () => {}, now = () => Date.now(), limit = 80, timeoutMs = 9000 } = {}) {
  if (!apiKey) return null;
  // Google Flights can take 10 to 30 seconds for a long trip, longer than
  // one phone step. So the search is sent in the background (SerpApi's
  // async mode), and the phone checks back every few seconds.
  function parse(j) {
    const list = [...(j.best_flights || []), ...(j.other_flights || [])].map(shrink).filter(Boolean).sort((a, b) => (a.x ? 1 : 0) - (b.x ? 1 : 0) || a.p - b.p || a.m - b.m).slice(0, 15);
    const pi = j.price_insights || {};
    return { list, level: String(pi.price_level || ''), range: Array.isArray(pi.typical_price_range) ? pi.typical_price_range.map(Number).filter(Number.isFinite) : [], url: String((j.search_metadata || {}).google_flights_url || '') };
  }
  function check(r, j) {
    if (r.status === 401 || /api key/i.test(String(j.error || ''))) { const e = new Error('bad key'); e.kind = 'key'; throw e; }
    if (r.status === 429 || /run out|out of searches|upgrade|plan/i.test(String(j.error || ''))) { const e = new Error('no searches left'); e.kind = 'quota'; throw e; }
  }
  async function getJson(url, ms) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetchImpl(url, { signal: ctl.signal }); return { r, j: await r.json().catch(() => ({})) }; } catch { const err = new Error('flight search failed'); err.kind = 'api'; throw err; } finally { clearTimeout(t); }
  }
  // Returns { done: true, result } or { done: false, id }.
  async function submit({ from, to, out, back, adults, nonstop }) {
    const q = new URLSearchParams({ engine: 'google_flights', departure_id: airportIds(from), arrival_id: airportIds(to), outbound_date: out, type: back ? '1' : '2', adults: String(adults || 1), currency: 'USD', hl: 'en', gl: 'us', async: 'true', api_key: apiKey });
    if (nonstop) q.set('stops', nonstop === 2 ? '2' : '1');
    // One carry-on per traveler, so every price includes its fee (owner, Dec 27).
    q.set('bags', '1');
    if (back) q.set('return_date', back);
    const { r, j } = await getJson(`${SERP}?${q}`, 6000);
    check(r, j);
    return answer(r, j);
  }
  function answer(r, j) {
    const st = String((j.search_metadata || {}).status || '');
    if (/process|queue/i.test(st) && !j.best_flights && !j.other_flights) return { done: false, id: String(j.search_metadata.id || '') };
    if (j.best_flights || j.other_flights) return { done: true, result: parse(j) };
    if (/no results|hasn't returned any results/i.test(String(j.error || ''))) return { done: true, result: { list: [], why: 'none' } };
    if (st === 'Success') return { done: true, result: parse(j) };
    const e = new Error('flight search failed'); e.kind = 'api'; e.status = r.status; throw e;
  }
  async function result(id) {
    if (!/^[a-f0-9]{10,40}$/i.test(String(id))) { const e = new Error('bad id'); e.kind = 'api'; throw e; }
    const { r, j } = await getJson(`https://serpapi.com/searches/${encodeURIComponent(id)}.json?api_key=${encodeURIComponent(apiKey)}`, 4000);
    check(r, j);
    return answer(r, j);
  }
  async function search({ from, to, out, back, adults, nonstop }) {
    const q = new URLSearchParams({ engine: 'google_flights', departure_id: airportIds(from), arrival_id: airportIds(to), outbound_date: out, type: back ? '1' : '2', adults: String(adults || 1), currency: 'USD', hl: 'en', gl: 'us', api_key: apiKey });
    if (nonstop) q.set('stops', nonstop === 2 ? '2' : '1');
    // One carry-on per traveler, so every price includes its fee (owner, Dec 27).
    q.set('bags', '1');
    if (back) q.set('return_date', back);
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
    let r;
    try { r = await fetchImpl(`${SERP}?${q}`, { signal: ctl.signal }); } catch (e) { const err = new Error('flight search failed'); err.kind = 'api'; throw err; } finally { clearTimeout(t); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || /api key/i.test(String(j.error || ''))) { const e = new Error('bad key'); e.kind = 'key'; throw e; }
    if (r.status === 429 || /run out|out of searches|upgrade|plan/i.test(String(j.error || ''))) { const e = new Error('no searches left'); e.kind = 'quota'; throw e; }
    if (!r.ok && !j.best_flights && !j.other_flights) { if (/no results/i.test(String(j.error || ''))) return { list: [] }; const e = new Error('flight search failed'); e.kind = 'api'; e.status = r.status; throw e; }
    const list = [...(j.best_flights || []), ...(j.other_flights || [])].map(shrink).filter(Boolean).sort((a, b) => (a.x ? 1 : 0) - (b.x ? 1 : 0) || a.p - b.p || a.m - b.m).slice(0, 15);
    const pi = j.price_insights || {};
    return { list, level: String(pi.price_level || ''), range: Array.isArray(pi.typical_price_range) ? pi.typical_price_range.map(Number).filter(Number.isFinite) : [], url: String((j.search_metadata || {}).google_flights_url || '') };
  }
  // Prices for one flight from the airline and the booking sites Google
  // Flights compares (Expedia, Priceline and others). One more search.
  async function book(f, { from, to, out, adults }) {
    const q = new URLSearchParams({ engine: 'google_flights', departure_id: airportIds(from), arrival_id: airportIds(to), outbound_date: out, type: '2', adults: String(adults || 1), currency: 'USD', hl: 'en', gl: 'us', booking_token: f.bt, api_key: apiKey });
    const { r, j } = await getJson(`${SERP}?${q}`, 9000);
    check(r, j);
    const opts = (j.booking_options || []).map((o) => o.together || o).map((o) => ({ who: String(o.book_with || '').trim(), p: Math.round(Number(o.price)), bags: (Array.isArray(o.baggage_prices) ? o.baggage_prices : []).map((x) => String(x).replace(/\s+/g, ' ').trim()).filter((x) => x && x.length <= 60).slice(0, 3) })).filter((o) => o.who && Number.isFinite(o.p));
    const seen = new Set();
    return opts.filter((o) => !seen.has(o.who.toLowerCase()) && seen.add(o.who.toLowerCase())).sort((a, b) => a.p - b.p).slice(0, 5);
  }
  const monthKey = () => 'flights:' + new Date(now()).toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7);
  async function used() { if (!store) return 0; try { return Number(await store.get(monthKey())) || 0; } catch { return 0; } }
  async function count() { if (store) await store.set(monthKey(), (await used()) + 1, 40 * 24 * 3600).catch(() => {}); }
  return { search, submit, result, book, used, count, limit };
}

// ---------- the phone part ----------
// ctx: menu, back, connect, log, store, emailTo (list), sendEmail, goOn.
function createFlightsPhone(flights, { now = () => Date.now() } = {}) {
  const KEY = (s) => 'fl:' + s.c;
  const HOME = 'fl-home';
  const clean = (s) => ({ ...s, fpb: undefined, fpbn: undefined, fa: undefined, fb: undefined, fo: undefined, fr: undefined, fp: undefined, pg: undefined, j: undefined });

  async function start(s, ctx, pre = '') {
    if (!flights) return ctx.menu({ ...s, s: 'info' }, pre + 'Flights need a free Serp A P I key. Add it on your website, on the Connections page, box 8. To go back, press star.');
    let home = null;
    if (ctx.store) home = await ctx.store.get(HOME).catch(() => null);
    const st = { ...clean(s), s: 'flfrom' };
    return ctx.menu(st, `${pre}Flights. Where do you fly from? Say the city or airport, like Newark.${home && home.code ? ` To fly from ${home.name} again, press 1.` : ''} To type the airport code on the keypad instead, press 2. To go back, press star.`, SAYH());
  }
  function askTo(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flto' }, `${pre}Where to? Say the city or airport. To type the airport code on the keypad instead, press 2. To go back, press star.`, SAYH()); }
  function askCode(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flcode' }, `${pre}Type the 3 letter airport code with the letters on your keys. For Newark, E W R, press 3 9 7. To go back, press star.`, CODE); }
  function askStops(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flstop' }, `${pre}For nonstop flights only, press 1. For flights with one stop at most, press 2. For all flights, press 3. To go back, press star.`); }
  // A place was picked: from, or to.
  function picked(s, ctx, a) {
    if (s.ft === 'to') {
      if (a.code === s.fa) return askTo(s, ctx, 'That is where you fly from. ');
      return askDate({ ...s, fb: a.code, fbn: a.name, ft: undefined, fc: undefined }, ctx, `${s.sk && s.fan ? `From ${s.fan}, to` : 'To'} ${a.name}. If that is wrong, press star. `);
    }
    // "flights to Newark" was said first: the destination is already known.
    if (s.fpb && s.fpb !== a.code) return askDate({ ...s, fa: a.code, fan: a.name, fb: s.fpb, fbn: s.fpbn, fpb: undefined, fpbn: undefined, ft: undefined, fc: undefined }, ctx, `From ${a.name}, to ${s.fpbn}. If that is wrong, press star. `);
    return askTo({ ...s, fa: a.code, fan: a.name, ft: undefined, fc: undefined }, ctx, `From ${a.name}. If that is wrong, press star. `);
  }
  // A spoken request with only one city ("flights from JFK", "a flight to
  // Newark"): that city is filled in, and only the other one is asked.
  async function startWith(s, ctx, { from, to } = {}) {
    if (!flights) return start(s, ctx);
    const fix = (t) => require('./heard').sectionFix('flights', String(t || '')).text;
    if (from) {
      const a = await placeFrom(fix(from), ctx);
      if (a && a.code) return picked({ ...clean(s), ft: 'from' }, ctx, a);
    }
    if (to) {
      const b = await placeFrom(fix(to), ctx);
      if (b && b.code) {
        const st = { ...clean(s), s: 'flfrom', fpb: b.code, fpbn: b.name };
        let home = null;
        if (ctx.store) home = await ctx.store.get(HOME).catch(() => null);
        return ctx.menu(st, `Flights to ${b.name}. Where do you fly from? Say the city or airport, like Newark.${home && home.code ? ` To fly from ${home.name} again, press 1.` : ''} To type the airport code on the keypad instead, press 2. To go back, press star.`, SAYH());
      }
    }
    return start(s, ctx);
  }
  function askDate(s, ctx, pre = '') {
    // The day said at the main menu ("flights to Tel Aviv December 17").
    if (s.fq) {
      const d = parseDay(String(s.fq), now());
      s = { ...s, fq: undefined };
      if (d) return askBack({ ...s, fo: d }, ctx, `${pre}Leaving ${sayDate(d)}. `);
    }
    return askDate0(s, ctx, pre);
  }
  function askDate0(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'fldate' }, `${pre}What day do you leave? Type the month and the day, 4 digits. For March 15, type 0 3 1 5. To go back, press star.`, DATE); }
  function askBack(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flret' }, `${pre}For one way, press 1. For a round trip, type the day you come back, the same way. To go back, press star.`, DATE); }
  function askPax(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flpax' }, `${pre}How many people are flying? Press 1 to 9. To go back, press star.`); }

  async function placeFrom(said, ctx) {
    const a = findAirport(said);
    if (a || !ctx.ask) return a;
    try {
      const r = await ctx.ask(`Which airport code (IATA, 3 letters) is the main airport for: ${String(said).slice(0, 80)}? Reply with only the 3-letter code.`, { timeoutMs: 6000 });
      const m = String(r.text || r.raw || '').match(/\b([A-Z]{3})\b/);
      return m ? { code: m[1], name: String(said).slice(0, 40) } : null;
    } catch { return null; }
  }

  async function key(s, k, speech, ctx) {
    switch (s.s) {
      case 'flfrom': {
        if (k === '*') return ctx.back(s);
        let a = null;
        if (k === '1' && ctx.store) a = await ctx.store.get(HOME).catch(() => null);
        else if (speech) a = await placeFrom(speech, ctx);
        if (k === '2') return askCode({ ...s, ft: 'from' }, ctx);
        if (!a || !a.code) return start(s, ctx, speech ? 'I did not catch that airport. Say it again, or press 2 to type its code. ' : '');
        return picked({ ...s, ft: 'from' }, ctx, a);
      }
      case 'flto': {
        if (k === '*') return start(s, ctx);
        if (k === '2') return askCode({ ...s, ft: 'to' }, ctx);
        const a = speech ? await placeFrom(speech, ctx) : null;
        if (!a || !a.code) return askTo(s, ctx, speech ? 'I did not catch that airport. Say it again, or press 2 to type its code. ' : '');
        return picked({ ...s, ft: 'to' }, ctx, a);
      }
      case 'flcode': {
        if (k === '*') return s.ft === 'to' ? askTo(s, ctx) : start(s, ctx);
        const list = airportsByKeys(k);
        if (!list.length) return askCode(s, ctx, 'I do not know an airport with that code. Try again, or press star to say it. ');
        if (list.length === 1) return picked(s, ctx, list[0]);
        return ctx.menu({ ...s, s: 'flpick', fc: k }, 'Which one? ' + list.slice(0, 8).map((a, i) => `For ${a.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
      }
      case 'flpick': {
        if (k === '*') return askCode(s, ctx);
        const a = airportsByKeys(s.fc)[Number(k) - 1];
        if (!a) return askCode(s, ctx, 'That key is not an option. ');
        return picked(s, ctx, a);
      }
      case 'fldate': {
        if (k === '*') return askTo(s, ctx);
        const d = parseDay(k, now());
        if (!d) return askDate(s, ctx, 'I could not use that date. ');
        return askBack({ ...s, fo: d }, ctx, `Leaving ${sayDate(d)}. `);
      }
      case 'flret': {
        if (k === '*') return askDate(s, ctx);
        if (k === '1') return askPax({ ...s, fr: undefined }, ctx, 'One way. ');
        const d = parseDay(k, now(), s.fo);
        if (!d) return askBack(s, ctx, 'I could not use that date. ');
        return askPax({ ...s, fr: d }, ctx, `Coming back ${sayDate(d)}. `);
      }
      case 'flpax': {
        if (k === '*') return askBack(s, ctx);
        if (!/^[1-9]$/.test(k)) return askPax(s, ctx, 'Press a number from 1 to 9. ');
        return askStops({ ...s, fp: Number(k) }, ctx);
      }
      case 'flstop': {
        if (k === '*') return askPax({ ...s, fz: undefined }, ctx);
        if (s.fz && k === '1') return askDate({ ...s, fz: undefined, fn: undefined }, ctx);
        if (s.fz && k === '2') k = s.fn === 1 ? '2' : '3';
        s = { ...s, fz: undefined };
        if (!/^[123]$/.test(k)) return askStops(s, ctx, 'That key is not an option. ');
        if ((await flights.used()) >= flights.limit) return ctx.menu({ ...s, s: 'info' }, `You already searched ${flights.limit} times this month, your limit. To go back, press star.`);
        const fn = k === '1' ? 1 : k === '2' ? 2 : undefined;
        return ctx.goOn({ ...s, s: 'flrun', fn, go: 1 }, fn === 1 ? 'One moment, I am looking for nonstop flights.' : fn === 2 ? 'One moment, I am looking for flights with one stop at most.' : 'One moment, I am looking for flights.');
      }
      case 'fll': return listKey(s, k, ctx);
      case 'flone': return oneKey(s, k, ctx);
      case 'flmail': return mailKey(s, k, ctx);
      case 'flagt': return agentKey(s, k, ctx);
      default: return start(s, ctx);
    }
  }

  async function run(s, ctx) {
    let r;
    const t0 = Date.now();
    try {
      if (!flights.submit) r = await flights.search({ from: s.fa, to: s.fb, out: s.fo, back: s.fr, adults: s.fp, nonstop: s.fn === 2 ? 2 : s.fn ? 1 : 0 });
      else {
        let a = s.fw ? { done: false, id: s.fw } : await flights.submit({ from: s.fa, to: s.fb, out: s.fo, back: s.fr, adults: s.fp, nonstop: s.fn === 2 ? 2 : s.fn ? 1 : 0 });
        // Check every 1.5 seconds for up to about 6 seconds in this step,
        // then say "still searching" and check again, for up to a minute.
        while (!a.done && Date.now() - t0 < 5500) {
          await new Promise((res) => setTimeout(res, s.fw || Date.now() - t0 > 1500 ? 1500 : 800));
          a = await flights.result(a.id);
        }
        if (!a.done) {
          const n = (s.fwn || 0) + 1;
          if (n > 8) { const e = new Error('slow'); e.kind = 'slow'; throw e; }
          return ctx.goOn({ ...s, s: 'flrun', fw: a.id, fwn: n, go: 1 }, n === 1 ? 'Still searching. Long trips can take half a minute.' : 'Still searching.');
        }
        r = a.result;
        s = { ...s, fw: undefined, fwn: undefined };
      }
    } catch (e) {
      s = { ...s, fw: undefined, fwn: undefined };
      ctx.log('flights', { step: 'search', kind: e.kind || 'internal' });
      if (e.kind === 'key') return ctx.menu({ ...s, s: 'info' }, 'Serp A P I did not accept your key. Check it on your website, on the Connections page. To go back, press star.');
      if (e.kind === 'quota') return ctx.menu({ ...s, s: 'info' }, 'Your free flight searches at Serp A P I are used up for this month. They come back next month. More searches need a paid plan, which can only be set up online, at serpapi.com, on a computer. Dialjet never takes card numbers by phone. To go back, press star.');
      return ctx.menu({ ...s, s: 'flpax' }, 'Sorry, the flight search is slow right now. To try again, press the number of people again. To go back, press star.');
    }
    await flights.count();
    ctx.log('flights', { step: 'search', found: r.list.length, why: r.list.length ? undefined : r.why || 'empty', stops: s.fn || 0 });
    if (ctx.store) await ctx.store.set(HOME, { code: s.fa, name: s.fan || s.fa }, 365 * 24 * 3600).catch(() => {});
    if (!r.list.length && s.fn) return ctx.menu({ ...s, s: 'flstop', fz: 1 }, `There are no ${s.fn === 1 ? 'nonstop flights' : 'flights with one stop or less'} that day. To hear ${s.fn === 1 ? 'flights with one stop at most' : 'all flights'}, press 2. To pick another day, press 1. To go back, press star.`);
    if (!r.list.length) return askDate(s, ctx, 'I found no flights for that day. Try another day. ');
    if (ctx.store) await ctx.store.set(KEY(s), r, TTL).catch(() => {});
    let deal = '';
    if (r.level === 'low') deal = 'Good news: prices are lower than usual for this trip. ';
    else if (r.level === 'high') deal = 'Prices are higher than usual for this trip. ';
    if (r.range.length === 2) deal += `It usually costs ${r.range[0]} to ${r.range[1]} dollars. `;
    const non = r.list.filter((f) => !f.x).length;
    const order = s.fn === 1 ? `I found ${r.list.length} nonstop flights, cheapest first. ` : s.fn === 2 && !non ? `I found ${r.list.length} flights with one stop, cheapest first. ` : non ? `I found ${r.list.length} flights. The ${non} nonstop ${non === 1 ? 'flight comes' : 'flights come'} first, cheapest first, then flights with stops. ` : `I found ${r.list.length} flights, all with stops, cheapest first. `;
    return page({ ...s, s: 'fll', pg: 0 }, ctx, r, `${order}${deal}`);
  }

  const people = (s) => (s.fp > 1 ? ` for ${s.fp} people` : '');
  const short = (f, i) => `${i + 1}. ${f.a}, ${f.x ? `${f.x} stop${f.x > 1 ? 's' : ''}` : 'nonstop'}, leaves ${sayTime(f.d)}, ${f.p} dollars.`;
  async function load(s, ctx) { return (ctx.store && (await ctx.store.get(KEY(s)).catch(() => null))) || null; }

  function page(s, ctx, r, pre = '') {
    const from = s.pg * PAGE;
    const items = r.list.slice(from, from + PAGE);
    const more = from + PAGE < r.list.length;
    const total = (s.fr ? `Prices are round trip${people(s)}` : `Prices are${people(s) || ' per person'}`) + ', with one carry-on bag included in the price, so the cheapest is the cheapest with that bag.';
    return ctx.menu(s, `${pre}${total} ${items.map((f, i) => short(f, from + i).replace(/^\d+/, String(i + 1))).join(' ')} Press a number to hear more and book.${more ? ' For more flights, press 8.' : ''}${s.pg ? ' To go back a page, press 7.' : ''} To search again, press 9. To go back, press star.`);
  }
  async function listKey(s, k, ctx) {
    if (k === '*') return ctx.back(s);
    if (k === '9') return start(s, ctx);
    const r = await load(s, ctx);
    if (!r) return start(s, ctx, 'That search expired. ');
    if (k === '8' && (s.pg + 1) * PAGE < r.list.length) return page({ ...s, pg: s.pg + 1 }, ctx, r);
    if (k === '7' && s.pg) return page({ ...s, pg: s.pg - 1 }, ctx, r);
    const j = s.pg * PAGE + Number(k) - 1;
    if (!/^[1-3]$/.test(k) || !r.list[j]) return page(s, ctx, r, 'That key is not an option. ');
    return one({ ...s, s: 'flone', j }, ctx, r);
  }

  function details(f, s) {
    const stops = f.x ? `${f.x} stop${f.x > 1 ? 's' : ''}${f.v.length ? `, in ${f.v.join(' and ')}` : ''}` : 'nonstop';
    return `${f.a}${f.fn ? `, flight ${f.fn.split(',')[0].replace(/\s+/g, ' ')}` : ''}. Leaves ${sayDate(f.d.slice(0, 10))} at ${sayTime(f.d)}, arrives ${sayTime(f.r)}. ${stops}, ${sayDur(f.m)} in all. ${f.p} dollars${s.fr ? ' round trip' : ''}${people(s)}, with one carry-on bag's fee included. ${sayBags(f.b)}`;
  }
  function one(s, ctx, r, pre = '') {
    const f = r.list[s.j];
    const phone = airlinePhone(f.a.split(' and ')[0]);
    const keys = `${phone && ctx.connect ? ` To call ${f.a.split(' and ')[0]} and book it, press 1.` : ''}${ctx.emailTo().length || ctx.addEmail ? ' To email the details and a booking link, press 2.' : ''}${ctx.connect && ctx.agents ? ' To have one of your agents book it for you, press 3.' : ''}${f.bt && flights.book ? ' To compare prices on booking sites, press 4.' : ''} To hear it again, press 5. To go back to the list, press star.`;
    return ctx.menu(s, `${pre}${details(f, s)}${keys}`);
  }
  async function oneKey(s, k, ctx) {
    const r = await load(s, ctx);
    if (!r || !r.list[s.j]) return start(s, ctx, 'That search expired. ');
    const f = r.list[s.j];
    if (k === '*') return page({ ...s, s: 'fll', j: undefined }, ctx, r);
    if (k === '5') return one(s, ctx, r);
    if (k === '1') {
      const phone = airlinePhone(f.a.split(' and ')[0]);
      const tell = `Tell them you want ${f.a.split(' and ')[0]} ${f.fn ? 'flight ' + f.fn.split(',')[0] : 'the flight'}, from ${f.fa.split('').join(' ')} to ${f.ta.split('').join(' ')}, on ${sayDate(f.d.slice(0, 10))}${s.fr ? `, coming back ${sayDate(s.fr)}` : ''}. You pay the airline yourself. `;
      ctx.log('flights', { step: 'call-airline' });
      const c = phone && ctx.connect ? ctx.connect({ ...s }, phone, f.a.split(' and ')[0], tell) : null;
      return c || one(s, ctx, r, 'I do not have a booking number for that airline. ');
    }
    if (k === '4' && f.bt && flights.book) {
      if ((await flights.used()) >= flights.limit) return one(s, ctx, r, `You already searched ${flights.limit} times this month, your limit. `);
      let opts = [];
      try { opts = await flights.book(f, { from: s.fa, to: s.fb, out: s.fo, adults: s.fp }); } catch (e) { return one(s, ctx, r, e.kind === 'quota' ? 'Your free flight searches are used up for this month. ' : 'Sorry, the booking sites did not answer. '); }
      await flights.count();
      ctx.log('flights', { step: 'booking-sites', found: opts.length });
      if (!opts.length) return one(s, ctx, r, 'No booking site prices came back for this flight. ');
      return one(s, ctx, r, `Prices for this flight${people(s)}: ${opts.map((o) => `${o.who}, ${o.p} dollars${o.bags && o.bags.length ? ` (${o.bags.join(', ')})` : ''}`).join('. ')}. To book, call the airline or use the emailed link. `);
    }
    if (k === '3' && ctx.connect && ctx.agents) {
      const list = await ctx.agents();
      if (!list.length) return one(s, ctx, r, `No agents are saved yet. To add one, ${require('./menumap').pressFrom('agents')}, then 8. `);
      if (list.length === 1) return toAgent(s, ctx, r, list[0]);
      return ctx.menu({ ...s, s: 'flagt' }, 'Which agent? ' + list.map((a, i) => `For ${a.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
    }
    if (k === '2') {
      const to = ctx.emailTo();
      if (!to.length) return ctx.addEmail ? ctx.addEmail(s, 'No one with an email address is in your address book yet. ') : one(s, ctx, r, 'No one with an email address is in your address book yet. ');
      return ctx.menu({ ...s, s: 'flmail' }, 'Who should get the email? ' + to.map((p, i) => `For ${p.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
    }
    return one(s, ctx, r, 'That key is not an option. ');
  }
  // An agent (like Shopasgo) books it with you on their line: Dialjet
  // reads the flight first so you can tell them, and never hears your card.
  function toAgent(s, ctx, r, a) {
    const f = r.list[s.j];
    const tell = `First, the flight to tell them. ${details(f, s)} From ${f.fa.split('').join(' ')} to ${f.ta.split('').join(' ')}. Type or say your card number only to them, on their line. Dialjet does not record this call or keep anything. `;
    ctx.log('flights', { step: 'agent' });
    return ctx.connect({ ...s, s: 'flone' }, a.number, a.name, tell) || one({ ...s, s: 'flone' }, ctx, r, 'I cannot call that number from here. ');
  }
  async function agentKey(s, k, ctx) {
    const r = await load(s, ctx);
    if (!r || !r.list[s.j]) return start(s, ctx, 'That search expired. ');
    if (k === '*') return one({ ...s, s: 'flone' }, ctx, r);
    const a = (await ctx.agents())[Number(k) - 1];
    if (!a) return ctx.menu(s, 'That key is not an option. Press a number, or star to go back.');
    return toAgent(s, ctx, r, a);
  }
  async function mailKey(s, k, ctx) {
    const r = await load(s, ctx);
    if (!r || !r.list[s.j]) return start(s, ctx, 'That search expired. ');
    if (k === '*') return one({ ...s, s: 'flone' }, ctx, r);
    const to = ctx.emailTo()[Number(k) - 1];
    if (!to) return ctx.menu(s, 'That key is not an option. Press a number, or star to go back.');
    const f = r.list[s.j];
    const text = [
      `Flight from ${s.fan || f.fa} to ${s.fbn || f.ta}`, '',
      `${f.a}${f.fn ? ', flight ' + f.fn : ''}`,
      `Leaves: ${f.d} (${f.fa})`, `Arrives: ${f.r} (${f.ta})`,
      f.x ? `Stops: ${f.x}${f.v.length ? ' (' + f.v.join(', ') + ')' : ''}` : 'Nonstop',
      s.fr ? `Return date: ${s.fr}` : 'One way',
      `Price: $${f.p}${s.fr ? ' round trip' : ''}${s.fp > 1 ? ' for ' + s.fp + ' people' : ''} (when searched; prices change)`, '',
      r.url ? `Book it on Google Flights: ${r.url}` : '',
      airlinePhone(f.a.split(' and ')[0]) ? `Or call ${f.a.split(' and ')[0]}: ${airlinePhone(f.a.split(' and ')[0]).replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}` : '',
    ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
    try {
      await ctx.sendEmail(to.email, `Flight: ${f.fa} to ${f.ta}, ${f.d.slice(0, 10)}, $${f.p}`, text);
      ctx.log('flights', { step: 'emailed' });
      return one({ ...s, s: 'flone' }, ctx, r, `Sent to ${to.name}. `);
    } catch (e) {
      ctx.log('flights', { step: 'email-failed', kind: e.kind || 'internal' });
      return one({ ...s, s: 'flone' }, ctx, r, 'Sorry, the email did not go through. ');
    }
  }

  async function render(s, opt, ctx) {
    const help = opt.help ? `Help. Say a city or airport, then type dates as month and day. I read the cheapest flights first. To book, I connect you to the airline${ctx.connect && ctx.agents ? ' or to one of your agents' : ''}, or email you the details. Dialjet never pays or takes card numbers. ` : '';
    switch (s.s) {
      case 'flrun': return run(s, ctx);
      case 'flto': return askTo(s, ctx, help);
      case 'fldate': return askDate(s, ctx, help);
      case 'flret': return askBack(s, ctx, help);
      case 'flpax': return askPax(s, ctx, help);
      case 'flstop': return askStops(s, ctx, help);
      case 'flcode': case 'flpick': return askCode(s, ctx, help);
      case 'fll': case 'flone': case 'flmail': case 'flagt': {
        const r = await load(s, ctx);
        if (!r || (s.s !== 'fll' && !r.list[s.j])) return start(s, ctx, help);
        return s.s === 'fll' ? page(s, ctx, r, help) : one({ ...s, s: 'flone' }, ctx, r, help);
      }
      default: return start(s, ctx, help);
    }
  }

  return { start, key, render, startWith };
}

module.exports = { bagsOf, sayBags, airportsByKeys, closeAirport, createFlights, createFlightsPhone, findAirport, parseDay, airlinePhone, shrink };
