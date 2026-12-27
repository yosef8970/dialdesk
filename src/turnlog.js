'use strict';
// The owner's private record of what the phone heard (owner, V6b), for
// his own report on his website (V6a). One short line per spoken turn:
// the screen, the words heard, the recognizer's confidence and what
// Dialjet did with them. Kept 30 days, then deleted by the store. Never
// while dictating a message or typing to a company's chat, and number
// runs are blanked, so no message, PIN, code or account number is kept.
const DICTATING = /^(reply|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|asksay)$/;
const KEEP_S = 30 * 24 * 3600;
const MAX = 400;

const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
const key = (t) => 'turns-' + day(t);

function clean(words) { return String(words || '').replace(/\d[\d\s-]{3,}/g, '#').slice(0, 120); }

async function record(store, { at = Date.now(), screen = '', heard = '', conf, did = '' }) {
  if (!store || DICTATING.test(screen) || !heard) return;
  const k = key(at);
  const cur = (await store.get(k).catch(() => null)) || { items: [] };
  const items = Array.isArray(cur.items) ? cur.items : [];
  if (items.length >= MAX) return;
  const c = Number(conf);
  items.push({ t: at, s: String(screen).slice(0, 12), h: clean(heard), c: Number.isFinite(c) ? Math.round(c * 100) / 100 : null, d: String(did).slice(0, 20) });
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
  };
}

module.exports = { record, list, report, key, DICTATING };
