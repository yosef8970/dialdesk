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
const { lookupZip, sayDigits } = require('./zips');
const decency = require('./decency');

const LAST = 'mn-last';
// MyZmanim's free zmanim line, from myzmanim.com/infoline (Dec 2026).
const ZMANIM_LINE = { name: 'the MyZmanim zmanim line', number: '5167962646' };
const PRAYER = { s: 'Shacharis', m: 'Mincha', a: 'Maariv' };
const SHUL = /synag|shul|chabad|congregation|cong\.|beth |beit |beis |bais |young israel|agud|kehill|kehal|minyan|yeshiva|kollel|torah|jewish|lubavitch|sephard|ohr |ohel |bnei |b'nai|bnai|ahavas|anshei|tiferes|tifereth|medrash|midrash|chapel|chaplain|orthodox|khal|mesivta/i;
const NOT_SHUL = /school(?! of)|cemetery|funeral|memorial park|museum|store|market|restaurant|bakery|catering|pizza|gym|preschool|day care|daycare|camp\b|bookstore|judaica|reform|reconstructionist|humanistic|messianic|unitarian/i;

function hav(a1, o1, a2, o2) {
  const r = (x) => (x * Math.PI) / 180;
  const d = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(d));
}
const sayMiles = (m) => (!Number.isFinite(m) ? '' : m < 0.15 ? 'very close' : `${m < 10 ? m.toFixed(1) : Math.round(m)} miles away`);
const slowNum = (d) => { const x = String(d).replace(/\D/g, ''); return x.length === 10 ? `${sayDigits(x.slice(0, 3))}, ${sayDigits(x.slice(3, 6))}, ${sayDigits(x.slice(6))}` : sayDigits(x); };
const usNum = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) && !decency.badNumber(d) ? d : ''; };
const keyOf = (n) => String(n || '').toLowerCase().replace(/\b(congregation|cong|synagogue|the|of|inc|shul)\b/g, '').replace(/[^a-z0-9]/g, '');
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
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

// Every place found, merged: one entry per shul, by phone number, name or website.
function merge(groups) {
  const out = [];
  const find = (x) => out.find((o) => (x.phone && o.phone === x.phone) || (keyOf(x.name).length > 3 && keyOf(o.name) === keyOf(x.name)) || (x.website && o.website && hostOf(o.website) === hostOf(x.website)));
  for (const p of groups.flat()) {
    if (!p || !p.name || decency.badName(p.name)) continue;
    const x = { name: p.name, phone: usNum(p.phone), address: p.address || '', website: p.website || '', lat: p.lat, lng: p.lng, kind: p.kind || '', note: p.note || '', src: [p.src], times: [] };
    const o = find(x);
    if (!o) { out.push(x); continue; }
    for (const k of ['phone', 'address', 'website', 'note']) if (!o[k] && x[k]) o[k] = x[k];
    if (!Number.isFinite(o.lat) && Number.isFinite(x.lat)) { o.lat = x.lat; o.lng = x.lng; }
    if (!o.src.includes(p.src)) o.src.push(p.src);
  }
  return out;
}

