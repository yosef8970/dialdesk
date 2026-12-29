'use strict';
// Builds the owner's private community-paper price list (see src/commprices.js)
// from his own files, on his own computer:
//   node scripts/load-prices.js out.json prices.json ...
// Each file is a JSON list of {item, price, unit, store, date, paper}.
// Upload the parts into his private Twilio Sync like the directory parts.
// Never commit the files or out.json.
const fs = require('fs');
const cp = require('../src/commprices');
const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) { console.log('usage: node scripts/load-prices.js out.json prices.json ...'); process.exit(1); }
const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const parts = cp.build(rows);
fs.writeFileSync(out, JSON.stringify(parts));
console.log(`${rows.length} prices, ${Object.keys(parts).length - 1} parts`);
