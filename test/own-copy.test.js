'use strict';
// Every copy stands on its own (owner, Dec 30): a person who sets up Dialjet
// uses their own Twilio, never the owner's, and gets every feature and update.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('no Twilio account, key or service id is in the public code', () => {
  const files = execFileSync('git', ['ls-files', 'src', 'functions', 'scripts', 'guide', 'runner', 'helper-template', '.github', 'data', 'README.md', 'LESSONS.md', 'server.js'], { cwd: root, encoding: 'utf8', maxBuffer: 64e6 }).trim().split('\n');
  assert.ok(files.length > 50);
  for (const f of files) {
    const hit = read(f).match(/\b(?:AC|SK|IS|ZS|PN)[0-9a-f]{32}\b/g) || [];
    assert.deepEqual(hit.filter((x) => new Set(x.slice(2)).size > 4), [], f);
  }
});

test("a copy's calls and storage use the account it runs in", () => {
  const { createSyncStore } = require('../src/shop/store');
  assert.equal(createSyncStore({}), null);
  const seen = [];
  const s = createSyncStore({ accountSid: 'ACmine', authToken: 'x', fetchImpl: async (u, o) => { seen.push(o.headers.authorization); return { status: 404, text: async () => '' }; } });
  return s.get('a').then(() => assert.equal(Buffer.from(seen[0].slice(6), 'base64').toString(), 'ACmine:x'));
});

test('the timer that reminder, traffic and call-back calls need is in every set-up guide', () => {
  for (const f of ['README.md', 'guide/index.html', 'src/shop/web.js']) assert.ok(read(f).includes('*/10 * * * *'), f);
  const code = require('../src/worker-code').workerCode('https://my-copy.example');
  assert.match(code, /scheduled/);
  assert.ok(!/godialjet\.com\/shop/.test(code));
});

test('every copy looks for updates and has the message that installs them', () => {
  const w = read('src/shop/web.js');
  assert.match(w, /raw\.githubusercontent\.com\/yosef8970\/dialdesk\/main\/whatsnew\.json/);
  assert.match(w, /Keep all my saved data, settings and keys in Twilio exactly as they are/);
});
