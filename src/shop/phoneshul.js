'use strict';
// The Shuls app of My phone: when and where the next minyan is.
//   Next      every coming minyan near home, soonest first
//   My shuls  the owner's own shuls, with times they typed or a shul's
//             website gave, and a week's page to print
//   Find      a shul by name or town
//   Offices   Mincha at work and on the road
// Times come from the printed lists (src/shultimes.js) with their date, from
// the owner, or from the shul's own website, read only when they press.
// Everything saved is only in the owner's own storage (ph-shul, ph-shulweb).
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const { lookupZip } = require('../zips');
const { place } = require('../localask');
const Z = require('../zmanim');
const T = require('../shultimes');
const UI = require('./phoneui');
const { esc, icon, opt } = UI;
const KEY = 'ph-shul', WEB = 'ph-shulweb', MOST = 40;
const APPS = [{ v: 'shul', name: 'Shuls', mi: 'synagogue', c: '#1f4a6b', cat: 'Every day', about: 'The next minyan near you, davening times, and your own shuls with their times.' }];
const FULL = 'There is no more room. Please delete something first.';
const CARD = 'That looks like a card number, so it was not saved.';
const enc = encodeURIComponent;
const MI = [[3, '2 miles'], [8, '5 miles'], [16, '10 miles'], [40, '25 miles']];
const okUrl = (v) => { const t = String(v || '').trim(); if (!t) return ''; try { const x = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); return x.hostname.includes('.') && !/^[\d.]+$/.test(x.hostname) && !x.username && !x.port ? x.toString().slice(0, 200) : ''; } catch { return ''; } };
const word = (x) => [x.s && `Shacharis ${x.s}`, x.m && `Mincha ${x.m}`, x.a && `Maariv ${x.a}`].filter(Boolean).join('; ').replace(/;\s*(?=(sun|mon|tue|wed|thu|fri|\d))/gi, '; ');
const timesOf = (x) => [...T.parse(x.s || '', 's'), ...T.parse(x.m || '', 'm'), ...T.parse(x.a || '', 'a')];
// A saved shul as the same thing a list's shul is.
function own(x) {
  const l = x.k ? T.byId(x.k) : null, z = lookupZip(x.z || '') || null, t = timesOf(x);
  return { ...(l || {}), id: x.k || 'own-' + x.id, my: x, name: x.n, address: x.ad || (l && l.address) || '', city: x.c || (l && l.city) || (z && z.city) || '', lat: l && l.lat != null ? l.lat : z ? z.lat : null, lng: l && l.lng != null ? l.lng : z ? z.lon : null,
    times: t.length ? t : (l && l.times) || [], from: t.length ? (x.w ? 'the shul\'s website' : 'you') : l ? l.from : '', date: t.length ? '' : l ? l.date : '', old: t.length ? false : l ? l.old : false, at: x.at || 0, url: x.u || '' };
}
const ACTS = {
  async phshulfav(p, u) {
    const l = await u.rows(u.store, KEY), k = u.line(p.sk, 120), was = l.find((x) => x.k && x.k === k);
    if (was) { if (was.s || was.m || was.a || was.o) return 'You saved times or a note for this shul. Open it under My shuls to delete it.'; await u.store.set(KEY, l.filter((x) => x !== was)); return 'Removed from My shuls.'; }
    const s = T.byId(k); if (!s) return 'That shul is not in the list any more.';
    if (l.length >= MOST) return FULL;
    return (await u.put(u.store, KEY, [...l, { id: u.newId(), k, n: s.name, c: s.city, z: s.zip }])) ? 'Saved in My shuls.' : FULL;
  },
  async phshulsave(p, u) {
    const l = await u.rows(u.store, KEY), was = l.find((x) => x.id === p.id), k = u.line(p.sk, 120), s = k ? T.byId(k) : null;
    const x = { ...(was || {}), id: was ? was.id : u.newId(), n: u.line(p.n, 70), ad: u.line(p.ad, 100), c: u.line(p.c, 40), z: /^\d{5}$/.test(p.z || '') ? p.z : '', o: u.line(p.o, 160), u: okUrl(p.url), s: u.line(p.ts, 300), m: u.line(p.tm, 300), a: u.line(p.ta, 300), at: u.now() };
    if (s) x.k = k; else if (was && was.k) x.k = was.k;
    if (!x.n) return 'Please type the name of the shul.';
    if ([x.n, x.ad, x.o, x.s, x.m, x.a].some((v) => hasCard(v))) return CARD;
    if (decency.badName(x.n) || decency.badText(`${x.ad} ${x.c} ${x.o} ${x.s} ${x.m} ${x.a}`) || (x.u && decency.badName(x.u.replace(/[^a-z0-9]+/gi, ' ')))) return 'That cannot be saved here.';
    if (p.url && !x.u) return 'That website address does not look right.';
    for (const [w, v] of [['Shacharis', x.s], ['Mincha', x.m], ['Maariv', x.a]]) if (v && !T.parse(v, w === 'Shacharis' ? 's' : w === 'Mincha' ? 'm' : 'a').length) return `Please type the ${w} times like this: 7:00, 8:00, Sunday 8:30.`;
    // What the website gave stays marked so, unless the owner changed it.
    if (was && was.w && (was.s || '') === x.s && (was.m || '') === x.m && (was.a || '') === x.a) x.at = was.at; else delete x.w;
    if (!was && l.length >= MOST) return FULL;
    return (await u.put(u.store, KEY, was ? l.map((y) => (y === was ? x : y)) : [...l, x])) ? 'Saved.' : FULL;
  },
  phshuldel: (p, u) => u.del(KEY),
  // The shul's own website, read now. It costs nothing when the website is
  // known; finding the website may use one search of the owner's own.
  async phshulweb(p, u) {
    const l = await u.rows(u.store, KEY), k = u.line(p.sk, 120), s = k ? T.byId(k) : null, was = l.find((x) => (p.id ? x.id === p.id : x.k && x.k === k));
    const n = was ? was.n : s && s.name; if (!n) return 'That shul is not here any more.';
    if (!u.ctx.minyan) return 'This does not work on this website yet.';
    const r = await u.ctx.minyan.site(n, (was && was.c) || (s && s.city) || '', (was && was.u) || '').catch(() => null);
    if (!r || (!r.url && !r.times)) return u.ctx.minyan.canFind || (was && was.u) ? 'No website was found for this shul. If you know its address, press Change and type it in.' : 'Type the shul\'s website under Change, and then press this again.';
    const t = T.fromWeb(r.times), any = t.s || t.m || t.a;
    if (!any) return 'The website opened, but it has no weekday times that can be read. You can type them under Change.';
    const x = { ...(was || { id: u.newId(), k, n: s.name, c: s.city, z: s.zip }), ...t, u: r.url, w: 1, at: u.now() };
    if (!was && l.length >= MOST) return FULL;
    return (await u.put(u.store, KEY, was ? l.map((y) => (y === was ? x : y)) : [...l, x])) ? 'Saved from the shul\'s website. Please check that they are right.' : FULL;
  },
  // More minyanim around a town, from the web. Two searches of the owner's own.
  async phshularea(p, u) {
    if (!u.ctx.minyan || !u.ctx.minyan.canFind) return 'This needs the search key, once, on the Connections page.';
    const z = lookupZip(/^\d{5}$/.test(p.zip || '') ? p.zip : u.st.homeZip || ''); if (!z) return 'Please type your ZIP code first.';
    const r = await u.ctx.minyan.area(`${z.city} ${z.state}`).catch(() => null);
    if (!r) return 'The search did not answer. Please try again in a minute.';
    const list = r.filter((x) => x.name && !decency.badName(x.name) && !decency.badText(x.addr || '')).map((x) => ({ n: String(x.name).slice(0, 70), ad: String(x.addr || '').slice(0, 100), ...T.fromWeb(x.times), u: okUrl(x.url), ph: x.phone && !decency.badNumber(x.phone) ? x.phone : '' })).filter((x) => x.s || x.m || x.a || x.u || x.ph).slice(0, 30);
    await u.store.set(WEB, { zip: z.zip, at: u.now(), list });
    const n = list.filter((x) => x.s || x.m || x.a).length;
    return n ? `Found times for ${n} ${n === 1 ? 'shul' : 'shuls'} on the web.` : list.length ? 'Found shuls, but none that write weekday times on a website.' : 'Nothing new was found on the web.';
  },
};

