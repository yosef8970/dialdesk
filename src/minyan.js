'use strict';
// Minyan finder by phone (main menu 6). Any place on Earth: home, a ZIP
// code typed on the keypad, or a city, airport, hospital or address said
// out loud. Then: the next minyan, Shacharis, Mincha, Maariv, or the day's
// zmanim.
//
// Where the minyanim come from, in this order:
//  1. Your own minyan list (Twilio Sync "minyanim"): ones you added by
//     phone (key 8) or on your website, including informal minyanim and
//     WhatsApp or other chat groups, with an organizer's phone number.
//     Times can be a clock time or "15 minutes before shkia", so they move
//     with the seasons and daylight saving time on their own.
//  2. Shuls, Chabad houses and chapels near the place, from Google Maps,
//     with their phone numbers (press 3 to be connected). Their posted
//     times can be looked up on the web (press 4): a time is used only if
//     it is really written there, and you always hear where it came from.
//  3. Nothing nearby: the day's zmanim for that place, who to call to ask,
//     and the MyZmanim zmanim line.
// Nothing is ever made up. Entries that were not checked in 60 days say so.

// Loaded on first use, so a problem with the calendar library can only
// affect this menu, never the rest of the phone line.
let zm = null;
const Z = new Proxy({}, { get: (_, k) => (zm || (zm = require('./zmanim')))[k] });
const { lookupZip, sayDigits } = require('./zips');
const decency = require('./decency');

const LIST = 'minyanim';
const LAST = 'mn-last';
const MAX = 200;
const RADIUS_MI = 20;
// MyZmanim's free zmanim line, from myzmanim.com/infoline (Dec 2026).
const ZMANIM_LINE = { name: 'the MyZmanim zmanim line', number: '5167962646' };
const PRAYER = { s: 'Shacharis', m: 'Mincha', a: 'Maariv' };
const KIND = { shul: 'shul', popup: 'informal minyan', chat: 'minyan arranged in a chat group', place: 'minyan at an airport, hospital or office', request: 'note' };
const REL = { 2: { z: 'shkia', sign: -1, say: 'before shkia' }, 3: { z: 'shkia', sign: 1, say: 'after shkia' }, 4: { z: 'neitz', sign: 1, say: 'after sunrise' } };
const DAYS = { 1: 'all', 2: 'wk', 3: 'shab', 4: 'sun' };
const DAY_SAY = { all: 'every day', wk: 'weekdays', shab: 'Shabbos and Yom Tov', sun: 'Sundays' };
const SHUL = /synag|shul|chabad|congregation|cong\.|beth |beit |beis |bais |young israel|agudath|agudas|kehill|kehal|minyan|yeshiva|kollel|torah|jewish|lubavitch|sephard|ohr |ohel |bnei |b'nai|bnai|ahavas|anshei|tiferes|tifereth|chapel|chaplain/i;
const NOT_SHUL = /school(?! of)|cemetery|funeral|museum|store|market|restaurant|bakery|catering|pizza|community center gym|preschool|day care|daycare|camp\b/i;

function hav(a1, o1, a2, o2) {
  const r = (x) => (x * Math.PI) / 180;
  const d = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(d));
}
const sayMiles = (m) => (m < 0.15 ? 'very close' : `${m < 10 ? m.toFixed(1) : Math.round(m)} miles away`);
const slowNum = (d) => { const x = String(d).replace(/\D/g, ''); return x.length === 10 ? `${sayDigits(x.slice(0, 3))}, ${sayDigits(x.slice(3, 6))}, ${sayDigits(x.slice(6))}` : sayDigits(x); };
const usNum = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) ? d : ''; };

// A saved minyan's time on one day (ms), or NaN when it is not that day.
function timeOn(e, info) {
  const { day, shabbos, yomTov } = info;
  const rest = shabbos || yomTov;
  if (e.days === 'wk' && rest) return NaN;
  if (e.days === 'shab' && !rest) return NaN;
  if (e.days === 'sun' && day.w !== 0) return NaN;
  if (e.time) return Z.atClock(day, e.time, info.tz);
  if (e.rel && Number.isFinite(info.t[e.rel.z])) return info.t[e.rel.z] + e.rel.min * 60000;
  return NaN;
}

