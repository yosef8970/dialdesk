'use strict';
// Builds the owner's private community-papers search (see src/papers.js) from
// his own files, on his own computer:
//   node scripts/load-papers.js out.json [--since 2026-10-01] paper1.json ...
// Each file is a JSON list of pages {paper, date, page, text}. Upload the parts
// into his private Twilio Sync like the directory parts. Never commit them.
const fs = require('fs');
const papers = require('../src/papers');
const a = process.argv.slice(2);
const out = a.shift();
let since = '';
if (a[0] === '--since') { a.shift(); since = a.shift(); }
if (!out || !a.length) { console.log('usage: node scripts/load-papers.js out.json [--since YYYY-MM-DD] pages.json ...'); process.exit(1); }
const pages = a.flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const parts = papers.build(pages, { since });
fs.writeFileSync(out, JSON.stringify(parts));
const m = parts[papers.KEY];
console.log(`${m.n} passages from ${m.from} to ${m.to}, ${Object.keys(parts).length - 1} parts`);
