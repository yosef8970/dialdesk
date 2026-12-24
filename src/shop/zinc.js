'use strict';
// Zinc API (https://www.zinc.com/docs): cross-store search ($0.01 a call)
// and orders ($1 fee each, item cost drawn from a prepaid Zinc wallet).
// A zn_test_ key is practice mode: sample data, nothing is really bought.

const BASE = 'https://api.zinc.com';

function createZinc({ apiKey, fetchImpl = fetch, timeoutMs = 6000 }) {
  if (!apiKey) return null;
  const practice = String(apiKey).startsWith('zn_test_');

  async function call(method, path, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(BASE + path, {
        method,
        signal: ctrl.signal,
        headers: { authorization: `Bearer ${apiKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      let j = null;
      try { j = await res.json(); } catch { j = null; }
      if (!res.ok) {
        const code = (j && j.error && j.error.code) || (res.status === 402 ? 'insufficient_funds' : 'error');
        // Field names only (never values), so a rejected order can be fixed.
        const fields = j && Array.isArray(j.detail) ? j.detail.map((d) => (d.loc || []).join('.') + ':' + d.type).slice(0, 5) : undefined;
        throw Object.assign(new Error('zinc ' + code), { kind: 'zinc', status: res.status, code, fields });
      }
      return j;
    } finally {
      clearTimeout(timer);
    }
  }

  async function search(q, retailers = [], limit = 20) {
    const p = new URLSearchParams({ q, limit: String(limit) });
    for (const r of retailers) p.append('retailer', r);
    const j = await call('GET', '/search?' + p.toString());
    return (j && j.results) || [];
  }

  const createOrder = (order) => call('POST', '/orders', order);
  const getOrder = (id) => call('GET', '/orders/' + encodeURIComponent(id));
  // The wallet (GET /wallet/me, free): integer cents. POST /orders checks
  // max_price + order_fee_cents against spendable_balance. A zn_test_ key
  // reads the separate practice wallet, which practice orders never use.
  async function wallet() {
    const j = await call('GET', '/wallet/me');
    const cents = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
    return { spendable: cents(j && (j.spendable_balance ?? j.balance)), fee: cents(j && j.order_fee_cents) ?? 100, invoice: !!(j && j.billed_by_invoice), practice };
  }

  return { practice, search, createOrder, getOrder, wallet };
}

module.exports = { createZinc };
