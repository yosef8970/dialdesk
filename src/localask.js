'use strict';
// Answers the assistant can give at once, from what is already here: the
// owner's own calendar, tasks, people and shuls, and Dialjet's lists of
// minyanim, trips and stores. Free, and nothing private goes to any other
// company. Used by the Assistant app (src/shop/phonehelp.js).
//
//   answer(question, { store, now, today, tz, lat, lng, zip })
//     -> null, or { say, rows: [{ t, s, to, mi, c }], app: [v, name],
//          act: { a, f: { form fields }, what, say } }   (asked before it is done)
//
// It only answers what it surely understands; everything else is left for the
// ready answers and for the AI.
const { lookupZip, findTown } = require('./zips');
const decency = require('./decency');
const Z = require('./zmanim');
const R = require('./reminders');
const enc = encodeURIComponent;
const list = async (store, k) => { const l = await store.get(k).catch(() => null); return Array.isArray(l) ? l.filter((x) => x && x.id) : []; };
const tel = (v) => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || ''); };
const okTel = (v) => !decency.badNumber(String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''));
const c12 = (h) => { const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}:${String(b).padStart(2, '0')} ${a < 12 ? 'AM' : 'PM'}`; };
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const nice = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const dayWord = (d, t) => (d === t ? 'today' : d === plus(t, 1) ? 'tomorrow' : nice(d));

// The neighborhoods and towns people here mean, by the ZIP code of the middle.
const HERE = { 'boro park': '11219', 'borough park': '11219', flatbush: '11230', midwood: '11230', williamsburg: '11211', 'crown heights': '11213', 'marine park': '11234', 'kew gardens hills': '11367', queens: '11367', 'five towns': '11559', 'far rockaway': '11691', lawrence: '11559', 'staten island': '10314', monroe: '10950', 'kiryas joel': '10950', 'kiryas yoel': '10950', 'kiryas yoil': '10950', kj: '10950', 'new square': '10977', skver: '10977', willi: '11211', 'willy b': '11211', bp: '11219', bloomingburg: '12721', 'sunset park': '11220', 'sea gate': '11224', canarsie: '11236', 'sheepshead bay': '11235', 'spring valley': '10977', suffern: '10901', lakewood: '08701', jackson: '08527', 'toms river': '08753', howell: '07731', linden: '07036', passaic: '07055', clifton: '07012', bergenfield: '07621', englewood: '07631', edison: '08817', manhattan: '10001', 'washington heights': '10033', bronx: '10463', riverdale: '10463' };
function place(said) {
  const t = String(said || '').toLowerCase().replace(/[^a-z .'-]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^the /, ''), k = t.replace(/ (ny|nj|brooklyn|new york|new jersey)$/, '');
  if (Object.prototype.hasOwnProperty.call(HERE, k)) { const z = lookupZip(HERE[k]); if (z) return { ...z, city: ({ kj: 'Kiryas Joel', 'kiryas yoel': 'Kiryas Joel', 'kiryas yoil': 'Kiryas Joel', willi: 'Williamsburg', 'willy b': 'Williamsburg', bp: 'Boro Park', skver: 'New Square' })[k] || k.replace(/\b[a-z]/g, (c) => c.toUpperCase()) }; }
  return findTown(t);
}

// "in Monsey", "near 08701": where, and the question without it.
function where(q, c) {
  const z = /\b(\d{5})\b/.exec(q); if (z && lookupZip(z[1])) { const p = lookupZip(z[1]); return { lat: p.lat, lng: p.lon, name: p.city, zip: z[1], rest: q.replace(z[0], ' ').replace(/\b(in|near|at|around)\s*$/i, '') }; }
  const m = /\b(?:in|near|around|at)\s+(?!me\b|the\b|my\b|home\b|an?\b|\d)([a-z][a-z .'-]{2,30}?)(?:\s+(?:today|tonight|tomorrow|now|this|next|on|with|for|that|within)\b.*)?$/i.exec(q);
  if (m) { const t = place(m[1].trim()); if (t && Number.isFinite(t.lat)) return { lat: t.lat, lng: t.lon, name: t.city, zip: t.zip || '', rest: q.replace(new RegExp(`\\b(?:in|near|around|at)\\s+${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), ' ') }; }
  // A place was said and is not known: never answered as if it was home.
  return { lat: c.lat, lng: c.lng, name: '', zip: '', rest: q, lost: !!m && !/^(shul|town|bed|person|english|yiddish|hebrew|winter|summer|spring|general)\b/i.test(m[1]) };
}

