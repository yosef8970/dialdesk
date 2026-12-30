'use strict';
// Shopping service shared by the phone menus, the AI assistant and the
// shopping-list website. Holds the rules that make ordering safe:
//   - an order is only placed after the caller has heard the exact total
//     and pressed 1 (phone) or clicked Place order (website);
//   - at most $150 per order and $300 per calendar month (changeable only
//     in the Twilio settings, not by phone, website or assistant);
//   - nothing sexual is ever searched, offered or bought.

const crypto = require('crypto');
const { makePlan, alternatives, blocked, DEFAULT_STORES, STORES, isStore, matchStore } = require('./plan');
const { normalizeUpc } = require('./upc');
const { kosherRows, isFood, KV } = require('./kosher');
const { hasCard } = require('../cardcheck');
const { compareOffers, productChoices } = require('./units');

const FRESH_MS = 12 * 60 * 60 * 1000;
const MAX_ITEMS = 30;
// How long an order without an answer blocks the same items.
const UNSURE_MS = 7 * 24 * 60 * 60 * 1000;
const refusedByZinc = (e) => !!e && e.kind === 'zinc' && e.status >= 400 && e.status < 500 && ![408, 409, 425].includes(e.status);
const PRACTICE_ADDRESS = { first_name: 'Practice', last_name: 'Order', address_line1: '101 Market St', city: 'San Francisco', state: 'CA', postal_code: '94105', phone_number: '4155552671', country: 'US' };

