'use strict';
// More apps that smartphones have, for My phone: Stocks, Packages, Voice
// recorder, Player, Wallet, Health and Translate. Same shape as
// src/shop/phoneapps.js. Recordings and audio stay on this computer.
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const UI = require('./phoneui');
const { esc, icon, opt } = UI;

const APPS = [
  { v: 'pack', name: 'Packages', mi: 'package_2', c: '#6d5138', cat: 'Shopping and money', about: 'What is on the way, from your shipping emails.' },
  { v: 'wallet', name: 'Wallet', mi: 'wallet', c: '#1f3f77', cat: 'Shopping and money', about: 'Store, library and membership cards, with their barcodes.' },
  { v: 'recorder', name: 'Recorder', mi: 'mic', c: '#a3201b', cat: 'Every day', about: 'Record your voice. Kept only on this computer.' },
  { v: 'health', name: 'Health', mi: 'monitor_heart', c: '#a82450', cat: 'Every day', about: 'Weight, blood pressure, sugar, water and walking, with a chart.' },
  { v: 'trans', name: 'Translate', mi: 'translate', c: '#185f9d', cat: 'Every day', about: 'Between English, Hebrew, Yiddish, Spanish, French and Russian.' },
  { v: 'stocks', name: 'Stocks', mi: 'trending_up', c: '#14663f', opt: 1, cat: 'Shopping and money', about: 'The markets and the companies you follow.' },
  { v: 'player', name: 'Player', mi: 'headphones', c: '#6a2f8f', opt: 1, cat: 'Family', about: 'Plays shiurim and other audio files from your own computer.' },
];
const CARD = 'That looks like a payment card number, so it was not saved. Never save a credit card here.';
const FULL = 'There is no more room. Please delete something first.';
const COLORS = ['#1f3f77', '#8c2c2c', '#1f6b4f', '#6b44ad', '#8a4a12', '#33363d'];
const NAMES = ['Blue', 'Red', 'Green', 'Purple', 'Brown', 'Black'];
// kind: [name, unit, picture, second number, from, to]
const KINDS = {
  weight: ['Weight', 'pounds', 'monitor_heart', 0, 1, 900], bp: ['Blood pressure', '', 'favorite', 1, 40, 260], sugar: ['Sugar', 'mg/dL', 'water_drop', 0, 20, 800],
  pulse: ['Pulse', 'a minute', 'graphic_eq', 0, 20, 250], temp: ['Temperature', '°F', 'sunny', 0, 85, 110], water: ['Water', 'cups', 'water_drop', 0, 1, 30], walk: ['Walking', 'minutes', 'directions_walk', 0, 1, 1000], sleep: ['Sleep', 'hours', 'bedtime', 0, 0.5, 24],
};
const LANG = { en: 'English', he: 'Hebrew', yi: 'Yiddish', es: 'Spanish', fr: 'French', ru: 'Russian' };
const known = (o, k) => Object.prototype.hasOwnProperty.call(o, k || '');

// ---------- a Code 128 barcode, the kind most store cards use ----------
const C128 = '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232';
function barcode(text) {
  const t = String(text); if (!/^[\x20-\x7e]{1,40}$/.test(t)) return '';
  const code = [104, ...[...t].map((c) => c.charCodeAt(0) - 32)];
  code.push(code.reduce((n, c, i) => n + c * (i || 1), 0) % 103);
  let x = 10, d = '';
  for (const w of [...code.map((c) => C128.slice(c * 6, c * 6 + 6)), '2331112']) [...w].forEach((n, i) => { if (i % 2 === 0) d += `M${x} 0h${n}v50h-${n}z`; x += Number(n); });
  return `<svg viewBox="0 0 ${x + 10} 50" style="width:100%;height:96px;background:#fff;border-radius:12px;padding:12px 0" preserveAspectRatio="none" role="img" aria-label="Barcode"><path d="${d}" fill="#000"/></svg>`;
}

