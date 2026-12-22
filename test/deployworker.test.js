'use strict';
// Tester list 8 (deploy): no keys fails the run; the Worker that was live
// is saved first and put back if the live check fails; step outputs go
// through env, never inline in run:; actions that run on Node 24.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main } = require('../scripts/deploy-worker');

const ENV = { CLOUDFLARE_API_TOKEN: 'tok', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) };
const OLD = '// the Worker that was live\n' + 'x'.repeat(200);

function fakeCf() {
  const seen = [];
  let live = OLD;
  const fetchImpl = async (url, opt = {}) => {
    seen.push({ url, method: opt.method || 'GET' });
    if (/\/content\/v2$/.test(url)) return { ok: true, status: 200, text: async () => live };
    if (opt.method === 'PUT') { live = await opt.body.get('worker.js').text(); return { ok: true, status: 200, json: async () => ({ success: true }) }; }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchImpl, seen, live: () => live };
}

test('deploy-worker saves the live Worker, puts up the new one, and can put the old one back', async () => {
  const cf = fakeCf();
  const save = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dd-')), 'worker-before.js');
  assert.equal(await main(['dialdesk-1234.twil.io'], { ...ENV, WORKER_SAVE: save }, cf.fetchImpl), 'worker updated');
  assert.equal(fs.readFileSync(save, 'utf8'), OLD);
  assert.match(cf.live(), /const SITE = 'https:\/\/dialdesk-1234\.twil\.io';/);
  assert.equal(await main(['rollback', save], ENV, cf.fetchImpl), 'worker rolled back');
  assert.equal(cf.live(), OLD);
  await assert.rejects(main(['rollback', save + '.none'], ENV, cf.fetchImpl), /no saved Worker/);
  await assert.rejects(main(['dialdesk-1234.twil.io'], {}, cf.fetchImpl), /needed/);
});

test('deploy.yml: fails with no keys, restores the Worker, no step output inline in run:, Node 24 actions', () => {
  const y = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'deploy.yml'), 'utf8');
  assert.match(y, /Nothing deployed[^\n]*\n\s*exit 1/);
  assert.match(y, /deploy-worker\.js rollback "\$WORKER_SAVE"/);
  assert.match(y, /if: failure\(\) && steps\.wk\.outputs\.saved == '1'/);
  for (const block of y.split(/\n\s*- (?:name|uses):/)) {
    const run = (block.match(/\n\s*run: ([\s\S]*?)(?=\n\s*(?:env|if|id|with):|$)/) || [])[1] || '';
    assert.doesNotMatch(run, /\$\{\{/, `an expression inline in run: ${run.slice(0, 80)}`);
  }
  assert.doesNotMatch(y, /actions\/(?:checkout|setup-node)@v[1-4]\b/);
});
