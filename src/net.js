'use strict';
// Time limits for outside requests (Google Maps, the weather service, Gmail,
// the web). A Twilio Function is stopped after 10 seconds and the caller
// hears "an application error has occurred", so:
//  - each outside request gets at most 4.5 seconds, and
//  - during a phone request, no outside request starts or runs past the
//    request's own deadline (about 7 seconds in), so a search that makes
//    many requests stops and uses what it found so far.
// A request cut short throws an error with kind 'slow', and the phone
// request is marked slow so the caller can be told "Google Maps is slow".

const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();
const PER_REQUEST_MS = 4500;

class SlowError extends Error {
  constructor() { super('outside service too slow'); this.kind = 'slow'; this.status = 0; }
}

// Twilio Sync keeps the caller's place and lists: never cut short by the
// phone request's deadline (it still has the per-request limit).
const NO_DEADLINE = /^https:\/\/(sync|api)\.twilio\.com\//;

function timed(fetchImpl = fetch, ms = PER_REQUEST_MS) {
  if (fetchImpl && fetchImpl.timed && fetchImpl.ms <= ms) return fetchImpl;
  const f = async function timedFetch(url, init = {}) {
    const ctx = als.getStore();
    let limit = ms;
    if (ctx && ctx.until && !NO_DEADLINE.test(String(url))) {
      const left = ctx.until - Date.now();
      if (left < 300) { ctx.slow = true; throw new SlowError(); }
      limit = Math.min(ms, left);
    }
    const ac = new AbortController();
    let timer;
    const expired = Number.isFinite(limit)
      ? new Promise((_, reject) => { timer = setTimeout(() => { ac.abort(); reject(new SlowError()); }, limit); })
      : new Promise(() => {});
    expired.catch(() => {});
    const signal = init.signal && AbortSignal.any ? AbortSignal.any([init.signal, ac.signal]) : ac.signal;
    try {
      const r = await Promise.race([fetchImpl(url, { ...init, signal }), expired]);
      // Reading the answer has the same limit.
      if (r && typeof r.json === 'function') {
        const json = r.json.bind(r);
        const text = typeof r.text === 'function' ? r.text.bind(r) : null;
        const wrap = (p) => Promise.race([p, expired]).finally(() => clearTimeout(timer));
        return new Proxy(r, { get(t, k) {
          if (k === 'json') return () => wrap(json());
          if (k === 'text' && text) return () => wrap(text());
          const v = Reflect.get(t, k, t);
          return typeof v === 'function' ? v.bind(t) : v;
        } });
      }
      clearTimeout(timer);
      return r;
    } catch (e) {
      clearTimeout(timer);
      if (ac.signal.aborted || e.kind === 'slow') { if (ctx) ctx.slow = true; throw new SlowError(); }
      throw e;
    }
  };
  f.timed = true;
  f.ms = ms;
  return f;
}

// Runs one phone request with a deadline for outside requests.
function within(until, fn) { return als.run({ start: Date.now(), until, slow: false }, fn); }
// A tighter deadline for one part (a shul search): at most ms after the
// phone request started. Being cut short still marks the request slow.
function capFromStart(ms, fn) {
  const c = als.getStore();
  if (!c) return fn();
  const inner = { start: c.start, until: Math.min(c.until || Infinity, c.start + ms), slow: false, parent: c };
  return als.run(inner, async () => { try { return await fn(); } finally { if (inner.slow) c.slow = true; } });
}
// True when an outside request in this phone request was cut short.
function wasSlow() { const c = als.getStore(); return !!(c && (c.slow || (c.parent && c.parent.slow))); }

module.exports = { timed, within, capFromStart, wasSlow, SlowError, PER_REQUEST_MS };
