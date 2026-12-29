'use strict';
// The owner's calendar, to-do list, notes and contacts by phone (MENUS.md:
// 5, then 3, 4 or 5; and 4, 4, then 3). The same saved things as My phone
// on the website (src/shop/myphone.js), which also does every save, so both
// sides keep the same rules. A new one is read back and saved only after 1.
// What is said here is never put in a web address or a log.
const { act } = require('./shop/myphone');
const settingsLib = require('./settings');
const { lookupZip } = require('./zips');
const Z = require('./zmanim');
const decency = require('./decency');
const heard = require('./heard');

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

// What a sentence asks for, or null when it is not about these.
function understand(speech, today) {
  const said = tidy(speech).replace(/\bto-do(s?)\b/gi, 'to do$1').replace(/^(?:please|can you|could you|i want to|i would like to|i need to)\s+/i, '');
  const t = said.toLowerCase().replace(/'/g, '');
  let m;
  // Notes
  if ((m = /^(?:take|make|add|save|write|new|leave)(?: down)?(?: me)? ?(?:an? |a new )?note\b(?: that says| that| saying| to self)?\s*(.*)$/i.exec(said))) return { k: 'n', add: m[1] };
  if ((m = /\bmy notes? (?:about|on|for|with|called) (.+)$/.exec(t))) return { k: 'n', find: m[1] };
  if (/^(?:(?:read|hear|open|check|play|what are|whats in|list)(?: me)? )?(?:all )?my notes?$/.test(t)) return { k: 'n' };
  // To do
  if ((m = /^(?:add|put|save)\s+(.+?)\s+(?:to|on|in) (?:my |the )?to do(?:s| list)?$/i.exec(said))) return { k: 't', add: m[1] };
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
  if (day.d && /^(?:what do i have|what am i doing|do i have (?:anything|any appointments|an appointment|any plans)|whats on|what is on)(?: (?:planned|scheduled|going on|to do))?(?: on)?$/.test(left)) return { k: 'c', d: day.d };
  // A saved person's phone number
  if ((m = /^(?:whats|what is|tell me|give me|find|get)?(?: me)? ?(?:the )?(?:phone |cell |telephone |mobile )?number (?:of|for) (.+)$/.exec(t)) || (m = /^(?:whats|what is|tell me|give me|find|get)(?: me)? (.+?) (?:phone |cell |telephone |mobile )?number$/.exec(t))) return { k: 'w', name: m[1] };
  return null;
}

function createOrganizer({ store, now, menu, today, book, log = () => {} }) {
  const SAY = { input: 'dtmf speech', timeout: 8, speechTimeout: 3 };
  const NO = 'That key is not an option. ';
  const PEND = (s) => 'ob:' + s.c;
  const list = async (key) => { const l = store ? await store.get(key) : null; return Array.isArray(l) ? l.filter((x) => x && x.id) : []; };
  const noteRows = async () => (await list('ph-notes')).filter((x) => x.t);
  const save = (a, p) => act(a, p, { store, now });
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
  const events = async () => (await list('ph-cal')).filter((e) => e.d && e.t).map((e) => ({ ...e, h: e.h || '' })).sort(order);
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
    return menu(at(s, 'obc'), `${pre}Your calendar. ${say} To hear another day, press 1. To add something, press 2. To remove something, press 3. To go back, press star.`);
  }
  async function readDay(s, d, pre = '') {
    const t = await dayNow();
    const l = (await events()).filter((e) => e.d === d);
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
    n: 'Say your note, up to a minute or so. To go back, press star.',
  };
  const home = (s, k, pre = '') => (k === 'c' ? calendar(s, pre) : k === 't' ? todo(s, pre) : notes(s, pre));
  const askNew = (s, k, pre = '') => menu(at(s, 'obs', { ok: k }), pre + ASK[k], { ...SAY, long: true });
  async function heardNew(s, k, speech) {
    const text = String(speech || '').replace(/\s+/g, ' ').trim();
    if (!text) return askNew(s, k, 'I did not catch that. ');
    if (decency.badText(text)) return home(s, k, 'I cannot save that. ');
    let p;
    if (k === 'c') {
      p = eventOf(text, await dayNow());
      if (!p.t) return askNew(s, k, 'I did not catch what it is. ');
    } else p = { t: k === 't' ? title(text).slice(0, 120) : text.slice(0, 3000) };
    await store.set(PEND(s), { k, ...p }, 900);
    if (k === 'c' && !p.d) return askDay(s, true, `${dot(p.t)}. `);
    return confirm(s);
  }
  async function confirm(s, pre = '') {
    const p = await pend(s);
    if (!p.k) return calendar(s);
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
    return menu(at(s, 'obn'), `${pre}Your notes. ${l.length ? `You have ${l.length} note${l.length === 1 ? '' : 's'}.` : 'You have no notes.'} To hear them, press 1. To add a note, press 2. To go back, press star.`);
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

  async function key(s, k, speech) {
    if (!store) return today(s, 'That is not set up on this line. ');
    switch (s.s) {
      case 'obc': case 'obh':
        if (k === '*') return s.s === 'obh' ? calendar(s) : today(s);
        if (k === '1') return askDay(s);
        if (k === '2') return askNew(s, 'c');
        if (k === '3' && s.s === 'obc') return removeList(at(s, 'obr'));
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
        const r = await save(p.k === 'c' ? 'phevent' : p.k === 't' ? 'phtodo' : 'phnote', p.k === 'c' ? p : p.k === 't' ? { t: p.t } : { text: p.t });
        await store.del(PEND(s));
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
    if (it.k === 'w') { const l = await whoIs(it.name); return l.length ? people(s, l) : null; }
    if (it.add !== undefined) return it.add.trim() ? heardNew(s, it.k, it.add) : askNew(s, it.k);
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
  return { key, render, said, calendar, todo, notes, askWho, findPerson };
}
module.exports = { createOrganizer, understand, eventOf, takeDay, takeTime };
