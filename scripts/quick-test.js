'use strict';
// Quick test for the owner's private practice files (Jewish English, Yiddish,
// "all ways of saying it"): a TSV with columns set, topic, what_the_caller_says.
// The files stay on the owner's computer; this script holds no data.
// Runs each sentence through the same first steps as a call: emergency words,
// the organizer (reminders, calendar, notes), then the phone's rules.
//   node scripts/quick-test.js file.tsv [--misses] [--floor floor.json] [--save floor.json]
const fs = require('fs');
const { rules } = require('../src/intent');
const E = require('../src/emergency');
const org = require('../src/organizer');

// What each practice topic may become on the phone.
const OK = {
  emergency: ['EMERG'], rav: ['find', 'call', 'rav'], minyan_find: ['minyan'], minyan_time: ['minyan'], zmanim: ['zmanim', 'clock', 'fast', 'holiday'],
  shabbos: ['zmanim', 'holiday'], weather: ['weather'], list_check: ['list'], list_add: ['shop', 'list'], list_remove: ['list', 'unlist'], price: ['bestprice', 'shop'],
  buy: ['shop', 'bestprice', 'nearby'], where_buy: ['nearby', 'shop', 'bestprice', 'find', 'ask'], business_open: ['nearby', 'find', 'hours', 'ask'], business_find: ['nearby', 'find', 'car', 'minyan'],
  business_number: ['find', 'call', 'nearby'], person_number: ['find', 'call', 'org:w'], call_person: ['call', 'find', 'org:r'], email: ['email', 'mailfrom', 'mailq', 'writemail'], message: ['email', 'mailfrom', 'mailq', 'msg', 'voicemail', 'writemail'],
  directions: ['directions'], car_service: ['car'], gemach: ['gemach'], reminder: ['org:r'], wake_up: ['org:r'], trips: ['outings', 'trips', 'ask'], doctor: ['nearby', 'find', 'ask', 'call'],
  news: ['news', 'ask'], traffic: ['ask', 'directions', 'traffic'], bus: ['ask', 'directions', 'bus'], simcha: ['ask', 'papers', 'nearby'], shiur: ['ask', 'minyan', 'nearby', 'papers'],
  yeshiva: ['find', 'nearby', 'ask'], apartment: ['ask', 'nearby', 'papers'], lost: ['ask', 'papers'], help: ['ask', 'help', 'main'], job: ['ask', 'papers', 'nearby'],
};
function kind(said) {
  if (E.detect(said)) return 'EMERG';
  let t = require('../src/intent').heimishPlain(said);
  // Two requests joined by "and also": the phone answers the first one first.
  const two = t.split(/\s*,?\s*\band also\b\s*/i);
  if (two.length > 1 && two[0].split(' ').length >= 2) t = two[0];
  const o = org.understand(t, '2026-12-30');
  // A name nobody saved goes on to the rules (organizer.said returns nothing).
  if (o && o.k !== 'w') return 'org:' + o.k;
  const r = rules(t);
  return r.do || '?';
}
// Reads any of the owner's quick-test layouts into [group, topic, sentence]:
// set/topic/what_the_caller_says; intent/language/what_the_caller_says (grouped by language);
// the "all ways" file (one column per way of speaking); the "unclear" file (what Dialjet hears).
function load(file) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const h = lines[0], body = lines.slice(1), col = (n) => h.indexOf(n);
  const hebrew = (x) => /[\u0590-\u05FF]/.test(x);
  // Two questions at once: the first one is answered first. "Ask him to say it again": asking is right too.
  if (col('what_dialjet_hears') >= 0) return body.filter((r) => !hebrew(r[col('what_dialjet_hears')])).map((r) => ['unclear: ' + r[col('problem')], r[col('topic')].split(' / ')[0].trim(), r[col('what_dialjet_hears')], /^Ask him to say it again/.test(r[col('best_next_step')] || '') ? 'again' : '']);
  if (col('language') >= 0) return body.map((r) => [r[col('language')], r[col('intent')], r[col('what_the_caller_says')]]).filter((r) => !hebrew(r[2]));
  if (col('what_the_caller_says') >= 0) return body.map((r) => ['all', r[col('topic')], r[col('what_the_caller_says')]]);
  if (col('plain_meaning') >= 0) {
    const ways = h.filter((x, i) => i > col('plain_meaning') && x !== 'details' && x !== 'yiddish');
    return body.flatMap((r) => ways.map((w) => [w, r[col('topic')], r[col(w)]])).filter((r) => r[2] && !hebrew(r[2]));
  }
  return body.map((r) => ['all', r[1], r[2]]);
}
function run(file) {
  const rows = load(file).filter((r) => r[2]);
  const by = {}, miss = {}, groups = {};
  for (const [group, topic, said, again] of rows) {
    const k = kind(said), ok = (OK[topic] || ['?']).includes(k) || (again === 'again' && ['ask', 'cant', 'main'].includes(k));
    const b = by[topic] || (by[topic] = { n: 0, ok: 0 }); b.n++; if (ok) b.ok++;
    const g = groups[group] || (groups[group] = { n: 0, ok: 0 }); g.n++; if (ok) g.ok++;
    else (miss[topic] || (miss[topic] = [])).push(`${k}  <-  ${said}`);
  }
  return { by, miss, groups, n: rows.length, ok: Object.values(by).reduce((a, b) => a + b.ok, 0) };
}
if (require.main === module) {
  const a = process.argv.slice(2), file = a.find((x) => !x.startsWith('--') && !/floor|\.json$/.test(x));
  const r = run(file), pc = (x, y) => (100 * x / y).toFixed(1);
  for (const [t, b] of Object.entries(r.by).sort((x, y) => x[1].ok / x[1].n - y[1].ok / y[1].n)) console.log(`${t.padEnd(16)} ${pc(b.ok, b.n).padStart(5)}%  (${b.n})`);
  if (Object.keys(r.groups).length > 1) for (const [g, b] of Object.entries(r.groups)) console.log(`  by way of speaking: ${g.padEnd(34)} ${pc(b.ok, b.n).padStart(5)}%  (${b.n})`);
  console.log(`ALL ${pc(r.ok, r.n)}% of ${r.n}`);
  if (a.includes('--misses')) for (const [t, m] of Object.entries(r.miss)) console.log(`\n${t}:\n  ` + m.slice(0, 6).join('\n  '));
  const fi = a.indexOf('--floor'), si = a.indexOf('--save');
  if (si >= 0) fs.writeFileSync(a[si + 1], JSON.stringify({ all: +pc(r.ok, r.n), topics: Object.fromEntries(Object.entries(r.by).map(([t, b]) => [t, +pc(b.ok, b.n)])) }, null, 1));
  if (fi >= 0) {
    const f = JSON.parse(fs.readFileSync(a[fi + 1], 'utf8')); const down = Object.entries(r.by).filter(([t, b]) => f.topics[t] != null && +pc(b.ok, b.n) < f.topics[t]);
    if (down.length) { console.log('WENT DOWN: ' + down.map(([t]) => t).join(', ')); process.exit(1); }
    console.log('quick test passed');
  }
}
module.exports = { run, kind, OK };
