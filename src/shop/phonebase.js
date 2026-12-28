'use strict';
// The basic My phone apps: Email, Contacts, Calendar, Maps, Weather,
// Zmanim, Notes, To do, Calculator, Clock and Settings. src/shop/myphone.js
// draws the phone around them; src/shop/phoneapps.js has the others.
//   ACTS   what a form does; returns the words to show
//   VIEWS  one screen: { body, title, back, tab, fab, head, attr }
const { hasCard } = require('../cardcheck');
const Z = require('../zmanim');
const { lookupZip } = require('../zips');
const decency = require('../decency');
const R = require('../reminders');
const UI = require('./phoneui');
const { esc, icon, ava, opt } = UI;

const EMAIL = /^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i;
const MSGID = /^[0-9a-zA-Z]{6,40}$/;
const MAIL_SHOW = 8;
const FULL = 'There is no more room. Please delete something first.';
const NO_CARD = 'That looks like a card number, so it was not saved.';
const COLORS = ['#7a52b8', '#b83a30', '#1f6b4f', '#2f6fc4', '#a34a16', '#4a4f57'];
const COLOR_NAMES = ['Purple', 'Red', 'Green', 'Blue', 'Orange', 'Gray'];
const PAPER = ['#fff1b8', '#ffd9cf', '#d5efd2', '#d3e6fb', '#e9dcf8', '#ececef'];
const PAPER_NAMES = ['Yellow', 'Pink', 'Green', 'Blue', 'Purple', 'White'];
const WALLS = { red: 'Sunset', sea: 'Sea', forest: 'Forest', night: 'Night', stone: 'Stone', gold: 'Gold' };
const FOLDERS = { '': ['Inbox', 'in:inbox'], unread: ['Unread', 'in:inbox is:unread'], star: ['Starred', 'is:starred'], sent: ['Sent', 'in:sent'], files: ['With files', 'has:attachment'], drafts: ['Drafts', ''] };
const FILES = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain', csv: 'text/csv', rtf: 'application/rtf', ics: 'text/calendar', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
const CITIES = [['Jerusalem', 'Asia/Jerusalem'], ['London', 'Europe/London'], ['Antwerp', 'Europe/Brussels'], ['New York', 'America/New_York'], ['Chicago', 'America/Chicago'], ['Denver', 'America/Denver'], ['Los Angeles', 'America/Los_Angeles'], ['Montreal', 'America/Toronto'], ['Mexico City', 'America/Mexico_City'], ['Buenos Aires', 'America/Argentina/Buenos_Aires'], ['Sao Paulo', 'America/Sao_Paulo'], ['Paris', 'Europe/Paris'], ['Zurich', 'Europe/Zurich'], ['Vienna', 'Europe/Vienna'], ['Kyiv', 'Europe/Kyiv'], ['Johannesburg', 'Africa/Johannesburg'], ['Dubai', 'Asia/Dubai'], ['Mumbai', 'Asia/Kolkata'], ['Hong Kong', 'Asia/Hong_Kong'], ['Tokyo', 'Asia/Tokyo'], ['Melbourne', 'Australia/Melbourne']];

const okH = (h) => (R.okTime(h) ? h : '');
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const low = (t) => String(t || '').toLowerCase();

// The phone's own settings.
async function prefs(store) {
  const s = (await store.get('ph-set').catch(() => null)) || {};
  return {
    wall: Object.prototype.hasOwnProperty.call(WALLS, s.wall || '') ? s.wall : 'red', size: ['l', 'x'].includes(s.size) ? s.size : '', sig: String(s.sig || '').slice(0, 300),
    dock: Array.isArray(s.dock) && s.dock.length ? s.dock.slice(0, 4) : ['mail', 'people', 'cal', 'rem'], abc: s.abc === true,
    zones: (Array.isArray(s.zones) ? s.zones : ['Asia/Jerusalem', 'Europe/London', 'America/New_York', 'America/Los_Angeles']).filter((z) => CITIES.some((c) => c[1] === z)),
    zips: (Array.isArray(s.zips) ? s.zips : []).filter((z) => /^\d{5}$/.test(z)).slice(0, 8),
  };
}
const savePrefs = async (store, more) => store.set('ph-set', { ...((await store.get('ph-set').catch(() => null)) || {}), ...more });

