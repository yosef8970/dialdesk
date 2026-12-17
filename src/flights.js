'use strict';
// Flights by phone (main menu 2, then 3). Search uses Google Flights
// through the caller's own free SerpApi key (serpapi.com, about 100 free
// searches a month). Dialdesk never takes card numbers and never pays:
// to book, the caller is connected to the airline's own booking line, or
// the details and a Google Flights link are emailed to someone in the
// address book (often the caller), only after pressing a key.
//
// s.s states: flfrom, flto, fldate, flret, flpax, flrun, fll (list),
// flone (one flight), flmail (email to whom).

const SERP = 'https://serpapi.com/search.json';
const TZ = 'America/New_York';
const PAGE = 3;
const TTL = 3600;
const SAY = { input: 'dtmf speech', timeout: 7, speechTimeout: 'auto' };
const DATE = { numDigits: 4, timeout: 5 };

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
  return a ? { code: NO_AIRPORT[a.code] || a.code, name: a.name } : null;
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
  };
}

function createFlights({ apiKey, fetchImpl = fetch, store = null, log = () => {}, now = () => Date.now(), limit = 80, timeoutMs = 9000 } = {}) {
  if (!apiKey) return null;
  async function search({ from, to, out, back, adults }) {
    const q = new URLSearchParams({ engine: 'google_flights', departure_id: from, arrival_id: to, outbound_date: out, type: back ? '1' : '2', adults: String(adults || 1), currency: 'USD', hl: 'en', gl: 'us', api_key: apiKey });
    if (back) q.set('return_date', back);
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
    let r;
    try { r = await fetchImpl(`${SERP}?${q}`, { signal: ctl.signal }); } catch (e) { const err = new Error('flight search failed'); err.kind = 'api'; throw err; } finally { clearTimeout(t); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || /api key/i.test(String(j.error || ''))) { const e = new Error('bad key'); e.kind = 'key'; throw e; }
    if (!r.ok && !j.best_flights && !j.other_flights) { if (/no results/i.test(String(j.error || ''))) return { list: [] }; const e = new Error('flight search failed'); e.kind = 'api'; e.status = r.status; throw e; }
    const list = [...(j.best_flights || []), ...(j.other_flights || [])].map(shrink).filter(Boolean).sort((a, b) => a.p - b.p || a.m - b.m).slice(0, 15);
    const pi = j.price_insights || {};
    return { list, level: String(pi.price_level || ''), range: Array.isArray(pi.typical_price_range) ? pi.typical_price_range.map(Number).filter(Number.isFinite) : [], url: String((j.search_metadata || {}).google_flights_url || '') };
  }
  const monthKey = () => 'flights:' + new Date(now()).toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7);
  async function used() { if (!store) return 0; try { return Number(await store.get(monthKey())) || 0; } catch { return 0; } }
  async function count() { if (store) await store.set(monthKey(), (await used()) + 1, 40 * 24 * 3600).catch(() => {}); }
  return { search, used, count, limit };
}

