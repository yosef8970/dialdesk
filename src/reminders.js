'use strict';
// Reminder calls: what a smartphone shows on its screen, a flip phone or a
// landline hears as a short call. Off until the owner turns them on (My
// phone, Reminders, on the website, or 5, 3, 4 by phone).
//   - reminders and alarms the owner set (once, or repeating);
//   - the calendar, birthdays and yahrzeits, and before candle lighting;
//   - a new email from people the owner chose.
// A free Cloudflare timer (src/worker-code.js) opens /shop?p=tick&r=1 every
// 10 minutes, and every minute while something is due soon. Most checks
// read one small item and stop, so they cost next to nothing.
// Each call is about 2 cents. No answer: it rings once more. Never on
// Shabbos or Yom Tov. The call only speaks; it takes no keys.
// From 11 PM to 7 AM only a time the owner set himself rings (a wake-up
// call); all the others are said earlier or at 7. It rings only the owner's
// own phones: a trusted number, or one that called and signed in.
// Logs hold no words, names or phone numbers.
const crypto = require('crypto');
const Z = require('./zmanim');
const calls = require('./alertcalls');
const decency = require('./decency');
const settingsLib = require('./settings');
const { lookupZip } = require('./zips');

const KEY = 'ph-rem';       // [{ id, t, d, h, r }]
const SET = 'remset';       // on, number, choices (kept encrypted)
const ST = 'remst';         // what was called and what was missed
const NEXT = 'remnext';     // { on, at, calc, hb, v }: when to look again
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const SOON = 10 * MIN, RECALC = 6 * HOUR, RETRY = 3 * MIN, MAIL_EVERY = 30 * MIN;
const NIGHT = 23, MORNING = 7;
const MAX_DAY = 12;
const MAXES = [10, 15, 20]; // never over calls.MAX_ALL, which counts every kind of call
const LEADS = [0, 10, 30, 60, 120];
const REPEATS = { '': 'Once', day: 'Every day', wd: 'Monday to Friday', sf: 'Sunday to Friday', week: 'Every week', month: 'Every month' };
const NYC = { lat: 40.7128, lng: -74.006 };

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const plus = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const weekday = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' });
const parts = (d) => ({ y: +d.slice(0, 4), m: +d.slice(5, 7), d: +d.slice(8, 10) });
const okDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && Number.isFinite(Date.parse(d + 'T00:00:00Z')) && iso(Date.parse(d + 'T00:00:00Z')) === d;
const okTime = (h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''));
const dot = (t) => String(t).replace(/[.\s]+$/, '');
const list = async (store, key) => { const l = await store.get(key).catch(() => null); return Array.isArray(l) ? l.filter((x) => x && x.id) : []; };

// The moment of a clock time on a day, where the owner lives.
function at(d, h, tz) {
  const want = Date.parse(`${d}T${h}:00Z`);
  let t = want;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const off = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - want;
    if (!off) break;
    t -= off;
  }
  return t;
}
const dayOf = (ms, tz) => { const d = Z.localDay(ms, tz); return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; };