// ---------- what a form does ----------
const phoneNum = (v) => String(v || '').replace(/[^\d+]/g, '').slice(0, 16);
function person(p, u) {
  const c = { n: u.line(p.n, 50), ph: phoneNum(p.ph), e: u.line(p.e, 120), p2: phoneNum(p.p2), a: u.line(p.a2 || '', 120), o: u.line(p.o, 160), g: u.line(p.g, 24), ...(p.fav === '1' ? { fav: 1 } : {}) };
  if (!c.n) return { bad: 'Please type a name.' };
  if (c.e && !EMAIL.test(c.e)) return { bad: 'That email address does not look right.' };
  for (const x of [c.ph, c.p2]) if (x && x.replace(/\D/g, '').length < 7) return { bad: 'That phone number does not look right.' };
  if ([c.n, p.ph, p.p2, c.a, c.o].some(hasCard)) return { bad: NO_CARD };
  if ([c.n, c.o, c.g].some((x) => decency.badName(x)) || [c.ph, c.p2].some((x) => x && decency.badNumber(x.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')))) return { bad: 'That contact cannot be saved here.' };
  for (const k of Object.keys(c)) if (!c[k]) delete c[k];
  return { c: { ph: '', e: '', ...c } };
}
function letter(p, u) {
  const re = MSGID.test(String(p.re || '')) ? String(p.re) : '', fw = !re && MSGID.test(String(p.fw || '')) ? String(p.fw) : '';
  const m = { re, fw, to: u.line(p.to, 120), subject: u.line(p.subject, 150), text: u.para(p.text, re ? 2000 : 8000) };
  if (!re && !EMAIL.test(m.to)) m.bad = 'That email address does not look right.';
  else if (!fw && !m.text) m.bad = 'Please type your email first.';
  return m;
}
const ACTS = {
  async phset(p, u) {
    const s = {};
    if (p.do === 'look') { s.wall = Object.prototype.hasOwnProperty.call(WALLS, p.wall || '') ? p.wall : 'red'; s.size = ['l', 'x'].includes(p.size) ? p.size : ''; s.abc = p.abc === '1'; }
    if (p.do === 'dock') { s.dock = [p.d0, p.d1, p.d2, p.d3].filter((v, i, l) => u.apps.some((a) => a.v === v) && l.indexOf(v) === i); if (!s.dock.length) return 'Please choose at least one app.'; }
    if (p.do === 'sig') { s.sig = u.para(p.sig, 300); if (hasCard(s.sig)) return NO_CARD; }
    if (p.do === 'zones') s.zones = CITIES.map((c) => c[1]).filter((z) => p['z_' + z] === '1');
    if (p.do === 'zip') { const l = (await prefs(u.store)).zips; if (!lookupZip(String(p.zip || ''))) return 'That ZIP code was not found.'; s.zips = p.drop ? l.filter((z) => z !== p.zip) : [...new Set([...l, p.zip])].slice(-8); }
    if (!Object.keys(s).length) return '';
    await savePrefs(u.store, s);
    return 'Saved.';
  },
  // Notes. Each note is its own item; the list keeps only its first words.
  async phnote(p, u) {
    const text = u.para(p.text, 3000);
    if (!text) return 'Please type something first.';
    if (hasCard(text)) return NO_CARD;
    const l = await u.rows(u.store, 'ph-notes');
    const was = u.okId(p.id) ? l.find((x) => x.id === p.id) : null;
    if (!was && l.length >= 100) return FULL;
    const id = was ? was.id : u.newId(), c = Number(p.c), pin = p.pin === '1';
    await u.store.set('ph-note-' + id, { t: text });
    return (await u.put(u.store, 'ph-notes', [{ id, t: u.line(text, 90), at: u.now(), ...(c > 0 && c < PAPER.length ? { c } : {}), ...(pin ? { pin: 1 } : {}) }, ...l.filter((x) => x.id !== id)])) ? 'Saved.' : FULL;
  },
  async phnotedel(p, u) { if (!u.okId(p.id)) return 'Already deleted.'; await u.store.del('ph-note-' + p.id); return u.del('ph-notes'); },
  // To do
  async phtodo(p, u) {
    const t = u.line(p.t, 120);
    if (!t) return 'Please type something first.';
    if (hasCard(t)) return NO_CARD;
    const l = await u.rows(u.store, 'ph-todo'), was = l.find((x) => x.id === p.id);
    const x = { ...(was || { id: u.newId() }), t, due: u.day(p.due), hi: p.hi === '1' ? 1 : 0 };
    if (!x.due) delete x.due; if (!x.hi) delete x.hi;
    return (await u.put(u.store, 'ph-todo', was ? l.map((y) => (y === was ? x : y)) : [...l, x])) ? (was ? 'Saved.' : 'Added.') : FULL;
  },
  async phtododone(p, u) { const l = await u.rows(u.store, 'ph-todo'); const x = l.find((i) => i.id === p.id); if (!x) return 'Already deleted.'; x.done = !x.done; await u.store.set('ph-todo', l); return ''; },
  phtododel: (p, u) => u.del('ph-todo'),
  async phtodoclear(p, u) { await u.store.set('ph-todo', (await u.rows(u.store, 'ph-todo')).filter((x) => !x.done)); return 'Cleared.'; },
  // Calendar
  async phevent(p, u) {
    const l = await u.rows(u.store, 'ph-cal'), was = l.find((x) => x.id === p.id);
    const x = { id: was ? was.id : u.newId(), d: u.day(p.d), h: okH(p.h), t: u.line(p.t, 100), e: okH(p.h) && okH(p.e) > p.h ? p.e : '', l: u.line(p.l, 100), n: u.para(p.n, 400), r: ['day', 'week', 'month', 'year'].includes(p.r) ? p.r : '', c: Number(p.c) > 0 && Number(p.c) < COLORS.length ? Number(p.c) : 0 };
    if (!x.d || !x.t) return 'Please choose a day and type what it is.';
    if ([x.t, x.l, x.n].some(hasCard)) return NO_CARD;
    for (const k of ['e', 'l', 'n', 'r', 'c']) if (!x[k]) delete x[k];
    if (!(await u.put(u.store, 'ph-cal', was ? l.map((y) => (y === was ? x : y)) : [...l, x]))) return FULL;
    await R.touch(u.store);
    return was ? 'Saved.' : 'Added.';
  },
  async pheventdel(p, u) { const r = await u.del('ph-cal'); await R.touch(u.store); return r; },
  // Contacts
  async phperson(p, u) {
    const r = person(p, u); if (r.bad) return r.bad;
    const l = await u.rows(u.store, 'ph-people'), was = l.find((x) => x.id === p.id);
    const c = { id: was ? was.id : u.newId(), ...r.c };
    return (await u.put(u.store, 'ph-people', was ? l.map((y) => (y === was ? c : y)) : [...l, c])) ? (was ? 'Saved.' : 'Added.') : FULL;
  },
  phpersondel: (p, u) => u.del('ph-people'),
  async phfav(p, u) { const l = await u.rows(u.store, 'ph-people'); const x = l.find((y) => y.id === p.id); if (!x) return ''; if (x.fav) delete x.fav; else x.fav = 1; await u.store.set('ph-people', l); return ''; },
  // Many contacts at once: a contacts file (vCard), or lines like
  // "Name, phone, email".
  async phimport(p, u) {
    const t = String(p.text || '').slice(0, 60000).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
    const got = [];
    if (/BEGIN:VCARD/i.test(t)) {
      for (const c of t.split(/BEGIN:VCARD/i).slice(1)) {
        const f = (k) => [...c.matchAll(new RegExp(`^(?:item\\d+\\.)?${k}[^:\\n]*:(.*)$`, 'gim'))].map((m) => m[1].replace(/\\([,;\\])/g, '$1').trim()).filter(Boolean);
        const tel = f('TEL');
        got.push({ n: f('FN')[0] || (f('N')[0] || '').split(';').slice(0, 2).reverse().join(' '), ph: tel[0], p2: tel[1], e: f('EMAIL')[0], a2: (f('ADR')[0] || '').split(';').filter(Boolean).join(', '), o: f('NOTE')[0] });
      }
    } else for (const row of t.split('\n')) { const c = row.split(/[,\t]/).map((x) => x.replace(/^"|"$/g, '').trim()); if (c[0] && c.length > 1) got.push({ n: c[0], ph: c.slice(1).find((x) => /^[+()\d\s.-]{7,}$/.test(x)), e: c.find((x) => EMAIL.test(x)) }); }
    if (!got.length) return 'No contacts were found in that.';
    const l = await u.rows(u.store, 'ph-people'); let n = 0, skip = 0, full = 0;
    for (const g of got.slice(0, 500)) {
      const r = person(g, u);
      if (r.bad || l.some((x) => low(x.n) === low(r.c.n) && (x.ph || '') === (r.c.ph || ''))) { skip++; continue; }
      l.push({ id: u.newId(), ...r.c });
      if (Buffer.byteLength(JSON.stringify(l)) > u.max) { l.pop(); full = 1; break; }
      n++;
    }
    await u.store.set('ph-people', l);
    return `Added ${n} ${n === 1 ? 'contact' : 'contacts'}.${skip ? ` ${skip} skipped (already here, or not complete).` : ''}${full ? ' ' + FULL : ''}`;
  },
  // Maps
  async phplace(p, u) {
    const n = u.line(p.n, 60), a = u.line(p.addr, 160);
    if (!n || !a) return 'Please type a name and an address.';
    if (hasCard(n) || hasCard(a)) return NO_CARD;
    if (decency.badName(n)) return 'That cannot be saved here.';
    return (await u.put(u.store, 'ph-places', [...(await u.rows(u.store, 'ph-places')).filter((x) => x.a !== a), { id: u.newId(), n, a }])) ? 'Saved.' : FULL;
  },
  phplacedel: (p, u) => u.del('ph-places'),
  phroute: async () => '', phnear: async () => '',
  // Email
  async phreview(p, u) {
    if (!p.draft) return ''; // the "Check it" screen, drawn below
    const m = letter(p, u);
    if (!m.text) return 'Please type your email first.';
    if (hasCard(m.text)) return NO_CARD;
    const l = await u.rows(u.store, 'ph-drafts');
    return (await u.put(u.store, 'ph-drafts', [{ id: u.okId(p.dr) ? p.dr : u.newId(), to: m.to, subject: m.subject, text: m.text.slice(0, 4000), at: u.now() }, ...l.filter((x) => x.id !== p.dr)].slice(0, 12))) ? 'Draft saved.' : FULL;
  },
  phdraftdel: (p, u) => u.del('ph-drafts'),
  async phsend(p, u) {
    // Sent only from the "Check it" screen, and only once: the screen's
    // own number is remembered, so a reload never sends it twice.
    const mail = u.ctx.mail;
    if (!mail || (!mail.send && !mail.reply)) return 'Email cannot be sent yet. Connect it on the Connections page.';
    const m = letter(p, u);
    if (m.bad) return m.bad;
    if (m.fw && !mail.forward) return 'Forwarding is not set up yet.';
    if (!u.okId(p.n)) return 'Please check the email again before sending.';
    const sent = await u.store.get('ph-sent').catch(() => null);
    const seen = Array.isArray(sent) ? sent : [];
    if (seen.includes(p.n)) return 'That email was already sent.';
    await u.store.set('ph-sent', [p.n, ...seen].slice(0, 30));
    try {
      if (m.re) await mail.reply(m.re, m.text); else if (m.fw) await mail.forward(m.fw, m.to); else await mail.send(m.to, m.subject, m.text);
    } catch (e) {
      u.log('phone-mail', { ok: false, kind: e.kind || 'error' });
      // No clear answer: it may have gone out, so it is not offered again.
      return 'Email did not confirm that it was sent. Look in your Sent mail before trying again.';
    }
    u.log('phone-mail', { ok: true });
    if (u.okId(p.dr)) await u.store.set('ph-drafts', (await u.rows(u.store, 'ph-drafts')).filter((x) => x.id !== p.dr));
    return 'Your email was sent.';
  },
};

// ---------- the screens ----------
const ago = (ms, u) => (R.dayOf(ms, u.tz) === u.today ? new Date(ms).toLocaleTimeString('en-US', { timeZone: u.tz, hour: 'numeric', minute: '2-digit' }) : new Date(ms).toLocaleDateString('en-US', { timeZone: u.tz, month: 'short', day: 'numeric' }));
const pick = (name, list, names, sel, legend) => `<fieldset class="pick"><legend>${legend}</legend>${list.map((c, i) => `<label><input type="radio" name="${name}" value="${i}"${i === (sel || 0) ? ' checked' : ''}><span class="cl" style="background:${c}"><span class="vh">${names[i]}</span></span></label>`).join('')}</fieldset>`;
const chk = (n, on, t) => `<label class="chk"><input type="checkbox" name="${n}" value="1"${on ? ' checked' : ''}> ${t}</label>`;
const vcard = (c) => { const e = (t) => String(t || '').replace(/([\\,;])/g, '\\$1').replace(/\n/g, '\\n'); return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${e(c.n)}`, `N:${e(c.n)};;;;`, c.ph && `TEL:${c.ph}`, c.p2 && `TEL:${c.p2}`, c.e && `EMAIL:${c.e}`, c.a && `ADR:;;${e(c.a)};;;;`, c.o && `NOTE:${e(c.o)}`, 'END:VCARD'].filter(Boolean).join('\r\n'); };
const tel = (n) => { const d = String(n).replace(/^\+?1(?=\d{10}$)/, ''); return /^\d{10}$/.test(d) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : n; };
const sky = (t) => (/thunder/i.test(t) ? 'thunderstorm' : /snow|sleet|flurr|ice|blizzard/i.test(t) ? 'weather_snowy' : /rain|shower|drizzle/i.test(t) ? 'rainy' : /fog|haze|mist|smoke/i.test(t) ? 'foggy' : /partly|mostly sunny|mostly clear/i.test(t) ? 'partly_cloudy_day' : /cloud|overcast/i.test(t) ? 'cloud' : 'sunny');
const skyAt = (t, day) => { const i = sky(t); return !day && (i === 'sunny' || i === 'partly_cloudy_day') ? 'bedtime' : i; };

const VIEWS = {
  async mail(p, u) {
    const { ctx, to, f, hid } = u, mail = ctx.mail;
    if (!mail) return { body: UI.empty('mail', 'Your email is not connected yet.', `<p><a class="btn" href="${u.base}/shop?p=connect">Connect email</a></p>`) };
    const drafts = await u.rows(u.store, 'ph-drafts');
    const fields = (m) => (m.re ? hid({ re: m.re, to: m.to }) + `<p>Reply to <b>${esc(m.to)}</b></p>` : `<label class="f">To <input name="to" type="email" required maxlength="120" list="phto" value="${esc(m.to)}"></label>${m.fw ? hid({ fw: m.fw }) : `<label class="f">Subject <input name="subject" maxlength="150" value="${esc(m.subject)}"></label>`}`) + (m.fw ? '<p class="muted">The email goes out as it is, with its files.</p>' : `<label class="f">Your email <textarea name="text" rows="9" required maxlength="${m.re ? 2000 : 8000}">${esc(m.text)}</textarea></label>`) + (m.dr ? hid({ dr: m.dr }) : '');
    const write = async (m) => {
      const ppl = await u.rows(u.store, 'ph-people'), book = await u.store.get('book').catch(() => null);
      const l = [...ppl.map((y) => [y.n, y.e]), ...(Array.isArray(book) ? book : []).map((y) => [y && y.name, y && y.email])].filter(([, e]) => e);
      return f('phreview', `${fields(m)}<datalist id="phto">${l.map(([n, e]) => `<option value="${esc(e)}">${esc(n)}</option>`).join('')}</datalist><p class="row"><button>${icon('send')} Check it before sending</button>${m.re || m.fw ? '' : '<button class="ghost" name="draft" value="1" formnovalidate>Save as a draft</button>'}</p>`);
    };
    const sig = u.set.sig ? '\n\n' + u.set.sig : '';
    if (p.a === 'phreview' && !p.draft) {
      const m = letter(p, u); m.dr = u.okId(p.dr) ? p.dr : '';
      return { back: '&v=mail', title: m.bad ? 'Write an email' : 'Check it', body: m.bad ? `<p class="warn">${esc(m.bad)}</p>${await write(m)}` : `<div class="pcard"><p><b>To:</b> ${esc(m.to)}</p>${m.re || m.fw ? '' : `<p><b>Subject:</b> ${esc(m.subject || 'none')}</p>`}<div class="phtext">${m.fw ? 'Forwards the email you were reading.' : esc(m.text)}</div></div>${f('phsend', `${hid({ re: m.re, fw: m.fw, to: m.to, subject: m.subject, text: m.text, dr: m.dr, n: u.newId() })}<button class="big">${icon('send')} Send it now</button>`)}<details><summary>Change it</summary>${await write(m)}</details>` };
    }
    if (p.v === 'new') {
      const d = u.okId(p.dr) && drafts.find((x) => x.id === p.dr);
      const n = u.okId(p.note) && !d ? await u.store.get('ph-note-' + p.note).catch(() => null) : null;
      return { back: '&v=mail', title: 'Write an email', body: await write(d ? { ...d, re: '', dr: d.id } : { re: '', to: EMAIL.test(String(p.to || '')) ? p.to : '', subject: '', text: (n ? n.t : '') + sig }) };
    }
    if (MSGID.test(String(p.i || '')) && !p.a) {
      let m; try { m = await mail.get(p.i); } catch { return { back: '&v=mail', body: '<p>This email could not be opened right now. Please try again.</p>' }; }
      if (p.fw === '1' && mail.forward && !m.hidden) return { back: '&v=mail&i=' + p.i, title: 'Forward', body: `<div class="pcard"><b>${esc(m.subject)}</b></div>${await write({ re: '', fw: p.i, to: '', subject: '', text: '' })}` };
      if (/^\d{1,2}$/.test(String(p.n || '')) && mail.attachment && !m.hidden && m.attachments[+p.n]) {
        const name = String(m.attachments[+p.n]), ext = (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1];
        let out = '<p>Pictures, videos and programs are not opened here.</p>';
        if (ext && Object.prototype.hasOwnProperty.call(FILES, low(ext))) {
          const a = await mail.attachment(p.i, +p.n).catch(() => null);
          out = !a ? '<p>That file could not be opened right now. Please try again.</p>' : a.big || !a.data || a.data.length > 2800000 ? '<p>That file is too big to open here. Open it in your Gmail.</p>' : `<p><a class="btn big" download="${esc(name.replace(/[^\w .()-]/g, '_').slice(-80))}" href="data:${FILES[low(ext)]};base64,${a.data.replace(/[^A-Za-z0-9+/=]/g, '')}">${icon('download')} Save the file</a></p><p class="muted">Open a file only if you know who sent it.</p>`;
        }
        return { back: '&v=mail&i=' + p.i, title: 'File', body: `${UI.empty('attach_file', esc(name))}${out}` };
      }
      const re = { re: p.i, to: m.fromAddr || m.from, subject: '', text: '' };
      const quick = (t) => f('phreview', `${hid({ re: re.re, to: re.to, text: t })}<button class="ghost small">${t}</button>`, 'inline');
      const known = (await u.rows(u.store, 'ph-people')).some((c) => low(c.e) === low(m.fromAddr));
      return { back: '&v=mail', title: 'Email', head: UI.printBtn('<span class="vh">Print</span>'), body: `<h3>${esc(m.subject)}</h3><div class="prow">${ava(m.from)}<span class="g"><b>${esc(m.from)}</b><span class="muted">${esc(m.fromAddr || '')}${m.date ? '<br>' + esc(u.when(m.date)) : ''}</span></span></div>${m.attachments.length ? `<ul class="phlist">${m.attachments.map((n, i) => `<li>${mail.attachment ? to(`&v=mail&i=${p.i}&n=${i}`, `${icon('attach_file')}<span class="g">${esc(n)}</span>`, 'prow') : `<div>${esc(n)}</div>`}</li>`).join('')}</ul>` : ''}<div class="phtext">${esc(m.text)}</div>${m.hidden || !mail.reply ? '' : `<p class="row">${['Thank you.', 'Got it.', 'I will call you.'].map(quick).join('')}</p><details><summary><b>Reply</b></summary>${await write({ ...re, text: sig })}</details>${mail.forward ? `<p class="row">${to(`&v=mail&i=${p.i}&fw=1`, `${icon('forward')} Forward`, 'btn out')}${!known && EMAIL.test(m.fromAddr || '') ? to(`&v=people&s=edit&n=${encodeURIComponent(m.from)}&e=${encodeURIComponent(m.fromAddr)}`, `${icon('person_add')} Save sender`, 'btn out') : ''}</p>` : ''}`}` };
    }
    const box = Object.prototype.hasOwnProperty.call(FOLDERS, u.s) ? u.s : '', q = u.line(p.q, 80).replace(/[{}()<>"\\]/g, ' ').trim();
    const top = `<form method="get" action="${u.base}/shop" class="psrch" role="search">${hid({ p: 'apps', v: 'mail' })}<input name="q" type="search" maxlength="80" value="${esc(q)}" placeholder="Search all your email" aria-label="Search all your email"><button aria-label="Search">${icon('search')}</button></form>${UI.chips(to, Object.entries(FOLDERS).map(([k, [n]]) => ['&v=mail' + (k ? '&s=' + k : ''), k === 'drafts' && drafts.length ? `${n} (${drafts.length})` : n]), q ? '-' : '&v=mail' + (box ? '&s=' + box : ''))}`;
    const fb = mail.send ? ['&v=new', 'Write', 'edit'] : null;
    if (box === 'drafts' && !q) return { fab: fb, body: top + (drafts.length ? `<ul class="phlist">${drafts.map((d) => `<li><div class="prow">${to('&v=new&dr=' + d.id, `<span class="g"><b>${esc(d.subject || 'No subject')}</b><span class="muted">${esc(d.to || 'To nobody yet')}, ${esc(ago(d.at, u))}</span></span>`, 'prow g')}${u.x('phdraftdel', d.id, 'this draft')}</div></li>`).join('')}</ul>` : UI.empty('drafts', 'No drafts.')) };
    try {
      const { ids, more } = await mail.list(q || FOLDERS[box][1]);
      const pg = Math.max(0, Math.min(9, parseInt(p.pg, 10) || 0));
      const got = await Promise.all(ids.slice(pg * MAIL_SHOW, (pg + 1) * MAIL_SHOW).map((id) => mail.get(id).then((m) => ({ ...m, id }), () => null)));
      const ok = got.filter(Boolean);
      const link = (n) => `&v=mail${box ? '&s=' + box : ''}${q ? '&q=' + encodeURIComponent(q) : ''}&pg=${n}`;
      return { fab: fb, body: `${top}<ul class="phlist mail">${ok.map((m) => `<li${m.unread ? ' class="new"' : ''}>${to('&v=mail&i=' + m.id, `${ava(m.from)}<span class="g"><b>${m.unread ? '<span class="vh">New: </span>' : ''}${esc(m.from)}</b><span class="sub">${esc(m.subject)}</span><span class="muted">${esc(String(m.text || '').replace(/\s+/g, ' ').slice(0, 90))}</span></span><span class="end muted">${m.date ? esc(ago(m.date, u)) : ''}${m.attachments.length ? '<br>' + icon('attach_file') + '<span class="vh">Has a file</span>' : ''}</span>`, 'prow')}</li>`).join('')}</ul>${ok.length < got.length ? '<p class="muted">Some emails were slow to load. Reload to try again.</p>' : ''}${got.length ? '' : UI.empty('inbox', q ? 'Nothing was found.' : 'No emails here.')}<p class="row">${pg ? to(link(pg - 1), 'Newer', 'btn out') : ''}${ids.length > (pg + 1) * MAIL_SHOW && pg < 9 ? to(link(pg + 1), 'Older', 'btn out') : ''}</p>${more && pg === 9 ? '<p class="muted">Older emails can be found with Search.</p>' : ''}` };
    } catch { return { fab: fb, body: top + '<p>Email was slow to answer. Please try again in a minute.</p>' }; }
  },

  async people(p, u) {
    const { to, f, hid } = u;
    const l = (await u.rows(u.store, 'ph-people')).sort((a, b) => a.n.localeCompare(b.n));
    const one = u.okId(p.i || p.id) && p.a !== 'phpersondel' ? l.find((c) => c.id === (p.i || p.id)) : null;
    if (u.s === 'edit' && (!p.a || u.bad)) {
      const c = u.bad ? { ...p, a: p.a2, id: u.okId(p.id) ? p.id : '' } : one || { n: u.line(p.n, 50), e: EMAIL.test(p.e || '') ? p.e : '' };
      return { back: '&v=people' + (one ? '&i=' + one.id : ''), title: one ? 'Change contact' : 'New contact', body: `${f('phperson', `${hid({ s: 'edit', ...(c.id ? { id: c.id } : {}) })}<label class="f">Name <input name="n" required maxlength="50" value="${esc(c.n)}"></label><label class="f">Phone number <input name="ph" type="tel" maxlength="25" value="${esc(c.ph)}"></label><label class="f">Second phone number <input name="p2" type="tel" maxlength="25" value="${esc(c.p2)}"></label><label class="f">Email <input name="e" type="email" maxlength="120" value="${esc(c.e)}"></label><label class="f">Address <input name="a2" maxlength="120" value="${esc(c.a)}"></label><label class="f">Group <input name="g" maxlength="24" list="phgr" value="${esc(c.g)}" placeholder="Family"></label><datalist id="phgr">${[...new Set(['Family', 'Shul', 'School', 'Work', ...l.map((x) => x.g).filter(Boolean)])].map((g) => `<option value="${esc(g)}">`).join('')}</datalist><label class="f">Notes <input name="o" maxlength="160" value="${esc(c.o)}"></label>${chk('fav', c.fav, 'Show under Favorites')}<button>Save</button>`)}` };
    }
    if (u.s === 'import' && !(p.a && !u.bad)) return { back: '&v=people', title: 'Bring in contacts', body: `<p>From another phone, computer or program, save the contacts as a file (a vCard or CSV). Open the file, copy everything and paste it here. Or type one person on each line, like this:</p><p class="phtext pcard">Moshe Levy, 732 555 0100, moshe@example.com</p>${f('phimport', `${hid({ s: 'import' })}<label class="f">Choose the file <input type="file" accept=".vcf,.csv,.txt" data-into="phimp"></label><label class="f">Or paste them <textarea name="text" id="phimp" rows="8" required maxlength="60000"></textarea></label><button>Bring them in</button>`)}` };
    if (one) {
      return { back: '&v=people', title: one.n, head: to('&v=people&s=edit&i=' + one.id, icon('edit') + '<span class="vh">Change</span>'), body: `<div class="pnow">${ava(one.n, 'xl')}<h3>${esc(one.n)}</h3>${one.g ? `<span class="pbest">${esc(one.g)}</span>` : ''}</div><div class="pact">${one.e ? to('&v=new&to=' + encodeURIComponent(one.e), icon('mail') + 'Email') : ''}${one.a ? to('&v=maps&dest=' + encodeURIComponent(one.a), icon('directions_car') + 'Directions') : ''}${f('phfav', `${hid({ i: one.id, id: one.id })}<button>${icon('star')}${one.fav ? 'Take off favorites' : 'Favorite'}</button>`)}${to('&v=rem&s=new&t=' + encodeURIComponent('Call ' + one.n), icon('notifications') + 'Remind me to call')}</div>
<div class="pcard">${[one.ph, one.p2].filter(Boolean).map((n) => `<p><span class="muted">Phone</span><br><a href="tel:${esc(n)}"><b>${esc(tel(n))}</b></a></p>`).join('')}${one.e ? `<p><span class="muted">Email</span><br>${esc(one.e)}</p>` : ''}${one.a ? `<p><span class="muted">Address</span><br>${esc(one.a)}</p>` : ''}${one.o ? `<p><span class="muted">Notes</span><br>${esc(one.o)}</p>` : ''}</div>
<details><summary>Share as a QR code</summary>${UI.qrSvg(vcard({ ...one, o: '' }).slice(0, 600), 'QR code of this contact')}<p class="muted">A smartphone can scan this from your screen.</p></details><p>${UI.file('contact.vcf', 'text/vcard', vcard(one), 'Save as a contact file')}</p>${u.x('phpersondel', one.id, one.n)}` };
    }
    const g = u.line(p.g, 24), show = p.a ? l : l.filter((c) => !g || c.g === g), groups = [...new Set(l.map((c) => c.g).filter(Boolean))].sort();
    let ch = '';
    return { fab: ['&v=people&s=edit', 'Add', 'person_add'], head: to('&v=people&s=import', icon('upload') + '<span class="vh">Bring in many contacts</span>'), body: `<div class="psrch"><input type="search" data-find="phpeople" autocomplete="off" placeholder="Search ${l.length} contacts" aria-label="Search contacts"></div>${groups.length ? UI.chips(to, [['&v=people', 'All'], ...groups.map((x) => ['&v=people&g=' + encodeURIComponent(x), x])], '&v=people' + (g ? '&g=' + encodeURIComponent(g) : '')) : ''}${!g && l.some((c) => c.fav) ? `<div class="pfav">${l.filter((c) => c.fav).map((c) => to('&v=people&i=' + c.id, `${ava(c.n)}<span>${esc(c.n.split(' ')[0])}</span>`)).join('')}</div>` : ''}<ul class="phlist" id="phpeople">${show.map((c) => { const a = (UI.initials(c.n)[0] || '#'); const h = a !== ch ? `<h3 class="psec">${esc(a)}</h3>` : ''; ch = a; return `<li data-name="${esc(low([c.n, c.ph, c.p2, c.e, c.g, tel(c.ph)].join(' ')))}">${h}${to('&v=people&i=' + c.id, `${ava(c.n)}<span class="g"><b>${esc(c.n)}</b><span class="muted">${esc(c.ph ? tel(c.ph) : c.e || '')}</span></span>`, 'prow')}</li>`; }).join('')}</ul><p class="muted" id="phpeople-none"${l.length ? ' hidden' : ''}>No contacts here.</p>${l.length ? `<p>${UI.file('contacts.vcf', 'text/vcard', l.map(vcard).join('\r\n'), 'Save all to a file')}</p>` : ''}` };
  },

  async cal(p, u) {
    const { to, f, hid, iso, clock12 } = u;
    const { HDate, HebrewCalendar, flags } = require('@hebcal/core');
    const d = u.day(p.d) || u.today, all = await u.rows(u.store, 'ph-cal');
    const [y, m] = d.split('-').map(Number);
    const on = (k) => all.filter((e) => e.d && e.t && R.rings(e, k)).sort((a, b) => ((a.h || '') < (b.h || '') ? -1 : 1));
    const hd = (k) => { const [a, b, c] = k.split('-').map(Number); return new HDate(new Date(a, b - 1, c)); };
    const hol = (k) => (HebrewCalendar.getHolidaysOnDate(hd(k), false) || []).filter((e) => !(e.getFlags() & (flags.MODERN_HOLIDAY | flags.SHABBAT_MEVARCHIM)));
    const one = u.okId(p.i) ? all.find((e) => e.id === p.i) : null;
    const REP = [['', 'Does not repeat'], ['day', 'Every day'], ['week', 'Every week'], ['month', 'Every month'], ['year', 'Every year']];
    if (u.s === 'edit' && (!p.a || u.bad)) {
      const e = u.bad ? { ...p, id: u.okId(p.id) ? p.id : '', c: +p.c } : one || { d };
      return { back: `&v=cal&d=${u.day(e.d) || d}`, title: e.id ? 'Change plan' : 'New plan', body: `${f('phevent', `${hid({ s: 'edit', ...(e.id ? { id: e.id } : {}) })}<label class="f">What <input name="t" required maxlength="100" value="${esc(e.t)}" placeholder="Dentist"></label><label class="f">Day <input name="d" type="date" required value="${esc(u.day(e.d) || d)}"></label><div class="two"><label class="f">Starts <input name="h" type="time" value="${esc(okH(e.h))}"></label><label class="f">Ends <input name="e" type="time" value="${esc(okH(e.e))}"></label></div><p class="muted">Leave the times empty for a whole day.</p><label class="f">Where <input name="l" maxlength="100" value="${esc(e.l)}"></label><label class="f">Repeat <select name="r">${opt(REP, e.r)}</select></label>${pick('c', COLORS, COLOR_NAMES, e.c, 'Color')}<label class="f">Notes <textarea name="n" rows="3" maxlength="400">${esc(e.n)}</textarea></label><button>Save</button>`)}` };
    }
    const row = (e, k) => to(`&v=cal&s=one&i=${e.id}&d=${k}`, `<b>${esc(e.t)}</b><span>${e.h ? clock12(e.h) + (e.e ? ' to ' + clock12(e.e) : '') : 'All day'}</span>${e.l ? `<span class="muted">${esc(e.l)}</span>` : ''}`, `pev" style="--c:${COLORS[e.c || 0]}`);
    if (u.s === 'one' && one && !p.a) return { back: '&v=cal&d=' + d, title: 'Plan', head: to('&v=cal&s=edit&i=' + one.id, icon('edit') + '<span class="vh">Change</span>'), body: `<div class="phero" style="--ac:${COLORS[one.c || 0]}"><b class="n">${esc(one.t)}</b><p>${esc(u.nice(d))}<br>${one.h ? clock12(one.h) + (one.e ? ' to ' + clock12(one.e) : '') : 'All day'}</p></div><div class="pcard"><p>${icon('event_repeat')} ${esc((REP.find((x) => x[0] === (one.r || '')) || REP[0])[1])}</p>${one.l ? `<p>${icon('location_on')} ${esc(one.l)}</p>` : ''}${one.n ? `<p class="phtext">${esc(one.n)}</p>` : ''}</div>${one.l ? `<p>${to('&v=maps&dest=' + encodeURIComponent(one.l), `${icon('directions_car')} Directions`, 'btn out')}</p>` : ''}${one.r ? '<p class="muted">Deleting takes off every one of them.</p>' : ''}${u.x('pheventdel', one.id, one.t)}` };
    const tab = ['cal', [['&v=cal&d=' + d, 'Month', 'calendar_month'], ['&v=cal&s=week&d=' + d, 'Week', 'calendar_today'], ['&v=cal&s=list', 'List', 'view_agenda']], u.s === 'week' ? '&v=cal&s=week&d=' + d : u.s === 'list' ? '&v=cal&s=list' : '&v=cal&d=' + d];
    const fb = ['&v=cal&s=edit&d=' + d, 'Add', 'add'], head = to('&v=cal', icon('calendar_today') + '<span class="vh">Today</span>');
    const dayHead = (k) => `<h3>${k === u.today ? 'Today, ' : ''}${esc(u.nice(k))}</h3><p class="muted">${esc([u.jew(k).hebrew, ...hol(k).map((e) => e.render('ashkenazi'))].join(' · '))}</p>`;
    if (u.s === 'week') {
      const st = plus(d, -new Date(d + 'T00:00:00Z').getUTCDay());
      return { tab, fab: fb, head, body: `<div class="phmon">${to('&v=cal&s=week&d=' + plus(st, -7), '<span aria-hidden="true">‹</span><span class="vh">Week before</span>', 'btn out')}<b>${esc(u.nice(st).split(', ')[1])} to ${esc(u.nice(plus(st, 6)).split(', ')[1])}</b>${to('&v=cal&s=week&d=' + plus(st, 7), '<span aria-hidden="true">›</span><span class="vh">Next week</span>', 'btn out')}</div>${[0, 1, 2, 3, 4, 5, 6].map((i) => { const k = plus(st, i), l = on(k); return `${dayHead(k)}${l.map((e) => row(e, k)).join('') || '<p class="muted">Nothing planned.</p>'}`; }).join('')}` };
    }
    if (u.s === 'list') {
      const q = low(u.line(p.q, 40)); const out = []; let n = 0;
      for (let i = 0; i < 366 && n < 40; i++) { const k = plus(u.today, i); const l = on(k).filter((e) => !q || low(`${e.t} ${e.l || ''} ${e.n || ''}`).includes(q)); if (l.length) { out.push(dayHead(k) + l.map((e) => row(e, k)).join('')); n += l.length; } }
      return { tab, fab: fb, head, body: `<form method="get" action="${u.base}/shop" class="psrch">${hid({ p: 'apps', v: 'cal', s: 'list' })}<input name="q" type="search" maxlength="40" value="${esc(q)}" placeholder="Search your plans" aria-label="Search your plans"><button aria-label="Search">${icon('search')}</button></form>${out.join('') || UI.empty('calendar_month', q ? 'Nothing was found.' : 'Nothing planned for the coming year.')}` };
    }
    const start = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mon = (n) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
    const cells = Array.from({ length: len }, (_, i) => { const k = iso(y, m, i + 1), l = on(k), rest = (start + i) % 7 === 6 || hol(k).some((e) => e.getFlags() & flags.CHAG); return `<td class="${k === d ? 'sel ' : ''}${k === u.today ? 'now ' : ''}${rest ? 'rest' : ''}">${to('&v=cal&d=' + k, `<b>${i + 1}</b><small>${hd(k).getDate()}</small><span class="dts">${l.slice(0, 3).map((e) => `<i style="background:${COLORS[e.c || 0]}"></i>`).join('')}</span>${l.length ? '<span class="vh">has plans</span>' : ''}`)}</td>`; });
    const cellsAll = [...Array(start).fill('<td></td>'), ...cells], weeks = []; for (let i = 0; i < cellsAll.length; i += 7) weeks.push(`<tr>${cellsAll.slice(i, i + 7).join('')}</tr>`);
    const mine = on(d), h1 = hd(iso(y, m, 1)).render('en').split(' '), h2 = hd(iso(y, m, len)).render('en').split(' ');
    return { tab, fab: fb, head, body: `<div class="phmon">${to('&v=cal&d=' + mon(-1), '<span aria-hidden="true">‹</span><span class="vh">Month before</span>', 'btn out')}<span style="text-align:center"><b>${new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })}</b><br><span class="muted">${esc(`${h1.slice(2).join(' ').replace(/,? \d+$/, '')} / ${h2.slice(2).join(' ')}`)}</span></span>${to('&v=cal&d=' + mon(1), '<span aria-hidden="true">›</span><span class="vh">Next month</span>', 'btn out')}</div>
<table class="phcal"><tr>${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Shabbos'].map((t) => `<th><span aria-hidden="true">${t[0]}</span><span class="vh">${t}</span></th>`).join('')}</tr>${weeks.join('')}</table>${dayHead(d)}${mine.map((e) => row(e, d)).join('')}${mine.length ? '' : '<p>Nothing planned.</p>'}` };
  },

  async maps(p, u) {
    const { ctx, to, f, hid, st } = u, maps = ctx.maps;
    const mine = await u.rows(u.store, 'ph-places'), saved = [...(st.places || []).map((q) => ({ n: q.name, a: q.address })), ...mine];
    const home = saved.find((q) => /home|house/i.test(q.n)) || saved[0];
    const s = p.a === 'phroute' ? '' : p.a === 'phnear' ? 'near' : /^phplace/.test(p.a || '') ? 'saved' : ['near', 'saved'].includes(u.s) ? u.s : '';
    const tab = ['maps', [['&v=maps', 'Directions', 'directions_car'], ['&v=maps&s=near', 'Nearby', 'near_me'], ['&v=maps&s=saved', 'Saved', 'star']], '&v=maps' + (s ? '&s=' + s : '')];
    const need = `<p>${'Maps need a Google Maps key.'}</p><p><a class="btn" href="${u.base}/shop?p=connect">Go to Connections</a></p>`;
    if (s === 'saved') return { tab, body: `${saved.length ? `<ul class="phlist">${saved.map((q) => `<li><div class="prow">${UI.dot('#2f6fc4', /home|house/i.test(q.n) ? 'home' : 'location_on')}${to('&v=maps&dest=' + encodeURIComponent(q.a), `<span class="g"><b>${esc(q.n)}</b><span class="muted">${esc(q.a)}</span></span>`, 'prow g')}${q.id ? u.x('phplacedel', q.id, q.n) : ''}</div></li>`).join('')}</ul>` : UI.empty('star', 'Save the places you go to often.')}<h3>Save a place</h3>${f('phplace', '<label class="f">Name <input name="n" required maxlength="60" placeholder="Home"></label><label class="f">Address <input name="addr" required maxlength="160"></label><button>Save</button>')}` };
    if (!maps) return { tab, body: UI.empty('map', '') + need };
    if (s === 'near') {
      const KIND = [['Gas station', 'local_gas_station'], ['Pharmacy', 'local_pharmacy'], ['Kosher grocery', 'shopping_basket'], ['Kosher restaurant', 'restaurant'], ['Shul', 'synagogue'], ['Bank', 'account_balance'], ['Parking', 'local_parking'], ['Hardware store', 'storefront']];
      const q = u.line(p.q, 60);
      if (/^[A-Za-z0-9_-]{10,300}$/.test(String(p.i || '')) && !p.a) {
        const x = await maps.details(p.i).catch(() => null);
        if (!x || decency.badName(x.name)) return { back: '&v=maps&s=near', body: '<p>That place could not be opened right now.</p>' };
        return { back: '&v=maps&s=near', title: 'Place', body: `<div class="phero"><b style="font-size:26px;line-height:32px">${esc(x.name)}</b><p>${esc(x.kind)}${x.rating ? `, ${x.rating} out of 5 stars (${x.ratings})` : ''}</p><p><b>${x.closed ? 'Closed for good or for now' : x.openNow === true ? 'Open now' : x.openNow === false ? 'Closed now' : ''}</b></p></div><div class="pact">${to('&v=maps&dest=' + encodeURIComponent(x.address), icon('directions_car') + 'Directions')}${f('phplace', `${hid({ n: String(x.name).slice(0, 60), addr: x.address })}<button>${icon('star')}Save it</button>`)}</div><div class="pcard"><p>${icon('location_on')} ${esc(x.address)}</p>${x.phone ? `<p>${icon('call')} <a href="tel:${esc(x.phone.replace(/[^\d+]/g, ''))}">${esc(x.phone)}</a></p>` : ''}</div>${x.week.length ? `<h3>Hours</h3><div class="pcard">${x.week.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}<p class="muted">From Google Maps. Hours can be wrong, so call first.</p>` };
      }
      let out = '';
      if (p.a === 'phnear' && q) {
        if (hasCard(q) || decency.badText(q)) out = '<p class="warn">That cannot be searched here.</p>';
        else {
          const r = await maps.searchLite(q, { lat: u.at.lat, lng: u.at.lon, pages: 1 }).catch(() => null);
          const far = (x) => { const k = Math.PI / 180; const a = (x.lat - u.at.lat) * k, b = (x.lng - u.at.lon) * k * Math.cos(u.at.lat * k); return Math.sqrt(a * a + b * b) * 3959; };
          const l = (r || []).filter((x) => x.name && !decency.badName(x.name)).slice(0, 15);
          out = !r ? '<p>The search did not answer. Please try again.</p>' : l.length ? `<h3>${esc(q)}</h3><ul class="phlist">${l.map((x) => `<li>${to('&v=maps&s=near&i=' + x.id, `${UI.dot('#1f6b4f', 'location_on')}<span class="g"><b>${esc(x.name)}</b><span class="muted">${esc(x.short || x.address)}</span></span>${Number.isFinite(x.lat) ? `<span class="end">${far(x).toFixed(1)} mi</span>` : ''}`, 'prow')}</li>`).join('')}</ul>` : '<p>Nothing was found near you.</p>';
        }
      }
      return { tab, body: `${f('phnear', `<input name="q" type="search" required maxlength="60" value="${esc(q)}" placeholder="What are you looking for?" aria-label="What are you looking for?"><button aria-label="Search">${icon('search')}</button>`, 'psrch')}${out || `<div class="pcats">${KIND.map(([n, i]) => f('phnear', `${hid({ q: n })}<button>${icon(i)}${n}</button>`)).join('')}</div><p class="muted">Near ${st.homeZip ? 'your home, ZIP code ' + esc(st.homeZip) : 'New York City. Save your home ZIP code in Settings for places near you'}.</p>`}` };
    }
    const from = p.a === 'phroute' ? u.line(p.swap ? p.dest : p.from, 160) : home ? home.a : '', dest = u.line(p.a === 'phroute' && p.swap ? p.from : p.dest, 160);
    const MODE = { drive: ['By car', 'directions_car'], bus: ['Bus or train', 'directions_bus'], walk: ['Walking', 'directions_walk'] };
    const mode = Object.prototype.hasOwnProperty.call(MODE, p.mode || '') ? p.mode : 'drive';
    let out = '';
    if (p.a === 'phroute' && from && dest) {
      try {
        const r = await maps.route(from, dest, mode);
        const eta = r && r.seconds ? new Date(u.now() + r.seconds * 1000).toLocaleTimeString('en-US', { timeZone: u.tz, hour: 'numeric', minute: '2-digit' }) : '';
        out = r ? `<div class="pcard go"><p style="font-size:30px;line-height:36px"><b>${esc(r.duration)}</b></p><p>${esc(r.distance)}${r.via ? ` by ${esc(r.via)}` : ''}${eta ? `. Leave now, get there at ${eta}.` : ''}</p>${r.extraTrafficMin > 1 ? `<p>${r.extraTrafficMin} minutes slower than usual, because of traffic</p>` : ''}</div><p>${UI.printBtn('Print the directions')}</p><ol class="psteps">${r.steps.map((x, i) => `<li><b>${i + 1}</b><span>${esc(typeof x === 'string' ? x : x.text || '')}</span></li>`).join('')}</ol><p class="muted">Directions from Google Maps. Follow the signs on the road.</p>` : '<p>No way there was found. Try the full address.</p>';
      } catch { out = '<p>Those directions could not be found right now. Try the full address.</p>'; }
    }
    return { tab, body: `${f('phroute', `<div class="pcard"><label class="f">From <input name="from" required maxlength="160" list="phpl" value="${esc(from)}"></label><label class="f">To <input name="dest" required maxlength="160" list="phpl" value="${esc(dest)}"></label><datalist id="phpl">${saved.map((q) => `<option value="${esc(q.a)}">${esc(q.n)}</option>`).join('')}</datalist></div><fieldset class="pick"><legend class="vh">How</legend>${Object.entries(MODE).map(([k, [n, i]]) => `<label><input type="radio" name="mode" value="${k}"${k === mode ? ' checked' : ''}><span>${icon(i)}<span class="vh">${n}</span></span></label>`).join('')}</fieldset><p class="row"><button>Get directions</button><button class="ghost" name="swap" value="1">${icon('swap_vert')} The other way</button></p>`)}${out || (saved.length ? `<h3>Your places</h3><ul class="phlist">${saved.slice(0, 6).map((q) => `<li>${to('&v=maps&dest=' + encodeURIComponent(q.a), `${UI.dot('#1f62b5', /home|house/i.test(q.n) ? 'home' : 'location_on')}<span class="g"><b>${esc(q.n)}</b><span class="muted">${esc(q.a)}</span></span>`, 'prow')}</li>`).join('')}</ul>` : '')}` };
  },

  async weather(p, u) {
    const { st, to, f, hid } = u, zips = [...new Set([st.homeZip, ...u.set.zips].filter(Boolean))];
    const zip = /^\d{5}$/.test(String(p.zip || '')) ? p.zip : zips[0], z = zip ? lookupZip(zip) : null;
    const form = `<form method="get" action="${u.base}/shop" class="psrch">${hid({ p: 'apps', v: 'weather' })}<input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" required placeholder="ZIP code" aria-label="ZIP code"><button aria-label="Show">${icon('search')}</button></form>`;
    if (!z) return { body: (zip ? '<p>That ZIP code was not found.</p>' : UI.empty('sunny', 'Type a ZIP code to see its weather.')) + form };
    let w; try { w = await u.ctx.weather.full(z.lat, z.lon); } catch { return { body: '<p>The weather could not be read right now.</p>' + form }; }
    const l = w.periods, now = w.hours[0], hour = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: Z.tzOf(z.lat, z.lon), hour: 'numeric' });
    // A day and its night make one line.
    const days = []; for (const q of l) { if (q.day !== false || !days.length) days.push({ n: q.name, hi: q.day === false ? null : q.temp, lo: q.day === false ? q.temp : null, s: q.short || q.text, d: q.day }); else days[days.length - 1].lo = q.temp; }
    const nums = days.flatMap((x) => [x.hi, x.lo]).filter(Number.isFinite), lo = Math.min(...nums), hi = Math.max(...nums), k = (v) => ((v - lo) / (hi - lo || 1)) * 100;
    const sun = Z.dayInfo(z.lat, z.lon, u.now()), say = (ms) => esc(Z.sayClock(ms, sun.tz).replace(/ ([AP]) M/, ' $1M'));
    const day = now ? now.day : l[0].day !== false, txt = now ? now.text : l[0].short || l[0].text;
    return { attr: ` data-sky="${!day ? 'night' : /rain|snow|cloud|storm|fog|overcast/i.test(txt) && !/partly|mostly sunny/i.test(txt) ? 'gray' : 'day'}"`, title: `${z.city}, ${z.state}`, body: `${zips.length > 1 ? UI.chips(to, zips.map((q) => ['&v=weather&zip=' + q, (lookupZip(q) || {}).city || q]), '&v=weather&zip=' + zip) : ''}<div class="pnow">${icon(skyAt(txt, day))}<b>${now ? now.temp : l[0].temp}°</b><span>${esc(txt.length > 60 ? txt.slice(0, 57) + '...' : txt)}</span></div>
${w.alerts.map((a) => `<details class="pcard"><summary>${icon('warning')} <b>${esc(a.name)}</b></summary><p class="phtext">${esc(a.text)}</p></details>`).join('')}
${w.hours.length ? `<div class="pcard"><ol class="phours">${w.hours.slice(0, 24).map((h, i) => `<li><span>${i ? esc(hour(h.at)) : 'Now'}</span>${icon(skyAt(h.text, h.day))}<b>${h.temp}°</b>${h.rain ? `<span>${h.rain}%<span class="vh"> chance of rain</span></span>` : ''}</li>`).join('')}</ol></div>` : ''}
<div class="pcard">${days.slice(0, 7).map((x) => `<div class="pday"><b>${esc(x.n.replace(/^This Afternoon$/, 'Today').replace(/^(\w{3})\w*day$/, '$1'))}</b>${icon(x.d === false ? skyAt(x.s, false) : sky(x.s))}<span>${x.lo ?? ''}${x.lo === null ? '' : '°'}</span><i aria-hidden="true"><b style="left:${k(x.lo ?? x.hi)}%;right:${100 - k(x.hi ?? x.lo)}%"></b></i><span>${x.hi ?? ''}${x.hi === null ? '' : '°'}</span></div>`).join('')}</div>
<div class="pgrid">${now ? `<div class="ptile">${icon('air')}<span>Wind</span><b>${esc(now.wind || 'Calm')}</b></div><div class="ptile">${icon('water_drop')}<span>Humidity</span><b>${now.humid === null ? 'Not given' : now.humid + '%'}</b></div>` : ''}<div class="ptile">${icon('light_mode')}<span>Sunrise</span><b>${say(sun.t.neitz)}</b></div><div class="ptile">${icon('wb_twilight')}<span>Sunset</span><b>${say(sun.t.shkia)}</b></div></div>
<h3>In words</h3><ul class="phlist">${l.slice(0, 8).map((q) => `<li><div><b>${esc(q.name)}${q.temp === null ? '' : `: ${q.temp}°`}</b><span>${esc(q.text)}</span></div></li>`).join('')}</ul>${form}${zip === st.homeZip ? '' : f('phset', `${hid({ do: 'zip', zip })}${u.set.zips.includes(zip) ? '<button class="ghost small" name="drop" value="1">Take this place off</button>' : '<button class="ghost small">Keep this place</button>'}`)}<p class="muted">From the National Weather Service.</p>` };
  },

  async zmanim(p, u) {
    const { st, to, hid } = u, d = u.day(p.d) || u.today, z = /^\d{5}$/.test(String(p.zip || '')) ? lookupZip(p.zip) : null, at = z || u.at, keep = z ? '&zip=' + p.zip : '';
    const j = Z.dayInfo(at.lat, at.lon, u.noon(d)), all = Z.upcoming(j, 0), say = (ms) => esc(Z.sayClock(ms, j.tz).replace(/ ([AP]) M/, ' $1M'));
    const nx = d === u.today ? all.find((q) => q.t > u.now()) : null;
    const cap = (t) => esc(t.charAt(0).toUpperCase() + t.slice(1));
    return { head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="phero"><p>${esc(u.nice(d))}</p><b style="font-size:28px;line-height:36px">${esc(j.hebrew)}</b>${(j.events || []).map((e) => `<p>${esc(e)}</p>`).join('')}${nx ? `<p style="margin-top:12px">Next: <b>${cap(nx.name)}</b> at ${say(nx.t)}, <span data-until="${nx.t}" data-now="${u.now()}"></span></p>` : ''}</div>
<div class="phmon">${to(`&v=zmanim&d=${plus(d, -1)}${keep}`, '<span aria-hidden="true">‹</span><span class="vh">Day before</span>', 'btn out')}${d === u.today ? '<b>Today</b>' : to('&v=zmanim' + keep, 'Go to today')}${to(`&v=zmanim&d=${plus(d, 1)}${keep}`, '<span aria-hidden="true">›</span><span class="vh">Next day</span>', 'btn out')}</div>
<ol class="pline">${all.map((q) => `<li class="${d === u.today && q.t < u.now() ? 'past' : ''}${q === nx ? 'nxt' : ''}"><span>${cap(q.name)}</span><b>${say(q.t)}</b></li>`).join('')}</ol>${u.shabbos(at, d)}
<h3>Another day or place</h3><form method="get" action="${u.base}/shop">${hid({ p: 'apps', v: 'zmanim' })}<div class="two"><label class="f">Day <input type="date" name="d" value="${d}"></label><label class="f">ZIP code <input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" value="${esc(z ? p.zip : st.homeZip || '')}"></label></div><button>Show</button></form><p class="muted">${z ? `For ${esc(z.city)}, ${esc(z.state)}.` : st.homeZip ? 'At home, ZIP code ' + esc(st.homeZip) + '.' : 'For New York City. Save your home ZIP code in Settings for your own zmanim.'} These times are worked out by computer. For anything close, ask your Rav.</p>` };
  },

  async notes(p, u) {
    const { to, f, hid } = u, l = await u.rows(u.store, 'ph-notes');
    const one = u.okId(p.i) && !p.a ? l.find((n) => n.id === p.i) : null;
    if (one || (u.s === 'new' && !p.a)) {
      const n = one ? (await u.store.get('ph-note-' + one.id)) || {} : {};
      return { back: '&v=notes', title: one ? 'Note' : 'New note', head: one ? UI.printBtn('<span class="vh">Print</span>') : '', body: `${f('phnote', `${one ? hid({ id: one.id }) : ''}<div class="pages" style="--n:${PAPER[(one && one.c) || 0]}"><label class="f"><span class="vh">Your note</span><textarea name="text" rows="12" maxlength="3000" required placeholder="The first line is the title">${esc(n.t)}</textarea></label></div>${pick('c', PAPER, PAPER_NAMES, one && one.c, 'Paper')}${chk('pin', one && one.pin, 'Keep it on top')}<button>Save</button>`)}${one ? `<div class="pact">${to('&v=new&note=' + one.id, icon('mail') + 'Email it')}${to('&v=rem&s=new&t=' + encodeURIComponent(one.t.slice(0, 60)), icon('notifications') + 'Remind me')}</div>${u.x('phnotedel', one.id, 'this note')}` : ''}` };
    }
    const s = [...l.filter((n) => n.pin), ...l.filter((n) => !n.pin)];
    const lines = await Promise.all(s.slice(0, 40).map((n) => u.store.get('ph-note-' + n.id).catch(() => null)));
    return { fab: ['&v=notes&s=new', 'New', 'edit'], body: s.length ? `<div class="psrch"><input type="search" data-find="phnotes" autocomplete="off" placeholder="Search notes" aria-label="Search notes"></div><ul class="pnotes" id="phnotes">${s.map((n, i) => { const t = String((lines[i] && lines[i].t) || n.t), [a, ...b] = t.split('\n'); return `<li data-name="${esc(low(t))}">${to('&v=notes&i=' + n.id, `${n.pin ? `<span>${icon('keep')}<span class="vh">On top</span></span>` : ''}<b>${esc(a.slice(0, 70))}</b>${b.join('\n').trim() ? `<span class="phtext" style="margin:0">${esc(b.join('\n').trim().slice(0, 140))}</span>` : ''}<small>${esc(ago(n.at, u))}</small>`, `" style="--n:${PAPER[n.c || 0]}`)}</li>`; }).join('')}</ul><p id="phnotes-none" role="status" hidden>No note with those words.</p>` : UI.empty('sticky_note', 'Write down anything you want to remember.') };
  },

  async todo(p, u) {
    const { to, f, hid } = u, l = await u.rows(u.store, 'ph-todo');
    const one = u.okId(p.i) && !p.a ? l.find((x) => x.id === p.i) : null;
    if (one) return { back: '&v=todo', title: 'Change it', body: `${f('phtodo', `${hid({ id: one.id })}<label class="f">What <input name="t" required maxlength="120" value="${esc(one.t)}"></label><label class="f">By when <input name="due" type="date" value="${esc(one.due)}"></label>${chk('hi', one.hi, 'Important')}<button>Save</button>`)}<p>${to('&v=rem&s=new&t=' + encodeURIComponent(one.t), `${icon('notifications')} Ring my phone about it`, 'btn out')}</p>${u.x('phtododel', one.id, one.t)}` };
    const open = l.filter((x) => !x.done).sort((a, b) => (b.hi || 0) - (a.hi || 0) || ((a.due || '9') < (b.due || '9') ? -1 : 1)), done = l.filter((x) => x.done);
    const row = (t) => `<li><div class="prow">${f('phtododone', `${hid({ id: t.id })}<button class="pck${t.done ? ' on' : ''}" aria-label="${t.done ? 'Not done' : 'Done'}: ${esc(t.t)}">${icon('check')}</button>`, 'inline')}${to('&v=todo&i=' + t.id, `<span class="g"><span class="${t.done ? 'phdone' : ''}">${t.hi && !t.done ? `${icon('flag')}<span class="vh">Important: </span>` : ''}${esc(t.t)}</span>${t.due ? `<span class="${!t.done && t.due < u.today ? 'dn' : 'muted'}">${t.due < u.today && !t.done ? 'Late: ' : ''}${esc(t.due === u.today ? 'Today' : u.nice(t.due))}</span>` : ''}</span>`, 'prow g')}</div></li>`;
    const sec = (n, r) => (r.length ? `<h3 class="psec">${n}</h3><ul class="phlist">${r.map(row).join('')}</ul>` : '');
    return { body: `${l.length ? `<div class="pcard prow">${UI.ring((done.length / l.length) * 100, `${done.length}/${l.length}`, 84)}<span class="g"><b>${open.length ? `${open.length} left to do` : 'All done!'}</b><span class="muted">${open.filter((x) => x.due && x.due <= u.today).length} for today or late</span></span></div>` : ''}${f('phtodo', `<label class="f">Add something to do <input name="t" required maxlength="120"></label><details><summary>Day and importance</summary><label class="f">By when <input name="due" type="date" min="${u.today}"></label>${chk('hi', 0, 'Important')}</details><button>Add</button>`)}${sec('Today and late', open.filter((x) => x.due && x.due <= u.today))}${sec('Coming up', open.filter((x) => x.due > u.today))}${sec('Any time', open.filter((x) => !x.due))}${sec('Done', done.slice(-30).reverse())}${done.length ? f('phtodoclear', '<button class="ghost small">Clear what is done</button>') : ''}${l.length ? '' : UI.empty('checklist', 'Nothing to do.')}` };
  },

  async calc() {
    const K = [['C', 'Clear', 'C', 'fn'], ['n', 'Plus or minus', '±', 'fn'], ['%', 'Percent', '%', 'fn'], ['/', 'Divide', '÷'], '7', '8', '9', ['*', 'Times', '×'], '4', '5', '6', ['-', 'Minus', '−'], '1', '2', '3', ['+', 'Plus'], '0', ['.', 'Point', '.', 'num'], ['<', 'Delete a digit', '⌫', 'num'], ['=', 'Equals']];
    const S = [['r', 'Square root', '√'], ['s', 'Squared', 'x²'], ['i', 'One divided by it', '1/x'], ['^', 'To the power of', 'xʸ'], ['p', 'Pi', 'π'], ['MC', 'Clear the memory', 'MC'], ['M+', 'Add to the memory', 'M+'], ['M-', 'Take off the memory', 'M−'], ['MR', 'Show the memory', 'MR'], ['T', 'Add New Jersey sales tax, 6.625 percent', '+tax']];
    return { body: `<div data-calc tabindex="0" role="group" aria-label="Calculator"><ol class="phist" aria-label="What you worked out"></ol><output class="phout" aria-live="polite">0</output><div class="phkeys sci">${S.map((k) => `<button type="button" data-k="${k[0]}" aria-label="${k[1]}">${k[2]}</button>`).join('')}</div><div class="phkeys">${K.map((k) => (Array.isArray(k) ? `<button type="button" data-k="${esc(k[0])}" aria-label="${k[1]}" class="${k[3] || 'op'}">${esc(k[2] || k[0])}</button>` : `<button type="button" data-k="${k}" class="num">${k}</button>`)).join('')}</div></div>` };
  },

  async clock(p, u) {
    const { to, f, hid } = u, s = /^phrem/.test(p.a || '') ? 'alarm' : ['alarm', 'timer', 'watch'].includes(u.s) ? u.s : '';
    const tab = ['clock', [['&v=clock', 'World', 'public'], ['&v=clock&s=alarm', 'Alarms', 'alarm'], ['&v=clock&s=timer', 'Timer', 'timer'], ['&v=clock&s=watch', 'Stopwatch', 'avg_pace']], '&v=clock' + (s ? '&s=' + s : '')];
    if (s === 'alarm') {
      const [set, l] = await Promise.all([R.settings(u.store), u.rows(u.store, R.KEY)]);
      const mine = l.filter((x) => /wake-up call/.test(x.t));
      return { tab, title: 'Alarms', body: `${set.on && set.to ? `<p>${icon('call')} Your phone ending in ${esc(set.to.slice(-4))} rings.</p>` : `<p class="pcard">Your phone does not ring yet. ${to('&v=rem&s=set', 'Turn on reminder calls')}</p>`}<ul class="prems">${mine.map((x) => `<li class="prem"><span class="t">${esc(u.clock12(x.h))}</span><span class="g"><span>${esc(x.r ? R.REPEATS[x.r] : u.nice(x.d))}</span></span>${u.x('phremdel', x.id, 'this alarm')}</li>`).join('')}</ul>${mine.length ? '' : UI.empty('alarm', 'No alarms.')}<h3>New alarm</h3>${f('phrem', `${hid({ kind: 'wake' })}<label class="f">Time <input name="h" type="time" required value="07:00"></label><div class="two"><label class="f">Starting <input name="d" type="date" min="${u.today}" value="${plus(u.today, 1)}" required></label><label class="f">How often <select name="r">${opt(Object.entries(R.REPEATS), '')}</select></label></div><button>Save the alarm</button>`)}<p class="muted">It rings your regular phone, about 2 cents a call. Never on Shabbos or Yom Tov.</p>` };
    }
    if (s === 'timer') return { tab, title: 'Timer', body: `<div data-timer><div style="text-align:center">${UI.ring(100, '<output class="pbig" style="font-size:44px">0:00</output>', 230)}</div><p class="row" style="justify-content:center">${[1, 3, 5, 10, 15, 18, 30, 45, 60].map((n) => `<button type="button" class="ghost small" data-min="${n}">${n} min</button>`).join('')}</p><label class="f">Minutes <input type="number" min="1" max="600" value="10"></label><div class="prnd"><button type="button" class="ghost" data-stop-timer>Stop</button><button type="button" data-go-timer>Start</button></div><p class="muted">Keep this page open. It beeps when the time is up. To ring your phone instead, ${to('&v=rem&s=new', 'make a reminder')}.</p></div>` };
    if (s === 'watch') return { tab, title: 'Stopwatch', body: '<div data-watch><output class="pbig">0:00.0</output><div class="prnd"><button type="button" class="ghost" data-w-zero>Clear</button><button type="button" class="ghost" data-w-lap>Lap</button><button type="button" data-w-go>Start</button></div><ol class="phlist" data-w-laps></ol></div>' };
    const tick = Array.from({ length: 60 }, (_, i) => `<line class="t" x1="115" y1="${i % 5 ? 10 : 6}" x2="115" y2="16" transform="rotate(${i * 6} 115 115)"/>`).join('');
    const face = Array.from({ length: 12 }, (_, i) => { const a = ((i + 1) * Math.PI) / 6; return `<text x="${(115 + 84 * Math.sin(a)).toFixed(1)}" y="${(120 - 84 * Math.cos(a)).toFixed(1)}">${i + 1}</text>`; }).join('');
    return { tab, title: 'Clock', body: `<svg class="pface" data-face viewBox="0 0 230 230" aria-hidden="true"><circle class="f" cx="115" cy="115" r="112"/>${tick}${face}<line class="h" x1="115" y1="115" x2="115" y2="64"/><line class="m" x1="115" y1="115" x2="115" y2="38"/><line class="s" x1="115" y1="130" x2="115" y2="28"/></svg><p class="pbig" data-clock="s">&nbsp;</p><ul class="phlist">${CITIES.filter((c) => u.set.zones.includes(c[1])).map(([n, z]) => `<li><div class="prow"><span class="g"><b>${n}</b></span><b class="end" data-zone="${z}">${esc(new Date(u.now()).toLocaleString('en-US', { timeZone: z, weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</b></div></li>`).join('')}</ul><details><summary>Choose the cities</summary>${f('phset', `${hid({ do: 'zones' })}${CITIES.map(([n, z]) => chk('z_' + z, u.set.zones.includes(z), n)).join('')}<button>Save</button>`)}</details>` };
  },

  async set(p, u) {
    const { to, f, hid, set } = u;
    const names = u.apps.map((a) => [a.v, a.name]);
    if (u.s === 'copy' && !p.a) {
      // Everything typed into the phone, in one file. No login keys.
      const keys = ['ph-people', 'ph-cal', 'ph-todo', 'ph-lists', 'ph-days', 'ph-rem', 'ph-places', 'ph-spend', 'ph-learn', 'ph-health', 'ph-wallet'];
      const got = await Promise.all(keys.map((k) => u.store.get(k).catch(() => null)));
      const notes = await Promise.all((await u.rows(u.store, 'ph-notes')).map(async (n) => ({ at: n.at, text: ((await u.store.get('ph-note-' + n.id).catch(() => null)) || {}).t || n.t })));
      const all = { made: new Date(u.now()).toISOString(), notes, ...Object.fromEntries(keys.map((k, i) => [k.slice(3), got[i] || []])) };
      return { back: '&v=set', title: 'Save a copy', body: `${UI.empty('download', 'A copy of your notes, contacts, plans, lists and the rest, in one file on your computer.')}<p>${UI.file('my-phone-copy.json', 'application/json', JSON.stringify(all, null, 1), 'Save my copy', 'btn big')}</p><p class="muted">The file is private, so keep it safe. Login codes, emails and bank information are not in it.</p>` };
    }
    return { body: `<h3>${icon('palette')} How it looks</h3><div class="pcard">${f('phset', `${hid({ do: 'look' })}<label class="f">Background <select name="wall">${opt(Object.entries(WALLS), set.wall)}</select></label><label class="f">Size of the words <select name="size">${opt([['', 'Regular'], ['l', 'Large'], ['x', 'Extra large']], set.size)}</select></label>${chk('abc', set.abc, 'Put the apps in A B C order')}<button>Save</button>`)}</div>
<h3>${icon('apps')} The 4 apps at the bottom</h3><div class="pcard">${f('phset', `${hid({ do: 'dock' })}<div class="two">${[0, 1, 2, 3].map((i) => `<label class="f">Spot ${i + 1} <select name="d${i}">${opt([['', 'Nothing'], ...names], set.dock[i])}</select></label>`).join('')}</div><button>Save</button>`)}</div>
<h3>${icon('edit')} The end of every email</h3><div class="pcard">${f('phset', `${hid({ do: 'sig' })}<label class="f">Your name or signature <textarea name="sig" rows="2" maxlength="300">${esc(set.sig)}</textarea></label><button>Save</button>`)}</div>
<h3>More</h3><ul class="phlist">${[['&v=rem&s=set', 'notifications', 'Reminder calls', 'Ring your flip phone or home phone'], ['&v=store', 'storefront', 'Add or remove apps', 'App Store'], ['&v=set&s=copy', 'download', 'Save a copy of everything', 'One file for your computer']].map(([q, i, n, t]) => `<li>${to(q, `${UI.dot('#4a4f57', i)}<span class="g"><b>${n}</b><span class="muted">${t}</span></span>`, 'prow')}</li>`).join('')}</ul>` };
  },
};
module.exports = { ACTS, VIEWS, prefs, savePrefs, COLORS, FILES, CITIES, tel, plus, ago };
