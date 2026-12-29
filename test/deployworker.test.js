'use strict';
// Tester list 8 (deploy): no keys fails the run; the Worker that was live
// is saved first and put back if the live check fails; step outputs go
// through env, never inline in run:; actions that run on Node 24.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main, KeysError } = require('../scripts/deploy-worker');

const ENV = { CLOUDFLARE_API_TOKEN: 'tok', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32) };
const OLD = '// the Worker that was live\n' + 'x'.repeat(200);

function fakeCf() {
  const seen = [];
  let live = OLD;
  const fetchImpl = async (url, opt = {}) => {
    seen.push({ url, method: opt.method || 'GET' });
    if (/\/content\/v2$/.test(url)) return { ok: true, status: 200, text: async () => live };
    if (opt.method === 'PUT') { live = await opt.body.get('worker.js').text(); return { ok: true, status: 200, json: async () => ({ success: true }) }; }
    if (/\/schedules$/.test(url)) return { ok: true, status: 200, json: async () => ({ result: { schedules: [{ cron: '*/10 * * * *' }] } }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchImpl, seen, live: () => live };
}

test('deploy-worker saves the live Worker, puts up the new one, and can put the old one back', async () => {
  const cf = fakeCf();
  const save = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dd-')), 'worker-before.js');
  assert.equal(await main(['dialdesk-1234.twil.io'], { ...ENV, WORKER_SAVE: save }, cf.fetchImpl), 'worker updated\ntimer: already on');
  assert.equal(fs.readFileSync(save, 'utf8'), OLD);
  assert.match(cf.live(), /const SITE = 'https:\/\/dialdesk-1234\.twil\.io';/);
  assert.equal(await main(['rollback', save], ENV, cf.fetchImpl), 'worker rolled back');
  assert.equal(cf.live(), OLD);
  await assert.rejects(main(['rollback', save + '.none'], ENV, cf.fetchImpl), /no saved Worker/);
  await assert.rejects(main(['dialdesk-1234.twil.io'], {}, cf.fetchImpl), (e) => e instanceof KeysError && /CLOUDFLARE_API_TOKEN is empty/.test(e.message));
});

test('deploy-worker: copied keys are tidied; a wrong account ID or token leaves the Worker alone (exit 3), never shown', async () => {
  const cf = fakeCf();
  // A space and a line break around the values, capital letters in the ID.
  assert.equal(await main(['dialdesk-1234.twil.io'], { CLOUDFLARE_API_TOKEN: ' tok\n', CLOUDFLARE_ACCOUNT_ID: ' ' + 'A'.repeat(32) + '\n' }, cf.fetchImpl), 'worker updated\ntimer: already on');
  const wrong = { CLOUDFLARE_API_TOKEN: 'tok', CLOUDFLARE_ACCOUNT_ID: 'someone@example.com' };
  await assert.rejects(main(['dialdesk-1234.twil.io'], wrong, cf.fetchImpl), (e) => e instanceof KeysError && /has 19 characters and other characters/.test(e.message) && !/someone/.test(e.message));
  const denied = async (url) => (/content\/v2$/.test(url) ? { ok: false, status: 403, text: async () => '' } : { ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(main(['dialdesk-1234.twil.io'], ENV, denied), (e) => e instanceof KeysError && /Workers Scripts: Edit/.test(e.message));
  const y = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'deploy.yml'), 'utf8');
  assert.match(y, /if \[ "\$code" = 3 \]; then echo "::warning::The Worker was not updated/);
});

test('deploy-worker: the visitor key comes from the Twilio settings, so the Worker and the site match', async () => {
  const cf = fakeCf();
  const KEYHEX = 'ab'.repeat(32);
  const tw = async (url, opt = {}) => {
    if (/serverless\.twilio\.com\/v1\/Services\?/.test(url)) return { ok: true, json: async () => ({ services: [{ sid: 'ZS1', unique_name: 'dialdesk' }] }) };
    if (/Environments\/ZE1\/Variables/.test(url)) return { ok: true, json: async () => ({ variables: [{ key: 'DIALDESK_VISITOR_KEY', value: KEYHEX }] }) };
    if (/Environments$/.test(url)) return { ok: true, json: async () => ({ environments: [{ sid: 'ZE1', unique_name: 'production' }] }) };
    return cf.fetchImpl(url, opt);
  };
  await main(['dialdesk-1234.twil.io'], { ...ENV, TWILIO_API_KEY: 'SK1', TWILIO_API_SECRET: 's' }, tw);
  assert.match(cf.live(), new RegExp(`const VISITOR_KEY = '${KEYHEX}'`));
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
