'use strict';
// The Shopping app of My phone. It has its own cart (createShopping in
// src/app.js), nothing shared with the list on the Dialjet phone line.
//   - The aisles are in src/shop/departments.js; their brands and items come
//     from the owner's collected lists (src/catalog-data.js).
//   - A search costs about a cent, so the stores are asked only when the
//     owner presses something, never by the page itself.
//   - Food is shown only when src/shop/kosher.js lets it through.
//   - Nothing is ordered but from the button that says the total.
const { hasCard } = require('../cardcheck');
const { HDate } = require('@hebcal/core');
const decency = require('../decency');
const UI = require('./phoneui');
const { esc, icon, opt } = UI;
const { DEPTS, BASKETS } = require('./departments');
const KEY = 'ph-shopx';
const CARD = 'That looks like a card number, so it was not saved.';
const FULL = 'There is no more room. Please delete something first.';
const MOST = { saved: 40, watch: 12, lists: 10, recent: 8 };
const dollars = (c) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const NOT_ORDERED = {
  unsure: 'The store did not answer, so your order may have gone through. Dialjet will not send it again. Please check your orders at zinc.com. If it is not there, remove the item and add it again.',
  changed: 'The prices changed, so nothing was ordered. Please look at the new total.', 'no-address': 'Nothing was ordered. Please save your address first.', 'over-order': 'Nothing was ordered: this is more than your limit for one order.',
  'over-month': 'Nothing was ordered: this is more than your limit for the month.', 'low-balance': 'Nothing was ordered: your store account does not have enough money in it.', 'not-connected': 'Nothing was ordered: the stores are not connected yet.', empty: 'Your cart is empty.',
};
const SORT = [['', 'Best value'], ['cheap', 'Lowest price'], ['rated', 'Best rated'], ['pop', 'Most bought']];
const STARS = [['', 'Any rating'], ['3', '3 stars and up'], ['4', '4 stars and up'], ['4.5', '4 and a half and up']];
const cap = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
const cat = () => require('../catalog-data');

async function mine(store) {
  const d = (await store.get(KEY).catch(() => null)) || {};
  const l = (k) => (Array.isArray(d[k]) ? d[k].filter(Boolean) : []);
  return { saved: l('saved'), watch: l('watch'), lists: l('lists'), recent: l('recent').filter((x) => typeof x === 'string') };
}
async function keep(u, d) {
  if (Buffer.byteLength(JSON.stringify(d)) > u.max) return false;
  await u.store.set(KEY, d);
  return true;
}
const sameAs = (a, b) => a.n.toLowerCase() === b.n.toLowerCase() && (a.b || '') === (b.b || '');
const refuse = (t) => (hasCard(t) ? CARD : decency.badText(t) || require('./plan').blocked(t) ? 'That item is not sold here.' : '');
const within = (work, ms) => { let t; return Promise.race([work.catch(() => null), new Promise((ok) => { t = setTimeout(() => ok('slow'), ms); })]).finally(() => clearTimeout(t)); };
const lines = (v) => String(v || '').split(/[\n;]+/).map((x) => x.replace(/^\s*(?:[-*•]+|\d+[.)])\s+/, '').trim()).filter(Boolean);
const count = (t) => { const m = /^(\d{1,2})\s*x?\s+(?!(oz|lb|pack|count|ct|inch|ply|gallon|percent)\b)(.+)$/i.exec(t); return m ? [m[3], Number(m[1])] : [t, 1]; };

// Several things into the cart at once. Says plainly what did not go in.
async function addAll(sh, list) {
  let n = 0; const no = [];
  for (const [name, qty, extra] of list) { const r = await sh.addItem(name, qty, extra || {}); if (r.ok) n++; else { no.push(r.why); if (r.why === 'full') break; } }
  const why = no.includes('full') ? ' Your cart is full, so the rest was left out.' : no.includes('card') ? ' One line looked like a card number and was left out.' : no.includes('blocked') ? ' Something that is not sold here was left out.' : '';
  return n ? `Added ${n} ${n === 1 ? 'thing' : 'things'} to your cart.${why}` : why.trim() || 'Please type at least one item.';
}

