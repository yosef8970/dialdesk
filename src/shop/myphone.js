'use strict';
// My phone: a private phone on the owner's own website. Our own screen and
// our own small apps; nothing opens on another website, nothing is installed
// and no remote phone is used. Everything typed here is kept in the owner's
// own store (their own Twilio account), so no two people's phones mix.
//   view(...)  draws one screen (?p=apps&v=mail)
//   act(...)   does what a form asks and returns the words to show
const { randomBytes } = require('crypto');
const { hasCard } = require('../cardcheck');
const Z = require('../zmanim');
const { lookupZip } = require('../zips');
const settingsLib = require('../settings');
const decency = require('../decency');
const { shortKeys } = require('../menumap');
const more = require('./phoneapps');
const reminders = require('../reminders');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const line = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const para = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, n);
const newId = () => randomBytes(6).toString('hex');
const okId = (v) => /^[0-9a-f]{12}$/.test(String(v || ''));
const EMAIL = /^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i;
const NYC = { lat: 40.7128, lon: -74.006 };
const MAIL_SHOW = 6;
const MAX_ITEM = 15000; // a store item holds 16 KB
const FULL = 'There is no more room. Please delete something first.';
const NO_CARD = 'That looks like a card number, so it was not saved.';

// Every app opens on the phone's own screen; none leads to another page
// of the website (owner, December 28). More apps: src/shop/phoneapps.js.
const APPS = [
  { v: 'mail', name: 'Email', mi: 'mail', c: '#b83a30' },
  { v: 'people', name: 'Contacts', mi: 'contacts', c: '#1f6b4f' },
  { v: 'cal', name: 'Calendar', mi: 'calendar_month', c: '#7a52b8' },
  { v: 'maps', name: 'Maps', mi: 'map', c: '#2f6fc4' },
  { v: 'weather', name: 'Weather', mi: 'partly_cloudy_day', c: '#24729b' },
  { v: 'zmanim', name: 'Zmanim', mi: 'synagogue', c: '#8a5a12' },
  { v: 'notes', name: 'Notes', mi: 'sticky_note', c: '#80620a' },
  { v: 'todo', name: 'To do', mi: 'checklist', c: '#3c6e2f' },
  { v: 'calc', name: 'Calculator', mi: 'calculate', c: '#4a4f57' },
  { v: 'clock', name: 'Clock', mi: 'schedule', c: '#34476b' },
  { v: 'web', name: 'Websites', mi: 'language', c: '#5b6b7a' },
  ...more.APPS,
];
const NAME = Object.fromEntries(APPS.map((x) => [x.v, x.name]));

async function rows(store, key) { const d = await store.get(key); return Array.isArray(d) ? d.filter((x) => x && x.id) : []; }
async function put(store, key, list) {
  if (Buffer.byteLength(JSON.stringify(list)) > MAX_ITEM) return false;
  await store.set(key, list);
  return true;
}
const day = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '')); if (!m || +m[1] < 2000 || +m[1] > 2100) return ''; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.toISOString().slice(0, 10) === m[0] ? m[0] : ''; };
const clock12 = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