async function place(store) {
  const st = settingsLib.clean((await store.get('settings').catch(() => null)) || {});
  const z = st.homeZip && lookupZip(st.homeZip);
  const home = z ? { lat: z.lat, lng: z.lon } : NYC;
  return { home, tz: Z.tzOf(home.lat, home.lng) };
}
async function settings(store) {
  const v = (store && await store.get(SET).catch(() => null)) || {};
  const num = (n) => (/^\+1\d{10}$/.test(n || '') ? n : '');
  return {
    on: v.on === true, to: num(v.to), from: num(v.from), mine: num(v.mine),
    lead: LEADS.includes(v.lead) ? v.lead : 30,
    cal: v.cal !== false, days: v.days !== false,
    shab: [0, 2, 3].includes(v.shab) ? v.shab : 0,
    max: MAXES.includes(v.max) ? v.max : 20,
    mail: (Array.isArray(v.mail) ? v.mail : []).filter((x) => x && x.e && x.n).slice(0, 5),
    t: Number(v.t) || 0,
  };
}
async function save(store, s, now = Date.now()) {
  // Turned on just now: what was due before that does not ring late.
  if (s.on && !(await settings(store)).on) await store.set(ST, { ...((await store.get(ST)) || {}), last: now, open: [] });
  await store.set(SET, { on: !!s.on, to: s.to || '', from: s.from || '', mine: s.mine || '', lead: s.lead, cal: !!s.cal, days: !!s.days, shab: s.shab, max: s.max, mail: s.mail || [], t: s.t || now });
  await touch(store);
}
// A phone number that may be rung, or ''.
function goodNumber(v) { const n = calls.usNumber(v); return n && !decency.badNumber(n.slice(2)) ? n : ''; }
// The owner's own phones: the trusted numbers (Security), and the one that
// signed in by phone and turned the calls on.
async function owned(store, env, set) {
  const { norm, parseAllow } = require('./security');
  const sec = (await store.get('security').catch(() => null)) || {};
  const all = [set.mine, ...(Array.isArray(sec.trusted) ? sec.trusted : []), ...parseAllow(env || '')];
  return [...new Set(all.map((x) => goodNumber(norm(x))).filter(Boolean))];
}
const NOT_MINE = 'Dialjet rings only your own phone. Call Dialjet from that phone, press 5, 3, 4, then 3, or add it to your trusted numbers on the Security page.';
// Something changed: look again at the next check.
async function touch(store) {
  const n = (await store.get(NEXT).catch(() => null)) || {};
  await store.set(NEXT, { ...n, on: 1, at: 0, v: crypto.randomBytes(4).toString('hex') }).catch(() => {});
}

// ---------- birthdays and yahrzeits ----------
// { id, n, k: b birthday | a anniversary | y yahrzeit, c: h | e, d, night }
function nextSpecial(x, today) {
  const { HDate, HebrewCalendar } = require('@hebcal/core');
  const p = parts(x.d);
  if (x.c === 'h') {
    const was = new HDate(new HDate(new Date(p.y, p.m - 1, p.d)).abs() + (x.night ? 1 : 0));
    const t = parts(today);
    const y = new HDate(new Date(t.y, t.m - 1, t.d)).getFullYear();
    for (const hy of [y, y + 1, y + 2]) {
      const h = x.k === 'y' ? HebrewCalendar.getYahrzeit(hy, was) : HebrewCalendar.getBirthdayOrAnniversary(hy, was);
      if (!h) continue;
      const g = h.greg();
      const d = `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`;
      if (d >= today) return d;
    }
    return '';
  }
  for (const y of [+today.slice(0, 4), +today.slice(0, 4) + 1]) {
    let d = `${y}${x.d.slice(4)}`;
    if (!okDay(d)) d = `${y}-02-28`;
    if (d >= today && d > x.d) return d;
  }
  return '';
}
const KIND = { b: 'birthday', a: 'anniversary', y: 'yahrzeit' };

// Whether a repeating reminder rings on this day.
function rings(x, d) {
  if (d < x.d || (x.u && d > x.u)) return false;
  switch (x.r || '') {
    case '': return d === x.d;
    case 'day': return true;
    case 'wd': return dow(d) >= 1 && dow(d) <= 5;
    case 'sf': return dow(d) !== 6;
    case 'week': return dow(d) === dow(x.d);
    // The 31st rings on the last day of a shorter month.
    case 'month': { const last = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate(); return +d.slice(8) === Math.min(+x.d.slice(8), last); }
    // Only calendar plans repeat by the year. February 29 is the 28th in a short year.
    case 'year': return d.slice(5) === x.d.slice(5) || (x.d.endsWith('-02-29') && d.endsWith('-02-28') && !okDay(d.slice(0, 4) + '-02-29'));
    default: return false;
  }
}

