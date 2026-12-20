'use strict';
// Audit trail of security events: PIN results, lockouts, step-up checks,
// secret reads, connector use. Event names and short labels only, never a
// value: no PIN, code, password, token, phone number or message text.
// Kept in the store under "audit" (newest first, at most 200, 90 days).

const MAX = 200;
const KEEP_MS = 90 * 24 * 3600 * 1000;
const SAFE = /^[a-z0-9.:_-]{1,40}$/i;

function createAudit({ store, now = () => Date.now() } = {}) {
  let chain = Promise.resolve();
  function record(event, meta = {}) {
    if (!store || !SAFE.test(event)) return Promise.resolve();
    const m = {};
    for (const [k, v] of Object.entries(meta || {})) {
      if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && SAFE.test(v))) m[k] = v;
    }
    chain = chain.then(async () => {
      const t = now();
      const cur = (await store.get('audit').catch(() => null)) || {};
      const items = (Array.isArray(cur.items) ? cur.items : []).filter((e) => t - e.t < KEEP_MS);
      items.unshift({ t, e: event, ...m });
      await store.set('audit', { items: items.slice(0, MAX) });
    }).catch(() => {});
    return chain;
  }
  async function list() {
    const cur = (store && await store.get('audit').catch(() => null)) || {};
    return Array.isArray(cur.items) ? cur.items : [];
  }
  return { record, list };
}

module.exports = { createAudit };
