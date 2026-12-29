'use strict';
// Community paper prices: what local kosher stores advertised in the owner's
// community papers, kept only in his private storage (Twilio Sync), never in
// this code. Built on his own computer with
//   node scripts/load-prices.js out.json prices.json
// and read here by item words. Every answer names the store, the paper and
// the date it was advertised, and says prices change. No data in this file.
const KEY = 'cpr';
const PART_CHARS = 14000;
const STOP = new Set('the and for with from oz lb lbs pk pack each ct count size new fresh all our only free sale reg per box bag can jar bottle'.split(' '));

function words(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}
function stem(w) { return w.replace(/(?:ies)$/, 'y').replace(/(?:es|s)$/, ''); }
function shard(w) { return stem(w).slice(0, 2); }

// rows: [{item, price, unit, store, date, paper}] -> parts to store.
function build(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!r || !r.item || !(r.price > 0) || !r.store) continue;
    const e = [r.item.slice(0, 60), Math.round(r.price * 100) / 100, r.unit || '', r.store.slice(0, 40), r.date || '', (r.paper || '').slice(0, 30)];
    for (const k of new Set(words(r.item).map(shard))) {
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(e);
    }
  }
  const out = {};
  const sizes = {};
  for (const [k, list] of by) {
    let part = [];
    let len = 0;
    let n = 0;
    for (const e of list) {
      const l = JSON.stringify(e).length + 1;
      if (len + l > PART_CHARS && part.length) { out[`${KEY}-${k}-${n++}`] = { e: part }; part = []; len = 0; }
      part.push(e); len += l;
    }
    if (part.length) out[`${KEY}-${k}-${n++}`] = { e: part };
    sizes[k] = n;
  }
  out[KEY] = { v: 1, sizes, n: rows.length, t: Date.now() };
  return out;
}

// The item said ("grape juice", "kedem grape juice 64 oz") -> up to max
// matches, the best match first, then the newest and cheapest.
// "tsholnt", "mandlen": the English word the ads use.
const HEIMISH = require('./heimish-words');
function english(said) {
  let t = ` ${String(said || '').toLowerCase().replace(/[^a-z' ]+/g, ' ')} `;
  for (const [k, v] of Object.entries(HEIMISH)) if (t.includes(` ${k} `)) t = t.replace(` ${k} `, ` ${v} `);
  return t.trim();
}
async function find(store, said, max = 3) {
  if (!store) return [];
  const q = [...new Set(words(english(said)).map(stem))];
  if (!q.length) return [];
  const idx = await store.get(KEY).catch(() => null);
  if (!idx || !idx.sizes) return [];
  const k = shard(q[0]);
  const n = Math.min(idx.sizes[k] || 0, 20);
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => store.get(`${KEY}-${k}-${i}`).catch(() => null)));
  const hits = [];
  for (const p of parts) {
    for (const e of (p && p.e) || []) {
      const iw = new Set(words(e[0]).map(stem));
      const got = q.filter((w) => iw.has(w)).length;
      // Every word said must be in the item ("juice" alone is not "grape juice").
      if (got < q.length) continue;
      hits.push({ item: e[0], price: e[1], unit: e[2], store: e[3], date: e[4], paper: e[5], extra: iw.size - got });
    }
  }
  // The newest advert per store, then the cheapest store first.
  const best = new Map();
  for (const h of hits.sort((a, b) => (b.date || '').localeCompare(a.date || ''))) {
    const s = h.store.toLowerCase();
    if (!best.has(s)) best.set(s, h);
  }
  const all = [...best.values()];
  const fewest = Math.min(...all.map((h) => h.extra));
  // "eggs" means eggs, not egg salad when plain eggs were advertised.
  return all.filter((h) => h.extra <= fewest + 1).sort((a, b) => a.extra - b.extra || a.price - b.price).slice(0, max)
    .sort((a, b) => a.price - b.price);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dateSay(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}` : '';
}
function title(s) { return String(s).toLowerCase().replace(/(^|[\s(\-&/])([a-z])/g, (m, a, c) => a + c.toUpperCase()); }
function money(p) {
  const d = Math.floor(p);
  const c = Math.round((p - d) * 100);
  const dl = `${d} dollar${d === 1 ? '' : 's'}`;
  return c ? (d ? `${dl} and ${c} cents` : `${c} cents`) : dl;
}
const UNIT = { lb: 'a pound', lbs: 'a pound', pound: 'a pound', ea: 'each', each: 'each', oz: 'an ounce', dozen: 'a dozen', doz: 'a dozen' };

// What the caller hears: the cheapest first, each with store, paper and date.
function speak(hits) {
  if (!hits.length) return '';
  const parts = hits.map((h) => `${title(h.item)}, ${money(h.price)}${UNIT[h.unit] ? ` ${UNIT[h.unit]}` : ''}, at ${title(h.store)}, in ${h.paper || 'a community paper'} on ${dateSay(h.date)}`);
  const lead = hits.length > 1 ? 'In the community papers, the cheapest I found: ' : 'In the community papers: ';
  return `${lead}${parts.join('. ')}. Prices change, so check with the store.`;
}

module.exports = { KEY, words, shard, build, find, speak, english };
