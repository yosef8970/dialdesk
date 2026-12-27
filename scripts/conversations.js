'use strict';
// The three test sets (owner, T26), scored each round:
//   1. plain: the caller dataset as said (scripts/speech-gate.js)
//   2. fillers and styles: the same sentences with lead and tail words,
//      cut short, and said politely or in a rush
//   3. 200 mixed conversations through the real call flow (test/sim):
//      requests, styles, misheard words, back, repeat and topic switches.
// Made-up callers only; no network, no cost.
//   node scripts/conversations.js            all three scores
//   node scripts/conversations.js --n 20     fewer conversations
const fs = require('fs');
const path = require('path');
const G = require('./speech-gate');

const LEAD = ['um ', 'okay so ', 'uh ', 'now ', 'actually ', 'wait ', 'also ', 'and ', 'ok and ', 'one more thing ', 'can you tell me ', 'I wanna know ', 'real quick ', 'Dialjet can you ', 'hey Dialjet ', 'excuse me ', 'yeah ', 'so like '];
const TAIL = ['', '', ' please', ' thanks', ' real quick', ' for me', ' okay', ' if you can'];

// A small seeded random, so every run is the same.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];

function rows() {
  return G.csv(fs.readFileSync(path.join(__dirname, '..', 'data', 'speech', 'caller-dataset.csv'), 'utf8').replace(/^\uFEFF/, ''));
}
function styled(r, said) {
  const k = r();
  if (k < 0.15) { const w = said.split(' '); if (w.length > 4) return w.slice(0, -1).join(' '); }
  return (pick(r, LEAD) + said + pick(r, TAIL)).trim();
}

// Set 2: fillers and styles, through the same steps as the phone.
function styles(seed = 7) {
  const r = rng(seed);
  let ok = 0, n = 0, unasked = 0;
  for (const row of rows()) {
    const want = G.OK[row.intent] || [];
    const k = G.kind(styled(r, row.caller_says));
    n++;
    if (want.includes(k)) ok++;
    if ((k === 'call' || k === 'emergency') && !['call_business', 'emergency', 'local_business', 'find_phone_number'].includes(row.intent)) unasked++;
  }
  return { n, score: Math.round((ok / n) * 1000) / 10, unasked };
}

const GLOBAL = ['repeat that', 'go back', 'main menu', 'slower please', 'can you repeat', 'start again'];
const NOT_CAUGHT = /I did not catch that|Sorry, what would you like|That key is not an option/;

// Set 3: conversations through the real call flow.
async function conversations(n = 200, seed = 11) {
  const { startServer, Call, PIN } = require('../test/sim');
  const { createMemoryStore } = require('../src/shop/store');
  const all = rows().filter((x) => x.intent !== 'emergency' && x.intent !== 'goodbye');
  const r = rng(seed);
  const plan = [];
  for (let i = 0; i < n; i++) {
    const turns = [];
    for (let t = 0; t < 4; t++) {
      const k = r();
      const row = pick(r, all);
      if (k < 0.35) turns.push({ said: row.caller_says, kind: 'request' });
      else if (k < 0.6) turns.push({ said: styled(r, row.caller_says), kind: 'styled' });
      else if (k < 0.75) turns.push({ said: row.misheard_version, kind: 'misheard' });
      else turns.push({ said: pick(r, GLOBAL), kind: 'global' });
    }
    plan.push(turns);
  }
  const srv = await startServer({ ANTHROPIC_API_KEY: '', DIALDESK_WEATHER_PLACE: 'Lakewood, NJ' }, { store: createMemoryStore() });
  const res = { turns: 0, ok: 0, byKind: {}, fails: { dialed: 0, error: 0, ended: 0, notCaught: 0 }, examples: [] };
  try {
    const one = async (turns) => {
      const c = new Call(srv); c.classic = false; c.autoDial = false;
      await c.dial(); await c.press(PIN);
      for (const t of turns) {
        let out;
        try { out = await c.sayWords(t.said, t.kind === 'misheard' ? 0.55 : 0.85); } catch { out = { text: 'something went wrong', xml: '' }; }
        const b = (res.byKind[t.kind] = res.byKind[t.kind] || { n: 0, ok: 0 });
        b.n++; res.turns++;
        let bad = '';
        if (/<Dial/.test(out.xml || '')) bad = 'dialed';
        else if (/something went wrong/i.test(out.text || '')) bad = 'error';
        else if (/<Hangup/.test(out.xml || '')) bad = 'ended';
        else if (t.kind !== 'misheard' && NOT_CAUGHT.test(out.text || '')) bad = 'notCaught';
        if (bad) { res.fails[bad]++; if (res.examples.length < 15) res.examples.push(`${bad}: "${t.said}"`); } else { res.ok++; b.ok++; }
        if (bad === 'ended') break;
        // Each turn starts again from the main menu, as a caller who
        // changes topic would (star twice).
        if (t.kind !== 'global') { await c.press('*').catch(() => {}); }
      }
    };
    for (let i = 0; i < plan.length; i += 10) await Promise.all(plan.slice(i, i + 10).map(one));
  } finally { await srv.close(); }
  res.score = Math.round((res.ok / res.turns) * 1000) / 10;
  return res;
}

module.exports = { styles, conversations, styled, rng };

if (require.main === module) {
  (async () => {
    const i = process.argv.indexOf('--n');
    const n = i > 0 ? Number(process.argv[i + 1]) || 200 : 200;
    const p = G.score();
    const s = styles();
    console.log(`1. plain: ${p.plain}% of ${p.n} (misheard ${p.misheard}%), calls nobody asked for ${p.unasked}`);
    console.log(`2. fillers and styles: ${s.score}% of ${s.n}, calls nobody asked for ${s.unasked}`);
    const t0 = Date.now();
    const c = await conversations(n);
    console.log(`3. ${n} mixed conversations: ${c.score}% of ${c.turns} turns handled (${Math.round((Date.now() - t0) / 1000)}s)`);
    for (const [k, v] of Object.entries(c.byKind)) console.log(`   ${k.padEnd(9)} ${Math.round((v.ok / v.n) * 1000) / 10}% of ${v.n}`);
    console.log(`   problems: dialed ${c.fails.dialed}, screen errors ${c.fails.error}, call ended ${c.fails.ended}, not caught ${c.fails.notCaught}`);
    for (const e of c.examples) console.log('   ' + e);
    process.exit(0);
  })();
}