// "Shkia Lakewood tomorrow", "Mincha Boro Park": what is left without the
// other words is a place, so it is read as "in Lakewood".
function placed(q, words) {
  if (/\b(in|near|around|at)\b/i.test(q)) return q;
  const left = q.replace(words, ' ').replace(/\b(today|tonight|tomorrow|now)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return left.length > 3 && place(left) ? `${q.replace(new RegExp(left.replace(/ /g, '\\s+'), 'i'), ' ')} in ${left}`.replace(/\s+/g, ' ').replace(/^(.*?)\s*\b(today|tonight|tomorrow)\b(.*)$/i, '$1$3 $2') : q;
}

async function minyan(q0, c) {
  let q = q0;
  if (!/\b(minyan|minyanim|shacharis|shachris|mincha|minchah|maariv|ma'?ariv|daven(ing)?)\b/i.test(q) || /mincha gedol|mincha ketan|\bplag\b/i.test(q) || /\b(what does|why|how (do|to|long)|mean|history|words)\b/i.test(q)) return null;
  // "Maariv 9:30 Boro Park": the ones close to that time.
  const hm = /\b(?:at |around |about )?(\d{1,2}):(\d\d)(?: ?([ap])\.?m\b\.?)?|\b(?:at |around |about )(\d{1,2})(?: ?([ap])\.?m\b\.?)?(?!\d)/i.exec(q); if (hm) q = q.replace(hm[0], ' ').replace(/\s+/g, ' ').trim();
  q = placed(q, /\b(shacharis|shachris|mincha|minchah|maariv|ma'?ariv|minyan|minyanim|davening|daven|times?|next|when|is|the|a)\b/gi);
  const S = require('./shultimes'), mine = (await list(c.store, 'ph-shul')).map((x) => require('./shop/phoneshul').own(x));
  const p = /shach/i.test(q) ? 's' : /mincha/i.test(q) ? 'm' : /ma'?ariv/i.test(q) ? 'a' : '', w = where(q, c), link = `&v=shul${p ? '&k=' + p : ''}${w.zip ? '&zip=' + w.zip : ''}`;
  // A shul by its name comes first: "When is Mincha at Bais Medrash Elyon"
  const n = w.name ? '' : w.rest.replace(/\b(when|what|whats|time|times|is|are|the|does|do|they|there|a|an|next|today|tonight|tomorrow|now|near|me|my|home|minyan|minyanim|shacharis|shachris|mincha|minchah|maariv|ma'?ariv|daven(ing)?|start|at|in|for|of|closest|nearest|find|show|list|where|can|i|any|shul|shuls|weekday|every|all|some|list|need|please|latest|late|early|earliest|have)\b/gi, ' ').replace(/[^\p{L}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (n.length > 3) {
    const own = mine.filter((x) => S.listed && require('./localdata').norm(x.name).includes(require('./localdata').norm(n))), l = [...own, ...S.named(n, '', 6).filter((x) => !own.some((y) => y.id === x.id))].slice(0, 4);
    if (!l.length) return null;
    const row = (x) => ({ t: x.name, s: [[x.address, x.city].filter(Boolean).join(', '), ...S.week(x.times).filter((y) => !p || y.p === p).map((y) => `${S.P[y.p]}, ${y.days}: ${y.times}`), x.times.length ? `${x.from === 'you' ? 'Times you typed' : ['From ' + (x.from || 'our list'), x.date].filter(Boolean).join(', ')}` : 'No times are listed'].filter(Boolean).join('. '), to: '&v=shul&s=one' + (x.my ? '&id=' + x.my.id : '&sk=' + enc(x.id)), mi: 'synagogue', c: '#1f4a6b' });
    return { say: l.some((x) => x.times.length) ? 'This is what is listed. Times change, so confirm with the shul.' : 'These shuls are listed, with no times yet. Open one to read its website or to type its times.', rows: l.map(row), app: ['shul', 'Shuls'] };
  }
  if (w.lost) return null;
  const day = /\btomorrow\b/i.test(q) ? Date.parse(plus(c.today, 1) + 'T17:00:00Z') : undefined;
  const r = S.next(w.lat, w.lng, { now: c.now, p, km: 8, extra: w.name ? [] : mine.filter((x) => x.times.length), ...(day ? { day } : {}) }), at = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: r.info.tz, hour: 'numeric', minute: '2-digit' });
  const wh = w.name ? `in ${w.name}` : c.home ? 'near you' : 'in New York City';
  if (r.info.shabbos || r.info.yomTov) return { say: 'Our lists have only weekday times. Please ask the shul for that day.', app: ['shul', 'Shuls'], to: link };
  if (hm) {
    const ap = (hm[3] || hm[5] || (p === 's' ? 'a' : p ? 'p' : '')).toLowerCase(), h = Number(hm[1] || hm[4]) % 12, m = Number(hm[2] || 0), all = S.next(w.lat, w.lng, { now: c.now, p, km: 8, extra: w.name ? [] : mine.filter((x) => x.times.length), day: day || c.now }).list;
    const off = (x) => { const [a, b] = new Date(x.ms).toLocaleTimeString('en-GB', { timeZone: r.info.tz, hour: '2-digit', minute: '2-digit' }).split(':').map(Number); return Math.min(...(ap ? [h + (ap === 'p' ? 12 : 0)] : [h, h + 12]).map((y) => Math.abs(a * 60 + b - y * 60 - m))); };
    r.list = all.filter((x) => off(x) <= 30).sort((a, b) => off(a) - off(b));
    if (!r.list.length) return { say: `Our lists have no ${p ? S.P[p] : 'minyan'} ${wh} within half an hour of that time.`, app: ['shul', 'Shuls'], to: link };
  }
  const l = /\b(late|latest)\b/i.test(q) ? r.list.slice(-6).reverse() : r.list.slice(0, 6);
  if (!l.length) return { say: `Our lists have no ${p ? S.P[p] : 'minyan'} ${wh} ${day ? 'for tomorrow' : 'in the coming hours'}. You can look farther, or add your own shul's times.`, app: ['shul', 'Shuls'], to: link };
  return { say: `${p ? S.P[p] : 'The coming minyanim'} ${wh}${day ? ' tomorrow' : ''}. Times change with the season, so confirm with the shul.`, rows: l.map((x) => ({ t: `${at(x.ms)}, ${x.shul.name}`, s: [p ? '' : S.P[x.p], x.shul.address, x.shul.from ? 'from ' + (x.shul.from === 'you' ? 'your own times' : x.shul.from) : ''].filter(Boolean).join(', '), to: '&v=shul&s=one' + (x.shul.my ? '&id=' + x.shul.my.id : '&sk=' + enc(x.shul.id)), mi: 'synagogue', c: '#1f4a6b' })), app: ['shul', 'All of them'], to: link + (day ? '&d=1' : '') };
}

const ZM = [['candles', /candle ?-?light(?:ing)?|licht|when (?:does|will) shabb\w+ (?:start|begin|come in)|when is shabb\w+$/i, 'Candle lighting'], ['shma', /krias shema|sof zman|shema\b/i, 'The last time for Krias Shema'], ['tfila', /zman tefil/i, 'The last time for Shacharis'], ['plag', /plag/i, 'Plag hamincha'], ['mg', /mincha gedola?h?/i, 'Mincha gedola'], ['chatzos', /chatzos/i, 'Chatzos'], ['neitz', /\bneitz\b|netz\b|sunrise/i, 'Sunrise'], ['alos', /\balos\b/i, 'Alos'], ['shkia', /shkia|shkiah|sunset/i, 'Shkia'], ['tzeis', /tzeis|nightfall/i, 'Nightfall']];
function zmanim(q0, c) {
  let q = q0;
  const k = ZM.find((x) => x[1].test(q)); q = k ? placed(q, new RegExp(`${k[1].source}|\\b(sof|zman|krias|shma|hamincha|gedola|hashachar|ing|when|whats|what's|what|is|the|time|times|of|for|tell me)\\b`, 'gi')) : q;
  if (/\b(boat|trip|rides?|cruise|end|ends|over|out)\b/i.test(q)) return null;
  if (!k || !/\b(when|what'?s|what time|time|today|tomorrow|this|in|zman)\b|^\s*\w+( \w+){0,3}\s*\??$/i.test(q) || /\b(mean|why|halach|allowed|may i|can i)\b/i.test(q)) return null;
  const w = where(q, c); if (w.lost) return null; const day0 = /\btomorrow\b/i.test(q) ? plus(c.today, 1) : c.today; let i, d = day0;
  if (k[0] === 'candles') { for (let n = 0; n < 9; n++) { i = Z.dayInfo(w.lat, w.lng, Date.parse(plus(day0, n) + 'T17:00:00Z')); d = plus(day0, n); if (Number.isFinite(i.candles)) break; } } else i = Z.dayInfo(w.lat, w.lng, Date.parse(d + 'T17:00:00Z'));
  const ms = k[0] === 'candles' ? i.candles : i.t[k[0]]; if (!Number.isFinite(ms)) return null;
  return { say: `${k[2]} ${dayWord(d, c.today)} in ${w.name || (c.home || 'New York City')} is ${new Date(ms).toLocaleTimeString('en-US', { timeZone: i.tz, hour: 'numeric', minute: '2-digit' })}.`, app: ['zmanim', 'Zmanim'] };
}

const AREA_WORD = [['hud', /catskill|hudson valley/i], ['upny', /upstate|niagara/i], ['snj', /south jersey|shore|lakewood/i], ['nnj', /north jersey/i], ['nyc', /new york city|brooklyn|long island|queens/i], ['pa', /pennsylvania|poconos|lancaster/i], ['ct', /connecticut/i], ['so', /florida|miami|orlando/i], ['il', /israel|eretz yisroel|jerusalem|yerushalayim/i], ['ca', /canada|toronto|montreal/i]];
function trips(q, c) {
  if (!/\b(trips?|day out|outings?|places? to go|where (can|should|could) we go|chol hamoed|things to do|zoos?|aquariums?|farms?|picking|boat rides?|trains? ride|museums?|playgrounds?|hik(e|es|ing)|waterfalls?|skating|bowling|picnic|caves?|amusement)\b/i.test(q) || /\b(farm animals mean|buy|price of|how (do|to|much|many|long)|for (a|the|my|our) trip|what (does|do|did|should)|why|who|invented)\b|^what is (a|an|the)\b/i.test(q)) return null;
  const T = require('./trips'), w = where(q, c), o = { lat: w.lat, lng: w.lng }, f = [];
  if (w.lost && !AREA_WORD.some((x) => x[1].test(q)) && !/\bin (chol hamoed|the)\b/i.test(q)) return null;
  const h = /(?:within|less than|under|up to|in)?\s*(\d+|an?|one|two|three|half an?)\s*(hours?|minutes?|min)\b/i.exec(q);
  if (h) { const n = { a: 1, an: 1, one: 1, two: 2, three: 3 }[h[1].toLowerCase()] || (/half/i.test(h[1]) ? 0.5 : Number(h[1])); o.max = /min/i.test(h[2]) ? n : n * 60; }
  if (/\bfree\b/i.test(q)) { o.cost = 'free'; f.push('free'); }
  if (/\b(indoors?|rain(y|ing)?|cold day)\b/i.test(q)) { o.place = 'indoor'; f.push('indoors'); } else if (/\boutdoors?\b/i.test(q)) { o.place = 'outdoor'; f.push('outdoors'); }
  if (/\bstroller\b/i.test(q)) { o.tag = 'stroller'; f.push('good with a stroller'); } else if (/\bpicnic\b/i.test(q)) { o.tag = 'picnic'; f.push('with picnic tables'); }
  const kind = (/\bzoos?|aquarium|animals\b/i.test(q) && 'zoo') || (/\bfarms?|picking\b/i.test(q) && 'farm') || (/\bboats?\b/i.test(q) && 'boat') || (/\btrains?\b/i.test(q) && 'train') || (/\bmuseums?\b/i.test(q) && 'museum') || (/\bplaygrounds?\b/i.test(q) && 'play') || (/\bhik/i.test(q) && 'hike') || (/\bcaves?\b/i.test(q) && 'cave') || (/\bamusement\b/i.test(q) && 'fun') || '';
  if (kind) o.kind = kind; if (/\bskating\b/i.test(q)) o.q = 'skating'; else if (/\bbowling\b/i.test(q)) o.q = 'bowl'; else if (/\bwaterfalls?\b/i.test(q)) { o.tag = 'falls'; }
  if (!w.name) { const a = AREA_WORD.find((x) => x[1].test(q)); if (a) { o.area = a[0]; f.push('in ' + T.AREAS.find((x) => x[0] === a[0])[1]); } }
  const l = T.find(o), url = '&v=trips&s=list' + [['g', o.kind], ['ar', o.area], ['w', o.place], ['fr', o.cost && '1'], ['t', o.tag], ['q', o.q], ['m', o.max && ['30', '60', '90', '120', '180'].find((x) => Number(x) >= o.max)], ['zip', w.zip]].filter((x) => x[1]).map((x) => `&${x[0]}=${x[1]}`).join('');
  if (!l.length) return { say: 'No trip in our list fits all of that. Try fewer words or a longer drive.', app: ['trips', 'Trips'] };
  return { say: `${l.length.toLocaleString('en-US')} ${l.length === 1 ? 'trip fits' : 'trips fit'}${f.length ? ' (' + f.join(', ') + ')' : ''}. The closest${w.name ? ' to ' + w.name : ''} first. Call before you go.`, rows: l.slice(0, 6).map((x) => { const g = T.KINDS[T.KIND[x.kind]] || T.KINDS[T.KINDS.length - 1]; return { t: x.name, s: [[x.town, x.st].filter(Boolean).join(', '), x.mins != null ? T.drive(x.km) : '', x.cost === 'free' ? 'free' : ''].filter(Boolean).join(', '), to: '&v=trips&s=one&tk=' + enc(T.idOf(x)), mi: g[2], c: g[3] }; }), app: ['trips', 'All of them'], to: url };
}

async function people(q, c) {
  const m = /^(?:what(?:'s| is|s)|tell me|give me|find|get|show(?: me)?|look up|i need|i'?m looking for|can i (?:have|get)|do you have|do i have)?\s*(?:the )?(?:phone |cell |home |telephone )?(?:number|address)s? (?:of|for) (?:the )?(.+?)\??$/i.exec(q) || /^(?:what(?:'s| is|s)|tell me|give me|find|get|show(?: me)?|look up|i need|i'?m looking for|can i (?:have|get)|do you have|do i have)?\s*(?:the )?(.{2,50}?)(?:'s|s'|s|) (?:phone |cell |home |telephone )?(?:number|address)\??$/i.exec(q);
  if (!m) return null;
  const n = m[1].replace(/\bfamily\b/i, '').trim(); if (n.length < 2 || /^(my|your|the|a|this|account|order|tracking|social security|routing)$/i.test(n)) return null;
  const F = require('./families'), town = (/\s+(?:in|from) ([a-z ]{3,30})$/i.exec(n) || [])[1] || '', who = town ? n.replace(/\s+(?:in|from) [a-z ]{3,30}$/i, '') : n, ws = F.low(who).split(' ').filter(Boolean);
  const [ppl, fam, own] = await Promise.all([list(c.store, 'ph-people'), F.all(c.store).catch(() => []), list(c.store, 'ph-dirown')]);
  const fits = (t) => { const w = F.low(t).split(' '); return ws.every((x) => w.some((y) => y.startsWith(x) || (x.length > 4 && y === x.replace(/s$/, '')))); };
  const rows = [
    ...ppl.filter((x) => fits(x.n) && (x.ph || x.a)).slice(0, 4).map((x) => ({ t: x.n, s: [x.ph && okTel(x.ph) && tel(x.ph), x.p2 && okTel(x.p2) && tel(x.p2), x.a].filter(Boolean).join(', '), to: '&v=people&i=' + x.id, mi: 'contacts', c: '#1f6b4f' })),
    ...F.search(fam, who, town).slice(0, 5).map((x) => ({ t: F.nameOf(x), s: [...(x.p || []).filter((y) => okTel(y[1])).map((y) => `${y[0]} ${tel(y[1])}`), x.a, x.t].filter(Boolean).join(', '), to: '&v=fam&s=one&id=' + x.id, mi: 'family_restroom', c: '#7b3a4e' })),
    ...own.filter((x) => fits(x.n)).slice(0, 3).map((x) => ({ t: x.n, s: [x.p && okTel(x.p) && tel(x.p), x.a].filter(Boolean).join(', '), to: '&v=dir&s=own', mi: 'edit', c: '#7b3f1d' })),
  ];
  if (rows.length) return { say: 'From your own phone:', rows };
  const hits = await require('./directory').find(c.store, who, town, 3).catch(() => []);
  if (hits.length) return { say: 'From your own 411 list. Numbers can change.', rows: hits.map((h) => ({ t: h.name, s: [h.phones[0].length === 10 ? tel(h.phones[0]) : h.phones[0], h.town, h.source && 'from ' + h.source].filter(Boolean).join(', '), to: '&v=dir&s=priv', mi: 'lock', c: '#34476b' })) };
  const st = require('./shop/phonedir').search(who).slice(0, 4), D = require('./jdir-data');
  if (st.length && ws.length > 1) return { say: 'Not in your own lists. The directory has these; open one and press "Phone and hours".', rows: st.map((i) => ({ t: D.rows[i][0], s: [D.rows[i][5], D.rows[i][4] || D.rows[i][3]].filter(Boolean).join(', '), to: '&v=dir&s=one&i=' + i, mi: 'storefront', c: '#7b3f1d' })) };
  return null;
}

async function plans(q, c) {
  const t = q.toLowerCase(), O = require('./organizer');
  if (/\b(birthday|birthdays|anniversar|yahrzeit)/.test(t) && /\b(when|next|coming|whose|who|my|show|list)\b/.test(t) && !/\b(gifts?|presents?|cakes?|cards?|part(y|ies)|ideas?|wish|poem|song|how)\b/.test(t)) {
    const l = await list(c.store, 'ph-days'), w = t.replace(/\b(when|is|whens|next|coming|whose|who|my|show|list|the|birthday|birthdays|anniversary|yahrzeit|of|for|s)\b|[^a-z ]/g, ' ').trim().split(/\s+/).filter(Boolean), hit = l.filter((x) => w.every((y) => String(x.n).toLowerCase().includes(y)));
    return { say: hit.length ? 'From Birthdays:' : 'That is not saved in Birthdays yet.', rows: hit.slice(0, 8).map((x) => ({ t: x.n, s: x.d ? nice(x.d) : '', to: '&v=days', mi: 'cake', c: '#a0427c' })), app: ['days', 'Birthdays'] };
  }
  const u = O.understand(q.replace(/\?+$/, ''), c.today);
  const clock = (() => { const d = new Date(c.now).toLocaleTimeString('en-GB', { timeZone: c.tz, hour: '2-digit', minute: '2-digit' }).split(':').map(Number); return d[0] * 60 + d[1]; })();
  if (u && u.k === 'r' && u.add) {
    const r = O.reminderOf(u.add, { d: c.today, m: clock }), wake = !!u.wake, tt = r.t || (wake ? 'Good morning. This is your wake-up call' : '');
    if (!tt || !r.h) return { say: r.h ? 'What should the reminder say? Try: remind me to call the school tomorrow at 3.' : 'What time should it ring? Try: remind me to call the school tomorrow at 3.', app: ['rem', 'Reminders'] };
    if (r.d === c.today && !r.r && Number(r.h.slice(0, 2)) * 60 + Number(r.h.slice(3)) <= clock) return { say: `${c12(r.h)} today has already passed. Which day should it ring?`, app: ['rem', 'Reminders'] };
    return { say: `Should I save this reminder?`, act: { a: 'phrem', f: { t: tt, d: r.d, h: r.h, r: r.r }, what: tt, say: `${r.r ? (R.REPEATS[r.r] || '') + ', ' : ''}${dayWord(r.d, c.today)} at ${c12(r.h)}`, mi: 'notifications' }, app: ['rem', 'Reminders'] };
  }
  if (u && u.k === 'c' && u.add) {
    const e = O.eventOf(u.add, c.today); if (!e.d || !e.t) return { say: 'Which day is it? Try: add dentist to my calendar Tuesday at 3.', app: ['cal', 'Calendar'] };
    return { say: 'Should I put this in your calendar?', act: { a: 'phevent', f: { t: e.t, d: e.d, h: e.h }, what: e.t, say: `${dayWord(e.d, c.today)}${e.h ? ' at ' + c12(e.h) : ''}`, mi: 'calendar_month' }, app: ['cal', 'Calendar'] };
  }
  if (u && u.k === 't' && u.add) return { say: 'Should I add this to your to-do list?', act: { a: 'phtodo', f: { t: u.add.slice(0, 120) }, what: u.add.slice(0, 120), say: 'To do', mi: 'checklist' }, app: ['todo', 'To do'] };
  if (u && u.k === 'n' && u.add) return { say: 'Should I save this note?', act: { a: 'phnote', f: { text: u.add }, what: u.add, say: 'Notes', mi: 'sticky_note' }, app: ['notes', 'Notes'] };
  const rev = /^(?:add|put) (?:to|on) (?:my |the )?(.{2,40}?) ?list(?: to|:)? (.{2,80})$/i.exec(q), add = rev ? [rev[0], rev[2], rev[1]] : /^(?:please )?(?:add|put) (.{2,80}?) (?:to|on) (?:my |the )?(.{2,40}?) ?list$/i.exec(q);
  if (add) {
    const l = await list(c.store, 'ph-lists'), x = l.find((y) => y.n.toLowerCase().includes(add[2].toLowerCase())) || (/shop|grocer/i.test(add[2]) && l.find((y) => /shop|grocer/i.test(y.n)));
    return x ? { say: `Should I add this to "${x.n}"?`, act: { a: 'phlist', f: { do: 'add', id: x.id, t: add[1].replace(/ and /gi, ', ') }, what: add[1], say: x.n, mi: 'checklist' }, app: ['lists', 'Lists'] } : { say: `You have no list called "${add[2]}" yet. Make it in Lists, and then I can add to it.`, app: ['lists', 'Lists'] };
  }
  const mine = u && u.k === 'c' ? { d: u.d || '', find: u.find } : /\b(this|coming|next) week\b/.test(t) && /\b(do i have|my (calendar|plans|schedule|appointments)|what.?s on)\b/.test(t) ? { d: '', week: 1 } : null;
  if (mine) {
    const l = (await list(c.store, 'ph-cal')).filter((e) => e.d && e.t), out = [], end = mine.d ? 1 : mine.week ? 7 : 60, from = mine.d || c.today;
    for (let i = 0; i < end && out.length < 10; i++) { const d = plus(from, i); for (const e of l.filter((x) => R.rings(x, d)).sort((a, b) => ((a.h || '') < (b.h || '') ? -1 : 1))) if (!mine.find || e.t.toLowerCase().includes(mine.find)) out.push([d, e]); }
    const i = Z.dayInfo(c.lat, c.lng, Date.parse(from + 'T17:00:00Z')), due = mine.d ? (await list(c.store, 'ph-todo')).filter((x) => !x.done && x.due && (x.due === from || (from === c.today && x.due < from))) : [];
    return { say: `${out.length ? `${out.length === 1 ? 'One plan' : out.length + ' plans'}${mine.d ? ' ' + dayWord(from, c.today) : ''}.` : `Nothing is planned${mine.d ? ' ' + dayWord(from, c.today) : ''}.`}${mine.d && Number.isFinite(i.candles) ? ` Candle lighting is ${new Date(i.candles).toLocaleTimeString('en-US', { timeZone: i.tz, hour: 'numeric', minute: '2-digit' })}.` : ''}`, rows: [...out.map(([d, e]) => ({ t: e.t, s: `${mine.d ? '' : dayWord(d, c.today) + (e.h ? ', ' : '')}${e.h ? c12(e.h) : mine.d ? 'All day' : ''}${e.l ? ', ' + e.l : ''}`, to: `&v=cal&s=one&i=${e.id}&d=${d}`, mi: 'calendar_month', c: '#6b44ad' })), ...due.map((x) => ({ t: x.t, s: 'To do', to: '&v=todo&i=' + x.id, mi: 'checklist', c: '#2f6b3a' }))], app: ['cal', 'Calendar'] };
  }
  if (u && u.k === 't') { const l = (await list(c.store, 'ph-todo')).filter((x) => !x.done); return { say: l.length ? `${l.length} left to do.` : 'Nothing is left to do.', rows: l.slice(0, 10).map((x) => ({ t: x.t, s: x.due ? 'By ' + dayWord(x.due, c.today) : '', to: '&v=todo&i=' + x.id, mi: 'checklist', c: '#2f6b3a' })), app: ['todo', 'To do'] }; }
  if (u && u.k === 'r') { const l = await list(c.store, R.KEY); return { say: l.length ? 'Your reminders:' : 'You have no reminders.', rows: l.slice(0, 10).map((x) => ({ t: x.t, s: [x.r ? R.REPEATS[x.r] : x.d ? dayWord(x.d, c.today) : '', x.h ? c12(x.h) : ''].filter(Boolean).join(', '), to: '&v=rem&s=new&i=' + x.id, mi: 'notifications', c: '#a34a16' })), app: ['rem', 'Reminders'] }; }
  if (u && u.k === 'n') { const l = (await list(c.store, 'ph-notes')).filter((x) => x.t && (!u.find || x.t.toLowerCase().includes(u.find))); return { say: l.length ? 'Your notes:' : 'No note like that is saved.', rows: l.slice(0, 8).map((x) => ({ t: String(x.t).split('\n')[0], s: '', to: '&v=notes&i=' + x.id, mi: 'sticky_note', c: '#80620a' })), app: ['notes', 'Notes'] }; }
  return null;
}

const plain = (t) => require('./organizer').plain(t);

async function answer(question, c) {
  const q = plain(question).slice(0, 300);
  if (!q || decency.badText(q)) return null;
  for (const f of [plans, people, minyan, zmanim, trips]) { try { const r = await f(q, c); if (r) return r; } catch { /* the next one, or the AI */ } }
  return null;
}
const isHere = (t) => Object.prototype.hasOwnProperty.call(HERE, String(t || '').toLowerCase().trim());
module.exports = { isHere, answer, where, place, plain };
