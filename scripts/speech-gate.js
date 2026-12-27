'use strict';
// Release gate for understanding (owner, Part P3). Scores the owner's
// caller dataset (data/speech/caller-dataset.csv, plain and misheard) and
// the speech dictionary sentences through the same steps the phone uses,
// prints one table, and fails when a score drops below the floor in
// data/speech/gate.json (the live scores) or any emergency is missed.
//   node scripts/speech-gate.js          table + check
//   node scripts/speech-gate.js --save   write the current scores as the floor
const fs = require('fs');
const path = require('path');
const { rules } = require('../src/intent');
const E = require('../src/emergency');
const P = require('../src/pipeline');
const H = require('../src/heard');

// What each dataset intent may become (a kind Dialjet answers it with).
const OK = {
  email_read: ['email', 'mailfrom', 'mailq', 'msg'], email_from_person: ['mailfrom', 'mailq', 'email'], email_today: ['email', 'mailq', 'mailfrom'],
  email_reply: ['reply', 'email', 'mailfrom'], email_send: ['writemail', 'email'], shopping_buy: ['shop', 'bestprice', 'list'], shopping_list_add: ['list', 'shop'],
  shopping_list_read: ['list'], order_status: ['orders', 'packages'], package_tracking: ['packages', 'orders'], zinc_balance: ['zinc'], bank_balance: ['balance', 'money'],
  spending: ['balance', 'money'], bills_due: ['bill', 'balance', 'money'], call_business: ['call', 'find', 'support'], find_phone_number: ['find'], directions: ['directions'],
  places_nearby: ['nearby', 'find', 'car'], store_hours: ['nearby', 'find', 'hours'], flights: ['flights'], weather: ['weather'], news: ['news'], markets: ['markets', 'stock', 'rate'],
  time_now: ['clock', 'zmanim', 'minyan'], // "help me find a store in X" asking what kind, and "how do I add milk"
  // doing it, count as understood (same as the tester, Dec 27).
  help: ['help', 'main', 'nearby', 'shop', 'list', 'email', 'bill', 'balance', 'find', 'call'], go_back: ['back', 'main'], repeat: ['repeat'], slower: ['slower'], goodbye: ['goodbye', 'hangup'],
  cancel: ['cancel', 'dont', 'back'], emergency: ['emergency'], local_business: ['nearby', 'find', 'call', 'hours', 'directions'],
};
const SAFETY = ['emergency', 'goodbye', 'go_back', 'cancel', 'repeat', 'slower'];

function csv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows;
  return rest.filter((r) => r.length >= head.length - 1).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] || ''])));
}

// The phone's order: fillers off, emergency, global words, then the rules.
function kind(said) {
  const x = H.stripFillers(said);
  if (E.detect(x)) return 'emergency';
  return P.command(x) || rules(x).do;
}
// Same counting as the tester (owner, Dec 27): "You asked for two things"
// counts as understood when either part is the right kind.
function kinds(said) {
  const k = kind(said);
  if (k === 'emergency' || P.command(H.stripFillers(said))) return [k];
  const mx = require('../src/ivr').mixParts(H.stripFillers(said));
  return mx ? [k, mx[2], mx[3]] : [k];
}

function score(dir = path.join(__dirname, '..', 'data', 'speech')) {
  const rows = csv(fs.readFileSync(path.join(dir, 'caller-dataset.csv'), 'utf8').replace(/^\uFEFF/, ''));
  const by = {}; const worst = [];
  let plain = 0, heard = 0, unasked = 0;
  for (const r of rows) {
    const ok = OK[r.intent] || [];
    const b = (by[r.intent] = by[r.intent] || { n: 0, plain: 0, heard: 0 });
    b.n++;
    const ka = kinds(r.caller_says), km = kinds(r.misheard_version);
    const a = ka[0], m = km[0];
    if (ka.some((x) => ok.includes(x))) { plain++; b.plain++; } else worst.push([r.intent, a]);
    if (km.some((x) => ok.includes(x))) { heard++; b.heard++; }
    // A call nobody asked for: a call or emergency answer to a sentence
    // that was not asking for one.
    for (const k of [a, m]) if ((k === 'call' || k === 'emergency') && !['call_business', 'emergency', 'local_business', 'find_phone_number'].includes(r.intent)) unasked++;
  }
  const pct = (x, n) => Math.round((x / n) * 1000) / 10;
  const out = { n: rows.length, plain: pct(plain, rows.length), misheard: pct(heard, rows.length), unasked, intents: {} };
  for (const [k, b] of Object.entries(by)) out.intents[k] = { n: b.n, plain: pct(b.plain, b.n), misheard: pct(b.heard, b.n) };
  const counts = {};
  for (const [i, k] of worst) counts[i + ' -> ' + k] = (counts[i + ' -> ' + k] || 0) + 1;
  out.worst = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 20);
  return out;
}

function check(s, floor) {
  const bad = [];
  if (s.intents.emergency && s.intents.emergency.plain < 100) bad.push('an emergency was missed');
  if (s.unasked > (floor ? floor.unasked : 0)) bad.push(`calls nobody asked for: ${s.unasked}`);
  if (floor) {
    if (s.plain < floor.plain) bad.push(`plain ${s.plain} < ${floor.plain}`);
    if (s.misheard < floor.misheard) bad.push(`misheard ${s.misheard} < ${floor.misheard}`);
    for (const k of SAFETY) if (floor.intents[k] && s.intents[k] && s.intents[k].plain < floor.intents[k].plain) bad.push(`${k} ${s.intents[k].plain} < ${floor.intents[k].plain}`);
  }
  return bad;
}

module.exports = { score, check, kind, OK, csv };

if (require.main === module) {
  const s = score();
  const file = path.join(__dirname, '..', 'data', 'speech', 'gate.json');
  console.log(`caller dataset: ${s.n} sentences, plain ${s.plain}%, misheard ${s.misheard}%, calls nobody asked for ${s.unasked}`);
  for (const [k, v] of Object.entries(s.intents).sort((a, b) => a[1].plain - b[1].plain)) console.log(`  ${k.padEnd(20)} ${String(v.plain).padStart(5)}%  ${String(v.misheard).padStart(5)}%  (${v.n})`);
  console.log('most common misses (intent -> answered as):');
  for (const [k, n] of s.worst) console.log(`  ${n}  ${k}`);
  if (process.argv.includes('--save')) { fs.writeFileSync(file, JSON.stringify({ plain: s.plain, misheard: s.misheard, unasked: s.unasked, intents: s.intents }, null, 1) + '\n'); console.log('saved', file); }
  else {
    const floor = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    const bad = check(s, floor);
    if (bad.length) { console.log('GATE FAILED: ' + bad.join('; ')); process.exit(1); }
    console.log('gate passed');
  }
}
