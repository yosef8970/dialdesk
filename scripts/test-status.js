'use strict';
// Runs the simulated test suite and writes test-status.json for the settings page.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => path.join('test', f));
const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: root, encoding: 'utf8' });
const tests = [...r.stdout.matchAll(/^(ok|not ok) \d+ - (.+)$/gm)].map((m) => ({ ok: m[1] === 'ok', name: m[2] }));
const out = { date: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', pass: tests.filter((t) => t.ok).length, fail: tests.filter((t) => !t.ok).length, tests };
fs.writeFileSync(path.join(root, 'test-status.json'), JSON.stringify(out, null, 1));
console.log(`${out.pass} passed, ${out.fail} failed`);
process.exit(out.fail ? 1 : 0);