const ACTS = {
  async phstock(p, u) {
    const l = (await u.store.get('ph-stocks')) || [], on = Array.isArray(l) ? l : [];
    if (p.drop) { await u.store.set('ph-stocks', on.filter((x) => x !== p.sym)); return 'Removed.'; }
    const n = u.line(p.name, 40);
    if (!n) return 'Please type a company.';
    if (decency.badName(n)) return 'That cannot be added here.';
    if (on.length >= 15) return FULL;
    const q = await u.ctx.today.stock(n).catch(() => null);
    if (!q || !/^[A-Z0-9.^=-]{1,10}$/.test(q.sym)) return 'That company was not found. Try its full name.';
    await u.store.set('ph-stocks', [...new Set([...on, q.sym])]);
    return 'Added.';
  },
  async phpack(p, u) {
    const l = await u.rows(u.store, 'ph-pack'), num = String(p.num || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 34), n = u.line(p.n, 50);
    if (num.length < 8) return 'Please type the whole tracking number.';
    if (hasCard(n)) return CARD;
    return (await u.put(u.store, 'ph-pack', [{ id: u.newId(), n: n || 'Package', num }, ...l])) ? 'Added.' : FULL;
  },
  phpackdel: (p, u) => u.del('ph-pack'),
  async phcard(p, u) {
    const n = u.line(p.n, 40), num = u.line(p.num, 40), o = u.line(p.o, 160), l = await u.rows(u.store, 'ph-wallet'), was = l.find((x) => x.id === p.id);
    if (!n || !num) return 'Please type a name and the number on the card.';
    if ([n, num, num.replace(/\D/g, ''), o].some(hasCard)) return CARD;
    if (/^\d{3}-?\d{2}-?\d{4}$/.test(num)) return 'That looks like a social security number, so it was not saved.';
    if (/\b(visa|master ?card|amex|american express|discover|credit|debit|social security)\b/i.test(n)) return CARD;
    if (decency.badName(n)) return 'That cannot be saved here.';
    const c = Number(p.c), x = { id: was ? was.id : u.newId(), n, num, ...(o ? { o } : {}), ...(c > 0 && c < COLORS.length ? { c } : {}), ...(p.how === 'qr' ? { q: 1 } : {}) };
    return (await u.put(u.store, 'ph-wallet', was ? l.map((y) => (y === was ? x : y)) : [...l, x])) ? (was ? 'Saved.' : 'Added.') : FULL;
  },
  phcarddel: (p, u) => u.del('ph-wallet'),
  async phhealth(p, u) {
    if (!known(KINDS, p.kind)) return '';
    const [, , , two, lo, hi] = KINDS[p.kind], a = Number(p.x), b = two ? Number(p.y) : 0;
    if (!Number.isFinite(a) || a < lo || a > hi || (two && !(b >= 20 && b < a))) return 'Those numbers do not look right. Please check them.';
    const l = [{ id: u.newId(), k: p.kind, d: u.day(p.d) || u.today, a: Math.round(a * 10) / 10, ...(two ? { b: Math.round(b) } : {}) }, ...await u.rows(u.store, 'ph-health')].sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : 0));
    // The oldest go first when it is full.
    while (l.length > 200) l.pop();
    return (await u.put(u.store, 'ph-health', l)) ? 'Added.' : FULL;
  },
  phhealthdel: (p, u) => u.del('ph-health'),
  phtrans: async () => '',
};

