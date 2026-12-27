'use strict';
// Messages from other callers (owner, 7d). Off until the owner turns it on
// on his website. A caller who doesn't know the PIN hears, after a wrong
// try, "To leave a message, press star." Up to 2 minutes are recorded by
// Twilio; Dialjet keeps only the recording's link, its length, the time and
// the last 4 digits of the number that called. No transcription (it costs
// money). The PIN tries and the lockout are not changed by any of this.
const KEY = 'vm';
const MAX = 20;

async function box(store) {
  const b = (await store.get(KEY).catch(() => null)) || {};
  return { on: !!b.on, email: String(b.email || ''), list: Array.isArray(b.list) ? b.list : [] };
}
async function save(store, b) {
  await store.set(KEY, { on: !!b.on, email: b.email || '', list: (b.list || []).slice(0, MAX) });
}
const okUrl = (u) => /^https:\/\/api\.twilio\.com\/2010-04-01\/Accounts\/AC[0-9a-f]{32}\/Recordings\/RE[0-9a-f]{32}$/.test(String(u || ''));
const last4 = (from) => (String(from || '').replace(/\D/g, '').slice(-4) || '');

async function add(store, { url, secs, from, at }) {
  if (!okUrl(url)) return null;
  const b = await box(store);
  const m = { id: String(url).slice(-34), url: String(url), secs: Math.max(0, Math.min(150, Number(secs) || 0)), from: last4(from), at, heard: 0 };
  if (m.secs < 2) return null; // hung up at the beep
  b.list = [m, ...b.list.filter((x) => x.id !== m.id)];
  await save(store, b);
  return m;
}
async function fresh(store) { return (await box(store)).list.filter((m) => !m.heard); }
async function markHeard(store, id) {
  const b = await box(store);
  b.list = b.list.map((m) => (m.id === id ? { ...m, heard: 1 } : m));
  await save(store, b);
}
async function remove(store, id) {
  const b = await box(store);
  b.list = b.list.filter((m) => m.id !== id);
  await save(store, b);
}
const fromSay = (m) => (m.from ? `from a number ending in ${m.from.split('').join(' ')}` : 'from an unknown number');
const when = (t) => new Date(Number(t) || 0).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
module.exports = { when, box, save, add, fresh, markHeard, remove, okUrl, fromSay, KEY };
