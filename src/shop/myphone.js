'use strict';
// My phone: a private phone on the owner's own website. Our own screen and
// our own small apps; nothing is installed and no remote phone is used.
// Everything typed here is kept in the owner's own store (their own Twilio
// account), so no two people's phones mix.
//   view(...)  draws one screen (?p=apps&v=mail)
//   act(...)   does what a form asks and returns the words to show
// Every app opens on the phone's own screen; none leads to another page of
// the website (owner, December 28), and each has its own look
// (guide/phone.css). The apps: src/shop/phonebase.js, src/shop/phoneapps.js,
// src/shop/phoneplus.js, src/shop/phoneshop.js and src/shop/phonedir.js,
// src/shop/phonemail.js and src/shop/phonemore.js.
const { randomBytes } = require('crypto');
const Z = require('../zmanim');
const { lookupZip } = require('../zips');
const settingsLib = require('../settings');
const { shortKeys } = require('../menumap');
const base = require('./phonebase');
const more = require('./phoneapps');
const plusApps = require('./phoneplus');
const shopApp = require('./phoneshop');
const dirApp = require('./phonedir');
const mailApp = require('./phonemail');
const moreApps = require('./phonemore');
const wearApp = require('./phonewear');
// Shuls, Trips and Families: each an app of its own.
const own3 = [require('./phoneshul'), require('./phonetrips'), require('./phonefam'), { APPS: [], ...require('./phonehelp') }];
const reminders = require('../reminders');
const UI = require('./phoneui');
const { esc } = UI;

const line = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const para = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, n);
const newId = () => randomBytes(6).toString('hex');
const okId = (v) => /^[0-9a-f]{12}$/.test(String(v || ''));
const NYC = { lat: 40.7128, lon: -74.006 };
const MAX_ITEM = 15000; // a store item holds 16 KB
const MAX_SEALED = 11000; // sealing makes it a third bigger
const SEALED = /^ph-(health|wallet|drafts|mailset|wear|fam|ask)/;

const APPS = [
  { v: 'mail', name: 'Email', mi: 'mail', c: '#b3261e' },
  { v: 'people', name: 'Contacts', mi: 'contacts', c: '#1f6b4f' },
  { v: 'cal', name: 'Calendar', mi: 'calendar_month', c: '#6b44ad' },
  { v: 'maps', name: 'Maps', mi: 'map', c: '#1f62b5' },
  { v: 'weather', name: 'Weather', mi: 'partly_cloudy_day', c: '#24729b' },
  { v: 'zmanim', name: 'Zmanim', mi: 'synagogue', c: '#8a5a12' },
  { v: 'notes', name: 'Notes', mi: 'sticky_note', c: '#80620a' },
  { v: 'todo', name: 'To do', mi: 'checklist', c: '#2f6b3a' },
  { v: 'calc', name: 'Calculator', mi: 'calculate', c: '#3f4148' },
  { v: 'clock', name: 'Clock', mi: 'schedule', c: '#26262c' },
  { v: 'web', name: 'Websites', mi: 'language', c: '#4d6070' },
  ...more.APPS, ...plusApps.APPS, ...wearApp.APPS, ...moreApps.APPS, ...own3.flatMap((x) => x.APPS),
  { v: 'set', name: 'Settings', mi: 'settings', c: '#5b5e66' },
];
const NAME = Object.fromEntries(APPS.map((x) => [x.v, x.name]));
const ACTS = { ...base.ACTS, ...more.ACTS, ...plusApps.ACTS, ...shopApp.ACTS, ...dirApp.ACTS, ...mailApp.ACTS, ...moreApps.ACTS, ...wearApp.ACTS, ...Object.assign({}, ...own3.map((x) => x.ACTS)) };
const VIEWS = { ...base.VIEWS, ...more.VIEWS, ...plusApps.VIEWS, ...shopApp.VIEWS, ...dirApp.VIEWS, ...mailApp.VIEWS, ...moreApps.VIEWS, ...wearApp.VIEWS, ...Object.assign({}, ...own3.map((x) => x.VIEWS)) };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

async function rows(store, key) { const d = await store.get(key); return Array.isArray(d) ? d.filter((x) => x && x.id) : []; }
async function put(store, key, list) {
  if (Buffer.byteLength(JSON.stringify(list)) > (SEALED.test(key) ? MAX_SEALED : MAX_ITEM)) return false;
  await store.set(key, list);
  return true;
}
const day = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '')); if (!m || +m[1] < 1900 || +m[1] > 2100) return ''; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.toISOString().slice(0, 10) === m[0] ? m[0] : ''; };
const clock12 = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

