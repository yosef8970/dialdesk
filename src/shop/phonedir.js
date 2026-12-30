'use strict';
// Our own Jewish directory in My phone: businesses, shuls, minyanim at work,
// day trips and papers, from the owner's collected lists (docs/DATA-MAP.md).
//   - The lists hold no phone numbers (rule D3). A number and the hours come
//     from the maps lookup, only when the owner presses for them.
//   - Times are shown with the date of the list they came from.
//   - The owner's private "411" and gemach list keep their own rules: found
//     only by a name (411) or by an item (gemach), a few at a time.
//   - Every name goes through the filter (src/decency.js) when the lists are
//     built, and again for anything typed or found here.
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const { lookupZip } = require('../zips');
const J = require('../jdir-groups');
const UI = require('./phoneui');
const { esc, icon, opt } = UI;
const FAV = 'ph-dirfav', OWN = 'ph-dirown';
const CARD = 'That looks like a card number, so it was not saved.';
const FULL = 'There is no more room. Please delete something first.';
const PAGE = 25;
const data = () => require('../jdir-data');
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const phone10 = (v) => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) ? d : ''; };
const tel = (d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
const mi = (km) => (km * 0.621371).toFixed(1) + ' mi';
const clock = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const DAYS = { sun: 'Sunday', fri: 'Friday', wk: 'not on Sunday' }; // src/localdata.js daysOf
// One listing: [name, group, area, town, address, heading, source, ads].
const word = (w, t) => (' ' + t).includes(' ' + w);
let IX = null;
const index = () => { if (!IX) IX = data().rows.map((r) => norm(`${r[0]} ${r[5]}`)); return IX; };

function search(q, { g = -1, area = -1 } = {}) {
  const ws = norm(q).split(' ').filter((w) => w && !/^(the|a|in|of|and|for)$/.test(w)), ix = index(), out = [];
  data().rows.forEach((r, i) => {
    if ((g >= 0 && r[1] !== g) || (area > 0 && r[2] !== area)) return;
    let score = 0;
    if (ws.length) {
      // A word may also be the kind of business: "plumber", "bakery".
      const gn = norm(J.GROUPS[r[1]][1]);
      for (const w of ws) { const v = w.length > 4 ? w.replace(/(ies|s)$/, '') : w; if (word(v, ix[i])) score += 2; else if (word(v, gn)) score += 1; else return; }
      if (norm(r[0]) === ws.join(' ')) score += 5; else if (norm(r[0]).startsWith(ws[0])) score += 1;
    }
    out.push([i, score]);
  });
  return (ws.length ? out.sort((a, b) => b[1] - a[1] || a[0] - b[0]) : out).map((x) => x[0]);
}

const ACTS = {
  phdirlook: async () => '',
  async phdirfav(p, u) {
    const r = data().rows[parseInt(p.i, 10)]; if (!r) return '';
    const l = await u.rows(u.store, FAV), was = l.find((x) => x.n === r[0] && x.a === r[3]);
    if (was) { await u.store.set(FAV, l.filter((x) => x !== was)); return 'Removed from your favorites.'; }
    return (await u.put(u.store, FAV, [{ id: u.newId(), n: r[0], a: r[3], g: r[1] }, ...l].slice(0, 100))) ? 'Saved to your favorites.' : FULL;
  },
  phdirfavdel: (p, u) => u.del(FAV),
  async phdirown(p, u) {
    const x = { id: u.newId(), n: u.line(p.n, 60), k: Math.max(0, Math.min(J.GROUPS.length - 1, parseInt(p.k, 10) || 0)), p: phone10(p.ph), a: u.line(p.addr, 120), o: u.line(p.o, 160) };
    if (!x.n) return 'Please type a name.';
    if ([x.n, x.a, x.o, p.ph].some((v) => hasCard(v))) return CARD;
    if (p.ph && !x.p) return 'Please type a 10 digit phone number, or leave it empty.';
    if (decency.badName(x.n) || decency.badText(`${x.a} ${x.o}`) || (x.p && decency.badNumber(x.p))) return 'That cannot be saved here.';
    const l = await u.rows(u.store, OWN), was = l.find((y) => y.id === p.id);
    if (was) x.id = was.id;
    return (await u.put(u.store, OWN, was ? l.map((y) => (y === was ? x : y)) : [x, ...l])) ? 'Saved.' : FULL;
  },
  phdirowndel: (p, u) => u.del(OWN),
  phdirpriv: async () => '',
};

async function dir(p, u) {
  const { f, hid, to } = u, D = data(), G = J.GROUPS;
  const a = String(p.a || ''), s = u.s || (/^phdirown/.test(a) ? 'own' : a === 'phdirpriv' ? 'priv' : a === 'phdirfavdel' ? 'fav' : '');
  const favs = await u.rows(u.store, FAV);
  const TABS = [['&v=dir', 'Stores', 'storefront'], ['&v=dir&s=shul', 'Shuls', 'synagogue'], ['&v=dir&s=trips', 'Trips', 'near_me'], ['&v=dir&s=fav', 'Favorites', 'star'], ['&v=dir&s=own', 'Mine', 'edit']];
  const tab = ['dir', TABS, '&v=dir' + (['shul', 'trips', 'fav', 'own'].includes(s) ? '&s=' + s : '')];
  const homeArea = { 'Lakewood': 1 }[(lookupZip(u.st.homeZip || '') || {}).city] || 0;
  const ar = /^[0-4]$/.test(String(p.ar || '')) ? Number(p.ar) : p.s === undefined && p.q === undefined ? homeArea : 0;
  const q = u.line(p.q, 60), no = hasCard(q) ? CARD : decency.badName(q) || decency.badText(q) ? 'That cannot be searched here.' : '';
  const enc = encodeURIComponent;
  const box = (k = '', ph = `Search ${D.rows.length.toLocaleString('en-US')} listings`, where = true) => `<form method="get" action="${u.base}/shop" role="search">${hid({ p: 'apps', v: 'dir', s: 'list', ...(k ? { g: k } : {}) })}<div class="psrch"><input name="q" type="search" maxlength="60" value="${esc(q)}" placeholder="${esc(ph)}" aria-label="${esc(ph)}"><button aria-label="Search">${icon('search')}</button></div>${where ? `<label class="f">Where <select name="ar" data-auto>${opt(J.AREAS.map((x, i) => [i, x[1]]), ar)}</select></label>` : hid({ ar })}</form>`;
  const pic = (g) => UI.dot(G[g][3], G[g][2]);
  const isFav = (r) => favs.some((x) => x.n === r[0] && x.a === r[3]);
  const row = (i, back = '') => { const r = D.rows[i]; return `<li>${to(`&v=dir&s=one&i=${i}${back}`, `${pic(r[1])}<span class="g"><b>${esc(r[0])}</b><span class="muted">${esc([r[5], r[4] || r[3]].filter(Boolean).join(', '))}</span></span>${isFav(r) ? `<span class="end">${icon('star')}<span class="vh">Favorite</span></span>` : ''}`, 'prow')}</li>`; };
  const check = '<p class="muted">From printed community lists. Places move and close, so call before you go.</p>';

  if (s === 'one') {
    const i = parseInt(p.i, 10), r = D.rows[i];
    if (!r) return { tab, back: '&v=dir', body: '<p>That listing is not here any more.</p>' };
    const kind = G.some((x) => x[0] === p.g) ? p.g : '';
    const back = `&v=dir&s=list${kind ? '&g=' + kind : ''}&ar=${ar}${q ? '&q=' + enc(q) : ''}`;
    const where = r[4] || (/ and |other|\//i.test(r[3]) ? '' : r[3]);
    let out = '';
    if (a === 'phdirlook') {
      const maps = u.ctx.maps;
      if (!maps) out = `<p>Phone numbers and hours need a Google Maps key.</p><p><a class="btn out" href="${u.base}/shop?p=connect">Go to Connections</a></p>`;
      else {
        const at = { 1: [40.096, -74.2177], 2: [41.111, -74.068], 3: [40.634, -73.985] }[r[2]] || [u.at.lat, u.at.lon];
        const all = await maps.searchLite(`${r[0]} ${r[4] || r[3]}`, { lat: at[0], lng: at[1], radius: 25000, pages: 1 }).catch(() => null);
        const ws = norm(r[0]).split(' ').filter((w) => w.length > 2);
        // Only a place with the same name: a wrong number is worse than none.
        const hit = (all || []).filter((x) => x.name && !decency.badPlace(x)).map((x) => ({ x, n: ws.filter((w) => word(w, norm(x.name))).length })).filter((y) => ws.length && y.n >= Math.max(1, Math.ceil(ws.length * 0.6))).sort((m, n) => n.n - m.n).slice(0, 3);
        const got = (await Promise.all(hit.map((y) => maps.details(y.x.id).catch(() => null)))).filter((x) => x && !decency.badPlace(x));
        out = !all ? '<p class="warn">The search did not answer. Please try again.</p>' : !got.length ? '<p>Google Maps does not show a place with this name there. It may have moved or closed.</p>' : got.map((x) => { const d = phone10(x.phone), ok = d && !decency.badNumber(d); return `<div class="pcard"><p><b>${esc(x.name)}</b><br><span class="muted">${esc(x.address)}</span></p>${ok ? `<p style="font-size:24px;line-height:32px">${icon('call')} <a href="tel:+1${d}">${tel(d)}</a></p>` : '<p>No phone number is listed.</p>'}<p><b>${x.closed ? 'Closed, for good or for now' : x.openNow === true ? 'Open now' : x.openNow === false ? 'Closed now' : ''}</b>${x.rating ? ` <span class="muted">${x.rating} out of 5 stars (${x.ratings})</span>` : ''}</p>${x.week.length ? `<details><summary>Hours</summary>${x.week.map((w) => `<p>${esc(w)}</p>`).join('')}</details>` : ''}<p class="row">${to('&v=maps&dest=' + enc(x.address), `${icon('directions_car')} Directions`, 'btn out')}${ok ? to(`&v=people&s=edit&n=${enc(x.name.slice(0, 60))}&ph=${d}&ad=${enc(x.address.slice(0, 120))}`, `${icon('person_add')} Save in Contacts`, 'btn out') : ''}</p></div>`; }).join('') + '<p class="muted">From Google Maps, just now.</p>';
      }
    }
    const g = G[r[1]];
    const like = search('', { g: r[1], area: r[2] }).filter((x) => x !== i && r[5] && D.rows[x][5] === r[5]).slice(0, 5);
    return { tab, back, title: g[1], body: `<div class="phero" style="background:linear-gradient(130deg,${g[3]},#17171b 190%)"><p>${esc(r[5] || g[1])}</p><b style="font-size:28px;line-height:34px">${esc(r[0])}</b><p>${icon('location_on')} ${esc(r[4] ? `${r[4]}${r[3] && !r[4].includes(r[3]) ? ', ' + r[3] : ''}` : r[3])}</p></div><div class="pact">${f('phdirlook', `${hid({ s: 'one', i, ar, q, g: kind })}<button>${icon('call')}Phone and hours</button>`)}${where ? to('&v=maps&dest=' + enc(r[4] ? `${r[4]}, ${r[3]}` : `${r[0]}, ${r[3]}`), icon('directions_car') + 'Directions') : ''}${f('phdirfav', `${hid({ s: 'one', i, ar, q, g: kind })}<button aria-pressed="${isFav(r)}">${icon('star')}${isFav(r) ? 'Take off favorites' : 'Favorite'}</button>`)}</div>${out}${like.length ? `<h3>More like this</h3><ul class="phlist">${like.map((x) => row(x, `&ar=${ar}`)).join('')}</ul>` : ''}<p class="muted">Listed in: ${esc(D.srcs[r[6]] || 'a community list')}.</p>${check}` };
  }

  if (s === 'list') {
    if (no) return { tab, back: '&v=dir', body: box() + `<p class="warn">${no}</p>` };
    const gi = G.findIndex((x) => x[0] === p.g), hit = search(q, { g: gi, area: ar }), pg = Math.max(0, Math.min(Math.floor(Math.max(0, hit.length - 1) / PAGE), parseInt(p.pg, 10) || 0));
    const sort = p.az === '1' ? [...hit].sort((x, y) => D.rows[x][0].localeCompare(D.rows[y][0], 'en', { sensitivity: 'base' })) : hit;
    const base = `${gi >= 0 ? '&g=' + G[gi][0] : ''}&ar=${ar}${q ? '&q=' + enc(q) : ''}`, link = (n, az = p.az === '1') => `&v=dir&s=list${base}${az ? '&az=1' : ''}&pg=${n}`;
    // The headings inside a group, to narrow it down.
    const kinds = {}; if (gi >= 0 && !q) for (const i of hit) { const k = D.rows[i][5]; if (k && k.length < 26) kinds[k] = (kinds[k] || 0) + 1; }
    const top = Object.entries(kinds).filter((x) => x[1] > 2).sort((x, y) => y[1] - x[1]).slice(0, 8);
    return { tab, back: '&v=dir', title: gi >= 0 ? G[gi][1] : 'Search', body: `${box(gi >= 0 ? G[gi][0] : '', gi >= 0 ? `Search in ${G[gi][1].toLowerCase()}` : undefined)}${top.length ? `<div class="pbrand">${top.map(([k]) => to(`&v=dir&s=list&g=${G[gi][0]}&ar=${ar}&q=${enc(k)}`, esc(k), 'btn out small')).join('')}</div>` : ''}${hit.length ? `<p class="row"><span class="muted" role="status">${hit.length.toLocaleString('en-US')} ${hit.length === 1 ? 'listing' : 'listings'}${pg ? `, page ${pg + 1}` : ''}</span>${hit.length > 5 ? to(link(0, p.az !== '1'), p.az === '1' ? 'Best known first' : 'A to Z', 'btn out small') : ''}</p><ul class="phlist">${sort.slice(pg * PAGE, (pg + 1) * PAGE).map((i) => row(i, base)).join('')}</ul><p class="row">${pg ? to(link(pg - 1), 'Before', 'btn out') : ''}${hit.length > (pg + 1) * PAGE ? to(link(pg + 1), 'More', 'btn') : ''}</p>` : UI.empty('search', q ? `Nothing called "${esc(q)}" was found${ar ? ' in ' + esc(J.AREAS[ar][1]) : ''}.` : 'No listings here yet.', ar ? `<p>${to(`&v=dir&s=list${gi >= 0 ? '&g=' + G[gi][0] : ''}&ar=0${q ? '&q=' + enc(q) : ''}`, 'Look everywhere', 'btn')}</p>` : `<p>${to('&v=maps&s=near', 'Search Google Maps', 'btn out')}</p>`)}${check}` };
  }

  if (s === 'shul') {
    const L = require('../localdata'), z = /^\d{5}$/.test(String(p.zip || '')) ? p.zip : u.st.homeZip || '', at = z ? lookupZip(z) : null;
    let list = [], head = '';
    if (q && !no) { list = L.shulsNamed(q, { max: 20 }) || []; head = `Shuls called "${esc(q)}"`; } else if (at) { list = L.listShulsNear(at.lat, at.lon, 8, 40); head = `Near ${esc(at.city || z)}`; }
    const P = { s: 'Shacharis', m: 'Mincha', a: 'Maariv' };
    const one = (x) => { if (decency.badName(x.name)) return ''; const t = x.listTimes || [], addr = [x.address, x.city].filter(Boolean).join(', '), real = x.address && !/^p\.? ?o\.? box/i.test(x.address); return `<li><div class="prow">${UI.dot('#8a5a12', 'synagogue')}<span class="g"><b>${esc(x.name)}</b><span class="muted">${esc(addr)}${x.src === 'irs' && real ? ' (its mailing address)' : ''}</span>${t.length ? `<span>${['s', 'm', 'a'].map((k) => { const y = t.filter((w) => w.p === k); return y.length ? `<b>${P[k]}</b> ${y.map((w) => (w.t ? clock(w.t) : `${Math.abs(w.rel.min)} minutes ${w.rel.min < 0 ? 'before' : 'after'} sunset`) + (DAYS[w.days] ? ' ' + DAYS[w.days] : '')).join(', ')}` : ''; }).filter(Boolean).join('<br>')}</span><span class="muted">${x.listFrom ? 'From ' + esc(x.listFrom) + ', ' : 'Our list, '}${esc(x.listDate || 'date not known')}. Confirm with the shul.</span>` : ''}${real ? `<span>${to('&v=maps&dest=' + enc(addr), 'Directions', 'plnk')}</span>` : ''}</span>${x.km > 0.5 ? `<span class="end muted">about ${Math.max(1, Math.round(x.km * 0.621))} mi</span>` : ''}</div></li>`; };
    return { tab, title: 'Shuls', body: `<form method="get" action="${u.base}/shop" role="search">${hid({ p: 'apps', v: 'dir', s: 'shul' })}<div class="psrch"><input name="q" type="search" maxlength="60" value="${esc(q)}" placeholder="Name of a shul" aria-label="Name of a shul"><button aria-label="Search">${icon('search')}</button></div></form><form method="get" action="${u.base}/shop">${hid({ p: 'apps', v: 'dir', s: 'shul' })}<div class="psrch"><input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" value="${esc(z)}" placeholder="ZIP code" aria-label="ZIP code"><button>Near here</button></div></form>${to('&v=dir&s=work', `${UI.dot('#1f6b6b', 'groups')}<span class="g"><b>Minyanim at work and on the road</b><span class="muted">Offices, stores and rest stops</span></span>`, 'prow pcard')}${no ? `<p class="warn">${no}</p>` : list.length ? `<h3>${head}</h3><ul class="phlist">${list.map(one).join('')}</ul>` : q || at ? '<p>No shul was found. Try one word of its name.</p>' : '<p>Type a ZIP code or the name of a shul.</p>'}<p class="muted">Times change with the season. For minyanim right now, call your Dialjet line and say "minyan near me".</p>` };
  }

  if (s === 'work') {
    const W = require('../community-data').work, areas = [...new Set(W.map((x) => x[3]))].sort();
    return { tab, back: '&v=dir&s=shul', title: 'Mincha at work', head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="psrch"><input type="search" data-find="phwork" autocomplete="off" placeholder="Search a town or a place" aria-label="Search a town or a place"></div><div id="phwork">${areas.map((n) => `<h3>${esc(n)}</h3><ul class="phlist">${W.filter((x) => x[3] === n).map((x) => `<li data-name="${esc(x.slice(0, 4).join(' ').toLowerCase())}"><div class="prow"><span class="g"><b>${esc(/^\(no name/i.test(x[0]) ? 'Ask at the address' : x[0])}</b><span class="muted">${to('&v=maps&dest=' + enc(x[1]), esc(x[1]), 'plnk')}</span></span><b class="end">${esc(x[2])}</b></div></li>`).join('')}</ul>`).join('')}</div><p id="phwork-none" role="status" hidden>Nothing with those words.</p><p class="muted">Mincha times from ${esc([...new Set(W.map((x) => x[5]))].slice(0, 2).join(' and '))}, ${esc(u.nice(W.map((x) => x[4]).sort().pop()))}. Call before you count on one.</p>` };
  }

  if (s === 'trips') {
    const T = require('../trips-data'), KIND = [['', 'Every trip'], ['indoor', 'Indoors'], ['outdoor', 'Outdoors'], ['free', 'Free']], k = KIND.some((x) => x[0] === p.k) ? p.k : '';
    const z = u.at, far = (x) => { const c = Math.PI / 180, dy = (x.lat - z.lat) * c, dx = (x.lng - z.lon) * c * Math.cos(z.lat * c); return Math.sqrt(dx * dx + dy * dy) * 6371; };
    const n = parseInt(p.i, 10);
    if (p.i !== undefined && T[n] && !decency.badName(T[n].name)) {
      const x = T[n], d = phone10(x.phone), ok = d && !decency.badNumber(d), txt = (t) => (t && !decency.badText(t) ? esc(t) : '');
      return { tab, back: '&v=dir&s=trips' + (k ? '&k=' + k : ''), title: 'Trip', head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="phero"><b style="font-size:26px;line-height:32px">${esc(x.name)}</b><p>${esc(x.address)}</p></div><div class="pact">${x.address ? to('&v=maps&dest=' + enc(x.address), icon('directions_car') + 'Directions') : ''}${to(`&v=cal&s=edit&t=${enc(x.name.slice(0, 80))}`, icon('calendar_month') + 'Plan it')}</div><div class="pcard">${txt(x.details) ? `<p>${txt(x.details)}</p>` : ''}${[['Hours', x.hours], ['Price', x.price], ['Ages', x.agesText || x.ages], ['The drive', x.drive]].filter((y) => y[1] && txt(y[1])).map((y) => `<p><b>${y[0]}:</b> ${txt(String(y[1]))}</p>`).join('')}${ok ? `<p>${icon('call')} <a href="tel:+1${d}">${tel(d)}</a></p>` : ''}</div><p class="muted">From ${esc(x.src)}. Prices and hours change, so call first.</p>` };
    }
    const l = T.map((x, i) => ({ x, i, km: Number.isFinite(x.lat) ? far(x) : 9e9 })).filter(({ x }) => x.name && !decency.badName(x.name) && (!k || (k === 'free' ? x.cost === 'free' : x.type === k)) && (!q || no || norm(`${x.name} ${x.address} ${x.details}`).includes(norm(q)))).sort((m, w) => m.km - w.km);
    return { tab, title: 'Trips', body: `<form method="get" action="${u.base}/shop" class="psrch" role="search">${hid({ p: 'apps', v: 'dir', s: 'trips', k })}<input name="q" type="search" maxlength="60" value="${esc(q)}" placeholder="Zoo, boats, farm, a town" aria-label="Search the trips"><button aria-label="Search">${icon('search')}</button></form>${UI.chips(to, KIND.map((x) => ['&v=dir&s=trips' + (x[0] ? '&k=' + x[0] : ''), x[1]]), '&v=dir&s=trips' + (k ? '&k=' + k : ''))}${no ? `<p class="warn">${no}</p>` : l.length ? `<p class="muted">${l.length} trips, the closest to ${u.st.homeZip ? 'your home' : 'New York City'} first</p><ul class="phlist">${l.slice(0, 40).map(({ x, i, km }) => `<li>${to(`&v=dir&s=trips&i=${i}${k ? '&k=' + k : ''}`, `${UI.dot(x.type === 'indoor' ? '#7a52b8' : '#3c6e2f', x.type === 'indoor' ? 'home' : 'sunny')}<span class="g"><b>${esc(x.name)}</b><span class="muted">${esc([x.cost === 'free' ? 'Free' : '', x.address].filter(Boolean).join(', '))}</span></span>${km < 9e8 ? `<span class="end muted">${mi(km)}</span>` : ''}`, 'prow')}</li>`).join('')}</ul>${l.length > 40 ? '<p class="muted">Search to find more.</p>' : ''}` : '<p>No trip with those words.</p>'}<p class="muted">From the trip guides of community papers. Call first.</p>` };
  }

  if (s === 'papers') {
    const kinds = [['News', /newspaper|news magazine/i], ['Magazines', /magazine(?!.*news)|supplement/i], ['Directories', /director|guide|phone ?book/i], ['Shoppers and more', /./]], left = new Set(D.papers);
    return { tab, back: '&v=dir', title: 'Papers', body: `<div class="psrch"><input type="search" data-find="phpaper" autocomplete="off" placeholder="Search a paper or a town" aria-label="Search a paper or a town"></div><div id="phpaper">${kinds.map(([n, re]) => { const l = [...left].filter((x) => re.test(x[1])); l.forEach((x) => left.delete(x)); return l.length ? `<h3>${n}</h3><ul class="phlist">${l.map((x) => `<li data-name="${esc(x.join(' ').toLowerCase())}"><div class="prow">${UI.dot('#5b5e66', 'article')}<span class="g"><b>${esc(x[0])}</b><span class="muted">${esc([x[2], x[3], x[4]].filter(Boolean).join(', '))}${x[5] ? '. We could not check that it still comes out' : ''}</span></span></div></li>`).join('')}</ul>` : ''; }).join('')}</div><p id="phpaper-none" role="status" hidden>No paper with those words.</p>` };
  }

  if (s === 'fav') return { tab, title: 'Favorites', body: favs.length ? `<ul class="phlist">${favs.map((x) => { const i = D.rows.findIndex((r) => r[0] === x.n && r[3] === x.a), g = G[x.g] || G[G.length - 1]; return `<li><div class="prow">${i >= 0 ? to(`&v=dir&s=one&i=${i}`, `${UI.dot(g[3], g[2])}<span class="g"><b>${esc(x.n)}</b><span class="muted">${esc(x.a)}</span></span>`, 'prow g') : `<span class="g">${esc(x.n)}</span>`}${u.x('phdirfavdel', x.id, x.n)}</div></li>`; }).join('')}</ul>` : UI.empty('star', 'Press Favorite on any listing to keep it here.') };

  if (s === 'own') {
    const l = await u.rows(u.store, OWN), e = u.okId(p.id) && !a ? l.find((x) => x.id === p.id) : null, v = u.bad && a === 'phdirown' ? { n: p.n, k: p.k, p: p.ph, a: p.addr, o: p.o, id: p.id } : e || {};
    const form = f('phdirown', `${hid({ s: 'own', ...(v.id ? { id: v.id } : {}) })}<label class="f">Name <input name="n" required maxlength="60" value="${esc(v.n || '')}"></label><label class="f">Kind <select name="k">${opt(G.map((g, i) => [i, g[1]]), v.k || 0)}</select></label><label class="f">Phone <input name="ph" type="tel" maxlength="20" value="${esc(v.p || '')}"></label><label class="f">Address <input name="addr" maxlength="120" value="${esc(v.a || '')}"></label><label class="f">Note <input name="o" maxlength="160" value="${esc(v.o || '')}" placeholder="Ask for Moshe"></label><button>Save</button>`);
    return { tab, title: 'My listings', head: UI.printBtn('<span class="vh">Print</span>'), body: `${l.length && !e ? `<ul class="phlist">${l.map((x) => { const g = G[x.k] || G[0]; return `<li><div class="prow">${UI.dot(g[3], g[2])}<span class="g"><b>${esc(x.n)}</b>${x.p ? `<span><a href="tel:+1${x.p}">${tel(x.p)}</a></span>` : ''}<span class="muted">${esc([x.a, x.o].filter(Boolean).join('. '))}</span></span>${to(`&v=dir&s=own&id=${x.id}`, `${icon('edit')}<span class="vh">Change ${esc(x.n)}</span>`, 'btn out small')}${u.x('phdirowndel', x.id, x.n)}</div></li>`; }).join('')}</ul>` : e ? '' : UI.empty('edit', 'Your own private listings: a plumber you like, a gemach, a driver.')}${l.length && !e && !u.bad ? `<details><summary><b>Add a listing</b></summary><div class="pcard">${form}</div></details>` : `<div class="pcard">${form}</div>`}<h3>Your private lists</h3>${to('&v=dir&s=priv', `${UI.dot('#34476b', 'lock')}<span class="g"><b>Search your 411 and gemachs</b><span class="muted">Only what you loaded yourself</span></span>`, 'prow pcard')}` };
  }

  if (s === 'priv') {
    const kind = p.k === 'gem' ? 'gem' : 'name'; let out = '';
    if (a === 'phdirpriv' && q) {
      if (no) out = `<p class="warn">${no}</p>`;
      else if (kind === 'name') {
        const DR = require('../directory'), hits = await DR.find(u.store, q, u.line(p.town, 40), 3).catch(() => []);
        const say = (d) => (d.length === 10 ? tel(d) : `${d.slice(0, 3)}-${d.slice(3)}`);
        out = hits.length ? hits.map((h) => `<div class="pcard"><p><b>${esc(h.name)}</b>${h.town ? `<br><span class="muted">${esc(h.town)}</span>` : ''}</p><p style="font-size:22px">${esc(say(h.phones[0]))}</p><p class="muted">${h.source ? `From ${esc(h.source)}${h.old ? ', which may be old' : ''}. ` : ''}${h.noArea ? 'It was printed with no area code. ' : ''}Numbers can change.</p></div>`).join('') : '<p>No match in your own list. Try the whole name, or no town.</p>';
      } else {
        const GM = require('../gemach'), { items } = await GM.load(u.store), z = lookupZip(u.st.homeZip || ''), hits = GM.find(items, q, { home: z ? z.city : '' }).slice(0, 5);
        out = hits.length ? hits.map((x) => `<div class="pcard"><p><b>${esc(x.n)}</b><br><span class="muted">${esc([x.w || x.c, x.a].filter(Boolean).join(', '))}</span></p>${GM.phones(x.p, x.a).map((n) => `<p style="font-size:22px">${tel(n.n)}${n.then ? ` <span class="muted">then ${esc(n.then)}</span>` : ''}</p>`).join('')}</div>`).join('') + '<p class="muted">These are volunteers. Please call at normal hours.</p>' : '<p>No gemach for that was found in your list. Type what you need, such as "crib".</p>';
      }
    }
    return { tab, back: '&v=dir&s=own', title: 'Your private lists', body: `${f('phdirpriv', `${hid({ s: 'priv' })}<label class="f">Look for <select name="k">${opt([['name', 'A name in my 411'], ['gem', 'A gemach, by what I need']], kind)}</select></label><label class="f">What <input name="q" required maxlength="60" value="${esc(q)}"></label><label class="f">Town (optional, for a name) <input name="town" maxlength="40" value="${esc(u.line(p.town, 40))}"></label><button>${icon('search')} Search</button>`)}${out}<p class="muted">These lists are only yours. They are kept in your own account, and nothing is shown unless you search for it. ${`<a href="${u.base}/shop?p=gemachs">Load or change them</a>`}</p>` };
  }

  // The front page.
  if (no) return { tab, body: box() + `<p class="warn">${no}</p>` };
  const n = G.map((_, i) => D.rows.reduce((c, r) => c + (r[1] === i && (!ar || r[2] === ar) ? 1 : 0), 0));
  return { tab, body: `${box('', undefined, false)}${UI.chips(to, J.AREAS.map((x, i) => [`&v=dir&ar=${i}`, x[1]]), `&v=dir&ar=${ar}`)}<div class="phero"><p>${esc(J.AREAS[ar][1])}</p><b class="n">${n.reduce((x, y) => x + y, 0).toLocaleString('en-US')}</b><p>stores, offices and mosdos, in one book</p></div><div class="pgrid pdept">${G.map((g, i) => (n[i] ? to(`&v=dir&s=list&g=${g[0]}&ar=${ar}`, `<span class="pic" style="background:${g[3]}" aria-hidden="true">${icon(g[2])}</span><b>${esc(g[1])}</b><span class="muted">${n[i].toLocaleString('en-US')}</span>`, 'ptile') : '')).join('')}${to('&v=dir&s=papers', `<span class="pic" style="background:#5b5e66" aria-hidden="true">${icon('article')}</span><b>Papers</b><span class="muted">${D.papers.length}</span>`, 'ptile')}${to('&v=dir&s=work', `<span class="pic" style="background:#1f6b6b" aria-hidden="true">${icon('groups')}</span><b>Mincha at work</b><span class="muted">${require('../community-data').work.length}</span>`, 'ptile')}</div>${check}` };
}
module.exports = { ACTS, VIEWS: { dir }, search };