// ---------- what is due between two moments ----------
// [{ key, at, by, text, own }], soonest first. `by`: too late after this.
function due({ rem = [], cal = [], days = [], set, home, tz }, from, to) {
  const out = [];
  const seen = new Map();
  const rest = (ms) => { const k = Math.floor(ms / MIN); if (!seen.has(k)) seen.set(k, calls.restDay(ms, home)); return seen.get(k); };
  const add = (key, t, by, text, own) => { if (t > from && t <= to) out.push({ key: `${key}@${t}`, at: t, by, text, own }); };
  const first = dayOf(from, tz), last = dayOf(to, tz);
  const span = []; for (let d = plus(first, -1); d <= plus(last, 4); d = plus(d, 1)) span.push(d);
  for (const x of rem) {
    if (!x.t || !okDay(x.d) || !okTime(x.h)) continue;
    for (const d of span) if (rings(x, d)) { const t = at(d, x.h, tz); if (t > from && t <= to && !rest(t)) add(x.id, t, t + HOUR, `${dot(x.t)}.`, 1); }
  }
  // A day that falls on Shabbos or Yom Tov is said on the last day before it.
  const shift = (d, t) => { for (let k = 0; k < 4; k++) { const u = k ? at(plus(d, -k), '10:00', tz) : t; if (!rest(u)) return u; } return NaN; };
  // At night: a plan before 7 is said the evening before, others at 7.
  const night = (t, own) => {
    const h = Number(new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz })) % 24, d0 = dayOf(t, tz);
    if (h >= NIGHT) return at(d0, '22:50', tz);
    if (h >= MORNING) return t;
    const seven = at(d0, '07:00', tz);
    return own && own <= seven ? at(plus(d0, -1), '21:00', tz) : seven;
  };
  const when = (t, d) => { const n = dayOf(t, tz); return n === d ? '' : plus(n, 1) === d ? 'Tomorrow, ' : `On ${weekday(d)}, `; };
  if (set.cal) {
    for (const e of cal) {
      if (!e.t || !okDay(e.d)) continue;
      for (const d of span) {
        if (!rings(e, d)) continue;
        const own = okTime(e.h) ? at(d, e.h, tz) : 0;
        const t = shift(d, own ? night(own - set.lead * MIN, own) : at(d, '09:00', tz));
        if (!(t > from && t <= to)) continue;
        const w = when(t, d);
        // A plan of every day that was moved off Shabbos: its own day says it.
        if (e.r === 'day' && dayOf(t, tz) !== d) continue;
        add(e.id, t, own || t + 10 * HOUR, `${own ? `${w ? w + 'at' : 'At'} ${Z.sayClock(own, tz)}: ` : w || 'Today: '}${dot(e.t)}.`);
      }
    }
  }
  if (set.days) {
    for (const x of days) {
      if (!x.n || !okDay(x.d)) continue;
      const d = nextSpecial(x, plus(first, -1));
      if (!d || !span.includes(d)) continue;
      // A yahrzeit begins the night before, so it is said the day before.
      const t = shift(d, at(x.k === 'y' ? plus(d, -1) : d, '09:00', tz));
      if (!(t > from && t <= to)) continue;
      add(x.id, t, t + 10 * HOUR, x.k === 'y' ? `The yahrzeit of ${dot(x.n)} is ${dayOf(t, tz) === plus(d, -1) ? 'tonight and tomorrow' : `${weekday(d)}, beginning the night before`}.` : `${when(t, d) || 'Today, '}${dot(x.n)}: ${KIND[x.k] || 'birthday'}.`);
    }
  }
  if (set.shab) {
    for (const d of span) {
      const i = Z.dayInfo(home.lat, home.lng, at(d, '12:00', tz));
      if (!Number.isFinite(i.candles) || i.shabbos || i.yomTov) continue;
      const t = i.candles - set.shab * HOUR;
      if (t > from && t <= to && !rest(t)) add('candles', t, i.candles - 80 * MIN, `Candle lighting is at ${Z.sayClock(i.candles, tz)}.`);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
async function load(store, set) {
  const [rem, cal, days, where] = await Promise.all([list(store, KEY), set.cal ? list(store, 'ph-cal') : [], set.days ? list(store, 'ph-days') : [], place(store)]);
  return { rem, cal, days, set, ...where };
}
// The moment a new reminder first rings, or why it cannot be saved.
function check(x, { home, tz }, now) {
  if (!okDay(x.d) || !okTime(x.h)) return { bad: 'Please choose a day and a time.' };
  let t = NaN;
  for (let i = 0, d = x.d < dayOf(now, tz) ? dayOf(now, tz) : x.d; i < 62; i++, d = plus(d, 1)) if (rings(x, d)) { const u = at(d, x.h, tz); if (u > now) { t = u; break; } }
  if (!Number.isFinite(t)) return { bad: 'That time already passed. Please choose a later one.' };
  if (!x.r && t - now < 11 * MIN) return { bad: 'Please choose a time at least 15 minutes from now.' };
  if ((!x.r || (x.r === 'week' && dow(x.d) === 6)) && calls.restDay(t, home)) return { bad: 'Dialjet never calls on Shabbos or Yom Tov. Please choose another time.' };
  return { at: t };
}

// ---------- the call ----------
const xml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const auth = (env) => 'Basic ' + Buffer.from(`${env.ACCOUNT_SID}:${env.AUTH_TOKEN}`).toString('base64');
const api = (env) => `https://api.twilio.com/2010-04-01/Accounts/${env.ACCOUNT_SID}`;
// The call's own number at Twilio, or '' when it could not be placed.
async function ring({ env, fetchImpl, to, from, text }) {
  const say = (t) => `<Say voice="${xml(env.DIALDESK_VOICE || 'Polly.Joanna-Neural')}">${xml(t)}</Say>`;
  const twiml = `<Response><Pause length="1"/>${say(`This is Dialjet with a reminder. ${text}`)}<Pause length="1"/>${say(`Again. ${text} Goodbye.`)}</Response>`;
  const res = await fetchImpl(`${api(env)}/Calls.json`, { method: 'POST', headers: { Authorization: auth(env), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: to, From: from, Twiml: twiml, Timeout: '30' }).toString() });
  if (!res || !res.ok) return '';
  const j = await res.json().catch(() => ({}));
  return String((j && j.sid) || 'placed');
}
async function status({ env, fetchImpl, sid }) {
  if (!/^CA[0-9a-f]{32}$/.test(sid)) return 'unknown';
  const res = await fetchImpl(`${api(env)}/Calls/${sid}.json`, { headers: { Authorization: auth(env) } });
  const j = res && res.ok ? await res.json().catch(() => ({})) : {};
  return String(j.status || 'unknown');
}
const monthKey = (ms) => `remcalls:${iso(ms).slice(0, 7)}`;
const used = async (store, t) => Number(await store.get(monthKey(t)).catch(() => 0)) || 0;

// One call now, within the limits. Returns { ok, why, sid }.
async function callNow({ env, store, set, st, fetchImpl, t, tz, text, log }) {
  if (!env.ACCOUNT_SID || !env.AUTH_TOKEN) return { why: 'no-line' };
  const day = dayOf(t, tz);
  if (st.day !== day) { st.day = day; st.n = 0; }
  if (st.n >= MAX_DAY) return { why: 'day-limit' };
  if (!set.from) {
    set.from = await calls.ourLine(env, fetchImpl).catch(() => '');
    if (!set.from) return { why: 'no-line' };
    await store.set(SET, { ...set }).catch(() => {});
  }
  // Counted first, so a slow answer never lets it go over the limit.
  if (!(await calls.take(store, t, { reminder: true, max: set.max }))) return { why: 'month-limit' };
  st.n++;
  const sid = await ring({ env, fetchImpl, to: set.to, from: set.from, text }).catch(() => '');
  log('reminder-call', { ok: !!sid });
  return { ok: !!sid, sid, why: sid ? '' : 'not-placed' };
}

// One check by the timer. Returns { r, soon }.
async function tick({ env, store, gmail = () => null, fetchImpl = fetch, now = () => Date.now(), log = () => {} }) {
  if (!store) return { r: 'off' };
  const t = now();
  const nx = await store.get(NEXT);
  if (!nx || !nx.on) return { r: 'off' };
  if (nx.at > t && t - Number(nx.calc || 0) < RECALC) {
    // Once an hour, a mark that the timer is running (shown on the page).
    if (t - Number(nx.hb || 0) > 50 * MIN) await store.set(NEXT, { ...nx, hb: t }).catch(() => {});
    return { r: 'wait', soon: nx.at - t <= SOON };
  }
  const set = await settings(store);
  if (!set.on || !set.to || !(await owned(store, env.DIALDESK_TRUSTED_CALLERS, set)).includes(set.to)) { await store.set(NEXT, { ...nx, on: 0 }); return { r: 'off' }; }
  const st = (await store.get(ST)) || {};
  const data = await load(store, set);
  const from = Math.max(Number(st.last) || t - MIN, t - 2 * HOUR);
  const miss = Array.isArray(st.miss) ? st.miss : [];
  const missed = (text) => { miss.unshift({ t: String(text).slice(0, 200), at: t }); };
  let r = 'none';
  const resting = calls.restDay(t, data.home);
  const words = [];
  const hr = Number(new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: data.tz })) % 24, dark = hr >= NIGHT || hr < MORNING;
  let mineNow = false;
  for (const x of due(data, from, t)) {
    // Each one is claimed once, even if two timers look at the same moment.
    const id = crypto.createHash('sha256').update(x.key).digest('hex').slice(0, 24);
    if (!(await store.add('remf:' + id, { t }, 3 * 24 * 3600))) continue;
    if (t > x.by || resting) { if (x.own) missed(x.text); continue; }
    // A late timer never rings at night for what the owner did not set.
    if (dark && !x.own) { missed(x.text); continue; }
    if (x.own) mineNow = true;
    words.push(x.text);
  }
  // A call that was not answered rings once more.
  const open = [];
  for (const c of Array.isArray(st.open) ? st.open : []) {
    if (t - c.at < RETRY - 5000) { open.push(c); continue; }
    const s = c.sid ? await status({ env, fetchImpl, sid: c.sid }).catch(() => 'unknown') : 'failed';
    if (/^(queued|initiated|ringing|in-progress)$/.test(s) && t - c.at < 15 * MIN) { open.push(c); continue; }
    if (!/^(no-answer|busy|failed|canceled)$/.test(s)) continue;
    if (c.again || resting || (dark && !c.own) || t - c.at > HOUR) { missed(c.text); continue; }
    if (!(await store.add('remf:' + (c.sid || crypto.createHash('sha256').update(c.at + c.text).digest('hex').slice(0, 24)), { t }, 24 * 3600))) continue;
    const out = await callNow({ env, store, set, st, fetchImpl, t, tz: data.tz, text: c.text, log });
    r = out.ok ? 'called' : out.why;
    if (out.ok) open.push({ sid: out.sid, at: t, text: c.text, again: 1, own: c.own }); else missed(c.text);
  }
  // New email from the people the owner chose, by day only.
  let mailNext = Infinity;
  if (set.mail.length) {
    const hour = Number(new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: data.tz })) % 24;
    if (hour >= 8 && hour < 22 && !resting && t - Number(st.mail || 0) >= MAIL_EVERY - 5000) {
      const g = gmail();
      st.mail = t;
      if (g) {
        try {
          const got = await g.list(`in:inbox is:unread newer_than:1d from:(${set.mail.map((x) => x.e).join(' OR ')})`);
          const old = Array.isArray(st.seen) ? st.seen : null;
          const fresh = old ? got.ids.filter((i) => !old.includes(i)).slice(0, 3) : [];
          const names = [];
          for (const i of fresh) { const m = await g.get(i); const who = set.mail.find((x) => x.e.toLowerCase() === String(m.fromAddr || '').toLowerCase()); if (who && !names.includes(who.n)) names.push(who.n); }
          st.seen = [...new Set([...got.ids, ...(old || [])])].slice(0, 60);
          if (names.length) words.push(`You have a new email from ${names.join(', and from ')}. To hear it, call Dialjet.`);
        } catch (e) { log('reminder-mail', { kind: e.kind || 'error' }); }
      }
    }
    mailNext = Math.max(t + MIN, Number(st.mail || t) + MAIL_EVERY);
  }
  if (words.length) {
    const text = words.length === 1 ? words[0] : words.slice(0, 5).map((w, i) => `${i + 1}. ${w}`).join(' ') + (words.length > 5 ? ` And ${words.length - 5} more. Call Dialjet to hear your reminders.` : '');
    const out = await callNow({ env, store, set, st, fetchImpl, t, tz: data.tz, text, log });
    r = out.ok ? 'called' : out.why;
    if (out.ok || out.why === 'not-placed') open.push({ sid: out.sid || '', at: t, text: text.slice(0, 600), own: mineNow ? 1 : 0 }); else words.forEach(missed);
  }
  const later = due(data, t, t + RECALC)[0];
  const next = Math.min(later ? later.at : Infinity, ...open.map((c) => Math.max(t + MIN, c.at + RETRY)), mailNext, t + RECALC);
  await store.set(ST, { ...st, last: t, open: open.slice(-5), miss: miss.slice(0, 8) });
  // Changed on the website or by phone meanwhile: look again next time.
  const v = (await store.get(NEXT)) || {};
  await store.set(NEXT, { on: 1, at: v.v !== nx.v ? 0 : next, calc: t, hb: t, v: v.v });
  return { r, soon: next - t <= SOON };
}
// Reminders that rang with no answer, or could not ring.
async function missedList(store) { const s = (await store.get(ST).catch(() => null)) || {}; return Array.isArray(s.miss) ? s.miss.filter((x) => x && x.t) : []; }
async function clearMissed(store) { const s = await store.get(ST).catch(() => null); if (s && Array.isArray(s.miss) && s.miss.length) await store.set(ST, { ...s, miss: [] }).catch(() => {}); }
// What is coming, for the lists: [{ x, at }], soonest first.
function upcoming(rem, where, now) {
  return rem.map((x) => ({ x, at: (check({ ...x, r: x.r || '' }, where, now - 12 * MIN) || {}).at })).filter((y) => y.at > now).sort((a, b) => a.at - b.at);
}
async function test({ env, store, fetchImpl, now, log = () => {} }) {
  const set = await settings(store);
  if (set.to && !(await owned(store, env.DIALDESK_TRUSTED_CALLERS, set)).includes(set.to)) return NOT_MINE;
  if (!set.on || !set.to) return 'Please turn on reminder calls and save your phone number first.';
  const t = now();
  const { home, tz } = await place(store);
  if (calls.restDay(t, home)) return 'Dialjet never calls on Shabbos or Yom Tov.';
  const st = (await store.get(ST)) || {};
  const out = await callNow({ env, store, set, st, fetchImpl, t, tz, text: 'This is a test. Your reminder calls are working.', log });
  await store.set(ST, st);
  return out.ok ? 'Your phone should ring in a few seconds.' : /limit/.test(out.why) ? 'You reached the most calls you allow.' : 'The call could not be placed right now. Please try again in a minute.';
}
module.exports = { KEY, SET, ST, NEXT, MAXES, LEADS, REPEATS, KIND, settings, save, touch, goodNumber, owned, NOT_MINE, nextSpecial, rings, due, check, place, at, dayOf, plus, tick, test, used, missedList, clearMissed, upcoming, okDay, okTime };
