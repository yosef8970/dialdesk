'use strict';
// Product questions by the hundred thousand (owner, Jan 1): is the right
// thing asked about the right brand, and are ordinary questions left alone.
//   node scripts/product-million.js [count] [seed]
const P = require('../src/products');
const ASK = {
  sizes: ['what sizes does X come in', 'what sizes do X come in', 'what size X are there', 'sizes of X', 'what are the sizes of X', 'which sizes of X are available', 'in what sizes does X come', 'how many sizes does X come in', 'what sizes is X sold in', 'can you tell me what sizes X comes in'],
  who: ['who makes X', 'who owns X', 'what company makes X', 'which company owns X', 'who is the maker of X', 'who manufactures X', 'please tell me who makes X'],
  when: ['when did X start', 'when was X founded', 'how old is X', 'what year was X created', 'when was X invented', 'how old is the X company'],
  about: ['tell me about X', 'what is the history of X', 'history of the X company', 'give me the history of X', 'where is X from', 'what kind of brand is X', 'the story behind X'],
  makes: ['what does X make', 'what else does X make', 'what products does X make', 'what does X sell'],
};
const PAIR = ['compare X and Y', 'compare X to Y', 'what is the difference between X and Y', 'which is cheaper X or Y', 'which is better X or Y', 'is X cheaper than Y', 'which one is more popular X or Y', 'compare the prices of X and Y'];
const POP = ['what is the most popular I', 'which brand of I is the most popular', 'what is the best selling brand of I', 'which I brand is best', 'which I is the most popular', 'what are the popular brands of I', 'what I do most people buy'];
function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function run(count, seed = 1, show = 30) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)];
  const brands = require('../src/brands-data').brands.map((b) => b[0]).filter((b) => /^[A-Za-z0-9'&. -]{3,26}$/.test(b) && P.brand(b));
  const items = require('../src/shop-data').everyday.filter((i) => /^[a-z' ]{4,26}$/.test(i));
  const say = (b) => b.toLowerCase().replace(/&/g, 'and').replace(/[.-]/g, ' ').replace(/\s+/g, ' ').trim();
  const res = { n: 0, ok: 0, none: 0, wrong: 0, bad: [], kinds: {} };
  const note = (k, v, line) => { res[k]++; const g = (res.kinds[v] = res.kinds[v] || [0, 0, 0]); g[k === 'ok' ? 0 : k === 'none' ? 1 : 2]++; if (k !== 'ok' && res.bad.length < show) res.bad.push(`${k} ${line}`); };
  while (res.n < count) {
    res.n++; const t = r();
    if (t < 0.6) { const ask = pick(Object.keys(ASK)); const b = pick(brands); const s = pick(ASK[ask]).replace('X', say(b)); const q = P.read(s); note(!q ? 'none' : q.ask === ask && q.brand && P.key(q.brand.name).replace(/s$/, '') === P.key(b).replace(/s$/, '') ? 'ok' : 'wrong', ask, `"${s}" [${b}] -> ${q && `${q.ask} ${q.brand && q.brand.name}/${q.item}`}`); } else if (t < 0.85) {
      const a = pick(brands), b = pick(brands), i = r() < 0.5 ? ` ${pick(items)}` : ''; const s = pick(PAIR).replace('X', say(a)).replace('Y', say(b) + i); const q = P.read(s);
      const same = (x, y) => x && P.key(x.name).replace(/s$/, '') === P.key(y).replace(/s$/, '');
      note(!q ? 'none' : q.ask === 'compare' && same(q.a.brand, a) && same(q.b.brand, b) ? 'ok' : 'wrong', 'compare', `"${s}" -> ${q && q.ask === 'compare' ? `${q.a.brand && q.a.brand.name} | ${q.b.brand && q.b.brand.name}` : q && q.ask}`);
    } else { const i = pick(items); const s = pick(POP).replace('I', i); const q = P.read(s); note(!q ? 'none' : q.ask === 'pop' && q.said.includes(i.split(' ').pop().replace(/s$/, '')) ? 'ok' : 'wrong', 'pop', `"${s}" -> ${q && `${q.ask} ${q.said || ''}`}`); }
  }
  return res;
}
// Ordinary questions of every other kind: none may be taken.
function others(count, seed) {
  const M = require('./million'); const bad = []; let n = 0;
  for (const x of M.make(count, seed)) { const s = Array.isArray(x) ? x[0] : x.s || x.text || x.q; n++; const q = P.read(s); if (q) bad.push(`${s} -> ${q.ask} ${q.brand ? q.brand.name : ''}/${q.item || ''}`); }
  return { n, bad };
}
if (require.main === module) {
  const count = Number(process.argv[2]) || 200000, seed = Number(process.argv[3]) || 1;
  const a = run(count, seed), b = others(Math.min(count, 200000), seed + 28);
  const p = (x, n) => `${((100 * x) / n).toFixed(2)}%`;
  console.log(`product questions ${a.n}: right ${p(a.ok, a.n)}, sent to the assistant ${p(a.none, a.n)}, wrong ${p(a.wrong, a.n)}; other questions ${b.n}: taken ${b.bad.length}`);
  for (const [k, v] of Object.entries(a.kinds)) console.log(' ', k, v.join(' / '));
  console.log(a.bad.join('\n')); console.log([...new Set(b.bad)].slice(0, 40).join('\n'));
}
module.exports = { run, others };
