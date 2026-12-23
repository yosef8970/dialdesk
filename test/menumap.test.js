'use strict';
// Every "from the main menu press ..." sentence is built from src/menumap.js
// (owner, A3). Each path there must be a real menu in MENUS.md, with the
// same name, so an old pointer can never be spoken.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PATHS, pressFrom, shortKeys } = require('../src/menumap');

const ROOT = path.join(__dirname, '..');
function plan() {
  const md = fs.readFileSync(path.join(ROOT, 'MENUS.md'), 'utf8');
  const menus = [];
  let cur = null;
  for (const line of md.split('\n')) {
    const h = /^#{2,3} ([a-z0-9-]+): (.+)$/.exec(line);
    if (h) { cur = { name: h[2], path: null, keys: {} }; menus.push(cur); continue; }
    if (!cur) continue;
    let m;
    if ((m = /^Path: (.*)$/.exec(line))) cur.path = /after the PIN/.test(m[1]) ? [] : m[1].trim().split(/\s+/);
    else if ((m = /^- ([0-9]): (.+)$/.exec(line))) cur.keys[m[1]] = m[2].trim();
  }
  return menus;
}

test('menumap: every path is in MENUS.md with the same name', () => {
  const menus = plan();
  const bad = [];
  for (const [id, [keys, name, opt]] of Object.entries(PATHS)) {
    if (opt === 'optional') continue;
    const parent = menus.find((m) => m.path && m.path.join(' ') === keys.slice(0, -1).join(' '));
    const said = parent && parent.keys[keys[keys.length - 1]];
    if (!said || said.toLowerCase() !== name.toLowerCase()) bad.push(`${id}: ${keys.join(' ')} is "${said || 'missing'}" in MENUS.md, map says "${name}"`);
  }
  assert.equal(bad.join('\n'), '');
});

test('menumap: sentences read the keys in order', () => {
  assert.equal(pressFrom('book'), 'from the main menu press 4, then 4');
  assert.equal(pressFrom('money'), 'from the main menu press 7');
  assert.equal(shortKeys('zmanim'), '6, then 5');
});

test('menumap: no spoken text points at a menu by hand', () => {
  // A hand-written "press 4, then 4" in a spoken string goes stale when the
  // menus move. Comments are fine.
  const bad = [];
  for (const f of ['src/ivr.js', 'src/flights.js', 'src/shop/phone.js', 'src/maps.js', 'src/support.js']) {
    const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (/^\s*\/\//.test(l)) return;
      if (/from the main menu,? press [0-9], then [0-9]/.test(l)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.equal(bad.join('\n'), '');
});
