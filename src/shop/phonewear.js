'use strict';
// The Clothing app of My phone: everything on the owner's own website,
// dressthemwell.com, shown inside the phone (read by src/dtw.js).
//   - A real photo is shown when it is of the garment only, with no person
//     (dtw.js photo, photosok.js). Without one, or with photos turned off, it is drawn.
//   - Names, sizes, budgets and the saved list are the owner's alone, sealed
//     in their own storage (ph-wear). Nothing about them goes to any website.
//   - Nothing is bought here: a wrong size is easy to order and hard to send
//     back, so each piece says how to buy it instead.
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const W = require('../dtw');
const UI = require('./phoneui');
const { esc, icon, opt } = UI;
const { dollars } = require('./phoneshop');
const KEY = 'ph-wear';
const PAGE = 24, MOST = { fam: 16, saved: 60 };
const APPS = [{ v: 'wear', name: 'Clothing', mi: 'checkroom', c: '#7a3558', cat: 'Shopping and money', about: 'Dress Them Well: clothing for the whole family from big stores, checked against your own standard.' }];
const FULL = 'There is no more room. Please delete something first.';
const OFF = 'Dress Them Well is not answering right now. Please try again in a minute.';
const SORT = [['', 'Best match'], ['low', 'Lowest price'], ['off', 'Biggest markdown'], ['new', 'Newest'], ['rate', 'Best rated']];
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const okPiece = (v) => /^[A-Za-z0-9-]{3,60}$/.test(String(v || ''));

// Each kind drawn once, filled with the color of the piece.
const BODY = '<path d="M40 14q10 8 20 0l22 12-8 22-8-4v38H34V44l-8 4-8-22z"/>';
const DRAW = {
  skirt: '<path d="M34 22h32l15 62H19z"/><path class="ln" d="M34 30h32M42 32l-6 50M50 32v50M58 32l6 50"/>',
  dress: '<path d="M42 12 28 20 18 48l10 5 7-15-5 50h40l-5-50 7 15 10-5-10-28-14-8q-8 7-16 0z"/><path class="ln" d="M35 44h30M50 46v40"/>',
  top: `${BODY}<path class="ln" d="M40 14q10 12 20 0M34 76h32"/>`,
  layer: `${BODY}<path class="ln" d="M42 16l8 14 8-14M50 30v52M54 42h.1M54 54h.1M54 66h.1"/>`,
  coat: '<path d="M38 12q12 10 24 0l22 12-4 34-8-4 2 36H26l2-36-8 4-4-34z"/><path class="ln" d="M38 12l12 16 12-16M50 28v62M34 60h9M57 60h9"/>',
  shirt: `${BODY}<path class="ln" d="M40 14l10 12 10-12M50 26v56M54 38h.1M54 50h.1M54 62h.1"/>`,
  pants: '<path d="M32 14h36l5 74H56L50 40l-6 48H27z"/><path class="ln" d="M32 22h36M50 22v18"/>',
  baby: '<path d="M40 14q10 6 20 0l16 8-6 16-6-2v24q0 10-8 14H44q-8-4-8-14V36l-6 2-6-16z"/><path class="ln" d="M40 14q10 10 20 0M46 74h.1M50 74h.1M54 74h.1"/>',
  acc: '<path d="M20 60Q20 24 50 24t30 36q0 16-30 16T20 60z"/><path class="ln" d="M22 62q28-14 56 0"/>',
};
const LONG = '<path d="M40 14q10 8 20 0l15 7 13 49-10 3-10-31v41H32V42L22 73l-10-3 13-49z"/>';
const DRESS = '<path d="M42 12 29 18 14 62l9 4 13-24-6 48h40l-6-48 13 24 9-4-15-44-13-6q-8 7-16 0z"/>';
const COAT = '<path d="M39 12q11 10 22 0l14 7 13 50-10 3-9-27 2 45H29l2-45-9 27-10-3 13-50z"/>';
// Long sleeves are drawn when the store says so; a coat or a sweater has them unless it says otherwise.
const drawn = (i) => { const long = i.sl == null ? ['coat', 'layer'].includes(i.c) : i.sl >= 3, d = DRAW[i.c]; return !long ? d : i.c === 'dress' ? DRESS + d.slice(d.indexOf('/>') + 2) : i.c === 'coat' ? COAT + d.slice(d.indexOf('/>') + 2) : d.replace(BODY, LONG); };
const LIGHT = ['white', 'cream', 'yellow', 'pink', 'grey', 'camel', ''];
const draw = (i, big = '') => `<span class="pwear${big}${LIGHT.includes(i.col) ? '' : ' dk'}" style="--g:${W.COLOR[i.col] || '#c9c4bd'}" aria-hidden="true"><svg viewBox="8 4 84 92">${drawn(i)}</svg>${i.img ? `<img src="${esc(big ? i.img : i.img.replace(/([?&](?:wid|imwidth)=)\d+/, '$1400'))}" alt="" decoding="async"${big ? '' : ' loading="lazy"'} referrerpolicy="no-referrer">` : ''}</span>`;

