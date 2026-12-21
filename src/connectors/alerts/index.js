'use strict';
// Tier 1C alert connectors: Zelle, bank and card, bills and autopay,
// orders and shipping, travel. They read the email Dialdesk is already
// connected to (read-only), keep one short redacted sentence per alert in
// the store ("alerts", 30 days), and never keep an email body.

const { parseAlert, KINDS, KIND_SAY, QUERY, ownerDomain } = require('./parse');

const MAX_READ = 20;          // emails read per check
const KEEP = 60;              // sentences kept
const KEEP_MS = 30 * 24 * 3600 * 1000;
const FRESH_MS = 2 * 3600 * 1000;
const KEY = 'alerts';

// Settings from the website's Accounts page ("accounts" in the store).
async function accountSettings(store) {
  const a = (store && await store.get('accounts').catch(() => null)) || {};
  // senders: bank or company domains the owner added, [{ d, n }].
  const senders = (Array.isArray(a.senders) ? a.senders : []).filter((x) => x && ownerDomain(x.d)).slice(0, 10);
  return { on: Array.isArray(a.on) ? a.on.filter((x) => KINDS.includes(x)) : [], off: !!a.off, setupAt: Number(a.setupAt) || 0, senders };
}

// Reads recent alert emails and saves the sentences. Stops at the deadline.
async function refreshAlerts({ gmail, store, now = () => Date.now(), deadline = Infinity, log = () => {} }) {
  if (!gmail || !store) return { ok: false, why: 'not-connected' };
  const { ids } = await gmail.list(QUERY);
  const extra = {};
  for (const x of (await accountSettings(store)).senders) extra[ownerDomain(x.d)] = String(x.n || x.d).slice(0, 30);
  const old = (await store.get(KEY).catch(() => null)) || {};
  const seen = new Set(Array.isArray(old.seen) ? old.seen : []);
  const items = (Array.isArray(old.items) ? old.items : []).filter((x) => now() - x.d < KEEP_MS);
  let read = 0;
  const todo = ids.filter((id) => !seen.has(id)).slice(0, MAX_READ);
  // A few at a time, so a slow mail script cannot run past the deadline.
  for (let i = 0; i < todo.length && Date.now() < deadline - 1500; i += 4) {
    const batch = todo.slice(i, i + 4);
    const got = await Promise.all(batch.map((id) => gmail.get(id).catch(() => null)));
    got.forEach((m, j) => {
      seen.add(batch[j]);
      read++;
      const a = m && parseAlert(m, { extra });
      if (a) items.push(a);
    });
  }
  items.sort((a, b) => b.d - a.d);
  // Only message ids are kept to skip emails already read; no text.
  await store.set(KEY, { t: now(), items: items.slice(0, KEEP), seen: [...seen].slice(-200) }, 31 * 24 * 3600);
  log('alerts-check', { read, found: items.length });
  return { ok: true, read, found: items.length };
}

async function savedAlerts(store) {
  const a = (store && await store.get(KEY).catch(() => null)) || {};
  return { t: Number(a.t) || 0, items: Array.isArray(a.items) ? a.items : [] };
}

// One connector per kind, for the registry (src/connectors/index.js).
function alertConnectors() {
  return KINDS.map((k) => ({
    id: `alerts.${k}`,
    tier: '1C',
    title: KIND_SAY[k],
    scopes: ['read'],
    // Money in and out, and balances: the confirmation PIN first.
    sensitive: k === 'zelle' || k === 'bank',
    needsSetup: true,
    kind: k,
    async list(ctx) {
      const { items } = await savedAlerts(ctx.store);
      return items.filter((x) => x.k === k).slice(0, 20).map((x, i) => ({ id: String(i), say: x.s }));
    },
  }));
}

module.exports = { refreshAlerts, savedAlerts, accountSettings, alertConnectors, FRESH_MS, KINDS, KIND_SAY };
