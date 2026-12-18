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
const { fixHeard, soundsLike } = require('./heard');

const LAST = 'mn-last';
// MyZmanim's free zmanim line, from myzmanim.com/infoline (Dec 2026).
const ZMANIM_LINE = { name: 'the MyZmanim zmanim line', number: '5167962646' };
const PRAYER = { s: 'Shacharis', m: 'Mincha', a: 'Maariv' };
const TOWN = /city|town|village|locality|neighbou?rhood|borough|county|hamlet|political|administrative|census|postal/i;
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
// A shul's name, with its spellings made the same: Beis, Bais, Beth and
// Beit; Yisroel and Israel... For telling whether a found shul is the one
// the caller named.
const SPELL = [[/\b(beis|bais|beth|beit|bet|bes)\b/g, 'bais'], [/\b(yisroel|yisrael|yisrael|israel)\b/g, 'israel'], [/\b(midrash|medresh|medrash|midrosh)\b/g, 'medrash'], [/\b(agudas|agudath|agudah|agudat|aguda)\b/g, 'aguda'], [/\b(ahavas|ahavath|ahavat|ahavath)\b/g, 'ahava'], [/\b(anshei|anshe|anshi)\b/g, 'anshe'], [/\b(kehilas|kehillat|kehilath|kehillas|kehilat)\b/g, 'kehila'], [/\b(tiferes|tifereth|tiferet)\b/g, 'tifere'], [/\b(sfard|sefard|sephard|sephardic|sefardi|sephardi)\b/g, 'sefard'], [/\b(ohr|or)\b/g, 'ohr'], [/\b(b'nai|bnai|bnei|b nai)\b/g, 'bnei'], [/\b(khal|kahal|kehal)\b/g, 'khal'], [/\b(mt|mount)\b/g, 'mount'], [/\b(st|saint)\b/g, 'st']];
const FILLER = /\b(congregation|cong|synagogue|synagog|shul|shuls|school|schools|the|of|in|at|a|an|for|minyan|times|zmanim|davening|please|find|i|want|looking|called|named|is|on)\b/g;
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

// Every place found, merged: one entry per shul, by phone number, name or website.
function merge(groups) {
  const out = [];
  const find = (x) => out.find((o) => (x.phone && o.phone === x.phone) || (keyOf(x.name).length > 3 && keyOf(o.name) === keyOf(x.name)) || (x.website && o.website && hostOf(o.website) === hostOf(x.website)));
  for (const p of groups.flat()) {
    if (!p || !p.name || decency.badName(p.name)) continue;
    const x = { id: p.id || '', name: p.name, phone: usNum(p.phone), address: p.address || '', website: p.website || '', lat: p.lat, lng: p.lng, kind: p.kind || '', note: p.note || '', src: [p.src], times: [] };
    const o = find(x);
    if (!o) { out.push(x); continue; }
    for (const k of ['id', 'phone', 'address', 'website', 'note']) if (!o[k] && x[k]) o[k] = x[k];
    if (!Number.isFinite(o.lat) && Number.isFinite(x.lat)) { o.lat = x.lat; o.lng = x.lng; }
    if (!o.src.includes(p.src)) o.src.push(p.src);
  }
  return out;
}

function createMinyanPhone(deps = {}) {
  const now = deps.now || (() => Date.now());
  const store = deps.store || null;
  const maps = deps.directions || null;
  const SAYP = { input: 'dtmf speech', numDigits: 1, timeout: 7, speechTimeout: 'auto', hints: 'shul, Young Israel, Chabad, Agudah, Bais Medrash, Khal, Congregation, Lakewood, Boro Park, Flatbush, Monsey, Brooklyn, Jerusalem, London, Miami' };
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
    return ctx.menu(st, `${pre}Find a shul or minyan.${h ? ' To search near home, press 1.' : ''} To say a shul's name, or a city or neighborhood, press 2. Or type a 5 digit ZIP code, then pound.${last && last.label ? ` To search near ${last.label} again, press 3.` : ''} To go back, press star.`, ZIP);
  }
  async function where(s, k, ctx) {
    if (k === '*') return ctx.back(s);
    if (k === '1' && home(ctx)) return place(s, ctx, home(ctx));
    if (k === '2') return ctx.menu({ ...s, s: 'mnsay' }, "Say a shul's name, like Young Israel of Lawrence. Or say a city, neighborhood, airport or hospital, like Boro Park, Kennedy Airport, or Antwerp.", SAYP);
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
    if (!s.hr) speech = fixHeard(speech, { shulContext: true });
    if (!speech) return ctx.menu({ ...s, s: 'mnsay' }, 'I did not hear a place. Say it again, or press star.', SAYP);
    if (!maps || !maps.findPlace) return start(s, ctx, 'Finding a place by name needs Google Maps, on your website, on the Connect page. You can type a ZIP code instead. ');
    // A shul's name, or a place? Shul words ("Young Israel", "Chabad of",
    // "shul"), or a place Google says is a synagogue, mean a name.
    const shulWord = SHUL.test(speech) && !/\b(hospital|airport|university|college|hotel|street|avenue|road)\b/i.test(speech);
    const named = { ...s, kq: undefined };
    if (shulWord && maps.shulsNamed) {
      const found = await namedShuls(speech, ctx);
      if (found.length) return gotNamed(named, ctx, found, speech);
    }
    // "Bobov in Boro Park": a shul's name in a place. Look for that name
    // there first.
    const h = home(ctx);
    const placeWord = /\b(airport|hospital|medical|university|college|hotel|station|street|avenue|road|park|city|town|county|state)\b/i.test(speech);
    const inAt = !shulWord && !s.hr && maps.shulsNamed && speech.match(/^(.{2,40}?)\s+in\s+(.{2,60})$/i);
    if (inAt && !/\b(airport|hospital|hotel|street|avenue|road)\b/i.test(inAt[1])) {
      const there = await maps.findPlace(inAt[2], h || {}).catch(() => null);
      if (there) {
        const found = (await namedShuls(inAt[1], ctx, { lat: there.lat, lng: there.lng, radius: 20000 }).catch(() => []))
          .filter((x) => hav(there.lat, there.lng, x.lat, x.lng) <= 15);
        if (found.length) return gotNamed(named, ctx, found, inAt[1]);
      }
    }
    // No shul word: the place and a shul with that name near home are
    // looked up together. A shul near home wins over a far-away city
    // ("Lutzk" is a shul in Lakewood and a city in Ukraine). A town nearby
    // with the same name as a shul nearby: ask which one.
    const tryName = !shulWord && !s.hr && h && !placeWord && maps.shulsNamed && speech.split(' ').length <= 6;
    const [p, near] = await Promise.all([
      maps.findPlace(speech, h || {}).catch(() => null),
      tryName ? namedShuls(speech, ctx).catch(() => []) : Promise.resolve([]),
    ]);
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
    if (!p) return ctx.menu({ ...s, s: 'mnsay' }, 'I could not find that shul or place. Say it another way, with the city, or press star.', SAYP);
    ctx.log('minyan', { step: 'place' });
    return place({ ...s, mk: /airport|hospital|medical|university|college|hotel|convention|station/i.test(`${p.kind} ${p.name}`) ? 1 : undefined }, ctx, p, `${p.label}. If that is wrong, press star. `);
  }
  // A shul and a town with the same name, both near: which one?
  const CHOICE = (s) => 'mnch:' + s.c;
  function choiceAsk(s, ctx, shuls, p, pre = '') {
    const one = shuls.length === 1 ? `the shul ${shuls[0].name}${shuls[0].town ? ' in ' + shuls[0].town : ''}` : `one of ${shuls.length} shuls with that name`;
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
    return cityAsk({ ...s, mla: p.lat, mlo: p.lng, mln: p.label }, ctx, pre);
  }
  // From Maps (find nearby, shuls and minyanim).
  function atPlace(s, ctx, p) { return place({ ...s, s: 'mn', mp: undefined, mi: undefined, mk: undefined }, ctx, p); }

  // ---------- a city: which shul there? ----------
  function cityAsk(s, ctx, pre = '') {
    return ctx.menu({ ...s, s: 'mncity', mp: undefined, mi: undefined, ml: undefined, pg: undefined }, `${pre}Which shul are you looking for in ${s.mln}? Say its name. Or press 1 to hear a list of shuls there. For the next minyan, Shacharis, Mincha or Maariv there, press 2. To go back, press star.`, SAYP);
  }
  async function cityKey(s, k, speech, ctx) {
    if (k === '*') return start(s, ctx);
    if (k === '2') return prayerMenu(s, ctx);
    if (k === '1') {
      const cached = store ? await store.get(AREA(s)).catch(() => null) : null;
      const st = { ...s, mp: 'x', mi: 0, ml: 1, pg: 0, go: 1 };
      if (cached && cached.done) return ctx.goOn({ ...st, s: 'mnlist' }, 'One moment.');
      return ctx.goOn({ ...st, s: 'mnload' }, 'One moment. I am searching Google Maps and the web for every shul and minyan there.');
    }
    if (!s.hr) speech = fixHeard(speech, { shulContext: true });
    if (!speech) return cityAsk(s, ctx, k ? 'That key is not an option. ' : 'I did not hear you. ');
    if (!maps || !maps.shulsNamed) return cityAsk(s, ctx, 'Finding a shul by name needs Google Maps, on the Connect page of your website. ');
    const found = (await namedShuls(speech, ctx, { lat: s.mla, lng: s.mlo, radius: 20000 }))
      .filter((x) => hav(s.mla, s.mlo, x.lat, x.lng) <= 15);
    ctx.log('minyan', { step: 'city-name', found: found.length });
    if (!found.length) return cityAsk(s, ctx, `I did not find a shul with that name in ${s.mln}. `);
    return gotNamed(s, ctx, found, speech);
  }

  // ---------- a shul by name ----------
  async function namedShuls(said, ctx, near) {
    const h = home(ctx);
    const ck = `mnname:${nameWords(said).join(' ').slice(0, 60)}${near ? `@${Number(near.lat).toFixed(2)},${Number(near.lng).toFixed(2)}` : ''}`;
    let all = store ? await store.get(ck).catch(() => null) : null;
    if (!all || !Array.isArray(all.list)) {
      const raw = await cap(maps.shulsNamed(said, near || (h ? { lat: h.lat, lng: h.lng } : {})), 7000, []);
      const list = (raw || []).filter((d) => SHUL.test(`${d.name} ${d.kind}`) && !NOT_SHUL.test(`${d.name} ${d.kind}`) && nameMatches(said, d.name) && !decency.badName(d.name));
      // One entry per shul (Google can list one twice).
      const seen = new Set();
      all = { list: list.filter((d) => { const k = keyOf(d.name) + '|' + townOf(d.address); return !seen.has(k) && seen.add(k); }).slice(0, 9) };
      if (store) await store.set(ck, all, 7 * 24 * 3600).catch(() => {});
    }
    const list = all.list.map((d) => ({ ...d, town: townOf(d.address), miles: h ? Math.round(hav(h.lat, h.lng, d.lat, d.lng) * 10) / 10 : null }));
    return list.sort((a, b) => (a.miles ?? 9999) - (b.miles ?? 9999));
  }
  async function gotNamed(s, ctx, found, said) {
    ctx.log('minyan', { step: 'named', found: found.length });
    if (found.length === 1) return pickShul(s, ctx, found[0]);
    if (store) await store.set(NAMED(s), { list: found }, 1800).catch(() => {});
    return ctx.menu({ ...s, s: 'mnnc' }, `I found ${found.length} shuls with that name. Which city or neighborhood are you looking for? Say it now. Or press 1 to hear the list of cities. To go back, press star.`, SAYP);
  }
  const NAMED = (s) => 'mnnm:' + s.c;
  async function namedList(s) { const r = store ? await store.get(NAMED(s)).catch(() => null) : null; return r && Array.isArray(r.list) ? r.list : []; }
  function cityLabels(list) {
    const towns = list.map((x) => x.town || x.short || 'a place I do not know');
    return list.map((x, i) => (towns.filter((t) => t === towns[i]).length > 1 ? `${x.name}, in ${towns[i]}` : towns[i]));
  }
  async function namedCityKey(s, k, speech, ctx) {
    const list = await namedList(s);
    if (k === '*') return start(s, ctx);
    if (!list.length) return start(s, ctx, 'Sorry, that list expired. ');
    if (k === '1') {
      const labels = cityLabels(list);
      return ctx.menu({ ...s, s: 'mnncl' }, `${labels.map((l, i) => `${l}, press ${i + 1}.`).join(' ')} To go back, press star.`, { timeout: 8 });
    }
    if (!speech) return ctx.menu(s, `${k ? 'That key is not an option. ' : 'I did not hear you. '}Say the city or neighborhood, or press 1 to hear the list.`, SAYP);
    // The city said: in the shul's address, or within 10 miles of it.
    const w = words(speech).replace(/\b(in|the|city|of|neighborhood|town|please)\b/g, ' ').trim().replace(/\s+/g, ' ');
    let hits = w ? list.filter((x) => words(`${x.address} ${x.name}`).includes(` ${w} `) || words(`${x.address} ${x.name}`).includes(` ${w}`)) : [];
    if (!hits.length && maps && maps.findPlace) {
      const p = await maps.findPlace(speech, {}).catch(() => null);
      if (p) hits = list.filter((x) => hav(p.lat, p.lng, x.lat, x.lng) <= 10);
    }
    if (hits.length === 1) return pickShul(s, ctx, hits[0]);
    if (hits.length > 1) {
      if (store) await store.set(NAMED(s), { list: hits }, 1800).catch(() => {});
      return ctx.menu({ ...s, s: 'mnncl' }, `There are ${hits.length} there. ${hits.map((x, i) => `${x.name}, ${x.short || x.town}, press ${i + 1}.`).join(' ')} To go back, press star.`, { timeout: 8 });
    }
    return ctx.menu(s, 'I did not find one there. Say another city or neighborhood, or press 1 to hear the list.', SAYP);
  }
  async function namedPickKey(s, k, ctx) {
    const list = await namedList(s);
    if (k === '*') return start(s, ctx);
    const it = list[Number(k) - 1];
    if (!it) return ctx.menu(s, `That key is not an option. ${cityLabels(list).map((l, i) => `${l}, press ${i + 1}.`).join(' ')}`, { timeout: 8 });
    return pickShul(s, ctx, it);
  }

  // One shul: read its website for times (a fresh request), then its card.
  const SHULK = (s) => 'mnsh:' + s.c;
  async function pickShul(s, ctx, d) {
    const shul = { id: d.id || '', name: d.name, address: String(d.address || '').replace(/,?\s*(USA|United States)$/i, ''), short: d.short || '', town: d.town || townOf(d.address), phone: d.phone || '', website: d.website || '', lat: d.lat, lng: d.lng, times: d.times || [], nusach: d.nusach || '', scanned: !!d.scanned };
    if (store) await store.set(SHULK(s), shul, 1800).catch(() => {});
    const st = { ...s, mla: Number.isFinite(d.lat) ? d.lat : s.mla, mlo: Number.isFinite(d.lng) ? d.lng : s.mlo, mln: shul.town || s.mln };
    if (shul.website && !shul.scanned && deps.scanPages && store) return ctx.goOn({ ...st, s: 'mnshl', go: 1 }, `${shul.name}. One moment, I am reading its website for minyan times.`);
    return shulCard({ ...st, s: 'mns' }, ctx, shul);
  }
  async function shulLoad(s, ctx) {
    const shul = store ? await store.get(SHULK(s)).catch(() => null) : null;
    if (!shul) return start(s, ctx, 'Sorry, that expired. ');
    const read = await cap(deps.scanPages([shul.website], { ms: 6000 }), 7000, {});
    const r = Object.values(read || {})[0];
    if (r) {
      shul.times = [...shul.times, ...r.times];
      shul.nusach = shul.nusach || r.nusach || '';
      if (!shul.phone && r.phones.length === 1) shul.phone = r.phones[0];
    }
    shul.scanned = true;
    await store.set(SHULK(s), shul, 1800).catch(() => {});
    ctx.log('minyan', { step: 'shul-site', times: shul.times.length });
    return shulCard({ ...s, s: 'mns' }, ctx, shul);
  }
  const SHUL_KEYS = "For today's zmanim there, press 1. For the address and phone number slowly, press 2. For directions, press 3. To call the shul, press 4. To repeat, press 5. To email it, press 7. To go back, press star.";
  function shulCard(s, ctx, shul, pre = '') {
    const nus = shul.nusach ? ` Its website says ${shul.nusach}.` : /sephard|sefard|edot|mizrach/i.test(shul.name) ? ' Its name says it is Sephardic.' : '';
    const where = shul.address ? ` ${shul.address}.` : '';
    const ph = shul.phone ? ` Phone: ${slowNum(shul.phone)}.` : ' I did not find a phone number for it.';
    const times = shul.times.length ? ` Minyan times: ${allTimes(shul)}` : shul.website ? ' I did not find minyan times on its website, so call to ask.' : ' It has no website, so I could not find its minyan times. Call to ask.';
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
    const shul = store ? await store.get(SHULK(s)).catch(() => null) : null;
    if (!shul) return start(s, ctx, 'Sorry, that expired. ');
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
  function callShul(s, ctx, it, keys) {
    const num = usNum(it.phone);
    if (!num) return ctx.menu(s, `${it.phone ? `I can only connect calls to numbers in the United States. The number is ${slowNum(it.phone)}.` : 'I did not find a phone number for it.'} ${keys}`);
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
    const line = part.map((x, i) => { const hood = String(x.address || '').split(',').slice(1).join(',').trim() || x.address || ''; return `${i + 1}, ${x.name}${hood ? ', ' + hood : ''}.`; }).join(' ');
    const more = r.items.length > (pg + 1) * PAGE ? ` For ${Math.min(PAGE, r.items.length - (pg + 1) * PAGE)} more, press 9.` : '';
    return ctx.menu({ ...s, s: 'mnsl', pg }, `${pre}${head}${line} To hear one, press its number.${more} To go back, press star.`, { timeout: 8 });
  }
  async function briefKey(s, k, ctx) {
    const r = await getRes(s);
    if (!r || !r.items) return cityAsk(s, ctx, 'That list expired. ');
    if (k === '*') return cityAsk(s, ctx);
    if (k === '9') return brief({ ...s, pg: (s.pg || 0) + 1 }, ctx, r);
    const i = (s.pg || 0) * PAGE + Number(k) - 1;
    if (!/^[1-5]$/.test(k) || !r.items[i]) return brief(s, ctx, r, 'That key is not an option. ');
    return one({ ...s, s: 'mnr', mi: i }, ctx, r);
  }

  // ---------- which prayer ----------
  function prayerMenu(s, ctx, pre = '') {
    let note = '';
    try { note = Z.sayDayNote(Z.dayInfo(s.mla, s.mlo, now())); } catch { note = ''; }
    return ctx.menu({ ...s, s: 'mnp', mi: undefined, mp: undefined, ml: undefined, pg: undefined }, `${pre}${note ? note + ' ' : ''}For the next minyan, press 1. For Shacharis, press 2. For Mincha, press 3. For Maariv, press 4. For today's zmanim there, press 5. For every shul and minyan nearby, press 6. To go back, press star.`);
  }
  async function prayerKey(s, k, ctx) {
    if (k === '*') return cityAsk(s, ctx);
    if (k === '5') return zmanim(s, ctx);
    const mp = { 1: 'n', 2: 's', 3: 'm', 4: 'a', 6: 'x' }[k];
    if (!mp) return prayerMenu(s, ctx, 'That key is not an option. ');
    const cached = store ? await store.get(AREA(s)).catch(() => null) : null;
    if (cached && cached.done) return ctx.goOn({ ...s, s: 'mnlist', mp, mi: 0, go: 1 }, 'One moment.');
    return ctx.goOn({ ...s, s: 'mnload', mp, mi: 0, go: 1 }, 'One moment. I am searching Google Maps and the web for every shul and minyan there.');
  }
  function zmanim(s, ctx, pre = '') {
    let info;
    try { info = Z.dayInfo(s.mla, s.mlo, now()); } catch { return ctx.menu({ ...s, s: 'mnz' }, `${pre}Sorry, I could not work out the zmanim right now. To call ${ZMANIM_LINE.name}, press 7. To go back, press star.`); }
    const tz = info.tz !== 'America/New_York' ? ' Times are local time there.' : '';
    ctx.log('minyan', { step: 'zmanim' });
    return ctx.menu({ ...s, s: 'mnz' }, `${pre}Zmanim for ${s.mln}, ${info.hebrew}.${tz} ${Z.sayZmanim(info)} To hear it again, press 5. To call ${ZMANIM_LINE.name}, press 7. To go back, press star.`, { timeout: 8 });
  }
  async function zmanimKey(s, k, ctx) {
    if (k === '5') return zmanim(s, ctx);
    if (s.back === 'mns') { const shul = store ? await store.get(SHULK(s)).catch(() => null) : null; if (shul) return shulCard({ ...s, s: 'mns', back: undefined }, ctx, shul); }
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
    const m1 = (fromMaps || []).filter(shulsOnly).map((d) => ({ id: d.id, name: d.name, phone: d.phone, address: d.short || d.address, website: d.website, lat: d.lat, lng: d.lng, kind: d.kind, src: 'Google Maps' }));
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
    if (s.ml) return brief({ ...s, s: 'mnsl', pg: 0 }, ctx, r);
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
    } else if (s.mp !== 'x' && it.has) line += ` The ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp]} times on its website are over for today, or for other days. For all its times, press 6.`;
    else if (it.times.length) line += ' Its website lists minyan times: press 6 to hear them.';
    else line += ' I did not find its minyan times on the web.';
    line += it.phone ? ` To call${it.phoneFrom ? ' the number on ' + it.phoneFrom : ''}, press 4.` : ' I did not find a phone number for it.';
    return line;
  }
  const KEYS_SHORT = 'For the next one, press 5. For all choices, press 0. To go back, press star.';
  function one(s, ctx, r, pre = '') {
    const it = r.items[s.mi];
    if (!it) return prayerMenu(s, ctx, 'That was the last one. ');
    return ctx.menu({ ...s, s: 'mnr' }, `${pre}${sayItem(it, s.mi, r.items.length, s, r.tz, now())} ${KEYS_SHORT}`, { timeout: 8 });
  }
  const ALL_KEYS = 'Help. For the zmanim for that prayer today, press 1. For the address and phone number slowly, press 2. For directions, press 3. To call, press 4. For the next one, press 5. For all the minyan times found for it, press 6. To email the details, press 7. To go back, press star. ';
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
  function none(s, ctx, pre = '') {
    let span = ''; let local = '';
    try {
      const info = Z.dayInfo(s.mla, s.mlo, now());
      const p = s.mp === 's' || s.mp === 'm' || s.mp === 'a' ? s.mp : null;
      if (p) span = p === 'a' ? `Maariv there is from nightfall at ${Z.sayClock(info.t.tzeis, info.tz)}. ` : `${PRAYER[p]} there is from ${Z.sayClock(Z.window(info, p)[0], info.tz)} until ${Z.sayClock(Z.window(info, p)[1], info.tz)}. `;
      local = span && info.tz !== Z.tzOf(40.7, -74) ? 'That is local time there. ' : '';
    } catch { span = ''; }
    return ctx.menu({ ...s, s: 'mnnone' }, `${pre}I did not find a shul or a minyan near ${s.mln}, on Google Maps or on the web. ${span}${local}For tips on finding one, press 1. To hear all the zmanim, press 5. To go back, press star.`);
  }
  const TIPS = [
    'Call the nearest Chabad house: they almost always know of a minyan, even an informal one.',
    'In a hospital, ask for the Jewish chaplain or Bikur Cholim.',
    'At an airport, ask for the chapel or the interfaith prayer room.',
    'In a hotel, ask the front desk if there is a Jewish group staying.',
    'A kosher restaurant or grocery nearby usually knows too.',
    'To find a phone number by name, go to Ask, call or chat, then 2.',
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
      case 'mn': return where(s, k, ctx);
      case 'mnsay': return heard(s, speech, k, ctx);
      case 'mnp': return prayerKey(s, k, ctx);
      case 'mnz': return zmanimKey(s, k, ctx);
      case 'mnr': return resultKey(s, k, ctx);
      case 'mnnone': return noneKey(s, k, ctx);
      case 'mntip': return tipKey(s, k, ctx);
      case 'mncity': return cityKey(s, k, speech, ctx);
      case 'mnch': return choiceKey(s, k, ctx);
      case 'mnnc': return namedCityKey(s, k, speech, ctx);
      case 'mnncl': return namedPickKey(s, k, ctx);
      case 'mns': return shulKey(s, k, ctx);
      case 'mnsl': return briefKey(s, k, ctx);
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
      case 'mntip': return tip(s, ctx, help);
      case 'mnshl': return shulLoad(s, ctx);
      case 'mncity': return cityAsk(s, ctx, help);
      case 'mnch': { const c = store ? await store.get(CHOICE(s)).catch(() => null) : null; return c ? choiceAsk(s, ctx, c.shuls, c.place, help) : start(s, ctx, help); }
      case 'mns': { const shul = store ? await store.get(SHULK(s)).catch(() => null) : null; return shul ? shulCard(s, ctx, shul, help) : start(s, ctx, help); }
      case 'mnsl': { const r = await getRes(s); return r && r.items ? brief(s, ctx, r, help) : cityAsk(s, ctx, help); }
      case 'mnnc': case 'mnncl': return ctx.menu({ ...s, s: 'mnnc' }, `${help}Which city or neighborhood are you looking for? Say it now. Or press 1 to hear the list of cities. To go back, press star.`, SAYP);
      default: return Number.isFinite(s.mla) ? prayerMenu(s, ctx, help) : start(s, ctx, help);
    }
  }
  return { start, key, render, atPlace };
}

module.exports = { createMinyanPhone, merge, dayOk, ZMANIM_LINE, nameMatches, townOf };