async function mine(store) {
  const d = (await store.get(KEY).catch(() => null)) || {};
  const l = (k) => (Array.isArray(d[k]) ? d[k].filter((x) => x && x.id) : []);
  const s = d.std && typeof d.std === 'object' ? d.std : {};
  return { fam: l('fam'), saved: l('saved'), std: { sl: s.sl | 0, ln: s.ln | 0, nk: s.nk | 0, un: s.un === 1 ? 1 : 0 }, ...(d.nop === 1 ? { nop: 1 } : {}) };
}
async function keep(u, d) { if (Buffer.byteLength(JSON.stringify(d)) > u.maxSealed) return false; await u.store.set(KEY, d); return true; }
// The owner's own standard, never below the one of the website.
const standard = (d, min) => ({ sl: Math.max(d.std.sl, min.sl), ln: Math.max(d.std.ln, min.ln), nk: Math.max(d.std.nk, min.nk) });
const design = (i) => `${i.st}|${i.grp || i.n.toLowerCase()}`;

// What was typed: "navy skirt size 8 under 25"
const SAME = { gray: 'grey', dresses: 'dress', skirts: 'skirt', shirts: 'shirt', sweaters: 'sweater', coats: 'coat', jackets: 'jacket', tops: 'top', shabbat: 'shabbos', hoodies: 'hoodie', boy: 'boys', girl: 'girls', ladies: 'women', womens: 'women', toddlers: 'toddler', infant: 'baby', beige: 'camel', tan: 'camel', brown: 'camel', burgundy: 'plum', maroon: 'plum', trousers: 'pants', slacks: 'pants', blouse: 'top', jumper: 'dress' };
const SKIP = new Set(['a', 'an', 'the', 'for', 'in', 'with', 'and', 'of', 'to', 'i', 'my', 'need', 'want', 'some']);
function read(q) {
  let t = ` ${q.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}$.\- ]/gu, ' ')} `, max = 0, z = '';
  t = t.replace(/ (?:under|below|less than|up to) \$?(\d+(?:\.\d+)?)(?: dollars)? /, (m, n) => { max = Math.round(n * 100); return ' '; });
  t = t.replace(/ sizes? ([a-z0-9-]+) /, (m, s) => { z = W.sizesOf(s)[0] || ''; return ' '; });
  return { max, z, w: t.split(/[\s$]+/).filter((x) => x && !SKIP.has(x)).map((x) => SAME[x] || x) };
}
const starts = (text, w) => { for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) if (!i || !/[a-z0-9]/.test(text[i - 1])) return true; return false; };

function pick(items, x, std, un) {
  const r = read(x.q || ''), z = x.z || r.z, max = x.max || r.max;
  return items.filter((i) => {
    if ((x.w && i.w !== x.w) || (x.c && i.c !== x.c) || (x.col && i.col !== x.col) || (x.st && i.st !== x.st) || (x.t && !i.tg.includes(x.t))) return false;
    if (max && i.p > max) return false;
    if (x.only === 'off' && !i.was) return false;
    if (z && !i.fit.includes(z) && !i.fit.includes('One size')) return false;
    const k = W.check(i, std);
    return !k.no.length && !(un && k.ask.length) && r.w.every((w) => starts(i.find, w));
  });
}
const good = (i) => i.rt * Math.min(1, Math.log10(i.rc + 1) / 3) + (i.was ? Math.min(1, (i.was - i.p) / i.was) : 0);
const order = (l, by) => [...l].sort({ low: (a, b) => a.p - b.p, off: (a, b) => (b.was ? 1 - b.p / b.was : 0) - (a.was ? 1 - a.p / a.was : 0), new: (a, b) => (a.add < b.add ? 1 : a.add > b.add ? -1 : 0), rate: (a, b) => b.rt * Math.min(1, b.rc / 20) - a.rt * Math.min(1, a.rc / 20) || b.rc - a.rc }[by] || ((a, b) => good(b) - good(a)));
// One row for a design, whatever number of colors it has.
function designs(l) { const m = new Map(); for (const i of l) { const k = design(i), g = m.get(k); if (g) g.push(i); else m.set(k, [i]); } return [...m.values()]; }