const ACTS = {
  phfind: async () => '',
  phcode: async () => '',
  async phcart(p, u) {
    const sh = u.ctx.cart; if (!sh) return 'Shopping is not ready yet.';
    const r = await sh.addItem(p.name, p.qty, { brand: p.brand || '', details: p.details || '' });
    if (r.ok && u.okId(p.was)) { const d = await mine(u.store); await keep(u, { ...d, saved: d.saved.filter((x) => x.id !== p.was) }); }
    return r.ok ? 'Added to your cart.' : r.why === 'card' ? CARD : r.why === 'blocked' ? 'That item is not sold here.' : r.why === 'full' ? FULL : 'Please type an item.';
  },
  async phqty(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const l = await sh.getList(), it = l.items.find((x) => x.id === p.id);
    if (!it) return 'That is not in your cart any more.';
    if (p.drop) { await sh.changeItem(p.id, { remove: true }); return 'Removed.'; }
    if (p.skip !== undefined) { await sh.changeItem(p.id, { skip: p.skip === '1' }); return p.skip === '1' ? 'Saved. It stays in your cart and is not ordered now.' : 'Saved.'; }
    if (p.later) {
      const d = await mine(u.store), x = { id: u.newId(), n: it.name, b: it.brand || '', x: it.details || '', at: u.now() };
      if (!(await keep(u, { ...d, saved: [x, ...d.saved.filter((y) => !sameAs(y, x))].slice(0, MOST.saved) }))) return FULL;
      await sh.changeItem(p.id, { remove: true });
      return 'Saved for later.';
    }
    const step = p.step === '1' ? 1 : p.step === '-1' ? -1 : 0;
    if (step < 0 && it.qty <= 1) { await sh.changeItem(p.id, { remove: true }); return 'Removed.'; }
    const ch = { qty: step ? it.qty + step : p.qty === undefined ? it.qty : p.qty };
    if (p.brand !== undefined || p.details !== undefined) { const no = refuse(`${p.brand || ''} ${p.details || ''}`); if (no) return no; if ((p.brand || '') !== (it.brand || '')) ch.brand = p.brand || ''; if ((p.details || '') !== (it.details || '')) ch.details = p.details || ''; }
    if (p.from !== undefined) ch.store = p.from || null;
    await sh.changeItem(p.id, ch);
    return 'Saved.';
  },
  async phaddr(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const l = await sh.getList(), i = parseInt(p.i, 10), all = (l.addresses || []).length ? l.addresses : l.address ? [{ ...l.address, label: 'Home' }] : [];
    if (p.do === 'use' || p.do === 'del') {
      const a = all[i]; if (!a) return 'That address is not here any more.';
      if (p.do === 'use') { l.address = a; await sh.saveList(l); return 'Saved. Orders go to this address now.'; }
      l.addresses = all.filter((x) => x !== a);
      if (l.address && l.address.line1 === a.line1 && l.address.zip === a.zip) l.address = l.addresses[0] || null;
      await sh.saveList(l);
      return 'Removed.';
    }
    const t = (v, n) => u.line(v, n);
    const a = { first: t(p.first, 30), last: t(p.last, 30), line1: t(p.line1, 60), line2: t(p.line2, 40), city: t(p.city, 40), state: t(p.state, 2).toUpperCase(), zip: t(p.zip, 10), phone: String(p.phone || '').replace(/\D/g, '').slice(-10) };
    const label = t(p.label, 30) || (all.length ? 'Another address' : 'Home');
    if ([...Object.values(a), label].some((x) => hasCard(x))) return CARD;
    if (!require('./shop').validAddress(a)) return 'Please fill in every line (apartment is optional), a 5 digit ZIP and a 10 digit phone number.';
    if (decency.badText(label)) return 'That cannot be saved here.';
    const rest = all.filter((x) => !(x.line1 === a.line1 && x.zip === a.zip && (x.line2 || '') === a.line2));
    if (rest.length >= 9) return 'You have 9 addresses. Please remove one first.';
    l.address = { ...a, label }; l.addresses = [l.address, ...rest];
    await sh.saveList(l);
    return 'Address saved.';
  },
  async phstores(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const { STORES } = require('./plan');
    const l = await sh.getList();
    const pick = Object.keys(STORES).filter((r) => p['s_' + r] === 'on');
    if (!pick.length) return 'Please choose at least one store.';
    l.stores = [...pick, ...l.stores.filter((r) => !STORES[r])];
    await sh.saveList(l);
    return 'Saved.';
  },
  async phorder(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const r = await sh.placeOrder(Number(p.total), 'phone-' + p.total + '-' + String(p.n || '').slice(0, 24));
    if (r.ok) return `Ordered: ${r.placed.map((o) => `${o.name}, ${dollars(o.total)}`).join('; ')}.${r.failed.length ? ' One store did not take the order. Those items are still in your cart.' : ''}${(r.unsure || []).length ? ' One store did not answer, so that order may have gone through. Please check at zinc.com before ordering it again.' : ''}`;
    return NOT_ORDERED[r.why] || 'Nothing was ordered. Please try again.';
  },
  // Everything else a button here can do.
  async phshop(p, u) {
    const sh = u.ctx.cart; if (!sh) return 'Shopping is not ready yet.';
    const d = await mine(u.store), name = u.line(p.name, 80), brand = u.line(p.brand, 30);
    const at = (l) => l.find((x) => x.id === p.id);
    if (p.do === 'later' || p.do === 'watch') {
      const no = !name ? 'Please type an item.' : refuse(`${name} ${brand}`); if (no) return no;
      const c = Math.round(Number(p.price)), k = p.do === 'later' ? 'saved' : 'watch';
      const x = { id: u.newId(), n: name, b: brand, at: u.now() };
      if (c > 0 && c < 1e7) { if (k === 'watch') x.h = [[u.today, c, u.line(p.r, 40)]]; else { x.p = c; x.r = u.line(p.r, 40); } }
      if (k === 'watch' && d.watch.length >= MOST.watch && !d.watch.some((y) => sameAs(y, x))) return `You are watching ${MOST.watch} prices. Please take one off first.`;
      const was = d[k].find((y) => sameAs(y, x));
      if (was && k === 'watch') return 'Saved. You are already watching this price.';
      d[k] = [x, ...d[k].filter((y) => !sameAs(y, x))].slice(0, MOST[k]);
      return (await keep(u, d)) ? (k === 'saved' ? 'Saved for later.' : 'Saved. You will find it in Saved, under Price watch.') : FULL;
    }
    if (p.do === 'unsave' || p.do === 'unwatch') { const k = p.do === 'unsave' ? 'saved' : 'watch'; d[k] = d[k].filter((x) => x.id !== p.id); await keep(u, d); return 'Removed.'; }
    if (p.do === 'check') {
      const x = at(d.watch); if (!x) return 'That is not here any more.';
      if (!sh.connected) return 'Prices start once a store account is connected.';
      const r = await within(sh.priceChoices(x.n, { brand: x.b }, 'cheap'), 8000);
      if (r === 'slow') return 'The stores are slow to answer. Please press it again in a few seconds.';
      const o = r && r.choices.flatMap((c) => c.offers).sort((a, b) => a.p - b.p)[0];
      if (!o) return 'No store shows it right now.';
      const last = (x.h || [])[(x.h || []).length - 1];
      x.h = [...(x.h || []).filter((y) => y[0] !== u.today), [u.today, o.p, require('./plan').storeName(o.r)]].slice(-20);
      await keep(u, d);
      const now = `${dollars(o.p)} at ${require('./plan').storeName(o.r)}`;
      return `Saved. ${!last || last[1] === o.p ? `The price is ${now}.` : o.p < last[1] ? `It went down ${dollars(last[1] - o.p)}. Now ${now}.` : `It went up ${dollars(o.p - last[1])}. Now ${now}.`}`;
    }
    if (p.do === 'savelist') {
      const l = await sh.getList(); if (!l.items.length) return 'Your cart is empty.';
      const n = u.line(p.n, 40) || 'My list', no = refuse(n); if (no) return no === CARD ? CARD : 'Please choose another name.';
      if (d.lists.length >= MOST.lists && !d.lists.some((x) => x.n === n)) return `You have ${MOST.lists} lists. Please delete one first.`;
      d.lists = [{ id: u.newId(), n, i: l.items.map((x) => [x.name, x.qty, x.brand || '', x.details || '']) }, ...d.lists.filter((x) => x.n !== n)];
      return (await keep(u, d)) ? `Saved as "${n}".` : FULL;
    }
    if (p.do === 'uselist') { const x = at(d.lists); return x ? addAll(sh, x.i.map(([n, q, b, s]) => [n, q, { brand: b, details: s }])) : 'That list is not here any more.'; }
    if (p.do === 'dellist') { d.lists = d.lists.filter((x) => x.id !== p.id); await keep(u, d); return 'Deleted.'; }
    if (p.do === 'many') return addAll(sh, lines(p.text).slice(0, 30).map(count));
    if (p.do === 'basket') { const b = BASKETS[parseInt(p.b, 10)]; return b ? addAll(sh, b[2].filter((_, i) => p['x' + i] === 'on').map((n) => [n, 1])) : ''; }
    if (p.do === 'again') {
      const o = ((await u.store.get('orders')) || []).find((x) => String(x.id) === String(p.id));
      return o ? addAll(sh, (o.items || []).map((x) => { const m = /^(\d+) (?:x )?(.*)$/.exec(String(x)); return m ? [m[2], Number(m[1])] : [String(x), 1]; })) : 'That order is not here any more.';
    }
    if (p.do === 'clear') { const l = await sh.getList(); l.items = []; await sh.saveList(l); return 'Cleared. Your cart is empty.'; }
    if (p.do === 'forget') { d.recent = []; await keep(u, d); return 'Cleared.'; }
    return '';
  },
};