const VIEWS = {
  async stocks(p, u) {
    const T = u.ctx.today; if (!T) return { body: '<p>Stocks are not ready yet.</p>' };
    const L = require('../today').INDEXES.map((x) => x.sym), s = await u.store.get('ph-stocks').catch(() => null), mine = (Array.isArray(s) ? s : []).filter((x) => /^[A-Z0-9.^=-]{1,10}$/.test(x)).slice(0, 15);
    const name = (q) => (require('../today').INDEXES.find((x) => x.sym === q.sym) || {}).say || String(q.name || q.sym);
    const chg = (q) => { const c = Number.isFinite(q.prev) && q.prev ? ((q.price - q.prev) / q.prev) * 100 : null; return c === null ? '' : `<span class="pchg ${c >= 0 ? 'up' : 'dn'}">${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(2)}%</span>`; };
    const money = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const sym = String(p.i || '');
    if (/^[A-Z0-9.^=-]{1,10}$/.test(sym) && !p.a) {
      const r = ['1mo', '6mo', '1y'].includes(p.r2) ? p.r2 : '1mo';
      const [q, h] = await Promise.all([T.quote(sym).catch(() => null), T.history(sym, r).catch(() => null)]);
      if (!q) return { back: '&v=stocks', body: '<p>That price could not be read right now.</p>' };
      const link = (x) => `&v=stocks&i=${encodeURIComponent(sym)}&r2=${x}`;
      return { back: '&v=stocks', title: name(q), body: `<p class="pbig" style="text-align:left">${money(q.price)}</p><p>${chg(q)} today</p>${h ? `<div class="${h[h.length - 1] >= h[0] ? 'up' : 'dn'}">${UI.spark(h, 380, 160).replace('class="pspk"', 'class="pspk" style="height:180px"')}</div>` : '<p class="muted">The chart is not ready right now.</p>'}${UI.chips(u.to, [['1mo', 'Month'], ['6mo', '6 months'], ['1y', 'Year']].map(([k, n]) => [link(k), n]), link(r))}${h ? `<div class="pgrid"><div class="ptile"><span>Highest</span><b>${money(Math.max(...h))}</b></div><div class="ptile"><span>Lowest</span><b>${money(Math.min(...h))}</b></div></div>` : ''}${mine.includes(sym) ? u.f('phstock', `${u.hid({ sym })}<button class="ghost small" name="drop" value="1">Take it off my list</button>`) : ''}<p class="muted">From Yahoo Finance, up to 15 minutes late. This is information, not advice.</p>` };
    }
    const q = await Promise.all([...L, ...mine].map((x) => T.quote(x).catch(() => null)));
    const row = (x) => `<li>${u.to('&v=stocks&i=' + encodeURIComponent(x.sym), `<span class="g">${x.sym[0] === '^' ? `<b>${esc(name(x))}</b>` : `<b>${esc(x.sym)}</b><span class="muted">${esc(name(x))}</span>`}</span><span class="end"><b>${money(x.price)}</b><br>${chg(x)}</span>`, 'prow')}</li>`;
    const a = q.slice(0, L.length).filter(Boolean), b = q.slice(L.length).filter(Boolean);
    return { body: `${a.length ? `<h3>The markets</h3><ul class="phlist">${a.map(row).join('')}</ul>` : '<p>The markets could not be read right now. Please try again in a minute.</p>'}<h3>Companies you follow</h3>${b.length ? `<ul class="phlist">${b.map(row).join('')}</ul>` : '<p class="muted">Add a company to follow it here.</p>'}${u.f('phstock', `<div class="psrch"><input name="name" required maxlength="40" placeholder="Company name, like Walmart" aria-label="Company name"><button>Add</button></div>`)}<p class="muted">From Yahoo Finance, up to 15 minutes late. This is information, not advice.</p>` };
  },

  async pack(p, u) {
    const P = require('../packages'), mine = await u.rows(u.store, 'ph-pack');
    const id = (n) => P.carrierOf(n), nm = (c) => ((P.CARRIERS.find((x) => x.id === c) || {}).name || '').replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1'), ph = (c) => { const n = P.CARRIER_PHONES[c]; return n ? `<a href="tel:${n}">${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}</a>` : ''; };
    let got = null, at = 0;
    if (u.ctx.mail) {
      const c = await u.store.get('ph-pack-c').catch(() => null);
      if (c && u.now() - c.at < 15 * 60000 && p.new !== '1') { got = c.l; at = c.at; } else {
        got = await Promise.race([P.findPackages(u.ctx.mail, { max: 12, deadline: Date.now() + 5000 }).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 7000))]);
        if (got) { got = got.slice(0, 12).map((x) => ({ i: String(x.item || '').slice(0, 50), f: String(x.from || '').slice(0, 40), s: x.status, r: x.rank, w: String(x.when || '').slice(0, 40), c: x.cid, t: String(x.trk || '').slice(0, 34), p: String(x.where || '').slice(0, 40), m: x.id })); at = u.now(); await u.store.set('ph-pack-c', { at, l: got }).catch(() => {}); }
      }
    }
    // Ordered, on the way, close by, there.
    const step = (r) => (r === 5 ? 4 : r >= 4 ? 3 : r >= 2 ? 2 : 1);
    const one = (x) => { const s = step(x.r); return `<div class="pcard"><div class="prow">${UI.dot(s === 4 ? '#1f6b4f' : '#6d5138', s === 4 ? 'check_circle' : 'local_shipping')}<span class="g"><b>${esc(x.i || 'Package from ' + x.f)}</b><span>${esc(x.s)}${x.w ? `, ${s === 4 ? '' : 'expected '}${esc(x.w)}` : ''}</span>${x.p ? `<span class="muted">Last in ${esc(x.p)}</span>` : ''}</span></div>${UI.bar(s * 25, x.s)}${x.t ? `<p class="muted">${esc(nm(x.c))} ${esc(x.t)}${ph(x.c) ? '<br>By phone: ' + ph(x.c) : ''}</p>` : ''}${/^[0-9a-zA-Z]{6,40}$/.test(x.m || '') ? u.to('&v=mail&i=' + x.m, 'Open the email') : ''}</div>`; };
    const open = (got || []).filter((x) => x.r !== 5), done = (got || []).filter((x) => x.r === 5);
    return { head: u.ctx.mail ? u.to('&v=pack&new=1', icon('refresh') + '<span class="vh">Look again</span>') : '', body: `${open.length ? `<div class="phero"><b class="n">${open.length}</b><p>${open.length === 1 ? 'package is' : 'packages are'} on the way</p></div>${open.map(one).join('')}` : UI.empty('package_2', !u.ctx.mail ? 'Connect your email, and your packages show up here by themselves.' : got ? 'Nothing is on the way, by your emails of the last month.' : 'Your email was slow to answer. Please try again in a minute.')}${done.length ? `<h3>Delivered</h3>${done.map(one).join('')}` : ''}${mine.length ? `<h3>Numbers you saved</h3><ul class="phlist">${mine.map((x) => `<li><div class="prow">${UI.dot('#6d5138', 'package_2')}<span class="g"><b>${esc(x.n)}</b><span class="phcode" style="font-size:16px;line-height:24px;letter-spacing:0">${esc(x.num)}</span>${id(x.num) ? `<span class="muted">${esc(nm(id(x.num)))}${ph(id(x.num)) ? ', by phone: ' + ph(id(x.num)) : ''}</span>` : ''}</span>${u.x('phpackdel', x.id, x.n)}</div></li>`).join('')}</ul>` : ''}<details><summary><b>Save a tracking number</b></summary>${u.f('phpack', '<label class="f">What is it? <input name="n" maxlength="50" placeholder="Shoes"></label><label class="f">Tracking number <input name="num" required maxlength="40" autocomplete="off"></label><button>Save</button>')}</details>${at ? `<p class="muted">From your emails, ${esc(u.when(at))}.</p>` : ''}` };
  },

  async wallet(p, u) {
    const l = await u.rows(u.store, 'ph-wallet'), id = p.i || (p.a === 'phcard' ? p.id : ''), one = u.okId(id) ? l.find((x) => x.id === id) : null;
    if ((u.s === 'edit' && (!p.a || u.bad)) || !l.length) {
      const c = u.bad ? { ...p, q: p.how === 'qr', c: +p.c } : one || {};
      return { back: l.length ? '&v=wallet' : '', title: one ? 'Change card' : 'Add a card', body: `${l.length ? '' : UI.empty('wallet', 'Keep your store, library and membership cards here, so you can print them or show them.')}${u.f('phcard', `${u.hid({ s: 'edit', ...(one ? { id: one.id } : {}) })}<label class="f">Whose card <input name="n" required maxlength="40" value="${esc(c.n)}" placeholder="Library"></label><label class="f">Number on the card <input name="num" required maxlength="40" autocomplete="off" value="${esc(c.num)}"></label><label class="f">What the store scans <select name="how">${opt([['bar', 'Lines (a barcode)'], ['qr', 'A square code']], c.q ? 'qr' : 'bar')}</select></label><label class="f">Notes <input name="o" maxlength="160" value="${esc(c.o)}"></label><fieldset class="pick"><legend>Color</legend>${COLORS.map((x, i) => `<label><input type="radio" name="c" value="${i}"${i === (c.c || 0) ? ' checked' : ''}><span class="cl" style="background:${x}"><span class="vh">${NAMES[i]}</span></span></label>`).join('')}</fieldset><button>Save</button>`)}<p class="muted">Not for credit cards or your social security number: those are never saved here.</p>` };
    }
    if (one) return { back: '&v=wallet', title: one.n, head: UI.printBtn('<span class="vh">Print</span>') + u.to('&v=wallet&s=edit&i=' + one.id, icon('edit') + '<span class="vh">Change</span>'), body: `<div class="phero" style="--ac:${COLORS[one.c || 0]}"><b style="font-size:26px;line-height:34px">${esc(one.n)}</b><p style="font-size:22px;letter-spacing:1px">${esc(one.num)}</p></div>${one.q ? UI.qrSvg(one.num, 'Square code of this card') : barcode(one.num) || '<p class="muted">This number cannot be made into a barcode.</p>'}${one.o ? `<p class="phtext">${esc(one.o)}</p>` : ''}<p class="muted">Some stores can scan this from paper or a screen, and some want the real card. Any store can type in the number.</p>${u.x('phcarddel', one.id, one.n)}` };
    return { fab: ['&v=wallet&s=edit', 'Add', 'add'], body: `<div class="pwals">${l.map((x) => u.to('&v=wallet&i=' + x.id, `<b>${esc(x.n)}</b><span>${esc(x.num)}</span>`, `pwal" style="--c:${COLORS[x.c || 0]}`)).join('')}</div>` };
  },

  recorder: async () => ({ scripts: 'audio', body: `<div data-rec><canvas class="plev" width="380" height="64" aria-hidden="true"></canvas><output class="pbig" data-rec-time>0:00</output><button type="button" class="prec" data-rec-go aria-label="Record">${icon('mic')}</button><p role="status" data-au-msg style="text-align:center">Press the red button and talk.</p><ul class="phlist" data-au-list></ul></div><p class="muted">Your recordings stay in this browser, on this computer. Clearing the browser deletes them, so save a copy of what matters.</p>` }),

  player: async () => ({ scripts: 'audio', body: `<div data-player><div class="phero" style="text-align:center">${icon('headphones')}<p><b data-au-now style="font-size:20px">Nothing is playing</b></p><audio controls></audio></div><p class="row" style="justify-content:center"><button type="button" class="ghost small" data-au-prev>Before</button><button type="button" class="ghost small" data-au-back>Back 15</button><button type="button" class="ghost small" data-au-fwd>Ahead 30</button><button type="button" class="ghost small" data-au-next>Next</button></p><div class="two"><label class="f">Speed <select data-au-speed>${opt([['0.75', 'Slower'], ['1', 'Regular'], ['1.25', '1¼ times'], ['1.5', '1½ times'], ['2', 'Double']], '1')}</select></label><label class="f">Stop after <select data-au-sleep>${opt([['0', 'Never'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour']], '0')}</select></label></div><p><label class="btn phfile">Add audio files <input type="file" accept="audio/*" multiple></label></p><p role="status" data-au-msg></p><ul class="phlist" data-au-list></ul></div><p class="muted">Only files from your own computer. They stay in this browser, and it remembers where you were in each one.</p>` }),

  async health(p, u) {
    const l = await u.rows(u.store, 'ph-health'), k = known(KINDS, p.kind) && u.s !== 'water' ? p.kind : '';
    const say = (x) => (x.k === 'bp' ? `${x.a}/${x.b}` : `${x.a}`);
    if (k) {
      const [n, unit, , two, lo, hi] = KINDS[k], m = l.filter((x) => x.k === k), day = ['water', 'walk'].includes(k), nums = m.slice(0, 30).reverse().map((x) => x.a), avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
      return { back: '&v=health', title: n, head: UI.printBtn('<span class="vh">Print</span>'), body: `${m.length ? `<div class="phero"><p>${day ? 'Today' : 'Last'}</p><b class="n">${day ? Math.round(m.filter((x) => x.d === u.today).reduce((a, x) => a + x.a, 0) * 10) / 10 : say(m[0])} <span style="font-size:18px">${unit}</span></b>${UI.spark(nums)}<p>Usual: about ${Math.round(avg * 10) / 10}${two ? ' for the top number' : ''}</p></div>` : ''}${u.f('phhealth', `${u.hid({ kind: k })}<div class="two"><label class="f">${two ? 'Top number' : n + (unit ? `, ${unit}` : '')} <input name="x" type="number" step="0.1" min="${lo}" max="${hi}" required></label>${two ? '<label class="f">Bottom number <input name="y" type="number" min="20" max="200" required></label>' : ''}<label class="f">Day <input name="d" type="date" value="${u.today}" max="${u.today}"></label></div><button>Add</button>`)}<ul class="phlist">${m.slice(0, 40).map((x) => `<li><div class="prow"><span class="g"><b>${say(x)} ${unit}</b><span class="muted">${esc(u.nice(x.d))}</span></span>${u.x('phhealthdel', x.id, 'this one', { kind: k })}</div></li>`).join('')}</ul>${m.length ? `<p>${UI.file(k + '.csv', 'text/csv', UI.csv([['Day', n], ...m.map((x) => [x.d, say(x)])]), 'Save for your doctor')}</p>` : ''}<p class="muted">Only a place to write it down. Dialjet does not say what is healthy: ask your doctor.</p>` };
    }
    return { body: `<div class="pgrid">${Object.entries(KINDS).map(([x, [n, unit, i]]) => { const m = l.filter((y) => y.k === x); return u.to('&v=health&kind=' + x, `${icon(i)}<span>${n}</span><b>${m[0] ? `${say(m[0])} <small>${unit}</small>` : 'Add'}</b>${m[0] ? `<span class="muted">${esc(m[0].d === u.today ? 'Today' : u.nice(m[0].d))}</span>` : ''}`, 'ptile'); }).join('')}</div><p class="row">${u.f('phhealth', `${u.hid({ kind: 'water', x: 1, s: 'water' })}<button class="small">${icon('water_drop')} One cup of water</button>`, 'inline')}</p><p>${u.to('&v=rem&s=new&kind=med', `${icon('medication')} Ring my phone for medicine`, 'btn out')}</p><p class="muted">Private, and kept in your own Dialjet. In an emergency call 911 or Hatzolah.</p>` };
  },

  async trans(p, u) {
    const from = known(LANG, p.from) ? p.from : 'en', to = known(LANG, p.dest) ? p.dest : 'he', t = u.para(p.t, 600), rtl = (x) => (x === 'he' || x === 'yi' ? ' dir="rtl"' : '');
    let out = '';
    if (p.a === 'phtrans' && t) {
      if (hasCard(t) || decency.badText(t)) out = '<p class="warn">That cannot be translated here.</p>';
      else if (from === to) out = '<p class="warn">Please choose two different languages.</p>';
      else if (u.ctx.ask) {
        const a = await u.ctx.ask(`Translate this from ${LANG[from]} to ${LANG[to]}. Answer with only the translation, nothing else: ${t}`).catch(() => null);
        out = a && a.text ? `<div class="phero"><p>${LANG[to]}</p><p class="phtext" lang="${to}"${rtl(to)} style="font-size:24px;line-height:34px">${esc(a.text)}</p></div><p class="muted">A computer made this, so it can have mistakes. For anything important, ask someone who knows the language.</p>` : '<p>There is no answer right now. Please try again in a minute.</p>';
      }
    }
    const L = Object.entries(LANG);
    return { body: u.ctx.ask ? `${out}${u.f('phtrans', `<div class="two"><label class="f">From <select name="from">${opt(L, from)}</select></label><label class="f">To <select name="dest">${opt(L, to)}</select></label></div><label class="f">Words <textarea name="t" rows="5" maxlength="600" required dir="auto">${esc(t)}</textarea></label><button>Translate</button>`)}<p class="muted">About a cent or two each time, from your own AI account. Not for divrei Torah or halacha.</p>` : UI.empty('translate', 'Translating needs your AI key. Connect it once on the Connections page.', `<p><a class="btn" href="${u.base}/shop?p=connect">Go to Connections</a></p>`) };
  },
};
module.exports = { APPS, ACTS, VIEWS, barcode };