function createMinyanPhone(deps = {}) {
  const now = deps.now || (() => Date.now());
  const store = deps.store || null;
  const maps = deps.directions || null;
  const SAYP = { input: 'speech', timeout: 7, speechTimeout: 'auto' };
  const ZIP = { numDigits: 5, timeout: 4, finishOnKey: '#' };
  const RES = (s) => 'mnr:' + s.c;
  const AREA = (s) => `mnarea:${Number(s.mla).toFixed(3)},${Number(s.mlo).toFixed(3)}${s.mk ? 'k' : ''}`;
  const cap = (p, ms, dflt) => Promise.race([Promise.resolve(p).catch(() => dflt), new Promise((r) => setTimeout(() => r(dflt), ms))]);

  function home(ctx) {
    const c = ctx.cfg || {};
    if (Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng)) return { lat: c.homeLat, lng: c.homeLng, label: c.homeName || 'home' };
    return null;
  }

  // ---------- where ----------
  async function start(s, ctx, pre = '') {
    const last = store ? await store.get(LAST).catch(() => null) : null;
    const h = home(ctx);
    const st = { ...s, s: 'mn', mla: undefined, mlo: undefined, mln: undefined, mp: undefined, mi: undefined, mk: undefined };
    return ctx.menu(st, `${pre}Find a minyan.${h ? ' Near home, press 1.' : ''} Somewhere else, press 2, and say a city, airport, hospital or address. Or type a 5 digit ZIP code, then pound.${last && last.label ? ` Near ${last.label} again, 3.` : ''} Star goes back.`, ZIP);
  }
  async function where(s, k, ctx) {
    if (k === '*') return ctx.back(s);
    if (k === '1' && home(ctx)) return place(s, ctx, home(ctx));
    if (k === '2') return ctx.menu({ ...s, s: 'mnsay' }, 'Say the place, like Boro Park, Kennedy Airport, Mount Sinai Hospital, or Antwerp.', SAYP);
    if (k === '3' && store) { const l = await store.get(LAST).catch(() => null); if (l && Number.isFinite(l.lat)) return place(s, ctx, l); }
    if (/^\d{5}$/.test(k)) {
      const z = lookupZip(k);
      if (!z) return start(s, ctx, 'I could not find that ZIP code. ');
      return place(s, ctx, { lat: z.lat, lng: z.lon, label: `${z.city}, ${z.state}` });
    }
    return start(s, ctx, 'That key is not an option. ');
  }
  async function heard(s, speech, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (!speech) return ctx.menu({ ...s, s: 'mnsay' }, 'I did not hear a place. Say it again, or press star.', SAYP);
    if (!maps || !maps.findPlace) return start(s, ctx, 'Finding a place by name needs Google Maps, on your website, on the Connect page. You can type a ZIP code instead. ');
    const p = await maps.findPlace(speech, home(ctx) || {}).catch(() => null);
    if (!p) return ctx.menu({ ...s, s: 'mnsay' }, 'I could not find that place. Say it another way, with the city, or press star.', SAYP);
    ctx.log('minyan', { step: 'place' });
    return place({ ...s, mk: /airport|hospital|medical|university|college|hotel|convention|station/i.test(`${p.kind} ${p.name}`) ? 1 : undefined }, ctx, p, `${p.label}. If that is wrong, press star. `);
  }
  async function place(s, ctx, p, pre = '') {
    if (store) store.set(LAST, { lat: p.lat, lng: p.lng, label: p.label }, 365 * 24 * 3600).catch(() => {});
    return prayerMenu({ ...s, mla: p.lat, mlo: p.lng, mln: p.label }, ctx, pre);
  }

  // ---------- which prayer ----------
  function prayerMenu(s, ctx, pre = '') {
    let note = '';
    try { note = Z.sayDayNote(Z.dayInfo(s.mla, s.mlo, now())); } catch { note = ''; }
    return ctx.menu({ ...s, s: 'mnp', mi: undefined, mp: undefined }, `${pre}${note ? note + ' ' : ''}The next minyan, press 1. Shacharis, 2. Mincha, 3. Maariv, 4. Today's zmanim there, 5. Every shul and minyan nearby, 6. Star goes back.`);
  }
  async function prayerKey(s, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (k === '5') return zmanim(s, ctx);
    const mp = { 1: 'n', 2: 's', 3: 'm', 4: 'a', 6: 'x' }[k];
    if (!mp) return prayerMenu(s, ctx, 'That key is not an option. ');
    const cached = store ? await store.get(AREA(s)).catch(() => null) : null;
    if (cached && cached.done) return ctx.goOn({ ...s, s: 'mnlist', mp, mi: 0, go: 1 }, 'One moment.');
    return ctx.goOn({ ...s, s: 'mnload', mp, mi: 0, go: 1 }, 'One moment. I am searching Google Maps and the web for every shul and minyan there.');
  }
  function zmanim(s, ctx, pre = '') {
    let info;
    try { info = Z.dayInfo(s.mla, s.mlo, now()); } catch { return ctx.menu({ ...s, s: 'mnz' }, `${pre}Sorry, I could not work out the zmanim right now. To call ${ZMANIM_LINE.name}, 7. Star goes back.`); }
    const tz = info.tz !== 'America/New_York' ? ' Times are local time there.' : '';
    ctx.log('minyan', { step: 'zmanim' });
    return ctx.menu({ ...s, s: 'mnz' }, `${pre}Zmanim for ${s.mln}, ${info.hebrew}.${tz} ${Z.sayZmanim(info)} To hear it again, 5. To call ${ZMANIM_LINE.name}, 7. Star goes back.`, { timeout: 8 });
  }
  function zmanimKey(s, k, ctx) {
    if (k === '5') return zmanim(s, ctx);
    if (k === '7' && ctx.connect) return ctx.connect({ ...s, s: 'mnp' }, ZMANIM_LINE.number, ZMANIM_LINE.name) || prayerMenu(s, ctx);
    return prayerMenu(s, ctx);
  }

  // ---------- searching (two requests: find, then read websites) ----------
  async function load(s, ctx) {
    const qs = ['synagogue', 'orthodox shul', 'Chabad', 'beis medrash kollel', ...(s.mk ? ['chapel', 'Jewish chaplain'] : [])];
    const [fromMaps, web] = await Promise.all([
      maps && maps.nearby ? cap(maps.nearby(qs, s.mla, s.mlo, { radius: 15000, max: 18 }), 6500, []) : [],
      deps.searchArea ? cap(deps.searchArea(s.mln, { timeoutMs: 6000 }).catch((e) => ({ err: e })), 6800, { places: [], pages: [] }) : { places: [], pages: [] },
    ]);
    const shulsOnly = (d) => SHUL.test(`${d.name} ${d.kind}`) && !NOT_SHUL.test(`${d.name} ${d.kind}`);
    const m1 = (fromMaps || []).filter(shulsOnly).map((d) => ({ name: d.name, phone: d.phone, address: d.short || d.address, website: d.website, lat: d.lat, lng: d.lng, kind: d.kind, src: 'Google Maps' }));
    const w = web && !web.err ? web : { places: [], pages: [] };
    const m2 = (w.places || []).filter((p) => !NOT_SHUL.test(`${p.name} ${p.kind}`));
    const places = merge([m1, m2]).map((p) => ({ ...p, miles: Number.isFinite(p.lat) ? Math.round(hav(s.mla, s.mlo, p.lat, p.lng) * 10) / 10 : null }))
      .filter((p) => p.miles === null || p.miles <= 25);
    // Times in the search results themselves, for a place whose name they carry.
    for (const t of w.times || []) {
      const p = places.find((x) => keyOf(x.name).length > 3 && keyOf(t.title).includes(keyOf(x.name)));
      if (p) p.times.push({ p: t.p, t: t.t, rel: t.rel, days: t.days, src: t.src });
    }
    const why = web && web.err ? `${web.err.status || ''} ${web.err.why || ''}` : '';
    const area = { places: places.slice(0, 30), pages: w.pages || [], webErr: why ? (/429|run out|limit|quota|plan/i.test(why) ? 'quota' : 'down') : '', done: false };
    if (store) await store.set(AREA(s), area, 3 * 24 * 3600).catch(() => {});
    ctx.log('minyan', { step: 'found', maps: m1.length, web: m2.length, places: area.places.length });
    if (!area.places.length && !area.pages.length) return none(s, ctx, area.webErr === 'quota' ? 'The web search is out of searches for this month. ' : '');
    const sites = area.places.filter((p) => p.website).length + area.pages.length;
    const n = area.places.length;
    return ctx.goOn({ ...s, s: 'mnscan', go: 1 }, `I found ${n} shul${n === 1 ? '' : 's'} and minyanim. ${sites ? 'Now I am reading their websites for minyan times.' : ''}`);
  }
  async function scan(s, ctx) {
    const area = store ? await store.get(AREA(s)).catch(() => null) : null;
    if (!area) return prayerMenu(s, ctx, 'Sorry, that search expired. ');
    const urls = [...area.places.filter((p) => p.website).sort((a, b) => (a.miles ?? 99) - (b.miles ?? 99)).map((p) => p.website), ...area.pages];
    const read = deps.scanPages && urls.length ? await cap(deps.scanPages(urls.slice(0, 10), { ms: 5500 }), 6500, {}) : {};
    let n = 0;
    for (const [u, r] of Object.entries(read || {})) {
      const host = hostOf(u);
      const p = area.places.find((x) => x.website && hostOf(x.website) === host);
      if (p) {
        p.times = [...p.times, ...r.times];
        if (!p.phone && r.phones.length === 1 && usNum(r.phones[0])) { p.phone = usNum(r.phones[0]); p.phoneFrom = host; }
        if (r.times.length) n++;
      } else if (r.times.length) {
        // A minyan page from the search (a directory or a minyan's own page).
        area.places.push({ name: host.replace(/\.(org|com|net|info)$/, '').replace(/[.-]/g, ' '), phone: r.phones.length === 1 ? usNum(r.phones[0]) : '', phoneFrom: host, website: u, address: '', miles: null, kind: 'web page', src: ['the web'], times: r.times });
        n++;
      }
    }
    area.done = true;
    if (store) await store.set(AREA(s), area, 3 * 24 * 3600).catch(() => {});
    ctx.log('minyan', { step: 'scan', pages: Object.keys(read || {}).length, withTimes: n });
    return list(s, ctx, area);
  }

  // ---------- results ----------
  function build(s, area) {
    const t = now();
    const info = Z.dayInfo(s.mla, s.mlo, t);
    const want = s.mp === 'n' || s.mp === 'x' ? ['s', 'm', 'a'] : [s.mp];
    const items = area.places.map((p) => {
      const mine = p.times.filter((x) => want.includes(x.p));
      const today = mine.filter((x) => dayOk(x.days, info)).map((x) => ({ ...x, when: whenOf(x, info) })).filter((x) => Number.isFinite(x.when)).sort((a, b) => a.when - b.when);
      const next = today.find((x) => x.when >= t - 5 * 60000) || null;
      return { ...p, next, later: next ? today.filter((x) => x.when > next.when && x.p === next.p).map((x) => x.when).slice(0, 3) : [], has: mine.length };
    });
    const dist = (a, b) => (a.miles ?? 99) - (b.miles ?? 99);
    if (s.mp === 'x') items.sort(dist);
    else {
      const rank = (x) => (x.next ? 0 : x.has ? 1 : x.phone ? 2 : 3);
      items.sort((a, b) => rank(a) - rank(b) || (a.next && b.next ? a.next.when - b.next.when : 0) || dist(a, b));
    }
    return { items: items.slice(0, 25), tz: info.tz, webErr: area.webErr };
  }
  async function list(s, ctx, area) {
    const r = build(s, area);
    if (store) await store.set(RES(s), r, 1800).catch(() => {});
    if (!r.items.length) return none(s, ctx);
    const what = s.mp === 'n' ? 'minyan' : PRAYER[s.mp];
    const withTime = r.items.filter((x) => x.next).length;
    const head = s.mp === 'x' ? `${r.items.length} shuls and minyanim near ${s.mln}, nearest first. `
      : withTime ? `${withTime} place${withTime === 1 ? '' : 's'} list a ${what} still coming up today, soonest first. The times are from their websites, so call to confirm. `
        : `I did not find a ${what} time still coming up today on the web. Here are the shuls nearby, so you can call and ask. `;
    const quota = r.webErr === 'quota' ? 'The web search is out of searches for this month, so this is from Google Maps only. ' : '';
    return one({ ...s, s: 'mnr', mi: 0 }, ctx, r, quota + head);
  }

  function sayItem(it, i, total, s, tz, nowMs) {
    const blob = `${it.name} ${it.kind}`;
    const kind = /chabad|lubavitch/i.test(blob) ? 'a Chabad house' : /group/i.test(it.kind) ? 'a minyan group' : /chapel|chaplain/i.test(blob) && !/synag|shul/i.test(blob) ? 'a chapel' : /web page/.test(it.kind) ? 'a minyan web page' : '';
    const dist = sayMiles(it.miles);
    let line = `${i + 1} of ${total}. ${it.name}${kind ? ', ' + kind : ''}${dist ? ', ' + dist : ''}${it.address ? ', ' + it.address : ''}.`;
    if (it.note) line += ` ${it.note}.`;
    if (it.next) {
      const mins = Math.round((it.next.when - nowMs) / 60000);
      const soon = mins <= 0 ? ', starting now' : mins < 120 ? `, in ${mins} minutes` : '';
      const rel = it.next.rel ? ` That is ${Math.abs(it.next.rel.min)} minutes ${it.next.rel.min < 0 ? 'before' : 'after'} ${it.next.rel.z === 'neitz' ? 'sunrise' : 'shkia'}.` : '';
      const days = it.next.days ? (DAY_SAY[it.next.days] ? ` Listed ${DAY_SAY[it.next.days]}.` : '') : ' It does not say which days.';
      const others = it.later.map((w) => Z.sayClock(w, tz));
      line += ` ${it.next.src || 'Their website'} lists ${PRAYER[it.next.p]} at ${Z.sayClock(it.next.when, tz)}${soon}.${rel}${days}${others.length ? ' Also at ' + others.join(', ') + '.' : ''}`;
    } else if (s.mp !== 'x' && it.has) line += ` The ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp]} times on its website are over for today, or for other days. For all its times, press 4.`;
    else if (it.times.length) line += ' Its website lists minyan times: press 4 to hear them.';
    else line += ' I did not find its minyan times on the web.';
    line += it.phone ? ` To call${it.phoneFrom ? ' the number on ' + it.phoneFrom : ''}, press 3.` : ' I did not find a phone number for it.';
    return line;
  }
  const KEYS_SHORT = 'Next, 5. For all choices, press 0. Star goes back.';
  function one(s, ctx, r, pre = '') {
    const it = r.items[s.mi];
    if (!it) return prayerMenu(s, ctx, 'That was the last one. ');
    return ctx.menu({ ...s, s: 'mnr' }, `${pre}${sayItem(it, s.mi, r.items.length, s, r.tz, now())} ${KEYS_SHORT}`, { timeout: 8 });
  }
  const ALL_KEYS = 'Help. How long it takes to drive there from home, press 1. The address and phone number slowly, 2. To call, 3. All the minyan times found for it, 4. The next one, 5. When that prayer can be said today, 6. To email the details, 7. Star goes back. ';
  async function getRes(s) { return (store && (await store.get(RES(s)).catch(() => null))) || null; }
  function allTimes(it) {
    if (!it.times.length) return 'I did not find minyan times for it on the web.';
    const by = {};
    for (const t of it.times) {
      const k = `${PRAYER[t.p]}${t.days && DAY_SAY[t.days] ? ' ' + DAY_SAY[t.days] : ''}`;
      const say = t.t ? Z.sayClock(Z.atClock({ y: 2026, m: 1, d: 1 }, t.t, 'UTC'), 'UTC') : `${Math.abs(t.rel.min)} minutes ${t.rel.min < 0 ? 'before' : 'after'} ${t.rel.z === 'neitz' ? 'sunrise' : 'shkia'}`;
      (by[k] = by[k] || []).push(say);
    }
    const src = [...new Set(it.times.map((t) => t.src).filter(Boolean))].join(' and ');
    return `${src ? 'From ' + src + '. ' : ''}${Object.entries(by).map(([k, v]) => `${k}: ${v.join(', ')}`).join('. ')}. Websites can be out of date, so call to confirm.`;
  }

  async function resultKey(s, k, ctx) {
    const r = await getRes(s);
    if (!r || !r.items || !r.items[s.mi]) return prayerMenu(s, ctx, 'That list expired. ');
    const it = r.items[s.mi];
    if (k === '*') return prayerMenu(s, ctx);
    if (k === '5') return s.mi + 1 < r.items.length ? one({ ...s, mi: s.mi + 1 }, ctx, r) : prayerMenu(s, ctx, 'That was the last one. ');
    if (k === '4') return ctx.menu(s, `${it.name}. ${allTimes(it)} ${KEYS_SHORT}`, { timeout: 8 });
    if (k === '2') {
      const addr = it.address || 'I do not have its address';
      const ph = it.phone ? `The phone number is ${slowNum(it.phone)}.` : 'I did not find a phone number for it.';
      return ctx.menu(s, `${it.name}. ${addr}. ${ph} To hear it again, 2. ${KEYS_SHORT}`, { timeout: 10 });
    }
    if (k === '3') {
      if (!it.phone) return ctx.menu(s, `I did not find a phone number for it. ${KEYS_SHORT}`);
      if (!ctx.connect) return ctx.menu(s, `Connecting calls is turned off on your website, in Settings. The number is ${slowNum(it.phone)}. ${KEYS_SHORT}`);
      ctx.log('minyan', { step: 'call' });
      return ctx.connect({ ...s }, it.phone, it.name, 'Ask them when the next minyan is. ') || ctx.menu(s, `I cannot call that number from here. ${KEYS_SHORT}`);
    }
    if (k === '1') {
      const h = home(ctx);
      if (!h || !maps || !maps.drive) return ctx.menu(s, `I need your home address for that. For full directions, use Getting around, then directions. ${KEYS_SHORT}`);
      if (!it.address) return ctx.menu(s, `I do not have its address. ${KEYS_SHORT}`);
      const d = await maps.drive({ lat: h.lat, lng: h.lng }, it.address).catch(() => null);
      return ctx.menu(s, `${d ? `From home it is about ${d.time} by car, ${d.distance}.` : 'I could not work out the drive.'} For step by step directions, use Getting around, then directions. ${KEYS_SHORT}`);
    }
    if (k === '6') {
      const p = s.mp === 's' || s.mp === 'm' || s.mp === 'a' ? s.mp : (it.next && it.next.p) || 'm';
      const info = Z.dayInfo(s.mla, s.mlo, now());
      const [a, b] = Z.window(info, p);
      return ctx.menu(s, `${p === 'a' ? `Maariv is from nightfall, at ${Z.sayClock(a, info.tz)}.` : `${PRAYER[p]} is from ${Z.sayClock(a, info.tz)} until ${Z.sayClock(b, info.tz)}.`} ${KEYS_SHORT}`);
    }
    if (k === '7') {
      const to = (ctx.emailTo && ctx.emailTo()) || [];
      if (!to.length || !ctx.sendEmail) return ctx.menu(s, `No one with an email address is in your address book yet. ${KEYS_SHORT}`);
      const lines = [it.name, it.address, it.phone ? `Phone: ${it.phone}` : '', it.website ? `Website: ${it.website}` : '', it.note, allTimes(it), `Near: ${s.mln}`].filter(Boolean);
      try { await ctx.sendEmail(to[0].email, `Minyan: ${it.name}`, lines.join('\n')); return ctx.menu(s, `Sent to ${to[0].name}. ${KEYS_SHORT}`); } catch { return ctx.menu(s, `Sorry, the email did not go through. ${KEYS_SHORT}`); }
    }
    return one(s, ctx, r, k === '0' ? ALL_KEYS : 'That key is not an option. ');
  }

  // Nothing found: the zman, who to ask, and what to do.
  function none(s, ctx, pre = '') {
    let span = ''; let local = '';
    try {
      const info = Z.dayInfo(s.mla, s.mlo, now());
      const p = s.mp === 's' || s.mp === 'm' || s.mp === 'a' ? s.mp : null;
      if (p) span = p === 'a' ? `Maariv there is from nightfall at ${Z.sayClock(info.t.tzeis, info.tz)}. ` : `${PRAYER[p]} there is from ${Z.sayClock(Z.window(info, p)[0], info.tz)} until ${Z.sayClock(Z.window(info, p)[1], info.tz)}. `;
      local = span && info.tz !== Z.tzOf(40.7, -74) ? 'That is local time there. ' : '';
    } catch { span = ''; }
    return ctx.menu({ ...s, s: 'mnnone' }, `${pre}I did not find a shul or a minyan near ${s.mln}, on Google Maps or on the web. ${span}${local}For tips on finding one, press 1. To hear all the zmanim, 5. Star goes back.`);
  }
  const TIPS = 'Tips. Call the nearest Chabad house: they almost always know of a minyan, even an informal one. In a hospital, ask for the Jewish chaplain or Bikur Cholim. At an airport, ask for the chapel or the interfaith prayer room. In a hotel, ask the front desk if there is a Jewish group staying. A kosher restaurant or grocery nearby usually knows too. To find a phone number by name, go to Ask, call or chat, then 2. ';
  function noneKey(s, k, ctx) {
    if (k === '1') return none(s, ctx, TIPS);
    if (k === '5') return zmanim(s, ctx);
    return prayerMenu(s, ctx);
  }

  // ---------- routing ----------
  async function key(s, k, speech, ctx) {
    switch (s.s) {
      case 'mn': return where(s, k, ctx);
      case 'mnsay': return heard(s, speech, k, ctx);
      case 'mnp': return prayerKey(s, k, ctx);
      case 'mnz': return zmanimKey(s, k, ctx);
      case 'mnr': return resultKey(s, k, ctx);
      case 'mnnone': return noneKey(s, k, ctx);
      default: return start(s, ctx);
    }
  }
  async function render(s, opt, ctx) {
    const help = opt && opt.help ? 'Help. I search Google Maps and the web for every shul, Chabad house and minyan group there, then read their websites for minyan times. Nothing is made up: call to confirm. ' : '';
    switch (s.s) {
      case 'mnload': return load(s, ctx);
      case 'mnscan': return scan(s, ctx);
      case 'mnlist': { const a = store ? await store.get(AREA(s)).catch(() => null) : null; return a ? list(s, ctx, a) : load(s, ctx); }
      case 'mnp': return prayerMenu(s, ctx, help);
      case 'mnz': return zmanim(s, ctx, help);
      case 'mnr': { const r = await getRes(s); return r && r.items[s.mi] ? one(s, ctx, r, opt && opt.help ? ALL_KEYS : '') : prayerMenu(s, ctx, help); }
      case 'mnnone': return none(s, ctx, help);
      default: return Number.isFinite(s.mla) ? prayerMenu(s, ctx, help) : start(s, ctx, help);
    }
  }
  return { start, key, render };
}

module.exports = { createMinyanPhone, merge, dayOk, ZMANIM_LINE };
