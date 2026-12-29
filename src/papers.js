'use strict';
// Community papers search: every page of the owner's community papers, cut
// into short passages and kept only in his private storage (Twilio Sync).
// Built on his own computer with
//   node scripts/load-papers.js out.json paper1.json paper2.json ...
// (each file a list of {paper, date, page, text}). Found by the words of a
// question, so the assistant can answer from what the papers printed: news,
// events, simchas, yahrzeits, shiurim, singers, ads. No data in this file.
const KEY = 'ppr';
// Sync keeps at most 16 KB an item, and a Hebrew letter takes 2 bytes.
const PER_PART = 9;
const STOP = new Set('that this with from have will your they their there what when where which about would could should been were into more most also just only some such than then them these those very other after before over under each every page issue call text email www com view park boro williamsburg free'.split(' '));

function words(t) {
  return String(t || '').toLowerCase()
    .replace(/[\u0591-\u05C7"״'׳’`]/g, '')
    .replace(/[^a-z0-9\u05D0-\u05EA]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w))
    .map((w) => (/^[a-z]/.test(w) ? w.replace(/(?<=[a-z]{3})(?:es|s)$/, '') : w));
}
// A Sync key may not hold Hebrew letters: the shard is the first two letters' codes.
function shard(w) { return [...w.slice(0, 2)].map((c) => c.codePointAt(0).toString(36)).join(''); }

// Pages -> passages of about 600 letters, cut at line ends.
function passages(pages, { since = '' } = {}) {
  const out = [];
  for (const p of pages) {
    if (!p || !p.text || (since && String(p.date) < since)) continue;
    const lines = String(p.text).replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
    let cur = '';
    const push = () => { const t = cur.replace(/\s+/g, ' ').trim(); if (t.length > 60) out.push([String(p.paper || '').slice(0, 40), String(p.date || ''), String(p.page || ''), t.slice(0, 700)]); cur = ''; };
    for (const l of lines) { cur += (/[-‐]$/.test(cur) ? '' : ' ') + l.replace(/[-‐]$/, ''); if (cur.length > 600) push(); }
    push();
  }
  return out;
}

function build(pages, opts = {}) {
  const ps = passages(pages, opts);
  const out = {};
  for (let i = 0; i < ps.length; i += PER_PART) out[`${KEY}t-${i / PER_PART}`] = { p: ps.slice(i, i + PER_PART) };
  // Word -> passages. Words in very many passages say nothing and are left out.
  const df = new Map();
  ps.forEach((p, i) => { for (const w of new Set(words(p[3]))) { if (!df.has(w)) df.set(w, []); df.get(w).push(i); } });
  const max = Math.max(40, Math.round(ps.length * 0.02));
  const by = new Map();
  for (const [w, ids] of df) {
    if (ids.length > max) continue;
    const k = shard(w);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push([w, ids]);
  }
  const sizes = {};
  for (const [k, list] of by) {
    let part = {}; let len = 0; let n = 0;
    for (const [w, ids] of list) {
      const l = Buffer.byteLength(w) + ids.join(',').length + 6;
      if (len + l > 13000 && len) { out[`${KEY}i-${k}-${n++}`] = { w: part }; part = {}; len = 0; }
      part[w] = ids; len += l;
    }
    if (len) out[`${KEY}i-${k}-${n++}`] = { w: part };
    sizes[k] = n;
  }
  const dates = ps.map((p) => p[1]).filter(Boolean).sort();
  out[KEY] = { v: 1, sizes, n: ps.length, from: dates[0] || '', to: dates[dates.length - 1] || '', t: Date.now() };
  return out;
}

// The passages that best fit the question, newest first among equals.
async function find(store, question, max = 3) {
  if (!store) return [];
  const idx = await store.get(KEY).catch(() => null);
  if (!idx || !idx.sizes) return [];
  const q = [...new Set(words(question))].sort((a, b) => b.length - a.length).slice(0, 5);
  if (!q.length) return [];
  const lists = await Promise.all(q.map(async (w) => {
    const k = shard(w); const n = Math.min(idx.sizes[k] || 0, 12);
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => store.get(`${KEY}i-${k}-${i}`).catch(() => null)));
    for (const p of parts) if (p && p.w && p.w[w]) return p.w[w];
    return [];
  }));
  const score = new Map();
  lists.forEach((ids, j) => { const wt = 1 + q[j].length / 10; for (const id of ids) score.set(id, (score.get(id) || 0) + wt); });
  const known = lists.filter((l) => l.length).length;
  if (!known) return [];
  // Most of the question's known words must be in the passage.
  const need = known >= 3 ? 2 : known;
  const enough = [...score].filter(([id]) => lists.filter((l) => l.includes(id)).length >= need);
  const top = enough.sort((a, b) => b[1] - a[1] || b[0] - a[0]).slice(0, max).map(([id]) => id);
  const parts = new Map();
  await Promise.all([...new Set(top.map((id) => Math.floor(id / PER_PART)))].map(async (n) => parts.set(n, await store.get(`${KEY}t-${n}`).catch(() => null))));
  return top.map((id) => { const p = parts.get(Math.floor(id / PER_PART)); const r = p && p.p && p.p[id % PER_PART]; return r ? { paper: r[0], date: r[1], page: r[2], text: r[3] } : null; }).filter(Boolean);
}

module.exports = { KEY, words, shard, passages, build, find };