// What to wear with it: the other parts of the outfit, in a color that goes.
const PLAIN = ['black', 'white', 'cream', 'grey', 'navy', 'camel'];
const WITH = { skirt: ['top', 'layer'], dress: ['layer', 'coat'], top: ['skirt', 'layer'], layer: ['skirt', 'dress'], coat: ['dress', 'skirt'], shirt: ['pants', 'layer'], pants: ['shirt', 'layer'], baby: ['coat', 'acc'], acc: [] };
function outfit(i, items, std, z) {
  const parts = i.under && i.c !== 'layer' ? [...new Set(['layer', ...WITH[i.c]])].slice(0, 3) : i.w === 'boys' && i.c === 'layer' ? ['shirt', 'pants'] : i.w === 'boys' && i.c === 'coat' ? ['pants', 'layer'] : WITH[i.c];
  const goes = (o) => (o.col === i.col ? 1 : PLAIN.includes(o.col) ? 2 : PLAIN.includes(i.col) ? 1 : -3) + o.tg.filter((t) => i.tg.includes(t)).length * 0.7 + good(o) / 3 + (o.st === i.st ? 0.5 : 0);
  return parts.map((c) => items.filter((o) => o.w === i.w && o.c === c && design(o) !== design(i) && !o.under && !W.check(o, std).no.length && (z ? o.fit.includes(z) : !i.fit.length || o.fit.some((x) => i.fit.includes(x)))).map((o) => [goes(o), o]).sort((a, b) => b[0] - a[0])[0]).filter((x) => x && x[0] > 0).map((x) => x[1]);
}
const wordsOf = (n) => new Set(n.toLowerCase().split(/[^a-z]+/).filter((x) => x.length > 3 && !/^(girls|boys|womens|women|baby|toddler)$/.test(x)));
function cheaper(i, items, std) {
  const a = wordsOf(i.n), seen = new Set();
  return items.filter((o) => o.w === i.w && o.c === i.c && o.p <= i.p * 0.9 && design(o) !== design(i) && !W.check(o, std).no.length && (i.sl === null || o.sl === null || o.sl >= i.sl))
    .map((o) => [[...wordsOf(o.n)].filter((x) => a.has(x)).length * 2 + (o.col && o.col === i.col ? 2 : 0) + o.tg.filter((t) => i.tg.includes(t)).length * 0.3 + good(o) / 5, o]).filter((x) => x[0] >= 3).sort((x, y) => y[0] - x[0] || x[1].p - y[1].p).filter((x) => !seen.has(design(x[1])) && seen.add(design(x[1]))).slice(0, 3).map((x) => x[1]);
}
const shipSay = (i) => (i.sh === null && i.fs === null ? 'Shipping is not listed. Check with the store.' : i.sh === 0 ? 'Free shipping' : `${i.sh ? dollars(i.sh) + ' shipping' : 'Shipping'}${i.fs ? `, free over ${dollars(i.fs)}${i.member ? ' (may need a free store membership)' : ''}` : ''}`);
const whoOf = (w) => ({ women: 'woman', girls: 'girl', boys: 'boy', baby: 'baby' })[w];

const ACTS = {
  async phwear(p, u) {
    const d = await mine(u.store), id = String(p.i || '');
    if (p.do === 'save') {
      const data = await u.ctx.wear(); if (!data) return OFF;
      const i = okPiece(id) && data.by.get(id); if (!i) return 'That piece is not on Dress Them Well any more.';
      const z = i.sz.includes(p.z) ? p.z : '', fam = d.fam.find((x) => x.id === p.who);
      const x = { id: u.newId(), i: id, n: i.n, st: i.st, p: i.p, z, f: fam ? fam.id : '', at: u.now() };
      const was = d.saved.find((y) => y.i === id && y.z === z && y.f === x.f); if (was) return 'Saved. It is already on your list.';
      if (d.saved.length >= MOST.saved) return `Your list holds ${MOST.saved} pieces. Please take one off first.`;
      d.saved.unshift(x);
      return (await keep(u, d)) ? `Saved to ${fam ? `${fam.n}'s` : 'your'} list.` : FULL;
    }
    if (p.do === 'got') { const x = d.saved.find((y) => y.id === p.id); if (!x) return 'That is not on your list any more.'; if (x.got) delete x.got; else x.got = 1; await keep(u, d); return x.got ? 'Saved. Marked as bought.' : 'Saved. Back on the list.'; }
    if (p.do === 'drop') { d.saved = d.saved.filter((y) => y.id !== p.id); await keep(u, d); return 'Removed.'; }
    if (p.do === 'done') { d.saved = d.saved.filter((y) => !y.got); await keep(u, d); return 'Cleared.'; }
    if (p.do === 'std') { const n = (v, m) => Math.max(0, Math.min(m, parseInt(v, 10) || 0)); d.std = { sl: n(p.sl, 4), ln: n(p.ln, 4), nk: n(p.nk, 3), un: p.un === 'on' ? 1 : 0 }; return (await keep(u, d)) ? 'Saved. Only clothing that fits your standard is shown.' : FULL; }
    if (p.do === 'pics') { if (p.off === '1') d.nop = 1; else delete d.nop; return (await keep(u, d)) ? (d.nop ? 'Saved. Every piece is drawn now.' : 'Saved. Photos are shown now.') : FULL; }
    if (p.do === 'fam') {
      const n = u.line(p.n, 30), note = u.line(p.note, 80), b = Math.round((Number(String(p.b || '').replace(/[$,]/g, '')) || 0) * 100);
      if (!n) return 'Please type a name.';
      if (hasCard(n) || hasCard(note)) return 'That looks like a card number, so it was not saved.';
      if (decency.badText(`${n} ${note}`)) return 'That cannot be saved here.';
      if (!has(W.WHO, p.w)) return 'Please choose who it is.';
      const z = u.line(p.z, 14) && W.sizesOf(u.line(p.z, 14))[0]; if (p.z && !z) return 'That size was not understood. Write it like 8, 2T, 12-18M or M.';
      const old = d.fam.find((x) => x.id === p.id), x = { id: old ? old.id : u.newId(), n, w: p.w, z: z || '', note, b: b > 0 && b < 1e7 ? b : 0 };
      if (!old && d.fam.length >= MOST.fam) return `You have ${MOST.fam} people. Please delete one first.`;
      if (old) Object.assign(old, x); else d.fam.push(x);
      return (await keep(u, d)) ? 'Saved.' : FULL;
    }
    if (p.do === 'famdel') { d.fam = d.fam.filter((x) => x.id !== p.id); for (const x of d.saved) if (x.f === p.id) x.f = ''; await keep(u, d); return 'Deleted.'; }
    return '';
  },
};

