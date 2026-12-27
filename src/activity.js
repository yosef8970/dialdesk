'use strict';
// The call log on the owner's website (owner, 7e): date, time, length and
// what was done (an email read, an order placed, a call connected, a
// message left). Never any email text, names, numbers, PINs or codes: only
// the kind of thing done. Kept 90 days; the owner can delete it.
// One key a day ('act-YYYYMMDD', Eastern time), each call under a short
// id made from the call's id (not the caller's number).
const crypto = require('crypto');

const KINDS = {
  signin: 'Signed in', email: 'Email read', sent: 'Email sent', letter: 'Letter or fax sent', order: 'Order placed',
  connect: 'Call connected', message: 'Message left', gemach: 'Gemach looked up', minyan: 'Minyan looked up', end: '',
};
const DAYS = 90;
const dayKey = (t) => 'act-' + new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
const idOf = (c) => crypto.createHash('sha256').update(String(c || '')).digest('hex').slice(0, 10);

async function record(store, { call, start, at = Date.now(), kind }) {
  if (!store || !call || !(kind in KINDS)) return;
  const st = Number(start) || at;
  const key = dayKey(st);
  const box = (await store.get(key).catch(() => null)) || { calls: {} };
  if (!box.calls || typeof box.calls !== 'object') box.calls = {};
  const id = idOf(call);
  const c = box.calls[id] || { s: st, e: st, d: [] };
  c.e = Math.max(c.e || st, at);
  if (kind !== 'end' && !(kind === 'signin' && c.d.includes('signin')) && c.d.length < 30) c.d.push(kind);
  box.calls[id] = c;
  // A busy day: the oldest calls go first (a store item holds about 16 KB).
  const ids = Object.keys(box.calls);
  if (ids.length > 150) for (const k of ids.sort((a, b) => box.calls[a].s - box.calls[b].s).slice(0, ids.length - 150)) delete box.calls[k];
  await store.set(key, box, DAYS * 24 * 3600).catch(() => {});
}

async function list(store, days = 30, now = Date.now()) {
  const out = [];
  for (let i = 0; i < Math.min(days, DAYS); i++) {
    const box = await store.get(dayKey(now - i * 86400000)).catch(() => null);
    if (box && box.calls) for (const c of Object.values(box.calls)) out.push(c);
  }
  return out.sort((a, b) => b.s - a.s);
}

async function clear(store, now = Date.now()) {
  for (let i = 0; i < DAYS + 1; i++) await store.del(dayKey(now - i * 86400000)).catch(() => {});
}

function say(c) {
  const secs = Math.max(0, Math.round((c.e - c.s) / 1000));
  const len = secs < 60 ? `${secs} sec` : `${Math.floor(secs / 60)} min ${secs % 60} sec`;
  const counts = {};
  for (const k of c.d) if (KINDS[k]) counts[k] = (counts[k] || 0) + 1;
  const did = Object.entries(counts).filter(([k]) => k !== 'signin').map(([k, n]) => (n > 1 ? `${KINDS[k]} (${n})` : KINDS[k]));
  return { len, did: did.length ? did.join(', ') : (c.d.includes('signin') ? 'Signed in, nothing else' : 'Not signed in') };
}
module.exports = { record, list, clear, say, KINDS, dayKey };
