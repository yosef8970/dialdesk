'use strict';
// Davening times, read from the owner's shul lists (src/shuls-data.js), from
// what an owner typed for their own shul, and from a shul's own website.
// Used by the Shuls app in My phone (src/shop/phoneshul.js) and by the
// assistant; the phone line may use it the same way.
//
//   parse(text)            "Mincha 2:00, Sunday 1:45; Maariv 9:15" ->
//                          [{ p:'m', t:'14:00', days:[1..5], season:'' }, ...]
//   onDay(times, info)     the ones that count on one day, with their hour
//   next(lat, lng, opts)   the coming minyanim near a place, soonest first
// Only weekday times: Shabbos, Yom Tov, Rosh Chodesh and fast day times are
// never shown as an ordinary day's. Nothing is guessed: "at the zman" and
// "after Mincha" stay words.
const Z = require('./zmanim');
const L = require('./localdata');
const decency = require('./decency');

const P = { s: 'Shacharis', m: 'Mincha', a: 'Maariv' };
const WORD = { shacharis: 's', shachris: 's', shacharit: 's', shachrit: 's', mincha: 'm', minchah: 'm', maariv: 'a', mariv: 'a', arvit: 'a', arvis: 'a' };
const DAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5 };
const WEEK = [0, 1, 2, 3, 4, 5];
const DN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const DAYWORD = '(sun|mon|tue|wed|thu|fri)[a-z]*';
const TOKEN = new RegExp([
  '(?<skip>shabbos|shabbat|saturday|\\bsat\\b|motzei|motzaei|rosh ch?odesh|yom tov|\\berev\\b|\\bfasts?\\b|chanukah|purim|sukkos|pesach|chol hamoed|holidays?|legal|leil|bein hazmanim|elul|selichos)',
  '(?<season>\\bsummer|\\bwinter|\\bspring|\\bfall\\b)',
  `(?<range>${DAYWORD}\\s*(?:-|–|to|through|thru)\\s*(?<to>sun|mon|tue|wed|thu|fri)[a-z]*)`,
  `(?<list>${DAYWORD}(?:\\s*(?:,|/|&|and)\\s*(?:sun|mon|tue|wed|thu|fri)[a-z]*)*)`,
  '(?<wk>\\bweekdays?|\\bdaily)',
  '(?<every>every (?:half hour|hour|30 min(?:ute)?s?|20 min(?:ute)?s?|15 min(?:ute)?s?),? (?:from )?\\d{1,2}:\\d\\d (?:to|until|-) \\d{1,2}:\\d\\d)',
  '(?<rel>(?:\\d{1,3}\\s*(?:-|–|to)\\s*)?\\d{1,3} ?min(?:ute)?s?\\.? (?:before|after) (?:shkiya|shkiah|shkia|sunset|plag|neitz|netz|sunrise|nightfall|tzeis))',
  '(?<netz>\\bvasikin|\\bvatikin|\\bneitz|\\bnetz|\\bsunrise)',
  '(?<word>(?:right )?after (?:mincha|shkia|shkiya|shkiah|plag)|before plag|following mincha|follows mincha|at the zman|on time|b.?zman|at shkia|at sunset)',
  '(?<time>(?<![\\d:])\\d{1,2}:\\d\\d(?!\\d)\\s*(?:[ap]\\.?m\\.?)?)',
].join('|'), 'gi');

