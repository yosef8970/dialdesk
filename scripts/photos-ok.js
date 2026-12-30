'use strict';
// Adds clothing photos that a person or an assistant LOOKED AT to the list
// that the Clothing app may show (src/photosok.js). Never add one unseen.
//   node scripts/photos-ok.js new                 the photos not looked at yet
//   node scripts/photos-ok.js add FILE            FILE: a JSON list of addresses that are fine
const fs = require('fs'), path = require('path');
const { key, KEYS } = require('../src/photosok');
const out = path.join(__dirname, '../src/photosok.js');
if (process.argv[2] === 'add') {
  const all = [...new Set([...KEYS, ...JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).map(key)])].sort();
  const lines = all.join('').match(/.{1,150}/g) || [];
  const src = fs.readFileSync(out, 'utf8'), a = src.indexOf('const LIST = ['), b = src.indexOf('];', a);
  fs.writeFileSync(out, src.slice(0, a) + 'const LIST = [\n' + lines.map((x) => `  '${x}',\n`).join('') + src.slice(b));
  console.log(`${all.length} photos may be shown`);
} else {
  require('../src/dtw').load({ fetchImpl: fetch }).then((d) => { for (const i of d ? d.items : []) if (i.unseen) console.log(`${i.id}\t${i.n}\t${i.unseen}`); });
}
