'use strict';
// Where things are on the phone, in one place (MENUS.md is the plan).
// Every "from the main menu press 4, then 4" sentence is built from this
// map, so a menu that moves never leaves an old pointer behind (owner, A3).
// test/menumap.test.js checks each path against MENUS.md.

// id: [keys after the PIN, the name MENUS.md gives the last step]
const PATHS = {
  email: [['1'], 'email, packages and letters'],
  writemail: [['1', '2'], 'write an email'],
  packages: [['1', '3'], 'your packages'],
  mailfrom: [['1', '4'], 'find emails from someone'],
  letters: [['1', '6'], 'send a letter by mail or fax'],
  around: [['2'], 'Getting around'],
  directions: [['2', '1'], 'directions'],
  nearby: [['2', '2'], 'places nearby'],
  car: [['2', '3'], 'call a car or taxi'],
  flights: [['2', '4'], 'flights'],
  shop: [['3'], 'Shopping'],
  neworder: [['3', '1'], 'place a new order'],
  list: [['3', '2'], 'my list'],
  orders: [['3', '3'], 'my orders and packages'],
  calls: [['4'], 'Calls and contacts'],
  call: [['4', '1'], 'call a business'],
  findnumber: [['4', '2'], 'find a business phone number'],
  company: [['4', '3'], 'reach a company without logging in'],
  book: [['4', '4'], 'your address book'],
  hearnumber: [['4', '4', '3'], 'hear a phone number'],
  today: [['5'], 'Today'],
  weather: [['5', '1'], 'weather'],
  markets: [['5', '2'], 'markets and dollar rates'],
  calendar: [['5', '3'], 'your calendar'],
  todo: [['5', '4'], 'your to-do list'],
  notes: [['5', '5'], 'your notes'],
  reminders: [['5', '3', '4'], 'reminder calls'],
  codes: [['5', '5', '3'], 'a login code', 'optional'],
  minyan: [['6'], 'Minyan and zmanim'],
  zmanim: [['6', '5'], 'zmanim'],
  money: [['7'], 'Money'],
  balances: [['7', '1'], 'balances'],
  spending: [['7', '2'], 'spending and recent activity'],
  bills: [['7', '3'], 'bills and budget'],
  pay: [['7', '4'], 'pay someone'],
  // Read only when agents are turned on, so not a key line in MENUS.md.
  agents: [['7', '5'], 'help from an agent', 'optional'],
};

function keysOf(id) {
  const p = PATHS[id];
  if (!p) throw new Error(`menumap: no path for ${id}`);
  return p[0].slice();
}
// "from the main menu press 4, then 4"
function pressFrom(id) {
  const k = keysOf(id);
  if (k.length === 1) return `from the main menu press ${k[0]}`;
  return `from the main menu press ${k.slice(0, -1).join(', ')}, then ${k[k.length - 1]}`;
}
// "4, then 4" (for a list of where things are)
function shortKeys(id) {
  const k = keysOf(id);
  return k.length === 1 ? k[0] : `${k.slice(0, -1).join(', ')}, then ${k[k.length - 1]}`;
}

// Help (0) on a menu, built from MENUS.md (owner, R2): the menu's short
// note, then each key it offers, so a help can never be out of date.
// `said` is what the menu just said: a key it left out (not set up) is
// left out of the help too.
const MENUS = require('./menus-data');
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SAYS = MENUS.filter((m) => m.says && m.id !== 'main' && m.id !== 'help')
  .map((m) => ({ m, re: new RegExp(m.says.split(/\{[^}]*\}/).map((x) => esc(x.trim())).filter(Boolean).join('[\\s\\S]*?')) }));
