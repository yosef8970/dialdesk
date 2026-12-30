'use strict';
// The Trips app of My phone: family trips by kind, by place, by drive and by
// weather (src/trips.js), trips the owner saved, and one planned day with its
// stops and a packing list. Nothing outside is loaded and nothing costs
// money. Saved things are only in the owner's own storage (ph-outing, ph-outday).
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const { lookupZip } = require('../zips');
const R = require('../trips');
const UI = require('./phoneui');
const { esc, icon, opt } = UI;
const KEY = 'ph-outing', DAYKEY = 'ph-outday';
const APPS = [{ v: 'trips', name: 'Trips', mi: 'explore', c: '#2d6e2a', cat: 'Family', about: 'More than a thousand family trips: by kind, distance, price and weather, with a day planner.' }];
const FULL = 'There is no more room. Please delete something first.', CARD = 'That looks like a card number, so it was not saved.', NO = 'That cannot be saved here.';
const enc = encodeURIComponent, PAGE = 20;
const FAR = [['', 'Any distance'], ['30', '30 minutes'], ['60', '1 hour'], ['90', '1 and a half hours'], ['120', '2 hours'], ['180', '3 hours']];
const PLACE = [['', 'Indoors or outdoors'], ['indoor', 'Indoors'], ['outdoor', 'Outdoors']];
const PACK = ['Sandwiches and drinks', 'Snacks', 'Water', 'Siddur and bentchers', 'Tefillin', 'Wipes and tissues', 'Garbage bags', 'Extra clothing', 'Jackets', 'Hats and sunscreen', 'First aid kit', 'Stroller', 'Phone charger', 'Cash and EZ Pass', 'Directions, printed'];
const kd = (t) => R.KINDS[R.KIND[t.kind]] || R.KINDS[R.KINDS.length - 1];
const phone10 = (v) => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}/.test(d) ? d.slice(0, 10) : ''; };
const tel = (d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
const dayRec = async (u) => { const d = (await u.store.get(DAYKEY).catch(() => null)) || {}; return { d: u.day(d.d), h: /^\d\d:\d\d$/.test(d.h || '') ? d.h : '10:00', stops: Array.isArray(d.stops) ? d.stops.filter((x) => x && x.k).slice(0, 8) : [], pack: Array.isArray(d.pack) ? d.pack.filter((x) => x && x.t).slice(0, 60) : PACK.map((t, i) => ({ id: 'p' + i, t })), o: String(d.o || '').slice(0, 400) }; };
const keepDay = async (u, d) => { if (Buffer.byteLength(JSON.stringify(d)) > u.max) return FULL; await u.store.set(DAYKEY, d); return ''; };

const ACTS = {
  async phtripsave(p, u) {
    const t = R.byId(u.line(p.tk, 90)); if (!t) return 'That trip is not in the list any more.';
    const l = await u.rows(u.store, KEY), k = R.idOf(t), was = l.find((x) => x.k === k);
    if (was) { await u.store.set(KEY, l.filter((x) => x !== was)); return 'Removed from your saved trips.'; }
    if (l.length >= 80) return FULL;
    return (await u.put(u.store, KEY, [{ id: u.newId(), k, n: t.name }, ...l])) ? 'Saved.' : FULL;
  },
  async phtripnote(p, u) {
    const l = await u.rows(u.store, KEY), x = l.find((y) => y.id === p.id); if (!x) return '';
    const o = u.line(p.o, 200); if (hasCard(o)) return CARD; if (o && decency.badText(o)) return NO;
    const y = { ...x, o, done: p.done === '1' ? 1 : 0 }; if (p.d && u.day(p.d)) y.d = u.day(p.d);
    return (await u.put(u.store, KEY, l.map((z) => (z === x ? y : z)))) ? 'Saved.' : FULL;
  },
  phtripdel: (p, u) => u.del(KEY),
  async phtripstop(p, u) {
    const d = await dayRec(u), i = parseInt(p.i, 10);
    if (p.do === 'add') {
      const t = R.byId(u.line(p.tk, 90)); if (!t) return 'That trip is not in the list any more.';
      const k = R.idOf(t); if (d.stops.some((x) => x.k === k)) return 'That is already in your day.';
      if (d.stops.length >= 8) return 'A day can have 8 stops.';
      d.stops.push({ k, n: t.name, m: 120 });
    } else if (!d.stops[i]) return '';
    else if (p.do === 'off') d.stops.splice(i, 1);
    else if (p.do === 'up' && i) d.stops.splice(i - 1, 0, d.stops.splice(i, 1)[0]);
    else if (p.do === 'stay') d.stops[i].m = Math.max(15, Math.min(600, parseInt(p.m, 10) || 120));
    return (await keepDay(u, d)) || (p.do === 'add' ? 'Added to your day.' : 'Saved.');
  },
  async phtripday(p, u) {
    const d = await dayRec(u), o = u.para(p.o, 400); if (hasCard(o)) return CARD; if (o && decency.badText(o)) return NO;
    Object.assign(d, { d: u.day(p.d), h: /^\d\d:\d\d$/.test(p.h || '') ? p.h : d.h, o });
    return (await keepDay(u, d)) || 'Saved.';
  },
  async phtrippack(p, u) {
    const d = await dayRec(u);
    if (p.do === 'add') { const t = u.line(p.t, 60); if (!t) return 'Please type what to bring.'; if (hasCard(t)) return CARD; if (decency.badText(t)) return NO; if (d.pack.length >= 60) return FULL; d.pack.push({ id: u.newId(), t }); } else if (p.do === 'all') d.pack.forEach((x) => { delete x.y; });
    else { const x = d.pack.find((y) => y.id === p.id); if (!x) return ''; if (p.do === 'off') d.pack = d.pack.filter((y) => y !== x); else if (x.y) delete x.y; else x.y = 1; }
    return (await keepDay(u, d)) || (p.do === 'add' ? 'Added.' : '');
  },
  async phtripclear(p, u) { const d = await dayRec(u); d.stops = []; d.d = ''; d.o = ''; d.pack.forEach((x) => { delete x.y; }); await keepDay(u, d); return 'Cleared.'; },
};

async function trips(p, u) {
  const { to, f, hid } = u, a = String(p.a || ''), saved = await u.rows(u.store, KEY), s = u.s;
  const z = /^\d{5}$/.test(String(p.zip || '')) ? lookupZip(p.zip) : null, at = z || u.at, from = z ? z.city : u.st.homeZip ? 'your home' : 'New York City';
  const where = { lat: at.lat, lng: at.lon };
  const TAB = ['trips', [['&v=trips', 'Explore', 'explore'], ['&v=trips&s=list', 'Search', 'search'], ['&v=trips&s=saved', 'Saved', 'bookmark'], ['&v=trips&s=day', 'My day', 'route']], '&v=trips' + (['list', 'saved', 'day'].includes(s) ? '&s=' + s : '')];
  const isSaved = (t) => saved.some((x) => x.k === R.idOf(t));
  const oneLink = (t) => '&v=trips&s=one&tk=' + enc(R.idOf(t));
  const pic = (t) => UI.dot(kd(t)[3], kd(t)[2]);
  const card = (t) => `<li>${to(oneLink(t), `${pic(t)}<span class="g"><b>${esc(t.name)}</b><span class="muted">${esc([kd(t)[1], t.town || String(t.address).split(',').slice(-2, -1)[0], t.st].filter(Boolean).join(', '))}</span><span class="ptags">${t.mins != null ? `<i>${esc(R.drive(t.km))}</i>` : ''}${t.cost === 'free' ? '<i class="ok">Free</i>' : ''}${/indoor|both/.test(t.type) ? '<i>Indoors</i>' : ''}${isSaved(t) ? '<i class="ok">Saved</i>' : ''}</span></span>`, 'prow')}</li>`;
  const all = R.all();

  if (s === 'one') {
    const t = R.byId(u.line(p.tk, 90));
    if (!t) return { tab: TAB, back: '&v=trips', body: '<p>That trip is not in the list any more.</p>' };
    const k = R.idOf(t), km = R.km(where.lat, where.lng, t.lat, t.lng), g = kd(t), ph = phone10(t.phone), okPh = ph && !decency.badNumber(ph), sv = saved.find((x) => x.k === k), txt = (v) => (v && !decency.badText(v) ? esc(v) : '');
    const near = Number.isFinite(t.lat) ? R.find({ lat: t.lat, lng: t.lng }).filter((x) => x.i !== t.i && x.km < 20).slice(0, 5) : [];
    const oldY = Number(t.year) && Number(u.today.slice(0, 4)) - Number(t.year) >= 2;
    const facts = [['payments', 'Price', t.cost === 'free' && !/\$/.test(t.price || '') ? 'Free' : t.price, oldY ? ` <span class="muted">(in ${esc(t.year)})</span>` : ''], ['schedule', 'Hours', t.hours, oldY ? ` <span class="muted">(in ${esc(t.year)})</span>` : ''], ['directions_car', 'The drive', [Number.isFinite(km) ? `${R.drive(km)} from ${from}` : '', t.drive ? `From Lakewood: ${t.drive}` : '', t.drive3].filter(Boolean).join('. ')], ['groups', 'Ages', t.agesText || ({ little: 'Good for little children', teens: 'Good for teens' })[t.ages] || ''], ['home', 'Where', { indoor: 'Indoors', outdoor: 'Outdoors', both: 'Indoors and outdoors' }[t.type] || ''], ['location_on', 'Address', t.address]].filter((x) => x[2] && txt(String(x[2])));
    return { tab: TAB, back: p.b === 'day' ? '&v=trips&s=day' : p.b === 'saved' ? '&v=trips&s=saved' : `&v=trips&s=list&g=${t.kind}`, title: g[1], head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="phero ptrip" style="--tc:${g[3]}"><span class="big" aria-hidden="true">${icon(g[2])}</span><b style="font-size:27px;line-height:33px">${esc(t.name)}</b><p>${esc([t.town, t.st].filter(Boolean).join(', ') || t.address)}</p></div>
<div class="pact">${f('phtripsave', `${hid({ s: 'one', tk: k })}<button aria-pressed="${!!sv}">${icon('bookmark')}${sv ? 'Saved' : 'Save'}</button>`)}${to('&v=maps&dest=' + enc(/\d/.test(t.address) ? t.address : `${t.name}, ${t.address}`), icon('directions_car') + 'Directions')}${f('phtripstop', `${hid({ s: 'one', tk: k, do: 'add' })}<button>${icon('route')}Add to my day</button>`)}${okPh ? `<a href="tel:+1${ph}">${icon('call')}Call</a>` : ''}</div>
${txt(t.details) ? `<p style="font-size:18px;line-height:27px">${txt(t.details)}</p>` : ''}
<div class="pcard pfacts">${facts.map(([i, n, v, x]) => `<div>${icon(i)}<span><b>${n}</b><br>${txt(String(v))}${x || ''}</span></div>`).join('')}${okPh ? `<div>${icon('call')}<span><b>Phone</b><br><a href="tel:+1${ph}" style="font-size:20px">${tel(ph)}</a></span></div>` : ''}</div>
${(t.tags || []).length ? `<h3>Good to know</h3><div class="ptags big">${t.tags.filter((x) => R.TAGS[x]).map((x) => `<i>${esc(R.TAGS[x])}</i>`).join('')}</div>` : ''}
${sv ? `<details><summary><b>My note</b></summary>${f('phtripnote', `${hid({ s: 'one', tk: k, id: sv.id })}<label class="chk"><input type="checkbox" name="done" value="1"${sv.done ? ' checked' : ''}> We went there</label><label class="f">Note <input name="o" maxlength="200" value="${esc(sv.o || '')}" placeholder="Bring sweaters. Park in back."></label><button>Save</button>`)}</details>` : ''}
${near.length ? `<h3>Close to there</h3><ul class="phlist">${near.map((x) => card({ ...x, mins: null })).join('')}</ul>` : ''}
<p class="muted">From ${esc(t.src)}${t.src2 ? ' and ' + esc(t.src2) : ''}. Places change their hours and prices, and some close, so call first. Decide for yourself if a place fits your family, and when.</p>` };
  }

  if (s === 'saved') {
    const l = saved.map((x) => ({ x, t: R.byId(x.k) })), un = l.filter((y) => !y.x.done), dn = l.filter((y) => y.x.done);
    const li = ({ x, t }) => `<li><div class="prow">${t ? to(oneLink(t) + '&b=saved', `${pic(t)}<span class="g"><b>${esc(x.n)}</b><span class="muted">${esc([t.town, t.st].filter(Boolean).join(', '))}</span>${x.o ? `<span>${esc(x.o)}</span>` : ''}</span>`, 'prow g') : `<span class="g">${esc(x.n)}</span>`}${u.x('phtripdel', x.id, x.n, { s: 'saved' })}</div></li>`;
    return { tab: TAB, title: 'Saved trips', head: UI.printBtn('<span class="vh">Print</span>'), body: l.length ? `${un.length ? `<h3>To do one day</h3><ul class="phlist">${un.map(li).join('')}</ul>` : ''}${dn.length ? `<h3>We went there</h3><ul class="phlist">${dn.map(li).join('')}</ul>` : ''}` : UI.empty('bookmark', 'Press Save on any trip to keep it here.', `<p>${to('&v=trips', 'Find a trip', 'btn')}</p>`) };
  }

  if (s === 'day') {
    const d = await dayRec(u), st = d.stops.map((x) => ({ x, t: R.byId(x.k) })), left = d.pack.filter((x) => !x.y).length;
    const c12 = (m) => u.clock12(`${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    let m = +d.h.slice(0, 2) * 60 + +d.h.slice(3), pt = { lat: u.at.lat, lng: u.at.lon }, ok = true;
    const line = st.map(({ x, t }, i) => { const k = t ? R.km(pt.lat, pt.lng, t.lat, t.lng) : Infinity, dm = R.minutes(k); if (dm == null) ok = false; else m += dm; const come = m; m += x.m || 120; if (t && Number.isFinite(t.lat)) pt = { lat: t.lat, lng: t.lng };
      return `<li><b>${i + 1}</b><div class="g"><b>${t ? to(oneLink(t) + '&b=day', esc(x.n), 'plnk') : esc(x.n)}</b><span class="muted">${ok ? `Drive ${esc(R.drive(k))}. There ${c12(come)} to ${c12(m)}` : 'Drive time not known'}${t && t.address ? '. ' + esc(t.address) : ''}</span><div class="row">${f('phtripstop', `${hid({ s: 'day', i, do: 'stay' })}<select name="m" data-auto aria-label="How long there">${opt([[30, '30 minutes'], [60, '1 hour'], [90, '1.5 hours'], [120, '2 hours'], [180, '3 hours'], [240, '4 hours'], [360, '6 hours']], x.m)}</select><noscript><button class="small">Set</button></noscript>`, 'inline')}${i ? f('phtripstop', `${hid({ s: 'day', i, do: 'up' })}<button class="ghost small">Earlier</button>`, 'inline') : ''}${f('phtripstop', `${hid({ s: 'day', i, do: 'off' })}<button class="ghost small" aria-label="Take ${esc(x.n)} out">Take out</button>`, 'inline')}</div></div></li>`; }).join('');
    const back = st.length && ok ? R.minutes(R.km(pt.lat, pt.lng, u.at.lat, u.at.lon)) : null;
    return { tab: TAB, title: 'My day', head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="phero ptrip" style="--tc:#2f6b3a"><span class="big" aria-hidden="true">${icon('route')}</span><b style="font-size:27px;line-height:33px">${d.d ? esc(u.nice(d.d)) : 'A day out'}</b><p>${st.length ? `${st.length} ${st.length === 1 ? 'stop' : 'stops'}, leaving ${c12(+d.h.slice(0, 2) * 60 + +d.h.slice(3))}${back != null ? `, home about ${c12(m + back)}` : ''}` : 'Add trips, see when you will be where, and pack.'}</p></div>
${st.length ? `<ol class="psteps">${line}</ol>` : UI.empty('explore', 'Press "Add to my day" on a trip.', `<p>${to('&v=trips', 'Find a trip', 'btn')}</p>`)}
<details${st.length && !d.d ? ' open' : ''}><summary><b>Date, time and notes</b></summary>${f('phtripday', `${hid({ s: 'day' })}<div class="pick2"><label class="f">Date <input type="date" name="d" value="${esc(d.d)}"></label><label class="f">Leaving at <input type="time" name="h" value="${esc(d.h)}"></label></div><label class="f">Notes <textarea name="o" rows="2" maxlength="400">${esc(d.o)}</textarea></label><button>Save</button>`)}</details>${d.o ? `<p>${esc(d.o)}</p>` : ''}
${st.length ? `<p class="row">${to(`&v=cal&s=edit&d=${d.d || u.today}&t=${enc(('Trip: ' + st.map((y) => y.x.n).join(', ')).slice(0, 95))}`, `${icon('calendar_month')} Put in my calendar`, 'btn out')}${f('phtripclear', `${hid({ s: 'day' })}<button class="ghost" data-sure="Clear the whole day?">Start over</button>`, 'inline')}</p>` : ''}
<h3>What to bring</h3><p class="muted">${left ? `${left} left to pack` : 'Everything is packed'}</p><ul class="phlist">${d.pack.map((x) => `<li><div class="prow">${f('phtrippack', `${hid({ s: 'day', id: x.id, do: 'mark' })}<button class="pck${x.y ? ' on' : ''}" aria-pressed="${!!x.y}" aria-label="${esc(x.t)}">${icon('check')}</button>`, 'inline')}<span class="g">${x.y ? `<s>${esc(x.t)}</s>` : esc(x.t)}</span>${f('phtrippack', `${hid({ s: 'day', id: x.id, do: 'off' })}<button class="ghost small" aria-label="Remove ${esc(x.t)}">${icon('close')}</button>`, 'inline')}</div></li>`).join('')}</ul>
${f('phtrippack', `${hid({ s: 'day', do: 'add' })}<div class="psrch"><input name="t" maxlength="60" required placeholder="Something else to bring" aria-label="Something else to bring"><button>Add</button></div>`)}<p class="muted">Drive times are close guesses from the distance. Traffic is not counted.</p>` };
  }

  const q = u.line(p.q, 60), no = hasCard(q) ? CARD : q && (decency.badName(q) || decency.badText(q)) ? 'That cannot be searched here.' : '';
  if (s === 'list') {
    const g = R.KINDS.find((x) => x[0] === p.g), ar = R.AREAS.find((x) => x[0] === p.ar && x[0] !== 'near'), max = FAR.some((x) => x[0] && x[0] === p.m) ? p.m : '', pl = ['indoor', 'outdoor'].includes(p.w) ? p.w : '', fr = p.fr === '1' ? '1' : '', tg = R.TAGS[p.t] ? p.t : '', so = ['az', 'new'].includes(p.o) ? p.o : '';
    const l = no ? [] : R.find({ ...where, q, kind: g && g[0], area: ar && ar[0], max: Number(max) || 0, place: pl, cost: fr ? 'free' : '', tag: tg, sort: so }), n = Math.max(0, Math.min(Math.floor(Math.max(0, l.length - 1) / PAGE), parseInt(p.pg, 10) || 0));
    const keep = { ...(q ? { q } : {}), ...(g ? { g: g[0] } : {}), ...(ar ? { ar: ar[0] } : {}), ...(max ? { m: max } : {}), ...(pl ? { w: pl } : {}), ...(fr ? { fr } : {}), ...(tg ? { t: tg } : {}), ...(so ? { o: so } : {}), ...(z ? { zip: p.zip } : {}) };
    const url = (o) => '&v=trips&s=list' + Object.entries({ ...keep, ...o }).filter((x) => x[1] !== '').map((x) => `&${x[0]}=${enc(x[1])}`).join('');
    const on = [q && ['q', `"${q}"`], g && ['g', g[1]], ar && ['ar', ar[1]], max && ['m', 'Within ' + FAR.find((x) => x[0] === max)[1]], pl && ['w', pl === 'indoor' ? 'Indoors' : 'Outdoors'], fr && ['fr', 'Free'], tg && ['t', R.TAGS[tg]]].filter(Boolean);
    return { tab: TAB, back: '&v=trips', title: g ? g[1] : ar ? ar[1] : 'Find a trip', body: `<form method="get" action="${u.base}/shop" role="search">${hid({ p: 'apps', v: 'trips', s: 'list', ...(tg ? { t: tg } : {}) })}<div class="psrch"><input name="q" type="search" maxlength="60" value="${esc(q)}" placeholder="Zoo, boats, a town, a park" aria-label="Search the trips"><button aria-label="Search">${icon('search')}</button></div><details${on.length ? '' : ' open'}><summary>${icon('tune')} Choose</summary><label class="f">Kind <select name="g">${opt([['', 'Every kind'], ...R.KINDS.map((x) => [x[0], x[1]])], g && g[0])}</select></label><label class="f">Where <select name="ar">${opt([['', 'Anywhere'], ...R.AREAS.slice(1)], ar && ar[0])}</select></label><div class="pick2"><label class="f">How far <select name="m">${opt(FAR, max)}</select></label><label class="f">From ZIP code <input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" value="${esc(z ? p.zip : u.st.homeZip || '')}"></label></div><label class="f">Weather <select name="w">${opt(PLACE, pl)}</select></label><label class="f">Order <select name="o">${opt([['', 'Closest first'], ['new', 'Newest first'], ['az', 'A to Z']], so)}</select></label><label class="chk"><input type="checkbox" name="fr" value="1"${fr ? ' checked' : ''}> Only free trips</label><button>Show trips</button></details></form>
${on.length ? `<div class="pbrand">${on.map(([k, t]) => to(url({ [k]: '', pg: '' }), `${esc(t)} ${icon('close')}<span class="vh">Take off</span>`, 'btn out small')).join('')}</div>` : ''}${no ? `<p class="warn">${no}</p>` : l.length ? `<p class="muted" role="status">${l.length.toLocaleString('en-US')} ${l.length === 1 ? 'trip' : 'trips'}${so ? '' : `, closest to ${esc(from)} first`}${n ? `, page ${n + 1}` : ''}</p><ul class="phlist ptl">${l.slice(n * PAGE, (n + 1) * PAGE).map(card).join('')}</ul><p class="row">${n ? to(url({ pg: n - 1 }), 'Before', 'btn out') : ''}${l.length > (n + 1) * PAGE ? to(url({ pg: n + 1 }), 'More', 'btn') : ''}</p>` : UI.empty('explore', 'No trip fits all of that.', `<p>${to('&v=trips&s=list', 'Start again', 'btn')}</p>`)}` };
  }

  // Explore.
  const mo = Number(u.today.slice(5, 7)), winter = mo >= 11 || mo <= 3, fall = mo >= 9 && mo <= 10;
  const near60 = R.find({ ...where, max: 60 }), cnt = {}, ac = {}; for (const t of all) { cnt[t.kind] = (cnt[t.kind] || 0) + 1; ac[t.area] = (ac[t.area] || 0) + 1; }
  // One idea a day, close to home, that changes every morning.
  const seed = [...u.today].reduce((x, c) => (x * 33 + c.charCodeAt(0)) % 99991, 5), pool = near60.filter((t) => (winter ? /indoor|both/.test(t.type) : true) && (t.details || (t.tags || []).length > 1)), idea = pool.length ? pool[seed % pool.length] : null;
  const pick = [['m=30', '30 minutes away', 'near_me'], ['m=60', 'Within an hour', 'directions_car'], ['fr=1', 'Free', 'redeem'], ['w=indoor', 'Rainy day', 'umbrella'], ['t=stroller', 'With a stroller', 'child_care'], ['t=picnic', 'Picnics', 'park'], ...(winter ? [['q=skating', 'Ice skating', 'ac_unit']] : fall ? [['g=farm', 'Picking and farms', 'agriculture']] : [['g=boat', 'Boats', 'directions_boat']]), ['t=falls', 'Waterfalls', 'landscape']];
  return { tab: TAB, body: `<div class="phero ptrip" style="--tc:#2f6b3a"><span class="big" aria-hidden="true">${icon('explore')}</span><p>${near60.length} within an hour of ${esc(from)}</p><b class="n">${all.length.toLocaleString('en-US')} trips</b><p>Where should we go?</p></div>
<form method="get" action="${u.base}/shop" class="psrch" role="search">${hid({ p: 'apps', v: 'trips', s: 'list' })}<input name="q" type="search" maxlength="60" placeholder="Zoo, boats, a town, a park" aria-label="Search the trips"><button aria-label="Search">${icon('search')}</button></form>
<div class="pquick">${pick.map(([k, n, i]) => to('&v=trips&s=list&' + k, `${icon(i)}<span>${n}</span>`)).join('')}</div>
${idea ? `<h3>Today's idea</h3><ul class="phlist ptl">${card(idea)}</ul>` : ''}
<h3>By kind</h3><div class="pgrid pkinds">${R.KINDS.filter((g) => cnt[g[0]]).map((g) => to('&v=trips&s=list&g=' + g[0], `<span class="pic" style="background:${g[3]}" aria-hidden="true">${icon(g[2])}</span><b>${esc(g[1])}</b><span class="muted">${cnt[g[0]]}</span>`, 'ptile')).join('')}</div>
<h3>By place</h3><ul class="phlist">${R.AREAS.filter((x) => ac[x[0]]).map((x) => `<li>${to('&v=trips&s=list&ar=' + x[0], `${icon('location_on')}<span class="g">${esc(x[1])}</span><span class="end muted">${ac[x[0]]}</span>`, 'prow')}</li>`).join('')}</ul>
<p class="muted">From the trip guides of The Monsey View, The Voice of Lakewood, Community Connections and Yazory, and from Been There Done That. For step by step directions by phone, call your Dialjet line and say "directions".</p>` };
}
module.exports = { APPS, ACTS, VIEWS: { trips } };
