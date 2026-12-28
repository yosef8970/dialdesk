'use strict';
// Price comparison: picks the cheapest way to buy the whole list across the
// approved stores, counting estimated shipping, sales tax and the $1
// ordering fee per store order. Pure functions, no network.

const STORES = {
  walmart: { name: 'Walmart', freeOver: 3500, ship: 699 },
  amazon: { name: 'Amazon', freeOver: 3500, ship: 699 },
  target: { name: 'Target', freeOver: 3500, ship: 599 },
  bestbuy: { name: 'Best Buy', freeOver: 3500, ship: 599 },
  homedepot: { name: 'Home Depot', freeOver: 4500, ship: 899 },
  lowes: { name: "Lowe's", freeOver: 4500, ship: 899 },
  costco: { name: 'Costco', freeOver: 7500, ship: 0 },
  wayfair: { name: 'Wayfair', freeOver: 3500, ship: 499 },
  kohls: { name: "Kohl's", freeOver: 4900, ship: 899 },
  macys: { name: "Macy's", freeOver: 4900, ship: 1095 },
  staples: { name: 'Staples', freeOver: 2500, ship: 595 },
  chewy: { name: 'Chewy', freeOver: 4900, ship: 495 },
  newegg: { name: 'Newegg', freeOver: 3500, ship: 599 },
  bhphotovideo: { name: 'B&H Photo', freeOver: 4900, ship: 599 },
};
// Any other online store added on the website by its address, like
// "bombas.com" (Zinc reaches Shopify stores by their domain).
const DOMAIN = /^(?=.{4,60}$)([a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?\.)+[a-z]{2,10}$/;
const isStore = (r) => !!(STORES[r] || DOMAIN.test(String(r || '')));
function cleanDomain(v) {
  const d = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  return DOMAIN.test(d) && !STORES[d.split('.')[0]] ? d : '';
}
// Does a search result's store match one of the chosen stores? Returns the chosen id.
function matchStore(retailer, stores) {
  const x = String(retailer || '').toLowerCase().replace(/^www\./, '');
  if (stores.includes(x)) return x;
  return stores.find((d) => d.includes('.') && (x === d || x === d.split('.')[0] || x.endsWith('.' + d))) || null;
}
const DEFAULT_STORES = ['walmart', 'amazon', 'target'];
const FEE = 100; // Zinc's fee per order, in cents

// Walmart-style strictness: nothing sexual is ever searched, offered or bought.
const BLOCKED = /\b(sex|sexy|sexual|erotic|porn|porno|xxx|nude|nudity|fetish|bdsm|vibrator|dildo|lingerie|condoms?|lubricant|lube|aphrodisiac|adult toys?|escort|strip ?club|kink\w*|orgasm\w*|viagra|cialis)\b/i;
const blocked = (text) => BLOCKED.test(String(text || '')) || require('../decency').badText(text);

const storeName = (r) => {
  if (STORES[r]) return STORES[r].name;
  const base = String(r || '').split('.')[0];
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : String(r);
};

function shippingFor(r, subtotal) {
  const s = STORES[r] || { freeOver: 3500, ship: 699 };
  return subtotal >= s.freeOver ? 0 : s.ship;
}

function groupCost(r, subtotal, taxRate) {
  const ship = shippingFor(r, subtotal);
  const tax = Math.round(subtotal * (taxRate / 100));
  return { ship, tax, fee: FEE, total: subtotal + ship + tax + FEE };
}

// items: [{id, name, qty, skip, store}]
// offers: { [itemId]: [{ r, p, t, u }] }  (p = unit price in cents)
// opts: { stores: [...approved], avoid: [...], taxRate }
function makePlan(items, offers, opts = {}) {
  const approved = (opts.stores && opts.stores.length ? opts.stores : DEFAULT_STORES).filter((r) => !(opts.avoid || []).includes(r));
  const taxRate = Number.isFinite(opts.taxRate) ? opts.taxRate : 8.875;
  const active = items.filter((i) => !i.skip && !blocked(i.name));
  const missing = [];
  const choices = {}; // itemId -> { r: offer }
  for (const it of active) {
    const allowed = it.store ? [it.store].filter((r) => approved.includes(r) || it.store === r) : approved;
    const best = {};
    for (const o of offers[it.id] || []) {
      if (!allowed.includes(o.r) || !(o.p > 0) || blocked(o.t)) continue;
      if (!best[o.r] || o.p < best[o.r].p) best[o.r] = o;
    }
    if (Object.keys(best).length) choices[it.id] = best;
    else missing.push(it);
  }
  const buyable = active.filter((i) => choices[i.id]);
  if (!buyable.length) return { total: 0, groups: [], missing, count: 0 };

  const cost = (assign) => {
    const sub = {};
    for (const it of buyable) {
      const r = assign[it.id];
      sub[r] = (sub[r] || 0) + choices[it.id][r].p * (it.qty || 1);
    }
    return Object.entries(sub).reduce((a, [r, s]) => a + groupCost(r, s, taxRate).total, 0);
  };

  // Start from the cheapest store per item, then move items between stores
  // while that lowers the total (fewer orders = less shipping and fees).
  let assign = {};
  for (const it of buyable) assign[it.id] = Object.values(choices[it.id]).sort((a, b) => a.p - b.p)[0].r;
  let best = cost(assign);
  for (let round = 0; round < 6; round++) {
    let improved = false;
    for (const it of buyable) {
      for (const r of Object.keys(choices[it.id])) {
        if (r === assign[it.id]) continue;
        const trial = { ...assign, [it.id]: r };
        const c = cost(trial);
        if (c < best) { best = c; assign = trial; improved = true; }
      }
    }
    if (!improved) break;
  }
  // Also try buying everything at one store.
  for (const r of approved) {
    if (buyable.every((it) => choices[it.id][r])) {
      const trial = Object.fromEntries(buyable.map((it) => [it.id, r]));
      const c = cost(trial);
      if (c < best) { best = c; assign = trial; }
    }
  }

  const groups = {};
  for (const it of buyable) {
    const r = assign[it.id];
    const o = choices[it.id][r];
    const g = groups[r] || (groups[r] = { r, name: storeName(r), items: [], subtotal: 0 });
    g.items.push({ id: it.id, name: it.name, qty: it.qty || 1, price: o.p * (it.qty || 1), unit: o.p, title: o.t, url: o.u });
    g.subtotal += o.p * (it.qty || 1);
  }
  const list = Object.values(groups).map((g) => ({ ...g, ...groupCost(g.r, g.subtotal, taxRate) })).sort((a, b) => b.total - a.total);
  return { total: list.reduce((a, g) => a + g.total, 0), groups: list, missing, count: buyable.length, choices };
}

// Other stores' prices for one item, cheapest first (for "switch store").
function alternatives(itemId, offers, opts = {}) {
  const approved = opts.stores && opts.stores.length ? opts.stores : DEFAULT_STORES;
  const best = {};
  for (const o of offers[itemId] || []) {
    if (!approved.includes(o.r) || !(o.p > 0) || blocked(o.t)) continue;
    if (!best[o.r] || o.p / (o.q || 1) < best[o.r].p / (best[o.r].q || 1)) best[o.r] = o;
  }
  // Best price per box or piece first (src/shop/units.js).
  return Object.values(best).sort((a, b) => a.p / (a.q || 1) - b.p / (b.q || 1));
}

function money(cents) {
  const c = Math.max(0, Math.round(cents));
  const d = Math.floor(c / 100);
  const r = c % 100;
  if (!d) return `${r} cents`;
  return `${d} dollar${d === 1 ? '' : 's'}${r ? ` and ${r} cents` : ''}`;
}

module.exports = { makePlan, alternatives, money, blocked, storeName, shippingFor, isStore, cleanDomain, matchStore, STORES, DEFAULT_STORES, FEE };
