'use strict';
// Owner 5c/5d: a "What's free" table at the top of setup, and a clean
// helper template with no keys, passwords or phone numbers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('setup page starts with the What\'s free table', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/shop/web.js'), 'utf8');
  const i = src.indexOf("<h2>What's free</h2>");
  const j = src.indexOf('<h2>1. AI ${st(aiOn)}</h2>');
  assert.ok(i > 0 && j > i, 'table comes before box 1');
  assert.match(src, /The only fixed costs/);
  assert.match(src, /Twilio phone number, about \$2 a month/);
});

test('helper template has the helper files and no secrets', () => {
  const dir = path.join(__dirname, '../helper-template');
  const files = ['README.md', 'chat-runner.js', 'login-runner.js', '.github/workflows/chat.yml', '.github/workflows/login.yml', '.github/workflows/probe.yml'];
  for (const f of files) assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'chat-runner.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '../runner/chat-runner.js'), 'utf8'));
  for (const f of files) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(s, /github_pat_[A-Za-z0-9]|AC[0-9a-f]{32}|AIza|@gmail/);
    assert.doesNotMatch(s, /\b\d{3}[-. ]?\d{3}[-. ]?\d{4}\b/);
  }
  assert.match(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), /Use this template/);
});