function cleanEntry(x) {
  if (!x || !x.name || !Number.isFinite(x.lat) || !Number.isFinite(x.lng)) return null;
  const name = String(x.name).replace(/[<>]/g, '').slice(0, 60);
  if (decency.badName(name)) return null;
  const out = {
    id: String(x.id || Math.random().toString(36).slice(2, 10)).slice(0, 12), name, kind: KIND[x.kind] ? x.kind : 'shul',
    lat: Number(x.lat), lng: Number(x.lng), place: String(x.place || '').slice(0, 80), where: String(x.where || '').replace(/[<>]/g, '').slice(0, 100),
    prayer: /^[sma]$/.test(x.prayer) ? x.prayer : 'm', days: DAY_SAY[x.days] ? x.days : 'all', nusach: String(x.nusach || '').slice(0, 20),
    phone: usNum(x.phone) || '', chat: /^(whatsapp|telegram|signal|sms|email|group)$/.test(x.chat) ? x.chat : '', chatNote: String(x.chatNote || '').replace(/[<>]/g, '').slice(0, 120),
    verified: Number(x.verified) || Number(x.added) || 0, added: Number(x.added) || 0, confirms: Number(x.confirms) || 0, reports: Number(x.reports) || 0, note: String(x.note || '').slice(0, 80), src: String(x.src || 'you').slice(0, 30),
  };
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x.time || ''))) out.time = x.time;
  else if (x.rel && /^(shkia|neitz|plag|tzeis|mg)$/.test(x.rel.z) && Number.isFinite(Number(x.rel.min)) && Math.abs(x.rel.min) <= 180) out.rel = { z: x.rel.z, min: Math.round(Number(x.rel.min)) };
  else if (out.kind !== 'request') return null;
  return out;
}

function confidence(e, nowMs) {
  const days = Math.floor((nowMs - (e.verified || 0)) / 86400000);
  if (e.reports > e.confirms) return 'Someone reported a problem with this one: call to confirm.';
  if (!e.verified || days > 60) return 'Not checked in over 2 months: call to confirm.';
  if (e.confirms && days <= 14) return `Confirmed ${days === 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago'}.`;
  return e.src === 'you' ? `Added by you, ${days === 0 ? 'today' : days + ' days ago'}.` : `From ${e.src}, ${days} days ago: call to confirm.`;
}

