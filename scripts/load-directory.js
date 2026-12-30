'use strict';
// Builds the owner's own phone directory ("411") from his own files, on his
// own computer, for his private storage only (see src/directory.js).
//   node scripts/load-directory.js out.json file1.json file2.json ...
// Each file is a JSON list (or {listings|entries|pages}) with names and
// phones. out.json holds the parts to store; upload them with
//   node scripts/load-directory.js --upload out.json
// which writes each part into Twilio Sync with the account in the
// TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN settings, and removes old parts.
// Personal listings (family, friends: like a SmartList) go after --personal:
//   node scripts/load-directory.js out.json business.json --personal family.json
// They are found by name only, never by kind ("a plumber").
// Never commit the files or out.json: they hold people's numbers.
const fs = require('fs');
const dir = require('../src/directory');

async function upload(file) {
  const { createSyncStore } = require('../src/shop/store');
  const store = createSyncStore({ accountSid: process.env.TWILIO_ACCOUNT_SID, authToken: process.env.TWILIO_AUTH_TOKEN, service: process.env.DIALDESK_SYNC_SERVICE || 'default', timeoutMs: 20000 });
  if (!store) throw new Error('set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN');
  const parts = JSON.parse(fs.readFileSync(file, 'utf8'));
  const old = await store.get(dir.KEY).catch(() => null);
  const keys = Object.keys(parts).filter((k) => k !== dir.KEY);
  let n = 0;
  for (let i = 0; i < keys.length; i += 8) {
    await Promise.all(keys.slice(i, i + 8).map((k) => store.set(k, parts[k])));
    n += Math.min(8, keys.length - i);
    if (n % 200 < 8) console.log(`stored ${n} of ${keys.length}`);
  }
  await store.set(dir.KEY, parts[dir.KEY]);
  // Parts left over from an earlier, bigger load.
  if (old && old.sizes) {
    for (const [k, c] of Object.entries(old.sizes)) {
      for (let j = (parts[dir.KEY].sizes[k] || 0); j < c; j++) await store.del(`${dir.KEY}-${k}-${j}`).catch(() => {});
    }
  }
  console.log(`done: ${parts[dir.KEY].n} entries in ${keys.length} parts`);
}

async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--upload') return upload(a[1]);
  const [out, ...files] = a;
  if (!out || !files.length) { console.error('usage: node scripts/load-directory.js out.json file1.json ...'); process.exit(1); }
  const all = [];
  let personal = false;
  for (const f of files) {
    if (f === '--personal') { personal = true; continue; }
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    const es = dir.entriesOf(data, require('path').basename(f).replace(/\.json$/, ''));
    if (personal) for (const e of es) e.f = (e.f || 0) | dir.F.person;
    console.log(`${es.length}${personal ? ' personal' : ''} entries from ${require('path').basename(f)} (${es.filter((e) => e.f & dir.F.check).length} marked check)`);
    all.push(...es);
  }
  const parts = dir.build(all);
  fs.writeFileSync(out, JSON.stringify(parts));
  const kinds = Object.keys(parts[dir.KEY].sizes).filter((k) => k.startsWith('k_')).length;
  console.log(`${parts[dir.KEY].n} entries, ${kinds} kinds of business, ${Object.keys(parts).length - 1} parts, ${Math.round(fs.statSync(out).size / 1024)} KB`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
