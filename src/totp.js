'use strict';
// Login codes read by phone (RFC 6238). Off until the owner turns it on:
// My phone's Authenticator works only in the browser (phoneapps-js.js), and
// just the logins he adds under "Hear codes by phone" are here. The setup
// keys are kept encrypted (src/connectors/vault.js) and are never shown,
// spoken or logged again. Turning it off deletes them.
const crypto = require('crypto');
const KEY = 'otp';
const SET = 'otpset';
const MAX = 40;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const cleanKey = (v) => String(v || '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
function bytes(key) {
  let bits = 0, n = 0; const out = [];
  for (const c of key) { n = (n << 5) | ABC.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; out.push((n >> bits) & 255); n &= (1 << bits) - 1; } }
  return Buffer.from(out);
}
const okKey = (k) => /^[A-Z2-7]{16,128}$/.test(k);
function code(x, ms) {
  const p = x.p || 30, g = x.g || 6;
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(ms / 1000 / p)));
  const h = crypto.createHmac(x.a || 'sha1', bytes(x.s)).update(n).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** g).padStart(g, '0');
}
// What an authenticator QR code holds, or a setup key that was typed.
function read(v, name = '') {
  const t = String(v || '').trim();
  const tidy = (n) => String(n || '').replace(/[<>"\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (/^otpauth-migration:/i.test(t)) return { bad: 'That is an export from another authenticator app. Please add each account from its own website instead.' };
  if (!/^otpauth:/i.test(t)) {
    const s = cleanKey(t);
    if (!okKey(s)) return { bad: 'That setup key does not look right. It is usually 16 to 32 letters and numbers.' };
    if (!tidy(name)) return { bad: 'Please type a name, like Google.' };
    return { n: tidy(name), s, a: 'sha1', g: 6, p: 30 };
  }
  let u; try { u = new URL(t); } catch { return { bad: 'That code could not be read.' }; }
  if (u.host.toLowerCase() !== 'totp') return { bad: 'That kind of code is not supported. Choose "authenticator app" on the website.' };
  const q = u.searchParams;
  const s = cleanKey(q.get('secret'));
  const a = (q.get('algorithm') || 'SHA1').toLowerCase().replace('-', '');
  const g = Number(q.get('digits') || 6), p = Number(q.get('period') || 30);
  if (!okKey(s) || !['sha1', 'sha256', 'sha512'].includes(a) || ![6, 7, 8].includes(g) || !(p >= 15 && p <= 120)) return { bad: 'That code could not be read.' };
  let label = ''; try { label = decodeURIComponent(u.pathname.replace(/^\/+/, '')); } catch { label = ''; }
  const [one, two] = label.includes(':') ? label.split(/:(.*)/s) : ['', label];
  const n = tidy(name) || tidy([q.get('issuer') || one, two].filter(Boolean).join(' '));
  return n ? { n, s, a, g, p } : { bad: 'Please type a name, like Google.' };
}
async function list(store) { const l = await store.get(KEY); return Array.isArray(l) ? l.filter((x) => x && x.id && x.n && okKey(x.s || '')) : []; }
async function isOn(store) { const s = await store.get(SET); return !!(s && s.on === true); }
async function phoneList(store) { return (await isOn(store)) ? list(store) : []; }
async function turn(store, on) { await store.set(SET, { on: !!on }); if (!on) await store.del(KEY); }
module.exports = { KEY, SET, MAX, code, read, list, isOn, phoneList, turn };