const P3 = [['s', 'Shacharis', 'wb_twilight'], ['m', 'Mincha', 'light_mode'], ['a', 'Maariv', 'bedtime']];
async function shul(p, u) {
  const { to, f, hid } = u, a = String(p.a || '');
  const saved = await u.rows(u.store, KEY), mine = saved.map(own);
  let s = u.s; if (a === 'phshularea') s = 'next';
  const zip = /^\d{5}$/.test(String(p.zip || '')) ? p.zip : u.st.homeZip || '', z = lookupZip(zip) || null;
  const lat = z ? z.lat : u.at.lat, lng = z ? z.lon : u.at.lon, zq = p.zip && z ? '&zip=' + zip : '';
  const TAB = ['shul', [['&v=shul', 'Next', 'schedule'], ['&v=shul&s=mine', 'My shuls', 'bookmark'], ['&v=shul&s=find', 'Find', 'search'], ['&v=shul&s=work', 'At work', 'groups']], '&v=shul' + (['mine', 'find', 'work'].includes(s) ? '&s=' + s : '')];
  const nowMs = u.now(), info = Z.dayInfo(lat, lng, nowMs), at = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: info.tz, hour: 'numeric', minute: '2-digit' });
  const src = (x) => (x.from === 'you' ? 'Times you typed' : x.from === 'the shul\'s website' ? `From the shul's website${x.at ? ', ' + esc(u.when(x.at).split(',').slice(0, 1).join('')) : ''}` : `${x.from ? 'From ' + esc(x.from) : 'From our list'}${x.date && !String(x.from).includes(x.date) ? ', ' + esc(x.date) : ''}`);
  const link = (x) => (x.my ? '&v=shul&s=one&id=' + x.my.id : '&v=shul&s=one&sk=' + enc(x.id));
  const miles = (x) => (x.km > 0.5 ? `about ${Math.max(1, Math.round(x.km * 0.621))} mi` : x.km != null ? 'near you' : '');
  const zform = (sx, extra = '') => `<form method="get" action="${u.base}/shop">${hid({ p: 'apps', v: 'shul', ...(sx ? { s: sx } : {}) })}<div class="psrch"><input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" required value="${esc(zip)}" placeholder="ZIP code" aria-label="ZIP code">${extra}<button>Show</button></div></form>`;
  const today = (x) => { const d = T.onDay(x.times, info); return P3.map(([k, n]) => { const y = d.filter((t) => t.p === k); return y.length ? `<span><b>${n}</b> ${esc(y.slice(0, 8).map((t) => T.how(t)).join(', '))}${y.length > 8 ? ' and more' : ''}</span>` : ''; }).join(''); };
  const row = (x) => `<li>${to(link(x), `${UI.dot(x.my ? '#8a5a12' : '#1f4a6b', x.my ? 'bookmark' : 'synagogue')}<span class="g"><b>${esc(x.name)}</b><span class="muted">${esc([x.address, x.city, x.km != null && !x.my ? miles(x) : ''].filter(Boolean).join(', '))}</span>${today(x)}</span>`, 'prow')}</li>`;

  // One shul: its week.
  if (s === 'one' || s === 'edit') {
    const sv = u.okId(p.id) && !(a === 'phshuldel') ? saved.find((x) => x.id === p.id) : null, k = u.line(p.sk, 120), viaK = !sv && k ? saved.find((x) => x.k === k) : null;
    const x = sv || viaK ? own(sv || viaK) : k ? T.byId(k) : null;
    if (s === 'edit' && (!a || u.bad)) {
      const m = x && x.my, L0 = x && !m ? { n: x.name, ad: x.address, c: x.city, z: x.zip } : {}, v = u.bad ? { n: p.n, ad: p.ad, c: p.c, z: p.z, o: p.o, u: p.url, s: p.ts, m: p.tm, a: p.ta } : { ...L0, ...(m || {}) };
      // The list's own words, ready to correct.
      if (!u.bad && x && x.times.length && !(m && (m.s || m.m || m.a))) for (const y of ['s', 'm', 'a']) v[y] = T.week(x.times.filter((t) => t.p === y)).map((w) => `${w.days.replace(/^(.*), (summer|winter)$/, '$2 $1')} ${w.times}`).join('; ');
      return { back: x ? link(x) : '&v=shul&s=mine', title: x ? 'Change' : 'Add a shul', body: `${f('phshulsave', `${hid({ s: 'edit', ...(m ? { id: m.id } : {}), ...(x && !String(x.id).startsWith('own-') ? { sk: x.id } : {}) })}<label class="f">Name of the shul <input name="n" required maxlength="70" value="${esc(v.n || '')}"></label><h3>Weekday times</h3><p class="muted">Like this: 7:00, 8:00, Sunday 8:30. Or: 15 min before shkia. A time that changes: winter 8:15; summer 9:30.</p>${P3.map(([y, n]) => `<label class="f">${n} <input name="t${y}" maxlength="300" value="${esc(v[y] || '')}"></label>`).join('')}<h3>Where</h3><label class="f">Address <input name="ad" maxlength="100" value="${esc(v.ad || '')}"></label><div class="pick2"><label class="f">Town <input name="c" maxlength="40" value="${esc(v.c || '')}"></label><label class="f">ZIP code <input name="z" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" value="${esc(v.z || '')}"></label></div><label class="f">Website, if it has one <input name="url" maxlength="200" value="${esc(v.u || '')}" autocomplete="off"></label><label class="f">Note <input name="o" maxlength="160" value="${esc(v.o || '')}" placeholder="Nusach, side entrance, who to ask"></label><button>Save</button>`)}` };
    }
    if (!x) return { tab: TAB, back: '&v=shul&s=mine', body: a ? '' : '<p>That shul is not here any more.</p>', ...(a === 'phshulsave' || a === 'phshuldel' ? { title: 'My shuls', body: `<ul class="phlist">${mine.map(row).join('')}</ul>` } : {}) };
    const addr = [x.address, x.city].filter(Boolean).join(', '), real = x.address && !/^p\.? ?o\.? box/i.test(x.address), wk = T.week(x.times), m = x.my, ids = m ? { id: m.id } : { sk: x.id };
    const nx = T.onDay(x.times, info).filter((t) => Number.isFinite(t.ms) && t.ms > nowMs).sort((b, c) => b.ms - c.ms)[0];
    return { tab: TAB, back: '&v=shul', title: 'Shul', head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="phero pshul"><b style="font-size:26px;line-height:32px">${esc(x.name)}</b><p>${icon('location_on')} ${esc(addr || 'No address in the list')}</p>${nx ? `<p><b>Next: ${T.P[nx.p]} ${esc(at(nx.ms))}</b></p>` : ''}</div>
<div class="pact">${real ? to('&v=maps&dest=' + enc(addr), icon('directions_car') + 'Directions') : ''}${m ? to('&v=shul&s=edit&id=' + m.id, icon('edit') + 'Change') : f('phshulfav', `${hid({ s: 'one', sk: x.id })}<button>${icon('bookmark')}Save</button>`) + to('&v=shul&s=edit&sk=' + enc(x.id), icon('edit') + 'Type times')}${f('phshulweb', `${hid({ s: 'one', ...ids })}<button>${icon('language')}Read its website</button>`)}</div>
${wk.length ? `<h3>Weekday davening</h3><div class="pcard">${P3.map(([k2, n, i]) => { const l = wk.filter((w) => w.p === k2); return l.length ? `<div class="pdav"><h4>${icon(i)} ${n}</h4>${l.map((w) => `<div><span>${esc(w.days)}</span><b>${esc(w.times)}</b></div>`).join('')}</div>` : ''; }).join('')}</div><p class="muted">${src(x)}.${x.old ? ' This is an older list.' : ''} Times change with the season, so confirm with the shul.</p>` : UI.empty('schedule', 'We have no times for this shul yet.', '<p class="muted">Press "Read its website", or type the times once and they stay here.</p>')}${m && m.o ? `<p><b>Note:</b> ${esc(m.o)}</p>` : ''}${x.mail && real ? '<p class="muted">This is its mailing address, and the minyan may be somewhere else.</p>' : ''}${m ? `<p>${u.x('phshuldel', m.id, m.n, { s: 'mine' })}</p>` : ''}` };
  }

  if (s === 'mine') return { tab: TAB, title: 'My shuls', head: UI.printBtn('<span class="vh">Print</span>'), fab: ['&v=shul&s=edit', 'Add a shul', 'add'], body: mine.length ? `<p class="muted">Today, ${esc(u.nice(u.today))}</p><ul class="phlist">${mine.map(row).join('')}</ul>` : UI.empty('bookmark', 'Your own shuls, with their times on one page.', '<p class="muted">Press Save on any shul, or add one yourself.</p>') };

  if (s === 'find') {
    const q = u.line(p.q, 60), no = hasCard(q) ? CARD : q && (decency.badName(q) || decency.badText(q)) ? 'That cannot be searched here.' : '';
    let l = [], head = '';
    if (q && !no) { const t = place(q), n = T.named(q, '', 40); l = [...mine.filter((x) => x.name.toLowerCase().includes(q.toLowerCase())), ...n.filter((x) => !mine.some((y) => y.id === x.id))]; if (l.length < 3 && t && Number.isFinite(t.lat)) { l = T.near(t.lat, t.lon, 6, 60); head = `Shuls in ${t.city}`; } else head = `Shuls called "${q}"`; }
    else if (!no) { l = T.near(lat, lng, 6, 60); head = `Near ${z ? z.city : 'New York City'}`; }
    return { tab: TAB, title: 'Find a shul', fab: ['&v=shul&s=edit', 'Add a shul', 'add'], body: `<form method="get" action="${u.base}/shop" role="search">${hid({ p: 'apps', v: 'shul', s: 'find' })}<div class="psrch"><input name="q" type="search" maxlength="60" value="${esc(q)}" placeholder="Name of a shul, or a town" aria-label="Name of a shul, or a town"><button aria-label="Search">${icon('search')}</button></div></form>${zform('find')}${no ? `<p class="warn">${no}</p>` : l.length ? `<h3>${esc(head)}</h3><p class="muted">The ones with times are first.</p><ul class="phlist">${l.map(row).join('')}</ul>` : UI.empty('search', 'No shul was found. Try one word of its name.')}` };
  }

  if (s === 'work') {
    const W = require('../community-data').work.filter((x) => !decency.badName(x[0])), areas = [...new Set(W.map((x) => x[3]))].sort();
    const nm = (x) => (/^\(no name/i.test(x[0]) ? 'Ask at the address' : x[0]);
    return { tab: TAB, title: 'Mincha at work', head: UI.printBtn('<span class="vh">Print</span>'), body: `<p class="muted">Offices, stores and rest stops: ${W.length} minyanim.</p><div class="psrch"><input type="search" data-find="phwork" autocomplete="off" placeholder="Search a town or a place" aria-label="Search a town or a place"></div><div id="phwork">${areas.map((n) => `<h3>${esc(n)}</h3><ul class="phlist">${W.filter((x) => x[3] === n).map((x) => `<li data-name="${esc(x.slice(0, 4).join(' ').toLowerCase())}"><div class="prow"><span class="g"><b>${esc(nm(x))}</b><span class="muted">${to('&v=maps&dest=' + enc(x[1]), esc(x[1]), 'plnk')}</span><span class="muted">${esc(String(x[4]).slice(0, 4))} list</span></span><b class="end pwhen">${esc(x[2])}</b></div></li>`).join('')}</ul>`).join('')}</div><p id="phwork-none" role="status" hidden>Nothing with those words.</p><p class="muted">From ${esc([...new Set(W.map((x) => String(x[5]).replace(/\s*\(.*\)$/, '')))].slice(0, 4).join(', '))}. Call before you count on one.</p>` };
  }

  // The next minyanim.
  const km = MI.some((x) => String(x[0]) === p.r) ? Number(p.r) : 8, pk = ['s', 'm', 'a'].includes(p.k) ? p.k : '';
  const tmrw = p.d === '1', dn = tmrw ? info.day && Date.parse(`${u.today}T17:00:00Z`) + 86400000 : 0;
  const web = await u.store.get(WEB).catch(() => null), webL = web && Array.isArray(web.list) && web.zip === zip ? web.list : [];
  const extra = [...mine.filter((x) => x.times.length), ...webL.filter((x) => x.s || x.m || x.a).map((x, i) => ({ id: 'web-' + i, name: x.n, address: x.ad, city: '', times: timesOf(x), web: x }))];
  const r = T.next(lat, lng, { now: nowMs, p: pk, km, extra: extra.map((x) => ({ ...x, web: x.web })), ...(tmrw ? { day: dn } : {}) });
  const rest = r.info.shabbos || r.info.yomTov, min = (ms) => { const n = Math.round((ms - nowMs) / 60000); return n < 0 ? `started ${-n} min ago` : n < 2 ? 'now' : n < 60 ? `in ${n} min` : `in ${Math.floor(n / 60)} hr${n % 60 ? ` ${n % 60} min` : ''}`; };
  const q0 = `${zq}${km !== 8 ? '&r=' + km : ''}${tmrw ? '&d=1' : ''}`, groups = [];
  for (const x of r.list.slice(0, 80)) { const g = groups[groups.length - 1]; if (g && g.ms === x.ms) g.l.push(x); else groups.push({ ms: x.ms, l: [x] }); }
  const t = r.info.t, end = (k) => ({ s: [['Zman Krias Shema', t.shma], ['Zman tefilla', t.tfila]], m: [['Mincha gedola', t.mg], ['Shkia', t.shkia]], a: [['Shkia', t.shkia], ['Nightfall', t.tzeis]] })[k];
  const cur = pk || (nowMs < t.chatzos ? 's' : nowMs < t.shkia ? 'm' : 'a');
  const one = (x) => { const inner = `<span class="g"><b>${esc(x.shul.name)}${x.shul.mine && x.shul.my ? ` <span class="ptag">Mine</span>` : ''}</b><span class="muted">${T.P[x.p]}${x.rel ? ', ' + esc(T.how(x)) : ''}${x.shul.address ? '. ' + esc(x.shul.address) : ''}${x.shul.km != null && !x.shul.mine ? '. ' + (miles(x.shul)[0].toUpperCase() + miles(x.shul).slice(1)) : ''}</span>${x.shul.web ? '<span class="muted">From the web, please check</span>' : ''}</span>`; return x.shul.web ? `<div class="prow">${inner}</div>` : to(link(x.shul), inner, 'prow'); };
  return { tab: TAB, body: `<div class="phero pshul"><p>${esc(z ? z.city : 'New York City')}, ${tmrw ? 'tomorrow' : 'now'}</p>${rest ? `<b class="n" style="font-size:30px;line-height:36px">${r.info.shabbos ? 'Shabbos' : 'Yom Tov'}</b><p>Only weekday times are kept here.</p>` : r.list[0] ? `<b class="n">${esc(at(r.list[0].ms))}</b><p>${T.P[r.list[0].p]} at ${esc(r.list[0].shul.name)}${tmrw ? '' : ', ' + min(r.list[0].ms)}</p>` : '<b class="n" style="font-size:26px;line-height:32px">No minyan in our lists right now</b>'}<div class="pzm">${end(cur).map(([n, ms]) => `<span>${n} <b>${esc(at(ms))}</b></span>`).join('')}</div></div>
${UI.chips(to, [['', 'All'], ...P3].map((x) => [`&v=shul${x[0] ? '&k=' + x[0] : ''}${q0}`, x[1]]), `&v=shul${pk ? '&k=' + pk : ''}${q0}`)}
<details${p.zip || p.r ? ' open' : ''}><summary>Another place, day or distance</summary><form method="get" action="${u.base}/shop">${hid({ p: 'apps', v: 'shul', ...(pk ? { k: pk } : {}) })}<div class="pick2"><label class="f">ZIP code <input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" value="${esc(zip)}"></label><label class="f">How far <select name="r">${opt(MI, km)}</select></label></div><label class="f">When <select name="d">${opt([['', 'Today'], ['1', 'Tomorrow']], tmrw ? '1' : '')}</select></label><button>Show</button></form></details>
${groups.length ? `<ol class="pboard">${groups.map((g) => `<li><div class="t"><b>${esc(at(g.ms))}</b>${tmrw ? '' : `<span>${min(g.ms)}</span>`}</div><div class="w">${g.l.map(one).join('')}</div></li>`).join('')}</ol>${r.list.length > 80 ? '<p class="muted">The first 80 are shown. Choose one tefilla or a smaller distance to see the rest.</p>' : ''}` : rest ? '' : UI.empty('synagogue', `Our lists have no times ${pk ? 'for ' + T.P[pk] + ' ' : ''}within ${MI.find((x) => x[0] === km)[1]} ${tmrw ? 'for tomorrow' : 'for the rest of today'}.`, `<p>${to(`&v=shul${pk ? '&k=' + pk : ''}${zq}&d=1`, 'See tomorrow', 'btn')} ${to(`&v=shul&r=40${pk ? '&k=' + pk : ''}${zq}`, 'Look farther', 'btn out')}</p>`)}
${r.words.length ? `<details><summary><b>${r.words.length} more with no clock time</b></summary><ul class="phlist">${r.words.slice(0, 60).map((x) => `<li><div class="prow">${x.shul.web ? `<span class="g"><b>${esc(x.shul.name)}</b></span>` : to(link(x.shul), `<span class="g"><b>${esc(x.shul.name)}</b><span class="muted">${T.P[x.p]} ${esc(x.w || T.how(x))}</span></span>`, 'prow g')}</div></li>`).join('')}</ul></details>` : ''}
<div class="pcard"><h3>Not every shul is in the lists</h3><p>${to('&v=shul&s=edit', `${icon('add')} Add my shul`, 'btn')}</p>${u.ctx.minyan && u.ctx.minyan.canFind && z ? `${f('phshularea', `${hid({ zip })}<button class="ghost">${icon('language')} Look on the web around ${esc(z.city)}</button>`)}<p class="muted">Uses two searches from your own search account.${webL.length ? ` Last time: ${esc(u.when(web.at))}.` : ''}</p>` : ''}${webL.filter((x) => !(x.s || x.m || x.a)).length ? `<details><summary>Shuls found with no times</summary>${webL.filter((x) => !(x.s || x.m || x.a)).map((x) => `<p><b>${esc(x.n)}</b>${x.ad ? `<br><span class="muted">${esc(x.ad)}</span>` : ''}${/^\d{10}$/.test(x.ph || '') ? `<br><a href="tel:+1${x.ph}">(${x.ph.slice(0, 3)}) ${x.ph.slice(3, 6)}-${x.ph.slice(6)}</a>` : ''}</p>`).join('')}</details>` : ''}</div>
<p class="muted">Distances are from the middle of a ZIP code. Times come from printed lists, each with its date, and they change with the season: open a shul to see where its times are from.</p>` };
}
module.exports = { APPS, ACTS, VIEWS: { shul }, KEY, own };