async function shop(p, u) {
  const sh = u.ctx.cart;
  if (!sh) return { body: '<p>Shopping is not ready yet.</p>' };
  const { STORES, storeName } = require('./plan');
  const { label } = require('./shop');
  const { f, hid, to } = u;
  const [l, d] = await Promise.all([sh.getList(), mine(u.store)]);
  const a = String(p.a || '');
  let s = u.s;
  if (!s && a === 'phorder') s = 'cart';
  if (!s && a === 'phqty') s = 'cart';
  if (!s && (a === 'phaddr' || a === 'phstores')) s = 'set';
  // A product's own buttons leave the results where they were.
  const finding = a === 'phfind' || (p.q && (a === 'phcart' || a === 'phshop'));
  const TABS = [['&v=shop', 'Shop', 'storefront'], ['&v=shop&s=saved', 'Saved', 'favorite', d.saved.length], ['&v=shop&s=cart', 'Cart', 'shopping_cart', l.items.length], ['&v=shop&s=orders', 'Orders', 'local_shipping'], ['&v=shop&s=set', 'Delivery', 'location_on']];
  const tab = ['shop', TABS, '&v=shop' + (['saved', 'cart', 'orders', 'set'].includes(s) ? '&s=' + s : '')];
  const names = () => [...new Set([...d.recent, ...DEPTS.flatMap((x) => x.a.map((y) => y[0].toLowerCase()))])].slice(0, 160);
  const search = (q = '') => `${f('phfind', `<div class="psrch"><input name="q" type="search" required maxlength="60" list="phsug" value="${esc(q)}" placeholder="Search ${l.stores.length} stores" aria-label="What are you looking for?"><button aria-label="Search the stores">${icon('search')}</button></div>`)}<datalist id="phsug">${names().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
  const find = (q, words, cls = '', more = {}) => f('phfind', `${hid({ q, ...more })}<button${cls ? ` class="${cls}"` : ''}>${words}</button>`, 'inline');
  const food = '<p class="muted">Food is shown only when its listing says that it is kosher. Always check the hechsher yourself.</p>';

  if (finding || a === 'phcode') {
    const q = u.line(p.q, 60), no = refuse(q); let out = '';
    if (a === 'phcode') {
      const code = String(p.code || '').replace(/\D/g, '').slice(0, 14);
      if (!sh.connected) out = '<p>Prices start once a store account is connected.</p>';
      else {
        const r = await within(sh.priceBarcode(code), 8000);
        const c = r && r.ok && r.products && r.products[0];
        out = r === 'slow' ? '<p>The stores are slow to answer. Press Look it up again in a few seconds.</p>' : !r || !r.ok ? `<p class="warn">${r && r.why === 'blocked' ? 'That item is not sold here.' : 'That is not a full barcode. Type every number under the lines, also the small ones at the ends.'}</p>`
          : c ? `<h3>${esc(r.name || 'Found')}</h3>${card({ t: c.t, offers: c.offers, b: '', s: 0, n: 0 }, 0, { q: r.name || c.t })}` : `<p>${r.name ? `This is ${esc(r.name)}. ` : ''}No store shows a price for it right now.</p>${r.name ? f('phcart', `${hid({ name: r.name.slice(0, 60), qty: 1 })}<button>${icon('shopping_cart')} Add to cart</button>`) : ''}`;
      }
      return { tab, back: '&v=shop', title: 'Barcode', body: codeForm(code) + out };
    }
    if (no || !q) return { tab, back: '&v=shop', body: search(q) + `<p class="warn">${no || 'Please type an item.'}</p>` };
    if (!d.recent.includes(q.toLowerCase())) { d.recent = [q.toLowerCase(), ...d.recent].slice(0, MOST.recent); await keep(u, d); }
    if (!sh.connected) return { tab, back: '&v=shop', body: `${search(q)}<div class="pcard"><p><b>${esc(q)}</b></p><p>Prices start once a store account is connected. You can still keep it in your cart.</p>${f('phcart', `${hid({ name: q, qty: 1 })}<button>${icon('shopping_cart')} Add to cart</button>`)}</div>` };
    const by = ['cheap', 'rated', 'pop'].includes(p.by) ? p.by : '';
    const r = await within(sh.priceChoices(q, {}, by || 'value'), 8000);
    if (r === 'slow') out = '<p>The stores are slow to answer. Press Search again in a few seconds.</p>';
    else if (!r || !r.choices.length) {
      const fix = require('./spell').fixItem(q);
      out = `${UI.empty('search', `Nothing was found for "${esc(q)}".`)}${fix.changed ? `<p>Did you mean ${find(fix.text, esc(fix.text), 'small')}</p>` : ''}<p>Try fewer words. Food is shown only when it is kosher.</p>`;
    } else {
      const all = r.choices, brands = [...new Set(all.map((c) => c.b).filter(Boolean))].sort(), sold = [...new Set(all.flatMap((c) => c.offers.map((o) => o.r)))];
      const st = sold.includes(p.st) ? p.st : '', br = brands.includes(p.br) ? p.br : '', min = STARS.some((x) => x[0] === p.min) ? p.min : '', top = Math.max(0, Math.round((Number(String(p.top || '').replace(/[$,]/g, '')) || 0) * 100));
      const show = all.map((c) => ({ ...c, offers: c.offers.filter((o) => (!st || o.r === st) && (!top || o.p <= top)) })).filter((c) => c.offers.length && (!br || c.b === br) && (!min || c.s >= Number(min)));
      const on = [st, br, min, top].filter(Boolean).length;
      const st0 = { q, by, st, br, min, top: top ? (top / 100).toFixed(2) : '' };
      const low = Math.min(...all.flatMap((c) => c.offers.map((o) => o.p)));
      out = `<div class="prow pfound"><span class="g"><b>${esc(cap(r.name))}</b><span class="muted">${show.length} of ${all.length} products, from ${dollars(low)}</span></span></div>
${f('phfind', `${hid({ q })}<div class="two"><label class="f">Show first <select name="by" data-auto>${opt(SORT, by)}</select></label><label class="f">Store <select name="st" data-auto>${opt([['', 'Every store'], ...sold.map((x) => [x, storeName(x)])], st)}</select></label></div><details${br || min || top ? ' open' : ''}><summary>More filters${on ? ` (${on} on)` : ''}</summary><div class="two"><label class="f">Brand <select name="br" data-auto>${opt([['', 'Every brand'], ...brands.map((b) => [b, b])], br)}</select></label><label class="f">Rating <select name="min" data-auto>${opt(STARS, min)}</select></label></div><label class="f">Not more than (dollars) <input name="top" inputmode="decimal" maxlength="8" value="${esc(st0.top)}"></label></details><p class="row"><button class="small">Show</button></p>`)}${on ? find(q, 'Clear the filters', 'ghost small') : ''}
${show.length ? show.map((c, i) => card(c, i, st0)).join('') : '<p>Nothing fits those filters.</p>'}${food}`;
    }
    return { tab, back: '&v=shop', title: 'Results', body: search(q) + out };
  }

  // One product: price, stars, what each store asks, and what to do with it.
  function card(c, i, st0) {
    const o = [...c.offers].sort((x, y) => x.p - y.p), save = o.length > 1 ? o[o.length - 1].p - o[0].p : 0, one = o[0];
    const name = String(c.t).slice(0, 60), each = one.q > 1 ? `${dollars(Math.max(1, Math.round(one.p / one.q)))} for each ${esc(String(one.un || 'piece').replace(/s$/, ''))}` : '';
    const h = { ...st0, name, brand: c.b || '', price: one.p, r: storeName(one.r) };
    return `<article class="pcard pprod">${i ? '' : `<span class="pbest">${esc((SORT.find((x) => x[0] === (st0.by || '')) || SORT[0])[1])}</span>`}<h3>${esc(c.t)}</h3>${c.s ? `<p class="muted pstar"><b class="pstars" style="--s:${Math.round(c.s * 20)}%" aria-hidden="true"></b> ${c.s} out of 5${c.n ? `, ${Number(c.n).toLocaleString('en-US')} reviews` : ''}</p>` : ''}
<p><span class="pprice">${dollars(one.p)}</span> at ${esc(storeName(one.r))}${each ? `<br><span class="muted">${each}</span>` : ''}${save > 0 ? `<br><span class="up">Save ${dollars(save)} by choosing the right store</span>` : ''}</p>
${o.length > 1 ? `<details><summary>Compare ${Math.min(o.length, 8)} stores</summary><table class="keys">${o.slice(0, 8).map((x) => `<tr><td>${esc(storeName(x.r))}${UI.bar((x.p / o[o.length - 1].p) * 100)}</td><td><b>${dollars(x.p)}</b></td></tr>`).join('')}</table></details>` : ''}
${f('phcart', `${hid({ ...st0, name, brand: c.b || '' })}<span class="row"><label>How many <input name="qty" type="number" min="1" max="99" value="1" class="pqty"></label><button>${icon('shopping_cart')} Add to cart</button></span>`)}
<div class="row">${f('phshop', `${hid({ ...h, do: 'later' })}<button class="ghost small">${icon('favorite')} Save for later</button>`, 'inline')}${f('phshop', `${hid({ ...h, do: 'watch' })}<button class="ghost small">${icon('trending_down')} Watch the price</button>`, 'inline')}</div></article>`;
  }
  function codeForm(code = '') { return `<div class="pcard"><p>Type the numbers under the lines of a barcode to see what it is and where it costs the least.</p>${f('phcode', `<div class="psrch"><input name="code" inputmode="numeric" required maxlength="16" value="${esc(code)}" placeholder="The barcode numbers" aria-label="The barcode numbers"><button>Look it up</button></div>`)}</div>`; }

  if (s === 'cart') {
    if (!l.items.length) return { tab, title: 'Your cart', body: UI.empty('shopping_cart', 'Your cart is empty.', `<p>${to('&v=shop', 'Start shopping', 'btn')}</p>`) + (d.lists.length ? lists() : '') };
    const go = sh.connected && p.go === '1', active = l.items.filter((i) => !i.skip).length;
    let r = null, sum = '';
    if (go) {
      r = await within(sh.plan(), 7000);
      if (r === 'slow') sum = `<meta http-equiv="refresh" content="4;url=${u.base}/shop?p=apps&amp;v=shop&amp;s=cart&amp;go=1"><p role="status">Checking the prices. This page updates by itself.</p>`;
      else if (!r) sum = '<p class="warn">The prices could not be checked right now. Please try again in a minute.</p>';
      else {
        const can = await sh.canOrder(r);
        sum = `<div class="phero"><p>Total</p><b class="n">${dollars(r.total)}</b><p>With estimated shipping, tax, and the $1 ordering fee for each store.</p></div>${r.groups.map((g) => { const { freeOver, ship } = STORES[g.r] || {}; const goods = g.items.reduce((n, i) => n + (i.price || 0), 0); return `<div class="pcard"><p class="prow">${UI.dot('#a34a16', 'storefront')}<b class="g">${esc(g.name)}</b><b class="end">${dollars(g.total)}</b></p><ul>${g.items.map((i) => `<li>${esc(i.title || i.name)}, ${i.qty} for ${dollars(i.price)}</li>`).join('')}</ul>${ship && freeOver > goods ? `<p class="muted">Usually ${dollars(freeOver - goods)} more here makes the shipping free.</p>${UI.bar((goods / freeOver) * 100)}` : ''}</div>`; }).join('')}${r.missing.length ? `<p>Not found: ${esc(r.missing.map((i) => i.name).join(', '))}</p>` : ''}${can.ok ? `<p>${icon('local_shipping')} Delivered to ${l.address ? `<b>${esc(l.address.label || '')}</b> ${esc(`${l.address.line1}, ${l.address.city}`)}. ${to('&v=shop&s=set', 'Change')}` : 'a practice address.'}</p>${f('phorder', `${hid({ s: 'cart', total: r.total, n: u.newId() })}<button class="big">Order it for ${dollars(r.total)}</button>`)}${sh.practice ? '<p class="muted">Practice: nothing is really bought.</p>' : ''}` : `<p class="warn">${esc(cap((NOT_ORDERED[can.why] || 'This cannot be ordered yet.').replace(/^Nothing was ordered[:.] ?/, '')))}</p>${can.why === 'no-address' ? `<p>${to('&v=shop&s=set', 'Add your address', 'btn')}</p>` : ''}`}`;
      }
    } else if (sh.connected) sum = active ? `<p>${to('&v=shop&s=cart&go=1', 'See the total', 'btn big')}</p>` : '<p>Everything in the cart is set aside.</p>';
    else sum = '<p class="muted">Prices and ordering start once a store account is connected. Until then, this is your shopping list.</p>';
    const priced = {}; if (r && r.groups) for (const g of r.groups) for (const i of g.items) priced[i.id] = `${dollars(i.price)} at ${g.name}`;
    const items = l.items.map((i) => { const n = esc(label(i)); return `<li${i.skip ? ' class="poff"' : ''}><div class="prow">${UI.dot(i.skip ? '#5b5e66' : '#a34a16', 'shopping_bag')}<span class="g"><b>${n}</b><span class="muted">${i.skip ? 'Set aside, not ordered now' : priced[i.id] ? esc(priced[i.id]) : i.store ? 'Only from ' + esc(storeName(i.store)) : ''}</span>${f('phqty', `${hid({ s: 'cart', id: i.id })}<span class="pstep"><button name="step" value="-1" aria-label="One less of ${n}">&minus;</button><b>${i.qty}</b><button name="step" value="1" aria-label="One more of ${n}"${i.qty > 98 ? ' disabled' : ''}>+</button><button class="ghost small" name="drop" value="1" aria-label="Remove ${n}">${icon('delete')}</button></span>`)}<details><summary>Change</summary>${f('phqty', `${hid({ s: 'cart', id: i.id })}<div class="two"><label class="f">How many <input name="qty" type="number" min="1" max="99" value="${i.qty}"></label><label class="f">Brand <input name="brand" maxlength="30" value="${esc(i.brand || '')}"></label></div><label class="f">Size, color or kind <input name="details" maxlength="60" value="${esc(i.details || '')}"></label><label class="f">Buy it from <select name="from">${opt([['', 'The best price'], ...l.stores.map((x) => [x, storeName(x)])], i.store || '')}</select></label><button class="small">Save</button>`)}<div class="row">${f('phqty', `${hid({ s: 'cart', id: i.id, later: 1 })}<button class="ghost small">${icon('favorite')} Save for later</button>`, 'inline')}${f('phqty', `${hid({ s: 'cart', id: i.id, skip: i.skip ? 0 : 1 })}<button class="ghost small">${i.skip ? 'Order it this time' : 'Not this time'}</button>`, 'inline')}</div></details></span></div></li>`; }).join('');
    const text = l.items.map((i) => `${i.qty} ${label(i)}`).join('\n');
    return { tab, title: 'Your cart', head: UI.printBtn('<span class="vh">Print</span>'), body: `<ul class="phlist">${items}</ul>${sum}<details><summary>More</summary>${f('phshop', `${hid({ s: 'cart', do: 'savelist' })}<div class="psrch"><input name="n" maxlength="40" placeholder="Name this list" aria-label="Name this list"><button>Save it</button></div>`)}<p class="row">${UI.file('shopping.txt', 'text/plain', text, 'Save as a file', 'btn out')}${f('phshop', `${hid({ s: 'cart', do: 'clear' })}<button class="ghost small" data-sure="Empty the whole cart?">Empty the cart</button>`, 'inline')}</p></details>${d.lists.length ? lists() : ''}` };
  }
  function lists() { return `<h3>Your saved lists</h3><ul class="phlist">${d.lists.map((x) => `<li><div class="prow">${UI.dot('#4b6a1e', 'list_alt')}<span class="g"><b>${esc(x.n)}</b><span class="muted">${x.i.length} ${x.i.length === 1 ? 'thing' : 'things'}: ${esc(x.i.map((y) => y[0]).join(', ').slice(0, 70))}</span></span>${f('phshop', `${hid({ s: 'cart', do: 'uselist', id: x.id })}<button class="small" aria-label="Put ${esc(x.n)} in the cart">Add</button>`, 'inline')}${f('phshop', `${hid({ s: 'cart', do: 'dellist', id: x.id })}<button class="ghost small" data-sure="Delete the list ${esc(x.n)}?" aria-label="Delete ${esc(x.n)}">${icon('delete')}</button>`, 'inline')}</div></li>`).join('')}</ul>`; }

  if (s === 'saved') {
    const watch = d.watch.map((x) => {
      const h = x.h || [], last = h[h.length - 1], low = h.length ? Math.min(...h.map((y) => y[1])) : 0, first = h[0], n = esc(`${x.b ? x.b + ' ' : ''}${x.n}`), dif = last && first ? last[1] - first[1] : 0;
      return `<div class="pcard"><p><b>${n}</b></p>${last ? `<p><span class="pprice">${dollars(last[1])}</span> ${last[2] ? 'at ' + esc(last[2]) : ''}<br><span class="${dif > 0 ? 'dn' : dif < 0 ? 'up' : 'muted'}">${dif ? `${dif < 0 ? 'Down' : 'Up'} ${dollars(Math.abs(dif))} since you started` : 'The same since you started'}</span><br><span class="muted">Lowest ${dollars(low)}. Checked ${esc(u.nice(last[0]))}.</span></p>${UI.spark(h.map((y) => y[1]))}` : ''}<div class="row">${f('phshop', `${hid({ s: 'saved', do: 'check', id: x.id })}<button class="small">${icon('refresh')} Check now</button>`, 'inline')}${f('phcart', `${hid({ s: 'saved', name: x.n.slice(0, 60), brand: x.b, qty: 1 })}<button class="ghost small">Add to cart</button>`, 'inline')}${f('phshop', `${hid({ s: 'saved', do: 'unwatch', id: x.id })}<button class="ghost small" aria-label="Stop watching ${n}">${icon('delete')}</button>`, 'inline')}</div></div>`;
    }).join('');
    const kept = d.saved.map((x) => { const n = esc(`${x.b && !x.n.toLowerCase().startsWith(x.b.toLowerCase()) ? x.b + ' ' : ''}${x.n}`); return `<li><div class="prow">${UI.dot('#a82450', 'favorite')}<span class="g"><b>${n}</b><span class="muted">${x.p ? `${dollars(x.p)}${x.r ? ' at ' + esc(x.r) : ''} when saved` : 'Saved ' + esc(u.when(x.at))}</span><span class="row">${f('phcart', `${hid({ s: 'saved', name: x.n.slice(0, 60), brand: x.b, details: x.x || '', qty: 1, was: x.id })}<button class="small" aria-label="Move ${n} to the cart">To cart</button>`, 'inline')}${f('phshop', `${hid({ s: 'saved', do: 'unsave', id: x.id })}<button class="ghost small" aria-label="Remove ${n}">${icon('delete')}</button>`, 'inline')}</span></span></div></li>`; }).join('');
    return { tab, title: 'Saved', body: `<h3>Saved for later</h3>${kept ? `<ul class="phlist">${kept}</ul>` : UI.empty('favorite', 'Press Save for later on anything you like.')}<h3>Price watch</h3>${watch || '<p class="muted">Press Watch the price on a product. Then come back and press Check now to see if it went down.</p>'}${d.lists.length ? lists() : ''}` };
  }

  if (s === 'orders') {
    const raw = ((await u.store.get('orders')) || []).slice(-10).reverse();
    const live = p.see === '1' && raw.length ? await within(sh.orders(), 7000) : null, got = new Map((Array.isArray(live) ? live : []).map((x) => [x.id, x]));
    const SAY = { pending: 'Being sent to the store', in_progress: 'The store is working on it', order_placed: 'The store has the order', order_failed: 'The store did not take this order', cancelled: 'Canceled', shipped: 'On the way', delivered: 'Delivered' };
    const sp = await sh.spent().catch(() => ({})), used = sp.orders || 0, max = sh.limits && sh.limits.perMonth;
    return { tab, title: 'Your orders', body: raw.length ? `<div class="phero"><p>Ordered this month</p><b class="n">${dollars(used)}</b>${max ? `<p>Your limit is ${dollars(max)} a month</p>` : ''}</div>${live === 'slow' ? '<p>The stores are slow to answer. Please try again in a minute.</p>' : ''}<p class="row">${sh.connected ? to('&v=shop&s=orders&see=1', `${icon('refresh')} Where are they now?`, 'btn out') : ''}${to('&v=pack', `${icon('package_2')} Packages`, 'btn out')}</p>${raw.map((x) => { const g = got.get(x.id), st = x.unsure ? 'Not confirmed. Please check at zinc.com' : g && SAY[g.status]; return `<div class="pcard"><p class="prow">${UI.dot('#3c6e2f', 'package_2')}<span class="g"><b>${esc(x.name)}</b><span class="muted">${esc(u.when(x.at))}${x.practice ? ', practice' : ''}</span></span><b class="end">${dollars(x.total)}</b></p>${st ? `<p><span class="pbest">${st}</span></p>` : ''}<ul>${(x.items || []).map((y) => `<li>${esc(y)}</li>`).join('')}</ul>${f('phshop', `${hid({ s: 'cart', do: 'again', id: x.id })}<button class="ghost small">Buy it all again</button>`, 'inline')}</div>`; }).join('')}<p class="muted">To return something, or if a package did not come, write to the store. ${to('&v=new', 'Write an email')}</p>` : UI.empty('local_shipping', 'No orders yet.') };
  }

  if (s === 'set') {
    const all = (l.addresses || []).length ? l.addresses : l.address ? [{ ...l.address, label: 'Home' }] : [], first = !all.length;
    const F = (k, n, more = '') => `<label class="f">${n} <input name="${k}" maxlength="60" value="${esc(u.bad && a === 'phaddr' ? p[k] || '' : '')}"${/line2|label/.test(k) ? '' : ' required'}${more}></label>`;
    const cur = (x) => l.address && x.line1 === l.address.line1 && x.zip === l.address.zip && (x.line2 || '') === (l.address.line2 || '');
    const form = f('phaddr', `${hid({ s: 'set' })}${F('label', 'Name of this address, such as Home or Parents (optional)')}<div class="two">${F('first', 'First name')}${F('last', 'Last name')}</div>${F('line1', 'Street address')}${F('line2', 'Apartment (optional)')}${F('city', 'City')}<div class="two">${F('state', 'State (2 letters)', ' autocapitalize="characters"')}${F('zip', 'ZIP code', ' inputmode="numeric"')}</div>${F('phone', 'Phone', ' type="tel"')}<button>Save the address</button>`);
    return { tab, title: 'Delivery', body: `<h3>Where to deliver</h3>${all.length ? `<ul class="phlist">${all.map((x, i) => `<li><div class="prow">${UI.dot(cur(x) ? '#1f6b4f' : '#5b5e66', cur(x) ? 'check_circle' : 'location_on')}<span class="g"><b>${esc(x.label || 'Address')}${cur(x) ? ' (orders go here)' : ''}</b><span class="muted">${esc(`${x.first} ${x.last}, ${x.line1}${x.line2 ? ' ' + x.line2 : ''}, ${x.city}, ${x.state} ${x.zip}`)}</span></span>${cur(x) ? '' : f('phaddr', `${hid({ s: 'set', do: 'use', i })}<button class="small">Use</button>`, 'inline')}${f('phaddr', `${hid({ s: 'set', do: 'del', i })}<button class="ghost small" data-sure="Remove this address?" aria-label="Remove ${esc(x.label || 'this address')}">${icon('delete')}</button>`, 'inline')}</div></li>`).join('')}</ul>` : ''}${first || (u.bad && a === 'phaddr') ? `<div class="pcard">${form}</div>` : `<details><summary><b>Add another address</b></summary><div class="pcard">${form}</div></details>`}<h3>Stores to search</h3><div class="pcard">${f('phstores', `${hid({ s: 'set' })}<div class="pchk">${Object.keys(STORES).map((r) => `<label class="chk"><input type="checkbox" name="s_${r}"${l.stores.includes(r) ? ' checked' : ''}> ${esc(storeName(r))}</label>`).join('')}</div><button>Save the stores</button>`)}</div>${sh.limits ? `<h3>Your safety limits</h3><div class="pcard"><p class="prow"><span class="g">One order, at most</span><b class="end">${dollars(sh.limits.perOrder)}</b></p><p class="prow"><span class="g">In a month, at most</span><b class="end">${dollars(sh.limits.perMonth)}</b></p></div>` : ''}${food}` };
  }

  const dept = DEPTS.find((x) => x.k === p.d);
  if (s === 'aisle' && dept) {
    const i = Number(p.n), ai = dept.a[i];
    if (Number.isInteger(i) && ai) {
      const [brands, items] = cat()[dept.k][i] || [[], []], what = ai[1], bare = ai[1].replace(/^kosher /, '');
      const nx = dept.a[i + 1];
      return { tab, back: `&v=shop&s=dept&d=${dept.k}`, title: ai[0], body: `<div class="phero" style="--ac:${dept.c}"><p>${esc(dept.n)}</p><b style="font-size:26px;line-height:32px">${esc(ai[0])}</b><p>${find(what, `${icon('search')} See products and prices`)}</p></div>${brands.length ? `<h3>Brands</h3><div class="pbrand">${brands.map((b) => find(`${b} ${bare}`.slice(0, 60), esc(b), 'ghost small')).join('')}</div>` : ''}${items.length ? `<h3>In this aisle</h3><ul class="phlist">${items.map((n) => `<li><div class="prow"><span class="g">${esc(cap(n))}</span>${find((dept.food && !/kosher/.test(n) ? 'kosher ' : '') + n, 'Prices', 'ghost small')}${f('phcart', `${hid({ s: 'aisle', d: dept.k, n: i, name: n, qty: 1 })}<button class="small" aria-label="Add ${esc(n)} to the cart">Add</button>`, 'inline')}</div></li>`).join('')}</ul>` : ''}${nx ? `<p>${to(`&v=shop&s=aisle&d=${dept.k}&n=${i + 1}`, `Next: ${esc(nx[0])}`, 'btn out')}</p>` : ''}${dept.food ? food : ''}` };
    }
  }
  if ((s === 'dept' || s === 'aisle') && dept) return { tab, back: '&v=shop', title: dept.n, body: `<div class="psrch"><input type="search" data-find="phaisle" autocomplete="off" placeholder="Find an aisle" aria-label="Find an aisle"></div><ul class="phlist" id="phaisle">${dept.a.map((x, i) => { const b = (cat()[dept.k][i] || [[]])[0].slice(0, 3).join(', '); return `<li data-name="${esc(`${x[0]} ${b}`.toLowerCase())}">${to(`&v=shop&s=aisle&d=${dept.k}&n=${i}`, `${UI.dot(dept.c, dept.i)}<span class="g"><b>${esc(x[0])}</b><span class="muted">${esc(b)}</span></span>`, 'prow')}</li>`; }).join('')}</ul><p id="phaisle-none" role="status" hidden>No aisle with that name.</p>` };
  if (s === 'code') return { tab, back: '&v=shop', title: 'Barcode', body: codeForm() };
  if (s === 'many') return { tab, back: '&v=shop', title: 'Add many at once', body: `<p>One thing on each line. You can start a line with how many, such as "3 paper towels".</p>${f('phshop', `${hid({ s: 'cart', do: 'many' })}<label class="f">Your list <textarea name="text" rows="10" maxlength="2000" required placeholder="2 grape juice&#10;foil pans&#10;napkins"></textarea></label><button class="big">${icon('shopping_cart')} Put it all in the cart</button>`)}` };
  if (s === 'bask') {
    const i = Number(p.b), b = p.b !== undefined && Number.isInteger(i) ? BASKETS[i] : null;
    if (b) return { tab, back: '&v=shop&s=bask', title: b[0], body: `<p>Take off what you do not need.</p>${f('phshop', `${hid({ s: 'cart', do: 'basket', b: i })}<div class="pcard">${b[2].map((n, k) => `<label class="chk"><input type="checkbox" name="x${k}" checked> ${esc(cap(n))}</label>`).join('')}</div><button class="big">${icon('shopping_cart')} Put them in the cart</button>`)}` };
    return { tab, back: '&v=shop', title: 'Ready baskets', body: `<p>Everything for one purpose, in one press.</p><div class="pgrid">${BASKETS.map((x, k) => to(`&v=shop&s=bask&b=${k}`, `${icon(x[1])}<b>${esc(x[0])}</b><span class="muted">${x[2].length} things</span>`, 'ptile')).join('')}</div>` };
  }

  // The front of the store.
  const orders = ((await u.store.get('orders')) || []).slice(-10).reverse();
  const again = [...new Set(orders.flatMap((o) => o.items || []).map((x) => String(x).replace(/^\d+ (x )?/, '').slice(0, 60)))].filter(Boolean).slice(0, 8);
  const season = seasonOf(u);
  return { tab, body: `${search()}${d.recent.length ? `<div class="pbrand">${d.recent.slice(0, 5).map((q) => find(q, `${icon('history')} ${esc(q)}`, 'ghost small')).join('')}</div>` : ''}
<div class="phero"><p>One search, one cart</p><b style="font-size:26px;line-height:32px">${l.stores.length} stores compared for you</b><p>${l.items.length ? to('&v=shop&s=cart', `${l.items.length} in your cart. See it`) : 'Find it, compare it, and check out here.'}</p></div>
<div class="pact">${to('&v=shop&s=bask', icon('shopping_basket') + 'Ready baskets')}${to('&v=shop&s=many', icon('checklist') + 'Add many')}${to('&v=shop&s=code', icon('qr_code_scanner') + 'Barcode')}</div>
${season ? `<div class="pcard pseason"><p><b>${esc(season[0])}</b></p><p class="muted">${esc(season[1])}</p><div class="pbrand">${season[2].map((q) => find(q, esc(cap(q)), 'small')).join('')}</div></div>` : ''}
<h3>Departments</h3><div class="pgrid pdept">${to('&v=wear', `<span class="pic" style="background:#7a3558" aria-hidden="true">${icon('checkroom')}</span><b>Clothing</b><span class="muted">Dress Them Well</span>`, 'ptile')}${DEPTS.map((x) => to(`&v=shop&s=dept&d=${x.k}`, `<span class="pic" style="background:${x.c}" aria-hidden="true">${icon(x.i)}</span><b>${esc(x.n)}</b><span class="muted">${x.a.length} aisles</span>`, 'ptile')).join('')}</div>
${again.length ? `<h3>Buy again</h3><ul class="phlist">${again.map((n) => `<li><div class="prow"><span class="g">${esc(n)}</span>${f('phcart', `${hid({ name: n, qty: 1 })}<button class="small" aria-label="Add ${esc(n)} to the cart">Add</button>`, 'inline')}</div></li>`).join('')}</ul>` : ''}
<h3>Stores in your neighborhood</h3><div class="pcard"><p>Thousands of Jewish stores and businesses, by kind and by town.</p><p>${to('&v=dir', `${icon('storefront')} Open the directory`, 'btn out')}</p></div>${d.recent.length ? f('phshop', `${hid({ do: 'forget' })}<button class="ghost small">Clear my last searches</button>`, 'inline') : ''}<p class="muted">This cart is only for this app.</p>` };
}

// What the coming weeks need, from the Hebrew date.
function seasonOf(u) {
  const h = new HDate(new Date(u.noon(u.today))), m = h.getMonthName(), d = h.getDate();
  if (m === 'Nisan' && d < 15) return ['Getting ready for Pesach', 'Cleaning, covering and matzah', ['matzah', 'contact paper shelf liner', 'heavy duty aluminum foil', 'oven cleaner']];
  if (/^Adar/.test(m) && d > 14 && !(m === 'Adar I')) return ['Pesach is coming', 'Start early, before the stores run out', ['oven cleaner', 'contact paper shelf liner', 'foil pans', 'garbage bags']];
  if ((m === 'Adar II' || (m === 'Adar' && !h.isLeapYear())) && d <= 14) return ['Purim is coming', 'For mishloach manos', ['gift baskets', 'cellophane bags', 'kosher candy', 'ribbon']];
  if (m === 'Kislev') return d < 25 ? ['Chanukah is coming', 'Menorahs, wicks and gifts', ['menorah', 'chanukah candles', 'board games for kids', 'doughnut pan']] : ['A lichtigen Chanukah', 'For the rest of Yom Tov', ['chanukah candles', 'board games for kids', 'kosher applesauce']];
  if (m === 'Tishrei' && d < 15) return ['Sukkos is coming', 'For the sukkah', ['sukkah decorations', 'string lights', 'folding table', 'plastic tablecloth roll']];
  if ((m === 'Av' && d > 10) || m === 'Elul') return ['Back to school', 'Knapsacks, notebooks and shoes', ['backpack', 'composition notebooks', 'lunch box', 'loose leaf paper']];
  const w = new Date(u.noon(u.today)).getUTCDay();
  if (w >= 3 && w <= 5) return ['Getting ready for Shabbos', 'What runs out first', ['kedem grape juice', 'shabbos candles', 'foil pans', 'paper napkins']];
  return null;
}
module.exports = { ACTS, VIEWS: { shop }, dollars, NOT_ORDERED };