async function act(a, p, ctx) {
  const { store, mail, now, log = () => {} } = ctx;
  const del = async (key) => { const l = await rows(store, key); const k = l.filter((x) => x.id !== p.id); if (k.length === l.length) return 'Already deleted.'; await store.set(key, k); return 'Deleted.'; };
  if (Object.prototype.hasOwnProperty.call(more.ACTS, a)) {
    const today = reminders.dayOf(now(), (await reminders.place(store)).tz);
    return more.ACTS[a](p, { store, now, log, line, para, day, rows, put, newId, okId, del, today, apps: APPS, ctx });
  }
  switch (a) {
    case 'phnote': {
      const text = para(p.text, 3000);
      if (!text) return 'Please type something first.';
      if (hasCard(text)) return NO_CARD;
      const list = await rows(store, 'ph-notes');
      const id = okId(p.id) && list.some((x) => x.id === p.id) ? p.id : newId();
      if (!list.some((x) => x.id === id) && list.length >= 50) return FULL;
      // Each note is its own item; the list keeps only its first words.
      await store.set('ph-note-' + id, { t: text });
      await store.set('ph-notes', [{ id, t: line(text, 60), at: now() }, ...list.filter((x) => x.id !== id)]);
      return 'Saved.';
    }
    case 'phnotedel': if (!okId(p.id)) return 'Already deleted.'; await store.del('ph-note-' + p.id); return del('ph-notes');
    case 'phtodo': {
      const t = line(p.t, 120);
      if (!t) return 'Please type something first.';
      if (hasCard(t)) return NO_CARD;
      return (await put(store, 'ph-todo', [...await rows(store, 'ph-todo'), { id: newId(), t }])) ? 'Added.' : FULL;
    }
    case 'phtododone': { const l = await rows(store, 'ph-todo'); const x = l.find((i) => i.id === p.id); if (!x) return 'Already deleted.'; x.done = !x.done; await store.set('ph-todo', l); return ''; }
    case 'phtododel': return del('ph-todo');
    case 'phevent': {
      const d = day(p.d), t = line(p.t, 100), h = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.h || '')) ? p.h : '';
      if (!d || !t) return 'Please choose a day and type what it is.';
      if (hasCard(t)) return NO_CARD;
      if (!(await put(store, 'ph-cal', [...await rows(store, 'ph-cal'), { id: newId(), d, h, t }]))) return FULL;
      await reminders.touch(store);
      return 'Added.';
    }
    case 'pheventdel': { const r = await del('ph-cal'); await reminders.touch(store); return r; }
    case 'phperson': {
      const n = line(p.n, 50), e = line(p.e, 120), digits = String(p.ph || '').replace(/[^\d+]/g, '').slice(0, 16);
      if (!n) return 'Please type a name.';
      if (e && !EMAIL.test(e)) return 'That email address does not look right.';
      if (digits && digits.replace(/\D/g, '').length < 7) return 'That phone number does not look right.';
      if (hasCard(n) || hasCard(p.ph)) return NO_CARD;
      if (decency.badName(n) || (digits && decency.badNumber(digits.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')))) return 'That contact cannot be saved here.';
      return (await put(store, 'ph-people', [...await rows(store, 'ph-people'), { id: newId(), n, ph: digits, e }])) ? 'Added.' : FULL;
    }
    case 'phpersondel': return del('ph-people');
    case 'phreview': case 'phroute': return ''; // drawn by view()
    case 'phsend': {
      // Sent only from the "Check it" screen, and only once: the screen's
      // own number is remembered, so a reload never sends it twice.
      if (!mail || (!mail.send && !mail.reply)) return 'Email cannot be sent yet. Connect it on the Connections page.';
      const m = letter(p);
      if (m.bad) return m.bad;
      if (!okId(p.n)) return 'Please check the email again before sending.';
      const sent = await store.get('ph-sent').catch(() => null);
      const seen = Array.isArray(sent) ? sent : [];
      if (seen.includes(p.n)) return 'That email was already sent.';
      await store.set('ph-sent', [p.n, ...seen].slice(0, 30));
      try {
        if (m.re) await mail.reply(m.re, m.text); else await mail.send(m.to, m.subject, m.text);
      } catch (e) {
        log('phone-mail', { ok: false, kind: e.kind || 'error' });
        // No clear answer: it may have gone out, so it is not offered again.
        return 'Email did not confirm that it was sent. Look in your Sent mail before trying again.';
      }
      log('phone-mail', { ok: true });
      return 'Your email was sent.';
    }
    default: return '';
  }
}
function letter(p) {
  const re = /^[0-9a-zA-Z]{6,40}$/.test(String(p.re || '')) ? String(p.re) : '';
  const m = { re, to: line(p.to, 120), subject: line(p.subject, 150), text: para(p.text, re ? 2000 : 8000) };
  if (!re && !EMAIL.test(m.to)) m.bad = 'That email address does not look right.';
  else if (!m.text) m.bad = 'Please type your email first.';
  return m;
}

async function view(p, ctx) {
  const { store, f: form, base, mail, maps, now, weather, icon } = ctx;
  let v = Object.prototype.hasOwnProperty.call(NAME, String(p.v || '')) ? String(p.v) : 'home';
  if (p.v === 'new' || p.a === 'phreview') v = 'mail';
  const f = (a, inner, cls = '') => form(a, `<input type="hidden" name="v" value="${v}">${inner}`, cls);
  const to = (q, inner, cls = '') => `<a class="${cls}" href="${base}/shop?p=apps${q}">${inner}</a>`;
  const hid = (o) => Object.entries(o).map(([n, x]) => `<input type="hidden" name="${n}" value="${esc(x)}">`).join('');
  const x = (a, id, name) => f(a, `${hid({ id })}<button class="ghost small" aria-label="Delete ${esc(name)}">Delete</button>`, 'inline');
  const st = settingsLib.clean((await store.get('settings').catch(() => null)) || {});
  const at = (st.homeZip && lookupZip(st.homeZip)) || NYC;
  const tz = Z.tzOf(at.lat, at.lon);
  const td = Z.localDay(now(), tz);
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const today = iso(td.y, td.m, td.d);
  const noon = (d) => Date.parse(d + 'T17:00:00Z');
  const nice = (d) => new Date(noon(d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
  const when = (ms) => new Date(ms).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const jew = (d) => Z.dayInfo(at.lat, at.lon, noon(d));
  // The coming candle lighting and the end of that Shabbos or Yom Tov.
  const shabbos = () => {
    const out = [];
    let lit = false;
    for (let i = 0; i < 10; i++) {
      const j = Z.dayInfo(at.lat, at.lon, noon(today) + i * 86400000);
      const say = (ms) => esc(Z.sayClock(ms, tz).replace(/ ([AP]) M/, ' $1M'));
      if (Number.isFinite(j.candles)) { out.push(`<tr><td>Candle lighting, ${esc(nice(iso(j.day.y, j.day.m, j.day.d)))}</td><td><b>${say(j.candles)}</b></td></tr>`); lit = true; } else if (lit) { out.push(`<tr><td>Nightfall, ${esc(nice(iso(j.day.y, j.day.m, j.day.d)))}</td><td><b>${say(j.t.tzeis)}</b></td></tr>`); break; }
    }
    return out.length ? `<h3>Shabbos and Yom Tov</h3><table class="keys">${out.join('')}</table>` : '';
  };
  let back = '', body = '', title = NAME[v];

  if (v === 'home') {
    const mine = await more.installed(store);
    const miss = await reminders.missedList(store);
    const j = jew(today);
    const evs = (await rows(store, 'ph-cal')).filter((e) => e.d === today).sort((a, b) => (a.h < b.h ? -1 : 1));
    body = `<div class="phtop"><p class="phtime" data-clock="m">&nbsp;</p><p>${esc(nice(today))}<br>${esc(j.hebrew)}</p>${evs.length ? `<p class="phnext">${to('&v=cal', `Today: ${esc(evs[0].t)}${evs[0].h ? ' at ' + clock12(evs[0].h) : ''}${evs.length > 1 ? ` and ${evs.length - 1} more` : ''}`)}</p>` : ''}${miss.length ? `<p class="phnext">${to('&v=rem', `${icon('notifications')} ${miss.length === 1 ? '1 reminder' : miss.length + ' reminders'} you may have missed`)}</p>` : ''}</div>
<ul class="phgrid">${APPS.filter((a) => more.isOn(mine, a)).map((a) => `<li><a href="${base}/shop?p=apps&v=${a.v}"><span class="appi" style="background:${a.c}">${icon(a.mi)}</span><span>${a.name}</span></a></li>`).join('')}</ul>`;
  } else if (v === 'mail') {
    const fields = (m) => (m.re ? hid({ re: m.re }) + `<p>Reply to <b>${esc(m.to)}</b></p>` + hid({ to: m.to }) : `<label class="f">To <input name="to" type="email" required maxlength="120" list="phto" value="${esc(m.to)}"></label><label class="f">Subject <input name="subject" maxlength="150" value="${esc(m.subject)}"></label>`) + `<label class="f">Your email <textarea name="text" rows="7" required maxlength="${m.re ? 2000 : 8000}">${esc(m.text)}</textarea></label>`;
    const write = async (m) => {
      const ppl = await rows(store, 'ph-people');
      const book = await store.get('book').catch(() => null);
      const list = [...ppl.map((y) => [y.n, y.e]), ...(Array.isArray(book) ? book : []).map((y) => [y && y.name, y && y.email])].filter(([, e]) => e);
      return f('phreview', `${fields(m)}<datalist id="phto">${list.map(([n, e]) => `<option value="${esc(e)}">${esc(n)}</option>`).join('')}</datalist><button>Check it before sending</button>`);
    };
    back = '&v=mail';
    if (!mail) { back = ''; body = `<p>Your email is not connected yet.</p><p><a class="btn" href="${base}/shop?p=connect">Connect email</a></p>`; } else if (p.a === 'phreview') {
      const m = letter(p);
      title = m.bad ? 'Write an email' : 'Check it';
      body = m.bad ? `<p class="warn">${esc(m.bad)}</p>${await write(m)}` : `<p><b>To:</b> ${esc(m.to)}</p>${m.re ? '' : `<p><b>Subject:</b> ${esc(m.subject || 'none')}</p>`}<div class="phtext">${esc(m.text)}</div>${f('phsend', `${hid({ re: m.re, to: m.to, subject: m.subject, text: m.text, n: newId() })}<button class="big">Send it now</button>`)}<details><summary>Change it</summary>${await write(m)}</details>`;
    } else if (p.v === 'new') { title = 'Write an email'; body = await write({ re: '', to: EMAIL.test(String(p.to || '')) ? p.to : '', subject: '', text: '' }); } else if (/^[0-9a-zA-Z]{6,40}$/.test(String(p.i || '')) && !p.a) {
      try {
        const m = await mail.get(p.i);
        title = 'Email';
        body = `<h3>${esc(m.subject)}</h3><p class="muted">From ${esc(m.from)}${m.date ? ' · ' + esc(when(m.date)) : ''}</p>${m.attachments.length ? `<p class="muted">Attached: ${m.attachments.map(esc).join(', ')}</p>` : ''}<div class="phtext">${esc(m.text)}</div>${m.hidden || !mail.reply ? '' : `<details><summary><b>Reply</b></summary>${await write({ re: p.i, to: m.fromAddr || m.from, subject: '', text: '' })}</details>`}`;
      } catch { body = '<p>This email could not be opened right now. Please try again.</p>'; }
    } else {
      back = '';
      try {
        const { ids, more } = await mail.list('in:inbox');
        const pg = Math.max(0, Math.min(9, parseInt(p.pg, 10) || 0));
        const got = await Promise.all(ids.slice(pg * MAIL_SHOW, (pg + 1) * MAIL_SHOW).map((id) => mail.get(id).then((m) => ({ ...m, id }), () => null)));
        const ok = got.filter(Boolean);
        body = `${mail.send ? `<p>${to('&v=new', `${icon('edit')} Write an email`, 'btn')}</p>` : ''}<ul class="phlist">${ok.map((m) => `<li>${to('&v=mail&i=' + m.id, `<b>${m.unread ? '<span class="pill on">New</span> ' : ''}${esc(m.from)}</b><span>${esc(m.subject)}</span><span class="muted">${m.date ? esc(when(m.date)) : ''}</span>`)}</li>`).join('')}</ul>${ok.length < got.length ? '<p class="muted">Some emails were slow to load. Reload to try again.</p>' : ''}${got.length ? '' : '<p>No emails here.</p>'}<p class="row">${pg ? to(`&v=mail&pg=${pg - 1}`, 'Newer', 'btn out') : ''}${ids.length > (pg + 1) * MAIL_SHOW && pg < 9 ? to(`&v=mail&pg=${pg + 1}`, 'Older', 'btn out') : ''}</p>${more && pg === 9 ? '<p class="muted">Older emails are in your Gmail.</p>' : ''}`;
      } catch { body = '<p>Email was slow to answer. Please try again in a minute.</p>'; }
    }
  } else if (v === 'people') {
    const l = (await rows(store, 'ph-people')).sort((a, b) => a.n.localeCompare(b.n));
    body = `<label class="f">Search <input type="search" data-find="phpeople" autocomplete="off"></label><ul class="phlist" id="phpeople">${l.map((c) => `<li data-name="${esc((c.n + ' ' + c.ph).toLowerCase())}"><div><b>${esc(c.n)}</b>${c.ph ? `<a href="tel:${esc(c.ph)}">${esc(c.ph)}</a>` : ''}${c.e ? to('&v=new&to=' + encodeURIComponent(c.e), esc(c.e)) : ''}${x('phpersondel', c.id, c.n)}</div></li>`).join('')}</ul><p class="muted" id="phpeople-none"${l.length ? ' hidden' : ''}>No contacts here.</p>
<details${l.length ? '' : ' open'}><summary><b>Add a contact</b></summary>${f('phperson', '<label class="f">Name <input name="n" required maxlength="50"></label><label class="f">Phone number <input name="ph" type="tel" maxlength="25"></label><label class="f">Email <input name="e" type="email" maxlength="120"></label><button>Add</button>')}</details>`;
  } else if (v === 'cal') {
    const d = day(p.d) || today;
    const [y, m] = d.split('-').map(Number);
    const all = await rows(store, 'ph-cal');
    const start = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mon = (n) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
    const { HDate } = require('@hebcal/core');
    const cells = Array.from({ length: len }, (_, i) => { const k = iso(y, m, i + 1); const hd = new HDate(new Date(y, m - 1, i + 1)); return `<td${k === d ? ' class="sel"' : ''}>${to('&v=cal&d=' + k, `<b>${i + 1}</b><small>${hd.getDate()}</small>${all.some((e) => e.d === k) ? '<i aria-label="has plans"></i>' : ''}`)}</td>`; });
    const cellsAll = [...Array(start).fill('<td></td>'), ...cells];
    const weeks = []; for (let i = 0; i < cellsAll.length; i += 7) weeks.push(`<tr>${cellsAll.slice(i, i + 7).join('')}</tr>`);
    const j = jew(d);
    const mine = all.filter((e) => e.d === d).sort((a, b) => (a.h < b.h ? -1 : 1));
    body = `<div class="phmon">${to('&v=cal&d=' + mon(-1), '‹', 'btn out')}<b>${new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })}</b>${to('&v=cal&d=' + mon(1), '›', 'btn out')}</div>
<table class="phcal"><tr>${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((t) => `<th>${t}</th>`).join('')}</tr>${weeks.join('')}</table>
<h3>${esc(nice(d))}</h3><p class="muted">${esc([j.hebrew, ...(Array.isArray(j.events) ? j.events : [])].join(' · '))}</p>
<ul class="phlist">${mine.map((e) => `<li><div><b>${esc(e.t)}</b>${e.h ? `<span>${clock12(e.h)}</span>` : ''}${x('pheventdel', e.id, e.t)}</div></li>`).join('')}</ul>${mine.length ? '' : '<p>Nothing planned.</p>'}
${f('phevent', `${hid({ d })}<label class="f">Add to this day <input name="t" required maxlength="100"></label><label class="f">Time (optional) <input name="h" type="time"></label><button>Add</button>`)}`;
  } else if (v === 'maps') {
    const saved = (st.places || []).find((q) => /home|house/i.test(q.name)) || (st.places || [])[0];
    const from = p.a === 'phroute' ? line(p.from, 120) : saved ? saved.address : '', dest = line(p.a === 'phroute' ? p.dest : '', 120);
    const mode = ['drive', 'bus', 'walk'].includes(p.mode) ? p.mode : 'drive';
    let out = '';
    if (!maps) out = `<p>Directions need a Google Maps key.</p><p><a class="btn" href="${base}/shop?p=connect">Go to Connections</a></p>`;
    else if (from && dest) {
      try {
        const r = await maps.route(from, dest, mode);
        out = r ? `<h3>${esc(r.duration)}, ${esc(r.distance)}</h3>${r.via ? `<p class="muted">By ${esc(r.via)}${r.extraTrafficMin > 1 ? `, ${r.extraTrafficMin} minutes slower than usual` : ''}</p>` : ''}<ol>${r.steps.map((s) => `<li>${esc(typeof s === 'string' ? s : s.text || '')}</li>`).join('')}</ol><p class="muted">Directions from Google Maps. Follow the signs on the road.</p>` : '<p>No way there was found. Try the full address.</p>';
      } catch { out = '<p>Those directions could not be found right now. Try the full address.</p>'; }
    }
    body = `${maps ? f('phroute', `<label class="f">From <input name="from" required maxlength="120" value="${esc(from)}"></label><label class="f">To <input name="dest" required maxlength="120" value="${esc(dest)}"></label><label class="f">How <select name="mode">${[['drive', 'By car'], ['bus', 'By bus or train'], ['walk', 'Walking']].map(([k, n]) => `<option value="${k}"${k === mode ? ' selected' : ''}>${n}</option>`).join('')}</select></label><button>Get directions</button>`) : ''}${out}`;
  } else if (v === 'weather') {
    const zip = /^\d{5}$/.test(String(p.zip || '')) ? p.zip : st.homeZip;
    const z = zip ? lookupZip(zip) : null;
    let out = zip && !z ? '<p>That ZIP code was not found.</p>' : '';
    if (z) { try { const l = await weather.forecast(z.lat, z.lon); out = `<ul class="phlist">${l.slice(0, 8).map((w) => `<li><div><b>${esc(w.name)}${w.temp === null ? '' : `: ${w.temp}°`}</b><span>${esc(w.text)}</span></div></li>`).join('')}</ul><p class="muted">From the National Weather Service.</p>`; } catch { out = '<p>The weather could not be read right now.</p>'; } }
    body = `<form method="get" action="${base}/shop"><input type="hidden" name="p" value="apps"><input type="hidden" name="v" value="weather"><label class="f">ZIP code <input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" required value="${esc(zip || '')}"></label><button>Show</button></form>${out}`;
  } else if (v === 'zmanim') {
    const j = Z.dayInfo(at.lat, at.lon, now());
    const all = Z.upcoming(j, 0);
    body = `<h3>${esc(j.hebrew)}</h3><p class="muted">${st.homeZip ? 'At home, ZIP code ' + esc(st.homeZip) : 'New York City. Save your home ZIP code in Settings for your own zmanim.'}</p><table class="keys">${all.map((q) => `<tr><td>${esc(q.name.charAt(0).toUpperCase() + q.name.slice(1))}</td><td><b>${esc(Z.sayClock(q.t, j.tz).replace(/ ([AP]) M/, ' $1M'))}</b></td></tr>`).join('')}</table>${shabbos()}`;
  } else if (v === 'notes') {
    const l = await rows(store, 'ph-notes');
    const one = okId(p.i) && !p.a ? l.find((n) => n.id === p.i) : null;
    if (one) { const n = (await store.get('ph-note-' + one.id)) || {}; back = '&v=notes'; body = f('phnote', `${hid({ id: one.id })}<label class="f">Your note <textarea name="text" rows="12" maxlength="3000" required>${esc(n.t)}</textarea></label><button>Save</button>`) + x('phnotedel', one.id, 'this note'); } else body = `${f('phnote', '<label class="f">New note <textarea name="text" rows="4" maxlength="3000" required></textarea></label><button>Save</button>')}<ul class="phlist">${l.map((n) => `<li>${to('&v=notes&i=' + n.id, `<b>${esc(n.t)}</b><span class="muted">${esc(when(n.at))}</span>`)}</li>`).join('')}</ul>`;
  } else if (v === 'todo') {
    const l = await rows(store, 'ph-todo');
    body = `${f('phtodo', '<label class="f">Add something to do <input name="t" required maxlength="120"></label><button>Add</button>')}<ul class="phlist">${l.map((t) => `<li><div><span class="${t.done ? 'phdone' : ''}">${esc(t.t)}</span><span class="row">${f('phtododone', `${hid({ id: t.id })}<button class="small">${t.done ? 'Not done' : 'Done'}</button>`, 'inline')}${x('phtododel', t.id, t.t)}</span></div></li>`).join('')}</ul>${l.length ? '' : '<p>Nothing to do.</p>'}`;
  } else if (v === 'calc') {
    const K = [['C', 'Clear'], ['<', 'Delete a digit', '⌫'], ['%', 'Percent'], ['/', 'Divide', '÷'], '7', '8', '9', ['*', 'Times', '×'], '4', '5', '6', ['-', 'Minus', '−'], '1', '2', '3', ['+', 'Plus'], '0', ['.', 'Point'], ['=', 'Equals']];
    body = `<div data-calc tabindex="0" role="group" aria-label="Calculator"><output class="phout" aria-live="polite">0</output><div class="phkeys">${K.map((k) => (Array.isArray(k) ? `<button type="button" data-k="${esc(k[0])}" aria-label="${k[1]}" class="${k[0] === '=' ? 'wide' : 'ghost'}">${esc(k[2] || k[0])}</button>` : `<button type="button" data-k="${k}" class="num">${k}</button>`)).join('')}</div></div>`;
  } else if (v === 'clock') {
    body = `<p class="phtime" data-clock="s">&nbsp;</p><h3>Timer</h3><div data-timer><label class="f">Minutes <input type="number" min="1" max="600" value="10"></label><output class="phout">0:00</output><p class="row"><button type="button" data-go-timer>Start</button><button type="button" class="ghost" data-stop-timer>Stop</button></p><p class="muted">Keep this page open. It beeps when the time is up.</p></div><h3>Stopwatch</h3><div data-watch><output class="phout">0:00.0</output><p class="row"><button type="button" data-w-go>Start</button><button type="button" class="ghost" data-w-zero>Clear</button></p></div><h3>Other places</h3><table class="keys">${[['Jerusalem', 'Asia/Jerusalem'], ['London', 'Europe/London'], ['Antwerp', 'Europe/Brussels'], ['New York', 'America/New_York'], ['Chicago', 'America/Chicago'], ['Los Angeles', 'America/Los_Angeles'], ['Melbourne', 'Australia/Melbourne']].map(([n, z]) => `<tr><td>${n}</td><td><b data-zone="${z}">${esc(new Date(now()).toLocaleString('en-US', { timeZone: z, weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</b></td></tr>`).join('')}</table>`;
  } else if (v === 'web') body = await require('./apps').render({ store, f, base });
  let scripts = '';
  if (Object.prototype.hasOwnProperty.call(more.VIEWS, v)) {
    const u = { store, ctx, apps: APPS, esc, line, para, day, clock12, rows, newId, okId, f, to, hid, x, icon, base, now, today, tz, when, nice, s: /^[a-z]{1,8}$/.test(String(p.s || '')) ? p.s : '' };
    const r = await more.VIEWS[v](p, u);
    body = r.body; if (r.title) title = r.title; if (r.back) back = r.back;
    scripts = r.scripts ? require('./phoneapps-js').tags[r.scripts] : '';
  }
  const call = { cal: ['calendar', 'What do I have tomorrow?'], todo: ['todo', 'My to-do list'], notes: ['notes', 'My notes'], people: ['hearnumber', "What is Moshe's number?"] }[v];
  if (call) body += `<p class="muted">Away from the computer? Call your Dialjet line and say "${call[1]}" or press ${shortKeys(call[0])}.</p>`;
  const bar = v === 'home' ? '' : `<div class="phbar">${to(back || '', icon('arrow_back') + '<span class="vh">Back</span>', 'phback')}<h2>${esc(title)}</h2></div>`;
  return `<section class="myph${v === 'home' ? ' phhome' : ''}" aria-label="My phone"><div class="phsc">${bar}<div class="phin">${ctx.msg ? `<p class="msg" role="status">${esc(ctx.msg)}</p>` : ''}${body}</div></div>${to('', '<span class="vh">Home screen</span>', 'phbtn')}</section>${scripts}${v === 'home' ? '<p class="muted">This phone is yours alone. It opens only with your PIN, and what you save stays in your own Dialjet.</p>' : ''}`;
}
module.exports = { APPS, act, view };
