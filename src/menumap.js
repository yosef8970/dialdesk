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
  call: [['4', '1'], 'call someone'],
  findnumber: [['4', '2'], 'find a business phone number'],
  company: [['4', '3'], 'reach a company without logging in'],
  book: [['4', '4'], 'your address book'],
  today: [['5'], 'Today'],
  weather: [['5', '1'], 'weather'],
  markets: [['5', '2'], 'markets and dollar rates'],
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

module.exports = { PATHS, keysOf, pressFrom, shortKeys, menuOf, helpFor, MENUS };
