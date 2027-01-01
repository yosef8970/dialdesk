'use strict';
// Small key-value store for the shopping list, prices and orders.
// Live: one Twilio Sync Map (each key holds up to 16 KB of JSON).
// Tests: an in-memory map with the same interface.
//
//   get(key) -> data | null      set(key, data, ttlSeconds?)
//   del(key)                     all(prefix) -> { key: data }

const MAP = 'dialdesk-shop';

// A Sync Map item must hold a JSON object. Lists, numbers and text are
// wrapped as { _v: value } on the way in and unwrapped on the way out, so
// callers can store any JSON value.
const wrap = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) && !('_v' in v) ? v : { _v: v });
const unwrap = (d) => (d && typeof d === 'object' && !Array.isArray(d) && '_v' in d && Object.keys(d).length === 1 ? d._v : d);

// One item holds at most 16 KB. A bigger one (a minyan search in Monsey is
// 25 KB) used to be refused, and the caller then heard "that search expired"
// (owner, Jan 1). Big ones are zipped: 25 KB becomes about 5.
const zlib = require('zlib');
const MAX = 16 * 1024 - 200;
const bytes = (o) => Buffer.byteLength(JSON.stringify(o));
const pack = (v) => { const w = wrap(v); return bytes(w) <= MAX ? w : { _z: zlib.gzipSync(JSON.stringify(w), { level: 9 }).toString('base64') }; };
const unpack = (d) => {
  if (!d || typeof d !== 'object' || typeof d._z !== 'string' || Object.keys(d).length !== 1) return unwrap(d);
  try { return unwrap(JSON.parse(zlib.gunzipSync(Buffer.from(d._z, 'base64'), { maxOutputLength: 8e6 }).toString())); } catch { return null; }
};

function createSyncStore({ accountSid, authToken, service = 'default', fetchImpl = fetch, timeoutMs = 4000 }) {
  if (!accountSid || !authToken) return null;
  const base = `https://sync.twilio.com/v1/Services/${encodeURIComponent(service)}`;
  const auth = 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');

  async function call(method, path, form) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(base + path, {
        method,
        signal: ctrl.signal,
        headers: { authorization: auth, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        body: form ? new URLSearchParams(form).toString() : undefined,
      });
      const text = await res.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      return { status: res.status, body };
    } finally {
      clearTimeout(timer);
    }
  }

  const fail = (r) => Object.assign(new Error('store error'), { kind: 'store', status: r.status });
  const item = (key) => `/Maps/${MAP}/Items/${encodeURIComponent(key)}`;

  async function ensureMap() {
    const r = await call('POST', '/Maps', { UniqueName: MAP });
    if (r.status >= 300 && r.status !== 409) throw fail(r);
  }

  async function get(key) {
    const r = await call('GET', item(key));
    if (r.status === 404) return null;
    if (r.status >= 300) throw fail(r);
    return r.body && r.body.data !== undefined ? unpack(r.body.data) : null;
  }

  async function set(key, data, ttl) {
    const form = { Data: JSON.stringify(pack(data)) };
    if (ttl) form.Ttl = String(ttl);
    let r = await call('POST', item(key), form);
    if (r.status === 404) {
      r = await call('POST', `/Maps/${MAP}/Items`, { Key: key, ...form });
      if (r.status === 404) { // the map itself does not exist yet
        await ensureMap();
        r = await call('POST', `/Maps/${MAP}/Items`, { Key: key, ...form });
      }
    }
    if (r.status >= 300) throw fail(r);
  }

  // Saves only when the key is not there yet; true when this call saved it.
  async function add(key, data, ttl, again = true) {
    const r = await call('POST', `/Maps/${MAP}/Items`, { Key: key, Data: JSON.stringify(pack(data)), ...(ttl ? { Ttl: String(ttl) } : {}) });
    if (r.status === 409) return false;
    if (r.status === 404 && again) { await ensureMap(); return add(key, data, ttl, false); }
    if (r.status >= 300) throw fail(r);
    return true;
  }

  async function del(key) {
    const r = await call('DELETE', item(key));
    if (r.status >= 300 && r.status !== 404) throw fail(r);
  }

  async function all(prefix = '') {
    const out = {};
    let path = `/Maps/${MAP}/Items?PageSize=100`;
    for (let page = 0; page < 5 && path; page++) {
      const r = await call('GET', path);
      if (r.status === 404) return out;
      if (r.status >= 300) throw fail(r);
      for (const it of r.body.items || []) if (it.key.startsWith(prefix)) out[it.key] = unpack(it.data);
      const next = r.body.meta && r.body.meta.next_page_url;
      path = next ? next.slice(next.indexOf('/Maps/')) : null;
    }
    return out;
  }

  return { get, set, add, del, all };
}

function createMemoryStore(initial = {}) {
  const m = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const copy = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  // Like Sync: only objects are stored (others are wrapped), so a test sees
  // exactly what the live line would.
  return {
    m,
    async get(k) { return unwrap(copy(m.get(k))); },
    async set(k, v) {
      const w = wrap(copy(v));
      if (w === null || typeof w !== 'object' || Array.isArray(w)) throw Object.assign(new Error('store error'), { kind: 'store', status: 400 });
      if (bytes(w) > MAX && bytes(pack(w)) > MAX) throw Object.assign(new Error('store error'), { kind: 'store', status: 413 }); // as live
      m.set(k, w);
    },
    async add(k, v) { if (m.has(k)) return false; await this.set(k, v); return true; },
    async del(k) { m.delete(k); },
    async all(prefix = '') { const o = {}; for (const [k, v] of m) if (k.startsWith(prefix)) o[k] = unwrap(copy(v)); return o; },
  };
}

module.exports = { createSyncStore, createMemoryStore, MAP, wrap, unwrap, pack, unpack, MAX };
