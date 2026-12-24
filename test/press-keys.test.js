'use strict';
// Every "press X, then Y" on the private site, the public guide, llms.txt
// and the phone's own lines opens a screen that MENUS.md has (owner, 4a).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const data = require('../src/menus-data');
const screens = Array.isArray(data) ? data : Object.values(data).find(Array.isArray);
const byPath = new Map(screens.map((s) => [s.path.join(','), s]));
function exists(keys) {
  const p = keys.join(',');
  if (byPath.has(p)) return true;
  const parent = byPath.get(keys.slice(0, -1).join(','));
  return !!(parent && (parent.keys || []).some((k) => k.key === keys[keys.length - 1]));
}
function check(keys) {
  // The first two steps must be in MENUS.md; a third only where the second
  // screen's keys are written there.
  for (let n = 1; n <= keys.length; n++) {
    const head = keys.slice(0, n);
    if (n === 3 && !byPath.has(keys.slice(0, 2).join(','))) return null;
    if (n > 3) return null;
    if (!exists(head)) return head.join(', then ');
  }
  return null;
}
const root = path.join(__dirname, '..');
const files = ['guide/index.html', 'llms.txt', 'public/index.html']
  .concat(fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f))
  .concat(fs.readdirSync(path.join(root, 'src/shop')).filter((f) => f.endsWith('.js')).map((f) => 'src/shop/' + f))
  .filter((f) => fs.existsSync(path.join(root, f)) && !/menus-data|menumap|shop\/guide\.js/.test(f));

test('every "press X, then Y" on the sites and phone names a real screen', () => {
  const bad = [];
  const re = /press (\d)((?:,? (?:then )?\d)+)\b/g;
  for (const f of files) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of t.matchAll(re)) {
      // Only paths that start at the main menu ("from the main menu", "On the
      // phone", "On your next call", "(press ...)").
      const before = t.slice(Math.max(0, m.index - 80), m.index);
      if (!/(main menu|on the phone|next call|by phone|phone|\(|^|\.)[,:]?\s*$/i.test(before)) continue;
      const keys = [m[1], ...m[2].match(/\d/g)];
      const why = check(keys);
      if (why) bad.push(`${f}: press ${keys.join(', then ')} (no ${why})`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the Connections page key lines come from MENUS.md (4a)', () => {
  const web = fs.readFileSync(path.join(root, 'src/shop/web.js'), 'utf8');
  assert.doesNotMatch(web, /Website chat is connected\. On the phone: press 4, then 2/);
  assert.doesNotMatch(web, /Flights are connected\. On the phone: press 2, then 3/);
  const mm = require('../src/menumap');
  assert.equal(mm.shortKeys('company'), '4, then 3');
  assert.equal(mm.shortKeys('flights'), '2, then 4');
});