function clock(p, raw) {
  const m = String(raw).match(/(\d{1,2}):(\d\d)\s*([ap])?/i); if (!m) return '';
  let h = Number(m[1]); const mi = Number(m[2]); if (h > 23 || mi > 59) return '';
  if (h > 12) return `${String(h).padStart(2, '0')}:${m[2]}`;
  if (p === 's') { if (h === 12 || h < 4) return ''; } else if (/a/i.test(m[3] || '') && h !== 12) { if (p === 'm') return ''; } else if (h < 12) h += 12; else if (p === 'a') h = 24;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
const relOf = (s) => { const n = [...s.matchAll(/\d{1,3}/g)].map((x) => Number(x[0])).pop(); return { z: /plag/i.test(s) ? 'plag' : /ne?i?tz|sunrise/i.test(s) ? 'neitz' : /nightfall|tzeis/i.test(s) ? 'tzeis' : 'shkia', min: /before/i.test(s) ? -n : n }; };

function parse(text, only = '') {
  const out = []; let p = only;
  // A note in brackets is left out, but "(Sunday 4:30)" is a time.
  const src = String(text || '').slice(0, 1500).replace(/\(([^)]*)\)/g, (m, x) => (/^\s*(sun|mon|tue|wed|thu|fri)/i.test(x) && /\d:\d\d/.test(x) ? `, ${x} ` : ' ')).replace(/\bb['’]?zman\b/gi, 'at the zman').replace(/(?<![\d:])(\d{1,2})\s*([ap])\.?m\b/gi, '$1:00 $2m');
  for (const part0 of src.split(/[;\n]/)) {
    let part = part0.trim();
    const pm = part.match(/^\/?\s*(shacharis|shachris|shacharit|shachrit|minchah?|maariv|mariv|arvi[ts])\b[:\s]*/i);
    if (pm) { p = WORD[pm[1].toLowerCase()]; part = part.slice(pm[0].length).replace(/^\/\s*maariv\b/i, ''); }
    if (!p || !part) continue;
    part = part.replace(/\b(weekday|sunday) (shacharis|mincha|maariv)\b/gi, '$1');
    let days = null, season = '', skip = false;
    const add = (x) => { if (!skip) out.push({ p, ...x, days: days ? [...days] : null, season }); };
    for (const m of part.matchAll(TOKEN)) {
      const g = m.groups;
      if (g.skip) { skip = true; continue; }
      if (g.season) { season = /winter|fall/i.test(g.season) ? 'winter' : 'summer'; continue; }
      if (g.range) { const a = DAY[g.range.slice(0, 3).toLowerCase()], b = DAY[g.to.toLowerCase()]; days = WEEK.filter((d) => (a <= b ? d >= a && d <= b : d >= a || d <= b)); skip = false; continue; }
      if (g.list) { days = [...new Set([...g.list.toLowerCase().matchAll(/\b(sun|mon|tue|wed|thu|fri)/g)].map((x) => DAY[x[1]]))].sort(); skip = false; continue; }
      if (g.wk) { days = /daily/i.test(g.wk) ? WEEK : [1, 2, 3, 4, 5]; skip = false; continue; }
      if (g.every) {
        const w = g.every.match(/(\d{1,2}):(\d\d) (?:to|until|-) (\d{1,2}):(\d\d)/), st = /15/.test(g.every) ? 15 : /20/.test(g.every) ? 20 : /every hour/i.test(g.every) ? 60 : 30;
        for (let t = +w[1] * 60 + +w[2], e = +w[3] * 60 + +w[4]; t <= e && out.length < 90; t += st) { const c = clock(p, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`); if (c) add({ t: c }); }
        continue;
      }
      if (g.rel) { add({ rel: relOf(g.rel) }); continue; }
      if (g.netz) { if (p === 's') add({ rel: { z: 'neitz', min: 0 } }); continue; }
      if (g.word) { const w = g.word.toLowerCase(); add({ w: /mincha/.test(w) ? 'after Mincha' : /after sh/.test(w) ? 'after shkia' : /after plag/.test(w) ? 'after plag' : /before plag/.test(w) ? 'before plag' : /at sh|at sunset/.test(w) ? 'at shkia' : 'at the zman' }); continue; }
      if (g.time) { const c = clock(p, g.time); if (c) add({ t: c }); }
    }
  }
  // A time with no day named is for every weekday, but not for a day that has
  // its own time ("7:30, Sunday 8:15").
  for (const x of out) if (!x.days) {
    const own = new Set(out.filter((y) => y.p === x.p && y.days && y.days.length <= 2 && !!y.t === !!x.t).flatMap((y) => y.days));
    x.days = WEEK.filter((d) => !own.has(d)); x.any = true;
  }
  const seen = new Set();
  return out.filter((x) => { const k = JSON.stringify([x.p, x.t, x.rel, x.w, x.days, x.season]); return x.days.length && !seen.has(k) && seen.add(k); }).slice(0, 90);
}

const relSay = (r) => (r.min === 0 ? 'neitz' : `${Math.abs(r.min)} min ${r.min < 0 ? 'before' : 'after'} ${r.z}`);
const say12 = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h % 24 < 12 ? 'AM' : 'PM'}`; };
const how = (x) => (x.t ? say12(x.t) : x.rel ? relSay(x.rel) : x.w);
// The clock of one day and place, kept so a board of many minyanim is quick.
const CLK = new Map();
const at = (info, t) => {
  const k = `${info.tz}|${info.day.y}-${info.day.m}-${info.day.d}|${t}`; let v = CLK.get(k);
  if (v === undefined) { if (CLK.size > 20000) CLK.clear(); v = Z.atClock(info.day, t, info.tz); CLK.set(k, v); }
  return v;
};
const SUM = new Map();
const isSummer = (info) => { const k = `${info.tz}|${info.day.y}-${info.day.m}-${info.day.d}`; if (!SUM.has(k)) { if (SUM.size > 5000) SUM.clear(); SUM.set(k, summer(info)); } return SUM.get(k); };
const summer = (info) => { const f = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: info.tz, timeZoneName: 'short' }); return /D[TS]?T?$|DT$/.test(f(Z.atClock(info.day, '12:00', info.tz))) || /GMT\+3$/.test(f(Z.atClock(info.day, '12:00', info.tz))); };
const msOf = (x, info) => {
  if (x.t) { const [h, m] = x.t.split(':').map(Number); return h >= 24 ? at(info, `00:${String(m).padStart(2, '0')}`) + 86400000 : at(info, x.t); }
  return x.rel && Number.isFinite(info.t[x.rel.z]) ? Math.round((info.t[x.rel.z] + x.rel.min * 60000) / 60000) * 60000 : NaN;
};
// The times that count on the day of `info` (src/zmanim.js dayInfo), soonest
// first; the ones that are only words come last. None on Shabbos or Yom Tov.
function onDay(times, info) {
  if (info.shabbos || info.yomTov) return [];
  const su = isSummer(info) ? 'summer' : 'winter';
  return times.filter((x) => x.days.includes(info.day.w) && (!x.season || x.season === su)).map((x) => ({ ...x, ms: msOf(x, info) }))
    .sort((a, b) => 'sma'.indexOf(a.p) - 'sma'.indexOf(b.p) || (Number.isFinite(a.ms) ? a.ms : 9e15) - (Number.isFinite(b.ms) ? b.ms : 9e15));
}

// Where a list's times came from. A list we may not name is not named.
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function listed(updated) {
  const u = String(updated || ''), m = u.match(/(\d{4})-(\d{2})(?:-(\d{2}))?/), v = u.match(/\(([^)]*)\)/);
  let from = v ? v[1].replace(/,?\s*older list:?\s*check/i, '').replace(/,\s*(?:Mincha )?weekdays?$/i, '').trim() : '';
  if (/godaven|gokosher|web search|verified|irs|ruling|osm/i.test(from)) from = '';
  const iso = m && +m[2] <= 12 ? `${m[1]}-${m[2]}-${m[3] || '01'}` : '';
  return { from, date: iso ? `${MON[+m[2] - 1]}${m[3] ? ' ' + +m[3] + ',' : ''} ${m[1]}` : (from.match(/[A-Z][a-z]+ \d{1,2}, \d{4}/) || [''])[0], iso, old: /check/i.test(u) };
}
const bare = (t) => String(t || '').replace(/\s*\([^)]*godaven[^)]*\)/gi, '');
const cache = new Map();
const timesOf = (x) => { const k = x.times || ''; if (!k || /godaven/i.test(x.updated || '')) return []; if (!cache.has(k)) cache.set(k, parse(bare(k))); return cache.get(k); };
const norm = L.norm;
const idOf = (x) => `${norm(x.name)}|${norm(x.address).split(' ').slice(0, 2).join(' ')}|${norm(x.city)}`.slice(0, 110);
// What does not change about a listed shul is worked out once.
const FIX = new Map();
const fixed = (x) => { const k = `${x.name}|${x.address}|${x.city}|${x.updated}|${x.times}`; let v = FIX.get(k); if (!v) { v = { id: idOf(x), bad: decency.badName(x.name), ...listed(x.updated) }; FIX.set(k, v); } return v; };
const badShul = (x) => fixed(x).bad;
const listing = (x) => { const { bad, ...f } = fixed(x); return full(x, f); };
const full = (x, f) => ({ id: f.id, name: x.name, address: x.address || '', city: x.city || '', zip: x.zip || '', area: x.community || '', lat: x.lat, lng: x.lng, km: x.km, mail: x.src === 'irs', times: timesOf(x), from: f.from, date: f.date, iso: f.iso, old: f.old });

// Every listed shul near a place, the ones with times first.
function near(lat, lng, km = 13, max = 400) {
  return L.shulsNear(lat, lng, km, 5000).filter((x) => !badShul(x)).map(listing).sort((a, b) => (b.times.length ? 1 : 0) - (a.times.length ? 1 : 0) || a.km - b.km).slice(0, max);
}
const named = (q, town = '', max = 40) => L.shulsNamed(q, { max, town }).filter((x) => !badShul(x)).map(listing);
let IDS = null;
function byId(id) {
  if (!IDS) { IDS = new Map(); for (const r of L.shulsAll()) { const k = idOf(r); if (!IDS.has(k) || (r.times && !IDS.get(k).times)) IDS.set(k, r); } }
  const r = IDS.get(String(id || '')); return r && !badShul(r) ? listing(r) : null;
}
const COMING = 10 * 60000;
// Only the shuls with times near a place: what a board needs, and quick.
let TIMED = null;
function timed(lat, lng, km) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  if (!TIMED) TIMED = L.shulsAll().filter((x) => x.lat != null && !badShul(x)).map(listing).filter((x) => x.times.length && !x.old);
  return TIMED.map((x) => ({ ...x, km: Math.round(L.hav(lat, lng, x.lat, x.lng) * 10) / 10 })).filter((x) => x.km <= km);
}
// next(lat, lng, { now, p, km, extra, hours }): extra are the owner's own shuls
// as { ...listing, times }. A shul the owner typed replaces the list's copy.
function next(lat, lng, { now = Date.now(), p = '', km = 13, extra = [], hours = 14, day } = {}) {
  const info = Z.dayInfo(lat, lng, day || now), mine = new Set(extra.map((x) => x.id));
  const all = [...extra.map((x) => ({ ...x, mine: true })), ...timed(lat, lng, km).filter((x) => !mine.has(x.id))];
  const out = [], words = [];
  for (const x of all) for (const t of onDay(x.times, info)) {
    if (p && t.p !== p) continue;
    if (!Number.isFinite(t.ms)) { words.push({ ...t, shul: x }); continue; }
    if (!day && (t.ms < now - COMING || t.ms > now + hours * 3600000)) continue;
    out.push({ ...t, shul: x });
  }
  return { info, list: out.sort((a, b) => a.ms - b.ms || (b.shul.mine ? 1 : 0) - (a.shul.mine ? 1 : 0) || (a.shul.km || 0) - (b.shul.km || 0)), words };
}
// A week as rows for a printed page: [[days in words, prayer, times in words]].
function week(times) {
  const by = new Map();
  for (const x of times) { const k = x.p + '|' + x.days.join('') + '|' + x.season; if (!by.has(k)) by.set(k, { p: x.p, days: x.days, season: x.season, l: [] }); by.get(k).l.push(x); }
  return [...by.values()].sort((a, b) => 'sma'.indexOf(a.p) - 'sma'.indexOf(b.p) || a.days[0] - b.days[0]).map((x) => ({ p: x.p, days: daySay(x.days) + (x.season ? `, ${x.season}` : ''), times: x.l.map(how).join(', ') }));
}
function daySay(d) {
  const k = d.join('');
  if (k === '012345') return 'Sunday to Friday'; if (k === '12345') return 'Monday to Friday'; if (k === '1234') return 'Monday to Thursday'; if (k === '01234') return 'Sunday to Thursday';
  return d.map((x) => DN[x]).join(', ').replace(/, ([^,]*)$/, ' and $1');
}
// Times found on a shul's website (src/minyanweb.js scanPages) as the text
// that parse reads, so they are kept the same way as typed ones.
function fromWeb(times) {
  const D = { sun: 'Sunday', fri: 'Friday', wk: 'Monday to Friday' }, by = { s: [], m: [], a: [] };
  for (const x of times || []) if (by[x.p] && x.days !== 'shab') {
    const t = x.t ? `${+x.t.slice(0, 2) % 12 || 12}${x.t.slice(2)}` : x.rel ? `${Math.abs(x.rel.min)} min ${x.rel.min < 0 ? 'before' : 'after'} ${x.rel.z}` : '';
    if (t) by[x.p].push([D[x.days] || '', t]);
  }
  const txt = (l) => { const g = {}; for (const [d, t] of l) (g[d] = g[d] || []).push(t); return Object.entries(g).map(([d, ts]) => `${d ? d + ' ' : ''}${ts.join(', ')}`).join('; '); };
  return { s: txt(by.s), m: txt(by.m), a: txt(by.a) };
}
module.exports = { P, DN, parse, onDay, next, near, named, byId, idOf, week, how, say12, listed, daySay, fromWeb, isSummer };
