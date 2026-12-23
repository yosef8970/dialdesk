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

module.exports = { PATHS, keysOf, pressFrom, shortKeys };
