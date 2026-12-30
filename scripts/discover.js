#!/usr/bin/env node
'use strict';
// Dialjet's own testing and discovery check (owner, Dec 29: "automatic
// testing and finding discovering tools ... like Dress Them Well, but
// smaller"). It never searches the web or finds websites: it only checks
// Dialjet's own code and its public lists, with made-up sentences.
//
//   node scripts/discover.js                 check, write build/discover.md
//   node scripts/discover.js 50000           a smaller set (compared only if the bar used the same size)
//   node scripts/discover.js --baseline      save today's scores as the bar
//
// 1. Understanding: practice sentences for every topic (from million.js).
//    Any topic that scores lower than the saved bar fails the run, so
//    GitHub emails the owner. Each run finds the words in missed sentences
//    that Dialjet does not understand yet: the next things to teach it.
// 2. Lists: shuls with no address or no times, the same shul twice, store
//    rows missing their type or town, and seven-digit phone numbers.
// Changes nothing; the report has no caller words, names or numbers.

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const BASE = path.join(root, 'test', 'discover-baseline.json');
const SLACK = 0.3; // points a topic may move by chance

function understanding(n) {
  const { make, score } = require('./million');
  const { rules } = require('../src/intent');
  const by = {}, missWords = {}, rightWords = {}, examples = {};
  for (const [s, t, exp] of make(n)) {
    const [k, got] = score(rules, s, exp);
    const b = by[t] || (by[t] = { n: 0, right: 0, ask: 0, wrong: 0, slot: 0 });
    b.n++; b[k]++;
    const bag = k === 'right' ? (rightWords[t] || (rightWords[t] = {})) : (missWords[t] || (missWords[t] = {}));
    for (const w of new Set(s.toLowerCase().split(/[^a-z\u05d0-\u05ea']+/).filter((x) => x.length > 2))) bag[w] = (bag[w] || 0) + 1;
    if (k !== 'right') { const e = examples[t] || (examples[t] = []); if (e.length < 5) e.push(`${s}  (${k}${got && got.do ? ` -> ${got.do}` : ''})`); }
  }
  // Words seen mostly in missed sentences: the next things to teach.
  const teach = {};
  for (const [t, m] of Object.entries(missWords)) {
    const r = rightWords[t] || {}, total = by[t].n;
    teach[t] = Object.entries(m).map(([w, c]) => [w, c, c / (c + (r[w] || 0))]).filter(([, c, f]) => c >= Math.max(2, total * 0.0005) && f >= 0.5)
      .sort((a, b) => b[1] * b[2] - a[1] * a[2]).slice(0, 6).map(([w, c]) => `${w} (${c})`);
  }
  const pct = {}; for (const [t, b] of Object.entries(by)) pct[t] = Math.round(1000 * b.right / b.n) / 10;
  return { by, pct, teach, examples };
}

function lists() {
  const out = [];
  const S = require('../src/shuls-data'), C = S.cols, col = (r, c) => r[C.indexOf(c)];
  const rows = S.rows;
  const noAddr = rows.filter((r) => !String(col(r, 'address') || '').trim()).length;
  const noTimes = rows.filter((r) => !String(col(r, 'times') || '').trim()).length;
  const key = (r) => `${String(col(r, 'name')).toLowerCase().replace(/[^a-z0-9]/g, '')}|${String(col(r, 'address')).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  const seen = {}; for (const r of rows) seen[key(r)] = (seen[key(r)] || 0) + 1;
  const twice = Object.values(seen).filter((c) => c > 1).length;
  out.push(['Shuls in the list', rows.length, 'info'], ['Shuls with no address (never given times for another shul)', noAddr, 'info'],
    ['Shuls with no minyan times yet', noTimes, 'info'], ['The same shul and address twice', twice, twice ? 'look' : 'ok']);
  const st = require('../src/community-data').stores;
  const noType = st.filter((s) => !s[1]).length, noTown = st.filter((s) => !s[2]).length;
  out.push(['Stores in the list', st.length, 'info'], ['Stores with no type (found by name only)', noType, 'info'], ['Stores with no town', noTown, noTown ? 'look' : 'ok']);
  // A seven-digit number would make Dialjet guess an area code: never.
  const seven = JSON.stringify(st).match(/(^|[^\d-])\d{3}-\d{4}(?![\d-])/g) || [];
  out.push(['Seven-digit phone numbers in the store list', seven.length, seven.length ? 'look' : 'ok']);
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const saved = fs.existsSync(BASE) ? JSON.parse(fs.readFileSync(BASE, 'utf8')) : null;
  // The same made-up sentences every run (fixed seed), so only a real change moves a score.
  const n = Number(args.find((a) => /^\d+$/.test(a))) || (saved && saved.n) || 200000;
  const t0 = Date.now();
  const u = understanding(n);
  const bar = saved && saved.n === n ? saved : { pct: {} };
  const down = Object.entries(u.pct).filter(([t, p]) => bar.pct[t] != null && p < bar.pct[t] - SLACK);
  const L = lists();
  const md = [`# Dialjet discovery report`, '', `${n.toLocaleString('en-US')} made-up practice sentences, ${((Date.now() - t0) / 1000).toFixed(0)} seconds. Nothing from callers; no websites searched.`, '',
    down.length ? `**Went down:** ${down.map(([t, p]) => `${t} ${p}% (was ${bar.pct[t]}%)`).join(', ')}` : '**Nothing went down.**', '',
    '## Understanding by topic', '', '| Topic | Sentences | Right | To the AI helper | Wrong | Bar |', '|---|---:|---:|---:|---:|---:|',
    ...Object.entries(u.by).sort((a, b) => b[1].n - a[1].n).map(([t, b]) => `| ${t} | ${b.n} | ${u.pct[t]}% | ${(100 * b.ask / b.n).toFixed(1)}% | ${(100 * (b.wrong + b.slot) / b.n).toFixed(1)}% | ${bar.pct[t] != null ? bar.pct[t] + '%' : 'new'} |`),
    '', '## Next things to teach', '', ...(Object.keys(u.teach).filter((t) => u.teach[t].length).map((t) => `- **${t}**: ${u.teach[t].join(', ')}\n  - e.g. ${u.examples[t].slice(0, 2).join('\n  - e.g. ')}`)), '',
    '## Lists', '', '| Check | Count | |', '|---|---:|---|', ...L.map(([a, c, k]) => `| ${a} | ${c} | ${k === 'look' ? 'look at this' : k === 'ok' ? 'ok' : ''} |`), ''].join('\n');
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'discover.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  if (args.includes('--baseline')) fs.writeFileSync(BASE, JSON.stringify({ made: new Date().toISOString().slice(0, 10), n, pct: u.pct }, null, 1) + '\n');
  console.log(md);
  if (down.length && !args.includes('--baseline')) { console.error(`went down: ${down.map(([t]) => t).join(', ')}`); process.exitCode = 1; }
}

if (require.main === module) main();
module.exports = { understanding, lists };