function createMinyanPhone(deps = {}) {
  const now = deps.now || (() => Date.now());
  const store = deps.store || null;
  const maps = deps.directions || null;
  const SAYP = { input: 'speech', timeout: 7, speechTimeout: 'auto' };
  const ZIP = { numDigits: 5, timeout: 4, finishOnKey: '#' };

  async function list() { if (!store) return []; try { const l = await store.get(LIST); return Array.isArray(l) ? l.map(cleanEntry).filter(Boolean) : []; } catch { return []; } }
  async function saveList(l) { await store.set(LIST, l.map(cleanEntry).filter(Boolean).slice(-MAX)); }
  const RES = (s) => 'mnr:' + s.c;
  const ADD = (s) => 'mnadd:' + s.c;

  function home(ctx) {
    const c = ctx.cfg || {};
    if (Number.isFinite(c.homeLat) && Number.isFinite(c.homeLng)) return { lat: c.homeLat, lng: c.homeLng, label: c.homeName || 'home' };
    return null;
  }
  const at = (s) => (Number.isFinite(s.mla) ? { lat: s.mla, lng: s.mlo, label: s.mln || 'there' } : null);

  // ---------- where ----------
  async function start(s, ctx, pre = '') {
    const last = store ? await store.get(LAST).catch(() => null) : null;
    const h = home(ctx);
    const st = { ...s, s: 'mn', mla: undefined, mlo: undefined, mln: undefined, mp: undefined, mi: undefined };
    return ctx.menu(st, `${pre}Find a minyan.${h ? ' Near home, press 1.' : ''} Somewhere else, press 2, and say a city, airport, hospital or address. Or type a 5 digit ZIP code, then pound.${last && last.label ? ` Near ${last.label} again, 3.` : ''} To add a minyan you know about, 8. Star goes back.`, ZIP);
  }
  async function where(s, k, speech, ctx) {
    if (k === '*') return ctx.back(s);
    if (k === '1' && home(ctx)) return place(s, ctx, home(ctx));
    if (k === '2') return ctx.menu({ ...s, s: 'mnsay' }, 'Say the place, like Boro Park, Kennedy Airport, Mount Sinai Hospital, or Antwerp.', SAYP);
    if (k === '3' && store) { const l = await store.get(LAST).catch(() => null); if (l && Number.isFinite(l.lat)) return place(s, ctx, l); }
    if (k === '8') return addStart(s, ctx);
    if (/^\d{5}$/.test(k)) {
      const z = lookupZip(k);
      if (!z) return start(s, ctx, 'I could not find that ZIP code. ');
      return place(s, ctx, { lat: z.lat, lng: z.lon, label: z.city });
    }
    return start(s, ctx, 'That key is not an option. ');
  }
  async function heard(s, speech, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (!speech) return ctx.menu({ ...s, s: 'mnsay' }, 'I did not hear a place. Say it again, or press star.', SAYP);
    if (!maps || !maps.findPlace) return start(s, ctx, 'Finding places needs Google Maps, on your website, on the Connect page. You can type a ZIP code instead. ');
    const p = await maps.findPlace(speech, home(ctx) || {}).catch(() => null);
    if (!p) return ctx.menu({ ...s, s: 'mnsay' }, 'I could not find that place. Say it another way, with the city, or press star.', SAYP);
    ctx.log('minyan', { step: 'place' });
    return place({ ...s, mk: /airport|hospital|medical|university|college|hotel|convention|station/i.test(`${p.kind} ${p.name}`) ? 1 : undefined }, ctx, p, `${p.label}. If that is wrong, press star. `);
  }
  async function place(s, ctx, p, pre = '') {
    if (store) store.set(LAST, { lat: p.lat, lng: p.lng, label: p.label }, 365 * 24 * 3600).catch(() => {});
    if (s.ma) return addStart({ ...s, ma: undefined, mla: p.lat, mlo: p.lng, mln: p.label }, ctx, pre);
    return prayerMenu({ ...s, mla: p.lat, mlo: p.lng, mln: p.label }, ctx, pre);
  }

  // ---------- which prayer ----------
  function prayerMenu(s, ctx, pre = '') {
    const info = Z.dayInfo(s.mla, s.mlo, now());
    const note = Z.sayDayNote(info);
    return ctx.menu({ ...s, s: 'mnp', mi: undefined, mp: undefined }, `${pre}${note ? note + ' ' : ''}The next minyan, press 1. Shacharis, 2. Mincha, 3. Maariv, 4. Today's zmanim there, 5. Shuls nearby to call, 6. Star goes back.`);
  }
  async function prayerKey(s, k, ctx) {
    if (k === '*') return start(s, ctx);
    if (k === '5') return zmanim(s, ctx);
    const mp = { 1: 'n', 2: 's', 3: 'm', 4: 'a', 6: 'x' }[k];
    if (!mp) return prayerMenu(s, ctx, 'That key is not an option. ');
    return ctx.goOn({ ...s, s: 'mnload', mp, mi: 0, go: 1 }, 'One moment, I am looking.');
  }
  function zmanim(s, ctx, pre = '') {
    const info = Z.dayInfo(s.mla, s.mlo, now());
    const tz = info.tz !== 'America/New_York' ? ' Times are local time there.' : '';
    ctx.log('minyan', { step: 'zmanim' });
    return ctx.menu({ ...s, s: 'mnz' }, `${pre}Zmanim for ${s.mln}, ${info.hebrew}.${tz} ${Z.sayZmanim(info)} To hear it again, 5. To call ${ZMANIM_LINE.name}, 7. Star goes back.`, { timeout: 8 });
  }
  function zmanimKey(s, k, ctx) {
    if (k === '5') return zmanim(s, ctx);
    if (k === '7' && ctx.connect) return ctx.connect({ ...s, s: 'mnp' }, ZMANIM_LINE.number, ZMANIM_LINE.name) || prayerMenu(s, ctx);
    return prayerMenu(s, ctx);
  }

  // ---------- results ----------
  async function shulsNear(p) {
    if (!maps || !maps.nearby) return [];
    const key = `mnshuls:${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
    if (store) { const c = await store.get(key).catch(() => null); if (Array.isArray(c)) return c; }
    const qs = ['synagogue', 'shul', 'Chabad', ...(p.mk ? ['chapel', 'Jewish chaplain'] : [])];
    const found = await maps.nearby(qs, p.lat, p.lng, { radius: 12000, max: 12 }).catch(() => []);
    const out = found.filter((d) => SHUL.test(`${d.name} ${d.kind}`) && !NOT_SHUL.test(`${d.name} ${d.kind}`) && !decency.badName(d.name))
      .slice(0, 8).map((d) => ({ name: String(d.name).slice(0, 60), where: String(d.short || d.address || '').slice(0, 100), address: String(d.address || '').slice(0, 150), phone: String(d.phone || '').slice(0, 25), miles: Math.round(d.miles * 10) / 10, kind: /chapel|chaplain/i.test(`${d.name} ${d.kind}`) && !/synag|shul|congreg|beth |beit |young israel/i.test(`${d.name} ${d.kind}`) ? 'chapel' : /chabad|lubavitch/i.test(d.name) ? 'Chabad house' : 'shul' }));
    if (store && out.length) store.set(key, out, 7 * 24 * 3600).catch(() => {});
    return out;
  }

  async function build(s) {
    const t = now();
    const p = { lat: s.mla, lng: s.mlo, mk: s.mk };
    const days = [Z.dayInfo(p.lat, p.lng, t), Z.dayInfo(p.lat, p.lng, t, 1)];
    const mine = [];
    if (s.mp !== 'x') {
      for (const e of await list()) {
        if (e.kind === 'request') continue;
        const mi = hav(p.lat, p.lng, e.lat, e.lng);
        if (mi > RADIUS_MI) continue;
        if (s.mp !== 'n' && e.prayer !== s.mp) continue;
        for (let d = 0; d < 2; d++) {
          const when = timeOn(e, days[d]);
          if (Number.isFinite(when) && when >= t - 10 * 60000) { mine.push({ ...e, when, tomorrow: d === 1, miles: Math.round(mi * 10) / 10, tz: days[d].tz }); break; }
        }
      }
      mine.sort((a, b) => a.when - b.when || a.miles - b.miles);
    }
    const near = s.mp === 'n' ? mine.filter((e) => e.when - t < 6 * 3600000) : mine;
    const shuls = await shulsNear(p).catch(() => []);
    const items = [...near.slice(0, 5).map((e) => ({ t: 'mine', ...e })), ...shuls.map((x) => ({ t: 'shul', ...x }))];
    return { items, tz: days[0].tz };
  }

  async function load(s, ctx) {
    let r;
    try { r = await build(s); } catch (e) { ctx.log('minyan', { step: 'build', kind: e.kind || 'internal' }); r = { items: [] }; }
    if (store) await store.set(RES(s), r, 1800).catch(() => {});
    ctx.log('minyan', { step: 'found', mine: r.items.filter((x) => x.t === 'mine').length, shuls: r.items.filter((x) => x.t === 'shul').length });
    if (!r.items.length) return none(s, ctx);
    const n = r.items.filter((x) => x.t === 'mine').length;
    const what = s.mp === 'x' ? '' : n ? `I have ${n} ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp]} time${n === 1 ? '' : 's'} near ${s.mln}. ` : `I have no ${s.mp === 'n' ? 'minyan' : PRAYER[s.mp]} times on your list near ${s.mln}, but here are shuls nearby to call. `;
    return one({ ...s, s: 'mnr', mi: 0 }, ctx, r, what);
  }

  function sayItem(it, i, total, nowMs) {
    const head = `${i + 1} of ${total}. ${it.name}`;
    if (it.t === 'shul') return `${head}, a ${it.kind}, ${sayMiles(it.miles)}, ${it.where}. Their times are not on your list: to call and ask, press 3. To look for their times on the web, 4.`;
    const mins = Math.round((it.when - nowMs) / 60000);
    const soon = it.tomorrow ? 'tomorrow' : mins <= 0 ? 'starting now' : mins < 90 ? `in ${mins} minutes` : '';
    const kind = it.kind !== 'shul' ? `, ${KIND[it.kind]}` : '';
    const rule = it.rel ? ` That is ${Math.abs(it.rel.min)} minutes ${it.rel.min < 0 ? 'before' : 'after'} ${it.rel.z === 'neitz' ? 'sunrise' : it.rel.z}.` : '';
    const chat = it.chat ? ` It is arranged on ${it.chat === 'group' ? 'a chat group' : it.chat}${it.chatNote ? ': ' + it.chatNote : ''}. ${it.phone ? 'Press 3 to call the organizer.' : 'There is no phone number for it.'}` : '';
    return `${head}${kind}. ${PRAYER[it.prayer]} at ${Z.sayClock(it.when, it.tz)}${soon ? ', ' + soon : ''}, ${sayMiles(it.miles)}.${rule}${it.nusach ? ' Nusach ' + it.nusach + '.' : ''}${it.where ? ' ' + it.where + '.' : ''}${chat} ${confidence(it, nowMs)}`;
  }
  const KEYS_SHORT = 'Next, 5. Call, 3. For all choices, press 0. Star goes back.';
  function one(s, ctx, r, pre = '') {
    const it = r.items[s.mi];
    if (!it) return prayerMenu(s, ctx, 'That was the last one. ');
    return ctx.menu({ ...s, s: 'mnr' }, `${pre}${sayItem(it, s.mi, r.items.length, now())} ${KEYS_SHORT}`, { timeout: 8 });
  }
  const ALL_KEYS = 'Help. For how long it takes to drive there from home, press 1. To hear the address and phone number slowly, 2. To call, 3. The zman for that prayer, or their times on the web, 4. The next one, 5. If you went and the minyan happened, 6. To email the details, 7. To report a problem, 9. Star goes back. ';
  async function getRes(s) { return (store && (await store.get(RES(s)).catch(() => null))) || null; }

  async function resultKey(s, k, ctx) {
    const r = await getRes(s);
    if (!r || !r.items || !r.items[s.mi]) return prayerMenu(s, ctx, 'That list expired. ');
    const it = r.items[s.mi];
    if (k === '*') return prayerMenu(s, ctx);
    if (k === '5') return s.mi + 1 < r.items.length ? one({ ...s, mi: s.mi + 1 }, ctx, r) : prayerMenu(s, ctx, 'That was the last one. ');
    if (k === '2') {
      const addr = it.address || it.where || it.place || 'I do not have an address for it';
      const ph = usNum(it.phone) ? `The phone number is ${slowNum(it.phone)}.` : it.phone ? `The phone number is ${sayDigits(String(it.phone).replace(/[^\d+]/g, ''))}.` : 'I do not have a phone number for it.';
      return ctx.menu(s, `${it.name}. ${addr}. ${ph} To hear it again, 2. ${KEYS_SHORT}`, { timeout: 10 });
    }
    if (k === '3') {
      const d = usNum(it.phone);
      if (!d) return ctx.menu(s, `${it.phone ? `I can only connect calls to U S numbers. The number is ${sayDigits(String(it.phone).replace(/[^\d+]/g, ''))}. ` : 'I do not have a phone number for it. '}${KEYS_SHORT}`);
      if (!ctx.connect) return ctx.menu(s, `Connecting calls is turned off on your website, in Settings. The number is ${slowNum(d)}. ${KEYS_SHORT}`);
      ctx.log('minyan', { step: 'call' });
      const ask = it.t === 'shul' ? 'Ask them when the next minyan is. ' : '';
      return ctx.connect({ ...s }, d, it.name, ask) || ctx.menu(s, `I cannot call that number from here. ${KEYS_SHORT}`);
    }
    if (k === '1') {
      const h = home(ctx);
      if (!h || !maps || !maps.drive) return ctx.menu(s, `I need your home address for that. For full directions, use Getting around, then directions. ${KEYS_SHORT}`);
      const to = it.address || (it.where && /\d/.test(it.where) ? `${it.where}, ${it.place || s.mln}` : '');
      if (!to) return ctx.menu(s, `I do not have its exact address, only that it is near ${it.place || s.mln}. ${KEYS_SHORT}`);
      const d = await maps.drive({ lat: h.lat, lng: h.lng }, to).catch(() => null);
      return ctx.menu(s, `${d ? `From home it is about ${d.time} by car, ${d.distance}.` : 'I could not work out the drive.'} For step by step directions, use Getting around, then directions. ${KEYS_SHORT}`);
    }
    if (k === '4') {
      if (it.t === 'shul') return ctx.goOn({ ...s, s: 'mnweb', go: 1 }, `One moment, I am looking for ${it.name}'s times on the web.`);
      const info = Z.dayInfo(s.mla, s.mlo, now(), it.tomorrow ? 1 : 0);
      const [a, b] = Z.window(info, it.prayer);
      const span = it.prayer === 'a' ? `Maariv is from nightfall, tzeis, at ${Z.sayClock(a, info.tz)}.` : `${PRAYER[it.prayer]} is from ${Z.sayClock(a, info.tz)} until ${Z.sayClock(b, info.tz)}.`;
      return ctx.menu(s, `${span} ${KEYS_SHORT}`);
    }
    if (k === '6' && it.t === 'mine') {
      await update(it.id, (e) => ({ ...e, confirms: e.confirms + 1, verified: now(), reports: 0 }));
      ctx.log('minyan', { step: 'confirm' });
      return ctx.menu(s, `Thank you. I marked it as confirmed today. ${KEYS_SHORT}`);
    }
    if (k === '7') {
      const to = (ctx.emailTo && ctx.emailTo()) || [];
      if (!to.length || !ctx.sendEmail) return ctx.menu(s, `No one with an email address is in your address book yet. ${KEYS_SHORT}`);
      const lines = [it.name, it.t === 'mine' ? `${PRAYER[it.prayer]}: ${Z.sayClock(it.when, it.tz)} (${DAY_SAY[it.days]})` : 'Times: call to ask', it.address || it.where || '', it.phone ? `Phone: ${it.phone}` : '', it.chat ? `Arranged on: ${it.chat}. ${it.chatNote || ''}` : '', `Near: ${s.mln}`].filter(Boolean);
      try { await ctx.sendEmail(to[0].email, `Minyan: ${it.name}`, lines.join('\n')); return ctx.menu(s, `Sent to ${to[0].name}. ${KEYS_SHORT}`); } catch { return ctx.menu(s, `Sorry, the email did not go through. ${KEYS_SHORT}`); }
    }
    if (k === '9') {
      if (it.t !== 'mine') return ctx.menu(s, `That shul is from Google Maps, not your list. To add its minyan times to your list, go back and press 8. ${KEYS_SHORT}`);
      return ctx.menu({ ...s, s: 'mnrep' }, 'Report a problem. The time changed, press 1. There was no minyan, 2. It closed or moved, 3. Star goes back.');
    }
    return one(s, ctx, r, k === '0' ? ALL_KEYS : 'That key is not an option. ');
  }
  async function update(id, fn) {
    const l = await list();
    const i = l.findIndex((e) => e.id === id);
    if (i < 0) return;
    l[i] = fn(l[i]);
    await saveList(l);
  }
  async function reportKey(s, k, ctx) {
    const r = await getRes(s);
    const it = r && r.items && r.items[s.mi];
    if (!it || k === '*') return r ? one({ ...s, s: 'mnr' }, ctx, r) : prayerMenu(s, ctx);
    if (k === '1') return ctx.menu({ ...s, s: 'mnnewt' }, 'Type the new time, 4 digits. For 1 30, type 0 1 3 0.', { numDigits: 4, timeout: 10 });
    if (k === '2' || k === '3') {
      await update(it.id, (e) => ({ ...e, reports: e.reports + 1, note: k === '2' ? 'no minyan' : 'closed or moved' }));
      ctx.log('minyan', { step: 'report' });
      return one({ ...s, s: 'mnr' }, ctx, r, 'Thank you. I noted it, and it will say to call first. ');
    }
    return ctx.menu(s, 'The time changed, press 1. There was no minyan, 2. It closed or moved, 3. Star goes back.');
  }
  async function newTimeKey(s, k, ctx) {
    if (k === '*' || !/^\d{4}$/.test(k)) return ctx.menu({ ...s, s: 'mnnewt' }, 'Type the new time, 4 digits. For 1 30, type 0 1 3 0. Star goes back.', { numDigits: 4, timeout: 10 });
    return ctx.menu({ ...s, s: 'mnnewap', mt: k }, `${Number(k.slice(0, 2))} ${k.slice(2)}. A M, press 1. P M, 2.`);
  }
  async function newAmPmKey(s, k, ctx) {
    const hhmm = toClock(s.mt, k);
    const r = await getRes(s);
    const it = r && r.items && r.items[s.mi];
    if (!hhmm || !it) return ctx.menu({ ...s, s: 'mnnewap' }, 'A M, press 1. P M, 2.');
    await update(it.id, (e) => { const n = { ...e, time: hhmm, verified: now(), reports: 0 }; delete n.rel; return n; });
    ctx.log('minyan', { step: 'new-time' });
    return prayerMenu({ ...s, mt: undefined }, ctx, 'Saved the new time. ');
  }
  function toClock(hhmm, ap) {
    if (!/^\d{4}$/.test(String(hhmm)) || !/^[12]$/.test(ap)) return '';
    let h = Number(hhmm.slice(0, 2)); const m = Number(hhmm.slice(2));
    if (h < 1 || h > 12 || m > 59) return '';
    if (ap === '2' && h < 12) h += 12;
    if (ap === '1' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  async function webTimes(s, ctx) {
    const r = await getRes(s);
    const it = r && r.items && r.items[s.mi];
    if (!it) return prayerMenu(s, ctx);
    if (!deps.minyanWeb) return one({ ...s, s: 'mnr' }, ctx, r, 'Looking on the web needs the A I and the flights key, on your website, on the Connect page. ');
    const found = await deps.minyanWeb(it.name, it.address || s.mln, { timeoutMs: 7500 }).catch(() => []);
    ctx.log('minyan', { step: 'web', found: found.length });
    if (!found.length) return one({ ...s, s: 'mnr' }, ctx, r, `I could not find ${it.name}'s times written on the web. Calling them is best: press 3. `);
    const said = found.map((f) => `${PRAYER[f.prayer]} ${f.time}${f.days ? ', ' + f.days : ''}`).join('. ');
    const src = [...new Set(found.map((f) => f.src).filter(Boolean))].slice(0, 2).join(' and ');
    return ctx.menu({ ...s, s: 'mnr' }, `On the web${src ? ', from ' + src : ''}: ${said}. Web times can be old: call to confirm, press 3. ${KEYS_SHORT}`, { timeout: 8 });
  }

  // Nothing found: the zman, who to ask, and what to do.
  function none(s, ctx, pre = '') {
    const info = Z.dayInfo(s.mla, s.mlo, now());
    const p = s.mp === 'n' || s.mp === 'x' ? null : s.mp;
    const span = p ? (p === 'a' ? `Maariv there is from nightfall at ${Z.sayClock(info.t.tzeis, info.tz)}. ` : `${PRAYER[p]} there is from ${Z.sayClock(Z.window(info, p)[0], info.tz)} until ${Z.sayClock(Z.window(info, p)[1], info.tz)}. `) : '';
    const local = span && info.tz !== Z.tzOf(40.7, -74) ? 'That is local time there. ' : '';
    return ctx.menu({ ...s, s: 'mnnone' }, `${pre}I did not find a minyan or a shul near ${s.mln}. ${span}${local}For tips on finding a minyan there, press 1. To hear all the zmanim, 5. To add a minyan you know about, 8. Star goes back.`);
  }
  const TIPS = 'Tips. Call the nearest Chabad house: they almost always know of a minyan, even an informal one. In a hospital, ask for the Jewish chaplain or Bikur Cholim. At an airport, ask for the chapel or the interfaith prayer room. In a hotel, ask the front desk if there is a Jewish group staying. A kosher restaurant or grocery nearby usually knows too. Ask: is there a minyan today for Mincha or Maariv? To find a phone number by name, go to Ask, call or chat, then 2. ';
  function noneKey(s, k, ctx) {
    if (k === '1') return none(s, ctx, TIPS);
    if (k === '5') return zmanim(s, ctx);
    if (k === '8') return addStart(s, ctx);
    return prayerMenu(s, ctx);
  }

  // ---------- add a minyan by phone (key 8) ----------
  async function draft(s) { return (store && (await store.get(ADD(s)).catch(() => null))) || {}; }
  async function putDraft(s, d) { if (store) await store.set(ADD(s), d, 1800); }
  async function addStart(s, ctx, pre = '') {
    if (!store) return start(s, ctx, 'Saving is not set up on this line. ');
    if (!Number.isFinite(s.mla)) {
      return ctx.menu({ ...s, s: 'mn', ma: 1 }, 'First, where is it? Near home, press 1. Somewhere else, 2. Or type its 5 digit ZIP code, then pound.', ZIP);
    }
    await putDraft(s, {});
    return ctx.menu({ ...s, s: 'mnaname' }, `${pre}Add a minyan near ${s.mln}. Say its name, like Bais Medrash of Main Street, or the Kennedy Airport chapel.`, SAYP);
  }
  async function addKey(s, k, speech, ctx) {
    const d = await draft(s);
    const back = () => prayerMenu(s, ctx, 'Not saved. ');
    if (k === '*') return back();
    switch (s.s) {
      case 'mnaname': {
        const name = String(speech || '').replace(/[^\p{L}\p{N} .'&-]/gu, '').trim().slice(0, 60);
        if (!name) return ctx.menu(s, 'I did not catch the name. Say it again, or press star.', SAYP);
        if (decency.badName(name)) return back();
        await putDraft(s, { ...d, name });
        return ctx.menu({ ...s, s: 'mnakind' }, `${name}. What kind is it? A shul, press 1. An informal or pop up minyan, 2. Arranged in a WhatsApp or other chat group, 3. At an airport, hospital or office, 4.`);
      }
      case 'mnakind': {
        const kind = { 1: 'shul', 2: 'popup', 3: 'chat', 4: 'place' }[k];
        if (!kind) return ctx.menu(s, 'A shul, press 1. Informal, 2. A chat group, 3. An airport, hospital or office, 4.');
        await putDraft(s, { ...d, kind, chat: kind === 'chat' ? 'group' : '' });
        return ctx.menu({ ...s, s: 'mnapr' }, 'Which prayer? Shacharis, 1. Mincha, 2. Maariv, 3. You can add the others after.');
      }
      case 'mnapr': {
        const prayer = { 1: 's', 2: 'm', 3: 'a' }[k];
        if (!prayer) return ctx.menu(s, 'Shacharis, 1. Mincha, 2. Maariv, 3.');
        await putDraft(s, { ...d, prayer });
        return ctx.menu({ ...s, s: 'mnawhen' }, 'Is it at a set clock time? Press 1. A number of minutes before shkia, 2. After shkia, 3. After sunrise, 4.');
      }
      case 'mnawhen': {
        if (k === '1') return ctx.menu({ ...s, s: 'mnatime' }, 'Type the time, 4 digits. For 1 30, type 0 1 3 0.', { numDigits: 4, timeout: 10 });
        if (REL[k]) { await putDraft(s, { ...d, relk: k }); return ctx.menu({ ...s, s: 'mnamin' }, `How many minutes ${REL[k].say}? Type it, then pound.`, { numDigits: 3, finishOnKey: '#', timeout: 8 }); }
        return ctx.menu(s, 'A clock time, 1. Before shkia, 2. After shkia, 3. After sunrise, 4.');
      }
      case 'mnatime': {
        if (!/^\d{4}$/.test(k)) return ctx.menu(s, 'Type 4 digits. For 1 30, type 0 1 3 0.', { numDigits: 4, timeout: 10 });
        await putDraft(s, { ...d, t4: k });
        return ctx.menu({ ...s, s: 'mnaap' }, `${Number(k.slice(0, 2))} ${k.slice(2)}. A M, press 1. P M, 2.`);
      }
      case 'mnaap': {
        const time = toClock(d.t4, k);
        if (!time) return ctx.menu({ ...s, s: 'mnatime' }, 'I could not use that time. Type it again, 4 digits.', { numDigits: 4, timeout: 10 });
        await putDraft(s, { ...d, time, rel: undefined });
        return askDays(s, ctx);
      }
      case 'mnamin': {
        const n = Number(String(k).replace(/\D/g, ''));
        if (!Number.isFinite(n) || n < 0 || n > 180 || !d.relk) return ctx.menu(s, 'Type the minutes, from 0 to 180, then pound.', { numDigits: 3, finishOnKey: '#', timeout: 8 });
        await putDraft(s, { ...d, rel: { z: REL[d.relk].z, min: REL[d.relk].sign * n }, time: undefined });
        return askDays(s, ctx);
      }
      case 'mnadays': {
        const days = DAYS[k];
        if (!days) return askDays(s, ctx);
        await putDraft(s, { ...d, days });
        return ctx.menu({ ...s, s: 'mnaph' }, `${d.kind === 'chat' ? 'The organizer\'s' : 'Its'} phone number: type 10 digits. If there is none, press star.`, { numDigits: 10, timeout: 12 });
      }
      default: return back();
    }
  }
  function askDays(s, ctx) { return ctx.menu({ ...s, s: 'mnadays' }, 'Which days? Every day, 1. Weekdays only, 2. Shabbos and Yom Tov only, 3. Sundays only, 4.'); }
  async function addPhone(s, k, ctx) {
    const d = await draft(s);
    const phone = k === '*' ? '' : usNum(k);
    if (k !== '*' && (!phone || decency.badNumber(phone))) return ctx.menu(s, 'That is not a phone number I can use. Type 10 digits, or press star for none.', { numDigits: 10, timeout: 12 });
    await putDraft(s, { ...d, phone });
    return ctx.menu({ ...s, s: 'mnawhere' }, 'Say where exactly it is, like the address, or Terminal 4 near gate B, or the second floor lobby. To skip, press 2.', SAYP);
  }
  async function addWhere(s, speech, k, ctx) {
    const d = await draft(s);
    const whereSaid = k === '2' ? '' : String(speech || '').replace(/[<>]/g, '').slice(0, 100);
    const e = { ...d, where: whereSaid, lat: s.mla, lng: s.mlo, place: s.mln };
    await putDraft(s, e);
    const when = e.time ? Z.sayClock(Z.atClock({ y: 2026, m: 1, d: 1 }, e.time, 'UTC'), 'UTC') : `${Math.abs(e.rel.min)} minutes ${e.rel.min < 0 ? 'before' : 'after'} ${e.rel.z === 'neitz' ? 'sunrise' : 'shkia'}`;
    return ctx.menu({ ...s, s: 'mnaok' }, `${e.name}, ${KIND[e.kind]}. ${PRAYER[e.prayer]} at ${when}, ${DAY_SAY[e.days]}.${e.where ? ' ' + e.where + '.' : ''}${e.phone ? ' Phone ' + slowNum(e.phone) + '.' : ''} To save it, press 1. Star cancels.`);
  }
  async function addOk(s, k, ctx) {
    if (k !== '1') return prayerMenu(s, ctx, 'Not saved. ');
    const d = await draft(s);
    const e = cleanEntry({ ...d, added: now(), verified: now(), src: 'you' });
    if (!e) return prayerMenu(s, ctx, 'Something was missing, so it was not saved. ');
    const l = await list();
    l.push(e);
    await saveList(l);
    await putDraft(s, {});
    ctx.log('minyan', { step: 'added', kind: e.kind });
    return prayerMenu(s, ctx, `Saved ${e.name}. `);
  }

  // ---------- routing ----------
  async function key(s, k, speech, ctx) {
    switch (s.s) {
      case 'mn': {
        // Adding a minyan before choosing a place: pick the place first.
        if (s.ma && k === '*') return start({ ...s, ma: undefined }, ctx);
        return where(s, k, speech, ctx);
      }
      case 'mnsay': return heard(s, speech, k, ctx);
      case 'mnp': return prayerKey(s, k, ctx);
      case 'mnz': return zmanimKey(s, k, ctx);
      case 'mnr': return resultKey(s, k, ctx);
      case 'mnrep': return reportKey(s, k, ctx);
      case 'mnnewt': return newTimeKey(s, k, ctx);
      case 'mnnewap': return newAmPmKey(s, k, ctx);
      case 'mnnone': return noneKey(s, k, ctx);
      case 'mnaph': return addPhone(s, k, ctx);
      case 'mnawhere': return addWhere(s, speech, k, ctx);
      case 'mnaok': return addOk(s, k, ctx);
      default:
        if (/^mna/.test(s.s)) return addKey(s, k, speech, ctx);
        return start(s, ctx);
    }
  }
  async function render(s, opt, ctx) {
    const help = opt && opt.help ? 'Help. I find minyanim from your own minyan list, and shuls and Chabad houses nearby from Google Maps, with their phone numbers. Nothing is made up: call to confirm. ' : '';
    switch (s.s) {
      case 'mnload': return load(s, ctx);
      case 'mnweb': return webTimes(s, ctx);
      case 'mnp': return prayerMenu(s, ctx, help);
      case 'mnz': return zmanim(s, ctx, help);
      case 'mnr': { const r = await getRes(s); return r && r.items[s.mi] ? one(s, ctx, r, opt && opt.help ? ALL_KEYS : '') : prayerMenu(s, ctx, help); }
      case 'mnnone': return none(s, ctx, help);
      default: return Number.isFinite(s.mla) ? prayerMenu(s, ctx, help) : start(s, ctx, help);
    }
  }
  return { start, key, render };
}

module.exports = { createMinyanPhone, cleanEntry, timeOn, confidence, ZMANIM_LINE };
