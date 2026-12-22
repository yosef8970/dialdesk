'use strict';
// The built bundle (scripts/build-twilio.js) needs no package outside
// package.json's dependencies, so a new setup gets every feature (a missing
// package once turned the shopping AI off with no message).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

test('every package the code requires is listed in package.json dependencies', () => {
  const root = path.join(__dirname, '..');
  const deps = Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies || {});
  const built = new Set(builtinModules.concat(builtinModules.map((m) => 'node:' + m)));
  const files = [];
  (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) files.push(p); } })(path.join(root, 'src'));
  const need = new Set();
  for (const f of files) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/require\(\s*['"]([^'"./][^'"]*)['"]\s*\)/g)) {
      const name = m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1].split('/')[0];
      if (!built.has(name) && !built.has(m[1])) need.add(name);
    }
  }
  for (const n of need) assert.ok(deps.includes(n), `${n} is required by the code but not in package.json`);
  assert.ok(!need.has('@anthropic-ai/sdk'), 'Claude is called with plain fetch');
  // The deploy list in the README matches package.json.
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
  for (const [n, v] of Object.entries(pkg)) assert.ok(readme.includes(`${n} ${v}`), `README lists ${n} ${v}`);
});

test('the shopping AI talks to Claude with plain fetch', async () => {
  const { makeClient } = require('../src/shop/ai');
  const seen = [];
  const c = makeClient({ apiKey: 'sk-test', fetchImpl: async (u, o) => { seen.push([u, JSON.parse(o.body).model, o.headers['anthropic-version']]); return { ok: true, json: async () => ({ content: [], usage: {} }) }; } });
  const r = await c.messages.create({ model: 'claude-haiku-5-5', max_tokens: 5, messages: [] });
  assert.deepEqual(r, { content: [], usage: {} });
  assert.deepEqual(seen, [['https://api.anthropic.com/v1/messages', 'claude-haiku-5-5', '2023-06-01']]);
  const bad = makeClient({ apiKey: 'sk-test', fetchImpl: async () => ({ ok: false, status: 529 }) });
  await assert.rejects(bad.messages.create({}), /claude 529/);
  assert.equal(makeClient({ apiKey: '' }), null);
});