async function act(a, p, ctx) {
  const { store, now, log = () => {} } = ctx;
  if (!has(ACTS, a)) return '';
  const del = async (key) => { const l = await rows(store, key); const k = l.filter((x) => x.id !== p.id); if (k.length === l.length) return 'Already deleted.'; await store.set(key, k); return 'Deleted.'; };
  const today = reminders.dayOf(now(), (await reminders.place(store)).tz);
  return ACTS[a](p, { store, now, log, line, para, day, rows, put, newId, okId, del, today, apps: APPS, ctx, max: MAX_ITEM, maxSealed: MAX_SEALED });
}

async function view(p, ctx) {
  const { store, f: form, base: site, now, icon } = ctx;
  let v = has(NAME, String(p.v || '')) ? String(p.v) : 'home';
  if (p.v === 'new' || p.a === 'phreview') v = 'mail';
  const f = (a, inner, cls = '') => form(a, `<input type="hidden" name="v" value="${v}">${inner}`, cls);
  const to = (q, inner, cls = '') => `<a class="${cls}" href="${site}/shop?p=apps${esc(q)}">${inner}</a>`;
  const hid = (o) => Object.entries(o).map(([n, x]) => `<input type="hidden" name="${n}" value="${esc(x)}">`).join('');
  const x = (a, id, name, extra = {}) => f(a, `${hid({ id, ...extra })}<button class="ghost small" data-sure="Delete ${esc(name)}?" aria-label="Delete ${esc(name)}">${icon('delete')}</button>`, 'inline');
  const [set, saved, mine, miss] = await Promise.all([base.prefs(store), store.get('settings').catch(() => null), more.installed(store), reminders.missedList(store)]);
  const st = settingsLib.clean(saved || {});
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
  const rest = (where = at, from = today) => {
    const out = [];
    for (let i = 0; i < 10; i++) {
      const j = Z.dayInfo(where.lat, where.lon, noon(from) + i * 86400000), d = iso(j.day.y, j.day.m, j.day.d);
      const say = (ms) => esc(Z.sayClock(ms, j.tz).replace(/ ([AP]) M/, ' $1M').replace(/^(\d+) /, '$1:00 '));
      if (Number.isFinite(j.candles)) out.push(['Candle lighting', d, say(j.candles)]); else if (out.length) { out.push(['Nightfall', d, say(j.t.tzeis)]); break; }
    }
    return out;
  };
  const shabbos = (where, from) => { const l = rest(where, from); return l.length ? `<h3>Shabbos and Yom Tov</h3><div class="pcard">${l.map(([n, d, t]) => `<div class="prow">${icon(n === 'Nightfall' ? 'bedtime' : 'candle')}<span class="g"><b>${n}</b><span class="muted">${esc(nice(d))}</span></span><b class="end">${t}</b></div>`).join('')}</div>` : ''; };
  const me = APPS.find((a) => a.v === v);
  let r;

  if (v === 'home') {
    const [cal, todo, lists] = await Promise.all([rows(store, 'ph-cal'), rows(store, 'ph-todo'), store.get('vm').catch(() => null)]);
    const evs = cal.filter((e) => e.d && reminders.rings(e, today)).sort((a, b) => ((a.h || '') < (b.h || '') ? -1 : 1));
    const clock = new Date(now()).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
    const nxt = evs.find((e) => !e.h || e.h >= clock) || evs[0], left = todo.filter((t) => !t.done), due = left.filter((t) => t.due && t.due <= today).length;
    const fresh = lists && Array.isArray(lists.list) ? lists.list.filter((m) => m && !m.heard).length : 0;
    const badge = { rem: miss.length, todo: due, vm: fresh };
    const j = jew(today), sh = rest()[0];
    const tile = (a) => `<li data-name="${esc((a.name + ' ' + (a.about || '')).toLowerCase())}"><a href="${site}/shop?p=apps&v=${a.v}"><span class="appi" style="--c:${a.c}">${icon(a.mi)}</span><span>${a.name}</span>${badge[a.v] ? `<em class="pbdg">${badge[a.v]}<span class="vh"> new</span></em>` : ''}</a></li>`;
    const on = APPS.filter((a) => more.isOn(mine, a));
    const dock = set.dock.map((d) => on.find((a) => a.v === d)).filter(Boolean), grid = on.filter((a) => !dock.includes(a));
    if (set.abc) grid.sort((a, b) => a.name.localeCompare(b.name));
    r = { body: `<div class="phtop"><p class="phtime" data-clock="m">&nbsp;</p><p>${esc(nice(today))}</p><p>${esc(j.hebrew)}</p></div>
<div class="pwid">${to('&v=cal', `<span>${icon('calendar_month')} Today</span><b>${nxt ? esc(nxt.t) : 'Nothing planned'}</b><span>${nxt ? (nxt.h ? clock12(nxt.h) : 'All day') + (evs.length > 1 ? `, and ${evs.length - 1} more` : '') : 'Tap to add something'}</span>`)}${sh ? to('&v=zmanim', `<span>${icon('candle')} ${sh[0]}</span><b>${sh[2]}</b><span>${esc(nice(sh[1]))}</span>`) : ''}${left.length ? to('&v=todo', `<span>${icon('checklist')} To do</span><b>${left.length} left</b><span>${esc(line(left[0].t, 34))}</span>`) : ''}${miss.length ? to('&v=rem', `<span>${icon('notifications')} Missed</span><b>${miss.length === 1 ? '1 reminder' : miss.length + ' reminders'}</b><span>${esc(line(miss[0].t, 34))}</span>`) : ''}</div>
<form method="get" action="${site}/shop" class="psrch" role="search"><input type="hidden" name="p" value="apps"><input type="hidden" name="v" value="find"><input type="search" name="q" maxlength="60" data-find="phhome" autocomplete="off" placeholder="Search your phone" aria-label="Search your phone"><button aria-label="Search everything">${icon('search')}</button></form><ul class="phgrid" id="phhome">${grid.map(tile).join('')}</ul><p id="phhome-none" role="status" hidden>No app with that name. Press the search button to look in everything you saved.</p>`, foot: `<div class="pdock"><ul class="phgrid">${dock.map(tile).join('')}</ul></div>` };
  } else if (v === 'web') r = { body: await require('./apps').render({ store, f, base: site }) };
  else {
    const u = { store, ctx, st, set, at, tz, noon, jew, iso, shabbos, apps: APPS, mine, esc, line, para, day, clock12, rows, newId, okId, f, to, hid, x, icon, max: MAX_ITEM, maxSealed: MAX_SEALED, base: site, now, today, when, nice, s: /^[a-z]{1,8}$/.test(String(p.s || '')) ? p.s : '',
      // The form was not saved: its screen stays, with what was typed.
      bad: !!p.a && !!ctx.msg && !/^(Added|Saved|Deleted|Cleared|Removed|Ordered|Draft saved)/.test(ctx.msg) };
    r = await VIEWS[v](p, u);
  }
  const call = { cal: ['calendar', 'What do I have tomorrow?'], todo: ['todo', 'My to-do list'], notes: ['notes', 'My notes'], people: ['hearnumber', "What is Moshe's number?"] }[v];
  if (call && !r.back) r.body += `<p class="muted">Away from the computer? Call your Dialjet line and say "${call[1]}" or press ${shortKeys(call[0])}.</p>`;
  const scripts = r.scripts ? require('./phoneapps-js').tags[r.scripts] : '';
  const head = v === 'home' ? '' : `<div class="phbar">${to(r.back || '', icon('arrow_back') + '<span class="vh">Back</span>', 'phback')}<h2>${esc(r.title || NAME[v])}</h2>${r.head ? `<span class="pha">${r.head}</span>` : ''}</div>`;
  const status = `<div class="phst"><span data-clock="m">&nbsp;</span>${to('&v=rem', `${miss.length ? `${icon('notifications')} ${miss.length}<span class="vh"> missed reminders</span>` : '<span class="vh">Reminders</span>' + icon('notifications')}`)}</div>`;
  const color = me ? me.c : '#8c2c2c';
  return `<section class="myph${v === 'home' ? ' phhome' : ''}${r.tab ? ' hastab' : ''}${r.fab ? ' hasfab' : ''}" data-app="${v}"${v === 'home' ? ` data-wall="${set.wall}"` : ''}${set.size ? ` data-size="${set.size}"` : ''}${r.attr || ''} style="${UI.tint(color)}" aria-label="My phone"><div class="phsc" data-keep="${v}-${esc(r.back ? 'x' : p.s || '')}">${status}${head}<div class="phin">${ctx.msg ? `<p class="msg" role="status">${esc(ctx.msg)}</p>` : ''}${r.body}</div>${r.fab ? UI.fab(to, ...r.fab) : ''}${r.foot || ''}${r.tab ? UI.tabs(to, r.tab[1], r.tab[2]) : ''}</div>${to('', '<span class="vh">Home screen</span>', 'phbtn')}</section>${scripts}${v === 'home' ? '<p class="muted">This phone is yours alone. It opens only with your PIN, and what you save stays in your own Dialjet.</p>' : ''}`;
}
module.exports = { APPS, act, view };
