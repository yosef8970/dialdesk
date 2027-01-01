'use strict';
// The owner's private record of what the phone heard (owner, V6b), for
// his own report on his website (V6a). One short line per spoken turn:
// the screen, the words heard, the recognizer's confidence and what
// Dialjet did with them. Kept 30 days, then deleted by the store. Never
// while dictating a message or typing to a company's chat, and number
// runs are blanked, so no message, PIN, code or account number is kept.
// Not 'asksay': a question to Ask anything is a question, not a message (owner, Dec 28:
// his 9 AM questions on Dec 27 were missing from the log).
const DICTATING = /^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody)$/;
const KEEP_S = 30 * 24 * 3600;
const MAX = 400;

const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
const key = (t) => 'turns-' + day(t);

function clean(words) { return String(words || '').replace(/\d[\d\s-]{3,}/g, '#').slice(0, 120); }

async function record(store, { at = Date.now(), screen = '', heard = '', conf, did = '', model = '' }) {
  if (!store || DICTATING.test(screen) || !heard) return;
  const k = key(at);
  const cur = (await store.get(k).catch(() => null)) || { items: [] };
  const items = Array.isArray(cur.items) ? cur.items : [];
  if (items.length >= MAX) return;
  const c = Number(conf);
  items.push({ t: at, s: String(screen).slice(0, 12), h: clean(heard), c: Number.isFinite(c) ? Math.round(c * 100) / 100 : null, d: String(did).slice(0, 20), m: String(model).slice(0, 30) || undefined });
  await store.set(k, { items }, KEEP_S);
}

async function list(store, days = 7, now = Date.now()) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const v = await store.get(key(now - i * 864e5)).catch(() => null);
    if (v && Array.isArray(v.items)) out.push(...v.items);
  }
  return out.sort((a, b) => a.t - b.t);
}

// The caller said "that's wrong": the last thing he asked is marked.
async function flagLast(store, now = Date.now()) {
  if (!store) return false;
  const k = key(now);
  const cur = await store.get(k).catch(() => null);
  const last = cur && Array.isArray(cur.items) && cur.items[cur.items.length - 1];
  if (!last || now - last.t > 15 * 60e3 || last.d === 'marked wrong') return false;
  last.w = last.d; last.d = 'marked wrong';
  await store.set(k, { items: cur.items }, KEEP_S);
  return true;
}
// The questions Dialjet missed most: the same words counted together.
function top(items, n = 20) {
  const by = new Map();
  for (const x of items) {
    if (x.d !== 'not understood' && x.d !== 'marked wrong') continue;
    const k = String(x.h || '').toLowerCase().replace(/[^\p{L}\d#' ]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!k) continue;
    const b = by.get(k) || { h: x.h, n: 0, wrong: 0, t: 0 };
    b.n++; if (x.d === 'marked wrong') b.wrong++; b.t = Math.max(b.t, x.t); by.set(k, b);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || b.wrong - a.wrong || b.t - a.t).slice(0, n);
}

// "Heard wrong" is a turn the recognizer itself was unsure of (confidence
// under 0.6); "understood wrong" is a turn heard with good confidence that
// Dialjet still could not place.
function report(items) {
  const miss = items.filter((x) => x.d === 'not understood');
  const heardWrong = miss.filter((x) => x.c != null && x.c < 0.6).length;
  const screens = {};
  for (const x of items) { const s = (screens[x.s] = screens[x.s] || { n: 0, miss: 0 }); s.n++; if (x.d === 'not understood') s.miss++; }
  return {
    turns: items.length,
    understood: items.length - miss.length,
    missed: miss.length,
    heardWrong,
    understoodWrong: miss.length - heardWrong,
    worst: miss.slice().sort((a, b) => (b.c || 0) - (a.c || 0)).slice(0, 30),
    screens: Object.entries(screens).map(([s, v]) => ({ s, ...v })).sort((a, b) => b.miss - a.miss).slice(0, 10),
    models: models(items),
  };
}

// The speech recognizer comparison (V6): for each recognizer that heard
// turns, how many it heard, how sure it was on average, and how many of
// those Dialjet understood. Changing DIALDESK_SPEECH_MODEL in Twilio for a
// week and looking here again compares two of them on the owner's own calls.
const MODEL_NAME = { 'deepgram_nova-3': 'Deepgram Nova 3', 'deepgram_nova-2': 'Deepgram Nova 2', googlev2_telephony: 'Google phone call (spelling)', googlev2_long: 'Google long', phone_call: 'Google phone call (old)', experimental_conversations: 'Google conversations', default: "Twilio's own pick" };
function models(items) {
  const by = {};
  for (const x of items) {
    const k = x.m || 'not recorded';
    const b = (by[k] = by[k] || { n: 0, ok: 0, cs: 0, cn: 0 });
    b.n++;
    if (x.d !== 'not understood') b.ok++;
    if (x.c != null) { b.cs += x.c; b.cn++; }
  }
  return Object.entries(by).map(([m, b]) => ({ m, name: MODEL_NAME[m] || m, n: b.n, understood: Math.round((b.ok / b.n) * 100), sure: b.cn ? Math.round((b.cs / b.cn) * 100) : null })).sort((a, b) => b.n - a.n);
}

module.exports = { flagLast, top, record, list, report, models, key, DICTATING };
