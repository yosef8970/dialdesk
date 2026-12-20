'use strict';
// Phone-line protection around the PIN (Phase 1 of docs/ACCOUNTS-ARCHITECTURE.md).
//
//  - Kill switch: DIALDESK_KILL=1 turns the whole line off before the PIN.
//  - Caller-ID allowlist: DIALDESK_ALLOWED_CALLERS, a list of +1 numbers.
//    Empty means any number may try the PIN (as before). Caller ID can be
//    faked, so the PIN is always still needed.
//  - Lockout across calls: 3 wrong PINs in a call ends it (ivr.js); each
//    such call also locks that caller number for 1, then 5, 15, 60 minutes.
//    Wrong PINs from all numbers together (10 in an hour) lock the PIN
//    prompt for everyone for 15 minutes, so changing caller ID does not help.
//    A correct PIN clears the caller's lock level.
//  - Step-up: sensitive actions (sending, ordering, calling out) ask for the
//    confirmation PIN again unless it was entered in the last 5 minutes.

const crypto = require('crypto');

const LOCK_STEPS_MIN = [1, 5, 15, 60];
const GLOBAL_FAILS = 10;
const GLOBAL_WINDOW_MS = 3600 * 1000;
const GLOBAL_LOCK_MS = 15 * 60 * 1000;
const STEP_UP_MS = 5 * 60 * 1000;

const norm = (n) => {
  const d = String(n || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^\d{10}$/.test(d) ? d : '';
};
// Store keys never hold the phone number itself: a short keyed hash.
const callerKey = (secret, from) => 'pinlock:' + crypto.createHmac('sha256', String(secret || 'dialdesk')).update(norm(from) || 'unknown').digest('hex').slice(0, 16);

function parseAllow(v) {
  let list = v;
  if (typeof v === 'string') { try { list = JSON.parse(v); } catch { list = v.split(/[\s,]+/); } }
  return (Array.isArray(list) ? list : []).map(norm).filter(Boolean);
}

function createGuard({ store, secret, now = () => Date.now(), allow = [], audit = null } = {}) {
  const rec = (e, m) => { if (audit) audit(e, m); };
  const allowed = parseAllow(allow);

  function callerAllowed(from) {
    if (!allowed.length) return true;
    return allowed.includes(norm(from));
  }

  // { locked: false } or { locked: true, minutes }
  async function lockState(from) {
    if (!store) return { locked: false };
    const t = now();
    const [mine, all] = await Promise.all([
      store.get(callerKey(secret, from)).catch(() => null),
      store.get('pinlock:all').catch(() => null),
    ]);
    const until = Math.max(Number(mine && mine.u) || 0, Number(all && all.u) || 0);
    return until > t ? { locked: true, minutes: Math.max(1, Math.ceil((until - t) / 60000)) } : { locked: false };
  }

  // One wrong PIN.
  async function failed(from, endsCall) {
    if (!store) return;
    const t = now();
    const all = (await store.get('pinlock:all').catch(() => null)) || {};
    const fails = (Array.isArray(all.f) ? all.f : []).filter((x) => t - x < GLOBAL_WINDOW_MS);
    fails.push(t);
    const g = { f: fails.slice(-GLOBAL_FAILS) };
    if (fails.length >= GLOBAL_FAILS) { g.u = t + GLOBAL_LOCK_MS; g.f = []; rec('lockout-all', { minutes: 15 }); }
    else if (all.u > t) g.u = all.u;
    await store.set('pinlock:all', g, 2 * 3600).catch(() => {});
    if (!endsCall) return;
    const k = callerKey(secret, from);
    const mine = (await store.get(k).catch(() => null)) || {};
    const lv = Math.min(LOCK_STEPS_MIN.length - 1, Number.isInteger(mine.lv) ? mine.lv + 1 : 0);
    const minutes = LOCK_STEPS_MIN[lv];
    await store.set(k, { lv, u: t + minutes * 60000 }, 24 * 3600).catch(() => {});
    rec('lockout', { minutes });
  }

  async function succeeded(from) {
    if (!store) return;
    await store.set(callerKey(secret, from), { lv: -1, u: 0 }, 24 * 3600).catch(() => {});
  }

  return { callerAllowed, lockState, failed, succeeded };
}

const stepUpFresh = (state, t) => !!state && Number(state.su) > 0 && t - Number(state.su) < STEP_UP_MS && Number(state.su) <= t;

module.exports = { createGuard, callerKey, parseAllow, norm, stepUpFresh, LOCK_STEPS_MIN, STEP_UP_MS, GLOBAL_FAILS };