function menuOf(said) {
  const hits = SAYS.filter((x) => x.re.test(String(said || '')));
  return hits.length ? hits.sort((a, b) => b.m.says.length - a.m.says.length)[0].m : null;
}
const saysKey = (said, k) => new RegExp(`press (?:[0-9]+, )*(?:[0-9]+ or )?${k}\\b|, ${k}\\.|\\b${k} (?:to|for)\\b|press [0-9], ${k}\\b`).test(said);
function helpFor(said) {
  const m = menuOf(said);
  if (!m) return '';
  const keys = m.keys.filter((k) => k.inHelp || saysKey(said, k.key));
  const list = keys.map((k) => `${k.key}, ${k.what}.`).join(' ');
  return `Help. ${m.help ? m.help + ' ' : ''}${m.name}. ${list} To go back, press star.`.replace(/\s+/g, ' ');
}

// Words said on a keys-only menu ("packages", "track my packages", "three"):
// the key whose choice they name, from the menu's own words, or ''.
const NUM_WORDS = { zero: '0', one: '1', won: '1', two: '2', to: '2', too: '2', three: '3', four: '4', for: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', star: '*', pound: '#' };
const STOP = new Set(['to', 'for', 'the', 'a', 'an', 'my', 'your', 'and', 'or', 'of', 'in', 'on', 'i', 'want', 'please', 'press', 'go', 'hear', 'them', 'it', 'me', 'would', 'like', 'can', 'you', 'what', 'is', 'are', 'from', 'by', 'with']);
function keyFromWords(prompt, said) {
  const w = String(said || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!w.length) return '';
  const only = w.filter((x) => x !== 'press' && x !== 'key' && x !== 'number');
  if (only.length === 1 && (NUM_WORDS[only[0]] || /^[0-9]$/.test(only[0]))) return NUM_WORDS[only[0]] || only[0];
  const opts = [];
  const t = String(prompt || '');
  for (const m of t.matchAll(/(?:^|[.?!]\s*)(?:To |For )?([^.?!]*?),?\s+press (\d|star|pound)\b/gi)) opts.push({ label: m[1], key: m[2] });
  for (const m of t.matchAll(/(?:^|[.?!]\s+)([A-Z][^.?!,]{2,40}), (\d)\./g)) opts.push({ label: m[1], key: m[2] });
  const said2 = w.filter((x) => !STOP.has(x));
  if (!said2.length) return '';
  // "Don't ..." never picks a choice (tester T28).
  if (w.some((x) => /^(dont|don|do not|not|never|no)$/.test(x))) return '';
  const same = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, 4)) || b.startsWith(a.slice(0, 4))));
  let best = ''; let bestScore = 0; let tie = false;
  for (const o of opts) {
    const lw = o.label.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((x) => x && !STOP.has(x));
    const score = said2.filter((x) => lw.some((y) => same(x, y))).length;
    const key = o.key === 'star' ? '*' : o.key === 'pound' ? '#' : o.key;
    if (score > bestScore) { best = key; bestScore = score; tie = false; } else if (score && score === bestScore && key !== best) tie = true;
  }
  if (!bestScore || tie) return '';
  // A choice that places a call (tester T22/T27): only words that name that
  // same place ("call them", "call the shul", "call Bais Medrash") pick it.
  // "call Verizon" on a shul's screen is a new request, never "call this one".
  const pick = opts.find((o) => (o.key === 'star' ? '*' : o.key === 'pound' ? '#' : o.key) === best);
  const callOpt = pick && /\b(call|dial|phone|connect)/i.test(pick.label);
  const callSaid = w.some((x) => CALL_W.has(x));
  if (callOpt || callSaid) {
    const lw = pick ? pick.label.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean) : [];
    const extra = said2.filter((x) => !CALL_W.has(x) && !CALL_OK.has(x) && !lw.some((y) => same(x, y)));
    if (extra.length) return '';
  }
  return best;
}
const CALL_W = new Set(['call', 'calling', 'dial', 'phone', 'ring', 'connect']);
const CALL_OK = new Set(['them', 'it', 'this', 'that', 'one', 'shul', 'place', 'number', 'now', 'actually', 'also', 'ok', 'okay', 'yes', 'they', 'him', 'her', 'there', 'here', 'store', 'business', 'office', 'line']);

module.exports = { keyFromWords, PATHS, keysOf, pressFrom, shortKeys, menuOf, helpFor, MENUS };