async function wear(p, u) {
  const { f, hid, to } = u, d = await mine(u.store), data = await u.ctx.wear(), pic = (i, big) => draw(d.nop && i.img ? { ...i, img: '' } : i, big);
  let s = u.s; if (!s && p.a === 'phwear') s = { fam: 'fam', famdel: 'fam', std: 'std', pics: 'std' }[p.do] || 'saved';
  const left = d.saved.filter((x) => !x.got).length;
  const TABS = [['&v=wear', 'Shop', 'checkroom'], ['&v=wear&s=saved', 'My list', 'favorite', left], ['&v=wear&s=fam', 'Family', 'groups'], ['&v=wear&s=std', 'Standard', 'tune']];
  const tab = ['wear', TABS, '&v=wear' + (['saved', 'fam', 'std'].includes(s) ? '&s=' + s : '')];
  const famName = (id) => (d.fam.find((x) => x.id === id) || {}).n || '';

  if (s === 'fam') return { tab, scripts: 'pics', title: 'Family', body: family() };
  if (!data) return { tab, scripts: 'pics', body: `${UI.empty('checkroom', OFF, `<p>${to('&v=wear', 'Try again', 'btn')}</p>`)}${s === 'saved' && d.saved.length ? `<h3>Your list</h3><ul>${d.saved.map((x) => `<li>${esc(x.n)}${x.z ? ', size ' + esc(x.z) : ''}, ${esc(x.st)}, ${dollars(x.p)} when saved</li>`).join('')}</ul>` : ''}` };
  const { items, min } = data, std = standard(d, min), old = data.old ? `<p class="muted">Dress Them Well is not answering, so this is from ${esc(u.when(data.at))}.</p>` : '';

  // What is being looked for, kept in every link.
  const one = (v, o) => (has(o, String(v || '')) ? String(v) : '');
  const x = { q: u.line(p.q, 60), w: one(p.w, W.WHO), c: one(p.c, W.KIND), col: one(p.col, W.COLOR), t: one(p.t, W.FOR), z: String(p.z || '').slice(0, 8), st: items.some((i) => i.st === p.st) ? p.st : '', max: Math.max(0, Math.min(1e6, Math.round((Number(String(p.top || '').replace(/[$,]/g, '')) || 0) * 100))), only: p.only === 'off' ? 'off' : '', o: SORT.some((y) => y[0] === p.o) ? p.o : '', f: d.fam.some((y) => y.id === p.f) ? p.f : '' };
  const at = (more = {}) => { const o = { ...x, top: x.max ? String(x.max / 100) : '', ...more }; delete o.max; return Object.entries(o).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join(''); };
  const list = (more) => '&v=wear&s=list' + at({ q: '', w: '', c: '', col: '', t: '', z: '', st: '', top: '', only: '', o: '', f: '', ...more });
  const get = (inner, h = {}, cls = '') => `<form method="get" action="${u.base}/shop"${cls ? ` class="${cls}"` : ''}>${hid({ p: 'apps', v: 'wear', s: 'list', ...h })}${inner}</form>`;
  const search = (q = '', h = {}) => get(`<input name="q" type="search" maxlength="60" value="${esc(q)}" placeholder="Navy skirt size 8 under 25" aria-label="Search the clothing"><button aria-label="Search">${icon('search')}</button>`, h, 'psrch');
  const price = (i) => `<b class="pwp">${dollars(i.p)}</b>${i.was ? ` <s class="muted">${dollars(i.was)}</s> <span class="up">${Math.round((1 - i.p / i.was) * 100)}% off</span>` : ''}`;
  const card = (g, z = '') => { const i = g[0]; return to(`&v=wear&s=one&i=${i.id}${x.f ? '&f=' + x.f : ''}${z ? '&z=' + encodeURIComponent(z) : ''}`, `${pic(i)}<span class="g"><b>${esc(i.n)}</b><span>${price(i)}</span><span class="muted">${esc(i.st)}${g.length > 1 ? `, ${g.length} colors` : ''}${i.rt ? `, ${i.rt} stars` : ''}</span></span>`, 'pwcard'); };
  const grid = (l, z) => `<div class="pwgrid">${l.map((g) => card(g, z)).join('')}</div>`;

  if (s === 'std') {
    const sel = (n, name, say, lo) => `<label class="f">${name} <select name="${n}">${opt(say.map((t, k) => [k, t]).filter((y) => y[0] >= lo), std[n])}</select></label>`;
    const n = designs(pick(items, {}, std, d.std.un)).length;
    return { tab, scripts: 'pics', title: 'Your standard', body: `<p>Choose the least that is fine for your home. Anything short of it is not shown at all.</p>${f('phwear', `${hid({ do: 'std' })}<div class="pcard">${sel('sl', 'Sleeves, at least', W.SLEEVE, min.sl)}${sel('ln', 'Length, at least', W.HEM, min.ln)}${sel('nk', 'Neckline, at least', W.NECK, min.nk)}<label class="chk"><input type="checkbox" name="un"${d.std.un ? ' checked' : ''}> Also hide a piece when the store does not say its length, sleeve or neckline</label><p><button>Save</button></p></div>`)}<p role="status">${n.toLocaleString('en-US')} styles fit this standard.</p><h3>Photos</h3><p>${d.nop ? 'Photos are off. Every piece is drawn.' : 'Photos show the garment only, with no person in them.'}</p>${f('phwear', `${hid({ s: 'std', do: 'pics', off: d.nop ? '0' : '1' })}<p><button class="ghost">${d.nop ? 'Show photos' : 'Hide photos'}</button></p>`)}<p class="muted">Each photo was looked at before it was put here. A new piece is drawn until its photo is looked at too. A photo loads from the store's own picture address, so the store can see that a computer at your internet address opened it, but not who you are.</p><p class="muted">This checks what the store writes about each piece. It is not a hechsher. For any question, ask your Rav.</p>` };
  }

  if (s === 'one') {
    const i = okPiece(p.i) && data.by.get(p.i);
    if (!i || W.check(i, std).no.length) return { tab, scripts: 'pics', back: '&v=wear', title: 'Clothing', body: UI.empty('checkroom', i ? 'That piece does not fit your standard.' : 'That piece is not on Dress Them Well any more.', `<p>${to('&v=wear', 'See the clothing', 'btn')}</p>`) };
    const k = W.check(i, std), others = items.filter((o) => o.id !== i.id && design(o) === design(i)).slice(0, 12), fam = d.fam.find((y) => y.id === (x.f || p.who)), want = x.z || (fam && fam.w === i.w ? fam.z : '');
    const fits = i.sz.filter((z) => !i.out.includes(z)), mineZ = want ? fits.find((z) => W.sizesOf(z).includes(want)) || '' : '';
    const fact = [['For', W.WHO[i.w]], ['Color', i.cn || i.col], i.sl !== null && W.covers(i) && i.c !== 'skirt' ? ['Sleeves', W.SLEEVE[i.sl]] : null, i.ln !== null && ['skirt', 'dress'].includes(i.c) ? ['Length', W.HEM[i.ln]] : null, i.nk !== null && W.covers(i) && i.c !== 'skirt' ? ['Neckline', W.NECK[i.nk]] : null, i.fab ? ['Fabric', i.fab] : null, i.tg.length ? ['Good for', i.tg.map((t) => W.FOR[t]).join(', ')] : null].filter(Boolean);
    const set = outfit(i, items, std, mineZ ? want : ''), less = cheaper(i, items, std);
    const ask = `${i.n}\n${[i.st, i.cn && 'Color: ' + i.cn, mineZ && 'Size: ' + mineZ, dollars(i.p)].filter(Boolean).join('\n')}${i.url ? '\n' + i.url : ''}`;
    return { tab, scripts: 'pics', back: '&v=wear', title: W.KIND[i.c], head: UI.printBtn('<span class="vh">Print</span>'), body: `${old}<div class="pwhero">${pic(i, ' big')}</div><h3 class="pwname">${esc(i.n)}</h3><p class="pwprice">${price(i)}</p><p class="muted">${esc(i.st)}${i.rt ? `. <span class="pstar"><b class="pstars" style="--s:${Math.round(i.rt * 20)}%" aria-hidden="true"></b> ${i.rt} out of 5${i.rc ? `, ${i.rc.toLocaleString('en-US')} reviews` : ''}</span>` : ''}</p>
${i.under ? '<p class="note">Made to be worn with something over it or under it.</p>' : ''}${k.ask.length ? `<p class="note">The store does not say the ${esc(k.ask.join(' or the '))}. Check it before you buy.</p>` : W.covers(i) ? `<p class="pok">${icon('check_circle')} Fits your standard</p>` : ''}
${i.about ? `<p>${esc(i.about)}</p>` : ''}${f('phwear', `${hid({ s: 'one', do: 'save', i: i.id, f: x.f })}<div class="two"><label class="f">Size <select name="z">${opt([['', 'Choose'], ...i.sz.map((z) => [z, z + (i.out.includes(z) ? ' (sold out)' : '')])], has(p, 'z') && i.sz.includes(p.z) ? p.z : mineZ)}</select></label>${d.fam.length ? `<label class="f">For <select name="who">${opt([['', 'Everyone'], ...d.fam.map((y) => [y.id, y.n])], fam ? fam.id : '')}</select></label>` : ''}</div><p class="row"><button>${icon('favorite')} Save to my list</button></p>`)}
${others.length ? `<h3>Other colors</h3><div class="pwsw">${others.map((o) => to(`&v=wear&s=one&i=${o.id}`, `<i style="background:${W.COLOR[o.col] || '#c9c4bd'}" aria-hidden="true"></i>${esc(o.cn || o.col || 'Another')}`)).join('')}</div>` : ''}
<h3>About it</h3><table class="keys pwk">${fact.map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join('')}<tr><td>Shipping</td><td>${esc(shipSay(i))}</td></tr>${i.rf ? `<tr><td>Returns</td><td>${esc(i.rf)}</td></tr>` : ''}${i.promo ? `<tr><td>The store says</td><td>${esc(i.promo)}</td></tr>` : ''}</table>
<details><summary>How to buy it</summary><p>The store sells it, not Dialjet. Someone who shops online for you can use this, or bring it to a ${esc(i.st)} store.</p><pre class="pwask">${esc(ask)}</pre><p class="row">${f('phnote', `<input type="hidden" name="text" value="${esc(ask)}"><button class="ghost small">${icon('sticky_note')} Keep it in Notes</button>`, 'inline')}</p><p class="muted">Prices and sizes change at the store${i.chk ? `. This one was last checked ${esc(u.when(i.chk))}` : ''}.</p></details>
${set.length ? `<h3>Goes with it</h3>${grid(set.map((o) => [o]), want)}<p class="muted">The whole outfit: ${dollars(set.reduce((n, o) => n + o.p, i.p))} before shipping.</p>` : ''}${less.length ? `<h3>Like it, for less</h3>${grid(less.map((o) => [o]), want)}` : ''}` };
  }

  if (s === 'saved') return { tab, scripts: 'pics', title: 'My list', head: d.saved.length ? UI.printBtn('<span class="vh">Print</span>') : '', body: old + savedList() };

  if (s === 'list') {
    const fam = d.fam.find((y) => y.id === x.f); if (fam) { x.w = x.w || fam.w; x.z = x.z || fam.z; }
    if (x.q && (decency.badText(x.q) || hasCard(x.q))) return { tab, scripts: 'pics', back: '&v=wear', title: 'Clothing', body: search() + '<p class="warn">That cannot be searched here.</p>' };
    const base = items.filter((i) => (!x.w || i.w === x.w)), all = designs(order(pick(items, x, std, d.std.un), x.o)), pages = Math.max(1, Math.ceil(all.length / PAGE)), pg = Math.max(0, Math.min(pages - 1, parseInt(p.pg, 10) || 0)), show = all.slice(pg * PAGE, pg * PAGE + PAGE);
    const kinds = Object.entries(W.KIND).filter(([c]) => base.some((i) => i.c === c)), sizes = [...new Set(base.flatMap((i) => i.fit))].sort((a, b) => W.sizeAt(a) - W.sizeAt(b));
    if (x.z && !sizes.includes(x.z)) sizes.unshift(x.z);
    const on = [x.z, x.col, x.st, x.max, x.t, x.only].filter(Boolean).length;
    const title = fam ? `For ${fam.n}` : [x.w && W.WHO[x.w], x.c && W.KIND[x.c]].filter(Boolean).join(': ') || (x.t && W.FOR[x.t]) || (x.only ? 'Marked down' : 'Clothing');
    const stores = [...new Set(items.map((i) => i.st))].sort();
    return { tab, scripts: 'pics', back: '&v=wear', title, body: `${old}${search(x.q, { w: x.w, ...(x.f ? { f: x.f } : {}) })}${x.w ? UI.chips(to, [[`&v=wear&s=list${at({ c: '' })}`, 'All'], ...kinds.map(([c, n]) => [`&v=wear&s=list${at({ c })}`, n])], `&v=wear&s=list${at()}`) : UI.chips(to, Object.entries(W.WHO).map(([w, n]) => [`&v=wear&s=list${at({ w })}`, n]), '')}
${get(`<div class="two"><label class="f">Size <select name="z" data-auto>${opt([['', 'Every size'], ...sizes.map((z) => [z, z])], x.z)}</select></label><label class="f">Show first <select name="o" data-auto>${opt(SORT, x.o)}</select></label></div><details${x.col || x.st || x.max || x.t || x.only ? ' open' : ''}><summary>More filters${on ? ` (${on} on)` : ''}</summary><div class="two"><label class="f">Color <select name="col" data-auto>${opt([['', 'Every color'], ...Object.keys(W.COLOR).map((c) => [c, c[0].toUpperCase() + c.slice(1)])], x.col)}</select></label><label class="f">Store <select name="st" data-auto>${opt([['', 'Every store'], ...stores.map((t) => [t, t])], x.st)}</select></label></div><div class="two"><label class="f">Good for <select name="t" data-auto>${opt([['', 'Anything'], ...Object.entries(W.FOR)], x.t)}</select></label><label class="f">Up to (dollars) <input name="top" inputmode="decimal" maxlength="7" value="${x.max ? x.max / 100 : ''}"></label></div><label class="chk"><input type="checkbox" name="only" value="off"${x.only ? ' checked' : ''}> Only marked down</label></details><p class="row"><button class="small">Show</button>${on ? to('&v=wear&s=list' + at({ z: '', col: '', st: '', top: '', t: '', only: '', f: '' }), 'Clear', 'btn out') : ''}</p>`, { w: x.w, c: x.c, q: x.q })}
<p class="muted" role="status">${all.length.toLocaleString('en-US')} ${all.length === 1 ? 'style' : 'styles'}${pages > 1 ? `, page ${pg + 1} of ${pages}` : ''}</p>${show.length ? grid(show, x.z) : UI.empty('checkroom', 'Nothing fits all of that.', '<p>Try fewer words, or take off a filter.</p>')}${pages > 1 ? `<p class="prow">${pg ? to(`&v=wear&s=list${at()}&pg=${pg - 1}`, 'Back', 'btn out') : ''}<span class="g"></span>${pg < pages - 1 ? to(`&v=wear&s=list${at()}&pg=${pg + 1}`, 'More', 'btn') : ''}</p>` : ''}` };
  }

  // The front of the store.
  const mineOnly = pick(items, {}, std, d.std.un), n = (w) => designs(mineOnly.filter((i) => i.w === w)).length;
  const FACE = { women: ['dress', 'plum'], girls: ['skirt', 'navy'], boys: ['shirt', 'blue'], baby: ['baby', 'yellow'] };
  const deals = designs(order(mineOnly.filter((i) => i.was && i.rt >= 4), 'off')), few = []; for (const g of deals) if (few.filter((y) => y[0].st === g[0].st).length < 2 && few.length < 6) few.push(g);
  return { tab, scripts: 'pics', body: `${old}${search()}<div class="phero"><p>Dress Them Well</p><b style="font-size:26px;line-height:32px">${designs(mineOnly).length.toLocaleString('en-US')} styles for the whole family</b><p>From ${new Set(mineOnly.map((i) => i.st)).size} stores, checked against your standard.</p></div>
<div class="pgrid">${Object.keys(W.WHO).map((w) => to(list({ w }), `${pic({ c: FACE[w][0], col: FACE[w][1], sl: w === 'baby' ? null : 4 })}<b>${W.WHO[w]}</b><span class="muted">${n(w)} styles</span>`, 'ptile pwt')).join('')}</div>
${d.fam.length ? `<h3>Shop for</h3><div class="pbrand">${d.fam.map((y) => to(list({ f: y.id }), `${UI.ava(y.n)} ${esc(y.n)}${y.z ? `, size ${esc(y.z)}` : ''}`, 'btn out')).join('')}</div>` : `<div class="pcard"><p><b>Shop by person</b></p><p class="muted">Add your family with their sizes, and see only what fits each one.</p><p>${to('&v=wear&s=fam', `${icon('person_add')} Add someone`, 'btn out')}</p></div>`}
<h3>What is it for?</h3><div class="pbrand">${Object.entries(W.FOR).map(([t, name]) => to(list({ t }), name, 'btn out')).join('')}</div>
${few.length ? `<h3>Marked down the most</h3>${grid(few)}<p>${to(list({ only: 'off', o: 'off' }), 'See every markdown', 'btn out')} ${to(list({ top: '15', o: 'rate' }), 'Under $15', 'btn out')} ${to(list({ o: 'new' }), 'Newest', 'btn out')}</p>` : ''}<p class="muted">${d.nop ? 'Photos are off: each picture is a drawing of the kind of clothing and its color.' : 'Photos show the garment only, with no person. A piece without such a photo is drawn.'} ${to('&v=wear&s=std', 'Change')}</p>` };

  function family() {
    const e = d.fam.find((y) => y.id === p.i) || (u.bad ? p : {});
    const form = `${f('phwear', `${hid({ s: 'fam', do: 'fam', ...(u.okId(e.id) ? { id: e.id } : {}) })}<label class="f">Name <input name="n" maxlength="30" required value="${esc(e.n || '')}"></label><div class="two"><label class="f">Who <select name="w">${opt(Object.keys(W.WHO).map((w) => [w, whoOf(w)[0].toUpperCase() + whoOf(w).slice(1)]), e.w)}</select></label><label class="f">Size <input name="z" maxlength="14" value="${esc(e.z || '')}" placeholder="8, 2T, 12-18M, M"></label></div><label class="f">Budget, in dollars (optional) <input name="b" inputmode="decimal" maxlength="9" value="${typeof e.b === 'number' ? (e.b ? e.b / 100 : '') : esc(e.b || '')}"></label><label class="f">Note (optional) <input name="note" maxlength="80" value="${esc(e.note || '')}" placeholder="Shoe size, favorite color"></label><button>Save</button>`)}`;
    if (p.i || u.bad) return `<div class="pcard">${form}</div>`;
    return `${d.fam.length ? `<ul class="phlist">${d.fam.map((y) => { const l = d.saved.filter((o) => o.f === y.id), sum = l.reduce((k, o) => k + o.p, 0); return `<li><div class="prow">${UI.ava(y.n)}<span class="g"><b>${esc(y.n)}</b><span class="muted">${[y.z && 'Size ' + y.z, y.note, l.length && `${l.length} on the list, ${dollars(sum)}${y.b ? ` of ${dollars(y.b)}` : ''}`].filter(Boolean).map(esc).join('. ')}</span>${y.b ? UI.bar((sum / y.b) * 100) : ''}<span class="row">${to(`&v=wear&s=list&f=${y.id}`, 'Shop', 'btn')}${to(`&v=wear&s=fam&i=${y.id}`, `${icon('edit')}<span class="vh">Change ${esc(y.n)}</span>`, 'btn out')}${f('phwear', `${hid({ s: 'fam', do: 'famdel', id: y.id })}<button class="ghost small" data-sure="Delete ${esc(y.n)}?" aria-label="Delete ${esc(y.n)}">${icon('delete')}</button>`, 'inline')}</span></span></div></li>`; }).join('')}</ul>` : UI.empty('groups', 'Add each one with a size. Then one press shows only what fits.')}<details class="pcard"${d.fam.length ? '' : ' open'}><summary>Add someone</summary>${form}</details><p class="muted">Names and sizes stay in your own Dialjet. They are never sent to a store or to any website.</p>`;
  }

  function savedList() {
    if (!d.saved.length) return UI.empty('favorite', 'Press "Save to my list" on anything you like.', `<p>${to('&v=wear', 'See the clothing', 'btn')}</p>`);
    const rows = d.saved.map((y) => ({ y, i: data.by.get(y.i) })), open = rows.filter((r) => !r.y.got), by = new Map();
    for (const r of open) if (r.i) by.set(r.i.st, [...(by.get(r.i.st) || []), r.i]);
    let total = 0, ask = false;
    const shops = [...by].map(([st, l]) => { const goods = l.reduce((n, i) => n + i.p, 0), i = l[0], free = i.sh === 0 || (i.fs && goods >= i.fs && !i.member), ship = free ? 0 : i.sh; if (ship === null) ask = true; total += goods + (ship || 0); return `<div class="pcard"><p class="prow"><b class="g">${esc(st)}</b><b class="end">${dollars(goods + (ship || 0))}</b></p><p class="muted">${l.length} ${l.length === 1 ? 'piece' : 'pieces'}, ${dollars(goods)}. ${free ? 'Free shipping' : ship === null ? 'Shipping is not listed' : `Shipping ${dollars(ship)}`}.${i.fs && !free && goods < i.fs ? ` ${dollars(i.fs - goods)} more makes it free${i.member ? ' for store members' : ''}.` : ''}</p>${i.fs && !free ? UI.bar((goods / i.fs) * 100) : ''}</div>`; }).join('');
    const row = ({ y, i }) => { const dif = i ? i.p - y.p : 0; return `<li${y.got ? ' class="poff"' : ''}><div class="prow">${pic(i || { c: 'top', col: '' })}<span class="g"><b>${esc(y.n)}</b><span class="muted">${[y.z ? 'Size ' + y.z : 'No size chosen', y.st, i && i.cn].filter(Boolean).map(esc).join(', ')}</span><span>${i ? dollars(i.p) : 'Not sold any more'}${dif ? ` <span class="${dif < 0 ? 'up' : 'dn'}">${dif < 0 ? 'down' : 'up'} ${dollars(Math.abs(dif))}</span>` : ''}${i && y.z && i.out.includes(y.z) ? ' <span class="dn">size sold out</span>' : ''}</span><span class="row">${i ? to(`&v=wear&s=one&i=${i.id}&z=${encodeURIComponent(y.z)}`, 'Open', 'btn out') : ''}${f('phwear', `${hid({ s: 'saved', do: 'got', id: y.id })}<button class="ghost small">${y.got ? 'Not bought' : 'Bought'}</button>`, 'inline')}${f('phwear', `${hid({ s: 'saved', do: 'drop', id: y.id })}<button class="ghost small" aria-label="Remove ${esc(y.n)}">${icon('delete')}</button>`, 'inline')}</span></span></div></li>`; };
    const groups = [...d.fam.map((y) => [y.n, open.filter((r) => r.y.f === y.id)]), ['Everyone', open.filter((r) => !famName(r.y.f))]].filter((g) => g[1].length), got = rows.filter((r) => r.y.got);
    const text = groups.map(([n, l]) => `${n}\n${l.map(({ y, i }) => `- ${y.n}${y.z ? ', size ' + y.z : ''}${i && i.cn ? ', ' + i.cn : ''}, ${y.st}, ${dollars(i ? i.p : y.p)}${i && i.url ? '\n  ' + i.url : ''}`).join('\n')}`).join('\n\n');
    return `${open.length ? `<div class="phero"><p>The whole list</p><b class="n">${dollars(total)}</b><p>${ask ? 'Some shipping is not listed. ' : 'With shipping. '}Tax is not included.</p></div>` : ''}${groups.map(([n, l]) => `${groups.length > 1 || n !== 'Everyone' ? `<h3>${esc(n)}</h3>` : ''}<ul class="phlist">${l.map(row).join('')}</ul>`).join('')}${shops ? `<h3>By store</h3>${shops}` : ''}${got.length ? `<details><summary>Bought (${got.length})</summary><ul class="phlist">${got.map(row).join('')}</ul>${f('phwear', `${hid({ s: 'saved', do: 'done' })}<button class="ghost small">Clear what was bought</button>`, 'inline')}</details>` : ''}${text ? `<p class="row">${UI.file('clothing.txt', 'text/plain', text, 'Save as a file')}${f('phnote', `<input type="hidden" name="text" value="${esc(('Clothing list\n' + text).slice(0, 6000))}"><button class="ghost small">${icon('sticky_note')} Keep it in Notes</button>`, 'inline')}</p><p class="muted">From Notes you can email it to someone who shops for you.</p>` : ''}`;
  }
}
module.exports = { APPS, ACTS, VIEWS: { wear }, read, pick, designs };
