'use strict';
// Every way to ask for a minyan (owner, Jan 1): which prayer, where, when, said
// plainly, with filler, and as the phone often writes it. Made-up sentences.
//   node scripts/minyan-million.js 1000000 1 [show]     (4 workers)
// "zmanim": "latest Shacharis" is answered with the last time for it.
//   node scripts/minyan-million.js calls 300 1          (whole pretend calls)
const path = require('path');
const ROOT = path.join(__dirname, '..', 'src');
const I = require(path.join(ROOT, 'intent')), W = require(path.join(ROOT, 'whatitem')), A = require(path.join(ROOT, 'localask')), F = require(path.join(ROOT, 'shulfind'));
const rnd = (seed) => { let x = (seed * 2654435761) >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };
const P = { s: ['shacharis', 'shachris', 'shacharit', 'shachrit', 'shakris'], m: ['mincha', 'minchah', 'mint cha', 'min cha'], a: ['maariv', 'mayriv', "ma'ariv", 'mariv', 'arvit'], n: ['minyan', 'minion', 'min yan'] };
const TOWNS = ['lakewood', 'boro park', 'borough park', 'williamsburg', 'flatbush', 'monsey', 'passaic', 'kiryas joel', 'monroe', 'crown heights', 'midwood', 'toms river', 'jackson', 'howell', 'far rockaway', 'lawrence', 'five towns', 'teaneck', 'spring valley', 'new square', 'staten island', 'kew gardens hills', 'clifton', 'englewood', 'bergenfield', 'edison', 'baltimore', 'deal', 'linden', 'riverdale', 'washington heights', 'marine park'];
const PRE = ['', '', '', 'um ', 'uh ', 'hi ', 'hello ', 'please ', 'okay ', 'yes ', 'can you tell me ', 'i want to know ', 'do you know '];
const END = ['', '', '', ' please', ' thanks', ' thank you'];
const DAY = ['', '', '', ' today', ' now', ' tonight', ' tomorrow'];
// q: the prayer's word. n: also fine with "minyan". l: a list.
const ASK = {
  one: ['i want a minyan {p}', 'i want a minyan for {p}', 'i need a minyan for {p}', 'i need {p}', 'i want {p}', 'i want to daven {p}', 'i need to daven {p}', 'i still have to daven {p}', 'where can i daven {p}', 'when is {p}', 'when is the next {p}', 'what time is {p}', 'next {p}', '{p}', '{p} minyan', 'find me a minyan for {p}', 'find me {p}', 'is there a {p} minyan', 'is there {p}', 'where is {p}', 'look for a {p} minyan', 'i am looking for {p}', "i'm looking for a minyan for {p}", 'i missed {p} where is the next one', 'latest {p}', 'the last {p}', 'get me a {p} minyan', 'i have to catch {p}', 'what minyanim are there for {p}'],
  any: ['i want a minyan', 'i need a minyan', 'find me a minyan', 'when is the next minyan', 'where is the next minyan', 'next minyan', 'minyan', 'minyanim', 'is there a minyan', 'are there any minyanim', 'i am looking for a minyan', 'where can i find a minyan', 'get me a minyan', 'i need to catch a minyan', 'where can i daven', 'i want to daven', 'i need a shul', 'find me a shul', 'look for a minyan'],
  list: ['find every shul', 'every shul', 'all the shuls', 'list of shuls', 'what shuls are there', 'tell me all the shuls', 'all minyanim', 'which shuls are there'],
};
const CLOCK = { s: ['at 8', 'at seven thirty', 'after eight', 'before 9', 'around 8:30'], m: ['at 2', 'after one thirty', 'before three', 'at 1:45', 'around four'], a: ['after nine', 'at ten', 'at 8:30', 'after 9 pm', 'before ten thirty'], n: ['at 9 pm', 'after eight pm', 'at 7:30 am'] };
const WHERE = { home: ['', '', ' near me', ' near home', ' near my house', ' around here', ' close to me', ' nearby'], town: [' in {t}', ' near {t}', ' in {t}', ' around {t}', ' by {t}'] };
function make(seed) {
  const r = rnd(seed), pick = (a) => a[Math.floor(r() * a.length)];
  for (let i = 0; i < 5; i++) r();
  return () => {
    const u = r(), kind = u < 0.55 ? 'one' : u < 0.9 ? 'any' : 'list', p = kind === 'one' ? pick(['s', 'm', 'a']) : 'n';
    const town = r() < 0.55 ? pick(TOWNS) : '', day = kind === 'list' ? '' : pick(DAY);
    let q = pick(ASK[kind]).replace('{p}', () => pick(P[p])) + (town ? pick(WHERE.town).replace('{t}', town) : pick(WHERE.home));
    if (kind !== 'list' && !/^(?:prayer|PRAYER)/.test(q) && r() < 0.12) q += ' ' + pick(CLOCK[p]);
    if (r() < 0.04) q += pick([' for my son', ' for my father', ' for the boys']);
    q = (r() < 0.15 && day ? day.trim() + ' ' + q : q + day);
    if (r() < 0.06) { const w = q.split(' '), k = Math.floor(r() * w.length); w.splice(k, 0, r() < 0.5 ? w[k] : pick(['uh', 'um', 'like'])); q = w.join(' '); }
    return { q: pick(PRE) + q + pick(END), p, town, kind };
  };
}
const near = (a, b) => a && b && Math.abs(a.lat - b.lat) < 0.03 && Math.abs(a.lon - b.lon) < 0.03;
function answer(q) { let it = I.rules(q); try { const s = F.instead(q, it); if (s) it = s; } catch { /* rules */ } const w = W.settle(q, it); return w || it; }
function score(t) {
  const g = answer(t.q), show = `${g.do} ${g.prayer || ''} ${g.shul ? 'shul=' + g.shul : g.place || ''}${g.item ? ' item=' + g.item : ''}`;
  if (g.do === 'check') return [g.name ? 'asked' : 'wrong', show];
  if (g.do === 'ask' && g.guess) return ['assistant', show];
  if (g.do === 'zmanim' && t.kind === 'one' && /\b(?:when|what time|next|last|latest)\b|^\S+$/.test(t.q)) return ['zmanim', show];
  if (g.do !== 'minyan') return ['wrong', show];
  if (g.shul) return ['wrong', show];
  if (t.kind === 'one' ? g.prayer !== t.p : g.prayer && g.prayer !== 'n') return ['prayer', show];
  if (t.town ? !near(A.place(g.place), A.place(t.town)) : g.place && g.place !== 'home') return ['place', show];
  const ck = /\b(?:at|after|before|around) (?:(?:uh|um|like|at|after|before|around) )*(?:\d+|one|three|four|seven|eight|nine|ten)\b/.test(t.q);
  if (ck !== !!g.at) return ['time', show + ' ' + JSON.stringify(g.at || '')];
  return ['right', show];
}
function run(seed, n, cap = 3) {
  const mk = make(seed), c = {}, ex = {};
  for (let i = 0; i < n; i++) { const t = mk(), [k, s] = score(t); const o = (c[t.kind] = c[t.kind] || { n: 0 }); o.n++; o[k] = (o[k] || 0) + 1; if (k !== 'right' && (ex[k] = ex[k] || []).length < cap * 6) ex[k].push(`${t.q} -> ${s}`); }
  return { c, ex };
}
// Whole pretend calls: dial, ask, press the keys, and listen.
const BAD = /expired|google|openstreetmap|shul lists?\b|website|on the web|web search|list dated|went wrong|sorry/i;
async function calls(n, seed) {
  const { startServer, Call, PIN } = require('../test/sim');
  const mk = make(seed), r = rnd(seed + 9); const out = { calls: 0, steps: 0, bad: [] };
  const srv = await startServer({ GOOGLE_MAPS_KEY: 'fake', DIALDESK_WEATHER_LAT: '41.1112', DIALDESK_WEATHER_LON: '-74.0685', DIALDESK_WEATHER_PLACE: 'Monsey', DIALDESK_SPEECH: 'on', DIALDESK_SHOP_SPEECH: 'on' }, { now: () => Date.parse('2026-12-17T12:00:00Z') });
  for (let i = 0; i < n; i++) {
    const t = mk(); let c; out.calls++;
    for (let k = -1; k < 3; k++) {
      const key = k < 0 ? '' : ['5', '6', '2', '1', '0', '*', '5'][Math.floor(r() * 7)]; let text;
      try { if (k < 0) { c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN); } text = (k < 0 ? await c.sayWords(t.q) : await c.press(key)).text; } catch (e) { text = 'went wrong: ' + e.message.slice(0, 120); }
      out.steps++;
      const no = BAD.exec(text); const miss = k < 0 && !/minyan|shul|shacharis|mincha|maariv|zmanim|^Monroe, New York, or Monroe/i.test(text);
      if (no || miss) { out.bad.push(`${t.q} [${key}] ${no ? no[0] : 'not about a minyan'}: ${text.slice(0, 200)}`); break; }
    }
  }
  await srv.close(); return out;
}
module.exports = { make, score, run, calls };
if (require.main === module) {
  const { fork } = require('child_process');
  const a = process.argv.slice(2), isCalls = a[0] === 'calls'; if (isCalls) a.shift();
  const n = Number(a[0]) || 100000, seed = Number(a[1]) || 1, show = Number(a[2] || 3);
  if (process.send) { (isCalls ? calls(n, seed) : Promise.resolve(run(seed, n, show))).then((x) => process.send(x, () => process.exit(0))); } else {
    const t0 = Date.now(), N = 4; let left = N; const c = {}, ex = {}, tot = { calls: 0, steps: 0, bad: [] };
    for (let i = 0; i < N; i++) fork(__filename, [...(isCalls ? ['calls'] : []), String(Math.ceil(n / N)), String(seed * 100 + i), String(show)]).on('message', (x) => {
      if (isCalls) { tot.calls += x.calls; tot.steps += x.steps; tot.bad.push(...x.bad); } else { for (const k in x.c) { c[k] = c[k] || {}; for (const j in x.c[k]) c[k][j] = (c[k][j] || 0) + x.c[k][j]; } for (const k in x.ex) ex[k] = [...(ex[k] || []), ...x.ex[k]].slice(0, show * 6); }
      if (--left) return;
      if (isCalls) { console.log(`calls ${tot.calls}, steps ${tot.steps}, bad ${tot.bad.length}`); console.log(tot.bad.slice(0, show * 6).join('\n')); } else {
        const all = {}; for (const k in c) for (const j in c[k]) all[j] = (all[j] || 0) + c[k][j]; c.ALL = all;
        for (const k in c) console.log(k.padEnd(6), Object.entries(c[k]).map(([j, v]) => (j === 'n' ? v : `${j} ${(100 * v / c[k].n).toFixed(3)}%`)).join('  '));
        for (const k in ex) console.log(k.toUpperCase() + '\n  ' + ex[k].join('\n  '));
      }
      console.log(Math.round((Date.now() - t0) / 1000) + ' s');
    });
  }
}