function createShop({ store, zinc, matcher = null, upcLookup = null, now = () => Date.now(), log = () => {}, limits = {} }) {
  const perOrder = limits.perOrder ?? 15000;
  const perMonth = limits.perMonth ?? 30000;

  const month = () => new Date(now()).toISOString().slice(0, 7);
  const newId = () => crypto.randomBytes(4).toString('hex');

  // A slow or failed read (storage timed out) is an empty list with a
  // flag, never a crash; and a list read that way is never saved back,
  // so the real list can't be wiped by a hiccup.
  async function getList() {
    let l; let failed = false;
    try { l = (await store.get('list')) || {}; } catch { l = {}; failed = true; log('shop-list-read-failed'); }
    if (!l || typeof l !== 'object') l = {};
    // "Order it now" items (once) are not on the list: they wait for that
    // one order, for an hour at most (owner, Dec 24: a price check never
    // puts anything on the list).
    const all = Array.isArray(l.items) ? l.items : [];
    return {
      ...(failed ? { readFailed: true } : {}),
      items: all.filter((i) => !i.once),
      once: all.filter((i) => i.once && now() - Number(i.once) < 3600 * 1000),
      stores: Array.isArray(l.stores) && l.stores.length ? l.stores.filter(isStore) : DEFAULT_STORES.slice(),
      avoid: Array.isArray(l.avoid) ? l.avoid : [],
      extraStores: Array.isArray(l.extraStores) ? l.extraStores.filter(isStore).slice(0, 3) : [],
      kosherBrands: Array.isArray(l.kosherBrands) ? l.kosherBrands.filter((b) => typeof b === 'string').slice(0, 30) : [],
      address: l.address || (Array.isArray(l.addresses) && l.addresses[0]) || null,
      // Saved delivery addresses (tester S10); the first is home.
      addresses: Array.isArray(l.addresses) ? l.addresses.slice(0, 9) : l.address ? [{ ...l.address, label: 'home' }] : [],
      taxRate: Number.isFinite(l.taxRate) ? l.taxRate : 8.875,
    };
  }
  const saveList = async (l) => {
    if (l && l.readFailed) throw new Error('list-unreadable');
    const { readFailed, once, ...keep } = l || {};
    return store.set('list', { ...keep, items: [...(keep.items || []), ...(once || [])], updated: now() });
  };

  function cleanName(name) {
    return String(name || '').replace(/[^\p{L}\p{N} .,'&%/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  // ---- list editing (returns a short result for speech) ----
  const cleanExtra = (v, n) => cleanName(v).slice(0, n);

  async function addItem(name, qty = 1, extra = {}) {
    if ([name, extra.brand, extra.details].some(hasCard)) return { ok: false, why: 'card' };
    const n = cleanName(name);
    if (!n) return { ok: false, why: 'empty' };
    const brand = cleanExtra(extra.brand, 30);
    const details = cleanExtra(extra.details, 60);
    if (blocked(n) || blocked(brand) || blocked(details)) return { ok: false, why: 'blocked' };
    const upc = /^\d{8,13}$/.test(String(extra.upc || '')) ? String(extra.upc) : '';
    const l = await getList();
    const same = (extra.once ? [...l.items, ...l.once] : l.items).find((i) => (upc && i.upc === upc) || (!upc && !i.upc && i.name.toLowerCase() === n.toLowerCase() && (i.brand || '') === brand && (i.details || '') === details));
    const q = Math.max(1, Math.min(99, Math.round(Number(qty) || 1)));
    if (same) { same.qty = q; same.skip = false; await saveList(l); return { ok: true, item: same, updated: true }; }
    if (l.items.length >= MAX_ITEMS) return { ok: false, why: 'full' };
    const item = { id: newId(), name: n, qty: q, skip: false, store: null, brand, details, upc };
    if (extra.once) { item.once = now(); l.once.push(item); } else l.items.push(item);
    await saveList(l);
    // The prices just heard for it ("say an item") are kept, so ordering
    // it right away needs no second search.
    const look = await store.get('price:look').catch(() => null);
    if (look && look.name === sig(item)) await store.set('price:' + item.id, look, 3 * 24 * 3600).catch(() => {});
    return { ok: true, item };
  }

  // Add by barcode number. Looks up the product name and brand.
  async function addBarcode(digits, qty = 1) {
    const u = normalizeUpc(digits);
    if (!u.ok) return { ok: false, why: 'barcode-' + u.why };
    const found = upcLookup ? await upcLookup(u.code).catch(() => null) : null;
    if (found && blocked(found.title)) return { ok: false, why: 'blocked' };
    const title = found ? cleanName(found.title) : '';
    const brand = found ? cleanExtra(found.brand, 30) : '';
    const name = title ? title.replace(new RegExp('^' + brand.replace(/[^\w ]/g, '') + '\\s+', 'i'), '') || title : 'barcode ' + u.code;
    const r = await addItem(name, qty, { brand: title ? brand : '', upc: u.code });
    return { ...r, found: !!found, fixed: u.fixed, code: u.code };
  }

  async function changeItem(id, change) {
    const l = await getList();
    const i = l.items.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const it = l.items[i];
    if ([change.name, change.brand, change.details].some((v) => typeof v === 'string' && hasCard(v))) return it;
    if (change.remove) l.items.splice(i, 1);
    if (change.qty !== undefined) it.qty = Math.max(1, Math.min(99, Math.round(Number(change.qty) || 1)));
    if (change.skip !== undefined) it.skip = !!change.skip;
    if (change.store !== undefined) it.store = change.store && isStore(change.store) ? change.store : null;
    if (change.brand !== undefined) { const b = cleanExtra(change.brand, 30); if (!blocked(b)) { it.brand = b; await store.del('price:' + it.id); } }
    if (change.details !== undefined) { const d = cleanExtra(change.details, 60); if (!blocked(d)) { it.details = d; await store.del('price:' + it.id); } }
    if (change.name !== undefined) { const n = cleanName(change.name); if (n && !blocked(n)) { it.name = n; await store.del('price:' + it.id); } }
    await saveList(l);
    return it;
  }

  async function restoreItem(item, index = 0) {
    const l = await getList();
    if (l.items.some((x) => x.id === item.id)) return;
    l.items.splice(Math.min(index, l.items.length), 0, item);
    await saveList(l);
  }

  async function setAvoid(r, on) {
    const l = await getList();
    l.avoid = on ? [...new Set([...l.avoid, r])] : r ? l.avoid.filter((x) => x !== r) : [];
    await saveList(l);
    return l.avoid;
  }

  // ---- prices ----
  async function loadOffers(items, { refresh = true, force = false } = {}) {
    const cached = await store.all('price:');
    const offers = {};
    const ks = KV + (await getList()).kosherBrands.join(',');
    const need = [];
    for (const it of items) {
      const c = cached['price:' + it.id];
      if (c && c.name === sig(it) && (c.ks || '') === ks && now() - c.at < FRESH_MS && !force) offers[it.id] = c.offers;
      else if (!it.skip) need.push(it);
    }
    if (refresh && need.length && zinc) {
      const l = await getList();
      const found = await Promise.all(need.map((it) => searchItem(it, l.stores, l.kosherBrands).catch((e) => { log('price-error', { status: e.status || 0 }); return null; })));
      const picked = matcher ? await matcher(need, found).catch(() => null) : null;
      await Promise.all(need.map(async (it, k) => {
        if (!found[k]) return;
        // The matching results (AI or keywords), then like for like: the
        // best value product, each store's price for that same product,
        // compared per box or piece (src/shop/units.js).
        const rows = (picked && picked[k]) || heuristic(it, found[k]);
        const list = compareOffers(rows);
        offers[it.id] = list;
        const all = rows.slice(0, 15).map(({ r, p, t, u, b, s: st, n }) => ({ r, p, t, u, b, ...(st ? { s: Math.round(st * 10) / 10 } : {}), ...(n ? { n } : {}) }));
        await store.set('price:' + it.id, { name: sig(it), ks, at: now(), offers: list, all, brands: topBrands(found[k]) }, 3 * 24 * 3600);
      }));
      log('price-search', { items: need.length });
    }
    return offers;
  }

  // Store results for one item. Food is kosher only (see kosher.js).
  async function searchItem(it, stores, own = []) {
    let rows = await zinc.search(query(it), stores, 20);
    if (!rows.length && it.upc) rows = await zinc.search(it.upc, stores, 20);
    const all = rows
      .filter((r) => r && r.url && r.price > 0 && matchStore(r.retailer, stores) && r.available !== false && !blocked(r.title))
      .map((r) => ({ r: matchStore(r.retailer, stores), p: r.price, t: String(r.title || '').slice(0, 90), u: String(r.url).slice(0, 400), s: r.stars || 0, n: r.num_reviews || 0, b: String(r.brand || '').slice(0, 30) }));
    const k = kosherRows(it, all, own).rows;
    // Checked kosher brands come first: with no brand asked for, use them
    // alone when there are any.
    return !it.brand && k.some((r) => r.kb && r.kb < 4) ? k.filter((r) => !r.kb || r.kb < 4) : k;
  }

  // only: one item's id, to order just that item ("order it now").
  async function plan({ refresh = true, force = false, only = '' } = {}) {
    const l = await getList();
    const items = only ? [...l.items, ...l.once].filter((i) => i.id === only).map((i) => ({ ...i, skip: false })) : l.items;
    const offers = await loadOffers(items, { refresh, force });
    const p = makePlan(items, offers, { stores: l.stores, avoid: l.avoid, taxRate: l.taxRate });
    return { ...p, list: l, offers };
  }

  // Brands seen in the search results for one item, the most popular
  // first (most listings and reviews), with the sizes each brand sells.
  async function itemChoices(itemId) {
    const l = await getList();
    const it = l.items.find((i) => i.id === itemId);
    if (!it) return { brands: [], sizes: [], byBrand: {} };
    const probe = { ...it, brand: '', details: '' };
    let c = await store.get('price:c:' + it.id);
    const ks = KV + l.kosherBrands.join(',');
    if (!c || c.name !== sig(probe) || (c.ks || '') !== ks) {
      if (!zinc) return { brands: [], sizes: [], byBrand: {} };
      const rows = await searchItem(probe, l.stores, l.kosherBrands).catch(() => []);
      c = { name: sig(probe), ks, kosher: isFood(probe, rows), ...brandChoices(rows, 15) };
      if (rows.length) await store.set('price:c:' + it.id, c, 3 * 24 * 3600);
    }
    return { brands: c.brands || [], sizes: c.sizes || [], byBrand: c.byBrand || {}, kosher: !!c.kosher || isFood(probe) };
  }
  async function itemBrands(itemId) { return (await itemChoices(itemId)).brands; }

  // Brands and sizes the stores sell for an item name, for the website's
  // drop-down menus. Popular brands first; byBrand has each brand's sizes.
  // Cached for 3 days per name.
  async function suggest(name) {
    if (hasCard(name)) return { name: '', brands: [], sizes: [], byBrand: {} };
    const n = cleanName(name);
    if (!n || blocked(n)) return { name: n, brands: [], sizes: [], byBrand: {} };
    const l = await getList();
    const key = 'sugg3:' + n.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    const hit = await store.get(key);
    if (hit && (hit.ks || '') === KV + l.kosherBrands.join(',')) return hit;
    if (!zinc) return { name: n, brands: [], sizes: [], byBrand: {} };
    const rows = (await zinc.search(n, l.stores, 40).catch(() => [])).filter((r) => r && !blocked(r.title));
    const k = kosherRows({ name: n }, rows.map((r) => ({ b: r.brand, t: r.title, n: r.num_reviews || 0 })), l.kosherBrands);
    const out = { name: n, kosher: k.food, ks: KV + l.kosherBrands.join(','), ...brandChoices(k.rows, 15) };
    if (rows.length) await store.set(key, out, 3 * 24 * 3600);
    return out;
  }

  async function itemAlternatives(itemId) {
    const l = await getList();
    const offers = await loadOffers(l.items.filter((i) => i.id === itemId));
    return alternatives(itemId, offers, { stores: l.stores });
  }

  // One item's prices, without putting it on the list ("say an item").
  async function priceOne(name, extra = {}) {
    const n = cleanName(name);
    if (!n || hasCard(n) || blocked(n)) return null;
    const brand = cleanExtra(extra.brand, 30);
    const details = cleanExtra(extra.details, 60);
    if ([brand, details].some((x) => x && (hasCard(x) || blocked(x)))) return null;
    const l = await getList();
    const item = { id: 'look', name: n, qty: 1, skip: false, store: null, brand, details, upc: '' };
    const offers = await loadOffers([item]);
    return { name: label(item), alts: alternatives('look', offers, { stores: l.stores }), products: await productsFor(item, l) };
  }

  // Choices for an item said with no brand (owner, Dec 24): up to 12
  // different products, each with the stores that sell it, sorted the way
  // the caller asked: '' best value, 'cheap' lowest price a piece, 'pop'
  // most reviews, 'rated' best stars, 'value' good quality (4+ stars,
  // enough reviews) at the lowest price.
  async function priceChoices(name, extra = {}, pref = '') {
    const one = await priceOne(name, extra);
    if (!one) return null;
    const c = await store.get('price:look');
    const l = await getList();
    const ok = l.stores && l.stores.length ? l.stores : DEFAULT_STORES;
    // Holders, cases and other add-ons are not the item itself, unless the
    // caller asked for one ("paper towels" is not a paper towel holder).
    const ACC = /\b(holders?|stands?|dispensers?|cases?|covers?|mounts?|racks?|organizers?|replacement parts?|chargers?)\b/i;
    const askedAcc = ACC.test(String(name));
    const rows = c && Array.isArray(c.all) ? c.all.filter((x) => ok.includes(x.r) && !blocked(x.t) && (askedAcc || !ACC.test(x.t))) : [];
    let list = productChoices(rows, 12).map((g) => ({
      t: g.t, offers: g.offers, b: (g.offers.find((o) => o.b) || {}).b || '',
      s: Math.max(0, ...g.offers.map((o) => o.s || 0)), n: Math.max(0, ...g.offers.map((o) => o.n || 0)),
      each: g.offers[0].p / (g.offers[0].q || 1),
    }));
    if (pref === 'cheap') list.sort((a, b) => a.each - b.each);
    else if (pref === 'pop') list.sort((a, b) => b.n - a.n || a.each - b.each);
    else if (pref === 'rated') { const rated = list.filter((x) => x.s && x.n >= 10); list = (rated.length ? rated : list).sort((a, b) => b.s - a.s || b.n - a.n); }
    else if (pref === 'value') { const good = list.filter((x) => x.s >= 4.2 && x.n >= 20); list = (good.length ? good : list).sort((a, b) => a.each - b.each); }
    return { name: one.name, choices: list, alts: one.alts };
  }

  // The best price for a barcode at the connected stores (tester list 8):
  // the product's name from the barcode when it can be found, then each
  // store searched by name, and by the number itself when that finds
  // nothing. Nothing is added to the list.
  async function priceBarcode(digits) {
    const u = normalizeUpc(digits);
    if (!u.ok) return { ok: false, why: 'barcode-' + u.why };
    const found = upcLookup ? await upcLookup(u.code).catch(() => null) : null;
    if (found && blocked(found.title)) return { ok: false, why: 'blocked' };
    const title = found ? cleanName(found.title) : '';
    const brand = found ? cleanExtra(found.brand, 30) : '';
    const name = title ? title.replace(new RegExp('^' + brand.replace(/[^\w ]/g, '') + '\\s+', 'i'), '') || title : 'barcode ' + u.code;
    const l = await getList();
    const item = { id: 'look', name, qty: 1, skip: false, store: null, brand: title ? brand : '', details: '', upc: u.code };
    const offers = await loadOffers([item]);
    return { ok: true, code: u.code, found: !!found, name: title ? label(item) : '', alts: alternatives('look', offers, { stores: l.stores }), products: await productsFor(item, l) };
  }

  // The different products found for an item (best value first), each
  // with the stores that sell that same product.
  async function productsFor(item, l) {
    const c = await store.get('price:' + item.id);
    if (!c || c.name !== sig(item) || !Array.isArray(c.all)) return [];
    const ok = l.stores && l.stores.length ? l.stores : DEFAULT_STORES;
    return productChoices(c.all.filter((x) => ok.includes(x.r) && !blocked(x.t)), 3);
  }
  async function itemProducts(itemId) {
    const l = await getList();
    const it = l.items.find((i) => i.id === itemId);
    if (!it) return [];
    await loadOffers([it]);
    return productsFor(it, l);
  }

  // ---- spending ----
  async function spent() {
    const s = (await store.get('spend')) || {};
    return s.month === month() ? s : { month: month(), orders: 0, ai: 0 };
  }

  async function addAiCost(cents) {
    const s = await spent();
    s.ai = Math.round(((s.ai || 0) + cents) * 1000) / 1000;
    await store.set('spend', s);
  }

  // Checks every rule; returns { ok } or { ok:false, why } with a reason
  // the phone can speak.
  // A delivery address said or chosen by phone, saved with the
  // confirmation PIN (tester S10).
  async function saveAddress(a, label) {
    const l = await getList();
    const keep = { first: a.first, last: a.last, line1: String(a.line1 || '').slice(0, 80), line2: String(a.line2 || '').slice(0, 30), city: a.city, state: a.state, zip: a.zip, phone: a.phone, label: String(label || 'Address').slice(0, 30) };
    l.addresses = [...(l.addresses || []), keep].slice(0, 9);
    if (!l.address) l.address = keep;
    await saveList(l);
    return keep;
  }

  // An "order it now" item that was not ordered: gone, never on the list.
  async function dropOnce(id) {
    const l = await getList();
    if (!l.once.some((i) => i.id === id)) return false;
    l.once = l.once.filter((i) => i.id !== id);
    await saveList(l);
    return true;
  }

  async function canOrder(p, to = null) {
    if (!zinc) return { ok: false, why: 'not-connected' };
    if (!p.count) return { ok: false, why: 'empty' };
    for (const g of p.groups) if (g.total > perOrder) return { ok: false, why: 'over-order', limit: perOrder };
    const s = await spent();
    if ((s.orders || 0) + p.total > perMonth) return { ok: false, why: 'over-month', left: Math.max(0, perMonth - (s.orders || 0)) };
    if (!zinc.practice && !validAddress(to || p.list.address)) return { ok: false, why: 'no-address' };
    return { ok: true };
  }

  // The Zinc balance and what an order needs from it (tester 1a): each store
  // is one Zinc order with max_price (the estimate plus 10%) and Zinc's fee.
  const ceilingOf = (g) => Math.min(perOrder, Math.ceil(((g.total - g.fee) * 1.1) / 100) * 100);
  async function wallet() {
    if (!zinc || !zinc.wallet) return null;
    try { return await zinc.wallet(); } catch (e) { log('wallet-error', { code: e.code || 'error' }); return null; }
  }
  async function fundsFor(p) {
    const w = await wallet();
    if (!w || w.spendable === null) return { known: false };
    const need = p.groups.reduce((a, g) => a + ceilingOf(g) + w.fee, 0);
    // Practice orders and invoiced accounts never draw the balance.
    const ok = zinc.practice || w.invoice || w.spendable >= need;
    return { known: true, balance: w.spendable, need, ok, practice: !!zinc.practice };
  }

  // Places one Zinc order per store. expectTotal must match the total the
  // caller just heard, or nothing is ordered.
  async function placeOrder(expectTotal, key, only = '', to = null) {
    const p = await plan({ refresh: false, only });
    if (p.total !== expectTotal) return { ok: false, why: 'changed', plan: p };
    const check = await canOrder(p, to);
    if (!check.ok) return { ...check, plan: p };
    // Never send an order the Zinc balance cannot pay: it would only fail.
    const funds = await fundsFor(p);
    if (funds.known && !funds.ok) return { ok: false, why: 'low-balance', funds, plan: p, placed: [], failed: [] };
    const ship = validAddress(to) ? to : p.list.address;
    const address = zinc.practice && !validAddress(ship) ? PRACTICE_ADDRESS : toZincAddress(ship);
    // An earlier order of the same items that Zinc never answered for may
    // have gone through: never send it again on its own.
    const before = (await store.get('orders')) || [];
    const wanted = new Set(p.groups.flatMap((g) => g.items.map((i) => i.id)));
    if (before.some((o) => o.unsure && now() - Number(o.at || 0) < UNSURE_MS && (o.ids || []).some((i) => wanted.has(i)))) return { ok: false, why: 'unsure', plan: p, placed: [], failed: [], unsure: [] };
    // Written down and counted toward the month before anything is sent, so
    // a slow answer, or a call that ends halfway, never loses an order.
    const record = async (fn) => store.set('orders', fn((await store.get('orders')) || []).slice(-10));
    const count = async (cents) => { const s = await spent(); s.orders = Math.max(0, (s.orders || 0) + cents); await store.set('spend', s); };
    const placed = [];
    const failed = [];
    const unsure = [];
    for (const g of p.groups) {
      // Ceiling: our estimate plus 10% for tax and shipping differences,
      // never above the per-order limit.
      const ceiling = ceilingOf(g);
      const ids = g.items.map((i) => i.id);
      const items = g.items.map((i) => i.name);
      const mark = newId();
      await record((h) => [...h, { id: '', mark, unsure: true, ids, r: g.r, name: g.name, total: g.total, items, at: now(), practice: zinc.practice }]);
      await count(g.total);
      try {
        const o = await zinc.createOrder({
          products: g.items.map((i) => ({ url: i.url, quantity: i.qty, condition_in: ['New'] })),
          max_price: ceiling,
          shipping_address: address,
          idempotency_key: 'dd' + crypto.createHash('sha256').update(`${key}|${g.r}|${ids.join(',')}`).digest('hex').slice(0, 32), // Zinc allows 36 characters
          fulfillment: g.r === 'walmart' || g.r === 'amazon' ? { first_party_only: true } : undefined,
        });
        if (!o || !o.id) throw Object.assign(new Error('no order id'), { code: 'no-answer' });
        placed.push({ id: o.id, r: g.r, name: g.name, total: g.total, items, ids });
        await record((h) => h.map((x) => (x.mark === mark ? { id: o.id, r: g.r, name: g.name, total: g.total, items, at: x.at, practice: zinc.practice } : x)));
      } catch (e) {
        log('order-error', { code: e.code || 'error', status: e.status || 0, fields: e.fields });
        // Only a clear no from Zinc (a 4xx answer) means nothing was bought.
        // No answer, a cut connection or a server error may have gone through.
        if (refusedByZinc(e)) {
          failed.push({ r: g.r, name: g.name, why: e.code || 'error' });
          await count(-g.total).catch(() => {});
          await record((h) => h.filter((x) => x.mark !== mark)).catch(() => {});
        } else if (!placed.some((o) => o.r === g.r)) unsure.push({ r: g.r, name: g.name, total: g.total });
      }
    }
    if (placed.length) {
      // Ordered items leave the list; skipped items come back next time.
      const done = new Set(placed.flatMap((o) => o.ids));
      const l = await getList();
      l.items = l.items.filter((i) => !done.has(i.id)).map((i) => ({ ...i, skip: false }));
      l.once = (l.once || []).filter((i) => !done.has(i.id));
      await saveList(l);
    }
    log('order', { placed: placed.length, failed: failed.length, unsure: unsure.length, practice: !!zinc.practice });
    return { ok: placed.length > 0, placed, failed, unsure, why: placed.length ? undefined : unsure.length ? 'unsure' : (failed[0] && failed[0].why) };
  }

  async function orders() {
    const hist = ((await store.get('orders')) || []).slice(-5).reverse();
    if (!zinc) return hist;
    return Promise.all(hist.map(async (o) => {
      if (o.unsure || !o.id) return o;
      try {
        const z = await zinc.getOrder(o.id);
        return { ...o, status: z.status, items_status: (z.items || []).map((i) => i.status) };
      } catch {
        return o;
      }
    }));
  }

  return { getList, saveList, addItem, addBarcode, priceBarcode, itemBrands, itemChoices, suggest, changeItem, restoreItem, setAvoid, plan, itemAlternatives, itemProducts, priceOne, priceChoices, spent, addAiCost, canOrder, placeOrder, saveAddress, dropOnce, orders, wallet, fundsFor, practice: !!(zinc && zinc.practice), connected: !!zinc, limits: { perOrder, perMonth } };
}

// What to search for: brand, item and details (size, flavor, count).
const query = (it) => [it.brand, it.name, it.details].filter(Boolean).join(' ');
const sig = (it) => [it.name, it.brand || '', it.details || '', it.upc || ''].join('|');
// How an item is read out: "Bounty paper towels, 12 rolls".
const label = (it) => `${it.brand && !it.name.toLowerCase().startsWith(it.brand.toLowerCase()) ? it.brand + ' ' : ''}${it.name}${it.details ? ', ' + it.details : ''}`;

// Sizes like "12 rolls", "64 fl oz", "2 lb" pulled out of product titles.
const SIZE = /(\d+(?:\.\d+)?)\s*-?\s*(fl\.?\s?oz|oz|ounces?|lbs?|pounds?|ct|count|pk|packs?|rolls?|sheets?|gallons?|gal|quarts?|qt|ml|liters?|litres?|l|kg|g|grams?|pcs|pieces|bars?|cans?|bottles?|pods?|bags?|tablets?|capsules?)\b/gi;
const UNIT = { 'fl oz': 'fl oz', 'fl. oz': 'fl oz', floz: 'fl oz', ounce: 'oz', ounces: 'oz', lbs: 'lb', pound: 'lb', pounds: 'lb', count: 'count', ct: 'count', pk: 'pack', packs: 'pack', gal: 'gallon', gallons: 'gallon', qt: 'quart', quarts: 'quart', liter: 'liter', liters: 'liter', litre: 'liter', litres: 'liter', l: 'liter', grams: 'g', gram: 'g', pcs: 'pieces', piece: 'pieces' };
function topSizes(titles, max = 15) {
  const count = {};
  for (const t of titles || []) {
    for (const m of String(t || '').matchAll(SIZE)) {
      let u = m[2].toLowerCase().replace(/\s+/g, ' ');
      u = UNIT[u] || UNIT[u.replace(/\./g, '')] || u;
      const n = Number(m[1]);
      if (!(n > 0) || n > 5000) continue;
      const k = `${n} ${u}`;
      count[k] = (count[k] || 0) + 1;
    }
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, max).map(([k]) => k);
}

// The brand of one search result: its brand field, or the first word of
// a title that starts with a capital ("Bounty Select-A-Size ...").
function brandOf(r) {
  let b = String(r.b || '').trim();
  if (!b) { const m = String(r.t || '').match(/^([A-Z][\w'&.-]+(?: [A-Z][\w'&.-]+)?)/); b = m ? m[1].split(' ')[0] : ''; }
  if (!b || b.length < 2 || /^(the|new|pack|set|\d+)$/i.test(b)) return '';
  return b;
}

// Brands, most popular first. Popular = sold in more listings, with more
// reviews. Rows: { b: brand, t: title, n: number of reviews }.
function topBrands(rows, max = 6) {
  const count = {};
  for (const r of rows || []) {
    const b = brandOf(r);
    if (!b) continue;
    const k = b.toLowerCase();
    count[k] = count[k] || { name: b, n: 0, g: r.kb || 0 };
    count[k].n += 1 + Math.log10(1 + (Number(r.n) || 0));
  }
  // Kosher food: Jewish kosher companies first, then other checked kosher
  // brands, then the owner's own, then brands whose listing says kosher;
  // most popular first within each.
  return Object.values(count).sort((a, b) => a.g - b.g || b.n - a.n).slice(0, max).map((x) => x.name);
}

// Popular brands, all sizes, and the sizes each brand sells.
function brandChoices(rows, max = 15) {
  const brands = topBrands(rows, max);
  const byBrand = {};
  for (const b of brands) {
    const k = b.toLowerCase();
    byBrand[k] = topSizes((rows || []).filter((r) => brandOf(r).toLowerCase() === k).map((r) => r.t), 10);
  }
  return { brands, sizes: topSizes((rows || []).map((r) => r.t), max), byBrand };
}

// Sizes one brand sells (all sizes when no brand or none known for it).
function sizesFor(choices, brand) {
  const own = brand && choices && choices.byBrand ? choices.byBrand[String(brand).toLowerCase()] : null;
  return own && own.length ? own : (choices && choices.sizes) || [];
}

// Without AI: per store, the cheapest result whose title contains most of
// the words of the item (and the brand, when one is chosen).
function heuristic(item, rows) {
  if (item.brand) { const b = item.brand.toLowerCase(); const withBrand = rows.filter((r) => r.t.toLowerCase().includes(b) || (r.b || '').toLowerCase() === b); if (withBrand.length) rows = withBrand; }
  if (item.upc && /^barcode /.test(item.name)) return rows.map(({ r, p, t, u, b, s: st, n }) => ({ r, p, t, u, b, s: st, n }));
  const words = String(item.name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^\d+$/.test(w));
  const score = (t) => { const tl = t.toLowerCase(); return words.length ? words.filter((w) => tl.includes(w.replace(/s$/, ''))).length / words.length : 1; };
  return rows.filter((r) => score(r.t) >= 0.5).map(({ r, p, t, u, b, s: st, n }) => ({ r, p, t, u, b, s: st, n }));
}

function validAddress(a) {
  return !!(a && a.first && a.last && a.line1 && a.city && a.state && /^\d{5}(-\d{4})?$/.test(a.zip || '') && /^\d{10}$/.test(String(a.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')));
}

function toZincAddress(a) {
  return {
    first_name: a.first, last_name: a.last, address_line1: a.line1, address_line2: a.line2 || null,
    city: a.city, state: a.state, postal_code: a.zip, phone_number: String(a.phone).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''), country: 'US',
  };
}

module.exports = { createShop, label, query, topBrands, topSizes, brandChoices, sizesFor, heuristic, validAddress, FRESH_MS };
