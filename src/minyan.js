'use strict';
// Minyan finder by phone (main menu 6). Any place on Earth: home, a ZIP
// code typed on the keypad, or a city, airport, hospital or address said
// out loud. Then: the next minyan, Shacharis, Mincha, Maariv, the day's
// zmanim, or every shul nearby.
//
// It finds as many as it can, every time:
//  1. Google Maps: shuls, Chabad houses, batei medrash, kollelim (and
//     chapels at airports and hospitals) near the place, with phone numbers.
//  2. A Google web search for minyanim, shuls and minyan groups there
//     (WhatsApp and other groups, informal minyanim), with phone numbers.
//  3. Each one's own website, and minyan pages from the search: the minyan
//     times written there, and a phone number if Maps had none.
// Nothing is made up: a time or phone number is only used if it is written
// on a website, and you always hear which website. Times can be out of
// date, so it says to call to confirm.

// Loaded on first use, so a problem with the calendar library can only
// affect this menu, never the rest of the phone line.
let zm = null;
const Z = new Proxy({}, { get: (_, k) => (zm || (zm = require('./zmanim')))[k] });
const { STATES, lookupZip, sayDigits, findTown, nearestZip } = require('./zips');
const decency = require('./decency');
const net = require('./net');
// Google Maps did not answer in time (net.js): say so, and keep nothing.
const SLOW = 'The search is taking longer than usual. Please try again in a minute. ';
const { fixHeard, soundsLike } = require('./heard');
const DB = require('./shuldb');

