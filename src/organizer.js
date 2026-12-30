'use strict';
// The owner's calendar, to-do list, notes and contacts by phone (MENUS.md:
// 5, then 3, 4 or 5; and 4, 4, then 3), with reminder calls (5, 3, 4). The
// same saved things as My phone
// on the website (src/shop/myphone.js), which also does every save, so both
// sides keep the same rules. A new one is read back and saved only after 1.
// What is said here is never put in a web address or a log.
const { act } = require('./shop/myphone');
const settingsLib = require('./settings');
const { lookupZip } = require('./zips');
const Z = require('./zmanim');
const decency = require('./decency');
const heard = require('./heard');
const calls = require('./alertcalls');
const R = require('./reminders');
const totp = require('./totp');

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth', 'twenty first', 'twenty second', 'twenty third', 'twenty fourth', 'twenty fifth', 'twenty sixth', 'twenty seventh', 'twenty eighth', 'twenty ninth', 'thirtieth', 'thirty first'];
const NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const at0 = (d) => Date.parse(d + 'T00:00:00Z');
const plus = (d, n) => iso(at0(d) + n * 86400000);
const tidy = (t) => String(t || '').replace(/[’‘]/g, "'").replace(/\b([ap])\.? ?m\b\.?/gi, '$1m').replace(/[.?!,;]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();

// A day said in words, as YYYY-MM-DD, and the sentence without it.
function takeDay(text, today, { ahead = false } = {}) {
  let t = ` ${text} `;
  const cut = (m) => { t = t.replace(m[0], ' '); };
  const on = '(?: (?:for|on|this|coming))*';
  let m;
  if ((m = new RegExp(`${on} (?:the )?day after tomorrow(?= )`, 'i').exec(t))) { cut(m); return { d: plus(today, 2), rest: t.trim() }; }
  if ((m = new RegExp(`${on} (today|tonight|tomorrow)(?= )`, 'i').exec(t))) { cut(m); return { d: plus(today, /tomorrow/i.test(m[1]) ? 1 : 0), rest: t.trim(), night: /tonight/i.test(m[1]) }; }
  const date = (mo, dy) => {
    if (!(mo >= 0 && mo < 12 && dy >= 1 && dy <= 31)) return '';
    for (const y of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) {
      const x = new Date(Date.UTC(y, mo, dy));
      if (x.getUTCMonth() === mo && iso(x.getTime()) >= today) return iso(x.getTime());
    }
    return '';
  };
  const ordN = `(\\d{1,2})(?:st|nd|rd|th)?|(${[...ORD].reverse().join('|')})`;
  const nOf = (a, b) => (a ? Number(a) : ORD.indexOf(String(b).toLowerCase().replace('-', ' ')) + 1);
  const wd = `(?: (?:next|this|${DAYS.join('|')}))*`;
  if ((m = new RegExp(`${on}${wd} (${MONTHS.join('|')}) (?:the )?(?:${ordN})(?= )`, 'i').exec(t))) {
    const d = date(MONTHS.indexOf(m[1].toLowerCase()), nOf(m[2], m[3]));
    if (d) { cut(m); return { d, rest: t.trim() }; }
  }
  if ((m = new RegExp(`${on}${wd} the (?:(\\d{1,2})(?:st|nd|rd|th)|(${[...ORD].reverse().join('|')}))(?= )`, 'i').exec(t))) {
    const n = nOf(m[1], m[2]);
    const mo = Number(today.slice(5, 7)) - 1;
    for (let i = 0; i < 3; i++) {
      const x = new Date(Date.UTC(Number(today.slice(0, 4)), mo + i, n));
      if (x.getUTCDate() === n && iso(x.getTime()) >= today) { cut(m); return { d: iso(x.getTime()), rest: t.trim() }; }
    }
  }
  // "Shabbos guests Friday": the plain day wins.
  const wday = (names) => new RegExp(`${on}(?: (next))? (${names})(?= )`, 'i').exec(t);
  if ((m = wday(DAYS.join('|')) || wday('motzei shabbos|shabbos|shabbat'))) {
    const w = /shabb/i.test(m[2]) ? 6 : DAYS.indexOf(m[2].toLowerCase());
    let n = (w - new Date(at0(today)).getUTCDay() + 7) % 7;
    if (!n && (ahead || m[1])) n = 7;
    cut(m);
    return { d: plus(today, n), rest: t.trim(), night: /motzei/i.test(m[2]) };
  }
  return { d: '', rest: t.trim() };
}
// A time said in words, as HH:MM. With no A M or P M: 7 to 11 is the
// morning and the rest the afternoon; it is always read back.
function takeTime(text, night = false) {
  let t = ` ${text} `;
  let m;
  if ((m = / (?:at |around )?(noon|midnight)(?= )/i.exec(t))) return { h: /noon/i.test(m[1]) ? '12:00' : '00:00', rest: t.replace(m[0], ' ').trim() };
  t = t.replace(new RegExp(` (${NUM.join('|')})( thirty| fifteen| forty[ -]five)?(?= (?:am|pm|o'?clock)\\b)|(?<= at) (${NUM.join('|')})( thirty| fifteen| forty[ -]five)?(?= )`, 'gi'), (_, a, b, c, d) => {
    const mm = String(b || d || '').trim().toLowerCase();
    return ` ${NUM.indexOf((a || c).toLowerCase()) + 1}${mm ? ':' + (mm === 'thirty' ? '30' : mm === 'fifteen' ? '15' : '45') : ''}`;
  });
  m = / (?:at |around )?(\d{1,2}):(\d{2}) ?(am|pm)?(?= )/i.exec(t) || / (?:at |around )?(\d{1,2})() ?(am|pm|o'?clock)(?= )/i.exec(t) || / (?:at|around) (\d{1,2})()()(?= )/i.exec(t);
  if (!m) return { h: '', rest: String(text).trim() };
  let rest = t.replace(m[0], ' ');
  const part = / (?:in the |at )(morning|afternoon|evening|night)(?= )/i.exec(rest);
  if (part) rest = rest.replace(part[0], ' ');
  let h = Number(m[1]); const mi = Number(m[2] || 0);
  if (h > 23 || mi > 59) return { h: '', rest: String(text).trim() };
  const ap = /^[ap]m$/i.test(m[3] || '') ? m[3].toLowerCase() : part ? (/morning/i.test(part[1]) ? 'am' : 'pm') : night ? 'pm' : '';
  if (h <= 12) {
    if (ap === 'am') h %= 12; else if (ap === 'pm') h = (h % 12) + 12; else if (h < 7 || h === 12) h = (h % 12) + 12;
  }
  return { h: `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`, rest: rest.replace(/\s+/g, ' ').trim() };
}
const title = (t) => {
  const x = String(t).replace(/\s+/g, ' ').trim().replace(/^(?:(?:please|add|put|save|i have|there is|theres|there's|for|on|at|that|an?|the)\s+)+/i, '').replace(/(?:\s+(?:for|on|at|to|in|and|is))+$/i, '').trim();
  return x ? x.charAt(0).toUpperCase() + x.slice(1) : '';
};
function eventOf(text, today) {
  const a = takeDay(tidy(text), today, { ahead: true });
  const b = takeTime(a.rest, a.night);
  return { d: a.d, h: b.h, t: title(b.rest).slice(0, 100) };
}

// "Call the school tomorrow at 3", "every Tuesday at 8", "in 2 hours":
// { t, d, h, r }. now: { d, m } the day and the minutes since midnight.
function reminderOf(text, now) {
  let s = ` ${tidy(text)} `; let r = '';
  const cut = (re, v) => { if (re.test(s)) { s = s.replace(re, ' '); if (v) r = v; return true; } return false; };
  const n1 = `(\\d{1,3}|an?|${NUM.join('|')})`;
  const rel = new RegExp(` in (?:(half an hour)|${n1}(?: and a (half))? (minutes?|hours?|days?|weeks?))(?= )`, 'i').exec(s);
  if (rel) {
    const n = rel[1] ? 30 : (/^an?$/i.test(rel[2]) ? 1 : NUM.indexOf(rel[2].toLowerCase()) + 1 || Number(rel[2])) + (rel[3] ? 0.5 : 0);
    const u = rel[1] ? 'm' : rel[4][0].toLowerCase();
    s = s.replace(rel[0], ' ');
    if (u === 'm' || u === 'h') {
      const m = now.m + Math.round(u === 'm' ? n : n * 60);
      const d = plus(now.d, Math.floor(m / 1440)), k = m % 1440;
      return { t: title(s).replace(/^To /, '').slice(0, 120), d, h: `${String(Math.floor(k / 60)).padStart(2, '0')}:${String(k % 60).padStart(2, '0')}`, r: '' };
    }
    s += ` ${new Date(at0(plus(now.d, Math.round(u === 'd' ? n : n * 7)))).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })} `;
  }
  let part = '';
  const ev = / (?:every|each) (morning|afternoon|evening|night)(?= )/i.exec(s);
  if (ev) { r = 'day'; part = ev[1]; s = s.replace(ev[0], ` in the ${ev[1]} `); }
  cut(/ (?:every ?day|each day|daily)(?= )/i, 'day');
  cut(/ (?:every week ?day|on week ?days|monday (?:to|through) friday)(?= )/i, 'wd');
  cut(/ sunday (?:to|through) friday(?= )/i, 'sf');
  if (cut(new RegExp(` (?:every|each) (?=(?:${DAYS.join('|')}) )`, 'i'), 'week')) s = s.replace(/^ /, ' on ');
  cut(/ (?:every|each) week(?= )/i, 'week');
  cut(/ (?:every|each) month(?= )/i, 'month');
  const a = takeDay(s.replace(/\s+/g, ' ').trim(), now.d);
  const b = takeTime(a.rest, a.night);
  let h = b.h, d = a.d, rest = b.rest;
  // "Every morning" with no time is asked for; "tonight" too.
  rest = ` ${rest} `.replace(/ (?:in the |at )?(?:morning|afternoon|evening|night)(?= )/i, part || a.d || h ? ' ' : '$&');
  const late = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3)) <= now.m;
  // "At 5" with no A M or P M is the next 5 o'clock that comes.
  if (h && !d) d = late(h) ? plus(now.d, 1) : now.d;
  // "Monday at 9", said on a Monday at 10, is next Monday.
  else if (h && !r && d === now.d && late(h) && !/\b(?:today|tonight)\b/i.test(s) && new RegExp(`\\b(?:${DAYS.join('|')})\\b`, 'i').test(s)) d = plus(d, 7);
  else if (h && r === 'week' && d === now.d && late(h)) d = plus(d, 7);
  return { t: title(rest).replace(/^(?:To|About) /i, '').replace(/^./, (c) => c.toUpperCase()).slice(0, 120), d: d || (r ? now.d : ''), h, r };
}

// The question without "hi", "please" and "thank you" around it.
const HI = /^(?:(?:please|hi|hello|hey|um+|uh+|so|ok|okay|well|yes|listen|quick(?:ly)?|excuse me|can you|could you|would you|will you|do you know|can you tell me|tell me|i want(?:ed)? to know|i(?:'d| would) like to know|i need to know|i need you to|i want you to)\b[,.!]*\s+)+/i;
const BYE = /(?:(?<!\b(?:say|write|a|the|to)\s*)[\s,]*\b(?:please|thanks|thank you|thank you very much|for me|if you can)|[\s?.!,])+$/i;
const plain = (t) => { const s = String(t || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim(); return s.replace(BYE, '').replace(HI, '').trim() || s; };

// What a sentence asks for, or null when it is not about these.
function understand(speech, today) {
  const said = tidy(plain(speech)).replace(/\bto-do(s?)\b/gi, 'to do$1').replace(/^(?:please|can you|could you|i want to|i would like to|i need to)\s+/i, '');
  const t = said.toLowerCase().replace(/'/g, '');
  let m;
  // Reminders and wake-up calls
  if ((m = /^(?:set (?:up )?an? )?(?:reminder|remind me)(?: call)?(?: (?:to|about|that|for))?\b\s*(.*)$/i.exec(said)) || (m = /^(?:set|add|make|create|give me|new)(?: me)? (?:an? )?(?:new )?reminder(?: call)?(?: (?:to|about|that|for))?\b\s*(.*)$/i.exec(said))) return { k: 'r', add: m[1] };
  if ((m = /^(?:wake me(?: up)?|(?:set (?:up )?an? |i need an? |give me an? )?(?:alarm(?: clock)?|wake[ -]?up call))(?: (?:for))?\b\s*(.*)$/i.exec(said))) return { k: 'r', wake: 1, add: m[1] };
  if (/^(?:(?:whats|what are|read|hear|open|check|list|show|do i have any|turn on|turn off|remove|delete|cancel|change)(?: me)? )?(?:all )?(?:my |the )?(?:reminders?|reminder calls?|alarms?|wake[ -]?up calls?)$/.test(t)) return { k: 'r' };
  // Login codes, only when the owner turned them on
  if ((m = /^(?:(?:whats|what is|tell me|read|hear|get|give me|i need)(?: me)? )?(?:my |the |a )?(?:login|log in|sign in|authenticator|two[ -]?step|2[ -]?step|two[ -]?factor|2[ -]?factor)(?: login| verification)? codes?(?: (?:for|of|from) (.+))?$/.exec(t)) || (m = /^(?:(?:whats|what is|tell me|read|hear|get|give me|i need)(?: me)? )?(?:my |the )?((?!(?:how|why|when|where|which|who|what|area|zip|a|send|make|create|can|do|is)\b)\S+(?: \S+){0,2}?) (?:login|log in|sign in|authenticator) code$/.exec(t))) return { k: 'a', name: m[1] || '' };
  // Notes
  if ((m = /^(?:take|make|add|save|write|new|leave)(?: down)?(?: me)? ?(?:an? |a new )?note\b(?: that says| that| saying| to self)?\s*(.*)$/i.exec(said))) return { k: 'n', add: m[1] };
  if ((m = /^write (?:it )?down(?: that|:)?\s+(.+)$/i.exec(said))) return { k: 'n', add: m[1] };
  if ((m = /\bmy notes? (?:about|on|for|with|called) (.+)$/.exec(t))) return { k: 'n', find: m[1] };
  if (/^(?:(?:read|hear|open|check|play|what are|whats in|list)(?: me)? )?(?:all )?my notes?$/.test(t)) return { k: 'n' };
  // To do
  if ((m = /^(?:add|put|save)\s+(.+?)\s+(?:to|on|in) (?:my |the )?to do(?:s| list)?$/i.exec(said))) return { k: 't', add: m[1] };
  if ((m = /^(?:add|put) (?:to|on) (?:my |the )?to do(?:s| list)?(?: to|:)?\s+(.+)$/i.exec(said))) return { k: 't', add: m[1] };
  if (/^(?:add|put) (?:something )?(?:to|on) (?:my |the )?to do(?:s| list)?$/.test(t)) return { k: 't', add: '' };
  if (/\b(?:my|the) to dos?(?: list)?\b|\bto do list\b/.test(t)) return { k: 't' };
  // Calendar
  if ((m = /^(?:add|put|save)\s+(.+?)\s+(?:to|on|in|into) my (?:calendar|schedule)\b(.*)$/i.exec(said))) return { k: 'c', add: `${m[1]} ${m[2]}` };
  if ((m = /^(?:add|put|save)\s+(?:something )?(?:to|on|in) my (?:calendar|schedule)\b(.*)$/i.exec(said))) return { k: 'c', add: m[1] };
  if ((m = /^(?:add|save|new)\s+(?:an? )?(?:new )?appointment\b(.*)$/i.exec(said))) return { k: 'c', add: m[1].trim() ? `Appointment ${m[1]}` : '' };
  if ((m = /^when(?: is|s) my (.*?) ?appointment$/.exec(t)) && !/^next$|^$/.test(m[1])) return { k: 'c', find: m[1] };
  const day = takeDay(t, today);
  const left = day.rest.replace(/\s+/g, ' ');
  if (/^(?:(?:whats|what is|read|hear|open|check|show|play|when is|whens|do i have any)(?: me)? )?(?:on )?my (?:calendar|schedule|next appointment|appointments?)$/.test(left)) return { k: 'c', d: day.d };
  if (day.d && /^(?:what do i have|what am i doing|do i have (?:anything|any appointments|an appointment|any plans)|whats on|what is on|what (?:appointments|plans|meetings) do i have|what are my (?:plans|appointments|meetings)|(?:whats|what is|read|show|check) (?:on )?my (?:calendar|schedule|plans)(?: for)?)(?: (?:planned|scheduled|going on|to do))?(?: on)?$/.test(left)) return { k: 'c', d: day.d };
  // A saved person's phone number
  if ((m = /^(?:whats|what is|tell me|give me|find|get)?(?: me)? ?(?:the )?(?:phone |cell |home |telephone |mobile )?number (?:of|for) (.+)$/.exec(t)) || (m = /^(?:whats|what is|tell me|give me|find|get|look up|do you have|do i have|can i have|can i get|im looking for|i need)(?: me)? (.+?) (?:phone |cell |home |telephone |mobile )?number$/.exec(t)) || (m = /^((?!(?:my|your|the|a|an|this|what|which|wrong|how|why)\b)[a-z]+ [a-z]+) (?:phone|cell|home|telephone|mobile) number$/.exec(t))) return { k: 'w', name: m[1] };
  return null;
}

function createOrganizer({ store, now, menu, today, book, trusted = async () => false, log = () => {} }) {
  const SAY = { input: 'dtmf speech', timeout: 8, speechTimeout: 3 };
  const NO = 'That key is not an option. ';
  const PEND = (s) => 'ob:' + s.c;
  const list = async (key) => { const l = store ? await store.get(key) : null; return Array.isArray(l) ? l.filter((x) => x && x.id) : []; };
  const noteRows = async () => (await list('ph-notes')).filter((x) => x.t);
  const save = (a, p) => act(a, p, { store, now, log });
  const pend = async (s) => (await store.get(PEND(s)).catch(() => null)) || {};
  const at = (s, k, more = {}) => ({ ...s, s: k, op: undefined, oi: undefined, od: undefined, ...more });
  // The same day as the website: by the home ZIP code.
  async function dayNow() {
    const st = settingsLib.clean((await store.get('settings').catch(() => null)) || {});
    const z = (st.homeZip && lookupZip(st.homeZip)) || { lat: 40.7128, lon: -74.006 };
    const d = Z.localDay(now(), Z.tzOf(z.lat, z.lon));
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const sayDay = (d, t) => (d === t ? 'today' : d === plus(t, 1) ? 'tomorrow' : new Date(at0(d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', ...(d.slice(0, 4) !== t.slice(0, 4) && at0(d) - at0(t) > 300 * 86400000 ? { year: 'numeric' } : {}) }));
  const sayTime = (h) => { const [a, b] = h.split(':').map(Number); return `${a % 12 || 12}${b ? ':' + String(b).padStart(2, '0') : ''} ${a < 12 ? 'A M' : 'P M'}`; };
  const dot = (t) => String(t).replace(/[.\s]+$/, '');
  const one = (e) => `${dot(e.t)}${e.h ? ' at ' + sayTime(e.h) : ''}`;
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const order = (a, b) => (a.d + a.h < b.d + b.h ? -1 : 1);
  // A plan that repeats is listed once, on the next day it comes out.
  const events = async (on = '') => {
    const t = on || await dayNow();
    const nextDay = (e) => { if (!e.r || e.d >= t) return e.d; for (let i = 0; i < 367; i++) if (R.rings(e, plus(t, i))) return plus(t, i); return e.d; };
    return (await list('ph-cal')).filter((e) => e.d && e.t).map((e) => ({ ...e, d: nextDay(e), h: e.h || '' })).sort(order);
  };
  const numbered = (rows, p, what) => { const show = rows.slice(p * 8, p * 8 + 8); return `${show.map((x, i) => `${i + 1}. ${dot(x)}.`).join(' ')}${what}${rows.length > (p + 1) * 8 ? ' For more, press 9.' : ''} To go back, press star.`; };
  const pick = (s, k, rows) => (/^[1-8]$/.test(k) ? rows[(s.op || 0) * 8 + Number(k) - 1] : undefined);
  const nextPage = (s, rows) => (rows.length > ((s.op || 0) + 1) * 8 ? (s.op || 0) + 1 : 0);

  // ---------- calendar ----------
  async function calendar(s, pre = '') {
    const t = await dayNow();
    const all = (await events()).filter((e) => e.d >= t);
    const td = all.filter((e) => e.d === t);
    const next = all.filter((e) => e.d > t).slice(0, td.length ? 2 : 3);
    const say = `${td.length ? `Today: ${td.slice(0, 6).map(one).join('. ')}.` : 'Nothing today.'}${next.map((e) => ` ${cap(sayDay(e.d, t))}: ${one(e)}.`).join('')}`;
    return menu(at(s, 'obc'), `${pre}Your calendar. ${say} To hear another day, press 1. To add something, press 2. To remove something, press 3. For reminder calls, press 4. To go back, press star.`);
  }
  async function readDay(s, d, pre = '') {
    const t = await dayNow();
    const l = (await events(d)).filter((e) => e.d === d);
    return calendarKeys(s, `${pre}${cap(sayDay(d, t))}: ${l.length ? l.slice(0, 10).map(one).join('. ') : 'nothing on your calendar'}.`, d);
  }
  const calendarKeys = (s, say, d) => menu(at(s, 'obh', { od: d }), `${say} To hear another day, press 1. To add something, press 2. To go back, press star.`);
  const askDay = (s, add, pre = '') => menu(at(s, 'obd', { oa: add ? 1 : undefined }), `${pre}Which day? Say it like Tuesday, or January 5. To go back, press star.`, SAY);
  async function removeList(s, pre = '') {
    const t = await dayNow();
    const l = (await events()).filter((e) => e.d >= t);
    if (!l.length) return calendar(s, `${pre}There is nothing to remove. `);
    return menu({ ...s, s: 'obr' }, `${pre}What should I remove? ${numbered(l.map((e) => `${one(e)}, ${sayDay(e.d, t)}`), s.op || 0, ' Press its number.')}`);
  }
  // ---------- saying a new one ----------
  const ASK = {
    c: 'Say what it is, the day and the time, like dentist, Tuesday at 3. To go back, press star.',
    t: 'Say what you have to do, like call the school. To go back, press star.',
    r: 'What should I remind you, and when? Say it like, call the school, tomorrow at 3. To go back, press star.',
    n: 'Say your note, up to a minute or so. To go back, press star.',
  };
  const home = (s, k, pre = '') => (k === 'r' ? reminders(s, pre) : k === 'c' ? calendar(s, pre) : k === 't' ? todo(s, pre) : notes(s, pre));
  // ---------- reminders (src/reminders.js) ----------
  async function clockNow() { const w = await R.place(store); const d = await dayNow(); return { d, m: Math.floor((now() - R.at(d, '00:00', w.tz)) / 60000), w }; }
  const REP = { day: 'every day', wd: 'Monday to Friday', sf: 'Sunday to Friday', week: 'every week', month: 'every month' };
  async function reminders(s, pre = '') {
    const [set, l, w, t, miss] = await Promise.all([R.settings(store), list(R.KEY), R.place(store), dayNow(), R.missedList(store)]);
    const up = R.upcoming(l, w, now());
    // The ones that were missed are said once.
    if (miss.length) await R.clearMissed(store);
    const say = `${miss.length ? `You may have missed: ${miss.slice(0, 4).map((x) => dot(x.t)).join('. ')}. ` : ''}${up.length ? up.slice(0, 5).map(({ x, at: a }) => { const d = R.dayOf(a, w.tz); return `${cap(x.r === 'day' ? 'every day' : sayDay(d, t))} at ${Z.sayClock(a, w.tz)}: ${dot(x.t)}.`; }).join(' ') : 'No reminders are set.'}`;
    return menu(at(s, 'oba'), `${pre}Your reminders. ${say} To add one, press 1. To remove one, press 2. ${set.on && set.to ? `Reminder calls are on, to your phone ending in ${calls.said4(set.to)}. To turn them off, press 3.` : 'Reminder calls are off. To turn them on, press 3.'} To go back, press star.`);
  }
  const askTime = (s, pre = '') => menu(at(s, 'obg'), `${pre}What time? Say it like 3 P M, or 8 30 in the morning. To go back, press star.`, SAY);
  async function remindList(s, pre = '') {
    const l = (await list(R.KEY)).filter((x) => x.t);
    if (!l.length) return reminders(s, `${pre}There is nothing to remove. `);
    return menu({ ...s, s: 'obe' }, `${pre}Which one should I remove? ${numbered(l.map((x) => `${dot(x.t)}, ${x.r ? REP[x.r] : sayDay(x.d, '2000-01-01')}, at ${sayTime(x.h)}`), s.op || 0, ' Press its number.')}`);
  }
  // The phone that is calling now is the one that rings (never a number
  // that was typed or said).
  async function callsAsk(s, from, pre = '') {
    const set = await R.settings(store);
    if (set.on && set.to) return menu(at(s, 'obz'), `${pre}To turn reminder calls off, press 1. To leave them on, press star.`);
    const mine = R.goodNumber(from);
    if (!mine) return reminders(s, `${pre}I cannot see which phone you are calling from. Please turn reminder calls on from your website, in My phone, Reminders. `);
    return menu(at(s, 'obz'), `${pre}To ring this phone, ending in ${calls.said4(mine)}, when a reminder is due, press 1. Each call costs about 2 cents. It never rings on Shabbos or Yom Tov, and at night only for a time that you set yourself. To leave it off, press star.`);
  }
  // ---------- login codes (src/totp.js) ----------
  // Off until the owner turns them on (My phone, Authenticator, Hear codes
  // by phone). Read only to a trusted number, after the confirmation PIN
  // each time; never logged. The digits are in no web address either.
  const codeRows = () => totp.phoneList(store).catch(() => []);
  const NOT_BY_PHONE = 'Login codes are not read by phone unless you turn that on, on your website, in My phone, Authenticator. ';
  async function codes(s, name = '', pre = '') {
    const l = (await codeRows()).sort((a, b) => a.n.localeCompare(b.n));
    if (!l.length) return notes(s, pre + ((await totp.isOn(store)) ? 'No login codes are saved for the phone. Add them on your website, in My phone, Authenticator. ' : NOT_BY_PHONE));
    const q = String(name).toLowerCase().trim();
    const hit = q && (l.find((x) => x.n.toLowerCase().includes(q)) || heard.matchName(q, l, (x) => x.n));
    if (hit || l.length === 1) return codeAsk(s, hit || l[0], pre);
    return menu({ ...s, s: 'obj', oi: undefined }, `${pre}Your login codes. ${numbered(l.map((x) => x.n), s.op || 0, ' Press its number.')}`);
  }
  // Key 1 here asks for the confirmation PIN first (STEP_UP, src/ivr.js).
  const codeAsk = (s, x, pre = '') => menu(at(s, 'obq', { oi: x.id, su: undefined }), `${pre}The login code for ${x.n}. To hear it, press 1. To go back, press star. Never tell a code to someone who called you.`);
  const askNew = (s, k, pre = '') => menu(at(s, 'obs', { ok: k }), pre + ASK[k], { ...SAY, long: true });
  async function heardNew(s, k, speech, wake = false) {
    const text = String(speech || '').replace(/\s+/g, ' ').trim();
    if (!text) return askNew(s, k, 'I did not catch that. ');
    if (decency.badText(text)) return home(s, k, 'I cannot save that. ');
    let p;
    if (k === 'c') {
      p = eventOf(text, await dayNow());
      if (!p.t) return askNew(s, k, 'I did not catch what it is. ');
    } else if (k === 'r') {
      const c = await clockNow();
      p = reminderOf(wake ? text.replace(/^(?:for|up)\s+/i, '') : text, c);
      // "Wake me up at 6" is 6 in the morning.
      if (wake) { p.t = 'Good morning. This is your wake-up call'; if (p.h && !/\b(pm|afternoon|evening|night)\b/i.test(tidy(text)) && Number(p.h.slice(0, 2)) >= 12) { p.h = `${String(Number(p.h.slice(0, 2)) - 12).padStart(2, '0')}${p.h.slice(2)}`; const past = Number(p.h.slice(0, 2)) * 60 + Number(p.h.slice(3)) <= c.m; if (p.d === c.d && past) p.d = plus(p.d, 1); } }
      if (!p.t) return askNew(s, k, 'I did not catch what to remind you. ');
    } else p = { t: k === 't' ? title(text).slice(0, 120) : text.slice(0, 3000) };
    await store.set(PEND(s), { k, ...p }, 900);
    if (k === 'c' && !p.d) return askDay(s, true, `${dot(p.t)}. `);
    if (k === 'r' && !p.h) return askTime(s, `${dot(p.t)}. `);
    return confirm(s);
  }
  async function confirm(s, pre = '') {
    const p = await pend(s);
    if (!p.k) return calendar(s);
    if (p.k === 'r') {
      const t = await dayNow();
      const wd = new Date(at0(p.d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' });
      const c = R.check({ ...p, id: 'x' }, await R.place(store), now());
      if (c.bad) { await store.del(PEND(s)); return askNew(s, 'r', `${dot(p.t)}, ${sayDay(p.d, t)}, at ${sayTime(p.h)}. ${c.bad} `); }
      const day = p.r === 'week' ? `every ${wd}` : p.r === 'month' ? `every month on the ${Number(p.d.slice(8))}` : p.r ? REP[p.r] : `${p.d <= plus(t, 1) ? wd + ', ' : ''}${sayDay(p.d, t)}`;
      return menu(at(s, 'obk'), `${pre}Remind you: ${dot(p.t)}, ${day}, at ${sayTime(p.h)}. To save it, press 1. To say it again, press 2. To cancel, press star.`);
    }
    // "Tuesday, tomorrow": the weekday too, so a wrong day is heard.
    const near = p.k === 'c' && p.d <= plus(await dayNow(), 1) ? new Date(at0(p.d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' }) + ', ' : '';
    const say = p.k === 'c' ? `${one({ t: p.t, h: '' })}, ${near}${sayDay(p.d, await dayNow())}${p.h ? ', at ' + sayTime(p.h) : ', with no time'}.` : `I heard: ${dot(p.t)}.`;
    return menu(at(s, 'obk'), `${pre}${say} To save it, press 1. To say it again, press 2. To cancel, press star.`);
  }
  // ---------- to do ----------
  const open = async () => (await list('ph-todo')).filter((x) => !x.done && x.t);
  async function todo(s, pre = '') {
    const l = await open();
    const say = l.length ? `${l.length} thing${l.length === 1 ? '' : 's'} to do. ${l.slice(0, 8).map((x) => dot(x.t) + '.').join(' ')}${l.length > 8 ? ` And ${l.length - 8} more.` : ''}` : 'Nothing to do.';
    return menu(at(s, 'obt'), `${pre}Your to-do list. ${say} To mark one done, press 1. To add something, press 2. To go back, press star.`);
  }
  async function doneList(s, pre = '') {
    const l = await open();
    if (!l.length) return todo(s, `${pre}There is nothing to mark. `);
    return menu({ ...s, s: 'obf' }, `${pre}Which one is done? ${numbered(l.map((x) => x.t), s.op || 0, ' Press its number.')}`);
  }
  // ---------- notes ----------
  async function notes(s, pre = '') {
    const l = await noteRows();
    return menu(at(s, 'obn'), `${pre}Your notes. ${l.length ? `You have ${l.length} note${l.length === 1 ? '' : 's'}.` : 'You have no notes.'} To hear them, press 1. To add a note, press 2. ${(await codeRows()).length ? 'For a login code, press 3. ' : ''}To go back, press star.`);
  }
  async function noteList(s, pre = '') {
    const l = await noteRows();
    if (!l.length) return notes(s, `${pre}There are no notes to hear. `);
    return menu({ ...s, s: 'obl', oi: undefined }, `${pre}Which note? ${numbered(l.map((x) => String(x.t).split(/\s+/).slice(0, 7).join(' ')), s.op || 0, ' Press its number.')}`);
  }
  async function readNote(s, id, pre = '') {
    const n = await store.get('ph-note-' + id);
    if (!n || !n.t) return noteList(s, 'That note is not there anymore. ');
    return menu({ ...s, s: 'obo', oi: id }, `${pre}${dot(String(n.t).replace(/\s*\n\s*/g, '. '))}. To hear it again, press 1. To delete it, press 2. To go back, press star.`);
  }
  // ---------- a saved person's number ----------
  const askWho = (s, pre = '') => menu(at(s, 'obw'), `${pre}Hear a phone number. Say the name of someone you saved on your website, in My phone. To go back, press star.`, SAY);
  async function whoIs(name, exact) {
    const l = (await list('ph-people')).filter((x) => x.n && x.ph);
    const n = String(name || '').toLowerCase().replace(/'s\b/g, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/^(?:my|the) /, '').trim();
    if (!n) return [];
    const words = (x) => x.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/);
    // "Avis number" is Avi's number.
    for (const q of [n, n.replace(/s$/, '')]) {
      const full = l.filter((x) => words(x.n).join(' ') === q);
      if (full.length) return full;
      const part = l.filter((x) => q.split(' ').every((w) => words(x.n).includes(w)));
      if (part.length) return part;
    }
    if (exact) return [];
    const near = heard.matchName(n, l, (x) => x.n) || heard.matchName(n.replace(/s$/, ''), l, (x) => x.n);
    return near ? [near] : [];
  }
  function sayNumber(ph) {
    const d = String(ph).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    const g = (x) => x.split('').join(' ');
    return d.length === 10 ? `${g(d.slice(0, 3))}, ${g(d.slice(3, 6))}, ${g(d.slice(6))}` : g(d);
  }
  const people = (s, l) => {
    const ok = l.slice(0, 3).filter((x) => !decency.badNumber(String(x.ph).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')));
    if (!ok.length) return askWho(s, 'I cannot read that one. ');
    return menu(at(s, 'obp', { oi: ok.map((x) => x.id).join('.') }), `${ok.map((x) => `${x.n}: ${sayNumber(x.ph)}.`).join(' ')} To hear it again, press 1. For another person, press 2. To go back, press star.`);
  };

  async function key(s, k, speech, from = '') {
    if (!store) return today(s, 'That is not set up on this line. ');
    switch (s.s) {
      case 'obc': case 'obh':
        if (k === '*') return s.s === 'obh' ? calendar(s) : today(s);
        if (k === '1') return askDay(s);
        if (k === '2') return askNew(s, 'c');
        if (k === '3' && s.s === 'obc') return removeList(at(s, 'obr'));
        if (k === '4' && s.s === 'obc') return reminders(s);
        return s.s === 'obh' ? readDay(s, s.od, NO) : calendar(s, NO);
      case 'obd': {
        if (k === '*') return calendar(s, s.oa ? 'Nothing was saved. ' : '');
        const got = takeDay(tidy(speech), await dayNow(), { ahead: !!s.oa });
        if (!got.d) return askDay(s, s.oa, 'I did not catch the day. ');
        if (!s.oa) return readDay(s, got.d);
        const p = await pend(s);
        if (!p.t) return askNew(s, 'c');
        await store.set(PEND(s), { ...p, d: got.d, h: p.h || takeTime(got.rest, got.night).h }, 900);
        return confirm(s);
      }
      case 'obr': {
        if (k === '*') return calendar(s);
        const t = await dayNow();
        const l = (await events()).filter((e) => e.d >= t);
        if (k === '9') return removeList({ ...s, op: nextPage(s, l) });
        const e = pick(s, k, l);
        if (!e) return removeList(s, NO);
        return menu({ ...s, s: 'obx', oi: e.id }, `Remove ${one(e)}, ${sayDay(e.d, t)}? To remove it, press 1. To keep it, press star.`);
      }
      case 'obx':
        if (k !== '1') return calendar(s, 'Kept. ');
        await save('pheventdel', { id: s.oi });
        return calendar(s, 'Removed. ');
      case 'obs':
        if (k === '*') return home(s, s.ok, 'Nothing was saved. ');
        return heardNew(s, s.ok || 'n', speech);
      case 'obk': {
        const p = await pend(s);
        if (!p.k) return calendar(s);
        if (k === '2') return askNew(s, p.k);
        if (k === '*') { await store.del(PEND(s)); return home(s, p.k, 'Nothing was saved. '); }
        if (k !== '1') return confirm(s, NO);
        const r = await save(p.k === 'r' ? 'phrem' : p.k === 'c' ? 'phevent' : p.k === 't' ? 'phtodo' : 'phnote', p.k === 'r' ? { t: p.t, d: p.d, h: p.h, r: p.r } : p.k === 'c' ? p : p.k === 't' ? { t: p.t } : { text: p.t });
        await store.del(PEND(s));
        if (p.k === 'r' && /^Saved/.test(r) && !/will ring/.test(r)) { log('organizer', { step: 'save', kind: 'r', ok: true }); return callsAsk(s, from, 'Saved. Reminder calls are off, so your phone will not ring yet. '); }
        log('organizer', { step: 'save', kind: p.k, ok: /^(Added|Saved)/.test(r) });
        return home(s, p.k, /^(Added|Saved)/.test(r) ? 'Saved. ' : `Not saved. ${r} `);
      }
      case 'obt':
        if (k === '*') return today(s);
        if (k === '1') return doneList(at(s, 'obf'));
        if (k === '2') return askNew(s, 't');
        return todo(s, NO);
      case 'obf': {
        if (k === '*') return todo(s);
        const l = await open();
        if (k === '9') return doneList({ ...s, op: nextPage(s, l) });
        const x = pick(s, k, l);
        if (!x) return doneList(s, NO);
        await save('phtododone', { id: x.id });
        return todo(s, `${dot(x.t)}: done. `);
      }
      case 'obn':
        if (k === '*') return today(s);
        if (k === '1') return noteList(at(s, 'obl'));
        if (k === '2') return askNew(s, 'n');
        if (k === '3' && (await codeRows()).length) return codes(at(s, 'obj'));
        return notes(s, NO);
      case 'obl': {
        if (k === '*') return notes(s);
        const l = await noteRows();
        if (k === '9') return noteList({ ...s, op: nextPage(s, l) });
        const x = pick(s, k, l);
        return x ? readNote(s, x.id) : noteList(s, NO);
      }
      case 'obo':
        if (k === '*') return noteList(s);
        if (k === '2') return menu({ ...s, s: 'oby' }, 'Delete this note? To delete it, press 1. To keep it, press star.');
        return readNote(s, s.oi, k === '1' ? '' : NO);
      case 'oby':
        if (k !== '1') return readNote(s, s.oi, 'Kept. ');
        await save('phnotedel', { id: s.oi });
        return notes(s, 'Deleted. ');
      case 'obw': {
        if (k === '*') return book(s);
        if (!speech) return askWho(s, NO);
        const l = await whoIs(speech);
        return l.length ? people(s, l) : askWho(s, 'I did not find that name with a phone number. ');
      }
      case 'obp':
        if (k === '*') return book(s);
        if (k === '2') return askWho(s);
        if (k === '1') return render(s);
        return askWho(s, NO);
      case 'oba':
        if (k === '*') return calendar(s);
        if (k === '1') return askNew(s, 'r');
        if (k === '2') return remindList(at(s, 'obe'));
        if (k === '3') return callsAsk(s, from);
        return reminders(s, NO);
      case 'obg': {
        if (k === '*') { await store.del(PEND(s)); return reminders(s, 'Nothing was saved. '); }
        const p = await pend(s);
        if (!p.t) return askNew(s, 'r');
        const c = await clockNow();
        const g = reminderOf(/\b(at|noon|midnight)\b/i.test(speech) ? speech : `at ${speech}`, c);
        if (!g.h) return askTime(s, 'I did not catch the time. ');
        await store.set(PEND(s), { ...p, h: g.h, d: p.d && (p.d !== c.d || p.r) ? p.d : g.d }, 900);
        return confirm(s);
      }
      case 'obe': {
        if (k === '*') return reminders(s);
        const l = (await list(R.KEY)).filter((x) => x.t);
        if (k === '9') return remindList({ ...s, op: nextPage(s, l) });
        const x = pick(s, k, l);
        return x ? menu({ ...s, s: 'obi', oi: x.id }, `Remove the reminder: ${dot(x.t)}? To remove it, press 1. To keep it, press star.`) : remindList(s, NO);
      }
      case 'obi':
        if (k !== '1') return reminders(s, 'Kept. ');
        await save('phremdel', { id: s.oi });
        return reminders(s, 'Removed. ');
      case 'obj': {
        if (k === '*') return notes(s);
        const l = (await codeRows()).sort((a, b) => a.n.localeCompare(b.n));
        if (k === '9') return codes({ ...s, op: nextPage(s, l) });
        const x = pick(s, k, l);
        return x ? codeAsk(s, x) : codes(s, speech, speech ? '' : NO);
      }
      case 'obq': {
        if (k === '*') return codes(at(s, 'obj'));
        const x = (await codeRows()).find((y) => y.id === s.oi);
        if (!x) return codes(at(s, 'obj'));
        if (k !== '1') return codeAsk(s, x, NO);
        if (!(await trusted(from))) return notes(s, 'Login codes are read only to your trusted numbers. Add this phone on your website, on the Security page. ');
        // Close to its end, the next code is read: there is time to type it.
        const p = (x.p || 30) * 1000, left = p - (now() % p);
        const c = totp.code(x, left < 14000 ? now() + p : now()).split('');
        const say = `${c.slice(0, 3).join(', ')}. ${c.slice(3).join(', ')}.`;
        log('organizer', { step: 'code' });
        return menu(at(s, 'obq', { oi: x.id, su: undefined }), `${say} Again: ${say} For a new code, press 1. To go back, press star.`);
      }
      case 'obz': {
        if (k !== '1') return reminders(s, 'Nothing was changed. ');
        const set = await R.settings(store);
        const mine = R.goodNumber(from);
        const turnOn = !(set.on && set.to);
        if (turnOn && !mine) return callsAsk(s, from);
        await R.save(store, { ...set, on: turnOn, to: turnOn ? mine : set.to, mine: turnOn ? mine : set.mine }, now());
        log('reminder-set', { on: turnOn });
        return reminders(s, turnOn ? 'Reminder calls are on. ' : 'Reminder calls are off. ');
      }
      default: return today(s);
    }
  }
  async function render(s, opt = {}) {
    if (!store) return today(s, 'That is not set up on this line. ');
    const h = opt.help ? 'Help. ' : '';
    switch (s.s) {
      case 'obc': return calendar(s, h);
      case 'obh': return readDay(s, s.od, h);
      case 'obd': return askDay(s, s.oa, h);
      case 'obr': return removeList(s, h);
      case 'obs': return askNew(s, s.ok || 'n', h);
      case 'obk': return confirm(s, h);
      case 'obt': return todo(s, h);
      case 'obf': return doneList(s, h);
      case 'obn': return notes(s, h);
      case 'obl': return noteList(s, h);
      case 'obo': return readNote(s, s.oi, h);
      case 'obw': return askWho(s, h);
      case 'obp': { const ids = String(s.oi || '').split('.'); return people(s, (await list('ph-people')).filter((x) => ids.includes(x.id))); }
      case 'oba': return reminders(s, h);
      case 'obg': return askTime(s, h);
      case 'obe': return remindList(s, h);
      case 'obi': return menu(s, `${h}To remove it, press 1. To keep it, press star.`);
      case 'obz': return menu(s, `${h}To say yes, press 1. To leave it as it is, press star.`);
      case 'obj': return codes(s, '', h);
      case 'obq': { const x = (await codeRows()).find((y) => y.id === s.oi); return x ? codeAsk(s, x, h) : notes(s, h); }
      case 'obx': return menu(s, `${h}To remove it, press 1. To keep it, press star.`);
      case 'oby': return menu(s, `${h}To delete it, press 1. To keep it, press star.`);
      default: return today(s);
    }
  }
  // Said anywhere a request is taken ("what do I have tomorrow"). Null
  // when it is about something else.
  async function said(s, speech) {
    // Words about something else stop here, before the store is read: this
    // runs on every spoken request.
    if (!store || !understand(speech, '2027-01-01')) return null;
    const t = await dayNow();
    const it = understand(speech, t);
    if (!it) return null;
    log('say', { do: 'organizer', kind: it.k });
    if (it.k === 'a') return codes(at(s, 'obj'), it.name);
    if (it.k === 'r' && it.wake && !it.add.trim()) { await store.set(PEND(s), { k: 'r', t: 'Good morning. This is your wake-up call', d: '', h: '', r: '' }, 900); return askTime(s, 'A wake-up call. '); }
    if (it.k === 'w') { const l = await whoIs(it.name); return l.length ? people(s, l) : null; }
    if (it.add !== undefined) return it.add.trim() ? heardNew(s, it.k, it.add, !!it.wake) : askNew(s, it.k);
    if (it.find) {
      const ws = it.find.toLowerCase().split(/\s+/).filter((w) => w.length > 1 && !/^(the|my|an?)$/.test(w));
      const hit = (x) => ws.length && ws.every((w) => String(x).toLowerCase().includes(w));
      if (it.k === 'c') { const e = (await events()).find((x) => x.d >= t && hit(x.t)); return calendarKeys(s, e ? `${one(e)}, ${sayDay(e.d, t)}.` : `I did not find ${it.find} on your calendar.`, e ? e.d : t); }
      for (const n of (await noteRows()).slice(0, 50)) { const x = hit(n.t) ? n : null; if (x) return readNote(s, x.id); }
      return notes(s, `I did not find a note that starts with ${it.find}. `);
    }
    return it.k === 'c' ? (it.d ? readDay(s, it.d) : calendar(s)) : home(s, it.k);
  }
  // "What is Mendy's number": the people the owner saved in My phone, read
  // aloud (up to 3, never dialed). Null when no saved person matches.
  async function findPerson(s, name, exact) { const l = await whoIs(name, exact); return l.length ? people(s, l) : null; }
  return { key, render, said, calendar, todo, notes, askWho, reminders, findPerson };
}
module.exports = { plain, createOrganizer, reminderOf, understand, eventOf, takeDay, takeTime };
