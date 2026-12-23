#!/usr/bin/env node
'use strict';
// MENUS.md is the plan; the phone reads it from src/menus-data.js, made by
// this script (node scripts/build-menus.js). test/crawl.test.js fails when
// the two differ, so run this after every change to MENUS.md.
const fs = require('fs');
const path = require('path');

function parse(md) {
  const out = [];
  let cur = null;
  for (const line of md.split('\n')) {
    const h = /^#{2,3} ([a-z0-9-]+): (.+)$/.exec(line);
    if (h) { cur = { id: h[1], name: h[2].trim(), path: [], says: '', help: '', needs: '', keys: [] }; out.push(cur); continue; }
    if (!cur) continue;
    let m;
    if ((m = /^Path: (.*)$/.exec(line))) cur.path = /after the PIN/.test(m[1]) ? [] : m[1].trim().split(/\s+/);
    else if ((m = /^Says: (.*)$/.exec(line))) cur.says = m[1].trim();
    else if ((m = /^Help: (.*)$/.exec(line))) cur.help = m[1].trim();
    else if ((m = /^Needs: (.*)$/.exec(line))) cur.needs = m[1].trim();
    else if ((m = /^- ([0-9]): (.+)$/.exec(line))) {
      const what = m[2].trim();
      const k = { key: m[1], what: what.replace(/ \((optional|in help)\)$/, '') };
      if (/\(optional\)$/.test(what)) k.optional = true;
      if (/\(in help\)$/.test(what)) k.inHelp = true;
      cur.keys.push(k);
    }
  }
  return out;
}

function build() {
  const root = path.join(__dirname, '..');
  const menus = parse(fs.readFileSync(path.join(root, 'MENUS.md'), 'utf8'));
  return `'use strict';\n// Made from MENUS.md by scripts/build-menus.js. Do not edit by hand.\nmodule.exports = ${JSON.stringify(menus, null, 1)};\n`;
}

if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'menus-data.js'), build());
  console.log('src/menus-data.js made from MENUS.md');
}
module.exports = { parse, build };