// ---------- the phone part ----------
// ctx: menu, back, connect, log, store, emailTo (list), sendEmail, goOn.
function createFlightsPhone(flights, { now = () => Date.now() } = {}) {
  const KEY = (s) => 'fl:' + s.c;
  const HOME = 'fl-home';
  const clean = (s) => ({ ...s, fa: undefined, fb: undefined, fo: undefined, fr: undefined, fp: undefined, pg: undefined, j: undefined });

  async function start(s, ctx, pre = '') {
    if (!flights) return ctx.menu({ ...s, s: 'info' }, pre + 'Flights need a free Serp A P I key. Add it on your website, on the Connect page, box 8. Press star for the main menu.');
    let home = null;
    if (ctx.store) home = await ctx.store.get(HOME).catch(() => null);
    const st = { ...clean(s), s: 'flfrom' };
    return ctx.menu(st, `${pre}Flights. Where do you fly from? Say the city or airport, like Newark.${home && home.code ? ` To fly from ${home.name} again, press 1.` : ''} Star goes back.`, SAY);
  }
  function askTo(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flto' }, `${pre}Where to? Say the city or airport. Star goes back.`, SAY); }
  function askDate(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'fldate' }, `${pre}What day do you leave? Type the month and the day, 4 digits. For March 15, type 0 3 1 5. Star goes back.`, DATE); }
  function askBack(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flret' }, `${pre}For one way, press 1. For a round trip, type the day you come back, the same way. Star goes back.`, DATE); }
  function askPax(s, ctx, pre = '') { return ctx.menu({ ...s, s: 'flpax' }, `${pre}How many people are flying? Press 1 to 9. Star goes back.`); }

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
        if (!a || !a.code) return start(s, ctx, speech ? 'I did not catch that airport. ' : '');
        return askTo({ ...s, fa: a.code, fan: a.name }, ctx, `From ${a.name}. `);
      }
      case 'flto': {
        if (k === '*') return start(s, ctx);
        const a = speech ? await placeFrom(speech, ctx) : null;
        if (!a || !a.code) return askTo(s, ctx, speech ? 'I did not catch that airport. ' : '');
        if (a.code === s.fa) return askTo(s, ctx, 'That is where you fly from. ');
        return askDate({ ...s, fb: a.code, fbn: a.name }, ctx, `To ${a.name}. `);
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
        if ((await flights.used()) >= flights.limit) return ctx.menu({ ...s, s: 'info' }, `You already searched ${flights.limit} times this month, your limit. Press star for the main menu.`);
        return ctx.goOn({ ...s, s: 'flrun', fp: Number(k), go: 1 }, 'One moment, I am looking for flights.');
      }
      case 'fll': return listKey(s, k, ctx);
      case 'flone': return oneKey(s, k, ctx);
      case 'flmail': return mailKey(s, k, ctx);
      default: return start(s, ctx);
    }
  }

  async function run(s, ctx) {
    let r;
    try {
      r = await flights.search({ from: s.fa, to: s.fb, out: s.fo, back: s.fr, adults: s.fp });
    } catch (e) {
      ctx.log('flights', { step: 'search', kind: e.kind || 'internal' });
      if (e.kind === 'key') return ctx.menu({ ...s, s: 'info' }, 'Serp A P I did not accept your key. Check it on your website, on the Connect page. Press star for the main menu.');
      return ctx.menu({ ...s, s: 'flpax' }, 'Sorry, the flight search is slow right now. To try again, press the number of people again. Star goes back.');
    }
    await flights.count();
    ctx.log('flights', { step: 'search', found: r.list.length });
    if (ctx.store) await ctx.store.set(HOME, { code: s.fa, name: s.fan || s.fa }, 365 * 24 * 3600).catch(() => {});
    if (!r.list.length) return askDate(s, ctx, 'I found no flights for that day. Try another day. ');
    if (ctx.store) await ctx.store.set(KEY(s), r, TTL).catch(() => {});
    let deal = '';
    if (r.level === 'low') deal = 'Good news: prices are lower than usual for this trip. ';
    else if (r.level === 'high') deal = 'Prices are higher than usual for this trip. ';
    if (r.range.length === 2) deal += `It usually costs ${r.range[0]} to ${r.range[1]} dollars. `;
    return page({ ...s, s: 'fll', pg: 0 }, ctx, r, `I found ${r.list.length} flights, cheapest first. ${deal}`);
  }

  const people = (s) => (s.fp > 1 ? ` for ${s.fp} people` : '');
  const short = (f, i) => `${i + 1}. ${f.a}, ${f.x ? `${f.x} stop${f.x > 1 ? 's' : ''}` : 'nonstop'}, leaves ${sayTime(f.d)}, ${f.p} dollars.`;
  async function load(s, ctx) { return (ctx.store && (await ctx.store.get(KEY(s)).catch(() => null))) || null; }

  function page(s, ctx, r, pre = '') {
    const from = s.pg * PAGE;
    const items = r.list.slice(from, from + PAGE);
    const more = from + PAGE < r.list.length;
    const total = s.fr ? `Prices are round trip${people(s)}.` : `Prices are${people(s) || ' per person'}.`;
    return ctx.menu(s, `${pre}${total} ${items.map((f, i) => short(f, from + i).replace(/^\d+/, String(i + 1))).join(' ')} Press a number to hear more and book.${more ? ' For more flights, 8.' : ''}${s.pg ? ' Back a page, 7.' : ''} To search again, 9. Star goes back.`);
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
    return `${f.a}${f.fn ? `, flight ${f.fn.split(',')[0].replace(/\s+/g, ' ')}` : ''}. Leaves ${sayDate(f.d.slice(0, 10))} at ${sayTime(f.d)}, arrives ${sayTime(f.r)}. ${stops}, ${sayDur(f.m)} in all. ${f.p} dollars${s.fr ? ' round trip' : ''}${people(s)}.`;
  }
  function one(s, ctx, r, pre = '') {
    const f = r.list[s.j];
    const phone = airlinePhone(f.a.split(' and ')[0]);
    const keys = `${phone && ctx.connect ? ` To call ${f.a.split(' and ')[0]} and book it, press 1.` : ''}${ctx.emailTo().length ? ' To email the details and a booking link, press 2.' : ''} To hear it again, 5. Star goes back to the list.`;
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
    if (k === '2') {
      const to = ctx.emailTo();
      if (!to.length) return one(s, ctx, r, 'No one with an email address is in your address book yet. ');
      return ctx.menu({ ...s, s: 'flmail' }, 'Email it to: ' + to.map((p, i) => `${p.name}, ${i + 1}.`).join(' ') + ' Star goes back.');
    }
    return one(s, ctx, r, 'That key is not an option. ');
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
    const help = opt.help ? 'Help. Say a city or airport, then type dates as month and day. I read the cheapest flights first. To book, I connect you to the airline, or email you the details. Dialdesk never pays or takes card numbers. ' : '';
    switch (s.s) {
      case 'flrun': return run(s, ctx);
      case 'flto': return askTo(s, ctx, help);
      case 'fldate': return askDate(s, ctx, help);
      case 'flret': return askBack(s, ctx, help);
      case 'flpax': return askPax(s, ctx, help);
      case 'fll': case 'flone': case 'flmail': {
        const r = await load(s, ctx);
        if (!r || (s.s !== 'fll' && !r.list[s.j])) return start(s, ctx, help);
        return s.s === 'fll' ? page(s, ctx, r, help) : one({ ...s, s: 'flone' }, ctx, r, help);
      }
      default: return start(s, ctx, help);
    }
  }

  return { start, key, render };
}

module.exports = { createFlights, createFlightsPhone, findAirport, parseDay, airlinePhone, shrink };
