'use strict';
// Stateless, tamper-proof call sessions.
// Session state travels in the action URL of each <Gather>/<Redirect> as an
// HMAC-signed token bound to the Twilio CallSid, with idle and absolute
// expiry. Nothing about the session is stored server-side, so there is no
// database to secure or pay for. The token holds only indexes and ids,
// never message contents.

const crypto = require('crypto');

const IDLE_MS = 10 * 60 * 1000;      // a step older than this is rejected
const ABSOLUTE_MS = 60 * 60 * 1000;  // whole call session limit

function b64u(buf) {
  return Buffer.from(buf).toString('base64url');
}

function sign(secret, payload) {
  return b64u(crypto.createHmac('sha256', secret).update(payload).digest());
}

function encode(secret, state, now = Date.now()) {
  const s = { ...state, t: now };
  if (!s.st) s.st = now; // session start
  const payload = b64u(JSON.stringify(s));
  return `${payload}.${sign(secret, payload)}`;
}

// Returns { ok, state, reason }
function decode(secret, token, callSid, now = Date.now()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return { ok: false, reason: 'missing' };
  const [payload, mac] = token.split('.');
  const expected = sign(secret, payload);
  const a = Buffer.from(mac || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'bad-signature' };
  let state;
  try {
    state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'bad-payload' };
  }
  if (!callSid || state.c !== callSid) return { ok: false, reason: 'wrong-call' };
  if (now - state.t > IDLE_MS) return { ok: false, reason: 'idle-expired' };
  if (now - state.st > ABSOLUTE_MS) return { ok: false, reason: 'session-expired' };
  return { ok: true, state };
}

// PIN hashing: scrypt with a per-install salt. Stored as "salt:hash" (hex).
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const h = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${h}`;
}

function checkPin(pin, stored) {
  if (!stored || !/^\d{6,12}$/.test(String(pin || ''))) return false;
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  const got = crypto.scryptSync(String(pin), salt, 32);
  const want = Buffer.from(h, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

module.exports = { encode, decode, hashPin, checkPin, IDLE_MS, ABSOLUTE_MS };