const LAST = 'mn-last';
// MyZmanim's free zmanim line, from myzmanim.com/infoline (Dec 2026).
// A hotline is dialed only when it is on that organization's own website
// (owner, Part F4): the page is kept with it.
const ZMANIM_LINE = { name: 'the MyZmanim zmanim line', number: '5167962646', source: 'https://www.myzmanim.com/infoline' };
const PRAYER = { s: 'Shacharis', m: 'Mincha', a: 'Maariv' };
const TOWN = /city|town|village|locality|neighbou?rhood|borough|county|hamlet|political|administrative|census|postal/i;
const SHUL = /synag|shul|chabad|congregation|cong\.|beth |beit |beis |bais |young israel|agud|kehill|kehal|minyan|yeshiva|kollel|torah|jewish|lubavitch|sephard|ohr |ohel |bnei |b'nai|bnai|ahavas|anshei|tiferes|tifereth|medrash|midrash|chapel|chaplain|orthodox|khal|mesivta/i;
// Not a shul: a church or another religion's house of worship (Google
// lists many shtieblach only as a "place of worship").
const CHURCH = /church|cathedral|parish|mosque|masjid|islamic|kingdom hall|gurdwara|mandir|hindu|buddhist|baptist|methodist|lutheran|catholic|episcopal|presbyterian|pentecostal|evangelical|ministr|apostolic|tabernacle|temple(?! (israel|beth|emanu|sinai|b'nai|bnai))/i;
const NOT_SHUL = /school(?! of)|cemetery|funeral|memorial park|museum|store|market|restaurant|bakery|catering|pizza|gym|preschool|day care|daycare|camp\b|bookstore|judaica|reform|reconstructionist|humanistic|messianic|unitarian/i;
const shulLike = (d) => { const b = `${d.name} ${d.kind || ''}`; return (SHUL.test(b) || (/place of worship|religious|synagogue/i.test(d.kind || '') && !CHURCH.test(d.name))) && !NOT_SHUL.test(b) && !CHURCH.test(d.name); };

function hav(a1, o1, a2, o2) {
  const r = (x) => (x * Math.PI) / 180;
  const d = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(d));
}
const sayMiles = (m) => (!Number.isFinite(m) ? '' : m < 0.15 ? 'very close' : `${m < 10 ? m.toFixed(1) : Math.round(m)} miles away`);
const slowNum = (d) => { const x = String(d).replace(/\D/g, ''); return x.length === 10 ? `${sayDigits(x.slice(0, 3))}, ${sayDigits(x.slice(3, 6))}, ${sayDigits(x.slice(6))}` : sayDigits(x); };
const usNum = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) && !decency.badNumber(d) ? d : ''; };
const keyOf = (n) => String(n || '').toLowerCase().replace(/\b(congregation|cong|synagogue|the|of|inc|shul)\b/g, '').replace(/[^a-z0-9]/g, '');
// A shul's name the way the frum community says it on the phone: no
// "Congregation", "Inc." or "Synagogue" tacked on, Ashkenazi sounds
// (Bais, Ahavas, Tiferes, Agudas Yisroel), and no ALL CAPS. Only the words
// change; nothing is added that is not in the name.
const SAY_SHUL = [
  [/\s*\([^)]*\)\s*/g, ' '],
  [/,?\s*\b(?:inc|incorporated|corp|corporation|llc|ltd)\b\.?/gi, ''],
  [/^(?:the\s+)?(?:congregation|cong\.?|k\.?\s?k\.?)\s+(?=\S)/i, ''],
  [/\b(?:beth|beit|beys)\b/gi, 'Bais'], [/\bbet\s+(?=(?:medrash|midrash|hamedrash|hamidrash|knesses|knesset|yosef|aharon|tefill))/gi, 'Bais '],
  [/\b(?:midrash|medresh)\b/gi, 'Medrash'], [/\bhamidrash\b/gi, 'Hamedrash'],
  [/\bahavath\b|\bahavat\b/gi, 'Ahavas'], [/\btifereth\b|\btiferet\b/gi, 'Tiferes'], [/\bkehilath\b|\bkehillat\b|\bkehilat\b/gi, 'Kehillas'],
  [/\badath\b|\badat\b/gi, 'Adas'], [/\banshe\b/gi, 'Anshei'], [/\btorath\b|\btorat\b/gi, 'Toras'], [/\bemeth\b|\bemet\b/gi, 'Emes'],
  [/\bknesseth\b|\bknesset\b/gi, 'Kneses'], [/\bshaarey\b|\bshaare\b/gi, 'Shaarei'], [/\bagudath\b|\bagudat\b/gi, 'Agudas'], [/\b(Agudas)\s+israel\b/gi, '$1 Yisroel'],
  [/\b(Bais|Tiferes|Ahavas|Kehillas|Adas|Shaarei|Toras|Bnei|B'nai|Anshei|Kneses|Ohr|Shearis|Sheiris)\s+israel\b/gi, '$1 Yisroel'],
  [/\bsfard\b/gi, 'Sefard'],
];
function sayShul(name) {
  let n = String(name || '').replace(/@/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return n;
  if (n === n.toUpperCase() && /[A-Z]{3}/.test(n)) n = n.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/'S\b/g, "'s");
  const orig = n;
  // "Chabad Jewish Center - Toms River": a town after a dash goes; a dash
  // before more of the name ("- Bais Medrash") stays.
  // A town after the dash goes; a chassidus after it stays ("Sanz - Klausenberg": owner, Dec 29).
  n = n.replace(/\s+[-–|]\s+([^-–|]+)$/, (m, tail) => (SHUL.test(tail) ? `, ${tail}` : /^(?:kl[ao]u?s[ae]n ?b[eu]rg|bobov|satmar|belz|vizhnitz|skver|pupa|spinka|karlin|stolin|nitra|tosh|ger|gur|sanz|munkatch|sadigura|kaliv|slonim|lelov|biala)\b/i.test(tail) ? ` ${tail}` : ''));
  n = n.replace(/\bklausenberg\b/gi, 'Klausenburg');
  for (const [re, w] of SAY_SHUL) n = n.replace(re, w);
  n = n.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
  // "Young Israel of Lakewood Synagogue": the last word goes, unless that
  // leaves too little ("The Shul" stays "The Shul").
  const short = n.replace(/\s+(?:synagogue|shul)$/i, '');
  if (short !== n && short.replace(/^the\s*/i, '').length >= 3) n = short;
  return n.length >= 3 ? n : orig;
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
// A shul's name, with its spellings made the same: Beis, Bais, Beth and
// Beit; Yisroel and Israel... For telling whether a found shul is the one
// the caller named.
const SPELL = [[/\b(beis|bais|beth|beit|bet|bes)\b/g, 'bais'], [/\b(yisroel|yisrael|yisrael|israel)\b/g, 'israel'], [/\b(midrash|medresh|medrash|midrosh)\b/g, 'medrash'], [/\b(agudas|agudath|agudah|agudat|aguda)\b/g, 'aguda'], [/\b(ahavas|ahavath|ahavat|ahavath)\b/g, 'ahava'], [/\b(anshei|anshe|anshi)\b/g, 'anshe'], [/\b(kehilas|kehillat|kehilath|kehillas|kehilat)\b/g, 'kehila'], [/\b(tiferes|tifereth|tiferet)\b/g, 'tifere'], [/\b(sfard|sefard|sephard|sephardic|sefardi|sephardi)\b/g, 'sefard'], [/\b(ohr|or)\b/g, 'ohr'], [/\b(b'nai|bnai|bnei|b nai)\b/g, 'bnei'], [/\b(khal|kahal|kehal)\b/g, 'khal'], [/\b(mt|mount)\b/g, 'mount'], [/\b(st|saint)\b/g, 'st']];
const FILLER = /\b(congregation|cong|synagogue|synagog|shul|shuls|school|schools|the|of|in|at|a|an|for|minyan|times|zmanim|davening|daven|shtiebel|please|find|i|want|looking|called|named|is|on)\b/g;
function words(t) {
  let x = ` ${String(t || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ')} `;
  for (const [re, w] of SPELL) x = x.replace(re, w);
  return x;
}
const nameWords = (t) => words(t).replace(FILLER, ' ').split(/\s+/).filter((w) => w.length > 1);
// Every word the caller said is in the shul's name (spellings forgiven,
// and words that sound alike: Lutzk, Lutsk, Lutz).
function nameMatches(said, name) {
  const w = nameWords(String(said || '').replace(/\b(in|near|by)\s+[a-z' -]{2,30}$/i, ''));
  if (!w.length) return false;
  const n = ` ${words(name).replace(/\s+/g, ' ')} `;
  const nw = n.trim().split(' ').filter(Boolean);
  return w.every((x) => n.includes(` ${x} `) || (x.length >= 5 && n.includes(` ${x.slice(0, 5)}`)) || nw.some((y) => soundsLike(x, y)));
}
// The town of an address: "12 Main St, Lawrence, NY 11559, USA" -> "Lawrence, New York".
const ST = { NY: 'New York', NJ: 'New Jersey', CT: 'Connecticut', PA: 'Pennsylvania', FL: 'Florida', CA: 'California', MD: 'Maryland', IL: 'Illinois', OH: 'Ohio', MA: 'Massachusetts', MI: 'Michigan', TX: 'Texas', GA: 'Georgia' };
function townOf(addr) {
  const parts = String(addr || '').replace(/,?\s*(USA|United States)$/i, '').split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  const last = parts[parts.length - 1].replace(/\s*\d{4,6}(-\d{4})?$/, '').replace(/^\d{4,6}\s*/, '').trim();
  const town = parts[parts.length - 2].replace(/^\d{4,6}\s*/, '').trim();
  const st = /^[A-Z]{2}$/.test(last) ? (ST[last] || last.split('').join(' ')) : last;
  return /^\d/.test(town) ? st : `${town}, ${st}`;
}

const DAY_SAY = { all: 'every day', wk: 'on weekdays', shab: 'on Shabbos', fri: 'on Friday', sun: 'on Sunday' };

// Does a time written for these days count today?
function dayOk(days, info) {
  const rest = info.shabbos || info.yomTov;
  if (days === 'shab') return !!rest;
  if (rest) return !days || days === 'all';
  if (days === 'fri') return info.day.w === 5;
  if (days === 'sun') return info.day.w === 0;
  if (days === 'wk') return info.day.w >= 1 && info.day.w <= 5;
  return true;
}
function whenOf(t, info) {
  if (t.t) return Z.atClock(info.day, t.t, info.tz);
  if (t.rel && Number.isFinite(info.t[t.rel.z])) return info.t[t.rel.z] + t.rel.min * 60000;
  return NaN;
}

// Every place found, merged: one entry per shul, by Google place id, phone
// number or website, or the same name at the same place. Two shuls with the
// same name in different places stay separate (owner, Part F3).
const near = (a, b) => Number.isFinite(a.lat) && Number.isFinite(b.lat) && Number.isFinite(a.lng) && Number.isFinite(b.lng)
  && Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lng - b.lng) < 0.0025;
const placed = (x) => Number.isFinite(x.lat) && Number.isFinite(x.lng);
const sameAddr = (a, b) => !!a.address && !!b.address && keyOf(a.address) === keyOf(b.address);
function samePlace(o, x) {
  if (o.id && x.id) return o.id === x.id || (keyOf(x.name).length > 3 && keyOf(o.name) === keyOf(x.name) && near(o, x));
  if (x.phone && o.phone === x.phone) return true;
  if (x.website && o.website && hostOf(o.website) === hostOf(x.website)) return true;
  if (keyOf(x.name).length <= 3 || keyOf(o.name) !== keyOf(x.name)) return false;
  // A list row's place is its ZIP code's middle: the same name within 3 km is the same shul.
  if ((o.approx || x.approx) && placed(o) && placed(x) && hav(o.lat, o.lng, x.lat, x.lng) <= 3) return true;
  // Same name: one with no place at all (a name from the web) is the same
  // shul; otherwise only the same spot or the same address. If that cannot
  // be told, they stay separate.
  const bare = (y) => !placed(y) && !y.address;
  if (bare(o) || bare(x)) return true;
  if (placed(o) && placed(x)) return near(o, x);
  if (o.address && x.address) return sameAddr(o, x);
  return false;
}
function merge(groups) {
  const out = [];
  const find = (x) => out.find((o) => samePlace(o, x));
  for (const p of groups.flat()) {
    if (!p || !p.name || decency.badName(p.name)) continue;
    const phone = usNum(p.phone);
    const x = { id: p.id || '', name: sayShul(p.name), phone, phoneSrc: phone ? String(p.phoneSrc || p.phoneFrom || (p.id ? 'Google Maps listing ' + p.id : '') || p.website || p.link || '').slice(0, 200) : '', address: p.address || '', website: p.website || '', lat: p.lat, lng: p.lng, kind: p.kind || '', note: p.note || '', src: [p.src], times: Array.isArray(p.times) ? p.times.slice() : [], approx: !!p.approx };
    const o = find(x);
    if (!o) { out.push(x); continue; }
    if (!o.phone && x.phone) o.phoneSrc = x.phoneSrc;
    for (const k of ['id', 'phone', 'address', 'website', 'note']) if (!o[k] && x[k]) o[k] = x[k];
    if (!Number.isFinite(o.lat) && Number.isFinite(x.lat)) { o.lat = x.lat; o.lng = x.lng; }
    if (!o.src.includes(p.src)) o.src.push(p.src);
    if (x.times.length) o.times = [...o.times, ...x.times];
    if (o.approx && !x.approx && Number.isFinite(x.lat)) { o.lat = x.lat; o.lng = x.lng; o.approx = false; if (x.address) o.address = x.address; }
  }
  return out;
}

function createMinyanPhone(deps = {}) {
  const now = deps.now || (() => Date.now());
  // Every minyan time keeps where it came from (the host), what kind of
  // source that is, and when it was read (owner, Part F2).
  const stamp = (times, kind) => (times || []).map((t) => ({ ...t, kind: t.kind || kind, at: t.at || now() }));
  const store = deps.store || null;
  const maps = deps.directions || null;
  const SAYP = { input: 'dtmf speech', numDigits: 1, timeout: 7, speechTimeout: 'auto', hints: `shul, Young Israel, Chabad, Agudah, Bais Medrash, Khal, Congregation, Lakewood, Boro Park, Flatbush, Monsey, Brooklyn, Jerusalem, London, Miami, ${DB.HINT_WORDS}` };
  // A city said, or its ZIP code typed and pound.
  const CITYP = { ...SAYP, numDigits: 5, finishOnKey: '#' };
  // A name typed on the keypad.
  const TYPEP = { numDigits: 40, finishOnKey: '#', timeout: 12 };
  const RES = (s) => 'mnr:' + s.c;
  const AREA = (s) => `mnarea:${Number(s.mla).toFixed(3)},${Number(s.mlo).toFixed(3)}${s.mk ? 'k' : ''}`;
  const cap = (p, ms, dflt) => Promise.race([Promise.resolve(p).catch(() => dflt), new Promise((r) => setTimeout(() => r(dflt), ms))]);

  function home(ctx) {
    const c = ctx.cfg || {};
    if (Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng)) return { lat: c.homeLat, lng: c.homeLng, label: c.homeName || 'home' };
    return null;
  }

  // ---------- where ----------
  // The minyan menu. The same keys mean the same thing near home and in
  // any city: 1 the next minyan, 2 Shacharis, 3 Mincha, 4 Maariv, 5 today's
  // zmanim, 6 every shul, 7 another place; a shul's name can be said any
  // time. With no home address, it starts by asking where.
  const START_SAY = { input: 'dtmf speech', numDigits: 5, finishOnKey: '#', timeout: 6, speechTimeout: 'auto', hints: SAYP.hints };
  async function lastPlace() { const l = store ? await store.get(LAST).catch(() => null) : null; return l && Number.isFinite(l.lat) && l.label ? l : null; }
  async function start(s, ctx, pre = '') {
    const h = home(ctx);
    const clear = { mp: undefined, mi: undefined, mk: undefined, ml: undefined, pg: undefined, hr: undefined, md: undefined, mz: undefined, af: undefined, bf: undefined, atn: undefined, amb: undefined };
    if (h) return areaMenu({ ...s, ...clear, s: 'mncity', top: 1, mla: h.lat, mlo: h.lng, mln: h.label }, ctx, pre);
    const last = await lastPlace();
    return ctx.menu({ ...s, ...clear, s: 'mn', top: undefined, mla: undefined, mlo: undefined, mln: undefined }, `${pre}Minyan and zmanim. Say a shul's name, or a city or neighborhood, like Boro Park. Or type a 5 digit ZIP code, then pound.${last ? ` To search near ${last.label} again, press 8.` : ''} To go back, press star.`, START_SAY);
  }
  function sayPrompt(s, ctx, pre = '') {
    return ctx.menu({ ...s, s: 'mnsay', top: undefined }, `${pre}Say a shul's name, or a city, neighborhood, airport or hospital, like Boro Park or Kennedy Airport. Or type a 5 digit ZIP code, then pound. To go back, press star.`, CITYP);
  }
  async function where(s, k, speech, ctx) {
    if (k === '*') return ctx.back(s);
    if (speech && !k) return heard(s, speech, '', ctx);
    if (k === '1' && home(ctx)) return place(s, ctx, home(ctx));
    if (k === '7' || k === '2') return sayPrompt(s, ctx);
    if (k === '8' || k === '3') { const l = await lastPlace(); if (l) return place(s, ctx, l); }
    if (/^\d{5}$/.test(k)) return zipPlace(s, ctx, k);
    return start(s, ctx, 'That key is not an option. ');
  }
  // "mincha", "when is maariv", "minion", "the man him" (heard for
  // minyan), "shkia", "candle lighting", "zmanim": a prayer or zman.
  const PRAYERS = [
    [/\b(?:mincha|minchah|mincah|minha)\b/, 'Mincha', 'mincha'], [/\b(?:maariv|ma'?ariv|mariv|arvis)\b/, 'Maariv', 'maariv'],
    [/\b(?:shacharis|shacharit|shachris)\b/, 'Shacharis', 'shacharis'], [/\b(?:minyan|minion|minyon|the man him)\b/, 'A minyan', 'minyan'],
    [/\b(?:shkia|shkiah|shekia|sunset)\b/, 'Shkia', 'shkia'], [/\bcandle ?lighting\b/, 'Candle lighting', 'candle lighting'], [/\b(?:zmanim|zemanim)\b/, 'Zmanim', 'zmanim'],
  ];
  function prayerWord(t) {
    const x = String(t || '').toLowerCase().replace(/[?.!,]/g, ' ').replace(/\s+/g, ' ').trim();
    // Only when nothing else is said: no place ("mincha in Lakewood" is a request).
    const bare = x.replace(/^(?:(?:please|um|uh)\s+)?(?:(?:when|what time) (?:is|does|do) |find (?:me )?(?:a )?|i need (?:a )?|looking for (?:a )?|for )?/, '').replace(/\s+(?:today|tonight|tomorrow|please|time|times|start|begin|near me|nearby)$/g, '').trim();
    for (const [re, name, ask] of PRAYERS) if (re.test(bare) && bare.replace(re, '').replace(/\b(?:a|the|is|for)\b/g, '').trim() === '') return { name, ask };
    return null;
  }
  function townNoMaps(t, ctx) {
    const said = String(t || '').replace(/^(?:in|near|by|around)\s+/i, '').trim();
    const own = ownTown(said, ctx);
    if (own) return { lat: own.lat, lon: own.lng, name: own.label };
    const z = String((ctx.cfg || {}).homeZip || '');
    const hz = /^\d{5}$/.test(z) ? lookupZip(z) : null;
    // The phone-finder towns: the state from home, else New Jersey, then New York.
    for (const st of [hz && hz.state, 'NJ', 'NY', ''].filter((x, i, a) => x !== null && a.indexOf(x) === i)) {
      const tw = findTown(said, st || '');
      if (tw) return tw;
    }
    return null;
  }
  function zipPlace(s, ctx, k) {
    const z = lookupZip(k);
    if (!z) return sayPrompt(s, ctx, `I could not find ZIP code ${sayDigits(k)}. `);
    return place(s, ctx, { lat: z.lat, lng: z.lon, label: `${z.city}, ${z.state}` });
  }
  async function heard(s, speech, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (/^\d{5}$/.test(k) && s.pw && ctx.request && lookupZip(k)) return ctx.request({ ...s, pw: undefined, kq: undefined }, `${s.pw} in ${lookupZip(k).city}`);
    if (/^\d{5}$/.test(k)) return zipPlace(s, ctx, k);
    if (!s.hr) speech = fixHeard(speech, { shulContext: true });
    if (!speech) return ctx.menu({ ...s, s: 'mnsay' }, 'I did not hear a place. Say it again, or press star.', SAYP);
    // A whole request, not just a place ("when is mincha in Lakewood",
    // "zmanim in Monsey"): handled as a request, so the place and the
    // prayer are both used (owner, Dec 24, B1).
    if (!s.hr && ctx.request && /\b(mincha|maariv|shacharis|minyan|zmanim|shkia|sunrise|sunset|candle|shabbos|when|what time)\b/i.test(speech)) {
      const r = require('./intent').rules(speech);
      if ((r.do === 'minyan' || r.do === 'zmanim') && r.place && r.place !== 'home') return ctx.request({ ...s, kq: undefined }, speech);
    }
    // A prayer or zman word, not a place (owner, C1): "mincha", "when is
    // maariv", "shkia", "candle lighting". Kept, then asked where.
    const pw = !s.hr && prayerWord(speech);
    if (pw) {
      // A ZIP typed before is kept as home (tester 2b), in the saved settings.
      const saved = store ? await store.get('settings').catch(() => null) : null;
      const z = String((ctx.cfg || {}).homeZip || (saved && saved.homeZip) || '');
      if (/^\d{5}$/.test(z) && lookupZip(z)) {
        if (ctx.request) return ctx.request({ ...s, kq: undefined }, `${pw.ask} in ${lookupZip(z).city}`);
        return zipPlace(s, ctx, z);
      }
      return ctx.menu({ ...s, s: 'mnsay', pw: pw.ask }, `${pw.name}. Where? Say a city, or type a ZIP code.`, CITYP);
    }
    // The prayer said before, now the place ("Lakewood"): one request.
    if (s.pw && ctx.request) return ctx.request({ ...s, pw: undefined, kq: undefined }, `${s.pw} in ${speech}`);
    if (!maps || !maps.findPlace) {
      // A town on the built-in list works without Maps (owner, C1).
      const tw = townNoMaps(speech, ctx);
      if (tw) return place({ ...s, pw: undefined }, ctx, { lat: tw.lat, lng: tw.lon, label: tw.name });
      // A shul's name works without Maps too, from Dialjet's own list (owner, Jan 1).
      const nIn = speech.match(/^(.{2,50}?)\s+(?:in|near|by)\s+([a-z][a-z .'-]{2,40})$/i), nt = nIn && townNoMaps(nIn[2], ctx);
      if (nt && store) {
        const there = (await namedShuls(nIn[1], ctx, { lat: nt.lat, lng: nt.lon }).catch(() => [])).filter((x) => x.miles != null && x.miles <= 15);
        if (there.length) return gotNamed({ ...s, pw: undefined, kq: undefined }, ctx, there, nIn[1], nt.name);
      }
      const own = store ? await namedShuls(speech, ctx).catch(() => []) : [];
      if (own.length) return gotNamed({ ...s, pw: undefined, kq: undefined }, ctx, own, speech);
      if (SHUL.test(speech)) return whatAsk({ ...s, pw: undefined, kq: undefined }, ctx, speech, null);
      return start(s, ctx, 'Finding a place by name needs Google Maps, on your website, on the Connections page. You can type a ZIP code instead. ');
    }
    // A shul's nickname (Scheiner's, Lutzk): straight to that shul.
    const nick = !s.hr && DB.nickname(speech, (home(ctx) || {}).label || '');
    if (nick) return nickFound({ ...s, kq: undefined }, ctx, nick, speech);
    // A shul's name, or a place? Shul words ("Young Israel", "Chabad of",
    // "shul"), or a place Google says is a synagogue, mean a name.
    const shulWord = SHUL.test(speech) && !/\b(hospital|airport|university|college|hotel|street|avenue|road)\b/i.test(speech);
    const named = { ...s, kq: undefined };
    if (shulWord && maps.shulsNamed) {
      // "Klausenburg shul in Boro Park": that name, closest to Boro Park first.
      const sIn = speech.match(/^(.{2,50}?)\s+(?:in|near|by)\s+([a-z][a-z .'-]{2,40})$/i);
      const there = sIn ? await findAt(sIn[2], ctx, home(ctx)) : null;
      if (there) {
        const found = (await namedShuls(sIn[1], ctx, { lat: there.lat, lng: there.lng, radius: 20000 }).catch(() => [])).filter((x) => x.miles != null && x.miles <= 15);
        if (found.length) return gotNamed(named, ctx, found, sIn[1], there.label || there.name || sIn[2]);
      }
      const found = await namedShuls(speech, ctx);
      if (found.length) return gotNamed(named, ctx, found, speech);
    }
    // "Bobov in Boro Park": a shul's name in a place. Look for that name
    // there first.
    const h = home(ctx);
    const placeWord = /\b(airport|hospital|medical|university|college|hotel|station|street|avenue|road|park|city|town|county|state)\b/i.test(speech);
    const inAt = !shulWord && !s.hr && maps.shulsNamed && speech.match(/^(.{2,40}?)\s+in\s+(.{2,60})$/i);
    if (inAt && !/\b(airport|hospital|hotel|street|avenue|road)\b/i.test(inAt[1])) {
      const there = await findAt(inAt[2], ctx, h);
      if (there) {
        const found = (await namedShuls(inAt[1], ctx, { lat: there.lat, lng: there.lng, radius: 20000 }).catch(() => []))
          .filter((x) => hav(there.lat, there.lng, x.lat, x.lng) <= 15);
        if (found.length) return gotNamed(named, ctx, found, inAt[1], there.label || there.name || inAt[2]);
      }
    }
    // No shul word: the place and a shul with that name near home are
    // looked up together. A shul near home wins over a far-away city
    // ("Lutzk" is a shul in Lakewood and a city in Ukraine). A town nearby
    // with the same name as a shul nearby: ask which one.
    const tryName = !shulWord && !s.hr && h && !placeWord && maps.shulsNamed && speech.split(' ').length <= 6;
    let [p, near] = await Promise.all([
      findAt(speech, ctx, h),
      tryName ? namedShuls(speech, ctx).catch(() => []) : Promise.resolve([]),
    ]);
    // A town by that name near home ("Mincha in Lakewood"): that town, not a
    // far-away namesake and not the shul-or-city question (tester S5).
    if (h && !shulWord && (!p || hav(h.lat, h.lng, p.lat, p.lng) > 30)) {
      const hz = nearestZip(h.lat, h.lng);
      const tw = findTown(speech.replace(/^(?:in|near|by)\s+/i, ''), hz ? hz.state : '');
      if (tw && hav(h.lat, h.lng, tw.lat, tw.lon) <= 60) p = { lat: tw.lat, lng: tw.lon, label: tw.name, name: tw.city, kind: 'locality' };
    }
    // A town in the Dialjet shul lists ("Monsey", "Passaic", "Teaneck") is a
    // town, wherever it is: no shul-or-city question (owner, Dec 28: "it's all messed up").
    const said0 = speech.replace(/^(?:in|near|by)\s+/i, '').toLowerCase().trim();
    let listTown = false;
    try { listTown = !shulWord && said0.split(' ').length <= 3 && (require('./rewrite').townSet().has(said0) || require('./localdata').hasTown(said0)); } catch { listTown = false; }
    if (listTown && (!p || !(!p.kind || TOWN.test(p.kind)))) {
      const tw = ownTown(said0, ctx) || townPoint(said0, ctx);
      if (tw) p = { name: said0, kind: 'locality', ...tw };
    }
    if ((listTown || (p && p.own)) && p && !near.some((x) => x.miles != null && x.miles <= 3)) {
      ctx.log('minyan', { step: 'place', listTown: 1 });
      return place(s, ctx, p, `${p.label}. If that is wrong, press star. `);
    }
    const placeFar = !p || (h && hav(h.lat, h.lng, p.lat, p.lng) > 30);
    const close = near.filter((x) => x.miles != null && x.miles <= 30);
    if (close.length) {
      const isTown = p && (!p.kind || TOWN.test(p.kind));
      if (!p || placeFar || !isTown) return gotNamed(named, ctx, close, speech);
      if (store) await store.set(CHOICE(s), { shuls: close, place: p, said: speech.slice(0, 80) }, 1800).catch(() => {});
      return choiceAsk({ ...named, s: 'mnch' }, ctx, close, p);
    }
    if (p && maps.shulsNamed && /synagogue|place of worship|religious/i.test(p.kind || '') && !shulWord) {
      const found = await namedShuls(speech, ctx);
      if (found.length) return gotNamed(named, ctx, found, speech);
    }
    // No such place: every shul on the list, by sound, before asking.
    if (!p) {
      const found = near.length ? near : await namedShuls(speech, ctx).catch(() => []);
      if (found.length) return gotNamed(named, ctx, found, speech);
    }
    if (!p && net.wasSlow()) return start({ ...s, kq: undefined }, ctx, SLOW);
    // Nothing, or only a far-away place for a short name: a shul or a city?
    if (!p || (placeFar && h && !shulWord && !placeWord && speech.split(' ').length <= 3 && (!p.kind || TOWN.test(p.kind)))) return whatAsk({ ...named, s: 'mnwhat' }, ctx, speech, p);
    ctx.log('minyan', { step: 'place' });
    return place({ ...s, mk: /airport|hospital|medical|university|college|hotel|convention|station/i.test(`${p.kind} ${p.name}`) ? 1 : undefined }, ctx, p, `${p.label}. If that is wrong, press star. `);
  }
  // A shul and a town with the same name, both near: which one?
  const CHOICE = (s) => 'mnch:' + s.c;
  function choiceAsk(s, ctx, shuls, p, pre = '') {
    const one = shuls.length === 1 ? `the shul ${sayShul(shuls[0].name)}${shuls[0].town ? ' in ' + shuls[0].town : ''}` : `one of ${shuls.length} shuls with that name`;
    return ctx.menu(s, `${pre}Did you mean ${one}? Press 1. Or the place ${p.label}? Press 2. To go back, press star.`);
  }
  async function choiceKey(s, k, ctx) {
    if (k === '*') return start(s, ctx);
    const c = store ? await store.get(CHOICE(s)).catch(() => null) : null;
    if (!c) return start(s, ctx);
    if (k === '1') return gotNamed({ ...s, s: 'mn' }, ctx, c.shuls, c.said);
    if (k === '2') { ctx.log('minyan', { step: 'place' }); return place({ ...s, s: 'mn' }, ctx, c.place, `${c.place.label}. `); }
    return choiceAsk(s, ctx, c.shuls, c.place, 'That key is not an option. ');
  }
  async function place(s, ctx, p, pre = '') {
    if (store) store.set(LAST, { lat: p.lat, lng: p.lng, label: p.label }, 365 * 24 * 3600).catch(() => {});
    return cityAsk({ ...s, top: undefined, mla: p.lat, mlo: p.lng, mln: p.label }, ctx, pre);
  }
  // From Maps (find nearby, shuls and minyanim).
  function atPlace(s, ctx, p) { return place({ ...s, s: 'mn', mp: undefined, mi: undefined, mk: undefined }, ctx, p); }

  // ---------- a city: which shul there? ----------
  function cityAsk(s, ctx, pre = '') { return areaMenu(s, ctx, pre); }
  function prayerMenu(s, ctx, pre = '') { return areaMenu(s, ctx, pre); }
  async function areaMenu(s, ctx, pre = '') {
    let note = '';
    try { note = Z.sayDayNote(Z.dayInfo(s.mla, s.mlo, now())); } catch { note = ''; }
    const last = s.top ? await lastPlace() : null;
    const again = last && keyOf(last.label) !== keyOf(s.mln) ? ` To search near ${last.label} again, press 8.` : '';
    const head = s.top ? 'Minyan and zmanim, near home.' : String(pre).includes(s.mln) ? '' : `${s.mln}.`;
    return ctx.menu({ ...s, s: 'mncity', mp: undefined, mi: undefined, ml: undefined, pg: undefined, md: undefined, mz: undefined, af: undefined, bf: undefined, atn: undefined, amb: undefined }, `${pre}${head ? head + ' ' : ''}${note ? note + ' ' : ''}For the next minyan, press 1. For Shacharis, Mincha or Maariv, press 2, 3 or 4. For today's zmanim, press 5. To find a shul or another city, just say its name. For help and more choices, press 0.${again} To go back, press star.`, await sayNear(s));
  }
  // Listening for a shul's name: the names of shuls already found near
  // this place go in the speech hints, so the phone expects them.
  async function sayNear(s) {
    if (!store || s.mla == null) return SAYP;
    const [area, cand] = await Promise.all([
      store.get(AREA(s)).catch(() => null),
      store.get(CAND({ lat: s.mla, lng: s.mlo })).catch(() => null),
    ]);
    const names = [
      ...((area && area.places) || []).map((p) => p.name),
      ...((area && area.extra) || []).map((p) => p[0]),
      ...((cand && cand.s) || []).map((p) => p[0]),
    ].map((n) => String(n || '').replace(/[^\w' -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)).filter((n) => n.length > 2);
    const uniq = [...new Set(names)].slice(0, 60);
    return uniq.length ? { ...SAYP, hints: `${uniq.join(', ')}, ${SAYP.hints}`.slice(0, 4000) } : SAYP;
  }
  async function cityKey(s, k, speech, ctx) {
    if (k === '*') return s.top ? ctx.back(s) : start(s, ctx);
    if (k === '7') return sayPrompt(s, ctx);
    if (k === '8' && s.top) { const l = await lastPlace(); if (l) return place(s, ctx, l); }
    if (k === '5') return zmanim(s, ctx);
    if (k === '9') return typeAsk({ ...s, s: 'mnkey', top: undefined }, ctx);
    const mp = { 1: 'n', 2: 's', 3: 'm', 4: 'a', 6: 'x' }[k];
    if (mp) {
      const cached = store ? await store.get(AREA(s)).catch(() => null) : null;
      const st = { ...s, mp, mi: 0, ml: k === '6' ? 1 : undefined, pg: 0, go: 1 };
      if (cached && cached.done) return ctx.goOn({ ...st, s: 'mnlist' }, 'One moment.');
      return ctx.goOn({ ...st, s: 'mnload' }, 'One moment, please. I am looking for minyanim there.');
    }
    // Near home, a name said is any shul or place (the full search).
    if (s.top && speech) return heard({ ...s, top: undefined }, speech, '', ctx);
    if (!s.hr) speech = fixHeard(speech, { shulContext: true });
    if (!speech) return cityAsk(s, ctx, k ? 'That key is not an option. ' : 'I did not hear you. ');
    if (!maps || !maps.shulsNamed) {
      const own = (store ? await namedShuls(speech, ctx, { lat: s.mla, lng: s.mlo }).catch(() => []) : []).filter((x) => x.miles != null && x.miles <= 15);
      if (own.length) return gotNamed(s, ctx, own, speech);
    }
    if (!maps || !maps.shulsNamed) return cityAsk(s, ctx, 'Finding a shul by name needs Google Maps, on the Connections page of your website. ');
    const nick = !s.hr && DB.nickname(speech, s.mln);
    if (nick) return nickFound(s, ctx, nick, speech);
    const found = await deepFind(speech, ctx, { lat: s.mla, lng: s.mlo });
    ctx.log('minyan', { step: 'city-name', found: found.length });
    if (!found.length && net.wasSlow()) return cityAsk({ ...s, kq: undefined }, ctx, SLOW);
    if (!found.length) return typeAsk({ ...s, s: 'mnkey' }, ctx, `I did not find a shul named ${speech.slice(0, 60)} in ${s.mln}, even after a deeper look. `);
    return gotNamed(s, ctx, found, speech);
  }

  // ---------- a nickname: the shul it means ----------
  async function nickFound(s, ctx, nick, said = '') {
    ctx.log('minyan', { step: 'nickname' });
    const h = home(ctx);
    const town = await maps.findPlace(nick.near, h || {}).catch(() => null);
    const c = town || (h && new RegExp(nick.near.split(',')[0], 'i').test(h.label) ? h : null);
    const [a, b] = await Promise.all([
      said && maps.shulsNamed ? namedShuls(said, ctx).catch(() => []) : [],
      c && maps.shulsNamed ? cap(maps.shulsNamed(nick.search, { lat: c.lat, lng: c.lng, radius: 15000, deep: true }), 7000, []) : [],
    ]);
    const d = [...a, ...(b || [])].find((x) => nick.match.test(x.address || '')) || null;
    const aka = (n) => (nick.aka && !new RegExp(nick.aka, 'i').test(n) ? `${n}, known as ${nick.aka}` : n);
    if (d) return pickShul(s, ctx, { ...d, name: aka(d.name), town: townOf(d.address) });
    // Google does not list it well: the address from the public source.
    return pickShul(s, ctx, { name: nick.name, address: nick.addr, lat: c ? c.lat : s.mla, lng: c ? c.lng : s.mlo, town: nick.near.replace(/, (\w\w)$/, (m, st) => ', ' + (ST[st] || st)) });
  }

  // ---------- a deeper look for a name in one town ----------
  // Google by the name (as a shul, and alone), then every shul known there
  // (OpenStreetMap, Google's list, shuls callers found before), by sound.
  async function deepFind(said, ctx, c) {
    const [named, cand] = await Promise.all([
      maps && maps.shulsNamed ? namedShuls(said, ctx, { lat: c.lat, lng: c.lng, radius: 20000, deep: true }).catch(() => []) : [],
      candidates(c, ctx),
    ]);
    const near = named.filter((x) => hav(c.lat, c.lng, x.lat, x.lng) <= 15);
    if (near.length) return near;
    const h = home(ctx);
    // The owner's shul lists (D1): a name Google and OpenStreetMap do not
    // know may be in them. Their place is the ZIP code's middle, so only
    // names within 15 km count; no phone number comes from the lists.
    const local = require('./localdata').shulsNamed(said, { max: 6 }).filter((x) => x.lat != null && hav(c.lat, c.lng, x.lat, x.lng) <= 15)
      .map((x) => ({ name: x.name, address: [x.address, x.city, x.state].filter(Boolean).join(', '), lat: x.lat, lng: x.lng, id: '', kind: 'Synagogue', src: 'list', approx: true }));
    const seenN = new Set(cand.map((x) => String(x.name).toLowerCase()));
    return [...cand, ...local.filter((x) => !seenN.has(x.name.toLowerCase()))].filter((x) => DB.closeName(said, x.name)).slice(0, 9)
      .map((x) => ({ ...x, town: townOf(x.address) || x.address, miles: h ? Math.round(hav(h.lat, h.lng, x.lat, x.lng) * 10) / 10 : null }));
  }
  // Every shul known near a point, names and places only, kept a week.
  const CAND = (c) => `mncand:${DB.cellOf(c.lat, c.lng)}`;
  async function candidates(c, ctx) {
    let got = store ? await store.get(CAND(c)).catch(() => null) : null;
    if (!got || !Array.isArray(got.s)) {
      const [osm, lite] = await Promise.all([
        deps.osmShuls ? cap(deps.osmShuls(c.lat, c.lng, 15000, { timeoutMs: 5600 }), 6000, []) : [],
        maps && maps.shulsArea ? cap(maps.shulsArea(c.lat, c.lng, 15000, { ms: 5600 }), 6200, []) : [],
      ]);
      if (ctx && ctx.log) ctx.log('minyan', { step: 'all-shuls', osm: (osm || []).length, google: (lite || []).length, ...(osm && osm.why ? { osmWhy: osm.why } : {}) });
      const all = [...(lite || []).filter(shulLike), ...(osm || [])];
      const seen = new Set();
      got = { s: all.filter((x) => { const k = keyOf(x.name); return k.length > 1 && !seen.has(k) && seen.add(k); }).map((x) => [String(x.name).slice(0, 50), String(x.short || x.address || '').replace(/,?\s*(USA|United States)$/i, '').slice(0, 40), Math.round(x.lat * 1e4) / 1e4, Math.round(x.lng * 1e4) / 1e4, x.id || ''].slice(0, x.id && String(x.id).length < 40 ? 5 : 4)) };
      // A store key holds about 16 KB.
      while (got.s.length && JSON.stringify(got).length > 14000) got.s.pop();
      // Kept a week; a day when OpenStreetMap did not answer, to ask again soon.
      if (store && got.s.length && !net.wasSlow()) await store.set(CAND(c), got, ((osm || []).length ? 7 : 1) * 24 * 3600).catch(() => {});
    }
    const mine = await DB.learned(store, c.lat, c.lng);
    const list = [...mine, ...got.s.map(([name, address, lat, lng, id]) => ({ name, address, lat, lng, id: id || '', kind: 'Synagogue' }))];
    const seen = new Set();
    return list.filter((x) => { const k = keyOf(x.name); return !seen.has(k) && seen.add(k); });
  }

  // ---------- not found: a shul or a city? ----------
  const WHAT = (s) => 'mnwh:' + s.c;
  async function whatAsk(s, ctx, said, p, pre = '') {
    if (store) await store.set(WHAT(s), { said: String(said).slice(0, 80), place: p || null }, 1800).catch(() => {});
    ctx.log('minyan', { step: 'what' });
    const placeQ = p ? `Or do you mean the place ${p.label}? Press 2.` : 'Is it a city or place? Press 2.';
    return ctx.menu({ ...s, s: 'mnwhat' }, `${pre}${p ? '' : `I did not find ${String(said).slice(0, 60)}. `}Is it the name of a shul? Press 1. ${placeQ} To say it again, press 3. To go back, press star.`);
  }
  async function whatKey(s, k, ctx) {
    const w = store ? await store.get(WHAT(s)).catch(() => null) : null;
    if (k === '*' || !w) return start(s, ctx);
    if (k === '1') return ctx.menu({ ...s, s: 'mnwc' }, 'In which city or neighborhood is the shul? Say it, or type its ZIP code and then pound. To go back, press star.', CITYP);
    if (k === '2') {
      const p = w.place || await findAt(w.said, ctx, home(ctx));
      if (!p) return ctx.menu({ ...s, s: 'mnsay' }, 'I could not find that place either. Say it with the state or country, or press star.', SAYP);
      ctx.log('minyan', { step: 'place' });
      return place({ ...s, s: 'mn' }, ctx, p, `${p.label}. `);
    }
    if (k === '3') return ctx.menu({ ...s, s: 'mnsay' }, "Say the shul's name, or the city.", SAYP);
    return whatAsk(s, ctx, w.said, w.place, 'That key is not an option. ');
  }
  // The shul's city: look deeper there for the name said.
  async function whatCity(s, k, speech, ctx) {
    const w = store ? await store.get(WHAT(s)).catch(() => null) : null;
    if (k === '*' || !w) return start(s, ctx);
    let c = null;
    if (/^\d{5}$/.test(k)) { const z = lookupZip(k); if (z) c = { lat: z.lat, lng: z.lon, label: `${z.city}, ${z.state}` }; }
    else if (speech) c = await findAt(fixHeard(speech), ctx, home(ctx));
    if (!c) return ctx.menu(s, `I did not ${k || speech ? 'find that city' : 'hear you'}. Say the city or neighborhood, or type its ZIP code and then pound. To go back, press star.`, CITYP);
    const st = { ...s, mla: c.lat, mlo: c.lng, mln: c.label };
    const found = await deepFind(w.said, ctx, c);
    ctx.log('minyan', { step: 'what-city', found: found.length });
    if (found.length) return gotNamed(st, ctx, found, w.said);
    return typeAsk({ ...st, s: 'mnkey' }, ctx, `I did not find a shul named ${w.said} in ${c.label}, even after a deeper look. `);
  }

  // ---------- the name typed on the keypad ----------
  function typeAsk(s, ctx, pre = '') {
    return ctx.menu({ ...s, s: 'mnkey' }, `${pre}Type the shul's name on the keypad: press the key with each letter once, like 5 8 8 9 5 for Lutzk. Press 0 between words, and pound at the end. To hear a list of every shul there, press 1 and pound. To go back, press star.`, TYPEP);
  }
  async function typed(s, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (k === '1') return ctx.goOn({ ...s, s: 'mnload', mp: 'x', mi: 0, ml: 1, pg: 0, go: 1 }, 'One moment, please. I am looking for every shul and minyan there.');
    const d = String(k || '').replace(/[^0-9]/g, '');
    if (d.length < 3) return typeAsk(s, ctx, k ? 'That is too short. ' : 'I did not get any keys. ');
    const c = { lat: s.mla, lng: s.mlo };
    let hits = [];
    if (/1/.test(d)) {
      // Old-style text typing, with 1 between letters: spell it, then search.
      const text = DB.multiTap(d);
      if (text.length >= 3) hits = await deepFind(text, ctx, c);
    } else {
      const h = home(ctx);
      hits = (await candidates(c, ctx)).filter((x) => DB.typedMatches(d, x.name)).slice(0, 9)
        .map((x) => ({ ...x, town: townOf(x.address) || x.address, miles: h ? Math.round(hav(h.lat, h.lng, x.lat, x.lng) * 10) / 10 : null }));
    }
    ctx.log('minyan', { step: 'typed', found: hits.length });
    if (!hits.length) return typeAsk(s, ctx, `I did not find a shul with that name near ${s.mln}. `);
    if (hits.length === 1) return pickShul(s, ctx, hits[0]);
    if (store) await store.set(NAMED(s), { list: hits }, 1800).catch(() => {});
    return ctx.menu({ ...s, s: 'mnncl' }, `I found ${hits.length}. ${hits.map((x, i) => `${sayShul(x.name)}${x.address ? ', ' + x.address : ''}, press ${i + 1}.`).join(' ')} To go back, press star.`, { timeout: 8 });
  }

  // ---------- a shul by name ----------
  // A row of the Dialjet list, as a shul to choose.
  const listed = (x, far) => {
    const w = require('./localdata').whereIs(x), town = x.city || x.community || '';
    return w && { name: x.name, address: [x.address, town, x.zip].filter(Boolean).join(', '), lat: w.lat, lng: w.lng, town, fromList: true, approx: w.approx, miles: far(w.lat, w.lng) };
  };
  // One shul listed twice: the same street address.
  const sameRow = (a, b) => { const k = (x) => String(x.address).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 9); return /\d/.test(k(a)) && k(a) === k(b); };
  async function namedShuls(said, ctx, near) {
    const h = home(ctx);
    const ck = `mnname2:${nameWords(said).join(' ').slice(0, 60)}${near ? `@${Number(near.lat).toFixed(2)},${Number(near.lng).toFixed(2)}${near.deep ? 'd' : ''}` : ''}`;
    let all = store ? await store.get(ck).catch(() => null) : null;
    if (!all || !Array.isArray(all.list)) {
      const raw = !maps || !maps.shulsNamed ? [] : await cap(maps.shulsNamed(said, near || (h ? { lat: h.lat, lng: h.lng } : {})), 7000, []);
      const ok = (raw || []).filter((d) => shulLike(d) && !decency.badName(d.name));
      // Every word said in the name; if none has them all, names that sound close.
      let list = ok.filter((d) => nameMatches(said, d.name));
      if (!list.length) list = ok.filter((d) => DB.closeName(said, d.name));
      // One entry per shul (Google can list one twice).
      const seen = new Set();
      all = { list: list.filter((d) => { const k = keyOf(d.name) + '|' + townOf(d.address); return !seen.has(k) && seen.add(k); }).slice(0, 9) };
      if (store && !net.wasSlow()) await store.set(ck, all, 7 * 24 * 3600).catch(() => {});
    }
    // Distances from the place the caller said, or else from home (owner, Dec 30:
    // "list based on how close or far the shul is from the entered location").
    const c = near || h;
    const far = (lat, lng) => (c && Number.isFinite(lat) && Number.isFinite(lng) ? Math.round(hav(c.lat, c.lng, lat, lng) * 10) / 10 : null);
    let list = all.list.map((d) => ({ ...d, town: townOf(d.address), miles: far(d.lat, d.lng) }));
    // The Dialjet shul list too, every town: "Klausenburg" is the Lakewood
    // shul and the Boro Park one, closest first (owner, Dec 29-30).
    // A town's name ("Lakewood") is a place, not part of a shul's name.
    const townSaid = (() => { try { return require('./localdata').hasTown(nameWords(said).join(' ')); } catch { return false; } })();
    if (!townSaid) {
      const have = new Set(list.map((d) => keyOf(d.name) + '|' + String(d.town || '').toLowerCase()));
      let ours = [];
      // Every shul on the list, by sound and by town (owner, Jan 1, src/shulfind.js).
      try { const v = require('./shulfind').find(said, { lat: c && c.lat, lng: c && c.lng }); if (v.how !== 'none' && v.sure) ours = v.all.filter((x) => !decency.badName(x.name)).slice(0, 60); } catch { ours = []; }
      for (const x of ours) {
        const town = x.city || x.community || '';
        const d = listed(x, far);
        if (!d) continue;
        const k = keyOf(d.name) + '|' + town.toLowerCase();
        if (!have.has(k) && !list.some((g) => (g.fromList ? sameRow(g, d) : Number.isFinite(g.lat) && hav(g.lat, g.lng, d.lat, d.lng) < 0.8 && DB.closeName(g.name, d.name)))) { have.add(k); list.push(d); }
      }
    }
    // Not on Google and not surely one on our list: the near ones. He is asked.
    if (!list.length && !townSaid) {
      try {
        const v = require('./shulfind').find(said, { lat: c && c.lat, lng: c && c.lng, max: 12 });
        list = v.list.filter((x) => !decency.badName(x.name)).map((x) => listed(x, far)).filter(Boolean).map((x) => ({ ...x, guess: !v.sure }));
        if (list.length) { ctx.log('minyan', { step: 'by-sound', found: list.length }); if (!v.sure) return list; }
      } catch { list = []; }
    }
    // Closest first; in the same town the plainest name first ("Bobov"
    // before "Bnos Zion of Bobov"), as a listed shul's place is its ZIP.
    const more = (x) => keyOf(x.name).replace(/\s+/g, '').length, block = (x) => (x.miles == null ? 9999 : x.fromList ? Math.round(x.miles / 2) * 2 : x.miles);
    list.sort((a, b) => block(a) - block(b) || more(a) - more(b));
    return list.slice(0, 12);
  }
  // How far, said simply.
  const howFar = (m) => (m == null ? '' : m < 0.3 ? 'very close' : m < 1.5 ? `about ${m < 0.75 ? 'half a' : 'one'} mile away` : `${Math.round(m)} miles away`);
  // A town Maps did not answer for, from the built-in list.
  // A town or neighborhood our own lists know ("Boro Park", "Lakewood"): its
  // place at once, without asking anyone. The one near home first. Before,
  // "Lakewood" could become a Lakewood in New York State (Jan 1).
  function ownTown(t, ctx) {
    const said = String(t || '').toLowerCase().replace(/^(?:in|near|by|around|the town of|the city of)\s+/, '').replace(/[^a-z '-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!said || said.split(' ').length > 3) return null;
    const A = require('./localask'), h = home(ctx);
    let w = null;
    // "Monroe New York": the town with its state said.
    { const st = / (?:new york|new jersey|ny|nj)$/.exec(said), b = st && said.slice(0, st.index); if (b && (A.isHere(b) || require('./localdata').hasTown(b))) { w = findTown(said) || null; if (w && A.isHere(b) && (A.place(b) || {}).state === w.state) w = A.place(b); } }
    if (!w && h && !A.isHere(said)) { const hz = nearestZip(h.lat, h.lng); const n = hz && findTown(said, hz.state); if (n && hav(h.lat, h.lng, n.lat, n.lon) <= 60) w = { ...n }; }
    if (!w) { let listed = A.isHere(said); try { listed = listed || require('./rewrite').townSet().has(said) || require('./localdata').hasTown(said); } catch { /* none */ } if (listed) w = A.place(said); }
    return w && Number.isFinite(w.lat) ? { lat: w.lat, lng: w.lon, label: `${w.city}, ${STATES[w.state] || w.state}`, name: w.city, kind: 'locality', own: 1 } : null;
  }
  const findAt = async (t, ctx, h) => ownTown(t, ctx) || (maps && maps.findPlace ? await maps.findPlace(t, h || {}).catch(() => null) : null) || townPoint(t, ctx);
  const townPoint = (t, ctx) => { const w = townNoMaps(t, ctx); return w ? { lat: w.lat, lng: w.lon, label: w.name } : null; };
  async function gotNamed(s, ctx, found, said, from) {
    ctx.log('minyan', { step: 'named', found: found.length });
    if (found.length === 1 && !found[0].guess) return pickShul(s, ctx, found[0]);
    if (store) await store.set(NAMED(s), { list: found }, 1800).catch(() => {});
    if (found.length === 1) return ctx.menu({ ...s, s: 'mnncl', np: 0 }, `Did you mean ${sayShul(found[0].name)}${found[0].town ? ', in ' + found[0].town : ''}? If yes, press 1. To say it again, press star.`, { timeout: 8 });
    const hasMiles = found.every((x) => x.miles != null);
    if (hasMiles) {
      // Closest first, from the place said (or home), never "near you" (owner, Dec 30).
      const label = from || (home(ctx) || {}).label || 'you';
      const five = found.slice(0, 5);
      const more = found.length > 5 ? ` There ${found.length === 6 ? 'is' : 'are'} ${found.length - 5} more farther away; to hear ${found.length === 6 ? 'it' : 'them'}, press 9.` : '';
      return ctx.menu({ ...s, s: 'mnncl', np: 0 }, `${found[0].guess ? 'I am not sure I heard the name right. Did you mean one of these? ' : `${found.length} shuls with that name, closest to ${label} first. `}${five.map((x, i) => `${sayShul(x.name)}, ${x.town || String(x.address || '').split(',')[0]}, ${howFar(x.approx ? null : x.miles) || 'in that town'}, press ${i + 1}.`).join(' ')}${more}${found.length > 5 ? ' Or say a city to hear only the ones there.' : ''} To go back, press star.`, { timeout: 8, speech: true });
    }
    return ctx.menu({ ...s, s: 'mnnc' }, `I found ${found.length} shuls with that name. Which city or neighborhood are you looking for? Say it now. Or press 1 to hear the list of cities. To go back, press star.`, SAYP);
  }
  const NAMED = (s) => 'mnnm:' + s.c;
  async function namedList(s) { const r = await read2(NAMED(s)); return r && Array.isArray(r.list) ? r.list : []; }
  function cityLabels(list) {
    const towns = list.map((x) => x.town || x.short || 'a place I do not know');
    return list.map((x, i) => (towns.filter((t) => t === towns[i]).length > 1 ? `${x.name}, in ${towns[i]}` : towns[i]));
  }
  async function namedCityKey(s, k, speech, ctx) {
    const list = await namedList(s);
    if (k === '*') return start(s, ctx);
    if (!list.length) return start(s, ctx, 'Please say the name of the shul again. ');
    if (k === '1') {
      const labels = cityLabels(list);
      return ctx.menu({ ...s, s: 'mnncl' }, `${labels.map((l, i) => `${l}, press ${i + 1}.`).join(' ')} To go back, press star.`, { timeout: 8 });
    }
    if (!speech) return ctx.menu(s, `${k ? 'That key is not an option. ' : 'I did not hear you. '}Say the city or neighborhood, or press 1 to hear the list.`, SAYP);
    // The city said: in the shul's address, or within 10 miles of it.
    const w = words(speech).replace(/\b(in|the|city|of|neighborhood|town|please)\b/g, ' ').trim().replace(/\s+/g, ' ');
    let hits = w ? list.filter((x) => words(`${x.address} ${x.name}`).includes(` ${w} `) || words(`${x.address} ${x.name}`).includes(` ${w}`)) : [];
    if (!hits.length && maps && maps.findPlace) {
      const p = await findAt(speech, ctx, null);
      if (p) hits = list.filter((x) => hav(p.lat, p.lng, x.lat, x.lng) <= 10);
    }
    if (hits.length === 1) return pickShul(s, ctx, hits[0]);
    if (hits.length > 1) {
      if (store) await store.set(NAMED(s), { list: hits }, 1800).catch(() => {});
      return ctx.menu({ ...s, s: 'mnncl' }, `There are ${hits.length} there. ${hits.map((x, i) => `${sayShul(x.name)}, ${x.short || x.town}, press ${i + 1}.`).join(' ')} To go back, press star.`, { timeout: 8 });
    }
    return ctx.menu(s, 'I did not find one there. Say another city or neighborhood, or press 1 to hear the list.', SAYP);
  }
  async function namedPickKey(s, k, ctx) {
    const list = await namedList(s);
    if (k === '*') return start(s, ctx);
    const off = (s.np || 0) * 5;
    if (k === '9' && list.length > off + 5) {
      const next = list.slice(off + 5, off + 10);
      const more = list.length > off + 10 ? ' For more, press 9.' : '';
      return ctx.menu({ ...s, np: (s.np || 0) + 1 }, `${next.map((x, i) => `${sayShul(x.name)}, ${x.town || String(x.address || '').split(',')[0]}, ${howFar(x.approx ? null : x.miles) || 'in that town'}, press ${i + 1}.`).join(' ')}${more} To go back, press star.`, { timeout: 8 });
    }
    const it = list[off + Number(k) - 1];
    if (!it || !/^[1-8]$/.test(k || '')) return ctx.menu(s, `That key is not an option. ${list.slice(off, off + 5).map((x, i) => `${sayShul(x.name)}, ${x.town || ''}, press ${i + 1}.`).join(' ')}`, { timeout: 8 });
    return pickShul(s, ctx, it);
  }

  // One shul: read its website for times (a fresh request), then its card.
  const SHULK = (s) => 'mnsh:' + s.c;
  async function pickShul(s, ctx, d) {
    const shul = { id: d.id || '', approx: d.approx || undefined, name: sayShul(d.name), address: String(d.address || '').replace(/,?\s*(USA|United States)$/i, ''), short: d.short || '', town: d.town || townOf(d.address), phone: d.phone || '', phoneSrc: d.phone ? String(d.phoneSrc || (d.id ? 'Google Maps listing ' + d.id : '') || d.website || '').slice(0, 200) : '', website: d.website || '', lat: d.lat, lng: d.lng, times: d.times || [], nusach: d.nusach || '', scanned: !!d.scanned };
    if (store) await store.set(SHULK(s), shul, 1800).catch(() => {});
    if (shul.id || shul.address) await DB.learn(store, shul).catch(() => {});
    const st = { ...s, mla: Number.isFinite(d.lat) ? d.lat : s.mla, mlo: Number.isFinite(d.lng) ? d.lng : s.mlo, mln: shul.town || s.mln };
    if (shul.website && !shul.scanned && deps.scanPages && store) return ctx.goOn({ ...st, s: 'mnshl', go: 1 }, `${shul.name}. One moment, please, while I check its minyan times.`);
    if (!shul.website && !shul.scanned && !shul.looked && deps.findShulSite && deps.scanPages && store) return ctx.goOn({ ...st, s: 'mnshl', go: 1 }, `${shul.name}. One moment, please, while I check its minyan times.`);
    return shulCard({ ...st, s: 'mns' }, ctx, shul);
  }
  async function shulLoad(s, ctx) {
    const shul = await read2(SHULK(s));
    if (!shul) return start(s, ctx, 'Please say the name of the shul again. ');
    if (!shul.website && deps.findShulSite) {
      shul.looked = true;
      const u = await cap(deps.findShulSite(shul.name, shul.town || s.mln || '').catch(() => ''), 4500, '');
      if (u) { shul.website = u; shul.siteFound = 1; }
      ctx.log('minyan', { step: 'shul-site-search', found: u ? 1 : 0 });
    }
    const read = shul.website ? await cap(deps.scanPages([shul.website], { ms: 5000 }), 5500, {}) : {};
    const r = Object.values(read || {})[0];
    if (r) {
      shul.times = [...shul.times, ...stamp(r.times, 'website')];
      shul.nusach = shul.nusach || r.nusach || '';
      if (!shul.phone && r.phones.length === 1) { shul.phone = r.phones[0]; shul.phoneSrc = shul.website; }
    }
    shul.scanned = true;
    await store.set(SHULK(s), shul, 1800).catch(() => {});
    ctx.log('minyan', { step: 'shul-site', times: shul.times.length });
    return shulCard({ ...s, s: 'mns' }, ctx, shul);
  }
  const SHUL_KEYS = "For today's zmanim there, press 1. For the address and phone number slowly, press 2. For directions, press 3. To call the shul, press 4. To repeat, press 5. To email it, press 7. To go back, press star.";
  function shulCard(s, ctx, shul, pre = '') {
    const nus = shul.nusach ? ` ${/nusach/i.test(shul.nusach) ? '' : 'Nusach '}${shul.nusach}.` : /sephard|sefard|edot|mizrach/i.test(shul.name) ? ' Its name says it is Sephardic.' : '';
    const where = shul.address ? ` ${shul.address}.` : '';
    const ph = shul.phone ? ` Phone: ${slowNum(shul.phone)}.` : ' I did not find a phone number for it.';
    // No times from its website: the newest of the owner's shul lists, with its date.
    const lt = shul.times.length || shul.approx ? null : require('./localdata').listTimes(shul.name, s.mla, s.mlo);
    const listSay = lt ? ` Minyan times: ${String(lt.times).replace(/;/g, '.').replace(/\b(Mincha|Maariv|Shacharis) (?=\1\b)/g, '')}.${lt.older ? ' These times may be out of date.' : ''} Please call the shul to confirm.` : '';
    const times = shul.times.length ? ` Minyan times: ${allTimes(shul)}` : listSay ? listSay : ' I do not have its minyan times. Please call the shul to ask.';
    ctx.log('minyan', { step: 'shul-card' });
    return ctx.menu({ ...s, s: 'mns' }, `${pre}${shul.name}.${where}${ph}${nus}${times} ${SHUL_KEYS}`, { timeout: 8 });
  }
  // Today's zmanim for each prayer, where the shul is. Worked out from its
  // location, never from a website.
  function prayerWindows(s) {
    const info = Z.dayInfo(s.mla, s.mlo, now());
    const [sa, sb] = Z.window(info, 's'); const [ma, mb] = Z.window(info, 'm'); const [aa] = Z.window(info, 'a');
    const tz = info.tz !== 'America/New_York' ? ' These are local times there.' : '';
    return `Today in ${s.mln}: Shacharis from ${Z.sayClock(sa, info.tz)} until ${Z.sayClock(sb, info.tz)}. Mincha from ${Z.sayClock(ma, info.tz)} until ${Z.sayClock(mb, info.tz)}. Maariv from nightfall, at ${Z.sayClock(aa, info.tz)}.${tz}`;
  }
  async function shulKey(s, k, ctx) {
    const shul = await read2(SHULK(s));
    if (!shul) return start(s, ctx, 'Please say the name of the shul again. ');
    switch (k) {
      case '1': { let t; try { t = prayerWindows(s); } catch { t = 'Sorry, I could not work out the zmanim right now.'; } return ctx.menu(s, `${t} For all of today's zmanim, press 8. ${SHUL_KEYS}`, { timeout: 8 }); }
      case '8': return zmanim({ ...s, s: 'mnz', back: 'mns' }, ctx);
      case '2': return ctx.menu(s, `${shul.name}. ${shul.address || 'I do not have its address'}. ${shul.phone ? `The phone number is ${slowNum(shul.phone)}. Again: ${slowNum(shul.phone)}.` : 'I did not find a phone number for it.'} ${SHUL_KEYS}`, { timeout: 10 });
      case '3': return directions(s, ctx, shul, SHUL_KEYS);
      case '4': return callShul(s, ctx, shul, SHUL_KEYS);
      case '5': return shulCard(s, ctx, shul);
      case '7': return emailShul(s, ctx, shul, SHUL_KEYS);
      case '*': return start(s, ctx);
      default: return shulCard(s, ctx, shul, 'That key is not an option. ');
    }
  }
  async function directions(s, ctx, it, keys) {
    if (it.id && ctx.directionsTo) return ctx.directionsTo(s, it.id, it.name);
    const h = home(ctx);
    if (!h || !maps || !maps.drive || !it.address) return ctx.menu(s, `${it.address ? 'I need your home address for that.' : 'I do not have its address.'} For step by step directions, use Getting around, then directions. ${keys}`);
    const d = await maps.drive({ lat: h.lat, lng: h.lng }, it.address).catch(() => null);
    return ctx.menu(s, `${d ? `From home it is about ${d.time} by car, ${d.distance}.` : 'I could not work out the drive.'} For step by step directions, use Getting around, then directions. ${keys}`);
  }
  const hasSource = (it) => !!(it && (it.phoneSrc || it.phoneFrom));
  function callShul(s, ctx, it, keys) {
    const num = usNum(it.phone);
    if (!num) return ctx.menu(s, `${it.phone ? `I can only connect calls to numbers in the United States. The number is ${slowNum(it.phone)}.` : 'I did not find a phone number for it.'} ${keys}`);
    // Never a number with no page it came from (owner, Part F4).
    if (!hasSource(it)) { ctx.log('minyan', { step: 'call-refused', why: 'no-source' }); return ctx.menu(s, `I could not confirm that number, so I will not call it. Please call the shul another way. ${keys}`); }
    if (!ctx.connect) return ctx.menu(s, `Connecting calls is turned off on your website, in Settings. The number is ${slowNum(num)}. ${keys}`);
    ctx.log('minyan', { step: 'call' });
    return ctx.connect({ ...s }, num, it.name, 'Ask them when the next minyan is. ') || ctx.menu(s, `I cannot call that number from here. ${keys}`);
  }
  async function emailShul(s, ctx, it, keys) {
    const to = (ctx.emailTo && ctx.emailTo()) || [];
    if (!to.length && ctx.addEmail) return ctx.addEmail(s, 'No one with an email address is in your address book yet. ', true);
    if (!to.length || !ctx.sendEmail) return ctx.menu(s, `No one with an email address is in your address book yet. ${keys}`);
    const lines = [it.name, it.address, it.phone ? `Phone: ${it.phone}` : '', it.website ? `Website: ${it.website}` : '', it.nusach || '', it.note, allTimes(it), `Near: ${s.mln}`].filter(Boolean);
    try { await ctx.sendEmail(to[0].email, `Minyan: ${it.name}`, lines.join('\n')); return ctx.menu(s, `Sent to ${to[0].name}. ${keys}`); } catch { return ctx.menu(s, `Sorry, the email did not go through. ${keys}`); }
  }

  // ---------- the list of shuls in a city: a few at a time, briefly ----------
  const PAGE = 5;
  function brief(s, ctx, r, pre = '') {
    const pg = s.pg || 0;
    const part = r.items.slice(pg * PAGE, pg * PAGE + PAGE);
    if (!part.length) return cityAsk(s, ctx, 'That was the last one. ');
    const head = pg === 0 ? `${r.items.length} shul${r.items.length === 1 ? '' : 's'} and minyanim near ${s.mln}, nearest first. ` : '';
    const line = part.map((x, i) => { const hood = String(x.address || '').split(',').slice(1).join(',').trim() || x.address || ''; return `${i + 1}, ${sayShul(x.name)}${hood ? ', ' + hood : ''}.`; }).join(' ');
    const more = r.items.length > (pg + 1) * PAGE ? ` For ${Math.min(PAGE, r.items.length - (pg + 1) * PAGE)} more, press 9.` : '';
    return ctx.menu({ ...s, s: 'mnsl', pg }, `${pre}${head}Press a number anytime to hear one. ${line}${more} To go back, press star.`, { timeout: 8 });
  }
  async function briefKey(s, k, ctx) {
    const r = await getRes(s);
    if (!r || !r.items) return again({ ...s, mp: 'x', ml: 1 }, ctx) || cityAsk(s, ctx);
    if (k === '*') return cityAsk(s, ctx);
    if (k === '9') return brief({ ...s, pg: (s.pg || 0) + 1 }, ctx, r);
    const i = (s.pg || 0) * PAGE + Number(k) - 1;
    if (!/^[1-5]$/.test(k) || !r.items[i]) return brief(s, ctx, r, 'That key is not an option. ');
    return one({ ...s, s: 'mnr', mi: i }, ctx, r);
  }

  function zmanim(s, ctx, pre = '') {
    let info;
    try { info = Z.dayInfo(s.mla, s.mlo, now()); } catch { return ctx.menu({ ...s, s: 'mnz' }, `${pre}Sorry, I could not work out the zmanim right now. To call ${ZMANIM_LINE.name}, press 7. To go back, press star.`); }
    const tz = info.tz !== 'America/New_York' ? ' Times are local time there.' : '';
    ctx.log('minyan', { step: s.zf ? 'zmanim-all' : 'zmanim' });
    // What is coming up next first; the whole day on 1.
    if (!s.zf) {
      let tom = null;
      try { tom = Z.dayInfo(s.mla, s.mlo, now(), 1); } catch { tom = null; }
      return ctx.menu({ ...s, s: 'mnz' }, `${pre}Zmanim for ${s.mln}, ${info.hebrew}.${tz} ${Z.sayNext(info, now(), tom)} For all of today's zmanim, press 1. To hear it again, press 5. To call ${ZMANIM_LINE.name}, press 7. For more choices, press 0. To go back, press star.`, { timeout: 8 });
    }
    return ctx.menu({ ...s, s: 'mnz' }, `${pre}All of today's zmanim for ${s.mln}.${tz} ${Z.sayZmanim(info)} To hear it again, press 5. To call ${ZMANIM_LINE.name}, press 7. For more choices, press 0. To go back, press star.`, { timeout: 8 });
  }
  async function zmanimKey(s, k, ctx) {
    if (k === '1') return zmanim({ ...s, zf: 1 }, ctx);
    if (k === '5') return zmanim(s, ctx);
    if (k !== '*' && k !== '7') return zmanim(s, ctx, 'That key is not an option. ');
    if (k === '*' && s.zf) return zmanim({ ...s, zf: undefined }, ctx);
    s = { ...s, zf: undefined };
    if (s.back === 'mns') { const shul = store ? await store.get(SHULK(s)).catch(() => null) : null; if (shul) return shulCard({ ...s, s: 'mns', back: undefined }, ctx, shul); }
    if (k === '7' && ctx.connect && ZMANIM_LINE.source) return ctx.connect({ ...s, s: 'mnp' }, ZMANIM_LINE.number, ZMANIM_LINE.name) || prayerMenu(s, ctx);
    return prayerMenu(s, ctx);
  }

  // ---------- searching (two requests: find, then read websites) ----------
  async function load(s, ctx) {
    const qs = ['synagogue', 'orthodox shul', 'Chabad', 'beis medrash kollel', ...(s.mk ? ['chapel', 'Jewish chaplain'] : [])];
    const c = { lat: s.mla, lng: s.mlo };
    const [fromMaps, web, more] = await Promise.all([
      maps && maps.nearby ? cap(maps.nearby(qs, s.mla, s.mlo, { radius: 15000, max: 18 }), 6500, []) : [],
      deps.searchArea ? cap(deps.searchArea(s.mln, { timeoutMs: 6000 }).catch((e) => ({ err: e })), 6800, { places: [], pages: [] }) : { places: [], pages: [] },
      cap(candidates(c, ctx), 6800, []),
    ]);
    const m1 = (fromMaps || []).filter(shulLike).map((d) => ({ id: d.id, name: d.name, phone: d.phone, phoneSrc: d.phone ? String(d.phoneSrc || `Google Maps listing ${d.id || d.name}`).slice(0, 200) : '', address: d.short || d.address, website: d.website, lat: d.lat, lng: d.lng, kind: d.kind, src: 'Google Maps' }));
    const w = web && !web.err ? web : { places: [], pages: [] };
    const m2 = (w.places || []).filter((p) => !NOT_SHUL.test(`${p.name} ${p.kind}`));
    // Every other shul known there (OpenStreetMap, Google's long list,
    // shuls callers found): name and address, for the full list.
    const m3 = (more || []).map((x) => ({ id: x.id, name: x.name, address: x.address, lat: x.lat, lng: x.lng, kind: x.kind, src: x.src || 'Google Maps and OpenStreetMap' }));
    // The Dialjet shul lists (owner, Dec 28: "why doesn't it ever search our
    // lists"): every listed shul there, with the davening times its list
    // gives, said with the list's name and date. No phone number from them.
    let m0 = [];
    try {
      if (!deps.noShulList) m0 = require('./localdata').listShulsNear(s.mla, s.mlo, 15, 80).map((x) => ({
        name: x.name, address: [x.address, x.city, x.zip].filter(Boolean).join(', '), lat: x.lat, lng: x.lng, kind: 'Synagogue', src: 'list', approx: true,
        phone: '', website: '', note: '',
        times: stamp(x.listTimes.map((t) => ({ ...t, src: x.listFrom || 'the Dialjet shul list', ldate: x.listDate })), 'list'),
      }));
    } catch { m0 = []; }
    const all = merge([m1, m2, m0, m3]).map((p) => ({ ...p, miles: Number.isFinite(p.lat) ? Math.round(hav(s.mla, s.mlo, p.lat, p.lng) * 10) / 10 : null }))
      .filter((p) => p.miles === null || p.miles <= 25);
    // With a phone or website first (they can have times), then nearest.
    const rich = (p) => ((p.times && p.times.length) || p.phone || p.website || p.note ? 0 : 1);
    all.sort((a, b) => rich(a) - rich(b) || (a.miles ?? 99) - (b.miles ?? 99));
    const places = all.slice(0, 30);
    // The rest, short, so the whole list fits in one store key.
    const extra = all.slice(30).map((p) => [String(p.name).slice(0, 50), String(p.address || '').slice(0, 40), p.miles]);
    while (extra.length && JSON.stringify(extra).length > 7000) extra.pop();
    // Times in the search results themselves, for a place whose name they carry.
    for (const t of w.times || []) {
      const p = places.find((x) => keyOf(x.name).length > 3 && keyOf(t.title).includes(keyOf(x.name)));
      if (p) p.times.push(...stamp([{ p: t.p, t: t.t, rel: t.rel, days: t.days, src: t.src }], 'search'));
    }
    const why = web && web.err ? `${web.err.status || ''} ${web.err.why || ''}` : '';
    const area = { places, extra, pages: w.pages || [], webErr: why ? (/429|run out|limit|quota|plan/i.test(why) ? 'quota' : 'down') : '', done: false };
    const slow = net.wasSlow();
    if (slow && !area.places.length && !area.pages.length) return start({ ...s, kq: undefined }, ctx, SLOW);
    const saved = store ? await store.set(AREA(s), area, slow ? 600 : 3 * 24 * 3600).then(() => true, () => false) : false;
    ctx.log('minyan', { step: 'found', maps: m1.length, web: m2.length, more: m3.length, places: area.places.length + extra.length });
    if (!area.places.length && !area.pages.length) return none(s, ctx, '');
    // Not saved: the next step could not find it, so the list is said now.
    if (!saved) return list({ ...s, ra: undefined }, ctx, area);
    const sites = area.places.filter((p) => p.website).length + area.pages.length;
    const n = area.places.length + extra.length;
    return ctx.goOn({ ...s, s: 'mnscan', go: 1 }, `I found ${n === 1 ? '1 shul or minyan' : `${n} shuls and minyanim`}.${sites ? ' One moment, please, while I check the times.' : ''}`);
  }
  async function scan(s, ctx, have = null) {
    const area = (have && have.places ? have : null) || await read2(AREA(s));
    if (!area) return again(s, ctx) || prayerMenu(s, ctx);
    const urls = [...area.places.filter((p) => p.website).sort((a, b) => (a.miles ?? 99) - (b.miles ?? 99)).map((p) => p.website), ...area.pages];
    const read = deps.scanPages && urls.length ? await cap(deps.scanPages(urls.slice(0, 10), { ms: 5500 }), 6500, {}) : {};
    let n = 0;
    for (const [u, r] of Object.entries(read || {})) {
      const host = hostOf(u);
      const p = area.places.find((x) => x.website && hostOf(x.website) === host);
      if (p) {
        p.times = [...p.times, ...stamp(r.times, 'website')];
        if (!p.phone && r.phones.length === 1 && usNum(r.phones[0])) { p.phone = usNum(r.phones[0]); p.phoneFrom = host; p.phoneSrc = u; }
        if (r.times.length) n++;
      } else if (r.times.length) {
        // A minyan page from the search (a directory or a minyan's own page).
        area.places.push({ name: host.replace(/\.(org|com|net|info)$/, '').replace(/[.-]/g, ' '), phone: r.phones.length === 1 ? usNum(r.phones[0]) : '', phoneFrom: host, phoneSrc: r.phones.length === 1 ? u : '', website: u, address: '', miles: null, kind: 'web page', src: ['the web'], times: stamp(r.times, 'page') });
        n++;
      }
    }
    area.done = true;
    if (store) await store.set(AREA(s), area, 3 * 24 * 3600).catch(() => {});
    ctx.log('minyan', { step: 'scan', pages: Object.keys(read || {}).length, withTimes: n });
    return list({ ...s, ra: undefined }, ctx, area);
  }

  // ---------- results ----------
  const minOf = (ms, tz) => { const [h, m] = new Date(ms).toLocaleTimeString('en-GB', { timeZone: tz || 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number); return (h % 24) * 60 + m; };
  function build(s, area) {
    const t = now();
    // "Shacharis tomorrow": tomorrow's list, earliest first (Dec 28).
    const info = Z.dayInfo(s.mla, s.mlo, s.md ? t + 24 * 3600000 : t);
    const want = s.mp === 'n' || s.mp === 'x' ? ['s', 'm', 'a'] : [s.mp];
    const items = area.places.map((p) => {
      const mine = p.times.filter((x) => want.includes(x.p));
      const today = mine.filter((x) => dayOk(x.days, info)).map((x) => ({ ...x, when: whenOf(x, info) })).filter((x) => Number.isFinite(x.when)).sort((a, b) => a.when - b.when);
      // "Maariv after nine", "Shacharis at eight" (owner, Jan 1).
      const inT = (x) => { if (s.af == null && s.bf == null) return true; let mm = minOf(x.when, info.tz); if (s.af >= 1440 - 15 || (x.p === 'a' && mm < 240)) mm += mm < 720 ? 1440 : 0; return (s.bf == null || mm <= s.bf) && (s.af == null || mm >= s.af); };
      const left = (s.md ? today : today.filter((x) => x.when >= t - 5 * 60000)).filter(inT);
      // "The latest Maariv": the last one of the day (Dec 28).
      const next = (s.mz ? left[left.length - 1] : left[0]) || null;
      return { ...p, next, later: next ? today.filter((x) => x.when > next.when && x.p === next.p).map((x) => x.when).slice(0, 3) : [], has: mine.length };
    });
    const dist = (a, b) => (a.miles ?? 99) - (b.miles ?? 99);
    if (s.mp === 'x') items.sort(dist);
    else {
      const rank = (x) => (x.next ? 0 : x.has ? 1 : x.phone ? 2 : 3);
      // Nearest to the place said first (owner, Dec 30: "list based on how close
      // or far the shul is"); "the latest Maariv" stays latest first.
      items.sort((a, b) => rank(a) - rank(b) || (s.mz && a.next && b.next ? b.next.when - a.next.when : 0) || dist(a, b) || (a.next && b.next ? a.next.when - b.next.when : 0));
    }
    let out = items.slice(0, 30);
    // The full list ("every shul nearby"): the others too, nearest first.
    if (s.mp === 'x' && Array.isArray(area.extra) && area.extra.length) {
      const rest = area.extra.map(([name, address, miles]) => ({ name, address, miles, phone: '', website: '', kind: '', note: '', src: [], times: [], next: null, later: [], has: 0 }));
      out = [...items, ...rest].sort(dist);
    }
    return { items: out, tz: info.tz, webErr: area.webErr };
  }
  function estimateFor(s) {
    if (!['s', 'm', 'a'].includes(s.mp)) return '';
    try { return estimate(Z.dayInfo(s.mla, s.mlo, now()), s.mp); } catch { return ''; }
  }
  async function list(s, ctx, area) {
    // "Tomorrow" or "the latest" said with the request (set by the main menu).
    if (store && s.md === undefined && s.mz === undefined) { const w = await store.get('mnw:' + s.c).catch(() => null); if (w) { s = { ...s, md: w.d ? 1 : undefined, mz: w.late ? 1 : undefined, ...(w.at ? { af: w.at.af, bf: w.at.bf, atn: w.at.say, amb: w.at.amb } : {}) }; await store.set('mnw:' + s.c, null, 1).catch(() => {}); } }
    // "A minyan at 9:30": this morning when that is still to come.
    if (s.amb) { const nowM = minOf(now(), Z.tzOf(s.mla, s.mlo)), h = (s.bf ?? s.af) - 720; if (h >= 300 && (s.md || h > nowM)) s = { ...s, af: s.af == null ? undefined : s.af - 720, bf: s.bf == null ? undefined : s.bf - 720, atn: String(s.atn).replace('P M', 'A M') }; s = { ...s, amb: undefined }; }
    let r = build(s, area), noAt = '';
    // None at that time: said, and then the others.
    if (s.atn && !r.items.some((x) => x.next)) { noAt = `I do not have a ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp] || 'minyan'} ${s.atn}. `; s = { ...s, af: undefined, bf: undefined, atn: undefined, amb: undefined }; r = build(s, area); }
    // No more of them today: tomorrow's, said as tomorrow's (owner, Jan 1).
    if (!s.md && !s.ml && s.mp !== 'x' && s.bf == null && !r.items.some((x) => x.next)) {
      const s2 = { ...s, md: 1 }, r2 = build(s2, area);
      if (r2.items.some((x) => x.next)) { noAt += `I do not have a ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp]} still coming up today. `; s = s2; r = r2; }
    }
    if (store) await store.set(RES(s), r, 1800).catch(() => {});
    if (!r.items.length) return none(s, ctx);
    if (s.ml) return brief({ ...s, s: 'mnsl', pg: 0 }, ctx, r);
    const what = s.mp === 'n' ? 'minyan' : PRAYER[s.mp];
    const withTime = r.items.filter((x) => x.next).length;
    const head = s.mp === 'x' ? `${r.items.length} shuls and minyanim near ${s.mln}, nearest first. `
      : withTime ? `${withTime} place${withTime === 1 ? ' lists' : 's list'} a ${what}${s.atn ? ` ${s.atn}` : ''} ${s.md ? 'tomorrow' : 'still coming up today'}, ${s.mz ? 'latest' : `nearest to ${s.mln}`} first. Please call to confirm the time. `
        : `No minyan time found for a ${what} ${s.md ? 'tomorrow' : 'still coming up today'}. ${estimateFor(s)}Here are the shuls nearby, so you can call and ask. `;
    return one({ ...s, s: 'mnr', mi: 0 }, ctx, r, noAt + head);
  }

  // Half a year old or more, or with no date: said as maybe changed.
  const oldTime = (x, nowMs) => x.kind === 'list' && !(nowMs - Date.parse(x.ldate || '') < 182 * 864e5);
  function sayItem(it, i, total, s, tz, nowMs) {
    const blob = `${it.name} ${it.kind}`;
    const kind = /chabad|lubavitch/i.test(blob) ? 'a Chabad house' : /group/i.test(it.kind) ? 'a minyan group' : /chapel|chaplain/i.test(blob) && !/synag|shul/i.test(blob) ? 'a chapel' : '';
    const dist = sayMiles(it.miles);
    // A minyan known only from a web page: its address is a website's name, not said.
    let line = `${i + 1} of ${total}. ${it.kind === 'web page' ? 'Another minyan in the area' : it.name}${kind ? ', ' + kind : ''}${dist ? ', ' + dist : ''}${it.address ? ', ' + it.address : ''}.`;
    if (it.note) line += ` ${it.note}.`;
    if (it.next) {
      const mins = Math.round((it.next.when - nowMs) / 60000);
      const soon = mins <= 0 ? ', starting now' : mins < 120 ? `, in ${mins} minutes` : '';
      const rel = it.next.rel ? ` That is ${Math.abs(it.next.rel.min)} minutes ${it.next.rel.min < 0 ? 'before' : 'after'} ${it.next.rel.z === 'neitz' ? 'sunrise' : 'shkia'}.` : '';
      const days = it.next.days ? (DAY_SAY[it.next.days] ? ` Listed ${DAY_SAY[it.next.days]}.` : '') : ' It does not say which days.';
      const others = it.later.map((w) => Z.sayClock(w, tz));
      line += ` ${PRAYER[it.next.p]} at ${Z.sayClock(it.next.when, tz)}${soon}.${oldTime(it.next, nowMs) ? ' This time may have changed.' : ''}${rel}${days}${others.length ? ' Also at ' + others.join(', ') + '.' : ''}`;
    } else if (s.mp !== 'x' && it.has) line += ` The ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp]} times I have are over for today, or for other days. For all its times, press 6.`;
    else if (it.times.length) line += ' For its minyan times, press 6.';
    else line += ' I do not have its minyan times.';
    line += it.phone ? ` To call, press 4.` : ' I did not find a phone number for it.';
    return line;
  }
  const KEYS_SHORT = 'For the next one, press 5. For all choices, press 0. To go back, press star.';
  function one(s, ctx, r, pre = '') {
    const it = r.items[s.mi];
    if (!it) return prayerMenu(s, ctx, 'That was the last one. ');
    return ctx.menu({ ...s, s: 'mnr' }, `${pre}${sayItem(it, s.mi, r.items.length, s, r.tz, now())} ${KEYS_SHORT}`, { timeout: 8 });
  }
  const ALL_KEYS = 'Help. Zmanim, 1. Address and phone slowly, 2. Directions, 3. Call, 4. Next one, 5. All its minyan times, 6. Email the details, 7. Go back, star. ';
  // A read that fails is tried once more; a list that is gone is made again
  // from the saved search. Nothing tells the caller it "expired" (Jan 1).
  const read2 = async (k) => { if (!store) return null; try { return await store.get(k); } catch { return store.get(k).catch(() => null); } };
  async function getRes(s) {
    const r = await read2(RES(s));
    if (r && r.items) return r;
    if (s.mla == null) return null;
    const area = await read2(AREA(s));
    if (!area) return null;
    const b = build(s, area);
    if (store) await store.set(RES(s), b, 1800).catch(() => {});
    return b;
  }
  // Nothing saved at all: search again, once, and go on.
  const again = (s, ctx) => (s.mla != null && !s.ra ? ctx.goOn({ ...s, s: 'mnload', mp: s.mp || 'n', ra: 1, go: 1 }, 'One moment, please.') : null);
  // Where a time came from is kept with it, and not said on the phone
  // (owner, Jan 1: "just answer professionally").
  function allTimes(it) {
    if (!it.times.length) return 'I do not have its minyan times.';
    const by = {};
    for (const t of it.times) {
      const k = `${PRAYER[t.p]}${t.days && DAY_SAY[t.days] ? ' ' + DAY_SAY[t.days] : ''}`;
      const say = t.t ? Z.sayClock(Z.atClock({ y: 2026, m: 1, d: 1 }, t.t, 'UTC'), 'UTC') : `${Math.abs(t.rel.min)} minutes ${t.rel.min < 0 ? 'before' : 'after'} ${t.rel.z === 'neitz' ? 'sunrise' : 'shkia'}`;
      (by[k] = by[k] || []).push(say);
    }
    return `${Object.entries(by).map(([k, v]) => `${k}: ${v.join(', ')}`).join('. ')}. Times can change, so please call to confirm.`;
  }

  async function resultKey(s, k, ctx) {
    const r = await getRes(s);
    if (!r || !r.items) return again(s, ctx) || prayerMenu(s, ctx);
    if (!r.items[s.mi]) return one({ ...s, mi: 0 }, ctx, r);
    const it = r.items[s.mi];
    if (k === '*') return s.ml ? brief({ ...s, pg: Math.floor(s.mi / PAGE) }, ctx, r) : prayerMenu(s, ctx);
    if (k === '5') return s.mi + 1 < r.items.length ? one({ ...s, mi: s.mi + 1 }, ctx, r) : (s.ml ? cityAsk(s, ctx, 'That was the last one. ') : prayerMenu(s, ctx, 'That was the last one. '));
    if (k === '6') return ctx.menu(s, `${it.name}. ${allTimes(it)} ${KEYS_SHORT}`, { timeout: 8 });
    if (k === '2') {
      const addr = it.address || 'I do not have its address';
      const ph = it.phone ? `The phone number is ${slowNum(it.phone)}. Again: ${slowNum(it.phone)}.` : 'I did not find a phone number for it.';
      return ctx.menu(s, `${it.name}. ${addr}. ${ph} To hear it again, press 2. ${KEYS_SHORT}`, { timeout: 10 });
    }
    if (k === '4') return callShul(s, ctx, it, KEYS_SHORT);
    if (k === '3') return directions(s, ctx, it, KEYS_SHORT);
    if (k === '1') {
      const p = s.mp === 's' || s.mp === 'm' || s.mp === 'a' ? s.mp : (it.next && it.next.p) || '';
      if (!p) { let t; try { t = prayerWindows(s); } catch { t = 'Sorry, I could not work out the zmanim right now.'; } return ctx.menu(s, `${t} ${KEYS_SHORT}`, { timeout: 8 }); }
      const info = Z.dayInfo(s.mla, s.mlo, now());
      const [a, b] = Z.window(info, p);
      return ctx.menu(s, `${p === 'a' ? `Maariv is from nightfall, at ${Z.sayClock(a, info.tz)}.` : `${PRAYER[p]} is from ${Z.sayClock(a, info.tz)} until ${Z.sayClock(b, info.tz)}.`} ${KEYS_SHORT}`);
    }
    if (k === '7') return emailShul(s, ctx, it, KEYS_SHORT);
    return one(s, ctx, r, k === '0' ? ALL_KEYS : 'That key is not an option. ');
  }

  // Nothing found: the zman, who to ask, and what to do.
  // No minyan time found: the calculated window, said as an estimate
  // (owner, Part F7). Zmanim are calculated; minyan times are set by people.
  function estimate(info, p) {
    // No nightfall there now (far north or south): nothing to say.
    if (p === 'a' && !Number.isFinite(Number(info.t.tzeis)) || p !== 'a' && Z.window(info, p).some((x) => !Number.isFinite(Number(x)))) return '';
    if (p === 'a') return `Maariv can be davened from nightfall, at ${Z.sayClock(info.t.tzeis, info.tz)}. `;
    const [a, b] = Z.window(info, p);
    return `${PRAYER[p]} can be davened from ${Z.sayClock(a, info.tz)} until ${p === 'm' ? 'shkia at ' : ''}${Z.sayClock(b, info.tz)}. `;
  }
  function none(s, ctx, pre = '') {
    let span = ''; let local = '';
    try {
      const info = Z.dayInfo(s.mla, s.mlo, now());
      const p = s.mp === 's' || s.mp === 'm' || s.mp === 'a' ? s.mp : null;
      if (p) span = estimate(info, p);
      local = span && info.tz !== Z.tzOf(40.7, -74) ? 'That is local time there. ' : '';
    } catch { span = ''; }
    return ctx.menu({ ...s, s: 'mnnone' }, `${pre}I did not find a shul or a minyan near ${s.mln}. ${span}${local}For tips on finding one, press 1. To hear all the zmanim, press 5. To go back, press star.`);
  }
  const TIPS = [
    'Call the nearest Chabad house: they almost always know of a minyan, even an informal one.',
    'In a hospital, ask for the Jewish chaplain or Bikur Cholim.',
    'At an airport, ask for the chapel or the interfaith prayer room.',
    'In a hotel, ask the front desk if there is a Jewish group staying.',
    'A kosher restaurant or grocery nearby usually knows too.',
    `To find a phone number by name, ${require('./menumap').pressFrom('findnumber')}.`,
  ];
  // One short tip at a time, so no message runs long.
  function tip(s, ctx, pre = '') {
    const i = Math.min(Math.max(0, s.mti | 0), TIPS.length - 1);
    const last = i === TIPS.length - 1;
    return ctx.menu({ ...s, s: 'mntip', mti: i }, `${pre}${i === 0 ? 'Tips. ' : ''}Tip ${i + 1} of ${TIPS.length}. ${TIPS[i]} ${last ? 'That was the last tip.' : 'For the next tip, press 1.'} To hear it again, press 2. To go back, press star.`);
  }
  function tipKey(s, k, ctx) {
    if (k === '1' && (s.mti | 0) < TIPS.length - 1) return tip({ ...s, mti: (s.mti | 0) + 1 }, ctx);
    if (k === '2' || k === '1') return tip(s, ctx);
    return none({ ...s, mti: undefined }, ctx);
  }
  function noneKey(s, k, ctx) {
    if (k === '1') return tip({ ...s, mti: 0 }, ctx);
    if (k === '5') return zmanim(s, ctx);
    return prayerMenu(s, ctx);
  }

  // ---------- routing ----------
  async function key(s, k, speech, ctx) {
    switch (s.s) {
      case 'mn': return where(s, k, speech, ctx);
      case 'mnsay': return heard(s, speech, k, ctx);
      case 'mnp': return cityKey(s, k, speech, ctx);
      case 'mnz': return zmanimKey(s, k, ctx);
      case 'mnr': return resultKey(s, k, ctx);
      case 'mnnone': return noneKey(s, k, ctx);
      case 'mntip': return tipKey(s, k, ctx);
      case 'mncity': return cityKey(s, k, speech, ctx);
      case 'mnch': return choiceKey(s, k, ctx);
      case 'mnnc': return namedCityKey(s, k, speech, ctx);
      // A city said over the closest-first list picks the ones there.
      case 'mnncl': return speech && !k ? namedCityKey({ ...s, s: 'mnnc' }, k, speech, ctx) : namedPickKey(s, k, ctx);
      case 'mns': return shulKey(s, k, ctx);
      case 'mnsl': return briefKey(s, k, ctx);
      case 'mnwhat': return whatKey(s, k, ctx);
      case 'mnwc': return whatCity(s, k, speech, ctx);
      case 'mnkey': return typed(s, k, ctx);
      default: return start(s, ctx);
    }
  }
  async function render(s, opt, ctx) {
    const help = opt && opt.help ? 'Help. Please call the shul to confirm times. ' : '';
    switch (s.s) {
      case 'mnload': return load(s, ctx);
      case 'mnscan': return scan(s, ctx);
      case 'mnlist': { const a = store ? await store.get(AREA(s)).catch(() => null) : null; return a ? list(s, ctx, a) : load(s, ctx); }
      case 'mnp': return prayerMenu(s, ctx, help);
      case 'mnz': return opt && opt.help ? prayerMenu({ ...s, s: 'mnp', zf: undefined }, ctx, 'More choices. ') : zmanim(s, ctx, help);
      case 'mnr': { const r = await getRes(s); return r && r.items[s.mi] ? one(s, ctx, r, opt && opt.help ? ALL_KEYS : '') : prayerMenu(s, ctx, help); }
      case 'mnnone': return none(s, ctx, help);
      case 'mntip': return tip(s, ctx, help);
      case 'mnshl': return shulLoad(s, ctx);
      case 'mncity': return opt && opt.help ? ctx.menu(s, `${help}All choices. The next minyan, 1. Shacharis, Mincha or Maariv, 2, 3 or 4. Zmanim, 5. A list of every shul, 6. ${s.top ? 'Another city or ZIP code' : 'Another place'}, 7. To type a shul's name on the keypad, 9. Or just say a shul's name. To go back, star.`, SAYP) : cityAsk(s, ctx);
      case 'mnch': { const c = store ? await store.get(CHOICE(s)).catch(() => null) : null; return c ? choiceAsk(s, ctx, c.shuls, c.place, help) : start(s, ctx, help); }
      case 'mns': { const shul = store ? await store.get(SHULK(s)).catch(() => null) : null; return shul ? shulCard(s, ctx, shul, help) : start(s, ctx, help); }
      case 'mnsl': { const r = await getRes(s); return r && r.items ? brief(s, ctx, r, help) : cityAsk(s, ctx, help); }
      case 'mnwhat': { const w = store ? await store.get(WHAT(s)).catch(() => null) : null; return w ? whatAsk(s, ctx, w.said, w.place, help) : start(s, ctx, help); }
      case 'mnwc': return ctx.menu(s, `${help}In which city or neighborhood is the shul? Say it, or type its ZIP code and then pound. To go back, press star.`, CITYP);
      case 'mnkey': return typeAsk(s, ctx, help);
      case 'mnnc': case 'mnncl': return ctx.menu({ ...s, s: 'mnnc' }, `${help}Which city or neighborhood are you looking for? Say it now. Or press 1 to hear the list of cities. To go back, press star.`, SAYP);
      default: return Number.isFinite(s.mla) ? prayerMenu(s, ctx, help) : start(s, ctx, help);
    }
  }
  return { start, key, render, atPlace };
}

module.exports = { samePlace, createMinyanPhone, merge, dayOk, ZMANIM_LINE, nameMatches, townOf, sayShul };
